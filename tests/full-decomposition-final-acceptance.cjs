// 超限环线 · 完整源码拆分一次性最终浏览器验收
// 桌面 Chrome（Playwright headless）+ 视口模拟 375×667 / 667×375 / 1280×800 × 登录/未登录；
// 受控内存 SDK + 合成会话，不访问真实云端/账号/线上，不写入线上，不生成构建产物。
// 所有驾驶状态均由真实 UI 点击/键盘/触控驱动并从 DOM 观察，不注入探针冒充真实比赛；
// 不执行完整驾驶到终点，仅验证入口、暂停、重开、退出与离线可玩闭环。
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { pathToFileURL } = require('url');
const { chromium } = require('playwright');

const ROOT = path.join(__dirname, '..');
const ROOT_HTML = path.join(ROOT, 'overdrive.html');
const BASELINE_HTML = process.env.OVERDRIVE_BASELINE_HTML || '/tmp/od-full-decomp-baseline/overdrive.html.orig';
const OUTDIR = path.join(ROOT, 'docs/superpowers/evidence/full-decomposition/final');
fs.mkdirSync(OUTDIR, { recursive: true });
const sha256 = buf => crypto.createHash('sha256').update(buf).digest('hex');
const BASE_URL = 'https://game.invalid/';
const VIEWPORTS = [
  { key: 'p375', name: '竖屏375x667', w: 375, h: 667, touch: true },
  { key: 'l667', name: '横屏667x375', w: 667, h: 375, touch: true },
  { key: 'pc', name: 'PC1280x800', w: 1280, h: 800, touch: false },
];
const MODES = ['eliminationStart', 'pursuitStart', 'checkpointStart', 'descentStart'];
const results = [];
let browser, started;
const environment = {
  browser: 'Playwright + 桌面 Chrome（channel=chrome, headless）；视口模拟，非实体手机实测',
  viewports: VIEWPORTS.map(v => `${v.name}${v.touch ? '（触控模拟）' : '（桌面键盘）'}`),
  sdk: '受控内存 SDK 与合成会话 10007；无真实云端、无真实账号数据、无写类 RPC',
  driving: '真实按钮/键盘/触控入口与暂停、重开、退出；未执行完整驾驶，不以注入探针冒充真实比赛',
};

function check(tag, name, ok, detail) {
  const d = detail === undefined ? '' : (typeof detail === 'string' ? detail : JSON.stringify(detail));
  results.push({ tag, name, ok: !!ok, detail: d });
  console.log((ok ? 'OK   ' : 'FAIL ') + '[' + tag + '] ' + name + (ok ? '' : ' :: ' + (d || '').slice(0, 600)));
}
function fakeSdk() {
  const S = window.__sdkLog || (window.__sdkLog = { rpcs: [] });
  const token = 'SYNTH-TOKEN-10007';
  async function rpc(name, params) {
    params = params || {};
    S.rpcs.push(name);
    if (name === 'resolve_session') return { data: params.p_token === token ? 'uid-synth-10007' : null, error: null };
    if (name === 'account_login_identity') return { data: { status: 'INVALID_CREDENTIAL' }, error: null };
    if (name === 'session_revoke') return { data: true, error: null };
    if (name === 'save_download') return { data: { status: 'EMPTY', version: 0 }, error: null };
    if (name === 'current_challenge') return { data: { id: 11, version: 1, map_code: 'R1-000LFVQ', climate: 'rain', challenge_date: '2026-12-25' }, error: null };
    if (name === 'my_rank') return { data: { rank: null, total: 0, best_ms: null }, error: null };
    return { data: null, error: null };
  }
  function from() {
    const b = { select() { return b; }, eq() { return b; }, order() { return b; }, limit() { return Promise.resolve({ data: [], error: null }); } };
    return b;
  }
  window.WorkBuddyCloud = { createWorkBuddyCloud() { return { database: { rpc, from } }; } };
}

async function openHarness(vp, loggedIn, sdkMode = 'ok') {
  const ctx = await browser.newContext({
    viewport: { width: vp.w, height: vp.h },
    hasTouch: vp.touch, isMobile: vp.touch, deviceScaleFactor: 1, reducedMotion: 'reduce',
  });
  await ctx.addInitScript(loggedIn => {
    if (loggedIn) {
      try {
        localStorage.setItem('nightshift-account-session', JSON.stringify({ token: 'SYNTH-TOKEN-10007', expires_at: '2030-01-01T00:00:00.000Z' }));
        localStorage.setItem('nightshift-account-profile', JSON.stringify({ account_no: 10007, username: 'verify_10007' }));
      } catch (_) {}
    }
    Object.defineProperty(navigator, 'share', { configurable: true, value: undefined });
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined });
  }, loggedIn);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(String(e.message)));
  page.on('console', m => { if (m.type() === 'error' && !/net::ERR_FAILED|Failed to load resource/.test(m.text())) errors.push(m.text().slice(0, 200)); });
  await page.route('**/*', async route => {
    const u = new URL(route.request().url());
    if (u.hostname === 'game.invalid') return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: fs.readFileSync(ROOT_HTML) });
    if (u.hostname === 'cdn.jsdelivr.net') {
      if (sdkMode === 'fail') return route.abort('failed');
      return route.fulfill({ status: 200, contentType: 'application/javascript; charset=utf-8', body: '(' + fakeSdk.toString() + ')()' });
    }
    return route.abort();
  });
  await page.goto(BASE_URL, { waitUntil: 'domcontentloaded' });
  if (sdkMode === 'ok') {
    await page.waitForFunction(() => !document.getElementById('dailyButton').hidden && !document.getElementById('accountButton').hidden, null, { timeout: 15000 });
  } else {
    await page.waitForFunction(() => !document.getElementById('start').hidden, null, { timeout: 15000 });
  }
  return { ctx, page, errors };
}

const ui = (page, fn, arg) => page.evaluate(fn, arg);
async function homeState(page) {
  return ui(page, () => ({
    homeHidden: document.getElementById('home').hidden,
    stage: document.getElementById('stage').textContent.trim(),
    course: document.getElementById('courseName').textContent.trim(),
    accountLabel: document.getElementById('accountLabel').textContent.trim(),
    accountAria: document.getElementById('accountButton').getAttribute('aria-label'),
    dailyHidden: document.getElementById('dailyButton').hidden,
    accountHidden: document.getElementById('accountButton').hidden,
    overflowX: document.documentElement.scrollWidth > innerWidth + 1,
    panelOpen: document.getElementById('panel').open,
    pauseHidden: document.getElementById('pause').hidden,
    touchHidden: document.getElementById('touch').hidden,
  }));
}
async function startRaceCheck(page, tag, action) {
  await action();
  await page.waitForFunction(() => document.getElementById('home').hidden && !document.getElementById('pause').hidden, null, { timeout: 12000 });
  const st = await homeState(page);
  check(tag, '进入比赛：首页隐藏、暂停按钮可见、无横向溢出', st.homeHidden && !st.pauseHidden && !st.overflowX && !st.panelOpen, st);
}
async function pauseExit(page, tag, opts = {}) {
  await page.locator('#pause').click();
  await page.waitForFunction(() => document.getElementById('panel').open, null, { timeout: 10000 });
  const hasPauseTools = await ui(page, () => !document.getElementById('pauseTools').hidden);
  check(tag, '暂停面板打开' + (opts.extra ? '（' + opts.extra + '）' : ''), hasPauseTools, { pauseTools: hasPauseTools });
  if (opts.mixer) {
    await page.locator('#pauseMix').click();
    await page.waitForFunction(() => document.getElementById('mixer').open, null, { timeout: 8000 });
    const mix = await ui(page, () => ({ sliders: document.querySelectorAll('#mixLevels input[type=range]').length, close: !document.getElementById('mixClose').hidden }));
    check(tag, '声音设置面板：5 个通道与关闭入口', mix.sliders === 5 && mix.close, mix);
    await page.locator('#mixClose').click();
    await page.waitForFunction(() => !document.getElementById('mixer').open, null, { timeout: 8000 });
  }
  if (opts.restart) {
    await page.locator('#again').click();
    await page.waitForFunction(() => !document.getElementById('panel').open && document.getElementById('home').hidden && !document.getElementById('pause').hidden, null, { timeout: 10000 });
    check(tag, '重新比赛：结算面板关闭并回到比赛', true);
    await page.locator('#pause').click();
    await page.waitForFunction(() => document.getElementById('panel').open, null, { timeout: 10000 });
  }
  await page.locator('#exit').click();
  await page.waitForFunction(() => !document.getElementById('panel').open && !document.getElementById('home').hidden, null, { timeout: 10000 });
  const back = await homeState(page);
  check(tag, '返回首页：首页恢复且无溢出', !back.homeHidden && back.stage.startsWith('01 / 06') && !back.overflowX, back);
}

async function main() {
  started = Date.now();
  browser = await chromium.launch({ channel: 'chrome', headless: true });
  const baseBuf = fs.readFileSync(BASELINE_HTML), rootBuf = fs.readFileSync(ROOT_HTML);
  check('基线', '拆分前基线与当前根入口逐字节一致', baseBuf.equals(rootBuf), { bytes: rootBuf.length, sha256: sha256(rootBuf) });
  const rootText = rootBuf.toString('utf8');
  check('基线', '根入口无新增外链样式/脚本且保持 4 个内联块', !/<script\b[^>]+\bsrc\s*=/i.test(rootText) && !/<link\b[^>]+rel\s*=\s*["']?stylesheet/i.test(rootText) && (rootText.match(/<(script|style)\b[^>]*>/gi) || []).length === 4);

  for (const vp of VIEWPORTS) {
    for (const loggedIn of [false, true]) {
      const tag = vp.key + (loggedIn ? '/登录' : '/未登录');
      const { ctx, page, errors } = await openHarness(vp, loggedIn);
      try {
        const h = await homeState(page);
        check(tag, '首页：六图起点、云入口、无横向溢出', h.course === '夜港高架' && h.stage.startsWith('01 / 06') && !h.dailyHidden && !h.accountHidden && h.accountAria === '账号与云存档' && h.accountLabel.startsWith(loggedIn ? '已登录' : '账号') && !h.overflowX, h);
        await page.locator('#next').click();
        const next = await ui(page, () => document.getElementById('stage').textContent.trim());
        await page.locator('#prev').click();
        const prev = await ui(page, () => document.getElementById('stage').textContent.trim());
        check(tag, '选图前后切换', next.startsWith('02 / 06') && prev.startsWith('01 / 06'), { next, prev });

        await page.locator('#garageButton').click();
        await page.waitForFunction(() => !document.getElementById('garage').hidden, null, { timeout: 8000 });
        const g = await ui(page, () => {
          const b = [...document.querySelectorAll('#paintList button,#flameList button')].filter(x => !x.hidden && getComputedStyle(x).display !== 'none');
          return { count: b.length, minW: Math.min(...b.map(x => x.offsetWidth)), minH: Math.min(...b.map(x => x.offsetHeight)), overflowX: document.documentElement.scrollWidth > innerWidth + 1 };
        });
        check(tag, '车库：色块可见且不小于 44px，无横向溢出', g.count >= 8 && g.minW >= 44 && g.minH >= 44 && !g.overflowX, g);
        await page.locator('#leaveGarage').click();
        await page.waitForFunction(() => document.getElementById('garage').hidden, null, { timeout: 8000 });

        await page.locator('#careerButton').click();
        await page.waitForFunction(() => document.getElementById('career').open, null, { timeout: 8000 });
        check(tag, '生涯面板打开与关闭', await ui(page, () => document.getElementById('careerTitle').textContent.trim().length > 0));
        await page.locator('#careerClose').click();
        await page.waitForFunction(() => !document.getElementById('career').open, null, { timeout: 8000 });

        await page.locator('#mapBook').click();
        await page.waitForFunction(() => document.getElementById('routes').open, null, { timeout: 8000 });
        check(tag, '地图册打开与关闭', await ui(page, () => document.getElementById('routesTitle').textContent.trim().length > 0 && document.getElementById('routesClose').offsetWidth >= 44));
        await page.locator('#routesClose').click();
        await page.waitForFunction(() => !document.getElementById('routes').open, null, { timeout: 8000 });

        await page.locator('#dailyButton').click();
        await page.waitForFunction(() => document.getElementById('daily').open && /R1-000LFVQ/.test(document.getElementById('dailyCode').textContent), null, { timeout: 10000 });
        const d = await ui(page, () => ({ code: document.getElementById('dailyCode').textContent.trim(), previewHidden: document.getElementById('dailyPreview').hidden, consentHidden: document.getElementById('dailyGhostConsentWrap').hidden }));
        check(tag, '每日挑战：地图码与里程、预览图、授权区', /R1-000LFVQ · 2\.60 km/.test(d.code) && !d.previewHidden && d.consentHidden === !loggedIn, d);
        await page.locator('#dailyClose').click();
        await page.waitForFunction(() => !document.getElementById('daily').open, null, { timeout: 8000 });

        await page.locator('#accountButton').click();
        await page.waitForFunction(() => document.getElementById('account').open, null, { timeout: 8000 });
        const a = await ui(page, () => ({
          loggedHidden: document.getElementById('accountLoggedIn').hidden,
          loggedOutHidden: document.getElementById('accountLoggedOut').hidden,
          nameVisible: document.querySelector('.acNameSection').offsetWidth > 0,
          syncVisible: document.querySelector('.acSyncSection').offsetWidth > 0,
          closeW: document.getElementById('accountClose').offsetWidth,
        }));
        check(tag, '账号面板：登录态分区与关闭入口', a.loggedHidden === !loggedIn && a.loggedOutHidden === loggedIn && a.nameVisible === loggedIn && a.syncVisible === loggedIn && a.closeW >= 44, a);
        await page.locator('#accountClose').click();
        await page.waitForFunction(() => !document.getElementById('account').open, null, { timeout: 8000 });

        await page.locator('#moreModes').click();
        await page.waitForFunction(() => document.getElementById('modes').open, null, { timeout: 8000 });
        const m = await ui(page, ids => ({
          buttons: ids.map(id => ({ id, visible: !document.getElementById(id).hidden, w: document.getElementById(id).offsetWidth, h: document.getElementById(id).offsetHeight })),
          preview: (document.getElementById('forestPreview').getAttribute('d') || '').length,
        }), MODES);
        check(tag, '更多赛制四入口与雾岭预览', m.buttons.every(b => b.visible && b.w >= 44 && b.h >= 44) && m.preview > 20, m);
        await page.locator('#modesClose').click();
        await page.waitForFunction(() => !document.getElementById('modes').open, null, { timeout: 8000 });

        // 声音开关（更多工具面板）
        await page.locator('#moreTools').click();
        await page.waitForFunction(() => document.getElementById('sound').offsetWidth > 0, null, { timeout: 8000 });
        const beforeSound = await ui(page, () => document.getElementById('sound').getAttribute('aria-pressed'));
        await page.locator('#sound').click();
        const afterSound = await ui(page, () => document.getElementById('sound').getAttribute('aria-pressed'));
        check(tag, '声音开关状态切换', beforeSound !== afterSound, { beforeSound, afterSound });
        await page.locator('#moreTools').click();

        // 普通赛：进入 -> 输入 -> 暂停/声音面板/重开 -> 退出
        await startRaceCheck(page, tag + '/普通赛', () => page.locator('#start').click());
        const touchState = await homeState(page);
        check(tag + '/普通赛', '触控控件按视口显示', touchState.touchHidden === !vp.touch, { touchHidden: touchState.touchHidden, touch: vp.touch });
        if (vp.touch) {
          for (const id of ['left', 'right', 'brake', 'nitro']) {
            const box = await page.locator('#' + id).boundingBox();
            check(tag + '/普通赛', '触控按钮可命中: ' + id, !!box && box.width >= 44 && box.height >= 44, box);
          }
          await page.touchscreen.tap(boxCenter(await page.locator('#left').boundingBox()).x, boxCenter(await page.locator('#left').boundingBox()).y);
          await page.touchscreen.tap(boxCenter(await page.locator('#right').boundingBox()).x, boxCenter(await page.locator('#right').boundingBox()).y);
        } else {
          await page.keyboard.down('ArrowLeft');
          await page.keyboard.up('ArrowLeft');
          await page.keyboard.down('ArrowRight');
          await page.keyboard.up('ArrowRight');
          await page.keyboard.down('Space');
          await page.keyboard.up('Space');
        }
        check(tag + '/普通赛', '驾驶输入后无页面异常', errors.length === 0, errors);
        await pauseExit(page, tag + '/普通赛', { mixer: true, restart: true, extra: '含声音设置与重开' });

        // 单圈计时
        await startRaceCheck(page, tag + '/计时', () => page.locator('#trial').click());
        await pauseExit(page, tag + '/计时');

        // 四种赛制入口
        for (const id of MODES) {
          await page.locator('#moreModes').click();
          await page.waitForFunction(() => document.getElementById('modes').open, null, { timeout: 8000 });
          await startRaceCheck(page, tag + '/' + id, () => page.locator('#' + id).click());
          await pauseExit(page, tag + '/' + id);
        }

        // 键盘快捷键（PC）
        if (!vp.touch) {
          await page.locator('#start').click();
          await page.waitForFunction(() => document.getElementById('home').hidden, null, { timeout: 10000 });
          await page.keyboard.press('KeyP');
          await page.waitForFunction(() => document.getElementById('panel').open, null, { timeout: 8000 });
          await page.keyboard.press('KeyP');
          await page.waitForFunction(() => !document.getElementById('panel').open, null, { timeout: 8000 });
          await page.keyboard.press('KeyP');
          await page.waitForFunction(() => document.getElementById('panel').open, null, { timeout: 8000 });
          await page.locator('#exit').click();
          check(tag, '键盘 P 暂停/恢复/再暂停与退出', true);
        }
        check(tag, '全组无页面脚本异常且无横向溢出', errors.length === 0 && !(await homeState(page)).overflowX, { errors });
      } finally { await ctx.close(); }
    }
  }

  // 离线闭环：file:// 直开 + SDK 故障，普通赛与雾岭下行均可启动/暂停/退出
  {
    const vp = VIEWPORTS[0], tag = '离线/file://+SDK故障';
    const ctx = await browser.newContext({ viewport: { width: vp.w, height: vp.h }, hasTouch: true, isMobile: true, reducedMotion: 'reduce' });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(String(e.message)));
    await page.route('**/*', route => {
      const u = new URL(route.request().url());
      return u.hostname === 'cdn.jsdelivr.net' ? route.abort('failed') : route.continue();
    });
    try {
      await page.goto(pathToFileURL(ROOT_HTML).href, { waitUntil: 'domcontentloaded' });
      await page.waitForFunction(() => !document.getElementById('start').hidden, null, { timeout: 15000 });
      const off = await homeState(page);
      check(tag, '本地 file:// 打开且 SDK 故障时离线首页可用', off.dailyHidden && off.accountHidden && off.course === '夜港高架' && !off.overflowX, off);
      await startRaceCheck(page, tag + '/普通赛', () => page.locator('#start').click());
      await pauseExit(page, tag + '/普通赛');
      await page.locator('#moreModes').click();
      await page.waitForFunction(() => document.getElementById('modes').open, null, { timeout: 8000 });
      await startRaceCheck(page, tag + '/雾岭下行', () => page.locator('#descentStart').click());
      await pauseExit(page, tag + '/雾岭下行');
      check(tag, '离线闭环无页面脚本异常', errors.length === 0, errors);
    } finally { await ctx.close(); }
  }
  // HTTP 模拟 SDK 故障下离线游戏仍可用
  {
    const tag = '离线/HTTP+SDK故障';
    const { ctx, page, errors } = await openHarness(VIEWPORTS[2], false, 'fail');
    try {
      const h = await homeState(page);
      check(tag, '云 SDK 加载失败时普通开赛仍可用', h.dailyHidden && h.accountHidden && h.course === '夜港高架');
      await startRaceCheck(page, tag + '/普通赛', () => page.locator('#start').click());
      await pauseExit(page, tag + '/普通赛');
      check(tag, '云 SDK 故障下闭环无页面脚本异常', errors.length === 0, errors);
    } finally { await ctx.close(); }
  }
}
function boxCenter(b) { return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; }

main().catch(e => { console.error('HARNESS ERROR ' + (e && e.stack || e)); process.exitCode = 1; })
  .finally(async () => {
    if (browser) await browser.close();
    const failed = results.filter(r => !r.ok);
    const report = {
      environment, elapsedMs: Date.now() - started,
      passed: results.length - failed.length, total: results.length, failed: failed.length,
      rootBytes: fs.statSync(ROOT_HTML).size, rootSha256: sha256(fs.readFileSync(ROOT_HTML)),
      results,
    };
    fs.writeFileSync(path.join(OUTDIR, 'final-acceptance.json'), JSON.stringify(report, null, 2));
    console.log('SUMMARY ' + report.passed + '/' + report.total + ' passed, ' + failed.length + ' failed, ' + report.elapsedMs + 'ms');
    if (failed.length) console.log('FAILED: ' + failed.map(r => r.tag + ' ' + r.name).join(' | '));
  });
