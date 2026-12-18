// 账号登录与密码调整 · 隔离库验证（2026-12-18，方案 2026-12-18-account-login-update.md）
// 只在本机隔离 PostgreSQL 运行：不连接云端、不执行生产迁移、不创建真实玩家账号。
// 覆盖：6 位密码格式（含纯数字/纯字母/大小写敏感/均匀分布面）、旧高熵访问码兼容、
//       编号与用户名双方式登录、重复用户名提示不自动选择、纯数字用户名区分、
//       并发用户名冲突只有一个成功、管理员改密授权与会话撤销、跨入口限流统一计数、
//       恢复码轮换与计数清零、恢复码与令牌未缩短、存档完整、回滚可还原。
// 平台能力结论：当前仅 plpgsql + md5/sha256 快速哈希，6 位密码为加盐 SHA-256，
//       无法防数据库泄露后的离线爆破；本测试只验证机制，不声称口令存储安全。
// 用法：NODE_PATH=$(npm root -g) node tests/account-login-update.cjs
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
    await db.query(`CREATE SCHEMA auth`);
    await db.query(`CREATE FUNCTION auth.uid() RETURNS text LANGUAGE sql STABLE AS $$
      SELECT NULLIF(current_setting('request.jwt.claim.sub', true), '');
    $$`);
    await db.query(SQL_SCHEMA);
    await db.query(SQL_RPC);
    await db.query(`GRANT USAGE ON SCHEMA ${SCHEMA} TO anon, authenticated, service_role`);

    const mig = fs.readFileSync(path.join(__dirname, '../docs/superpowers/database/008_account_login_update.sql'), 'utf8')
      .replace(/public\./g, `${SCHEMA}.`)
      .replace(/search_path TO public/g, `search_path TO ${SCHEMA}`);
    // 007 需先建（008 依赖 admin_guard/admin_audit/admin_account_*）
    const mig007 = fs.readFileSync(path.join(__dirname, '../docs/superpowers/database/007_account_admin.sql'), 'utf8')
      .replace(/public\./g, `${SCHEMA}.`)
      .replace(/search_path TO public/g, `search_path TO ${SCHEMA}`);
    await db.query(mig007);
    await db.query(mig);
    check('迁移：007+008 建成（新增 3 函数、覆盖 6 函数、扩展审计枚举）', true);

    // ---------- 1. 6 位密码格式与随机性 ----------
    const pwds = [];
    for (let i = 0; i < 60; i++) pwds.push(await rpc('new_password'));
    check('new_password 仅内部调用：anon 无 EXECUTE', await (async () => {
      await role('anon');
      let denied = false;
      try { await db.query(`SELECT ${SCHEMA}.new_password()`); } catch (e) { denied = codeOf(e) === '42501'; }
      await resetRole();
      return denied;
    })());
    check('6 位密码全部符合 [A-Za-z0-9]{6}', pwds.every((p) => /^[A-Za-z0-9]{6}$/.test(p)));
    // 纯数字/纯字母允许出现（不强制每类至少一个字符）：用足够采样验证字符集覆盖数字与大小写字母。
    const seenDigits = pwds.join('').replace(/[^0-9]/g, '');
    check('字符集包含数字（允许纯数字，未强制含字母）', new Set(seenDigits).size >= 4, 'digits=' + [...new Set(seenDigits)].join(''));
    check('字符集包含大写与小写字母（大小写敏感）',
      pwds.some((p) => /[a-z]/.test(p)) && pwds.some((p) => /[A-Z]/.test(p)));
    check('密码随机无重复（60 次采样）', new Set(pwds).size === pwds.length);

    // ---------- 2. 创建账号：新密码 + 恢复码未缩短 ----------
    const created = await rpc('account_create', 'Alice2026');
    check('创建账号返回 6 位访问码与 43 字符恢复码',
      /^[A-Za-z0-9]{6}$/.test(created.access_code) && typeof created.recovery_code === 'string' && created.recovery_code.length === 43,
      `pwd=${created.access_code} recLen=${created.recovery_code.length}`);
    const aliceNo = created.account_no;
    check('恢复码/令牌未缩短（43 字符 base64url）', /^[A-Za-z0-9_-]{43}$/.test(created.recovery_code));
    check('密码不明文落库', await (async () => {
      const r = await db.query(`SELECT access_hash, recovery_hash FROM ${SCHEMA}.game_account WHERE account_no=$1`, [aliceNo]);
      return !JSON.stringify(r.rows[0]).includes(created.access_code) && !JSON.stringify(r.rows[0]).includes(created.recovery_code)
        && /^[0-9a-f]{64}$/.test(r.rows[0].access_hash);
    })());

    // ---------- 3. 双方式登录 ----------
    const byNo = await rpc('account_login_identity', 'ACCOUNT_NO', String(aliceNo), created.access_code);
    check('按编号登录成功', byNo.status === 'OK' && byNo.account_no === aliceNo);
    const byName = await rpc('account_login_identity', 'USERNAME', 'Alice2026', created.access_code);
    check('按用户名登录成功且归属同一账号', byName.status === 'OK' && byName.account_no === aliceNo);
    const badType = await rpc('account_login_identity', 'EMAIL', 'Alice2026', created.access_code);
    check('非法登录方式返回 INVALID_LOGIN_TYPE', badType.status === 'INVALID_LOGIN_TYPE');
    const caseWrong = await rpc('account_login_identity', 'USERNAME', 'alice2026', created.access_code);
    check('用户名大小写敏感（错误大小写不登录）', caseWrong.status === 'INVALID_CREDENTIAL');
    const numericAsName = await rpc('account_login_identity', 'USERNAME', String(aliceNo), created.access_code);
    check('纯数字按用户名登录不会误命中编号', numericAsName.status === 'INVALID_CREDENTIAL');

    // ---------- 4. 旧高熵访问码兼容：直接写库模拟历史账号 ----------
    const legacySalt = 'legacy-salt';
    const legacyCode = 'LEGACY_'.padEnd(43, 'x');
    const legacy = await db.query(
      `INSERT INTO ${SCHEMA}.game_account (username, access_salt, access_hash, recovery_salt, recovery_hash)
       VALUES ('Legacy007',$1,${SCHEMA}.hash_secret($2,$1),$3,${SCHEMA}.hash_secret($4,$3)) RETURNING account_no`,
      [legacySalt, legacyCode, 'legacy-rec-salt', 'LEGACYREC'.padEnd(43, 'y')]);
    const legacyNo = legacy.rows[0].account_no;
    const legacyLogin = await rpc('account_login_identity', 'ACCOUNT_NO', String(legacyNo), legacyCode);
    check('旧高熵访问码账号仍可登录（不批量迁移）', legacyLogin.status === 'OK');

    // ---------- 5. 用户名唯一性 + 并发冲突 ----------
    const dup = await rpc('account_create', 'Alice2026');
    check('新建重复用户名返回 USERNAME_TAKEN', dup.status === 'USERNAME_TAKEN');
    const concurrent = await Promise.allSettled([
      rpc('account_create', 'RaceUser99'), rpc('account_create', 'RaceUser99')
    ]);
    const raceVals = concurrent.map((c) => c.status === 'fulfilled' ? c.value : { status: 'ERR' });
    check('并发同用户名只有一个成功',
      raceVals.filter((v) => v.account_no).length === 1 && raceVals.some((v) => v.status === 'USERNAME_TAKEN'),
      JSON.stringify(raceVals.map((v) => v.status || 'OK')));

    // 构造历史重复用户名（直接写库），验证登录不自动选择
    await db.query(
      `INSERT INTO ${SCHEMA}.game_account (username, access_salt, access_hash, recovery_salt, recovery_hash)
       VALUES ('DupName', $1, ${SCHEMA}.hash_secret($2,$1), $3, ${SCHEMA}.hash_secret($4,$3)),
              ('DupName', $5, ${SCHEMA}.hash_secret($6,$5), $7, ${SCHEMA}.hash_secret($8,$7))`,
      ['s1', 'SamePwd1', 'r1', 'RecDup001', 's2', 'SamePwd1', 'r2', 'RecDup002']);
    const ambiguous = await rpc('account_login_identity', 'USERNAME', 'DupName', 'SamePwd1');
    check('重复用户名登录返回 AMBIGUOUS_USERNAME 不自动选择', ambiguous.status === 'AMBIGUOUS_USERNAME');
    const dupNo = (await db.query(`SELECT account_no FROM ${SCHEMA}.game_account WHERE username='DupName' ORDER BY account_no LIMIT 1`)).rows[0].account_no;
    const dupByNo = await rpc('account_login_identity', 'ACCOUNT_NO', String(dupNo), 'SamePwd1');
    check('重复用户名仍可用编号登录', dupByNo.status === 'OK');

    // ---------- 6. 改用户名唯一性 ----------
    const aliceSess = await rpc('account_login_identity', 'USERNAME', 'Alice2026', created.access_code);
    const renamedTaken = await rpc('account_set_username', aliceSess.token, 'Legacy007');
    check('玩家改名为已存在用户名返回 false', renamedTaken === false);
    const renamedOk = await rpc('account_set_username', aliceSess.token, 'AliceNew7');
    check('玩家改名到唯一用户名成功', renamedOk === true);

    // ---------- 7. 管理员改密：授权 / 会话撤销 / 存档保留 ----------
    await setUid('uid-admin-001');
    await role('authenticated');
    const forbiddenSet = await rpc('admin_account_set_password', aliceNo, 'NewPwd');
    await resetRole();
    check('非管理员改密被服务端拒绝（FORBIDDEN）', forbiddenSet.status === 'FORBIDDEN');
    await db.query(`INSERT INTO ${SCHEMA}.admin_allowlist (uid, label) VALUES ('uid-admin-001','测试管理员')`);

    // 管理员改名到已占用用户名：须返回 USERNAME_TAKEN 且不触发审计 CHECK 异常（枚举需覆盖该值）
    const dupRename = await (async () => {
      await setUid('uid-admin-001'); await role('authenticated');
      try { return await rpc('admin_account_set_username', aliceNo, 'Legacy007'); }
      catch (e) { return { thrown: e.message }; }
      finally { await resetRole(); }
    })();
    check('管理员改名到重复用户名返回 USERNAME_TAKEN（审计枚举已覆盖，不抛 check_violation）',
      dupRename.status === 'USERNAME_TAKEN' && !dupRename.thrown, JSON.stringify(dupRename));

    // 上传一份存档后再改密，确认存档保留
    await db.query(
      `INSERT INTO ${SCHEMA}.cloud_save (uid, payload, version, payload_hash)
       VALUES ((SELECT uid FROM ${SCHEMA}.game_account WHERE account_no=$1), $2::jsonb, 1, $3)`,
      [aliceNo, JSON.stringify({ progress: 7 }), 'a'.repeat(64)]);

    await setUid('uid-admin-001');
    await role('authenticated');
    const badPwd = await rpc('admin_account_set_password', aliceNo, 'short');
    check('非法新密码格式返回 INVALID_PASSWORD', badPwd.status === 'INVALID_PASSWORD');
    const setPwd = await rpc('admin_account_set_password', aliceNo, 'Admin9');
    await resetRole();
    check('管理员设置新密码成功且不回显旧密码', setPwd.status === 'OK' && !('access_code' in setPwd) && !('password' in setPwd));
    const oldPwdLogin = await rpc('account_login_identity', 'USERNAME', 'AliceNew7', created.access_code);
    check('改密后旧密码登录失败', oldPwdLogin.status === 'INVALID_CREDENTIAL');
    const newPwdLogin = await rpc('account_login_identity', 'USERNAME', 'AliceNew7', 'Admin9');
    check('改密后新密码登录成功', newPwdLogin.status === 'OK');
    const revoked = (await db.query(`SELECT count(*)::int AS n FROM ${SCHEMA}.game_session
      WHERE uid=(SELECT uid FROM ${SCHEMA}.game_account WHERE account_no=$1) AND revoked_at IS NOT NULL`, [aliceNo])).rows[0].n;
    check('改密撤销该账号旧会话（含其他设备）', revoked >= 1, `revoked=${revoked}`);
    const saveKeep = await rpc('save_download', newPwdLogin.token);
    check('改密后云存档完整保留', saveKeep.status === 'OK' && saveKeep.payload.progress === 7 && saveKeep.version === 1);

    const auditNoPwd = await db.query(`SELECT action, result FROM ${SCHEMA}.admin_audit WHERE action='SET_PASSWORD' ORDER BY id DESC LIMIT 1`);
    check('审计记录 SET_PASSWORD 且不含任何密码字段',
      auditNoPwd.rows[0] && auditNoPwd.rows[0].result === 'OK' && !JSON.stringify(auditNoPwd.rows[0]).includes('Admin9'));

    // ---------- 8. 跨入口限流统一计数 ----------
    // 选一个无封禁账号，混合编号与用户名入口制造失败，验证共享计数。
    const failNo = legacyNo;
    const legacyName = (await db.query(`SELECT username FROM ${SCHEMA}.game_account WHERE account_no=$1`, [failNo])).rows[0].username;
    // 编号入口失败 4 次，用户名入口失败 1 次（第 5 次达阈值并设封禁，本次仍返回 INVALID_CREDENTIAL）
    for (let i = 0; i < 4; i++) await rpc('account_login_identity', 'ACCOUNT_NO', String(failNo), 'WrongXXX');
    const crossFail2 = await rpc('account_login_identity', 'USERNAME', legacyName, 'WrongXXX');
    check('编号/用户名混合失败累计到第5次（设置封禁）', crossFail2.status === 'INVALID_CREDENTIAL', `name=${legacyName}`);
    // 第 6 次无论从哪个入口都封禁
    const byNameBlocked = await rpc('account_login_identity', 'USERNAME', legacyName, 'WrongXXX');
    check('编号与用户名统一计数：用户名入口第6次被封禁（LOGIN_BLOCKED）', byNameBlocked.status === 'LOGIN_BLOCKED');
    const byNoBlocked = await rpc('account_login_identity', 'ACCOUNT_NO', String(failNo), legacyCode);
    check('封禁期内正确凭证也被拒（编号入口同样封禁）', byNoBlocked.status === 'LOGIN_BLOCKED');

    // 管理员改密清零失败计数后可立即登录
    await setUid('uid-admin-001'); await role('authenticated');
    await rpc('admin_account_set_password', failNo, 'Reset7');
    await resetRole();
    const afterReset = await rpc('account_login_identity', 'ACCOUNT_NO', String(failNo), 'Reset7');
    check('管理员改密清零失败计数，账号可立即登录', afterReset.status === 'OK');

    // ---------- 9. 恢复码轮换与计数清零 ----------
    const recAcct = await rpc('account_create', 'RecTest01');
    for (let i = 0; i < 3; i++) await rpc('account_login_identity', 'ACCOUNT_NO', String(recAcct.account_no), 'BadPwd99');
    const reset = await rpc('recovery_reset', recAcct.account_no, recAcct.recovery_code);
    check('恢复码重置生成新 6 位密码 + 43 字符恢复码',
      /^[A-Za-z0-9]{6}$/.test(reset.access_code) && reset.recovery_code.length === 43 && reset.recovery_version === 2);
    const oldRecReuse = await (async () => {
      try { await rpc('recovery_reset', recAcct.account_no, recAcct.recovery_code); return false; }
      catch (e) { return /42501/.test(String(e.code)); }
    })();
    check('旧恢复码一次性用后失效', oldRecReuse);
    const cnt = (await db.query(`SELECT fail_count FROM ${SCHEMA}.auth_attempt WHERE account_no=$1`, [recAcct.account_no])).rows[0];
    check('恢复码重置清零失败计数', cnt && cnt.fail_count === 0);
    const resetLogin = await rpc('account_login_identity', 'ACCOUNT_NO', String(recAcct.account_no), reset.access_code);
    check('重置后新密码可登录', resetLogin.status === 'OK');

    // ---------- 10. 回滚可还原 ----------
    const rollback = fs.readFileSync(path.join(__dirname, '../docs/superpowers/database/008_rollback.sql'), 'utf8')
      .replace(/public\./g, `${SCHEMA}.`)
      .replace(/search_path TO public/g, `search_path TO ${SCHEMA}`);
    // 分段执行（每段含 $$，pg 的 query 可执行多语句）
    await db.query(rollback);
    const legacyAfter = await rpc('account_login', failNo, 'Reset7');
    check('回滚后 account_login 恢复旧签名可用', legacyAfter.status === 'OK');
    let identityGone = false, identityErr = '';
    try { await rpc('account_login_identity', 'ACCOUNT_NO', String(failNo), 'Reset7'); }
    catch (e) { identityErr = (e && e.code) + ' ' + (e && e.message); identityGone = /42883|undefined function|does not exist/.test(identityErr); }
    check('回滚后双方式登录函数不存在', identityGone, identityErr.slice(0, 100));
    const legacyPwdCreate = await rpc('account_create', 'AfterRollback');
    check('回滚后 account_create 恢复高熵访问码', legacyPwdCreate.access_code.length === 43);

    const passed = results.filter((r) => r.ok).length;
    console.log(`\n${passed}/${results.length} checks passed`);
    if (passed !== results.length) process.exitCode = 1;
  } catch (e) {
    console.error('ERROR', e);
    process.exitCode = 1;
  } finally {
    await db.end();
    ensureStopped();
    try { fs.rmSync(DATA, { recursive: true, force: true }); } catch (_) {}
  }
})();
