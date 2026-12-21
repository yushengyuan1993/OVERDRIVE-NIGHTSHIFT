// 云存档优化 · 两套独立浏览器环境端到端验证
// 隔离性：Node 层共享“内存云”仅存在于本进程，进程退出即销毁；测试账号为虚构编号 20000，
//         不连接任何真实数据库、不读写账号 10007 或任何真实玩家存档、无需清理线上数据。
// 环境：Playwright 驱动系统 Chrome，桌面模拟视口（竖屏/横屏/PC）——非实体真机、非微信内核。
// 覆盖：摘要相同但完整数据不同→判“不同”、完整相同→判“一致”、两设备上传/比较/恢复/撤销、
//       云端版本冲突提示、登录态/未登录态、三视口布局。
// 用法：NODE_PATH=$(npm root -g) node tests/cloud-save-live-verify.cjs
'use strict';
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');

const HTML = fs.readFileSync(process.env.OD_HTML || path.join(__dirname, '../overdrive.html'), 'utf8');
const results = [];
function check(name, ok, detail = '') {
  results.push({ name, ok: !!ok });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`);
}

// ===== Node 层共享内存云：两设备共用，进程结束即销毁 =====
const CLOUD = { saves: {}, sessions: {}, nextNo: 1, staleOnce: false, failCall: null, log: [] };
const TEST_NO = 20000; // 虚构测试账号，绝不使用 10007
const uid = 'uid-' + TEST_NO;

async function bridge(name, p) {
  CLOUD.log.push({ name, params: p });
  if (name === 'current_challenge') return { data: { id: 1, version: 1, map_code: 'R1-0000001', climate: 'clear' } };
  if (name === 'my_rank') return { data: null };
  if (name === 'account_login_identity') {
    const tok = 'TOKEN-' + TEST_NO + '-' + (CLOUD.nextNo++);
    CLOUD.sessions[tok] = uid;
    return { data: { status: 'OK', token: tok, expires_at: '2029-01-01T00:00:00Z', username: 'Verify' + TEST_NO, account_no: TEST_NO } };
  }
  if (name === 'resolve_session') return { data: CLOUD.sessions[p.p_token] || null };
  if (name === 'account_set_username') return { data: !!CLOUD.sessions[p.p_token] };
  if (name === 'session_revoke') { delete CLOUD.sessions[p.p_token]; return { data: true }; }
  if (name === 'save_download') {
    if (CLOUD.failCall === name) throw new Error('NETWORK_OFFLINE');
    if (!CLOUD.sessions[p.p_token]) throw new Error('UNAUTHORIZED');
    const s = CLOUD.saves[uid];
    return s ? { data: { status: 'OK', payload: s.payload, version: s.version, updated_at: s.updated_at } }
             : { data: { status: 'EMPTY', version: 0 } };
  }
  if (name === 'save_upload') {
    if (CLOUD.failCall === name) throw new Error('NETWORK_OFFLINE');
    if (!CLOUD.sessions[p.p_token]) throw new Error('UNAUTHORIZED');
    if (CLOUD.staleOnce) {
      CLOUD.staleOnce = false;
      const prev = CLOUD.saves[uid] || { version: 0, payload: { format: 'nightshift-save-v1', data: {} } };
      CLOUD.saves[uid] = { version: prev.version + 1, updated_at: new Date().toISOString(), payload: prev.payload };
      return { data: { status: 'STALE_EXPORT', cloud_version: CLOUD.saves[uid].version } };
    }
    const cur = CLOUD.saves[uid] ? CLOUD.saves[uid].version : 0;
    if (p.p_expected_version !== cur) return { data: { status: 'STALE_EXPORT', cloud_version: cur } };
    const v = cur + 1;
    CLOUD.saves[uid] = { version: v, updated_at: new Date().toISOString(), payload: p.p_payload };
    return { data: { status: 'OK', version: v } };
  }
  throw new Error('UNKNOWN_RPC_' + name);
}

function fakeSdk() {
  window.WorkBuddyCloud = { createWorkBuddyCloud: () => ({ database: { rpc: (n, p) => window.__cloudBridge(n, p) } }) };
}

const K = {
  career: 'nightshift-career-v1', garage: 'nightshift-garage-v1', maps: 'nightshift-maps-v1',
  record: 'nightshift-record-v1-port-clear', trial: 'nightshift-trial-v1-port-clear',
  session: 'nightshift-account-session', profile: 'nightshift-account-profile',
  player: 'nightshift-daily-player', queue: 'nightshift-daily-queue-v1',
};
const career = (lv, races, wins, credits) => JSON.stringify({ xp: (lv - 1) * 500, races, wins, credits, owned: ['no77', 'sun'], meters: 0 });
const garage = () => JSON.stringify({ selected: 0, custom: [], numbers: [6] });
const maps = () => JSON.stringify({ stars: ['R1-0000001'], recent: ['R1-0000001'] });
const record = pb => JSON.stringify({ pb, lap: 30000 });
const trial = ms => JSON.stringify({ time_ms: ms });

async function newPage(browser, vp) {
  const page = await browser.newPage({ offline: true, hasTouch: vp.touch, isMobile: vp.touch, viewport: { width: vp.w, height: vp.h }, reducedMotion: 'reduce' });
  page.__errs = [];
  page.on('pageerror', e => page.__errs.push(e.message));
  await page.exposeFunction('__cloudBridge', bridge);
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.hostname === 'game.invalid') return route.fulfill({ contentType: 'text/html', body: HTML });
    if (url.hostname === 'cdn.jsdelivr.net') return route.fulfill({ contentType: 'text/javascript', body: '(' + fakeSdk + ')()' });
    return route.abort();
  });
  await page.goto('https://game.invalid/');
  await page.waitForFunction(() => !document.getElementById('accountButton').hidden, { timeout: 12000 });
  return page;
}
async function openPanel(page) { await page.evaluate(() => document.getElementById('accountButton').click()); }
async function login(page) {
  await openPanel(page);
  await page.fill('#acIdentity', String(TEST_NO));
  await page.fill('#acCode', 'ACC-' + TEST_NO);
  await page.evaluate(() => document.getElementById('acLogin').click());
  await page.waitForFunction(() => !document.getElementById('accountLoggedIn').hidden, { timeout: 12000 });
}
async function setLocal(page, obj) {
  await page.evaluate(o => { for (const [k, v] of Object.entries(o)) localStorage.setItem(k, v); }, obj);
}
async function act(page, id) { await page.evaluate(x => document.getElementById(x).click(), id); }
async function note(page) { return page.locator('#accountNote').textContent(); }
async function verdict(page) { return page.locator('#acSyncVerdict').textContent(); }
async function confirmOk(page) {
  await page.waitForFunction(() => document.getElementById('acConfirm').open, { timeout: 5000 });
  await page.evaluate(() => document.getElementById('acConfirmOk').click());
}
async function waitNote(page, re, timeout = 8000) {
  await page.waitForFunction(r => new RegExp(r).test(document.getElementById('accountNote').textContent), re.source, { timeout });
}
async function waitVerdict(page, re, timeout = 8000) {
  await page.waitForFunction(r => new RegExp(r).test(document.getElementById('acSyncVerdict').textContent), re.source, { timeout });
}
async function diffFlag(page) { return page.evaluate(() => document.getElementById('acSyncVerdict').dataset.diff); }
async function unknownFlag(page) { return page.evaluate(() => document.getElementById('acSyncVerdict').dataset.unknown); }
function resetCloud() { CLOUD.saves = {}; CLOUD.sessions = {}; CLOUD.staleOnce = false; CLOUD.failCall = null; CLOUD.log = []; }

const VPS = [
  { name: '竖屏 402×776', w: 402, h: 776, touch: true },
  { name: '横屏 776×402', w: 776, h: 402, touch: true },
  { name: 'PC 1280×800', w: 1280, h: 800, touch: false },
];

(async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'] });
  try {
    // ===== 场景 1：摘要相同但完整数据不同 → 必须判“不同”（核心修复） =====
    {
      resetCloud();
      const A = await newPage(browser, VPS[0]);
      const B = await newPage(browser, VPS[0]);
      await login(A);
      await setLocal(A, { [K.career]: career(3, 10, 4, 1200), [K.garage]: garage(), [K.maps]: maps(), [K.record]: record(62000), [K.trial]: trial(58000) });
      await act(A, 'acUpload');
      await waitNote(A, /上传成功/);
      check('设备A 首次上传成功', /云端第 1 版/.test(await note(A)));

      await login(B);
      // 摘要字段与云端完全一致（LV3/10场/4胜/1200CR/成绩1条/计时1条/地图1张），但具体成绩值不同
      await setLocal(B, { [K.career]: career(3, 10, 4, 1200), [K.garage]: garage(), [K.maps]: maps(), [K.record]: record(99999), [K.trial]: trial(58000) });
      await act(B, 'acRefreshSync');
      await waitVerdict(B, /不同|一致/);
      const v = await verdict(B);
      check('摘要相同但完整数据不同→判“不同”', /不同/.test(v) && !/摘要一致/.test(v), v.slice(0, 90));
      check('该场景 diff 标记为 1', (await diffFlag(B)) === '1');
      check('该场景 unknown 标记为 0', (await unknownFlag(B)) === '0');
      check('设备B 无脚本错误', B.__errs.length === 0, B.__errs.join('|'));
      await A.close(); await B.close();
    }

    // ===== 场景 2：完整数据相同 → 判“一致” =====
    {
      resetCloud();
      const A = await newPage(browser, VPS[0]);
      const B = await newPage(browser, VPS[0]);
      await login(A);
      await setLocal(A, { [K.career]: career(5, 20, 9, 3000), [K.garage]: garage(), [K.maps]: maps(), [K.record]: record(55000) });
      await act(A, 'acUpload');
      await waitNote(A, /上传成功/);
      await login(B);
      await setLocal(B, { [K.career]: career(5, 20, 9, 3000), [K.garage]: garage(), [K.maps]: maps(), [K.record]: record(55000) });
      await act(B, 'acRefreshSync');
      await waitVerdict(B, /一致|不同/);
      const v = await verdict(B);
      check('完整数据相同→判“一致”', /一致/.test(v) && !/不同/.test(v), v.slice(0, 80));
      check('一致场景 diff 标记为 0', (await diffFlag(B)) === '0');
      await A.close(); await B.close();
    }

    // ===== 场景 3：两设备比较 → 恢复（含备份校验）→ 撤销恢复 → 敏感键保护 =====
    {
      resetCloud();
      const A = await newPage(browser, VPS[0]);
      const B = await newPage(browser, VPS[0]);
      await login(A);
      await setLocal(A, { [K.career]: career(3, 10, 4, 1200), [K.garage]: garage(), [K.record]: record(62000) });
      await act(A, 'acUpload');
      await waitNote(A, /上传成功/);

      await login(B);
      await setLocal(B, {
        [K.career]: career(7, 40, 25, 8000), [K.garage]: garage(), [K.record]: record(11111),
        [K.player]: 'TOURIST-ID-X', [K.queue]: '[{"id":"pending"}]', [K.session]: 'KEEP-SESSION', [K.profile]: 'KEEP-PROFILE',
      });
      // 敏感键基准值须在恢复前读取（以 setLocal 之后为准）
      const sensitiveBefore = await page_sensitive(B);
      await act(B, 'acRefreshSync');
      await waitVerdict(B, /不同/);
      check('两设备分歧→提示不同', /不同/.test(await verdict(B)));

      // 恢复：确认框展示双方摘要与后果，恢复前备份成功
      await act(B, 'acRestore');
      await confirmOk(B);
      await waitNote(B, /已恢复云端存档/);
      const restoredCareer = JSON.parse(await page_get(B, K.career));
      check('恢复后本机工龄/数据来自云端', restoredCareer.xp === 1000 && restoredCareer.credits === 1200);
      check('恢复提示要求刷新', /刷新/.test(await note(B)));
      const backup = await page_get(B, 'nightshift-save-backup-v1');
      check('恢复前已写入备份', !!backup && /nightshift-save-v1/.test(backup));
      let backupCareerXp = null;
      try { backupCareerXp = JSON.parse(JSON.parse(backup).snapshot.data[K.career]).xp; } catch (e) {}
      check('备份含恢复前进度（LV7 xp=3000）', backupCareerXp === 3000, 'xp=' + backupCareerXp);

      // 撤销恢复
      await act(B, 'acUndo');
      await confirmOk(B);
      await waitNote(B, /已撤销恢复/);
      const undoneCareer = JSON.parse(await page_get(B, K.career));
      check('撤销后本机回到恢复前（LV7）', undoneCareer.xp === 3000);
      const sensitiveAfter = await page_sensitive(B);
      check('敏感键未被恢复/撤销覆盖', JSON.stringify(sensitiveBefore) === JSON.stringify(sensitiveAfter), JSON.stringify(sensitiveAfter));
      check('两设备流程无脚本错误', A.__errs.length === 0 && B.__errs.length === 0, [...A.__errs, ...B.__errs].join('|'));
      await A.close(); await B.close();
    }

    // ===== 场景 4：云端版本冲突 → 重新展示最新信息、不自动覆盖 =====
    {
      resetCloud();
      const A = await newPage(browser, VPS[0]);
      const B = await newPage(browser, VPS[0]);
      await login(A);
      await setLocal(A, { [K.career]: career(2, 5, 2, 500), [K.record]: record(70000) });
      await act(A, 'acUpload');
      await waitNote(A, /上传成功/);
      const cloudPayloadBefore = JSON.stringify(CLOUD.saves[uid].payload.data);

      await login(B);
      await setLocal(B, { [K.career]: career(6, 30, 18, 6000), [K.record]: record(40000) });
      await act(B, 'acRefreshSync');
      await waitVerdict(B, /不同/);
      // 模拟另一设备在 B 确认上传前更新了云端：使 B 的下一次 upload 返回 STALE_EXPORT
      CLOUD.staleOnce = true;
      await act(B, 'acUpload');
      await confirmOk(B); // 上传确认框
      await confirmOk(B); // STALE 提示框
      await waitNote(B, /未覆盖|已更新至第/);
      const n = await note(B);
      check('云端冲突→提示未覆盖并请核对重试', /未覆盖/.test(n) && /重试/.test(n), n.slice(0, 90));
      check('冲突后云端数据未被 B 覆盖', JSON.stringify(CLOUD.saves[uid].payload.data) === cloudPayloadBefore);
      const bCareer = JSON.parse(await page_get(B, K.career));
      check('冲突后本机数据未被改动', bCareer.xp === 2500);
      check('冲突流程无脚本错误', A.__errs.length === 0 && B.__errs.length === 0, [...A.__errs, ...B.__errs].join('|'));
      await A.close(); await B.close();
    }

    // ===== 场景 5：三视口 × 登录态/未登录态 布局与状态区可见性 =====
    for (const vp of VPS) {
      // 未登录态
      resetCloud();
      const L = await newPage(browser, vp);
      await openPanel(L);
      check(vp.name + ' 未登录：登录面板可见', await L.locator('#accountLoggedOut').isVisible());
      check(vp.name + ' 未登录：登录态存档区隐藏', await L.locator('#accountLoggedIn').isHidden());
      const saveCallsLoggedOut = CLOUD.log.filter(c => c.name === 'save_download' || c.name === 'save_upload').length;
      check(vp.name + ' 未登录：未触发存档 RPC', saveCallsLoggedOut === 0, 'calls=' + saveCallsLoggedOut);
      await L.close();

      // 登录态
      resetCloud();
      const G = await newPage(browser, vp);
      await login(G);
      await setLocal(G, { [K.career]: career(4, 12, 5, 1600), [K.record]: record(60000) });
      await act(G, 'acRefreshSync');
      await waitVerdict(G, /云端暂无存档/);
      check(vp.name + ' 登录：状态区可见', await G.locator('#acSyncPair').isVisible());
      check(vp.name + ' 登录：本机摘要已展示', /生涯/.test(await G.locator('#acLocalSummary').textContent()));
      const box = await G.locator('#acSyncPair').boundingBox();
      check(vp.name + ' 登录：状态区在视口内', !!box && box.width > 0 && box.width <= vp.w + 1, JSON.stringify(box));
      check(vp.name + ' 登录：无脚本错误', G.__errs.length === 0, G.__errs.join('|'));
      await G.close();
    }

    // ===== 场景 6：离线提示（以 RPC 失败判定，不依赖 navigator.onLine） =====
    {
      resetCloud();
      const P = await newPage(browser, VPS[0]);
      await login(P);
      CLOUD.failCall = 'save_download';
      await act(P, 'acRefreshSync');
      await waitVerdict(P, /离线|失败/);
      check('RPC 失败→离线提示', /离线|失败/.test(await verdict(P)), (await verdict(P)).slice(0, 70));
      check('离线流程无脚本错误', P.__errs.length === 0, P.__errs.join('|'));
      await P.close();
    }

    console.log('\n===== 汇总 =====');
    const pass = results.filter(r => r.ok).length;
    console.log(`${pass}/${results.length} 通过`);
    if (pass !== results.length) process.exitCode = 1;
  } finally {
    await browser.close();
  }
})().catch(e => { console.error('脚本异常：', e); process.exitCode = 1; });

async function page_get(page, key) { return page.evaluate(k => localStorage.getItem(k), key); }
async function page_sensitive(page) {
  return page.evaluate(o => {
    const out = {};
    for (const [alias, k] of Object.entries(o)) out[alias] = localStorage.getItem(k);
    return out;
  }, { player: K.player, queue: K.queue, session: K.session, profile: K.profile });
}
