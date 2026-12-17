// 游戏侧自生成账号的隔离库机制验证（17:00 用户纠正后的模型）。
// 账号包含：编号（10000 起）、用户名、初始密码、恢复码；不依赖 WorkBuddy 账号登录。
// 只在本机隔离 PostgreSQL 运行，不连接云端、不创建真实玩家账号。
// 用法：node tests/account-profile-isolation.cjs
'use strict';
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
let pg;
try { pg = require('pg'); } catch (_) { pg = require('/tmp/od-pg-test/node_modules/pg'); }
const { Client } = pg;

const BIN = '/tmp/od-pg-test/node_modules/@embedded-postgres/darwin-x64/native/bin';
const DATA = '/tmp/od-game-account-test-20261217';
const LOG = path.join(DATA, 'server.log');
const PORT = 55437;
const HOST = '127.0.0.1';

const ACCOUNTS = [
  { uid: 'test-uid-A', username: 'NightA0001', password: 'InitPass-A-9x!', recovery: 'RecA-2026-7K!q' },
  { uid: 'test-uid-B', username: 'NightB0002', password: 'InitPass-B-4y!', recovery: 'RecB-2026-3M!p' },
];

function run(bin, args) { return execFileSync(path.join(BIN, bin), args, { stdio: 'pipe' }).toString(); }
function ensureStopped() { try { run('pg_ctl', ['-D', DATA, '-m', 'immediate', 'stop']); } catch (_) {} }
function freshCluster() {
  ensureStopped();
  if (fs.existsSync(DATA)) fs.rmSync(DATA, { recursive: true, force: true });
  fs.mkdirSync(DATA, { recursive: true });
  run('initdb', ['-D', DATA, '--auth=trust', '-U', 'postgres', '--no-locale', '-E', 'UTF8']);
  run('pg_ctl', ['-D', DATA, '-o', `-p ${PORT} -h ${HOST} -k ${DATA}`, '-l', LOG, 'start']);
}

(async () => {
  freshCluster();
  const admin = new Client({ host: HOST, port: PORT, user: 'postgres', database: 'postgres' });
  await admin.connect();
  const results = [];
  const check = (name, ok, detail = '') => {
    results.push({ name, ok });
    console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`);
  };
  const codeOf = (e) => e && e.code ? e.code : 'NO_CODE';

  try {
    await admin.query(`CREATE SCHEMA od_game_account`);
    await admin.query(`CREATE FUNCTION od_game_account.uid() RETURNS text LANGUAGE sql STABLE AS $$
      SELECT NULLIF(current_setting('request.jwt.claim.sub', true), '')::text
    $$`);
    await admin.query(`CREATE SEQUENCE od_game_account.account_no_seq START WITH 10000 INCREMENT BY 1 NO MINVALUE NO MAXVALUE CACHE 1`);
    await admin.query(`CREATE TABLE od_game_account.game_account (
      uid TEXT PRIMARY KEY,
      account_no INTEGER NOT NULL UNIQUE DEFAULT nextval('od_game_account.account_no_seq'),
      username TEXT NOT NULL CHECK (username ~ '^[A-Za-z0-9]{1,16}$'),
      password_salt TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      recovery_salt TEXT NOT NULL,
      recovery_hash TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )`);
    // 先校验再分配：非法用户名不消耗编号。sha256 为云端确认可用的内置函数，无需 pgcrypto。
    await admin.query(`CREATE FUNCTION od_game_account.create_account(p_uid TEXT, p_username TEXT, p_password TEXT, p_recovery TEXT) RETURNS INTEGER LANGUAGE plpgsql AS $$
      DECLARE v_no INTEGER; v_psalt TEXT; rsalt TEXT;
      BEGIN
        IF p_username !~ '^[A-Za-z0-9]{1,16}$' THEN RAISE EXCEPTION 'INVALID_USERNAME' USING ERRCODE = '23514'; END IF;
        IF length(p_password) < 12 OR p_password IS NULL THEN RAISE EXCEPTION 'WEAK_PASSWORD' USING ERRCODE = '23514'; END IF;
        IF length(p_recovery) < 12 OR p_recovery IS NULL THEN RAISE EXCEPTION 'WEAK_RECOVERY' USING ERRCODE = '23514'; END IF;
        v_psalt := gen_random_uuid()::text;
        rsalt := gen_random_uuid()::text;
        INSERT INTO od_game_account.game_account
          (uid, account_no, username, password_salt, password_hash, recovery_salt, recovery_hash)
        VALUES
          (p_uid, nextval('od_game_account.account_no_seq'), p_username, v_psalt,
           encode(sha256(convert_to(v_psalt || p_password, 'UTF8')), 'hex'), rsalt,
           encode(sha256(convert_to(rsalt || p_recovery, 'UTF8')), 'hex'))
        RETURNING account_no INTO v_no;
        RETURN v_no;
      END; $$`);
    // 校验密码/恢复码；不返回明文，也不接收平台会话。
    await admin.query(`CREATE FUNCTION od_game_account.verify_password(p_no INTEGER, p_password TEXT) RETURNS TEXT LANGUAGE sql STABLE AS $$
      SELECT uid FROM od_game_account.game_account
      WHERE account_no = p_no
        AND password_hash = encode(sha256(convert_to(password_salt || p_password, 'UTF8')), 'hex')
    $$`);
    await admin.query(`ALTER TABLE od_game_account.game_account ENABLE ROW LEVEL SECURITY`);
    await admin.query(`CREATE ROLE od_acc_anon LOGIN`);
    await admin.query(`CREATE ROLE od_acc_user LOGIN`);
    await admin.query(`GRANT USAGE ON SCHEMA od_game_account TO od_acc_anon, od_acc_user`);
    await admin.query(`GRANT SELECT ON od_game_account.game_account TO od_acc_anon, od_acc_user`);
    await admin.query(`CREATE POLICY own_account ON od_game_account.game_account FOR SELECT TO od_acc_user USING (uid = od_game_account.uid())`);

    await admin.query(`CREATE FUNCTION od_game_account.reset_by_recovery(p_no INTEGER, p_recovery TEXT, p_new_password TEXT) RETURNS BOOLEAN LANGUAGE plpgsql AS $$
      DECLARE v_uid TEXT; v_salt TEXT;
      BEGIN
        IF length(p_new_password) < 12 THEN RETURN false; END IF;
        SELECT uid INTO v_uid FROM od_game_account.game_account
        WHERE account_no = p_no
          AND recovery_hash = encode(sha256(convert_to(recovery_salt || p_recovery, 'UTF8')), 'hex');
        IF v_uid IS NULL THEN RETURN false; END IF;
        v_salt := gen_random_uuid()::text;
        UPDATE od_game_account.game_account
        SET password_salt = v_salt,
            password_hash = encode(sha256(convert_to(v_salt || p_new_password, 'UTF8')), 'hex'),
            updated_at = now()
        WHERE uid = v_uid;
        RETURN true;
      END; $$`);

    // 1) 两个账号并发生成：编号从 10000 起连续且唯一
    const writers = ACCOUNTS.map((a) => (async () => {
      const c = new Client({ host: HOST, port: PORT, user: 'postgres', database: 'postgres' });
      await c.connect();
      try {
        await c.query(`SELECT od_game_account.create_account($1,$2,$3,$4)`, [a.uid, a.username, a.password, a.recovery]);
      } finally { await c.end(); }
    })());
    await Promise.all(writers);
    const rows = (await admin.query(`SELECT uid, account_no, username, password_salt, password_hash, recovery_salt, recovery_hash FROM od_game_account.game_account ORDER BY account_no`)).rows;
    check('两个自生成账号已创建（非 WorkBuddy 账号）', rows.length === 2 && rows.every((r) => r.uid.startsWith('test-uid-')));
    check('账号编号从 10000 起连续分配且唯一', JSON.stringify(rows.map((r) => r.account_no)) === JSON.stringify([10000, 10001]), rows.map((r) => r.account_no).join(','));
    check('用户名为 1–16 位 ASCII 字母数字', rows.every((r) => /^[A-Za-z0-9]{1,16}$/.test(r.username)), rows.map((r) => r.username).join(','));

    // 2) 初始密码与恢复码：不明文落库，验证与恢复可用（并发下编号归属按 uid 实际结果取）
    const noOf = (uid) => rows.find((r) => r.uid === uid).account_no;
    const noA = noOf('test-uid-A');
    check('密码/恢复码不明文落库', !JSON.stringify(rows).includes(ACCOUNTS[0].password) && !JSON.stringify(rows).includes(ACCOUNTS[0].recovery) && rows.every((r) => /^[0-9a-f]{64}$/.test(r.password_hash) && /^[0-9a-f]{64}$/.test(r.recovery_hash)));
    const okA = (await admin.query(`SELECT od_game_account.verify_password($1,$2) AS uid`, [noA, ACCOUNTS[0].password])).rows[0].uid;
    const badA = (await admin.query(`SELECT od_game_account.verify_password($1,$2) AS uid`, [noA, 'WrongPass-000'])).rows[0].uid;
    check('初始密码可验证本人账号', okA === 'test-uid-A', String(okA));
    check('错误密码返回空', badA === null || badA === undefined, String(badA));
    const resetBad = (await admin.query(`SELECT od_game_account.reset_by_recovery($1,$2,$3) AS ok`, [noA, 'WrongRecovery-000', 'NewPass-A-123!'])).rows[0].ok;
    const resetOk = (await admin.query(`SELECT od_game_account.reset_by_recovery($1,$2,$3) AS ok`, [noA, ACCOUNTS[0].recovery, 'NewPass-A-123!'])).rows[0].ok;
    check('恢复码错误时拒绝重置', resetBad === false);
    check('恢复码正确时可重置密码', resetOk === true);
    const oldPw = (await admin.query(`SELECT od_game_account.verify_password($1,$2) AS uid`, [noA, ACCOUNTS[0].password])).rows[0].uid;
    const newPw = (await admin.query(`SELECT od_game_account.verify_password($1,$2) AS uid`, [noA, 'NewPass-A-123!'])).rows[0].uid;
    check('重置后旧密码失效、新密码生效', (oldPw === null || oldPw === undefined) && newPw === 'test-uid-A', `old=${oldPw}, new=${newPw}`);

    // 3) 非法用户名不消耗编号（先校验再 nextval）
    const badNames = ['', 'Night A', 'Night-A', '12345678901234567', '夜行者', 'Night😀'];
    for (let i = 0; i < badNames.length; i += 1) {
      let rejected = false;
      try {
        await admin.query(`SELECT od_game_account.create_account($1,$2,$3,$4)`, [`bad-uid-${i}`, badNames[i], 'ValidPass-0001', 'ValidRecov-0001']);
      } catch (e) { rejected = codeOf(e) === '23514'; }
      check(`用户名拒绝非法值 #${i + 1} (${JSON.stringify(badNames[i])})`, rejected);
    }
    const seqVal = Number((await admin.query(`SELECT last_value FROM od_game_account.account_no_seq`)).rows[0].last_value);
    check('非法用户名未消耗账号编号', seqVal === 10001, `last_value=${seqVal}`);

    // 4) 自生成会话（uid）下的数据隔离：未登录不可见，A/B 互不串号
    const readAs = async (role, jwtSub) => {
      const c = new Client({ host: HOST, port: PORT, user: role, database: 'postgres' });
      await c.connect();
      try {
        await c.query(`SELECT set_config('request.jwt.claim.sub', $1, false)`, [jwtSub || '']);
        const out = await c.query(`SELECT uid, account_no, username FROM od_game_account.game_account ORDER BY account_no`);
        return out.rows;
      } finally { await c.end(); }
    };
    const anonRows = await readAs('od_acc_anon', '');
    check('未登录（无 uid）读不到任何账号', anonRows.length === 0, `rows=${anonRows.length}`);
    const aRows = await readAs('od_acc_user', 'test-uid-A');
    check('A 会话只读到 A 的账号', aRows.length === 1 && aRows[0].uid === 'test-uid-A' && aRows[0].account_no === noOf('test-uid-A'), JSON.stringify(aRows));
    const bRows = await readAs('od_acc_user', 'test-uid-B');
    check('B 会话只读到 B 的账号', bRows.length === 1 && bRows[0].uid === 'test-uid-B' && bRows[0].account_no === noOf('test-uid-B'), JSON.stringify(bRows));
    check('A/B 会话结果互不串号', aRows[0].uid !== bRows[0].uid && aRows[0].account_no !== bRows[0].account_no);

    const failed = results.filter((x) => !x.ok);
    console.log(`\n结果：${results.length - failed.length}/${results.length} 通过`);
    console.log('边界：本测试只验证隔离库机制；未连接云端、未创建真实玩家账号，云端端到端仍待实测。');
    if (failed.length) process.exitCode = 1;
  } finally {
    await admin.end();
    ensureStopped();
    try { fs.rmSync(DATA, { recursive: true, force: true }); } catch (_) {}
  }
})().catch((e) => { try { ensureStopped(); } catch (_) {} console.error('ERROR', e); process.exit(1); });
