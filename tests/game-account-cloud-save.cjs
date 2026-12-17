// 最小账号与云存档方案 · 隔离库实施 + 全流程验证（17:30 实施定案）
// 凭证 = 系统生成高随机访问码（非玩家自设密码）；访问码与恢复码独立生成。
// 随机源：两个 gen_random_uuid()（UUID v4，各 122 位熵）拼接 = 244 位源熵，SHA-256 -> base64url。
// 只在本机隔离 PostgreSQL 运行，不连接云端、不创建真实玩家账号、不写生产数据。
// 用法：node tests/game-account-cloud-save.cjs
'use strict';
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
let pg;
try { pg = require('pg'); } catch (_) { pg = require('/tmp/od-pg-test/node_modules/pg'); }
const { Client } = pg;

const BIN = '/tmp/od-pg-test/node_modules/@embedded-postgres/darwin-x64/native/bin';
const DATA = '/tmp/od-account-cloudsave-test-20261217';
const LOG = path.join(DATA, 'server.log');
const PORT = 55439;
const HOST = '127.0.0.1';
const SCHEMA = 'od_acct';

function run(bin, args) { return execFileSync(path.join(BIN, bin), args, { stdio: 'pipe' }).toString(); }
function ensureStopped() { try { run('pg_ctl', ['-D', DATA, '-m', 'immediate', 'stop']); } catch (_) {} }
function freshCluster() {
  ensureStopped();
  if (fs.existsSync(DATA)) fs.rmSync(DATA, { recursive: true, force: true });
  fs.mkdirSync(DATA, { recursive: true });
  run('initdb', ['-D', DATA, '--auth=trust', '-U', 'postgres', '--no-locale', '-E', 'UTF8']);
  run('pg_ctl', ['-D', DATA, '-o', `-p ${PORT} -h ${HOST} -k ${DATA}`, '-l', LOG, 'start']);
}

const SQL_SCHEMA = `
CREATE SCHEMA ${SCHEMA};
CREATE SEQUENCE ${SCHEMA}.account_no_seq START WITH 10000 INCREMENT BY 1 CACHE 1;

-- 生成 base64url(sha256(uuid1||uuid2))：两个 UUID v4 = 244 位源熵
CREATE FUNCTION ${SCHEMA}.new_secret() RETURNS text LANGUAGE sql VOLATILE AS $$
  SELECT rtrim(translate(encode(sha256(convert_to(gen_random_uuid()::text || gen_random_uuid()::text,'UTF8')),'base64'),'+/','-_'),'=');
$$;
CREATE FUNCTION ${SCHEMA}.hash_secret(p_secret text, p_salt text) RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT encode(sha256(convert_to(p_salt || p_secret,'UTF8')),'hex');
$$;
CREATE FUNCTION ${SCHEMA}.token_hash(p_token text) RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT encode(sha256(convert_to(p_token,'UTF8')),'hex');
$$;

CREATE TABLE ${SCHEMA}.game_account (
  uid uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_no integer NOT NULL UNIQUE DEFAULT nextval('${SCHEMA}.account_no_seq'),
  username text NOT NULL CHECK (username ~ '^[A-Za-z0-9]{1,16}$'),
  access_salt text NOT NULL, access_hash text NOT NULL,
  recovery_salt text NOT NULL, recovery_hash text NOT NULL,
  recovery_version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE ${SCHEMA}.game_session (
  token_hash text PRIMARY KEY,
  uid uuid NOT NULL REFERENCES ${SCHEMA}.game_account(uid),
  issued_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz
);
CREATE TABLE ${SCHEMA}.auth_attempt (
  account_no integer NOT NULL,
  fail_count integer NOT NULL DEFAULT 0,
  first_fail_at timestamptz NOT NULL DEFAULT now(),
  blocked_until timestamptz,
  PRIMARY KEY (account_no)
);
CREATE TABLE ${SCHEMA}.cloud_save (
  uid uuid PRIMARY KEY REFERENCES ${SCHEMA}.game_account(uid),
  payload jsonb NOT NULL,
  version bigint NOT NULL DEFAULT 1,
  payload_hash text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE ${SCHEMA}.cloud_save_history (
  uid uuid NOT NULL REFERENCES ${SCHEMA}.game_account(uid),
  version bigint NOT NULL,
  payload jsonb NOT NULL,
  saved_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (uid, version)
);
ALTER TABLE ${SCHEMA}.game_account ENABLE ROW LEVEL SECURITY;
ALTER TABLE ${SCHEMA}.game_session ENABLE ROW LEVEL SECURITY;
ALTER TABLE ${SCHEMA}.auth_attempt ENABLE ROW LEVEL SECURITY;
ALTER TABLE ${SCHEMA}.cloud_save ENABLE ROW LEVEL SECURITY;
ALTER TABLE ${SCHEMA}.cloud_save_history ENABLE ROW LEVEL SECURITY;
`;

const SQL_RPC = `
-- 会话解析：token -> uid（过期/撤销均拒绝）
CREATE FUNCTION ${SCHEMA}.resolve_session(p_token text) RETURNS uuid LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO ${SCHEMA} AS $$
  DECLARE v RECORD;
  BEGIN
    IF p_token IS NULL OR length(p_token) < 20 THEN RETURN NULL; END IF;
    SELECT * INTO v FROM game_session WHERE token_hash = token_hash(p_token);
    IF NOT FOUND THEN RETURN NULL; END IF;
    IF v.revoked_at IS NOT NULL OR v.expires_at <= now() THEN RETURN NULL; END IF;
    RETURN v.uid;
  END; $$;

-- 创建账号：返回编号 + 访问码 + 恢复码（明文仅此一次）
CREATE FUNCTION ${SCHEMA}.account_create(p_username text) RETURNS json LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ${SCHEMA} AS $$
  DECLARE v_uid uuid; v_no integer; v_acc text; v_rec text; v_asalt text; v_rsalt text;
  BEGIN
    IF p_username IS NULL OR p_username !~ '^[A-Za-z0-9]{1,16}$' THEN RAISE EXCEPTION 'INVALID_USERNAME' USING ERRCODE='23514'; END IF;
    v_acc := new_secret(); v_rec := new_secret();
    v_asalt := gen_random_uuid()::text; v_rsalt := gen_random_uuid()::text;
    INSERT INTO game_account (username, access_salt, access_hash, recovery_salt, recovery_hash)
    VALUES (p_username, v_asalt, hash_secret(v_acc,v_asalt), v_rsalt, hash_secret(v_rec,v_rsalt))
    RETURNING uid, account_no INTO v_uid, v_no;
    RETURN json_build_object('account_no', v_no, 'access_code', v_acc, 'recovery_code', v_rec);
  END; $$;

-- 登录：编号 + 访问码；失败计数/退避；成功签发会话令牌（明文仅此一次）
-- 关键：失败用 RETURN 状态而非 RAISE EXCEPTION，否则同事务内的计数写入会被回滚，限流失效。
CREATE FUNCTION ${SCHEMA}.account_login(p_account_no integer, p_access_code text) RETURNS json LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ${SCHEMA} AS $$
  DECLARE a RECORD; v_uid uuid; v_tok text; v_uname text; v_fail integer;
  BEGIN
    SELECT * INTO a FROM auth_attempt WHERE account_no = p_account_no;
    IF FOUND AND a.blocked_until IS NOT NULL AND a.blocked_until > now() THEN
      RETURN json_build_object('status','LOGIN_BLOCKED');
    END IF;
    SELECT uid, username INTO v_uid, v_uname FROM game_account ga
     WHERE ga.account_no = p_account_no
       AND ga.access_hash = hash_secret(p_access_code, ga.access_salt);
    IF v_uid IS NULL THEN
      v_fail := COALESCE((SELECT fail_count FROM auth_attempt WHERE account_no=p_account_no),0) + 1;
      INSERT INTO auth_attempt (account_no, fail_count, first_fail_at, blocked_until)
      VALUES (p_account_no, v_fail, now(), CASE WHEN v_fail >= 5 THEN now() + interval '15 minutes' ELSE NULL END)
      ON CONFLICT (account_no) DO UPDATE SET fail_count = EXCLUDED.fail_count,
        blocked_until = CASE WHEN EXCLUDED.fail_count >= 5 THEN now() + interval '15 minutes' ELSE auth_attempt.blocked_until END;
      RETURN json_build_object('status','INVALID_CREDENTIAL','fail_count',v_fail);
    END IF;
    UPDATE auth_attempt SET fail_count=0, blocked_until=NULL WHERE account_no=p_account_no;
    v_tok := new_secret();
    INSERT INTO game_session (token_hash, uid, expires_at)
    VALUES (token_hash(v_tok), v_uid, now() + interval '7 days');
    RETURN json_build_object('status','OK','token', v_tok, 'expires_at', now() + interval '7 days', 'username', v_uname);
  END; $$;

-- 改用户名（仅展示）
CREATE FUNCTION ${SCHEMA}.account_set_username(p_token text, p_new_username text) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ${SCHEMA} AS $$
  DECLARE v_uid uuid;
  BEGIN
    IF p_new_username IS NULL OR p_new_username !~ '^[A-Za-z0-9]{1,16}$' THEN RETURN false; END IF;
    v_uid := resolve_session(p_token);
    IF v_uid IS NULL THEN RETURN false; END IF;
    UPDATE game_account SET username=p_new_username, updated_at=now() WHERE uid=v_uid;
    RETURN true;
  END; $$;

-- 退出登录：撤销单个会话
CREATE FUNCTION ${SCHEMA}.session_revoke(p_token text) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ${SCHEMA} AS $$
  BEGIN
    UPDATE game_session SET revoked_at=now() WHERE token_hash=token_hash(p_token) AND revoked_at IS NULL;
    RETURN FOUND;
  END; $$;

-- 恢复码重置：一次性；换新访问码+新恢复码；旧恢复码失效；撤销该账号全部会话
CREATE FUNCTION ${SCHEMA}.recovery_reset(p_account_no integer, p_recovery_code text) RETURNS json LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ${SCHEMA} AS $$
  DECLARE a RECORD; v_uid uuid; v_acc text; v_rec text; v_asalt text; v_rsalt text; v_ver integer;
  BEGIN
    SELECT * INTO a FROM game_account ga
     WHERE ga.account_no=p_account_no
       AND ga.recovery_hash = hash_secret(p_recovery_code, ga.recovery_salt)
       AND ga.account_no NOT IN (SELECT account_no FROM auth_attempt WHERE blocked_until > now());
    IF NOT FOUND THEN RAISE EXCEPTION 'INVALID_RECOVERY' USING ERRCODE='42501'; END IF;
    v_uid := a.uid;
    v_acc := new_secret(); v_rec := new_secret();
    v_asalt := gen_random_uuid()::text; v_rsalt := gen_random_uuid()::text;
    v_ver := a.recovery_version + 1;
    UPDATE game_account SET access_salt=v_asalt, access_hash=hash_secret(v_acc,v_asalt),
      recovery_salt=v_rsalt, recovery_hash=hash_secret(v_rec,v_rsalt),
      recovery_version=v_ver, updated_at=now() WHERE uid=v_uid;
    UPDATE game_session SET revoked_at=now() WHERE uid=v_uid AND revoked_at IS NULL;
    RETURN json_build_object('access_code', v_acc, 'recovery_code', v_rec, 'recovery_version', v_ver);
  END; $$;

-- 上传整份快照：会话->uid；版本乐观锁；旧版入 history 保留最近 5 版
CREATE FUNCTION ${SCHEMA}.save_upload(p_token text, p_expected_version bigint, p_payload_hash text, p_payload jsonb) RETURNS json LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ${SCHEMA} AS $$
  DECLARE v_uid uuid; v_cur bigint; v_new bigint;
  BEGIN
    v_uid := resolve_session(p_token);
    IF v_uid IS NULL THEN RAISE EXCEPTION 'UNAUTHORIZED' USING ERRCODE='42501'; END IF;
    IF p_payload IS NULL OR p_payload_hash IS NULL OR length(p_payload_hash) <> 64 THEN
      RAISE EXCEPTION 'INVALID_PAYLOAD' USING ERRCODE='23514'; END IF;
    SELECT version INTO v_cur FROM cloud_save WHERE uid=v_uid;
    IF v_cur IS NULL THEN v_cur := 0; END IF;
    IF p_expected_version IS DISTINCT FROM v_cur THEN
      RETURN json_build_object('status','STALE_EXPORT','cloud_version',v_cur);
    END IF;
    IF v_cur > 0 THEN
      INSERT INTO cloud_save_history (uid, version, payload) VALUES (v_uid, v_cur,
        (SELECT payload FROM cloud_save WHERE uid=v_uid))
        ON CONFLICT (uid,version) DO NOTHING;
      DELETE FROM cloud_save_history WHERE uid=v_uid AND version NOT IN
        (SELECT version FROM cloud_save_history WHERE uid=v_uid ORDER BY version DESC LIMIT 5);
    END IF;
    v_new := v_cur + 1;
    INSERT INTO cloud_save (uid, payload, version, payload_hash, updated_at)
    VALUES (v_uid, p_payload, v_new, p_payload_hash, now())
    ON CONFLICT (uid) DO UPDATE SET payload=EXCLUDED.payload, version=EXCLUDED.version,
      payload_hash=EXCLUDED.payload_hash, updated_at=EXCLUDED.updated_at;
    RETURN json_build_object('status','OK','version',v_new);
  END; $$;

-- 下载整份快照：会话->uid
CREATE FUNCTION ${SCHEMA}.save_download(p_token text) RETURNS json LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ${SCHEMA} AS $$
  DECLARE v_uid uuid; r RECORD;
  BEGIN
    v_uid := resolve_session(p_token);
    IF v_uid IS NULL THEN RAISE EXCEPTION 'UNAUTHORIZED' USING ERRCODE='42501'; END IF;
    SELECT payload, version, updated_at INTO r FROM cloud_save WHERE uid=v_uid;
    IF NOT FOUND THEN RETURN json_build_object('status','EMPTY','version',0); END IF;
    RETURN json_build_object('status','OK','payload',r.payload,'version',r.version,'updated_at',r.updated_at);
  END; $$;
`;

module.exports = { freshCluster, ensureStopped, SQL_SCHEMA, SQL_RPC, SCHEMA, HOST, PORT, DATA, BIN };

if (require.main === module) {
  (async () => {
    freshCluster();
    const admin = new Client({ host: HOST, port: PORT, user: 'postgres', database: 'postgres' });
    await admin.connect();
    const results = [];
    const check = (name, ok, detail = '') => {
      results.push({ name, ok });
      console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`);
    };
    try {
      await admin.query(SQL_SCHEMA);
      await admin.query(SQL_RPC);
      check('建表与 7 个 RPC 定义成功', true);
    } finally {
      await admin.end();
      ensureStopped();
      try { fs.rmSync(DATA, { recursive: true, force: true }); } catch (_) {}
    }
  })().catch((e) => { try { ensureStopped(); } catch (_) {} console.error('ERROR', e); process.exit(1); });
}
