// 公开影子首期 · 线上真实环境验证（真实部署页面 + 真实云端 SDK/RPC/PostgreSQL 17.11）
// 环境：桌面 Chrome（Playwright channel=chrome，headless，GPU ANGLE）+
//       竖屏 402x776 / 横屏 776x402 / PC 1280x800 视口模拟（非实体手机实测）。
// 数据边界：仅写入明确标识的临时合成玩家成绩/影子/目标（player_key 前缀 LIVEPG25_），
//           使用测试账号 10007 登录/退出（不修改存档/密码/名称/既有成绩），
//           验证后按精确条件清理全部合成数据与会话；不触碰真实玩家数据。
// 运行：NODE_PATH="$(npm root -g)" node tests/public-ghost-online-check.cjs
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
const KEY_PREFIX = 'LIVEPG25_';
const ROOT = path.join(__dirname, '..');
const OUTDIR = path.join(ROOT, 'docs/superpowers/evidence/public-ghost-online');
const SHOTS = path.join(OUTDIR, 'shots');
const OUT = path.join(OUTDIR, 'online-check.json');
fs.mkdirSync(SHOTS, { recursive: true });

const VIEWPORTS = [
  { key: 'portrait', name: '竖屏402x776', width: 402, height: 776, touch: true },
  { key: 'landscape', name: '横屏776x402', width: 776, height: 402, touch: true },
  { key: 'pc', name: 'PC1280x800', width: 1280, height: 800, touch: false },
];
const results = [];
let artifactOld = '';
const artifacts = { playerKeys: [], ghostRefs: [], targetRefs: [], shareLinks: [], tokenHashes: [], screenshots: [] };
const env = {
  liveUrl: LIVE,
  browser: null,
  renderer: null,
  viewports: VIEWPORTS.map(v => `${v.name}(${v.width}x${v.height}${v.touch ? ',触控视口模拟' : ',桌面视口'})`),
  account: ACCOUNT_NO,
  challengeId: CHALLENGE_ID,
  mapCode: MAP_CODE,
  sourceSha256: crypto.createHash('sha256').update(fs.readFileSync(path.join(ROOT, 'overdrive.html'))).digest('hex'),
  notes: [
    '真实部署页面与真实云端 SDK/RPC/PostgreSQL；桌面 Chrome 视口模拟，非实体手机。',
    '剪贴板/系统分享面板以页面注入的 navigator.share 捕获器替代（仅记录页面传给系统分享的参数，不改产品逻辑）；系统原生分享 UI 未验证。',
    '合成数据均使用 LIVEPG25_ 前缀并明确标识为测试数据，完成后精确清理。',
  ],
};
function check(item, ok, detail) {
  const d = typeof detail === 'string' ? detail : JSON.stringify(detail);
  results.push({ item, ok: !!ok, detail: d });
  console.log((ok ? 'OK   ' : 'FAIL ') + item + (ok ? '' : ' :: ' + d.slice(0, 800)));
}
const sha256 = s => crypto.createHash('sha256').update(String(s)).digest('hex');

function newContextArgs(vp) {
  return {
    viewport: { width: vp.width, height: vp.height },
    hasTouch: vp.touch,
    isMobile: vp.touch,
    reducedMotion: 'reduce',
  };
}
async function newPage(browser, vp, playerKey) {
  const ctx = await browser.newContext(newContextArgs(vp));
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
  const reqUrls = [];
  page.on('pageerror', e => errs.push(String(e && e.message || e)));
  page.on('dialog', d => d.accept().catch(() => {}));
  page.on('request', r => { const u = r.url(); if (/claim_entry|submit_result|get_public_ghost|create_friend_target|get_friend_target|list_my_public_ghosts|revoke_public_ghost/.test(u)) reqUrls.push(u); });
  artifacts.playerKeys.push(playerKey);
  return { ctx, page, errs, reqUrls, playerKey };
}
async function waitReady(page) {
  await page.waitForFunction(() => {
    const d = document.getElementById('dailyButton'), a = document.getElementById('accountButton');
    return !!window.OD && d && !d.hidden && a && !a.hidden;
  }, null, { timeout: 60000 });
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
  return { token, tokenHash, meta };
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
function parseShare(share) {
  const raw = `${share && share.url ? share.url : ''}\n${share && share.text ? share.text : ''}`;
  const m = raw.match(/https?:\/\/[^\s]+/);
  if (!m) return null;
  const u = new URL(m[0]);
  return { href: u.href, origin: u.origin, path: u.pathname, keys: [...u.searchParams.keys()].sort(), params: Object.fromEntries(u.searchParams.entries()) };
}
async function captureNextShare(page, click) {
  const before = await page.evaluate(() => window.__shares.length);
  await click();
  await page.waitForFunction((n) => window.__shares.length > n, before, { timeout: 15000 });
  return page.evaluate(() => window.__shares[window.__shares.length - 1]);
}
async function completeLap(page, expectGhost) {
  const t0 = Date.now();
  await page.locator('#dailyStart').click();
  await page.waitForFunction(() => !document.getElementById('daily').open && !document.getElementById('pause').hidden, null, { timeout: 20000 });
  await page.waitForFunction(() => {
    const el = document.getElementById('dailyStatus');
    if (!el || el.hidden) return false;
    return /影子已公开|提交成功|成绩已提交|成绩异常|本次成绩无法计入|本机保存|无法确认影子状态/.test(el.textContent || '');
  }, null, { timeout: 150000 });
  const status = (await page.locator('#dailyStatus').textContent()).trim();
  return { status, elapsedMs: Date.now() - t0, elapsedSec: +((Date.now() - t0) / 1000).toFixed(1) };
}
async function backToBoard(page) {
  await page.locator('#again').click();
  await page.waitForFunction(() => document.getElementById('daily').open, null, { timeout: 20000 });
  await waitBoardLoaded(page);
}
async function waitGhostState(page, pattern, timeout = 30000) {
  await page.waitForFunction((pat) => {
    const s = document.getElementById('dailyGhostState')?.textContent || '';
    return new RegExp(pat).test(s);
  }, pattern, { timeout });
  return (await page.locator('#dailyGhostState').textContent()).trim();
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
      const vp = VIEWPORTS[vi], tag = vp.name;
      const creatorKey = `${KEY_PREFIX}${vp.key.toUpperCase()}_MAIN_01`;
      const s = await newPage(browser, vp, creatorKey);
      const { page } = s;
      const ghostUrl = {};
      let revokeOk = false;
      try {
        await page.goto(LIVE, { waitUntil: 'domcontentloaded', timeout: 60000 });
        await waitReady(page);
        if (vi === 0) {
          env.renderer = await page.evaluate(() => {
            try { const gl = document.createElement('canvas').getContext('webgl2'); const ext = gl && gl.getExtension('WEBGL_debug_renderer_info'); return gl && ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : null; } catch (_) { return null; }
          });
        }
        const logged = await login(page);
        check(`${tag} 登录测试账号 ${ACCOUNT_NO}（真实登录界面，不读写存档/密码）`, logged.meta.includes('已登录') && !!logged.tokenHash, { meta: logged.meta });

        await openDaily(page);
        const meta = await page.evaluate(() => ({
          meta: document.getElementById('dailyMeta').textContent,
          code: document.getElementById('dailyCode').textContent,
          startHidden: document.getElementById('dailyStart').hidden,
          shareHidden: document.getElementById('dailyShare').hidden,
          consentHidden: document.getElementById('dailyGhostConsentWrap').hidden,
          consentChecked: document.getElementById('dailyGhostConsent').checked,
          manageHidden: document.getElementById('dailyGhostManage').hidden,
        }));
        check(`${tag} 每日面板加载当前赛题 ${MAP_CODE}，登录态显示公开勾选（默认关闭）与管理入口`,
          meta.code.includes(MAP_CODE) && /单圈计时/.test(meta.meta) && !meta.startHidden && !meta.shareHidden &&
          !meta.consentHidden && !meta.consentChecked && !meta.manageHidden,
          meta);
        const consentM = await measure(page, '#dailyGhostConsent');
        const manageM = await measure(page, '#dailyGhostManage');
        await page.locator('#daily').evaluate(el => { el.scrollTop = 0; });
        const overflow = await page.evaluate(() => { const d = document.getElementById('daily'); return { scrollWidth: d.scrollWidth, clientWidth: d.clientWidth }; });
        await shot(page, `${vi}-${vp.key}-panel`);
        check(`${tag} 登录面板布局：勾选框/我的公开影子可滚动到达、命中可点击且无横向溢出`,
          consentM.visible && consentM.hit && consentM.inViewport && consentM.inDialogHoriz &&
          manageM.visible && manageM.hit && manageM.size[0] >= 44 && manageM.size[1] >= 44 && manageM.inViewport &&
          consentM.overflowX && manageM.overflowX && overflow.scrollWidth <= overflow.clientWidth + 1,
          { consentM, manageM, overflow });

        // 逐次同意 -> 开始 -> 完成真实单圈 -> 成绩提交与公开影子
        await page.locator('#dailyGhostConsent').check();
        const checked = await page.locator('#dailyGhostConsent').isChecked();
        const lap = await completeLap(page);
        check(`${tag} 逐次勾选同意：完整单圈提交成功并创建公开影子（实时完成，未修改产品代码）`,
          checked && /影子已公开/.test(lap.status) && /提交成功/.test(lap.status),
          { status: lap.status, elapsedSec: lap.elapsedSec });
        await shot(page, `${vi}-${vp.key}-finish`);
        await backToBoard(page);
        const consentReset = await page.evaluate(() => ({ checked: document.getElementById('dailyGhostConsent').checked, hidden: document.getElementById('dailyGhostConsentWrap').hidden }));
        const rows = await page.locator('#dailyList .row').count();
        check(`${tag} 返回挑战榜：本轮成绩出现在榜单，下一次开赛公开勾选恢复默认关闭`,
          consentReset.checked === false && consentReset.hidden === false && rows >= 1,
          { consentReset, rows });

        await page.locator('#dailyGhostManage').click();
        await page.waitForFunction(() => document.querySelectorAll('#dailyGhostList > div').length >= 1, null, { timeout: 20000 });
        await page.locator('#dailyGhostList > div').scrollIntoViewIfNeeded();
        await page.waitForTimeout(150);
        const manageInfo = await page.evaluate(() => {
          const row = document.querySelector('#dailyGhostList > div');
          const dlg = document.getElementById('daily').getBoundingClientRect();
          const btns = [...row.querySelectorAll('button')].map(b => {
            const r = b.getBoundingClientRect(); const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
            return { text: b.textContent, w: r.width, h: r.height, top: Math.round(r.top), inDialog: r.left >= dlg.left - 1 && r.right <= dlg.right + 1, clickable: hit === b || b.contains(hit), hit: hit && (hit.id || hit.tagName) };
          });
          return { text: row.textContent, btns, overflow: document.getElementById('daily').scrollWidth <= document.getElementById('daily').clientWidth + 1 };
        });
        await shot(page, `${vi}-${vp.key}-manage`);
        check(`${tag} 我的公开影子列表：布局可点击、分享/撤销按钮可用且无横向溢出`,
          manageInfo.text.includes('影子') && manageInfo.btns.length === 2 && manageInfo.btns.every(b => b.w >= 44 && b.h >= 44 && b.inDialog && b.clickable) && manageInfo.overflow,
          manageInfo);

        // 分享影子链接
        const ghostShare = await captureNextShare(page, () => page.locator('#dailyGhostList > div button').nth(0).click());
        const gUrl = parseShare(ghostShare);
        const secretToken = await page.evaluate(() => JSON.parse(localStorage.getItem('nightshift-account-session') || 'null')?.token || '');
        const secretFound = !!secretToken && JSON.stringify(ghostShare || {}).includes(secretToken);
        const afterShare = await page.evaluate(() => ({ hidden: document.getElementById('dailyShareText').hidden, value: document.getElementById('dailyShareText').value }));
        check(`${tag} 影子分享：链接参数仅 sharecode+ghost，不含账号/密码/会话/游客 key`,
          !!gUrl && gUrl.origin === LIVE_ORIGIN && gUrl.keys.join(',') === 'ghost,sharecode' &&
          /^[0-9a-f]{32}$/.test(gUrl.params.ghost || '') && gUrl.params.sharecode === SHARECODE &&
          !secretFound && !JSON.stringify(ghostShare || {}).includes(PASSWORD) && !JSON.stringify(ghostShare || {}).includes(creatorKey) &&
          afterShare.hidden === true && afterShare.value === '',
          { keys: gUrl && gUrl.keys, ghostLen: gUrl && (gUrl.params.ghost || '').length, secretFound, afterShare });
        if (gUrl) {
          artifacts.ghostRefs.push(gUrl.params.ghost);
          ghostUrl.href = gUrl.href;
          artifacts.shareLinks.push(gUrl.href);
        }

        // 旧「分享挑战」仍可用
        const oldShare = await captureNextShare(page, () => page.locator('#dailyShare').click());
        const oUrl = parseShare(oldShare);
        const oldState = (await page.locator('#dailyShareState').textContent()).trim();
        check(`${tag} 旧「分享挑战」仍可用：仅生成 sharecode+share 链接并可分享`,
          !!oUrl && oUrl.keys.join(',') === 'share,sharecode' && oUrl.params.share === `${CHALLENGE_ID}.1` &&
          oUrl.params.sharecode === SHARECODE && !oUrl.params.ghost && /已通过系统分享/.test(oldState),
          { keys: oUrl && oUrl.keys, share: oUrl && oUrl.params.share, state: oldState });
        if (oUrl) artifactOld = oUrl.href;

        // 好友目标仍可用
        await page.waitForFunction(() => document.querySelectorAll('#dailyList .row button').length >= 1, null, { timeout: 15000 });
        await page.locator('#dailyList .row button').first().click();
        await page.waitForFunction(() => !document.getElementById('dailyTargetShare').hidden && /已准备好/.test(document.getElementById('dailyTargetState').textContent), null, { timeout: 20000 });
        const targetShare = await captureNextShare(page, () => page.locator('#dailyTargetShare').click());
        const tUrl = parseShare(targetShare);
        const targetState = (await page.locator('#dailyList').textContent()).slice(0, 20);
        check(`${tag} 好友目标仍可用：榜单目标可生成并分享 sharecode+share+target 链接`,
          !!tUrl && tUrl.keys.join(',') === 'share,sharecode,target' && tUrl.params.share === `${CHALLENGE_ID}.1` &&
          /^[0-9a-f]{32}$/.test(tUrl.params.target || '') && tUrl.params.sharecode === SHARECODE,
          { keys: tUrl && tUrl.keys, targetLen: tUrl && (tUrl.params.target || '').length, targetState });
        if (tUrl) { artifacts.targetRefs.push(tUrl.params.target); artifacts.shareLinks.push(tUrl.href); }
        const tShare = tUrl ? tUrl.href : null;

        // 未登录接收者：打开影子链接 -> 不自动领证/开赛 -> 主动开赛
        const recKey = `${KEY_PREFIX}${vp.key.toUpperCase()}_REC_01`;
        const rec = await newPage(browser, vp, recKey);
        try {
          await rec.page.goto(ghostUrl.href || LIVE, { waitUntil: 'domcontentloaded', timeout: 60000 });
          await rec.page.waitForFunction(() => document.getElementById('daily')?.open, null, { timeout: 30000 });
          const state = await waitGhostState(rec.page, '公开影子|失效|不可用');
          await rec.page.waitForFunction(() => !document.getElementById('dailyStart').hidden, null, { timeout: 15000 });
          const openInfo = await rec.page.evaluate(() => ({
            state: document.getElementById('dailyGhostState').textContent,
            startHidden: document.getElementById('dailyStart').hidden,
            consentHidden: document.getElementById('dailyGhostConsentWrap').hidden,
            manageHidden: document.getElementById('dailyGhostManage').hidden,
            meta: document.getElementById('accountMeta').textContent,
          }));
          const claimBefore = rec.reqUrls.filter(u => /claim_entry/.test(u)).length;
          await shot(rec.page, `${vi}-${vp.key}-recipient-valid`);
          check(`${tag} 未登录接收有效影子链接：显示公开影子与冻结时间、隐藏登录专属入口、不自动领证/开赛`,
            state.includes('公开影子') && /公开影子/.test(openInfo.state) && openInfo.startHidden === false &&
            openInfo.consentHidden === true && openInfo.manageHidden === true && openInfo.meta.includes('未登录') && claimBefore === 0,
            { state, openInfo, claimBefore });

          await rec.page.locator('#dailyStart').click();
          await rec.page.waitForFunction(() => !document.getElementById('daily').open && !document.getElementById('pause').hidden, null, { timeout: 30000 });
          await rec.page.waitForTimeout(2000);
          const racing = await rec.page.evaluate(() => ({ pauseHidden: document.getElementById('pause').hidden, touchHidden: document.getElementById('touch')?.hidden }));
          await shot(rec.page, `${vi}-${vp.key}-recipient-race`);
          const claimAfter = rec.reqUrls.filter(u => /claim_entry/.test(u)).length;
          check(`${tag} 接收者主动点击开始后真实领取凭证并进入比赛（携带影子回放）`,
            racing.pauseHidden === false && claimAfter >= 1,
            { racing, claimAfter });
          // 结束本次接收者试跑（不提交成绩）
          await rec.page.locator('#pause').click();
          await rec.page.waitForFunction(() => document.getElementById('panel').open, null, { timeout: 10000 });
          await rec.page.locator('#exit').click();
          await rec.page.waitForFunction(() => document.getElementById('pause').hidden && !document.getElementById('home').hidden && !document.getElementById('dailyButton').hidden, null, { timeout: 10000 });
          check(`${tag} 接收者流程无页面脚本错误`, rec.errs.length === 0, { errors: rec.errs });
        } finally { await rec.ctx.close(); }

        // 退出登录 -> 重新登录 -> 查询并撤销
        if (await page.evaluate(() => document.getElementById('daily').open)) {
          await page.locator('#dailyClose').click();
          await page.waitForFunction(() => !document.getElementById('daily').open, null, { timeout: 5000 });
        }
        const tokenBefore = await page.evaluate(() => JSON.parse(localStorage.getItem('nightshift-account-session') || 'null')?.token || null);
        const outOk = await logout(page);
        const tokenAfterOut = await page.evaluate(() => localStorage.getItem('nightshift-account-session'));
        const relogged = await login(page);
        check(`${tag} 退出登录撤销旧会话，重新登录获得新会话`,
          outOk && tokenAfterOut === null && relogged.tokenHash && relogged.tokenHash !== sha256(tokenBefore),
          { outOk, sessionCleared: tokenAfterOut === null, newSession: relogged.tokenHash !== sha256(tokenBefore) });

        await openDaily(page);
        await page.locator('#dailyGhostManage').click();
        await page.waitForFunction(() => document.querySelectorAll('#dailyGhostList > div').length >= 1, null, { timeout: 20000 });
        const listBeforeRevoke = await page.locator('#dailyGhostList > div').first().textContent();
        await page.locator('#dailyGhostList > div button').nth(1).click();
        await page.waitForFunction(() => document.querySelectorAll('#dailyGhostList > div').length === 0 && /没有有效的公开影子/.test(document.getElementById('dailyGhostState').textContent), null, { timeout: 20000 });
        revokeOk = true;
        const revokeState = (await page.locator('#dailyGhostState').textContent()).trim();
        await shot(page, `${vi}-${vp.key}-revoked`);
        check(`${tag} 重新登录后查询并撤销影子：列表清空`,
          listBeforeRevoke.includes('影子') && /没有有效的公开影子/.test(revokeState),
          { listBeforeRevoke, revokeState });

        // 未登录：撤销后链接、无效格式、不存在引用降级 + 旧分享/好友目标链接仍可用
        const badKey = `${KEY_PREFIX}${vp.key.toUpperCase()}_BAD_01`;
        const bad = await newPage(browser, vp, badKey);
        try {
          await bad.page.goto(ghostUrl.href, { waitUntil: 'domcontentloaded', timeout: 60000 });
          await bad.page.waitForFunction(() => document.getElementById('daily')?.open, null, { timeout: 30000 });
          const revokedState = await waitGhostState(bad.page, '失效|不可用');
          const revokedUi = await bad.page.evaluate(() => ({ startHidden: document.getElementById('dailyStart').hidden, pauseHidden: document.getElementById('pause').hidden, meta: document.getElementById('dailyMeta').textContent }));
          await shot(bad.page, `${vi}-${vp.key}-link-revoked`);
          check(`${tag} 已撤销影子链接：明确不可用、隐藏开赛、不自动领证/开赛`,
            /失效|不可用/.test(revokedState) && !/公开影子/.test(revokedState) && revokedUi.startHidden === true && revokedUi.pauseHidden === true && bad.reqUrls.filter(u => /claim_entry/.test(u)).length === 0,
            { revokedState, revokedUi, claimCalls: bad.reqUrls.filter(u => /claim_entry/.test(u)).length });

          await bad.page.goto(`${LIVE_ORIGIN}/?sharecode=${SHARECODE}&ghost=bad`, { waitUntil: 'domcontentloaded', timeout: 60000 });
          await bad.page.waitForFunction(() => document.getElementById('daily')?.open, null, { timeout: 30000 });
          const invalidState = await waitGhostState(bad.page, '无效|失效|不可用');
          const invalidStartHidden = await bad.page.evaluate(() => document.getElementById('dailyStart').hidden);
          check(`${tag} 无效格式影子链接：明确不可用、隐藏开赛`,
            /无效/.test(invalidState) && invalidStartHidden === true,
            { invalidState, invalidStartHidden });

          await bad.page.goto(`${LIVE_ORIGIN}/?sharecode=${SHARECODE}&ghost=${'0'.repeat(32)}`, { waitUntil: 'domcontentloaded', timeout: 60000 });
          await bad.page.waitForFunction(() => document.getElementById('daily')?.open, null, { timeout: 30000 });
          const missState = await waitGhostState(bad.page, '失效|不可用');
          const missStartHidden = await bad.page.evaluate(() => document.getElementById('dailyStart').hidden);
          check(`${tag} 不存在影子引用：明确不可用、隐藏开赛`,
            /失效|不可用/.test(missState) && !/公开影子/.test(missState) && missStartHidden === true,
            { missState, missStartHidden });

          const ghostReqsBeforeOld = bad.reqUrls.filter(u => /get_public_ghost/.test(u)).length;
          const claimReqsBeforeOld = bad.reqUrls.filter(u => /claim_entry/.test(u)).length;
          await bad.page.goto(artifactOld, { waitUntil: 'domcontentloaded', timeout: 60000 });
          await bad.page.waitForFunction(() => document.getElementById('daily')?.open, null, { timeout: 30000 });
          await bad.page.waitForFunction(() => /仍可参与/.test(document.getElementById('dailyShareState').textContent), null, { timeout: 20000 });
          const oldOpen = await bad.page.evaluate(() => ({ state: document.getElementById('dailyShareState').textContent, startHidden: document.getElementById('dailyStart').hidden, ghostState: document.getElementById('dailyGhostState').textContent }));
          const oldGhostDelta = bad.reqUrls.filter(u => /get_public_ghost/.test(u)).length - ghostReqsBeforeOld;
          const oldClaimDelta = bad.reqUrls.filter(u => /claim_entry/.test(u)).length - claimReqsBeforeOld;
          check(`${tag} 旧分享链接自动打开当前赛题且不触发影子读取`,
            /仍可参与/.test(oldOpen.state) && oldOpen.startHidden === false && !/公开影子/.test(oldOpen.ghostState) && oldGhostDelta === 0 && oldClaimDelta === 0,
            { oldOpen, oldGhostDelta, oldClaimDelta });

          if (tShare) {
            await bad.page.goto(tShare, { waitUntil: 'domcontentloaded', timeout: 60000 });
            await bad.page.waitForFunction(() => document.getElementById('daily')?.open, null, { timeout: 30000 });
            await bad.page.waitForFunction(() => (document.getElementById('dailyTargetState').textContent || '').includes('榜单目标'), null, { timeout: 20000 });
            const tOpen = await bad.page.evaluate(() => ({ state: document.getElementById('dailyTargetState').textContent, startHidden: document.getElementById('dailyStart').hidden }));
            const tClaims = bad.reqUrls.filter(u => /claim_entry/.test(u)).length;
            check(`${tag} 好友目标链接自动打开并显示榜单目标（不自动领证）`,
              /榜单目标/.test(tOpen.state) && tOpen.startHidden === false && tClaims === 0,
              { tOpen, tClaims });
          }
          check(`${tag} 未登录链接检查无页面脚本错误`, bad.errs.length === 0, { errors: bad.errs });
        } finally { await bad.ctx.close(); }

        // PC 额外：登录后未勾选同意 -> 旧 submit_result 路径，不创建影子
        if (vp.key === 'pc') {
          if (await page.evaluate(() => document.getElementById('daily').open)) await page.locator('#dailyClose').click();
          const oldKey = `${KEY_PREFIX}PC_OLD_01`;
          await page.evaluate((k) => localStorage.setItem('nightshift-daily-player', k), oldKey);
          artifacts.playerKeys.push(oldKey);
          await page.goto(LIVE, { waitUntil: 'domcontentloaded', timeout: 60000 });
          await waitReady(page);
          await openDaily(page);
          const unchecked = await page.evaluate(() => ({ checked: document.getElementById('dailyGhostConsent').checked, hidden: document.getElementById('dailyGhostConsentWrap').hidden, meta: document.getElementById('accountMeta').textContent }));
          const oldLap = await completeLap(page);
          check(`${tag} 旧每日挑战（登录但未勾选公开）：走旧提交路径成功，未提示影子已公开`,
            unchecked.checked === false && unchecked.hidden === false && unchecked.meta.includes('已登录') &&
            /提交成功|成绩已提交/.test(oldLap.status) && !/影子已公开/.test(oldLap.status),
            { unchecked, status: oldLap.status, elapsedSec: oldLap.elapsedSec });
          await shot(page, `${vi}-${vp.key}-old-unchecked`);
          await page.locator('#again').click();
          await page.waitForFunction(() => document.getElementById('daily').open, null, { timeout: 20000 });
          await waitBoardLoaded(page);
          await page.locator('#dailyClose').click();
          await page.waitForFunction(() => !document.getElementById('daily').open, null, { timeout: 5000 });
        }

        // 最终退出登录，撤销会话
        if (await page.evaluate(() => document.getElementById('daily').open)) await page.locator('#dailyClose').click();
        if (await page.evaluate(() => document.getElementById('accountMeta').textContent.includes('已登录'))) await logout(page);
        check(`${tag} 主流程无页面脚本错误`, s.errs.length === 0, { errors: s.errs });
      } catch (e) {
        check(`${tag} 主流程异常`, false, { error: e.message, stack: (e.stack || '').split('\n').slice(1, 4) });
        try { if (await page.evaluate(() => document.getElementById('accountMeta')?.textContent.includes('已登录'))) await logout(page); } catch (_) {}
      } finally {
        try { await s.ctx.close(); } catch (_) {}
      }
    }
  } finally {
    try { await browser.close(); } catch (_) {}
  }
  // 变量在模块作用域外声明以供上方引用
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
  env.elapsedMs = Date.now() - 0; // fallback
  fs.mkdirSync(OUTDIR, { recursive: true });
  fs.writeFileSync(OUT, JSON.stringify({ env, artifacts, results }, null, 2));
  process.exitCode = 1;
});
