// 简易账号管理后台 · 隔离库权限与全流程验证（2026-12-18）
// 只在本机隔离 PostgreSQL 运行：不连接云端、不执行生产迁移、不创建真实玩家账号。
// 关键：用 auth.uid() 桩函数读取会话 GUC，模拟平台登录身份；用真实角色 ACL 验证 anon/authenticated 权限。
// 覆盖：anon 无 EXECUTE、非管理员 FORBIDDEN、allowlist 管理员查询/创建/改名/重置、审计不含凭证、
//       重置后旧会话与旧凭证失效、新凭证可用、收回授权立即失效、玩家自助接口回归。
// 用法：node tests/account-admin.cjs
'use strict';
const fs = require('fs');
const path = require('path');
const defs = require('./game-account-cloud-save.cjs');
const { freshCluster, ensureStopped, SQL_SCHEMA, SQL_RPC, SCHEMA, HOST, PORT, DATA } = defs;
const { Client } = (() => { try { return require('pg'); } catch (_) { return require('/tmp/od-pg-test/node_modules/pg'); } })();

(async () => {
  freshCluster();
  const db = new Client({ host: HOST, port: PORT, user: 'postgres', database: 'postgres' });
  await db.connect();
  const results = [];
  const check = (name, ok, detail = '') => {
    results.push({ name, ok });
    console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`);
  };
  const rpc = async (fn, ...args) => {
    const p = args.map((_, i) => `$${i + 1}`).join(',');
    const r = await db.query(`SELECT ${SCHEMA}.${fn}(${p}) AS v`, args);
    return r.rows[0].v;
  };
  const setUid = async (uid) => db.query("SELECT set_config('request.jwt.claim.sub', $1, false)", [uid || '']);
  const role = async (r) => db.query(`SET ROLE ${r}`);
  const resetRole = async () => db.query('RESET ROLE');
  const codeOf = (e) => (e && e.code) || 'NO_CODE';

  try {
    await db.query('CREATE ROLE anon NOLOGIN');
    await db.query('CREATE ROLE authenticated NOLOGIN');
    await db.query('CREATE ROLE service_role NOLOGIN');

    // 平台 auth.uid() 的隔离桩：真实平台由网关从会话 JWT 注入；这里用 GUC 模拟。
    await db.query(`CREATE SCHEMA auth`);
    await db.query(`CREATE FUNCTION auth.uid() RETURNS text LANGUAGE sql STABLE AS $$
      SELECT NULLIF(current_setting('request.jwt.claim.sub', true), '');
    $$`);

    await db.query(SQL_SCHEMA);
    await db.query(SQL_RPC);
    await db.query(`GRANT USAGE ON SCHEMA ${SCHEMA} TO anon, authenticated, service_role`);

    const migration = fs.readFileSync(path.join(__dirname, '../docs/superpowers/database/007_account_admin.sql'), 'utf8')
      .replace(/public\./g, `${SCHEMA}.`)
      .replace(/search_path TO public/g, `search_path TO ${SCHEMA}`);
    await db.query(migration);
    check('迁移：管理表与 5 个 RPC（探针+4 操作）建成', true);

    // 1) anon 完全没有 EXECUTE：客户端无会话不得调用任何管理 RPC
    await setUid('uid-admin-001');
    await role('anon');
    let anonDenied = false, anonProbeDenied = false;
    try { await rpc('admin_account_lookup', 10000); } catch (e) { anonDenied = codeOf(e) === '42501'; }
    try { await rpc('admin_probe'); } catch (e) { anonProbeDenied = codeOf(e) === '42501'; }
    await resetRole();
    check('匿名 anon 调用管理查询与探针被 ACL 拒绝（42501）', anonDenied && anonProbeDenied);

    // 2) authenticated 但不在 allowlist：FORBIDDEN，且返回体不含任何账号字段
    await setUid('uid-normal-002');
    await role('authenticated');
    const forbidden = await rpc('admin_account_lookup', 10000);
    const forbiddenProbe = await rpc('admin_probe');
    await resetRole();
    check('非管理员探针返回 FORBIDDEN 且仅回传自身 uid（供登记，避免死锁）',
      forbiddenProbe.status === 'FORBIDDEN' && forbiddenProbe.uid === 'uid-normal-002' &&
      !('username' in forbiddenProbe) && !('account_no' in forbiddenProbe));
    check('已登录但非管理员返回 FORBIDDEN 且不泄露账号数据',
      forbidden.status === 'FORBIDDEN' && !('username' in forbidden) && !('account_no' in forbidden),
      JSON.stringify(forbidden));
    const deniedAudit = await db.query(`SELECT actor_uid, action, result FROM ${SCHEMA}.admin_audit ORDER BY id DESC LIMIT 1`);
    check('拒绝尝试写入审计（只记 uid/动作/结果）',
      deniedAudit.rows[0].actor_uid === 'uid-normal-002' && deniedAudit.rows[0].result === 'FORBIDDEN' && deniedAudit.rows[0].action === 'LOOKUP');

    // 3) 直查管理表被拒（RLS + 无 ACL）
    await role('authenticated');
    let tableDenied = false;
    try { await db.query(`SELECT * FROM ${SCHEMA}.admin_allowlist`); } catch (e) { tableDenied = codeOf(e) === '42501'; }
    await resetRole();
    check('authenticated 直查 admin_allowlist 被拒绝（42501）', tableDenied);

    // 4) 授权管理员：allowlist 是唯一授权来源
    await db.query(`INSERT INTO ${SCHEMA}.admin_allowlist (uid, label) VALUES ('uid-admin-001','测试管理员')`);
    await setUid('uid-admin-001');
    await role('authenticated');
    const probe = await rpc('admin_probe');
    check('allowlist 管理员探针返回 OK 与自身 uid', probe.status === 'OK' && probe.uid === 'uid-admin-001');
    const created = await rpc('admin_account_create', 'AdminA0001');
    check('管理员创建账号返回编号与一次性凭证',
      created.status === 'OK' && created.account_no >= 10000 &&
      /^[A-Za-z0-9_-]{43}$/.test(created.access_code) && /^[A-Za-z0-9_-]{43}$/.test(created.recovery_code),
      JSON.stringify({ status: created.status, account_no: created.account_no }));
    const no = created.account_no;
    const looked = await rpc('admin_account_lookup', no);
    const lookKeys = Object.keys(looked).sort().join(',');
    check('管理员查询只返回展示字段（无哈希/盐/凭证）',
      looked.status === 'OK' && looked.username === 'AdminA0001' &&
      lookKeys === 'account_no,created_at,status,updated_at,username', lookKeys);

    const renamed = await rpc('admin_account_set_username', no, 'AdminA0002');
    const afterRename = await rpc('admin_account_lookup', no);
    check('管理员按编号改名生效',
      renamed.status === 'OK' && afterRename.username === 'AdminA0002');

    const badName = await rpc('admin_account_set_username', no, 'bad-name!');
    check('非法用户名被拒绝且不改数据',
      badName.status === 'INVALID_USERNAME' && (await rpc('admin_account_lookup', no)).username === 'AdminA0002');

    // 5) 重置前先建立会话
    const login = await rpc('account_login', no, created.access_code);
    check('玩家账号可用原访问码登录（会话建立）', login.status === 'OK' && typeof login.token === 'string');
    const tokenBefore = login.token;

    // 6) 用户名不一致时不得重置
    const mismatch = await rpc('admin_account_reset_access', no, 'WrongName');
    check('重置用户名不匹配时拒绝且不换凭证',
      mismatch.status === 'USERNAME_MISMATCH' && (await rpc('account_login', no, created.access_code)).status === 'OK');

    // 7) 管理员重置：新旧凭证与会话切换（表维护切回 postgres，RPC 仍以 authenticated 调用）
    await resetRole();
    await db.query(`DELETE FROM ${SCHEMA}.auth_attempt WHERE account_no = $1`, [no]);
    await role('authenticated');
    const reset = await rpc('admin_account_reset_access', no, 'AdminA0002');
    check('管理员重置返回新访问码与恢复码',
      reset.status === 'OK' && /^[A-Za-z0-9_-]{43}$/.test(reset.access_code) &&
      /^[A-Za-z0-9_-]{43}$/.test(reset.recovery_code) && reset.access_code !== created.access_code);
    check('重置后旧会话令牌失效', (await rpc('resolve_session', tokenBefore)) === null);

    const oldLogin = await rpc('account_login', no, created.access_code);
    check('重置后旧访问码不可用', oldLogin.status === 'INVALID_CREDENTIAL');
    await resetRole();
    await db.query(`DELETE FROM ${SCHEMA}.auth_attempt WHERE account_no = $1`, [no]);
    await role('authenticated');
    const newLogin = await rpc('account_login', no, reset.access_code);
    check('重置后新访问码可用', newLogin.status === 'OK' && typeof newLogin.token === 'string');
    let oldRecoveryRejected = false;
    try { await rpc('recovery_reset', no, created.recovery_code); } catch (e) { oldRecoveryRejected = codeOf(e) === '42501'; }
    check('重置后旧恢复码不可用', oldRecoveryRejected);
    await resetRole();

    // 8) 审计不含任何凭证
    const auditText = JSON.stringify((await db.query(`SELECT * FROM ${SCHEMA}.admin_audit`)).rows);
    const leaked = [created.access_code, created.recovery_code, reset.access_code, reset.recovery_code, login.token]
      .filter((s) => auditText.includes(s));
    check('审计表不含访问码/恢复码/会话令牌', leaked.length === 0);
    const actions = (await db.query(`SELECT action, count(*)::int AS n FROM ${SCHEMA}.admin_audit GROUP BY action ORDER BY action`)).rows;
    check('审计覆盖查询/创建/改名/重置四类动作',
      ['CREATE','LOOKUP','RESET_ACCESS','SET_USERNAME'].every((a) => actions.some((r) => r.action === a)),
      JSON.stringify(actions));

    // 9) 收回授权立即生效（模拟管理员会话被撤销）
    await db.query(`DELETE FROM ${SCHEMA}.admin_allowlist WHERE uid = 'uid-admin-001'`);
    await setUid('uid-admin-001');
    await role('authenticated');
    const revoked = await rpc('admin_account_lookup', no);
    const revokedProbe = await rpc('admin_probe');
    await resetRole();
    check('从 allowlist 移除后原管理员立即失去权限',
      revoked.status === 'FORBIDDEN' && revokedProbe.status === 'FORBIDDEN');

    // 10) 玩家自助接口回归（管理迁移不影响既有能力）
    await db.query(`DELETE FROM ${SCHEMA}.auth_attempt WHERE account_no = $1`, [no]);
    const selfLogin = await rpc('account_login', no, reset.access_code);
    const selfRename = await rpc('account_set_username', selfLogin.token, 'SelfEdit01');
    const upload = await rpc('save_upload', selfLogin.token, 0, 'a'.repeat(64), { marker: 'ok' });
    const download = await rpc('save_download', selfLogin.token);
    check('玩家自助登录/改名/上传/下载回归通过',
      selfLogin.status === 'OK' && selfRename === true && upload.status === 'OK' && download.status === 'OK' && download.payload.marker === 'ok');

    // 11) 回滚：只移除管理对象，保留 006 的玩家数据
    const rollback = fs.readFileSync(path.join(__dirname, '../docs/superpowers/database/007_rollback.sql'), 'utf8')
      .replace(/public\./g, `${SCHEMA}.`);
    await db.query(rollback);
    const adminLeft = await db.query(`SELECT count(*)::int AS n FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname=$1 AND p.proname LIKE 'admin_%'`, [SCHEMA]);
    const tableLeft = await db.query(`SELECT count(*)::int AS n FROM information_schema.tables WHERE table_schema=$1 AND table_name IN ('admin_allowlist','admin_audit')`, [SCHEMA]);
    const playerLeft = await db.query(`SELECT count(*)::int AS n FROM information_schema.tables WHERE table_schema=$1 AND table_name IN ('game_account','game_session','auth_attempt','cloud_save','cloud_save_history')`, [SCHEMA]);
    check('回滚只移除管理对象并保留玩家表',
      adminLeft.rows[0].n === 0 && tableLeft.rows[0].n === 0 && playerLeft.rows[0].n === 5);

    const pass = results.filter((r) => r.ok).length;
    console.log(`\n${pass}/${results.length} checks passed`);
    if (pass !== results.length) process.exitCode = 1;
  } finally {
    try { await resetRole(); } catch (_) {}
    await db.end();
    ensureStopped();
    try { fs.rmSync(DATA, { recursive: true, force: true }); } catch (_) {}
  }
})().catch((e) => { try { ensureStopped(); } catch (_) {} console.error('ERROR', e); process.exit(1); });
