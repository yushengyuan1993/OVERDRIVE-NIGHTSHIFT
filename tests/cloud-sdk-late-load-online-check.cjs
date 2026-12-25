// 云 SDK 延迟加载修复 · 部署后精简线上验证
// 环境：Playwright + 桌面 Chrome（headless，视口模拟）；竖屏 402x776 / 横屏 776x402（触控模拟）/ PC 1280x800；非实体手机。
// 范围：核对部署 HTML 哈希；三视口 × 登录/未登录检查账号与每日挑战入口、面板加载、基本布局与可点击性。
// 边界：只读为主；登录/退出仅使用测试账号 10007 的真实会话，随后退出撤销；不修改密码/存档/名称/成绩；
//       不点击上传/恢复/开始挑战/提交/分享，不制造线上成绩或赛题；受控 10 秒延迟不在线上人为复现。
// 运行：NODE_PATH="$(npm root -g)" node tests/cloud-sdk-late-load-online-check.cjs
'use strict';
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const LIVE = 'https://overdrive-nightshift-63026.app.workbuddy.host/?sharecode=QRQW5M6N5G';
const ORIGIN = 'https://overdrive-nightshift-63026.app.workbuddy.host';
const ACCOUNT_NO = 10007;
const PASSWORD = 'H6FBx8';
const ROOT = path.join(__dirname, '..');
const OUTDIR = path.join(ROOT, 'docs/superpowers/evidence/cloud-sdk-online');
const SHOTS = path.join(OUTDIR, 'shots');
const OUT = path.join(OUTDIR, 'online-check.json');
fs.mkdirSync(SHOTS, { recursive: true });

const VIEWPORTS = [
  { key: 'portrait', name: '竖屏402x776', width: 402, height: 776, touch: true },
  { key: 'landscape', name: '横屏776x402', width: 776, height: 402, touch: true },
  { key: 'pc', name: 'PC1280x800', width: 1280, height: 800, touch: false },
];
const FORBIDDEN_WRITES = [
  'submit_result', 'submit_result_with_ghost', 'claim_entry', 'save_upload',
  'create_friend_target', 'revoke_public_ghost', 'recovery_reset',
  'account_set_username', 'account_set_password', 'account_create',
];
const results = [];
const env = {
  liveUrl: LIVE,
  sourceSha256: sha256(fs.readFileSync(path.join(ROOT, 'overdrive.html'))),
  artifactSha256: null,
  liveHtmlSha256: null,
  liveHttpStatus: null,
  browser: null,
  renderer: null,
  viewports: VIEWPORTS.map(v => `${v.name}(${v.width}x${v.height}${v.touch ? ',触控视口模拟' : ',桌面视口'})`),
  account: ACCOUNT_NO,
  sessionTokenHashes: [],
  notes: [
    '桌面 Chrome 视口模拟，非实体手机；真实部署页面与真实云端 SDK/RPC/PostgreSQL。',
    '只读为主：未点击上传/恢复/开始挑战/提交/分享，不生成或修改线上成绩、赛题、存档、密码、用户名。',
    '登录态使用测试账号 10007 界面登录，验证后界面退出并撤销本次临时会话；未修改账号资料。',
    '受控 SDK 延迟超过 10 秒并在线上安全复现未执行（不拦截/篡改线上脚本）；已在隔离浏览器验收覆盖。',
  ],
};
let browser;

function sha256(v) { return crypto.createHash('sha256').update(v).digest('hex'); }
function check(item, ok, detail) {
  const d = detail === undefined ? '' : (typeof detail === 'string' ? detail : JSON.stringify(detail));
  results.push({ item, ok: !!ok, detail: d });
  console.log((ok ? 'OK   ' : 'FAIL ') + item + (ok ? '' : ' :: ' + d.slice(0, 900)));
}
function safeErr(e) { return { error: String(e && e.message || e), stack: String(e && e.stack || '').split('\n').slice(1, 4) }; }

async function newPage(vp, stateTag, playerKey) {
  const ctx = await browser.newContext({
    viewport: { width: vp.width, height: vp.height },
    hasTouch: vp.touch,
    isMobile: vp.touch,
    reducedMotion: 'reduce',
  });
  await ctx.addInitScript((key) => {
    try { if (!localStorage.getItem('nightshift-daily-player')) localStorage.setItem('nightshift-daily-player', key); } catch (_) {}
  }, playerKey);
  const page = await ctx.newPage();
  page.setDefaultTimeout(45000);
  const errors = [];
  const rpcCalls = [];
  const restUrls = [];
  page.on('pageerror', e => errors.push(String(e && e.message || e)));
  page.on('request', r => {
    const u = r.url();
    if (u.startsWith(ORIGIN)) {
      const m = u.match(/\/rpc\/([A-Za-z0-9_]+)/);
      if (m) rpcCalls.push(m[1]);
      if (u.includes('/rest/v1/')) restUrls.push(u.replace(ORIGIN, ''));
    }
  });
  const s = { ctx, page, errors, rpcCalls, restUrls, playerKey, stateTag, vp };
  s.shot = async name => { await page.screenshot({ path: path.join(SHOTS, `${vp.key}-${stateTag}-${name}.png`), fullPage: false }); };
  s.dialogInfo = async id => page.evaluate(id => {
    const d = document.getElementById(id);
    const r = d.getBoundingClientRect();
    return {
      open: d.open, left: Math.round(r.left), right: Math.round(r.right), top: Math.round(r.top), bottom: Math.round(r.bottom),
      inViewport: r.left >= -1 && r.top >= -1 && r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1,
      scrollW: d.scrollWidth, clientW: d.clientWidth,
      overflowX: d.scrollWidth <= d.clientWidth + 1,
      docOverflowX: document.documentElement.scrollWidth <= innerWidth + 1,
    };
  }, id);
  return s;
}
async function hitInfo(page, sel) {
  try { await page.locator(sel).scrollIntoViewIfNeeded({ timeout: 8000 }); } catch (_) {}
  await page.waitForTimeout(80);
  return page.evaluate(sel => {
    const el = document.querySelector(sel);
    if (!el) return { missing: true };
    const r = el.getBoundingClientRect();
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    const hit = document.elementFromPoint(cx, cy);
    const cs = getComputedStyle(el);
    return {
      hidden: !!el.hidden, display: cs.display, visibility: cs.visibility,
      w: Math.round(r.width), h: Math.round(r.height),
      x: Math.round(r.left), y: Math.round(r.top), right: Math.round(r.right), bottom: Math.round(r.bottom),
      inViewport: r.left >= -1 && r.top >= -1 && r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1,
      hit: hit === el || (!!hit && el.contains(hit)), hitEl: hit && (hit.id || hit.tagName),
    };
  }, sel);
}
async function waitReady(page) {
  await page.waitForFunction(() => {
    const d = document.getElementById('dailyButton');
    return !!window.OD && d && !d.hidden;
  }, null, { timeout: 60000 });
  // 不再隐藏等待超时：修复后账号入口即使晚于 10 秒也会由 SDK load 事件恢复。
  await page.waitForFunction(() => {
    const a = document.getElementById('accountButton');
    return !!a && !a.hidden;
  }, null, { timeout: 45000 });
}
async function openAccount(s) {
  if (!(await s.page.evaluate(() => document.getElementById('account').open))) {
    const hit = await hitInfo(s.page, '#accountButton');
    if (!hit.hit) throw new Error('accountButton not hit: ' + JSON.stringify(hit));
    await s.page.locator('#accountButton').click();
    await s.page.waitForFunction(() => document.getElementById('account').open, null, { timeout: 10000 });
  }
  await s.page.waitForTimeout(120);
}
async function closeAccount(s) {
  if (await s.page.evaluate(() => document.getElementById('account').open)) {
    await s.page.locator('#accountClose').click();
    await s.page.waitForFunction(() => !document.getElementById('account').open, null, { timeout: 5000 });
  }
}
async function openDaily(s) {
  if (await s.page.evaluate(() => document.getElementById('daily').open)) {
    await s.page.locator('#dailyClose').click();
    await s.page.waitForFunction(() => !document.getElementById('daily').open, null, { timeout: 5000 });
  }
  const hit = await hitInfo(s.page, '#dailyButton');
  if (!hit.hit) throw new Error('dailyButton not hit: ' + JSON.stringify(hit));
  await s.page.locator('#dailyButton').click();
  await s.page.waitForFunction(() => document.getElementById('daily').open, null, { timeout: 10000 });
  await s.page.waitForFunction(() => {
    const p = document.getElementById('dailyPreview');
    const meta = document.getElementById('dailyMeta')?.textContent || '';
    const list = document.getElementById('dailyList')?.textContent || '';
    return p && !p.hidden && !/正在/.test(meta) && !/正在读取排行榜/.test(list);
  }, null, { timeout: 30000 });
  await s.page.waitForFunction(() => !document.getElementById('dailyStart').hidden && !document.getElementById('dailyShare').hidden, null, { timeout: 15000 });
}
async function uiLogin(s) {
  await openAccount(s);
  await s.page.selectOption('#acLoginType', 'ACCOUNT_NO');
  await s.page.fill('#acIdentity', String(ACCOUNT_NO));
  await s.page.fill('#acCode', PASSWORD);
  await s.page.locator('#acLogin').click();
  await s.page.waitForFunction(no => {
    const m = document.getElementById('accountMeta')?.textContent || '';
    const p = JSON.parse(localStorage.getItem('nightshift-account-profile') || 'null');
    const sess = JSON.parse(localStorage.getItem('nightshift-account-session') || 'null');
    return m.startsWith('已登录') && p && p.account_no === no && sess && typeof sess.token === 'string' && sess.token.length > 0;
  }, ACCOUNT_NO, { timeout: 20000 });
  await s.page.waitForTimeout(100);
  const info = await s.page.evaluate(() => ({
    meta: document.getElementById('accountMeta').textContent,
    label: document.getElementById('accountLabel').textContent,
    note: document.getElementById('accountNote').textContent,
    inHidden: document.getElementById('accountLoggedIn').hidden,
    outHidden: document.getElementById('accountLoggedOut').hidden,
    myNo: document.getElementById('acMyNo').textContent,
    hasSession: !!localStorage.getItem('nightshift-account-session'),
    token: JSON.parse(localStorage.getItem('nightshift-account-session') || 'null')?.token || null,
  }));
  const tokenHash = info.token ? sha256(info.token) : null;
  if (tokenHash && !env.sessionTokenHashes.includes(tokenHash)) env.sessionTokenHashes.push(tokenHash);
  delete info.token;
  return { info, tokenHash };
}
async function uiLogout(s) {
  await openAccount(s);
  await s.page.locator('#acLogout').click();
  await s.page.waitForFunction(() => {
    const m = document.getElementById('accountMeta')?.textContent || '';
    return m.startsWith('未登录') && !localStorage.getItem('nightshift-account-session') && !localStorage.getItem('nightshift-account-profile');
  }, null, { timeout: 15000 });
  const info = await s.page.evaluate(() => ({
    meta: document.getElementById('accountMeta').textContent,
    label: document.getElementById('accountLabel').textContent,
    note: document.getElementById('accountNote').textContent,
    outHidden: document.getElementById('accountLoggedOut').hidden,
    hasSession: !!localStorage.getItem('nightshift-account-session'),
  }));
  await closeAccount(s);
  return info;
}

(async () => {
  const t0 = Date.now();
  const artPath = path.join(ROOT, '.deploy-overdrive/index.html');
  if (fs.existsSync(artPath)) env.artifactSha256 = sha256(fs.readFileSync(artPath));
  try {
    const resp = await fetch(LIVE, { redirect: 'follow' });
    env.liveHttpStatus = resp.status;
    const html = await resp.text();
    env.liveHtmlSha256 = sha256(html);
  } catch (e) {
    env.fetchError = String(e && e.message || e);
  }
  check('部署版本：线上页面 HTTP 200 且 HTML SHA-256 与本地构建产物一致',
    env.liveHttpStatus === 200 && !!env.artifactSha256 && env.liveHtmlSha256 === env.artifactSha256,
    { status: env.liveHttpStatus, artifact: env.artifactSha256, live: env.liveHtmlSha256, fetchError: env.fetchError });

  browser = await chromium.launch({
    channel: 'chrome', headless: true,
    args: ['--ignore-gpu-blocklist', '--enable-gpu'],
  });
  env.browser = `Playwright ${require('playwright/package.json').version} + 桌面 Chrome ${await browser.version()} headless (视口模拟，非实体手机)`;
  try {
    for (const vp of VIEWPORTS) {
      for (const loggedIn of [false, true]) {
        const tag = `${vp.name}/${loggedIn ? '登录' : '未登录'}`;
        const stateTag = loggedIn ? 'in' : 'out';
        const key = `CLOUDCHK_${vp.key.toUpperCase()}_${stateTag}_01`;
        const s = await newPage(vp, stateTag, key);
        const { page } = s;
        let logged = false;
        try {
          const tNav = Date.now();
          await page.goto(LIVE, { waitUntil: 'domcontentloaded', timeout: 60000 });
          await waitReady(page);
          const readyMs = Date.now() - tNav;
          const boot = await page.evaluate(() => {
            const res = performance.getEntriesByType('resource').filter(r => /cdn\.jsdelivr\.net.*workbuddy-cloud-sdk/.test(r.name));
            const r = res[res.length - 1];
            return {
              sdk: !!(window.WorkBuddyCloud && window.WorkBuddyCloud.createWorkBuddyCloud),
              sdkResourceMs: r ? Math.round(r.duration) : null,
              dailyHidden: document.getElementById('dailyButton').hidden,
              accountHidden: document.getElementById('accountButton').hidden,
              label: document.getElementById('accountLabel').textContent,
            };
          });
          if (vp.key === 'portrait' && !loggedIn) {
            env.renderer = await page.evaluate(() => {
              try {
                const gl = document.createElement('canvas').getContext('webgl2');
                const ext = gl && gl.getExtension('WEBGL_debug_renderer_info');
                return gl && ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : null;
              } catch (_) { return null; }
            });
          }
          if (env.viewportBoots === undefined) env.viewportBoots = [];
          env.viewportBoots.push({ tag, readyMs, sdkResourceMs: boot.sdkResourceMs });
          const hitA = await hitInfo(page, '#accountButton');
          const hitD = await hitInfo(page, '#dailyButton');
          const home = await page.evaluate(() => ({
            homeVisible: !document.getElementById('home').hidden,
            startVisible: !document.getElementById('start').hidden,
            docOverflowX: document.documentElement.scrollWidth <= innerWidth + 1,
          }));
          check(`${tag} 页面与云端 SDK 就绪：账号/每日入口可见，首页无横向溢出`,
            boot.sdk && !boot.dailyHidden && !boot.accountHidden && hitA.hit && hitD.hit &&
            home.homeVisible && home.startVisible && home.docOverflowX && s.errors.length === 0,
            { readyMs, boot, hitA, hitD, home, errors: s.errors });

          if (!loggedIn) {
            await openAccount(s);
            const acc = await page.evaluate(() => ({
              meta: document.getElementById('accountMeta').textContent,
              label: document.getElementById('accountLabel').textContent,
              outHidden: document.getElementById('accountLoggedOut').hidden,
              inHidden: document.getElementById('accountLoggedIn').hidden,
              hasSession: !!localStorage.getItem('nightshift-account-session'),
            }));
            const info = await s.dialogInfo('account');
            const hitLogin = await hitInfo(page, '#acLogin');
            check(`${tag} 未登录账号面板：状态「未登录」、无会话、布局正常且登录入口可点`,
              /未登录 · 离线游玩不受影响/.test(acc.meta) && acc.outHidden === false && acc.inHidden === true &&
              acc.hasSession === false && info.open && info.inViewport && info.overflowX && info.docOverflowX && hitLogin.hit,
              { acc, info, hitLogin });
            await s.shot('account');
            await closeAccount(s);
          } else {
            const { info: acc, tokenHash } = await uiLogin(s);
            logged = true;
            const info = await s.dialogInfo('account');
            check(`${tag} 测试账号 ${ACCOUNT_NO} 真实登录成功：显示已登录，无密码/存档修改操作`,
              acc.meta.startsWith('已登录') && acc.meta.includes('编号 10007') && acc.label === '已登录' &&
              acc.inHidden === false && acc.outHidden === true && acc.myNo === '10007' && /登录成功/.test(acc.note) &&
              acc.hasSession && !!tokenHash && info.open && info.inViewport && info.overflowX && info.docOverflowX,
              { acc, info, tokenHash });
            await s.shot('account');
            await closeAccount(s);
          }

          await openDaily(s);
          const daily = await page.evaluate(() => ({
            meta: document.getElementById('dailyMeta').textContent,
            code: document.getElementById('dailyCode').textContent,
            previewHidden: document.getElementById('dailyPreview').hidden,
            startHidden: document.getElementById('dailyStart').hidden,
            shareHidden: document.getElementById('dailyShare').hidden,
            listText: document.getElementById('dailyList').textContent.trim(),
            rows: document.querySelectorAll('#dailyList .row').length,
            consentHidden: document.getElementById('dailyGhostConsentWrap').hidden,
            manageHidden: document.getElementById('dailyGhostManage').hidden,
          }));
          const info = await s.dialogInfo('daily');
          const hitStart = await hitInfo(page, '#dailyStart');
          const hitShare = await hitInfo(page, '#dailyShare');
          const hitClose = await hitInfo(page, '#dailyClose');
          check(`${tag} 每日挑战入口与面板正常：加载当前赛题、开始/分享/关闭可点、无横向溢出`,
            daily.previewHidden === false && /^R1-[0-9A-Z]{7}/.test(daily.code.replace(/^.*?\b(R1-[0-9A-Z]{7}).*$/, '$1')) &&
            /单圈计时/.test(daily.meta) && daily.startHidden === false && daily.shareHidden === false &&
            daily.listText.length > 0 && !/正在读取排行榜/.test(daily.listText) &&
            (loggedIn ? daily.consentHidden === false && daily.manageHidden === false : daily.consentHidden === true && daily.manageHidden === true) &&
            hitStart.hit && hitShare.hit && hitClose.hit &&
            info.open && info.inViewport && info.overflowX && info.docOverflowX,
            { daily, info, hitStart, hitShare, hitClose });
          await s.shot('daily');
          await page.locator('#dailyClose').click();
          await page.waitForFunction(() => !document.getElementById('daily').open, null, { timeout: 5000 });

          if (loggedIn) {
            const out = await uiLogout(s);
            logged = false;
            check(`${tag} 退出登录：恢复未登录并清除本地会话`,
              /未登录/.test(out.meta) && out.label === '账号' && out.outHidden === false && out.hasSession === false &&
              /已退出登录/.test(out.note),
              out);
          }

          const forbidden = s.rpcCalls.filter(n => FORBIDDEN_WRITES.includes(n));
          check(`${tag} 全程只读边界：无提交/领证/上传/恢复/改资料/目标/影子写入类 RPC`,
            forbidden.length === 0 && s.errors.length === 0,
            { forbidden, rpcCalls: [...new Set(s.rpcCalls)], errors: s.errors });
        } catch (e) {
          check(`${tag} 流程异常`, false, Object.assign(safeErr(e), { errors: s.errors, rpcCalls: [...new Set(s.rpcCalls)] }));
          try { await s.shot('failure'); } catch (_) {}
          if (logged) {
            try {
              const out = await uiLogout(s);
              results.push({ item: `${tag} 异常后退出登录撤销临时会话`, ok: out.hasSession === false, detail: JSON.stringify(out) });
              console.log('CLEANUP ' + tag + ' logout ' + JSON.stringify(out));
            } catch (e2) {
              console.log('CLEANUP-FAIL ' + tag + ' ' + JSON.stringify(safeErr(e2)));
            }
          }
        } finally {
          await s.ctx.close().catch(() => {});
        }
      }
    }
  } finally {
    await browser.close().catch(() => {});
  }
  const failed = results.filter(r => !r.ok);
  const summary = {
    env,
    startedAt: new Date(t0).toISOString(),
    elapsedSec: +((Date.now() - t0) / 1000).toFixed(1),
    total: results.length,
    passed: results.length - failed.length,
    failed: failed.length,
    results,
  };
  fs.writeFileSync(OUT, JSON.stringify(summary, null, 2));
  console.log(`\n=== ${summary.passed}/${summary.total} 线上检查通过，耗时 ${summary.elapsedSec}s ===`);
  if (failed.length) process.exitCode = 1;
})().catch(e => {
  console.error('FATAL', e && e.stack || e);
  try {
    fs.mkdirSync(OUTDIR, { recursive: true });
    fs.writeFileSync(OUT, JSON.stringify({ env, fatal: String(e && e.stack || e), results }, null, 2));
  } catch (_) {}
  process.exitCode = 1;
});
