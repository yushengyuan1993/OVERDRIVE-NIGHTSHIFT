// 周末三站杯首期 · 线上真实环境验证（真实部署页面 + 真实云端 SDK/RPC/PostgreSQL 17.11）
// 环境：桌面 Chrome（Playwright channel=chrome，headless，GPU ANGLE）+
//       竖屏 402x776 / 横屏 776x402（触控视口模拟）/ PC 1280x800 视口；非实体手机实测。
// 数据边界：周末杯面板与查询全程只读；仅对 2 组代表视口点击一次「开始挑战」以验证每日挑战入口，
//           生成带 LIVEWCUP25_ 前缀的合成 entry；使用测试账号 10007 登录/退出（不修改存档/密码/名称/成绩）；
//           不创建或修改线上赛题、不写入 daily_best/submissions，不执行大规模造数或压力测试。
// 运行：NODE_PATH="$(npm root -g)" node tests/weekend-cup-online-check.cjs
'use strict';
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const LIVE_ORIGIN = 'https://overdrive-nightshift-63026.app.workbuddy.host';
const LIVE = LIVE_ORIGIN + '/?sharecode=QRQW5M6N5G';
const SHARECODE = 'QRQW5M6N5G';
const ACCOUNT_NO = 10007;
const PASSWORD = 'H6FBx8';
const CHALLENGE_ID = 11;
const MAP_CODE = 'R1-000LFVQ';
const KEY_PREFIX = 'LIVEWCUP25_';
const ROOT = path.join(__dirname, '..');
const OUTDIR = path.join(ROOT, 'docs/superpowers/evidence/weekend-cup-online');
const SHOTS = path.join(OUTDIR, 'shots');
const OUT = path.join(OUTDIR, 'online-check.json');
fs.mkdirSync(SHOTS, { recursive: true });

const VIEWPORTS = [
  { key: 'portrait', name: '竖屏402x776', width: 402, height: 776, touch: true },
  { key: 'landscape', name: '横屏776x402', width: 776, height: 402, touch: true },
  { key: 'pc', name: 'PC1280x800', width: 1280, height: 800, touch: false },
];
const EXPECT = {
  weekStart: '2026-12-25',
  status: 'in_progress',
  statusText: '赛事进行中 · 积分暂定',
  stages: [
    { stage: 1, date: '2026-12-25', id: 11, map: 'R1-000LFVQ', status: 'ongoing', text: '第 1 站 · 2026-12-25 · 进行中 · 本机暂无成绩' },
    { stage: 2, date: '2026-12-26', id: 12, map: 'R1-000LFVR', status: 'scheduled', text: '第 2 站 · 2026-12-26 · 尚未开始 · 本机暂无成绩' },
    { stage: 3, date: '2026-12-27', id: 13, map: 'R1-000LFVS', status: 'scheduled', text: '第 3 站 · 2026-12-27 · 尚未开始 · 本机暂无成绩' },
  ],
  boardEmpty: '本届暂时没有成绩。',
  mineEmpty: '本机本届尚无成绩。',
};
const results = [];
const artifacts = { playerKeys: [], tokenHashes: [], entriesExpected: [], screenshots: [] };
const env = {
  liveUrl: LIVE,
  sourceSha256: crypto.createHash('sha256').update(fs.readFileSync(path.join(ROOT, 'overdrive.html'))).digest('hex'),
  deployedHtmlSha256: null,
  browser: null,
  renderer: null,
  viewports: VIEWPORTS.map(v => `${v.name}(${v.width}x${v.height}${v.touch ? ',触控视口模拟' : ',桌面视口'})`),
  account: ACCOUNT_NO,
  challengeId: CHALLENGE_ID,
  mapCode: MAP_CODE,
  expected: EXPECT,
  bootRetries: [],
  notes: [
    '真实部署页面与真实云端 SDK/RPC/PostgreSQL 17.11；桌面 Chrome 视口模拟，非实体手机。',
    '当前线上周（2026-12-25 起）三站赛题均为 v1 且配置正常；三站 daily_best 当前均为 0 行，因此榜单为空、本人摘要为暂无成绩；不为测试修改或伪造赛题与成绩。',
    '每日分享使用页面注入的 navigator.share 捕获器替代系统原生分享面板；仅记录页面传入内容，不改产品逻辑。',
    '仅 2 组代表视口（竖屏未登录、PC 登录）真实点击每日「开始挑战」验证入口；生成带 LIVEWCUP25_ 前缀的合成 entry，验证后按精确条件清理；不提交成绩。',
    '外部 CDN SDK 冷加载偶发超过产品 10 秒等待窗口时（账号模块按设计降级隐藏账号入口），脚本记录并重载页面一次；仅当核心与账号入口均真实就绪后继续同组断言，不修改或放宽产品验收断言。',
  ],
};
try {
  const dep = path.join(ROOT, '.deploy-overdrive/index.html');
  if (fs.existsSync(dep)) env.deployedHtmlSha256 = crypto.createHash('sha256').update(fs.readFileSync(dep)).digest('hex');
} catch (_) {}

function check(item, ok, detail) {
  const d = typeof detail === 'string' ? detail : JSON.stringify(detail);
  results.push({ item, ok: !!ok, detail: d });
  console.log((ok ? 'OK   ' : 'FAIL ') + item + (ok ? '' : ' :: ' + d.slice(0, 900)));
}
const sha256 = s => crypto.createHash('sha256').update(String(s)).digest('hex');

async function newPage(browser, vp, playerKey) {
  const ctx = await browser.newContext({
    viewport: { width: vp.width, height: vp.height },
    hasTouch: vp.touch,
    isMobile: vp.touch,
    reducedMotion: 'reduce',
  });
  await ctx.addInitScript((key) => {
    window.__shares = [];
    try { if (!localStorage.getItem('nightshift-daily-player')) localStorage.setItem('nightshift-daily-player', key); } catch (_) {}
    try {
      Object.defineProperty(navigator, 'share', {
        configurable: true,
        value: async (data) => { window.__shares.push({ title: data && data.title, text: data && data.text, url: data && data.url }); },
      });
    } catch (_) {}
  }, playerKey);
  const page = await ctx.newPage();
  page.setDefaultTimeout(25000);
  const errs = [];
  const rpcCalls = [];
  const rpcResponses = [];
  page.on('pageerror', e => errs.push(String(e && e.message || e)));
  page.on('dialog', d => d.accept().catch(() => {}));
  page.on('request', r => {
    const u = r.url();
    const m = u.match(/\/rpc\/([A-Za-z0-9_]+)/);
    if (m) rpcCalls.push(m[1]);
  });
  page.on('response', resp => {
    const m = resp.url().match(/\/rpc\/([A-Za-z0-9_]+)/);
    if (!m) return;
    const entry = { name: m[1], status: resp.status(), json: null, done: false };
    entry.promise = resp.json().then(j => { entry.json = j; entry.done = true; return j; }).catch(() => { entry.done = true; return null; });
    rpcResponses.push(entry);
  });
  artifacts.playerKeys.push(playerKey);
  return { ctx, page, errs, rpcCalls, rpcResponses, playerKey };
}
async function waitReady(page) {
  await page.waitForFunction(() => {
    const d = document.getElementById('dailyButton');
    return !!window.OD && d && !d.hidden;
  }, null, { timeout: 60000 });
  try {
    await page.waitForFunction(() => {
      const a = document.getElementById('accountButton');
      return !!a && !a.hidden;
    }, null, { timeout: 15000 });
  } catch (_) {
    // 外部 CDN SDK 偶发冷加载超过产品 waitForSdk 的 10s 放弃窗口时，账号模块自行禁用；
    // 重新加载页面（SDK 已进入浏览器缓存）后仍要求核心与账号入口全部真实就绪才继续验证。
    const state = await page.evaluate(() => ({
      od: !!window.OD,
      sdk: typeof window.WorkBuddyCloud,
      dailyHidden: document.getElementById('dailyButton')?.hidden,
      acctHidden: document.getElementById('accountButton')?.hidden,
    }));
    env.bootRetries.push({ at: new Date().toISOString(), reason: 'accountButton hidden after SDK wait', state });
    await page.reload({ waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.waitForFunction(() => {
      const d = document.getElementById('dailyButton'), a = document.getElementById('accountButton');
      return !!window.OD && d && !d.hidden && a && !a.hidden;
    }, null, { timeout: 60000 });
  }
}
async function waitBoardLoaded(page) {
  await page.waitForFunction(() => {
    const d = document.getElementById('daily');
    if (!d || !d.open) return false;
    const meta = document.getElementById('dailyMeta')?.textContent || '';
    if (!meta || /正在获取|正在连接/.test(meta)) return false;
    const list = document.getElementById('dailyList')?.textContent || '';
    return !/正在读取排行榜/.test(list);
  }, null, { timeout: 30000 });
}
async function openDaily(page) {
  if (await page.evaluate(() => document.getElementById('daily').open)) await page.locator('#dailyClose').click();
  await page.locator('#dailyButton').click();
  await page.waitForFunction(() => document.getElementById('daily').open, null, { timeout: 15000 });
  await waitBoardLoaded(page);
  await page.waitForFunction(() => !document.getElementById('dailyStart').hidden && !document.getElementById('dailyShare').hidden, null, { timeout: 15000 });
}
async function login(page) {
  if (!(await page.evaluate(() => document.getElementById('accountMeta').textContent.includes('已登录')))) {
    if (!(await page.evaluate(() => document.getElementById('account').open))) {
      await page.locator('#accountButton').click();
      await page.waitForFunction(() => document.getElementById('account').open, null, { timeout: 10000 });
    }
    await page.selectOption('#acLoginType', 'ACCOUNT_NO');
    await page.fill('#acIdentity', String(ACCOUNT_NO));
    await page.fill('#acCode', PASSWORD);
    await page.locator('#acLogin').click();
    await page.waitForFunction((no) => {
      const m = document.getElementById('accountMeta')?.textContent || '';
      const p = JSON.parse(localStorage.getItem('nightshift-account-profile') || 'null');
      const s = JSON.parse(localStorage.getItem('nightshift-account-session') || 'null');
      return m.includes('已登录') && p && p.account_no === no && s && typeof s.token === 'string' && s.token.length > 0;
    }, ACCOUNT_NO, { timeout: 30000 });
  }
  if (await page.evaluate(() => document.getElementById('account').open)) {
    await page.locator('#accountClose').click();
    await page.waitForFunction(() => !document.getElementById('account').open, null, { timeout: 5000 });
  }
  const token = await page.evaluate(() => JSON.parse(localStorage.getItem('nightshift-account-session') || 'null')?.token || null);
  const tokenHash = token ? sha256(token) : null;
  if (tokenHash && !artifacts.tokenHashes.includes(tokenHash)) artifacts.tokenHashes.push(tokenHash);
  const meta = (await page.locator('#accountMeta').textContent()).trim();
  return { tokenHash, meta };
}
async function logout(page) {
  if (!(await page.evaluate(() => document.getElementById('account').open))) {
    await page.locator('#accountButton').click();
    await page.waitForFunction(() => document.getElementById('account').open, null, { timeout: 10000 });
  }
  await page.locator('#acLogout').click();
  await page.waitForFunction(() => document.getElementById('accountMeta').textContent.includes('未登录') && !localStorage.getItem('nightshift-account-session'), null, { timeout: 20000 });
  if (await page.evaluate(() => document.getElementById('account').open)) {
    await page.locator('#accountClose').click();
    await page.waitForFunction(() => !document.getElementById('account').open, null, { timeout: 5000 });
  }
  return true;
}
async function measure(page, sel) {
  await page.locator(sel).scrollIntoViewIfNeeded();
  return page.evaluate((sel) => {
    const dlgEl = document.getElementById('daily');
    const dlg = dlgEl.getBoundingClientRect();
    const el = document.querySelector(sel);
    const rect = el.getBoundingClientRect();
    const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
    return {
      visible: !el.hidden && rect.width > 0 && rect.height > 0,
      size: [Math.round(rect.width), Math.round(rect.height)],
      inViewport: rect.top >= -1 && rect.bottom <= innerHeight + 1 && rect.left >= -1 && rect.right <= innerWidth + 1,
      inDialogHoriz: rect.left >= dlg.left - 1 && rect.right <= dlg.right + 1,
      hit: hit === el || el.contains(hit) || (el.tagName === 'INPUT' && hit === el),
      overflowX: dlgEl.scrollWidth <= dlgEl.clientWidth + 1,
    };
  }, sel);
}
async function shot(page, name) {
  const file = path.join(SHOTS, name + '.png');
  await page.screenshot({ path: file });
  artifacts.screenshots.push(path.relative(ROOT, file));
}
async function lastResponse(s, name, fromIndex, timeout = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    const list = s.rpcResponses.slice(fromIndex).filter(x => x.name === name);
    if (list.length) {
      const entry = list[list.length - 1];
      await entry.promise;
      return entry;
    }
    await s.page.waitForTimeout(100);
  }
  return null;
}

(async () => {
  const t0 = Date.now();
  const proxy = process.env.HTTPS_PROXY || process.env.https_proxy || process.env.HTTP_PROXY || process.env.http_proxy;
  const browser = await chromium.launch({
    channel: 'chrome', headless: true,
    ...(proxy ? { proxy: { server: proxy, bypass: 'localhost,127.0.0.1' } } : {}),
    args: ['--ignore-gpu-blocklist', '--enable-gpu'],
  });
  env.browser = `Playwright ${require('playwright/package.json').version} + Chrome ${await browser.version()} headless (ANGLE/GPU)`;
  try {
    for (let vi = 0; vi < VIEWPORTS.length; vi++) {
      for (const loggedIn of [false, true]) {
        const vp = VIEWPORTS[vi];
        const tag = `${vp.name}${loggedIn ? '登录' : '未登录'}`;
        const stateTag = loggedIn ? 'IN' : 'OUT';
        const playerKey = `${KEY_PREFIX}${vp.key.toUpperCase()}_${stateTag}_01`;
        const s = await newPage(browser, vp, playerKey);
        const { page } = s;
        let logged = null;
        try {
          await page.goto(LIVE, { waitUntil: 'domcontentloaded', timeout: 60000 });
          await waitReady(page);
          if (vi === 0 && !env.renderer) {
            env.renderer = await page.evaluate(() => {
              try { const gl = document.createElement('canvas').getContext('webgl2'); const ext = gl && gl.getExtension('WEBGL_debug_renderer_info'); return gl && ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : null; } catch (_) { return null; }
            });
          }
          const sdkLoaded = await page.evaluate(() => typeof window.WorkBuddyCloud === 'object' && !!window.WorkBuddyCloud);
          if (loggedIn) {
            logged = await login(page);
            check(`${tag} 测试账号 ${ACCOUNT_NO} 真实登录（不修改存档/密码/名称）`, logged.meta.includes('已登录') && !!logged.tokenHash, { meta: logged.meta });
          } else {
            const meta = (await page.locator('#accountMeta').textContent()).trim();
            check(`${tag} 保持未登录状态`, meta.includes('未登录'), { meta });
          }

          // ---- 每日菜单初始状态 ----
          await openDaily(page);
          const init = await page.evaluate(() => ({
            meta: document.getElementById('dailyMeta').textContent,
            code: document.getElementById('dailyCode').textContent,
            startHidden: document.getElementById('dailyStart').hidden,
            shareHidden: document.getElementById('dailyShare').hidden,
            consentHidden: document.getElementById('dailyGhostConsentWrap').hidden,
            consentChecked: document.getElementById('dailyGhostConsent').checked,
            manageHidden: document.getElementById('dailyGhostManage').hidden,
            targetHidden: document.getElementById('dailyTargetShare').hidden,
            rows: document.querySelectorAll('#dailyList .row').length,
            listText: document.getElementById('dailyList').textContent.trim(),
            cupHidden: document.getElementById('weekendCupPanel').hidden,
            cupExpanded: document.getElementById('weekendCupButton').getAttribute('aria-expanded'),
            cupVisible: !document.getElementById('weekendCupButton').hidden,
            overflow: document.getElementById('daily').scrollWidth <= document.getElementById('daily').clientWidth + 1,
          }));
          check(`${tag} 每日面板加载当前赛题 ${MAP_CODE}、显示每日开始/分享入口，且周末杯默认隐藏不自动查询`,
            sdkLoaded && init.code.includes(MAP_CODE) && /单圈计时/.test(init.meta) &&
            !init.startHidden && !init.shareHidden && init.cupVisible && init.cupHidden && init.cupExpanded === 'false' &&
            !s.rpcCalls.includes('get_weekend_cup') && init.overflow,
            { sdkLoaded, init, rpcCalls: [...new Set(s.rpcCalls)] });
          check(`${tag} 空榜真实数据：今日榜单显示「今天还没有成绩」、无榜单目标按钮；${loggedIn ? '登录态显示公开影子勾选（默认关闭）与管理入口' : '未登录隐藏公开影子登录专属入口'}`,
            init.rows === 0 && init.listText === '今天还没有成绩，抢占榜首。' && init.targetHidden === true &&
            (loggedIn ? (!init.consentHidden && !init.consentChecked && !init.manageHidden)
              : (init.consentHidden === true && init.manageHidden === true)),
            { rows: init.rows, listText: init.listText, targetHidden: init.targetHidden, consentHidden: init.consentHidden, consentChecked: init.consentChecked, manageHidden: init.manageHidden });

          const cupBtn = await measure(page, '#weekendCupButton');
          check(`${tag} 周末三站杯按钮可滚动到达、尺寸≥44px、弹窗内可点击`,
            cupBtn.visible && cupBtn.size[0] >= 44 && cupBtn.size[1] >= 44 && cupBtn.inViewport && cupBtn.inDialogHoriz && cupBtn.hit && cupBtn.overflowX,
            cupBtn);
          await shot(page, `${vi}-${vp.key}-${stateTag}-closed`);

          // ---- 展开周末三站杯：核对真实 RPC 与界面 ----
          const cupRespFrom = s.rpcResponses.length;
          const cupCallsFrom = s.rpcCalls.length;
          await page.locator('#weekendCupButton').click();
          await page.waitForFunction(() => {
            const p = document.getElementById('weekendCupPanel'), st = document.getElementById('weekendCupStatus');
            return p && !p.hidden && st && st.textContent && st.textContent !== '正在读取赛事…';
          }, null, { timeout: 20000 });
          const resp = await lastResponse(s, 'get_weekend_cup', cupRespFrom, 15000);
          const api = resp && resp.json;
          const newCalls = s.rpcCalls.slice(cupCallsFrom);
          const apiOk = !!api && api.week_start === EXPECT.weekStart && api.status === EXPECT.status &&
            Array.isArray(api.stages) && api.stages.length === 3 &&
            api.stages.every((st, i) => st.stage === EXPECT.stages[i].stage && st.date === EXPECT.stages[i].date &&
              st.challenge_id === EXPECT.stages[i].id && st.map_code === EXPECT.stages[i].map && st.status === EXPECT.stages[i].status) &&
            Array.isArray(api.leaderboard) && api.leaderboard.length === 0 && api.mine === null;
          check(`${tag} 展开周末杯调用真实 get_weekend_cup：返回当前周 2026-12-25、三站 v1 赛题、in_progress、空榜与 mine=null`,
            resp && resp.status === 200 && apiOk,
            { status: resp && resp.status, api });
          const ui = await page.evaluate((key) => ({
            title: document.getElementById('weekendCupTitle').textContent,
            status: document.getElementById('weekendCupStatus').textContent,
            stages: [...document.querySelectorAll('#weekendCupStages > div')].map(e => e.textContent),
            boardText: document.getElementById('weekendCupBoard').textContent.trim(),
            boardRows: document.querySelectorAll('#weekendCupBoard > div').length,
            mine: document.getElementById('weekendCupMine').textContent.trim(),
            panelText: document.getElementById('weekendCupPanel').innerText,
            hidden: document.getElementById('weekendCupPanel').hidden,
            expanded: document.getElementById('weekendCupButton').getAttribute('aria-expanded'),
            hasKey: document.getElementById('weekendCupPanel').innerText.includes(key),
          }), playerKey);
          check(`${tag} 周末杯界面与真实返回逐项一致：标题/状态/三站日期状态/空榜/本人摘要/说明，且不泄露原始游客 key`,
            ui.title === `周末三站杯 · ${EXPECT.weekStart} 起` && ui.status === EXPECT.statusText &&
            JSON.stringify(ui.stages) === JSON.stringify(EXPECT.stages.map(x => x.text)) &&
            ui.boardText === EXPECT.boardEmpty && ui.boardRows === 0 && ui.mine === EXPECT.mineEmpty &&
            ui.panelText.includes('积分基于本设备游客成绩') && !ui.hasKey && !/WCUP_/.test(ui.panelText) &&
            !ui.hidden && ui.expanded === 'true',
            ui);
          check(`${tag} 展开仅新增 1 次 get_weekend_cup 只读查询，无领证/提交/写入类 RPC`,
            newCalls.filter(n => n === 'get_weekend_cup').length === 1 &&
            !newCalls.some(n => /claim_entry|submit_result|create_friend_target|get_public_ghost|revoke_public_ghost|list_my_public_ghosts/.test(n)),
            { newCalls });
          await shot(page, `${vi}-${vp.key}-${stateTag}-cup`);

          // ---- 布局滚动与折叠 ----
          const foot = await page.evaluate(() => {
            const p = document.querySelector('#weekendCupPanel > p:last-child');
            p.scrollIntoView({ block: 'center' });
            const r = p.getBoundingClientRect(), d = document.getElementById('daily').getBoundingClientRect();
            return {
              text: p.textContent,
              visible: r.top >= -1 && r.bottom <= innerHeight + 1 && r.left >= d.left - 1 && r.right <= d.right + 1,
              overflow: document.getElementById('daily').scrollWidth <= document.getElementById('daily').clientWidth + 1,
            };
          });
          check(`${tag} 周末杯说明可滚动到达、在弹窗内且弹窗无横向溢出`,
            foot.visible && foot.overflow && /仅供娱乐比较/.test(foot.text), foot);
          await shot(page, `${vi}-${vp.key}-${stateTag}-cup-scrolled`);
          const cupBtnAfter = await measure(page, '#weekendCupButton');
          check(`${tag} 滚动后周末杯按钮仍可到达并点击`, cupBtnAfter.inViewport && cupBtnAfter.hit && cupBtnAfter.inDialogHoriz, cupBtnAfter);
          await page.locator('#weekendCupButton').click();
          await page.waitForFunction(() => document.getElementById('weekendCupPanel').hidden, null, { timeout: 5000 });
          const collapsed = await page.evaluate(() => ({
            hidden: document.getElementById('weekendCupPanel').hidden,
            expanded: document.getElementById('weekendCupButton').getAttribute('aria-expanded'),
            startVisible: !document.getElementById('dailyStart').hidden,
            shareVisible: !document.getElementById('dailyShare').hidden,
            dialogOpen: document.getElementById('daily').open,
          }));
          check(`${tag} 再次点击折叠周末杯：面板恢复隐藏、aria-expanded=false、每日入口保持可用`,
            collapsed.hidden && collapsed.expanded === 'false' && collapsed.startVisible && collapsed.shareVisible && collapsed.dialogOpen, collapsed);

          // ---- 公开影子/好友目标入口与旧每日分享 ----
          if (loggedIn) {
            const manFrom = s.rpcResponses.length;
            const callsBeforeManage = s.rpcCalls.length;
            await page.locator('#dailyGhostManage').click();
            await page.waitForFunction(() => /当前没有有效的公开影子|请先登录|正在读取/.test(document.getElementById('dailyGhostState').textContent), null, { timeout: 15000 });
            await page.waitForFunction(() => !/正在读取/.test(document.getElementById('dailyGhostState').textContent), null, { timeout: 15000 });
            const manResp = await lastResponse(s, 'list_my_public_ghosts', manFrom, 10000);
            const manState = (await page.locator('#dailyGhostState').textContent()).trim();
            const manCalls = s.rpcCalls.slice(callsBeforeManage);
            check(`${tag} 公开影子入口真实只读查询：当前无有效影子，无撤销/提交/领证调用`,
              manResp && manResp.status === 200 && manResp.json && manResp.json.valid === true &&
              Array.isArray(manResp.json.items) && manResp.json.items.length === 0 &&
              manState === '当前没有有效的公开影子。' &&
              manCalls.includes('list_my_public_ghosts') &&
              !manCalls.some(n => /revoke_public_ghost|submit_result|claim_entry/.test(n)),
              { manResp: manResp && { status: manResp.status, json: manResp.json }, manState, manCalls });
            await shot(page, `${vi}-${vp.key}-${stateTag}-ghost-empty`);
          } else {
            const ghostUi = await page.evaluate(() => ({
              consentHidden: document.getElementById('dailyGhostConsentWrap').hidden,
              manageHidden: document.getElementById('dailyGhostManage').hidden,
              listText: document.getElementById('dailyGhostList').textContent,
            }));
            check(`${tag} 未登录不显示公开影子勾选与管理入口`,
              ghostUi.consentHidden && ghostUi.manageHidden && ghostUi.listText.trim() === '' &&
              !s.rpcCalls.includes('list_my_public_ghosts') && !s.rpcCalls.includes('revoke_public_ghost'), ghostUi);
          }

          const shareFrom = await page.evaluate(() => window.__shares.length);
          await page.locator('#dailyShare').click();
          await page.waitForFunction((n) => window.__shares.length > n, shareFrom, { timeout: 15000 });
          const share = await page.evaluate(() => window.__shares[window.__shares.length - 1]);
          const shareRaw = `${share && share.url ? share.url : ''}\n${share && share.text ? share.text : ''}`;
          const urlMatch = shareRaw.match(/https?:\/\/[^\s]+/);
          const su = urlMatch ? new URL(urlMatch[0]) : null;
          const keys = su ? [...su.searchParams.keys()].sort() : [];
          const shareState = (await page.locator('#dailyShareState').textContent()).trim();
          check(`${tag} 每日挑战旧分享入口可用：仅含 sharecode+share 链接，不含 target/ghost/身份/令牌`,
            !!su && su.origin === LIVE_ORIGIN && su.pathname === '/' &&
            keys.join(',') === 'share,sharecode' &&
            su.searchParams.get('sharecode') === SHARECODE && su.searchParams.get('share') === `${CHALLENGE_ID}.1` &&
            !/target=|ghost=|LIVEWCUP25_|token/i.test(shareRaw) && /已通过系统分享/.test(shareState),
            { keys, href: su && su.href, shareState });
          // 好友目标：当前日榜为空，无榜单行与目标按钮；不伪造成绩；仅确认按钮保持隐藏且未发起目标 RPC
          const targetUi = await page.evaluate(() => ({
            targetHidden: document.getElementById('dailyTargetShare').hidden,
            rows: document.querySelectorAll('#dailyList .row').length,
            rowButtons: document.querySelectorAll('#dailyList .row button').length,
          }));
          check(`${tag} 好友目标入口在空榜下不显示目标按钮，且未调用目标 RPC（如实记录未在线生成目标）`,
            targetUi.targetHidden && targetUi.rows === 0 && targetUi.rowButtons === 0 &&
            !s.rpcCalls.includes('create_friend_target') && !s.rpcCalls.includes('get_friend_target'), targetUi);

          // ---- 代表视口实际点击每日开始（生成可清理的合成 entry，不提交成绩）----
          const doStart = (vp.key === 'portrait' && !loggedIn) || (vp.key === 'pc' && loggedIn);
          if (doStart) {
            const claimFrom = s.rpcResponses.length;
            await page.locator('#dailyStart').click();
            await page.waitForFunction(() => !document.getElementById('daily').open && !document.getElementById('pause').hidden, null, { timeout: 20000 });
            const claimResp = await lastResponse(s, 'claim_entry', claimFrom, 15000);
            const racing = await page.evaluate(() => ({
              pauseVisible: !document.getElementById('pause').hidden,
              dailyClosed: !document.getElementById('daily').open,
              homeHidden: document.getElementById('home').hidden,
            }));
            const claimOk = claimResp && claimResp.status === 200 && claimResp.json && typeof claimResp.json.token === 'string' && claimResp.json.token.length > 0;
            check(`${tag} 每日挑战入口真实可用：claim_entry 成功并进入比赛（合成 player_key，稍后精确清理）`,
              claimOk && racing.pauseVisible && racing.dailyClosed && racing.homeHidden,
              { status: claimResp && claimResp.status, hasToken: !!(claimResp && claimResp.json && claimResp.json.token), racing });
            artifacts.entriesExpected.push({ playerKey, challengeId: CHALLENGE_ID, entryTokenHash: sha256(claimResp?.json?.token || '') });
            await shot(page, `${vi}-${vp.key}-${stateTag}-race`);
            await page.locator('#pause').click();
            await page.waitForFunction(() => document.getElementById('panel').open, null, { timeout: 10000 });
            await page.locator('#exit').click();
            await page.waitForFunction(() => document.getElementById('pause').hidden && !document.getElementById('home').hidden && !document.getElementById('dailyButton').hidden, null, { timeout: 10000 });
          }

          // ---- 收尾：关闭每日面板，登录态退出撤销会话 ----
          if (await page.evaluate(() => document.getElementById('daily').open)) {
            await page.locator('#dailyClose').click();
            await page.waitForFunction(() => !document.getElementById('daily').open, null, { timeout: 5000 });
          }
          if (loggedIn) {
            const outOk = await logout(page);
            const metaAfter = (await page.locator('#accountMeta').textContent()).trim();
            check(`${tag} 退出登录并撤销会话`, outOk && metaAfter.includes('未登录'), { metaAfter });
          }
          check(`${tag} 本组无页面脚本错误`, s.errs.length === 0, { errors: s.errs });
        } catch (e) {
          check(`${tag} 流程异常`, false, { error: e.message, stack: (e.stack || '').split('\n').slice(1, 4) });
          try { if (loggedIn && await page.evaluate(() => document.getElementById('accountMeta')?.textContent.includes('已登录'))) await logout(page); } catch (_) {}
        } finally {
          try { await s.ctx.close(); } catch (_) {}
        }
      }
    }
  } finally {
    try { await browser.close(); } catch (_) {}
  }
  env.passed = results.filter(x => x.ok).length;
  env.total = results.length;
  env.failed = results.filter(x => !x.ok).map(x => x.item);
  env.elapsedMs = Date.now() - t0;
  env.elapsedSec = +((Date.now() - t0) / 1000).toFixed(1);
  env.finishedAt = new Date().toISOString();
  fs.mkdirSync(OUTDIR, { recursive: true });
  fs.writeFileSync(OUT, JSON.stringify({ env, artifacts, results }, null, 2));
  console.log(`\n${env.passed}/${env.total} checks passed in ${env.elapsedSec}s`);
  if (env.passed !== env.total) process.exitCode = 1;
})().catch(e => {
  console.error('FATAL', e && e.stack || e);
  env.fatal = String(e && e.message || e);
  env.passed = results.filter(x => x.ok).length;
  env.total = results.length;
  env.failed = results.filter(x => !x.ok).map(x => x.item);
  env.elapsedMs = 0;
  fs.mkdirSync(OUTDIR, { recursive: true });
  fs.writeFileSync(OUT, JSON.stringify({ env, artifacts, results }, null, 2));
  process.exitCode = 1;
});
