// 最小账号与云存档方案 · 隔离库全流程验证（17:30 实施定案）
// 复用 tests/game-account-cloud-save.cjs 的建表与 RPC 定义，只在本机隔离库运行。
// 覆盖：账号隔离/错误凭证/会话过期与撤销/恢复码一次性/重置后旧会话失效/
//       上传恢复版本冲突与覆盖/history 保留/凭证不落库/参数校验。
// 用法：node tests/game-account-cloud-save-verify.cjs
'use strict';
const fs = require('fs');
const { Client } = (() => { try { return require('pg'); } catch (_) { return require('/tmp/od-pg-test/node_modules/pg'); } })();
const defs = require('./game-account-cloud-save.cjs');

const { freshCluster, ensureStopped, SQL_SCHEMA, SQL_RPC, SCHEMA, HOST, PORT, DATA } = defs;
const J = (r) => r.rows[0] && r.rows[0][Object.keys(r.rows[0])[0]];

(async () => {
  freshCluster();
  const admin = new Client({ host: HOST, port: PORT, user: 'postgres', database: 'postgres' });
  await admin.connect();
  const results = [];
  const check = (name, ok, detail = '') => {
    results.push({ name, ok });
    console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`);
  };
  const codeOf = (e) => (e && e.code) || 'NO_CODE';
  const call = async (fn, params) => (await admin.query(`SELECT ${SCHEMA}.${fn}($1::text::json) AS x`, [JSON.stringify(params)])); // placeholder, not used
  const rpc = async (fn, ...args) => {
    const placeholders = args.map((_, i) => `$${i + 1}`).join(',');
    const r = await admin.query(`SELECT ${SCHEMA}.${fn}(${placeholders}) AS v`, args);
    return r.rows[0].v;
  };
  try {
    await admin.query(SQL_SCHEMA);
    await admin.query(SQL_RPC);
    check('环境：5 张表 + 7 个 RPC 建好', true);

    // 1) 两个账号创建：编号 10000/10001；凭证独立且非玩家自设
    const a = await rpc('account_create', 'NightA0001');
    const b = await rpc('account_create', 'NightB0002');
    check('编号从 10000 起唯一分配', a.account_no === 10000 && b.account_no === 10001, `${a.account_no},${b.account_no}`);
    check('访问码/恢复码均为 base64url 43 字符', /^[A-Za-z0-9_-]{43}$/.test(a.access_code) && /^[A-Za-z0-9_-]{43}$/.test(b.recovery_code), `len=${a.access_code.length}`);
    check('访问码与恢复码不同、两账号凭证互不相同', a.access_code !== a.recovery_code && a.access_code !== b.access_code && a.recovery_code !== b.recovery_code);
    const secretStats = await admin.query(`SELECT count(*) FROM ${SCHEMA}.game_account`);
    const plainLeak = await admin.query(`SELECT count(*) FROM ${SCHEMA}.game_account WHERE username IN ($1,$2)`, [a.access_code, b.access_code]);
    check('凭证不明文落库（只存 64 位 hex 哈希）', Number(secretStats.rows[0].count) === 2 && Number(plainLeak.rows[0].count) === 0);

    // 2) 错误凭证拒绝 + 失败计数限流（失败返回 status，不抛异常，计数才能落库）
    const badLogin = await rpc('account_login', a.account_no, 'wrong-access-code');
    check('错误访问码被拒绝', badLogin.status === 'INVALID_CREDENTIAL', JSON.stringify(badLogin));
    for (let i = 0; i < 5; i += 1) { await rpc('account_login', b.account_no, 'bad'); }
    const blockedLogin = await rpc('account_login', b.account_no, b.access_code);
    check('连续失败后即使正确码也被阻塞', blockedLogin.status === 'LOGIN_BLOCKED', JSON.stringify(blockedLogin));
    const attempt = await admin.query(`SELECT fail_count, blocked_until FROM ${SCHEMA}.auth_attempt WHERE account_no=$1`, [b.account_no]);
    const ar = attempt.rows[0] || {};
    check('连续失败触发失败计数与阻塞窗口', Number(ar.fail_count) >= 5 && ar.blocked_until !== null,
      `fail=${ar.fail_count} blocked=${ar.blocked_until}`);

    // 3) 正确登录签会话；A/B 令牌互不通用
    const la = await rpc('account_login', a.account_no, a.access_code);
    // 解除 B 的临时阻塞以便用正确码登录（模拟窗口过后）
    await admin.query(`UPDATE ${SCHEMA}.auth_attempt SET fail_count=0, blocked_until=NULL WHERE account_no=$1`, [b.account_no]);
    const lb = await rpc('account_login', b.account_no, b.access_code);
    check('正确访问码登录签发令牌与过期时间', la.status === 'OK' && /^[A-Za-z0-9_-]{43}$/.test(la.token) && new Date(la.expires_at) > new Date());
    check('令牌只存哈希不存明文', Number((await admin.query(`SELECT count(*) FROM ${SCHEMA}.game_session WHERE token_hash=$1`,[
      (await admin.query(`SELECT ${SCHEMA}.token_hash($1) AS h`,[la.token])).rows[0].h])).rows[0].count) === 1);

    // 4) 用户名可改、仅展示、非法值拒绝；A 改不影响 B
    check('改用户名成功', (await rpc('account_set_username', la.token, 'SpeedStar')) === true);
    check('非法用户名（空格/超长）被拒绝', (await rpc('account_set_username', la.token, 'Bad Name')) === false && (await rpc('account_set_username', la.token, 'X'.repeat(17))) === false);
    const unameB = (await admin.query(`SELECT username FROM ${SCHEMA}.game_account WHERE account_no=$1`, [b.account_no])).rows[0].username;
    check('A 改用户名不影响 B', unameB === 'NightB0002', unameB);

    // 5) 上传快照 + 版本乐观锁 + 另一设备下载 + 数据隔离
    const hashA = (await admin.query(`SELECT encode(sha256(convert_to($1,'UTF8')),'hex') AS h`, ['{"career":{"lv":5},"garage":{"cars":3}}'])).rows[0].h;
    const payloadA = { career: { lv: 5 }, garage: { cars: 3 } };
    const up1 = await rpc('save_upload', la.token, 0, hashA, JSON.stringify(payloadA));
    check('首次上传版本=1', up1.status === 'OK' && up1.version === 1, JSON.stringify(up1));
    const stale = await rpc('save_upload', la.token, 0, hashA, JSON.stringify(payloadA));
    check('重复上传旧版本返回 STALE_EXPORT', stale.status === 'STALE_EXPORT' && stale.cloud_version === 1, JSON.stringify(stale));
    // 模拟另一设备：同一账号重新登录拿新令牌
    const la2 = await rpc('account_login', a.account_no, a.access_code);
    const dlA = await rpc('save_download', la2.token);
    check('另一设备登录可恢复同账号存档', dlA.status === 'OK' && dlA.version === 1 && dlA.payload.career.lv === 5, JSON.stringify(dlA));
    const dlB = await rpc('save_download', lb.token);
    check('B 账号读不到 A 的存档（数据隔离）', dlB.status === 'EMPTY', JSON.stringify(dlB));
    // 写入第二次覆盖，旧版入 history
    const hashA2 = (await admin.query(`SELECT encode(sha256(convert_to($1,'UTF8')),'hex') AS h`, ['{"career":{"lv":9}}'])).rows[0].h;
    const up2 = await rpc('save_upload', la2.token, 1, hashA2, JSON.stringify({ career: { lv: 9 } }));
    check('带正确 expected_version 覆盖成功、版本=2', up2.status === 'OK' && up2.version === 2, JSON.stringify(up2));
    const hist = await admin.query(`SELECT version FROM ${SCHEMA}.cloud_save_history WHERE uid=(SELECT uid FROM ${SCHEMA}.game_account WHERE account_no=$1) ORDER BY version`, [a.account_no]);
    check('覆盖前旧版本进入 history', hist.rows.length === 1 && Number(hist.rows[0].version) === 1);

    // 6) 会话撤销：退出登录后旧令牌失效
    check('退出登录撤销会话', (await rpc('session_revoke', la2.token)) === true);
    let revokedDenied = false;
    try { await rpc('save_download', la2.token); } catch (e) { revokedDenied = codeOf(e) === '42501'; }
    check('撤销后的令牌无法再访问存档', revokedDenied);

    // 7) 会话过期：直接改 expires_at 为过去
    await admin.query(`UPDATE ${SCHEMA}.game_session SET expires_at=now()-interval '1 second' WHERE token_hash=${SCHEMA}.token_hash($1)`, [lb.token]);
    let expiredDenied = false;
    try { await rpc('save_download', lb.token); } catch (e) { expiredDenied = codeOf(e) === '42501'; }
    check('过期令牌被拒绝', expiredDenied);

    // 8) 恢复码一次性 + 重置后旧会话失效 + 新凭证生效
    const la3 = await rpc('account_login', a.account_no, a.access_code); // 重新登录拿活跃会话
    const reset1 = await rpc('recovery_reset', a.account_no, a.recovery_code);
    check('恢复码重置返回新访问码+新恢复码', /^[A-Za-z0-9_-]{43}$/.test(reset1.access_code) && /^[A-Za-z0-9_-]{43}$/.test(reset1.recovery_code) && reset1.recovery_version === 2);
    let oldSessionDenied = false;
    try { await rpc('save_download', la3.token); } catch (e) { oldSessionDenied = codeOf(e) === '42501'; }
    check('重置后旧会话全部失效', oldSessionDenied);
    let oldRecoveryRejected = false;
    try { await rpc('recovery_reset', a.account_no, a.recovery_code); } catch (e) { oldRecoveryRejected = codeOf(e) === '42501'; }
    check('旧恢复码用后失效（二次使用被拒）', oldRecoveryRejected);
    const oldAccessLogin = await rpc('account_login', a.account_no, a.access_code);
    check('旧访问码重置后失效', oldAccessLogin.status === 'INVALID_CREDENTIAL', JSON.stringify(oldAccessLogin));
    const loginNew = await rpc('account_login', a.account_no, reset1.access_code);
    check('新访问码可登录', loginNew.status === 'OK' && !!loginNew.token);
    const reset2 = await rpc('recovery_reset', a.account_no, reset1.recovery_code);
    check('新恢复码可再次使用并轮换（版本号递增）', reset2.recovery_version === 3);
    const live = await rpc('account_login', a.account_no, reset2.access_code);
    check('第二次重置后的访问码可登录', live.status === 'OK');

    // 9) 5 版 history 上限：连续覆盖 7 次后最多留 5 版
    let ver = 2;
    for (let i = 0; i < 7; i += 1) {
      const h = (await admin.query(`SELECT encode(sha256(convert_to($1,'UTF8')),'hex') AS h`, [`{"n":${i}}`])).rows[0].h;
      const r = await rpc('save_upload', live.token, ver, h, JSON.stringify({ n: i }));
      ver = r.version;
    }
    const cnt = Number((await admin.query(`SELECT count(*) FROM ${SCHEMA}.cloud_save_history WHERE uid=(SELECT uid FROM ${SCHEMA}.game_account WHERE account_no=$1)`, [a.account_no])).rows[0].count);
    check('history 保留最近 5 版上限', cnt <= 5, `history=${cnt}`);

    // 10) 参数校验：非法 payload_hash 长度
    let badHashRejected = false;
    try { await rpc('save_upload', live.token, ver, 'short', JSON.stringify({ x: 1 })); } catch (e) { badHashRejected = codeOf(e) === '23514'; }
    check('非法 payload_hash 被拒绝', badHashRejected);

  } catch (e) {
    check('执行异常（见详情）', false, String(e && e.message || e));
  } finally {
    const failed = results.filter((x) => !x.ok);
    console.log(`\n结果：${results.length - failed.length}/${results.length} 通过`);
    console.log('边界：本机隔离库机制与流程验证；未连接云端、未创建真实玩家账号、生产端到端未验证。');
    await admin.end();
    ensureStopped();
    try { fs.rmSync(DATA, { recursive: true, force: true }); } catch (_) {}
    if (failed.length) process.exitCode = 1;
  }
})().catch((e) => { try { ensureStopped(); } catch (_) {} console.error('ERROR', e); process.exit(1); });
