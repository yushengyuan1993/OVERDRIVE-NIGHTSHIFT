-- 006 · 游戏自生成账号与云存档 · 生产迁移 SQL（2026-12-17 17:30 定案，17:4x 授权执行）
-- 来源：tests/game-account-cloud-save.cjs 的 SQL_SCHEMA/SQL_RPC（隔离库 31/31 通过），schema 由 od_acct 改为 public。
-- 应用：wbapp_pq3cvTrWXlXG5n1SZoB8z1
-- 重要：每条语句必须单独通过 workbuddy_cloudservice_db_exec_sql 执行；含 $$ 的函数用 sql 原样传（JSON 换行），失败再改 sqlBase64。
-- 权限模型：5 张表启用 RLS 且【不授予 anon/authenticated 任何表 ACL、不建任何表策略】→ 客户端直连表全部 42501；
--           所有读写只经 SECURITY DEFINER 函数（owner = 管理员，绕过 RLS），函数内校验会话令牌 -> uid，不信任客户端声明的 uid。
-- 凭证：new_secret() = base64url(sha256(uuid1||uuid2))，双 UUID v4 = 244 位源熵；只存哈希，明文仅响应返回一次。
-- 回滚：见 006_rollback.sql。执行前基线：5 表/5 序列/4 RPC；行数 challenges=21 daily_best=1 entries=6 leaderboard=0 submissions=1。

-- ============================================================
-- 第一部分：DDL（mode=migrate）
-- ============================================================

-- [1] 序列：账号编号从 10000 起
CREATE SEQUENCE public.account_no_seq START WITH 10000 INCREMENT BY 1 CACHE 1;

-- [2] 凭证生成：base64url(sha256(uuid1||uuid2))，244 位源熵
CREATE FUNCTION public.new_secret() RETURNS text LANGUAGE sql VOLATILE AS $$
  SELECT rtrim(translate(encode(sha256(convert_to(gen_random_uuid()::text || gen_random_uuid()::text,'UTF8')),'base64'),'+/','-_'),'=');
$$;

-- [3] 密码学哈希（高熵凭证 + 独立盐）
CREATE FUNCTION public.hash_secret(p_secret text, p_salt text) RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT encode(sha256(convert_to(p_salt || p_secret,'UTF8')),'hex');
$$;

-- [4] 会话令牌哈希
CREATE FUNCTION public.token_hash(p_token text) RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT encode(sha256(convert_to(p_token,'UTF8')),'hex');
$$;

-- [5] 账号主表
CREATE TABLE public.game_account (
  uid uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_no integer NOT NULL UNIQUE DEFAULT nextval('public.account_no_seq'),
  username text NOT NULL CHECK (username ~ '^[A-Za-z0-9]{1,16}$'),
  access_salt text NOT NULL, access_hash text NOT NULL,
  recovery_salt text NOT NULL, recovery_hash text NOT NULL,
  recovery_version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- [6] 会话表
CREATE TABLE public.game_session (
  token_hash text PRIMARY KEY,
  uid uuid NOT NULL REFERENCES public.game_account(uid),
  issued_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz
);

-- [7] 登录失败计数表
CREATE TABLE public.auth_attempt (
  account_no integer NOT NULL,
  fail_count integer NOT NULL DEFAULT 0,
  first_fail_at timestamptz NOT NULL DEFAULT now(),
  blocked_until timestamptz,
  PRIMARY KEY (account_no)
);

-- [8] 云存档主表
CREATE TABLE public.cloud_save (
  uid uuid PRIMARY KEY REFERENCES public.game_account(uid),
  payload jsonb NOT NULL,
  version bigint NOT NULL DEFAULT 1,
  payload_hash text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- [9] 云存档历史表（最近 5 版）
CREATE TABLE public.cloud_save_history (
  uid uuid NOT NULL REFERENCES public.game_account(uid),
  version bigint NOT NULL,
  payload jsonb NOT NULL,
  saved_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (uid, version)
);

-- [10-14] 启用 RLS（不授 ACL、不建策略 → 默认拒绝客户端直连）
ALTER TABLE public.game_account ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.game_session ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.auth_attempt ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cloud_save ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cloud_save_history ENABLE ROW LEVEL SECURITY;

-- ============================================================
-- 第二部分：RPC（mode=migrate，均 SECURITY DEFINER + 固定 search_path）
-- ============================================================

-- [15] 会话解析：token -> uid（过期/撤销均拒绝）
CREATE FUNCTION public.resolve_session(p_token text) RETURNS uuid LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO public AS $$
  DECLARE v RECORD;
  BEGIN
    IF p_token IS NULL OR length(p_token) < 20 THEN RETURN NULL; END IF;
    SELECT * INTO v FROM game_session WHERE token_hash = token_hash(p_token);
    IF NOT FOUND THEN RETURN NULL; END IF;
    IF v.revoked_at IS NOT NULL OR v.expires_at <= now() THEN RETURN NULL; END IF;
    RETURN v.uid;
  END; $$;

-- [16] 创建账号：返回编号 + 访问码 + 恢复码（明文仅此一次）
CREATE FUNCTION public.account_create(p_username text) RETURNS json LANGUAGE plpgsql SECURITY DEFINER SET search_path TO public AS $$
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

-- [17] 登录：编号 + 访问码；失败计数/退避；成功签发会话令牌
-- 失败用 RETURN status 而非 RAISE，否则同事务失败计数被回滚导致限流失效（隔离测试已暴露并修复）。
CREATE FUNCTION public.account_login(p_account_no integer, p_access_code text) RETURNS json LANGUAGE plpgsql SECURITY DEFINER SET search_path TO public AS $$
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

-- [18] 改用户名（仅展示）
CREATE FUNCTION public.account_set_username(p_token text, p_new_username text) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path TO public AS $$
  DECLARE v_uid uuid;
  BEGIN
    IF p_new_username IS NULL OR p_new_username !~ '^[A-Za-z0-9]{1,16}$' THEN RETURN false; END IF;
    v_uid := resolve_session(p_token);
    IF v_uid IS NULL THEN RETURN false; END IF;
    UPDATE game_account SET username=p_new_username, updated_at=now() WHERE uid=v_uid;
    RETURN true;
  END; $$;

-- [19] 退出登录：撤销单个会话
CREATE FUNCTION public.session_revoke(p_token text) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path TO public AS $$
  BEGIN
    UPDATE game_session SET revoked_at=now() WHERE token_hash=token_hash(p_token) AND revoked_at IS NULL;
    RETURN FOUND;
  END; $$;

-- [20] 恢复码重置：一次性；换新访问码+新恢复码；旧恢复码失效；撤销该账号全部会话
CREATE FUNCTION public.recovery_reset(p_account_no integer, p_recovery_code text) RETURNS json LANGUAGE plpgsql SECURITY DEFINER SET search_path TO public AS $$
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

-- [21] 上传整份快照：会话->uid；版本乐观锁；旧版入 history 保留最近 5 版
CREATE FUNCTION public.save_upload(p_token text, p_expected_version bigint, p_payload_hash text, p_payload jsonb) RETURNS json LANGUAGE plpgsql SECURITY DEFINER SET search_path TO public AS $$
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

-- [22] 下载整份快照：会话->uid
CREATE FUNCTION public.save_download(p_token text) RETURNS json LANGUAGE plpgsql SECURITY DEFINER SET search_path TO public AS $$
  DECLARE v_uid uuid; r RECORD;
  BEGIN
    v_uid := resolve_session(p_token);
    IF v_uid IS NULL THEN RAISE EXCEPTION 'UNAUTHORIZED' USING ERRCODE='42501'; END IF;
    SELECT payload, version, updated_at INTO r FROM cloud_save WHERE uid=v_uid;
    IF NOT FOUND THEN RETURN json_build_object('status','EMPTY','version',0); END IF;
    RETURN json_build_object('status','OK','payload',r.payload,'version',r.version,'updated_at',r.updated_at);
  END; $$;

-- ============================================================
-- 第三部分：权限收口
-- 说明：函数默认 EXECUTE TO PUBLIC，保证匿名前端（anon 角色）可调用业务 RPC；
--       辅助函数 new_secret/hash_secret/token_hash/resolve_session 也保持 PUBLIC EXECUTE——
--       它们只做确定性哈希/会话解析，不直接暴露任何玩家数据（会话解析须持有有效令牌）。
--       表本身不授任何 ACL → 客户端无法绕过 RPC 直读/直写。
-- 注意：云端若存在 ALTER DEFAULT PRIVILEGES 自动给 anon/authenticated 授权，需在执行后复核 relacl 并 REVOKE（见 §复核）。
-- ============================================================
