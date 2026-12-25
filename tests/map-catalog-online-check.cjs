// 地图目录第二阶段 · 部署后精简线上验证
// 环境：Playwright + 桌面 Chrome（headless 视口模拟，非实体手机）：竖屏 402x776 / 横屏 776x402（触控模拟）/ PC 1280x800。
// 范围：核对部署 HTML 哈希；三视口 × 登录/未登录检查首页六图切换、雾岭入口（预览/启动/暂停/退出）、账号与每日挑战入口及布局。
// 边界：只读为主；登录/退出仅使用测试账号 10007 的真实会话并随后撤销；不修改密码/存档/用户名/成绩；
//       不点击每日开始/提交/分享/上传/恢复，不制造线上成绩或赛题。
// 运行：NODE_PATH="$(npm root -g)" node tests/map-catalog-online-check.cjs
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
const OUTDIR = path.join(ROOT, 'docs/superpowers/evidence/map-catalog-release/online');
const SHOTS = path.join(OUTDIR, 'shots');
const OUT = path.join(OUTDIR, 'online-check.json');
fs.mkdirSync(SHOTS, { recursive: true });

const VIEWPORTS = [
  { key: 'portrait', name: '竖屏402x776', width: 402, height: 776, touch: true },
  { key: 'landscape', name: '横屏776x402', width: 776, height: 402, touch: true },
  { key: 'pc', name: 'PC1280x800', width: 1280, height: 800, touch: false },
];
const MAP_NAMES = ['夜港高架', '落日海湾', '极光冰原', '赤岩峡谷', '星环天际', '熔芯裂谷'];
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
    '只读为主：未点击每日开始/提交/分享/上传/恢复，不生成或修改线上成绩、赛题、存档、密码、用户名。',
    '登录态使用测试账号 10007 界面登录，验证后界面退出并撤销本次临时会话；未修改账号资料。',
    '雾岭入口点击会进入本地离线单程比赛（不计生涯/每日成绩，不调用提交类 RPC），随后暂停退出。',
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
    viewport: { width: vp.width, height: vp.height }, hasTouch: vp.touch, isMobile: vp.touch, reducedMotion: 'reduce',
  });
  await ctx.addInitScript((key) => {
    try { if (!localStorage.getItem('nightshift-daily-player')) localStorage.setItem('nightshift-daily-player', key); } catch (_) {}
  }, playerKey);
  const page = await ctx.newPage();
  page.setDefaultTimeout(45000);
  const errors = [], rpcCalls = [], restUrls = [];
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
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2, hit = document.elementFromPoint(cx, cy);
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
  await page.waitForFunction(() => {
    const a = document.getElementById('accountButton');
    return !!a && !a.hidden;
  }, null, { timeout: 45000 });
}
async function clickSafe(page, vp, sel) {
  const loc = page.locator(sel);
  await loc.scrollIntoViewIfNeeded({ timeout: 8000 });
  if (vp.touch) await loc.tap({ timeout: 10000 }); else await loc.click({ timeout: 10000 });
  await page.waitForTimeout(80);
}
async function openAccount(s) {
  if (!(await s.page.evaluate(() => document.getElementById('account').open))) {
    const hit = await hitInfo(s.page, '#accountButton');
    if (!hit.hit) throw new Error('accountButton not hit: ' + JSON.stringify(hit));
    await clickSafe(s.page, s.vp, '#accountButton');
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
  await clickSafe(s.page, s.vp, '#dailyButton');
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
    env.liveHtmlBytes = Buffer.byteLength(html);
  } catch (e) {
    env.fetchError = String(e && e.message || e);
  }
  check('部署版本：线上页面 HTTP 200 且压缩部署 HTML SHA-256/字节数与本地产物一致',
    env.liveHttpStatus === 200 && !!env.artifactSha256 && env.liveHtmlSha256 === env.artifactSha256 &&
    env.liveHtmlBytes === fs.statSync(artPath).size,
    { status: env.liveHttpStatus, artifact: env.artifactSha256, live: env.liveHtmlSha256, bytes: env.liveHtmlBytes, fetchError: env.fetchError });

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
        const key = `MAPCAT_${vp.key.toUpperCase()}_${stateTag}_01`;
        const s = await newPage(vp, stateTag, key);
        const { page } = s;
        let logged = false;
        try {
          const tNav = Date.now();
          await page.goto(LIVE, { waitUntil: 'domcontentloaded', timeout: 60000 });
          await waitReady(page);
          const readyMs = Date.now() - tNav;
          const boot = await page.evaluate(() => ({
            sdk: !!(window.WorkBuddyCloud && window.WorkBuddyCloud.createWorkBuddyCloud),
            dailyHidden: document.getElementById('dailyButton').hidden,
            accountHidden: document.getElementById('accountButton').hidden,
            label: document.getElementById('accountLabel').textContent,
            courseName: document.getElementById('courseName').textContent.trim(),
            steps: document.querySelectorAll('#steps i').length,
            homeVisible: !document.getElementById('home').hidden,
            startVisible: !document.getElementById('start').hidden,
            docOverflowX: document.documentElement.scrollWidth <= innerWidth + 1,
          }));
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
          env.viewportBoots.push({ tag, readyMs });
          const hitA = await hitInfo(page, '#accountButton');
          const hitD = await hitInfo(page, '#dailyButton');
          check(`${tag} 部署页面与云端 SDK 就绪：首页六图起点正确、账号/每日入口可见、无横向溢出`,
            boot.sdk && !boot.dailyHidden && !boot.accountHidden && boot.courseName === '夜港高架' && boot.steps === 6 &&
            boot.homeVisible && boot.startVisible && boot.docOverflowX && hitA.hit && hitD.hit && s.errors.length === 0,
            { readyMs, boot, hitA, hitD, errors: s.errors });

          const cycle = [];
          for (let i = 0; i < 6; i++) {
            await clickSafe(page, vp, '#next');
            await page.waitForTimeout(80);
            cycle.push(await page.evaluate(() => ({ name: document.getElementById('courseName').textContent.trim(), stage: document.getElementById('stage').textContent.trim() })));
          }
          const expectedCycle = MAP_NAMES.slice(1).concat(MAP_NAMES[0]);
          check(`${tag} 首页六图切换顺序与原名正常（夜港高架→…→熔芯裂谷→夜港高架）`,
            cycle.map(x => x.name).join(',') === expectedCycle.join(',') && cycle[5].stage.startsWith('01 / 06'),
            { cycle });

          await clickSafe(page, vp, '#moreModes');
          await page.waitForFunction(() => document.getElementById('modes').open, null, { timeout: 8000 });
          const preview = await page.evaluate(() => ({
            details: document.getElementById('descentDetails').textContent.trim(),
            path: document.getElementById('forestPreview').getAttribute('d') || '',
            origin: [document.getElementById('forestOrigin').getAttribute('cx'), document.getElementById('forestOrigin').getAttribute('cy')],
            finish: [document.getElementById('forestFinish').getAttribute('cx'), document.getElementById('forestFinish').getAttribute('cy')],
            text: document.getElementById('modes').textContent.replace(/\s+/g, ' ').trim().slice(0, 240),
          }));
          const modesInfo = await s.dialogInfo('modes');
          const hitStart = await hitInfo(page, '#descentStart');
          check(`${tag} 雾岭入口预览正常：单程路线、起终点分离、4.63 km 说明、开始按钮可点、面板无横向溢出`,
            preview.path.length > 20 && !/Z$/i.test(preview.path) && preview.origin.join(',') !== preview.finish.join(',') &&
            /雾岭森林 · 4\.63 km · 约 1 分钟/.test(preview.details) && preview.text.includes('从观测站驶向湖畔终点') &&
            hitStart.hit && !hitStart.hidden && modesInfo.open && modesInfo.inViewport && modesInfo.overflowX && modesInfo.docOverflowX,
            { preview: { details: preview.details, pathLen: preview.path.length, origin: preview.origin, finish: preview.finish }, modesInfo, hitStart });
          await s.shot('mist-preview');
          await clickSafe(page, vp, '#descentStart');
          await page.waitForFunction(() => {
            const home = document.getElementById('home');
            const pause = document.getElementById('pause');
            return home && home.hidden && pause && !pause.hidden && document.getElementById('app').classList.contains('active');
          }, null, { timeout: 15000 });
          const race = await page.evaluate(() => ({
            homeHidden: document.getElementById('home').hidden,
            pauseVisible: !document.getElementById('pause').hidden,
            active: document.getElementById('app').classList.contains('active'),
            modesOpen: document.getElementById('modes').open,
            docOverflowX: document.documentElement.scrollWidth <= innerWidth + 1,
          }));
          check(`${tag} 雾岭下行从真实入口启动：单程比赛界面进入且无横向溢出`,
            race.homeHidden && race.pauseVisible && race.active && !race.modesOpen && race.docOverflowX, race);
          await clickSafe(page, vp, '#pause');
          await page.waitForFunction(() => document.getElementById('panel').open, null, { timeout: 8000 });
          const paused = await page.evaluate(() => ({
            open: document.getElementById('panel').open,
            exitVisible: !document.getElementById('exit').hidden,
            text: document.getElementById('panel').textContent.replace(/\s+/g, ' ').trim().slice(0, 220),
            docOverflowX: document.documentElement.scrollWidth <= innerWidth + 1,
          }));
          await s.shot('mist-paused');
          await clickSafe(page, vp, '#exit');
          await page.waitForFunction(() => {
            const home = document.getElementById('home');
            return home && !home.hidden && document.getElementById('courseName').textContent.trim() === '夜港高架';
          }, null, { timeout: 10000 });
          const back = await page.evaluate(() => ({
            homeVisible: !document.getElementById('home').hidden,
            courseName: document.getElementById('courseName').textContent.trim(),
            docOverflowX: document.documentElement.scrollWidth <= innerWidth + 1,
          }));
          check(`${tag} 雾岭暂停面板显示退出入口，退出回首页并恢复夜港高架`,
            paused.open && paused.exitVisible && paused.docOverflowX && back.homeVisible && back.courseName === '夜港高架' && back.docOverflowX,
            { paused, back });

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
            consentHidden: document.getElementById('dailyGhostConsentWrap').hidden,
            manageHidden: document.getElementById('dailyGhostManage').hidden,
          }));
          const info = await s.dialogInfo('daily');
          const hitStart2 = await hitInfo(page, '#dailyStart');
          const hitShare = await hitInfo(page, '#dailyShare');
          const hitClose = await hitInfo(page, '#dailyClose');
          check(`${tag} 每日挑战入口与面板正常：加载当前赛题、开始/分享/关闭可点、无横向溢出`,
            daily.previewHidden === false && /R1-[0-9A-Z]{7}/.test(daily.code) && /单圈计时/.test(daily.meta) &&
            daily.startHidden === false && daily.shareHidden === false &&
            daily.listText.length > 0 && !/正在读取排行榜/.test(daily.listText) &&
            (loggedIn ? daily.consentHidden === false && daily.manageHidden === false : daily.consentHidden === true && daily.manageHidden === true) &&
            hitStart2.hit && hitShare.hit && hitClose.hit && info.open && info.inViewport && info.overflowX && info.docOverflowX,
            { daily, info, hitStart: hitStart2, hitShare, hitClose });
          await s.shot('daily');
          await page.locator('#dailyClose').click();
          await page.waitForFunction(() => !document.getElementById('daily').open, null, { timeout: 5000 });

          if (loggedIn) {
            const out = await uiLogout(s);
            logged = false;
            check(`${tag} 退出登录：恢复未登录并清除本地会话`,
              /未登录/.test(out.meta) && out.label === '账号' && out.outHidden === false && out.hasSession === false && /已退出登录/.test(out.note), out);
          }

          const forbidden = s.rpcCalls.filter(n => FORBIDDEN_WRITES.includes(n));
          check(`${tag} 全程只读边界：无提交/领证/上传/恢复/改资料/目标/影子写入类 RPC，无脚本错误`,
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
