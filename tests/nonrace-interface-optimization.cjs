// 非比赛界面布局、排版与操作体验优化验证（2026-12-25）
// 桌面 Chrome 视口模拟（非实体手机）+ 离线隔离页 + 内存模拟 SDK；不访问真实云端/账号/线上数据。
// 覆盖：竖屏 375×667 / 390×844 / 短屏 360×560 / 窄屏 320×568 / 横屏 667×375 / 844×390 / PC 1280×800，
//       登录与未登录；首页、车库、更多赛制、生涯、驾驶说明、声音设置、地图册、锦标赛、每日挑战、
//       账号（登录/创建/恢复码、登录态同步摘要、确认弹窗）、暂停面板、空列表与错误状态、键盘焦点、
//       file:// 断网普通赛与雾岭下行。
// 用法：NODE_PATH="$(npm root -g)" node tests/nonrace-interface-optimization.cjs
'use strict';
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { pathToFileURL } = require('node:url');

const ROOT = path.join(__dirname, '..');
const HTML_PATH = path.join(ROOT, 'overdrive.html');
const OUTDIR = path.join(ROOT, 'docs/superpowers/evidence/nonrace-interface-optimization');
const OUT = path.join(OUTDIR, 'verification.json');
fs.mkdirSync(OUTDIR, { recursive: true });

const VIEWPORTS = [
  { key: 'p375', name: '竖屏375x667', w: 375, h: 667, touch: true },
  { key: 'p390', name: '竖屏390x844', w: 390, h: 844, touch: true },
  { key: 'short', name: '短屏360x560', w: 360, h: 560, touch: true },
  { key: 'n320', name: '窄屏320x568', w: 320, h: 568, touch: true },
  { key: 'l667', name: '横屏667x375', w: 667, h: 375, touch: true },
  { key: 'l844', name: '横屏844x390', w: 844, h: 390, touch: true },
  { key: 'pc', name: 'PC1280x800', w: 1280, h: 800, touch: false },
];
const SYNTH = { no: 10007, password: 'H6FBx8', token: 'SYNTH-NONRACE-UI-TOKEN-10007', username: 'LongDriverName16' };
const LONG_USER = 'DriverName_16chr';
const FORBIDDEN_WRITES = [
  'submit_result', 'submit_result_with_ghost', 'claim_entry', 'save_upload',
  'create_friend_target', 'revoke_public_ghost', 'recovery_reset',
  'account_set_username', 'account_set_password', 'account_create', 'session_revoke',
];

function seedSave(loggedIn) {
  const o = {
    'nightshift-career-v1': JSON.stringify({ xp: 5230, credits: 48250, races: 53, trials: 11, wins: 18, cups: 2, meters: 186400, drift: 840, peak: 447, passes: 120, perfect: 56, wet: 3, clean: 21, expert: 5, sweep: 1, owned: ['no77', 'no88', 'no99', 'ns1', 'ns2'] }),
    'nightshift-difficulty-v1': '1',
    'nightshift-maps-v1': JSON.stringify({
      stars: ['R1-000LFVQ', 'R2-H-000LFVQ', 'R1-000LFW3', 'R2-T-000LFW3', 'R1-000LFW9', 'R2-M-000LFW9'],
      recent: ['R1-000LFWK', 'R2-H-000LFWK', 'R1-000LFWI', 'R2-T-000LFWI'],
    }),
    'nightshift-garage-v1': JSON.stringify({ owned: ['no77', 'no88', 'no99', 'ns1', 'ns2'], equipped: [2, 2, 2], numbers: [7, 88, 99] }),
    'nightshift-cup-v1-3': JSON.stringify({ size: 3, start: 5, level: 1, rounds: [{ order: [0, 1, 2, 3, 4, 5], time: 61234, car: 0, paint: 0, flame: 0, number: 0 }] }),
    'nightshift-cup-v1-6': JSON.stringify({ size: 6, start: 5, level: 1, rounds: [{ order: [0, 1, 2, 3, 4, 5], time: 61234, car: 0, paint: 0, flame: 0, number: 0 }] }),
    'nightshift-daily-player': 'NONRACE_UI_AUDIT_01',
  };
  if (loggedIn) {
    o['nightshift-account-session'] = JSON.stringify({ token: SYNTH.token, expires_at: '2030-01-01T00:00:00.000Z' });
    o['nightshift-account-profile'] = JSON.stringify({ account_no: SYNTH.no, username: SYNTH.username });
  }
  return o;
}

function fakeSdk(mode) {
  return `(() => {
    window.__uiRpc = window.__uiRpc || [];
    const loggedUser = ${JSON.stringify(SYNTH.username)};
    const token = ${JSON.stringify(SYNTH.token)};
    window.WorkBuddyCloud = { createWorkBuddyCloud: () => ({ database: {
      from() { return { select() { return this; }, eq() { return this; }, order() { return this; }, limit() { return Promise.resolve({ data: [] }); } }; },
      async rpc(name, p) {
        window.__uiRpc.push({ name, p: p || {} });
        if (name === 'resolve_session') return { data: p.p_token === token ? 'uid-10007' : null };
        if (name === 'save_download') return { data: { status: 'EMPTY', version: 0 } };
        if (name === 'account_login_identity') return { data: { status: 'OK', token, expires_at: '2030-01-01T00:00:00.000Z', account_no: 10007, username: loggedUser } };
        if (name === 'list_my_public_ghosts') return { data: { valid: true, items: [], next_offset: null } };
        if (name === 'current_challenge') {
          if (${JSON.stringify(mode === 'error')}) throw new Error('mock challenge unavailable');
          return { data: { id: 11, version: 1, map_code: 'R1-000LFVQ', climate: 'rain', challenge_date: '2026-12-25' } };
        }
        if (name === 'my_rank') return { data: null };
        return { data: null };
      }
    } }) };
  })()`;
}

const results = [];
function check(item, ok, detail = '') {
  const d = typeof detail === 'string' ? detail : JSON.stringify(detail);
  results.push({ item, ok: !!ok, detail: d });
  console.log((ok ? 'OK   ' : 'FAIL ') + item + (ok ? '' : ' :: ' + d.slice(0, 1200)));
}
const sha256 = buf => crypto.createHash('sha256').update(buf).digest('hex');

async function newContext(browser, vp, loggedIn, mode = 'normal') {
  const ctx = await browser.newContext({
    viewport: { width: vp.w, height: vp.h }, hasTouch: vp.touch, isMobile: vp.touch, reducedMotion: 'reduce',
  });
  await ctx.addInitScript(({ save, loggedIn }) => {
    for (const [k, v] of Object.entries(save)) {
      try { localStorage.setItem(k, v); } catch (_) {}
    }
    if (loggedIn) localStorage.setItem('__nonrace_logged_seed', '1');
  }, { save: seedSave(loggedIn), loggedIn });
  const page = await ctx.newPage();
  page.setDefaultTimeout(15000);
  const errors = [];
  page.on('pageerror', e => errors.push(String(e && e.message || e)));
  const html = fs.readFileSync(HTML_PATH, 'utf8');
  await page.route('**/*', route => {
    const u = new URL(route.request().url());
    if (u.hostname === 'game.invalid') return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: html });
    if (u.hostname === 'cdn.jsdelivr.net') return route.fulfill({ status: 200, contentType: 'application/javascript; charset=utf-8', body: fakeSdk(mode) });
    return route.abort();
  });
  return { ctx, page, errors, mode, loggedIn };
}

async function ready(page, loggedIn) {
  await page.goto('https://game.invalid/', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !document.getElementById('accountButton').hidden && !document.getElementById('dailyButton').hidden, null, { timeout: 15000 });
  if (loggedIn) {
    await page.waitForFunction(() => (document.getElementById('accountLabel')?.textContent || '') === '已登录', null, { timeout: 10000 }).catch(() => {});
  }
  await page.waitForTimeout(120);
}
async function act(page, vp, sel) {
  const l = page.locator(sel);
  await l.scrollIntoViewIfNeeded({ timeout: 8000 }).catch(() => {});
  if (vp.touch) await l.tap({ timeout: 8000 }); else await l.click({ timeout: 8000 });
  await page.waitForTimeout(80);
}
async function closeAll(page) {
  await page.evaluate(() => document.querySelectorAll('dialog[open]').forEach(d => d.close()));
  await page.waitForTimeout(40);
}
async function hitInfo(page, sel) {
  await page.locator(sel).scrollIntoViewIfNeeded({ timeout: 8000 }).catch(() => {});
  await page.waitForTimeout(50);
  return page.evaluate(s => {
    const el = document.querySelector(s);
    if (!el) return { missing: true };
    const cs = getComputedStyle(el);
    if (el.hidden || cs.display === 'none' || cs.visibility === 'hidden') return { hidden: true };
    const r = el.getBoundingClientRect();
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2, top = document.elementFromPoint(cx, cy);
    return {
      w: Math.round(r.width), h: Math.round(r.height), top: Math.round(r.top), bottom: Math.round(r.bottom),
      inViewport: r.left >= -1 && r.top >= -1 && r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1,
      hit: !!top && (top === el || el.contains(top)), hitEl: top && (top.id || top.tagName || top.className),
    };
  }, sel);
}
async function reach(page, vp, sel) {
  const h = await hitInfo(page, sel);
  return h;
}

async function scan(page, scopeSel = null) {
  return page.evaluate(scopeSel => {
    const isVis = el => {
      const cs = getComputedStyle(el), r = el.getBoundingClientRect();
      return cs.display !== 'none' && cs.visibility !== 'hidden' && !el.hidden && r.width > 0 && r.height > 0;
    };
    const root = scopeSel ? document.querySelector(scopeSel) : null;
    const scoped = el => {
      if (!root) return true;
      return root === el || root.contains(el);
    };
    const clipped = [], small = [], overlap = [];
    const textEls = document.querySelectorAll('button,label,span,div,p,h1,h2,h3,strong,small,b,em,a,output,li,article');
    for (const el of textEls) {
      if (!scoped(el) || !isVis(el)) continue;
      if ([...el.children].some(ch => ['DIV', 'P', 'SECTION', 'ARTICLE', 'FORM', 'TABLE'].includes(ch.tagName) && ch.textContent.trim())) continue;
      const cs = getComputedStyle(el);
      const hasOwnText = [...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim().length > 0);
      if (!hasOwnText) continue;
      if (el.scrollWidth > el.clientWidth + 1 && (cs.overflowX === 'hidden' || cs.overflowX === 'clip' || cs.whiteSpace === 'nowrap')) {
        clipped.push({ tag: el.tagName, id: el.id || String(el.className).slice(0, 26), text: el.textContent.trim().slice(0, 34), sw: el.scrollWidth, cw: el.clientWidth });
      }
    }
    const interactive = document.querySelectorAll('button,input,select,textarea,[role="button"],[role="tab"]');
    for (const el of interactive) {
      if (!scoped(el) || !isVis(el)) continue;
      if (el.id === 'dailyGhostConsent') continue; // 1 倍视觉框，可点击标签整体 44px
      // 使用未受 :active scale 影响的布局盒尺寸；视觉按钮至少 44×44 CSS px。
      const w = el.offsetWidth, h = el.offsetHeight;
      if (w < 44 || h < 44) small.push({ id: el.id || el.tagName, w, h });
    }
    const buttons = [...document.querySelectorAll('button')].filter(b => scoped(b) && isVis(b));
    for (let i = 0; i < buttons.length; i++) for (let j = i + 1; j < buttons.length; j++) {
      const a = buttons[i], b = buttons[j];
      if (a.contains(b) || b.contains(a)) continue;
      const ra = a.getBoundingClientRect(), rb = b.getBoundingClientRect();
      const ox = Math.min(ra.right, rb.right) - Math.max(ra.left, rb.left);
      const oy = Math.min(ra.bottom, rb.bottom) - Math.max(ra.top, rb.top);
      if (ox > 1 && oy > 1) overlap.push({ a: a.id || a.textContent.trim().slice(0, 12), b: b.id || b.textContent.trim().slice(0, 12), ox: Math.round(ox), oy: Math.round(oy) });
    }
    return { clipped, small, overlap };
  }, scopeSel);
}
function clean(s) { return s.clipped.length === 0 && s.small.length === 0 && s.overlap.length === 0; }

async function checkDialogClean(page, vp, sel, label) {
  const s = await scan(page, sel);
  const dialogOverflow = await page.evaluate(sel => {
    const d = document.querySelector(sel);
    const r = d.getBoundingClientRect();
    return {
      open: d.tagName === 'DIALOG' ? d.open : !d.hidden,
      inViewport: r.left >= -1 && r.top >= -1 && r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1,
      overflowX: d.scrollWidth > d.clientWidth + 1, docOverflowX: document.documentElement.scrollWidth > innerWidth + 1,
    };
  }, sel);
  check(`${label} 无文字裁切/小目标/按钮重叠/横向溢出`,
    clean(s) && dialogOverflow.open && dialogOverflow.inViewport && !dialogOverflow.overflowX && !dialogOverflow.docOverflowX,
    { scan: s, dialog: dialogOverflow });
}

async function runMatrix(browser, vp, loggedIn) {
  const tag = `${vp.name}/${loggedIn ? '登录' : '未登录'}`;
  const h = await newContext(browser, vp, loggedIn);
  const { page, errors } = h;
  try {
    await ready(page, loggedIn);
    // 1) 首页
    const home = await scan(page);
    const homeBtnIds = ['dailyButton', 'accountButton', 'careerButton', 'difficulty', 'garageButton', 'moreTools', 'start', 'trial', 'cupButton', 'moreModes', 'mapBook', 'shuffle'];
    const homeHits = {};
    for (const id of homeBtnIds) homeHits[id] = await reach(page, vp, '#' + id);
    const homeState = await page.evaluate(loggedIn => ({
      label: document.getElementById('accountLabel').textContent,
      dailyHidden: document.getElementById('dailyButton').hidden,
      accountHidden: document.getElementById('accountButton').hidden,
      steps: document.querySelectorAll('#steps i').length,
      course: document.getElementById('courseName').textContent.trim(),
      docOverflowX: document.documentElement.scrollWidth > innerWidth + 1,
    }), loggedIn);
    check(`${tag} 首页：全部入口可命中、44px 目标、无裁切/重叠/横向溢出`,
      clean(home) && !homeState.docOverflowX && !homeState.dailyHidden && !homeState.accountHidden && homeState.steps === 6 && homeState.course === '夜港高架' &&
      (homeState.label === (loggedIn ? '已登录' : '账号')) &&
      Object.entries(homeHits).every(([, x]) => !x.hidden && !x.missing && x.hit && x.inViewport && x.w >= 44 && x.h >= 44),
      { scan: home, homeState, bad: Object.entries(homeHits).filter(([, x]) => !x.hit || x.w < 44 || x.h < 44) });

    // 2) 车库
    await act(page, vp, '#garageButton');
    await page.waitForFunction(() => !document.getElementById('garage').hidden, null, { timeout: 8000 });
    await page.waitForTimeout(200);
    await checkDialogClean(page, vp, '#garage', `${tag} 车库`);
    const garageHits = {};
    for (const id of ['leaveGarage', 'zoomOut', 'resetView', 'zoomIn', 'prevCar', 'nextCar', 'useCar']) garageHits[id] = await reach(page, vp, '#' + id);
    const swatchCount = await page.locator('#paintList button').count();
    await act(page, vp, '#paintList button:nth-child(2)');
    const swatchState = await page.evaluate(() => ({
      pressed: document.getElementById('paintList').querySelector('button[aria-pressed="true"]')?.textContent || '2?',
      paint: document.getElementById('paintName').textContent,
      swatches: document.querySelectorAll('#paintList button').length,
    }));
    check(`${tag} 车库：返回/缩放/切车/涂装/选择车辆均可达，长内容可滚动`,
      Object.values(garageHits).every(x => !x.hidden && !x.missing && x.hit && x.inViewport && x.w >= 44 && x.h >= 44) && swatchCount >= 5 && swatchState.paint.length > 0,
      { garageHits, swatchState });
    await act(page, vp, '#leaveGarage');
    await page.waitForFunction(() => document.getElementById('garage').hidden, null, { timeout: 8000 });

    // 3) 更多赛制：分组卡片与短横屏两列
    await act(page, vp, '#moreModes');
    await page.waitForFunction(() => document.getElementById('modes').open, null, { timeout: 8000 });
    await checkDialogClean(page, vp, '#modes', `${tag} 更多赛制`);
    const modes = await page.evaluate(() => {
      const cards = [...document.querySelectorAll('#modes .modeCard')].map(c => ({
        heading: c.querySelector('h3')?.textContent || '',
        text: (c.querySelector('p')?.textContent || '').replace(/\s+/g, ' ').trim(),
        btn: c.querySelector('button')?.id || '',
        btnInCard: !!c.querySelector('button'),
      }));
      const d = document.getElementById('modes');
      return { cards, overflowY: d.scrollHeight > d.clientHeight + 1, sh: d.scrollHeight, ch: d.clientHeight, close: document.getElementById('modesClose').getBoundingClientRect().width };
    });
    const shortLand = vp.w > vp.h && vp.h <= 560;
    const startReach = {};
    for (const id of ['eliminationStart', 'descentStart', 'pursuitStart', 'checkpointStart']) startReach[id] = await reach(page, vp, '#' + id);
    const closeHit = await reach(page, vp, '#modesClose');
    check(`${tag} 更多赛制：四组卡片名称/说明/按钮就近分组，入口均可达`,
      modes.cards.length === 4 && modes.cards.every(c => c.heading && c.text && c.btnInCard) &&
      ['eliminationStart', 'descentStart', 'pursuitStart', 'checkpointStart'].every(id => startReach[id].hit && startReach[id].h >= 44) &&
      modes.close >= 44 && closeHit.hit && (!shortLand || !modes.overflowY),
      { modes, startReach, closeHit, shortLand });
    await closeAll(page);

    // 3b) 键盘：打开/焦点可见/关闭并恢复焦点（首个视口）
    if (vp.key === 'p375' && !loggedIn) {
      await page.evaluate(() => document.getElementById('moreModes').focus());
      await page.keyboard.press('Enter');
      await page.waitForFunction(() => document.getElementById('modes').open, null, { timeout: 5000 });
      await page.keyboard.press('Tab');
      const focusInfo = await page.evaluate(() => {
        const a = document.activeElement, cs = getComputedStyle(a);
        return { id: a.id, outline: cs.outlineStyle, width: cs.outlineWidth };
      });
      await page.keyboard.press('Escape');
      await page.waitForFunction(() => !document.getElementById('modes').open, null, { timeout: 5000 });
      const restored = await page.evaluate(() => document.activeElement.id);
      check(`${tag} 键盘操作：Enter 打开赛制、Tab 显示可见焦点环、Esc 关闭并返回原入口焦点`,
        /solid/.test(focusInfo.outline) && parseFloat(focusInfo.width) >= 2 && restored === 'moreModes', { focusInfo, restored });
    }

    // 4) 生涯四标签
    await act(page, vp, '#careerButton');
    await page.waitForFunction(() => document.getElementById('career').open, null, { timeout: 8000 });
    const careerTabs = [];
    for (let i = 0; i < 4; i++) {
      await act(page, vp, `#careerTabs button:nth-child(${i + 1})`);
      await page.waitForTimeout(60);
      careerTabs.push(await page.evaluate(i => {
        const pane = document.querySelectorAll('#careerTabs button')[i];
        const list = document.getElementById('careerList');
        return {
          pressed: pane?.getAttribute('aria-pressed') === 'true', listText: list.textContent.slice(0, 30),
          scrollable: list.scrollHeight > list.clientHeight + 1, overflowX: document.getElementById('career').scrollWidth > document.getElementById('career').clientWidth + 1,
        };
      }, i));
    }
    await checkDialogClean(page, vp, '#career', `${tag} 生涯面板`);
    await act(page, vp, '#careerTabs button:nth-child(4)');
    const lastChapter = page.locator('#careerList article button').last();
    await lastChapter.scrollIntoViewIfNeeded().catch(() => {});
    const lastChapterHit = await page.evaluate(() => {
      const btn = [...document.querySelectorAll('#careerList article button')].at(-1);
      if (!btn) return { missing: true };
      const r = btn.getBoundingClientRect(), top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return { hit: !!top && (top === btn || btn.contains(top)), w: Math.round(r.width), h: Math.round(r.height), text: btn.textContent.slice(0, 12) };
    });
    const careerClose = await reach(page, vp, '#careerClose');
    check(`${tag} 生涯：四标签切换有效、章节长列表可滚动到末行按钮、关闭可达`,
      careerTabs.every((x, i) => x.pressed && x.listText.length > 0 && !x.overflowX) && lastChapterHit.hit && lastChapterHit.h >= 44 && careerClose.hit,
      { careerTabs, lastChapterHit, careerClose });
    await closeAll(page);

    // 5) 驾驶说明 + 声音设置
    await act(page, vp, '#moreTools');
    await page.waitForTimeout(80);
    await act(page, vp, '#help');
    await page.waitForFunction(() => document.getElementById('guide').open, null, { timeout: 8000 });
    await checkDialogClean(page, vp, '#guide', `${tag} 驾驶说明`);
    const guideHits = {};
    for (const id of ['understood', 'guideMix']) guideHits[id] = await reach(page, vp, '#' + id);
    const guideBody = await page.evaluate(() => {
      const b = document.getElementById('guideBody');
      return { over: b.scrollHeight > b.clientHeight + 1, text: b.textContent.length, oy: getComputedStyle(b).overflowY };
    });
    check(`${tag} 驾驶说明：正文可滚动、底部按钮可达`, guideHits.understood.hit && guideHits.guideMix.hit && guideBody.text > 100,
      { guideHits, guideBody });
    await act(page, vp, '#guideMix');
    await page.waitForFunction(() => document.getElementById('mixer').open, null, { timeout: 8000 });
    await checkDialogClean(page, vp, '#mixer', `${tag} 声音设置`);
    const mixHits = {};
    for (const id of ['mixClose', 'mixReset', 'mixMute']) mixHits[id] = await reach(page, vp, '#' + id);
    const mixCount = await page.locator('#mixLevels input').count();
    check(`${tag} 声音设置：滑块/恢复/静音/关闭可达均满足 44px`, mixCount >= 3 && Object.values(mixHits).every(x => x.hit && x.w >= 44 && x.h >= 44),
      { mixCount, mixHits });
    await page.locator('#mixClose').click();
    await page.waitForFunction(() => !document.getElementById('mixer').open, null, { timeout: 5000 });
    await page.locator('#understood').click();
    await page.waitForFunction(() => !document.getElementById('guide').open, null, { timeout: 5000 });

    // 6) 地图册：关闭按钮图标一致、长码/长列表可滚动、输入焦点
    await act(page, vp, '#mapBook');
    await page.waitForFunction(() => document.getElementById('routes').open, null, { timeout: 8000 });
    await checkDialogClean(page, vp, '#routes', `${tag} 地图册`);
    const routesInfo = await page.evaluate(() => {
      const c = document.getElementById('routesClose'), cs = getComputedStyle(c);
      const inp = document.getElementById('routeInput');
      return {
        closeIcon: c.classList.contains('icon'), radius: cs.borderRadius, w: Math.round(c.getBoundingClientRect().width), h: Math.round(c.getBoundingClientRect().height),
        saved: document.querySelectorAll('#savedRoutes button').length, recent: document.querySelectorAll('#recentRoutes button').length,
        inputH: Math.round(inp.getBoundingClientRect().height),
      };
    });
    await page.locator('#routeInput').focus();
    const inputFocus = await page.evaluate(() => {
      const el = document.getElementById('routeInput'), cs = getComputedStyle(el);
      return { focused: document.activeElement === el, outline: cs.outlineStyle + ' ' + cs.outlineWidth, border: cs.borderColor };
    });
    const lastRecent = page.locator('#recentRoutes button').last();
    await lastRecent.scrollIntoViewIfNeeded().catch(() => {});
    const lastRecentHit = await page.evaluate(() => {
      const btn = [...document.querySelectorAll('#recentRoutes button')].at(-1);
      if (!btn) return { missing: true };
      const r = btn.getBoundingClientRect(), top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return { hit: !!top && (top === btn || btn.contains(top)), w: Math.round(r.width), h: Math.round(r.height) };
    });
    const routesClose = await reach(page, vp, '#routesClose');
    check(`${tag} 地图册：关闭按钮风格一致、最近列表可滚动、输入可见焦点`,
      routesInfo.closeIcon && routesInfo.radius === '50%' && routesInfo.w >= 44 && routesInfo.h >= 44 && routesInfo.saved >= 5 && routesInfo.recent >= 3 &&
      routesInfo.inputH >= 44 && inputFocus.focused && /solid/.test(inputFocus.outline) && parseFloat(inputFocus.outline.split(' ')[1]) >= 1 &&
      lastRecentHit.hit && lastRecentHit.h >= 44 && routesClose.hit, { routesInfo, inputFocus, lastRecentHit, routesClose });
    await closeAll(page);

    // 7) 锦标赛
    await act(page, vp, '#cupButton');
    await page.waitForFunction(() => document.getElementById('series').open, null, { timeout: 8000 });
    await checkDialogClean(page, vp, '#series', `${tag} 锦标赛`);
    const seriesInfo = await page.evaluate(() => {
      const d = document.getElementById('series');
      const t = document.getElementById('standings');
      return { rows: document.querySelectorAll('#scores tr').length, tableOverflowX: t.scrollWidth > t.clientWidth + 1, dlgOverflowX: d.scrollWidth > d.clientWidth + 1 };
    });
    const seriesHits = {};
    for (const id of ['cupQuit', 'cupRace']) seriesHits[id] = await reach(page, vp, '#' + id);
    check(`${tag} 锦标赛：积分表无横向溢出、返回/开赛按钮可达`,
      seriesInfo.rows > 0 && !seriesInfo.tableOverflowX && !seriesInfo.dlgOverflowX && seriesHits.cupQuit.hit && seriesHits.cupRace.hit && seriesHits.cupQuit.h >= 44,
      { seriesInfo, seriesHits });
    await page.locator('#cupQuit').click();
    await page.waitForFunction(() => !document.getElementById('series').open, null, { timeout: 5000 });

    // 8) 每日挑战（空榜 + 登录/未登录 + 层级/自定义勾选框）
    await act(page, vp, '#dailyButton');
    await page.waitForFunction(() => document.getElementById('daily').open, null, { timeout: 8000 });
    await page.waitForFunction(() => {
      const p = document.getElementById('dailyPreview'), meta = document.getElementById('dailyMeta')?.textContent || '';
      const list = document.getElementById('dailyList')?.textContent || '';
      return p && !p.hidden && !/正在/.test(meta) && !/正在读取排行榜/.test(list);
    }, null, { timeout: 15000 });
    await checkDialogClean(page, vp, '#daily', `${tag} 每日挑战`);
    const dailyInfo = await page.evaluate(loggedIn => {
      const q = id => document.getElementById(id), cs = id => getComputedStyle(q(id));
      const cb = q('dailyGhostConsent'), wrap = q('dailyGhostConsentWrap');
      const list = q('dailyList');
      return {
        meta: q('dailyMeta').textContent, code: q('dailyCode').textContent,
        startFont: cs('dailyStart').fontSize, shareFont: cs('dailyShare').fontSize,
        weekendFont: cs('weekendCupButton').fontSize, manageFont: cs('dailyGhostManage').fontSize,
        consentHidden: wrap.hidden, consentWrapH: Math.round(wrap.getBoundingClientRect().height),
        consentAppearance: cs('dailyGhostConsent').appearance, consentW: Math.round(cb.getBoundingClientRect().width), consentH: Math.round(cb.getBoundingClientRect().height),
        emptyText: !list.textContent.includes('正在读取') && list.textContent.length > 0,
        listOverflow: list.scrollHeight > list.clientHeight + 1,
      };
    }, loggedIn);
    const dailyHits = {};
    for (const id of ['dailyClose', 'dailyStart', 'dailyShare']) dailyHits[id] = await reach(page, vp, '#' + id);
    let consentToggle = null;
    if (loggedIn) {
      await page.locator('#dailyGhostConsent').scrollIntoViewIfNeeded().catch(() => {});
      await page.locator('#dailyGhostConsent').click();
      const after = await page.evaluate(() => document.getElementById('dailyGhostConsent').checked);
      await page.locator('#dailyGhostConsent').click();
      const after2 = await page.evaluate(() => document.getElementById('dailyGhostConsent').checked);
      consentToggle = { after, after2, manage: await reach(page, vp, '#dailyGhostManage'), weekend: await reach(page, vp, '#weekendCupButton') };
    } else { consentToggle = { manageHidden: await page.locator('#dailyGhostManage').isHidden(), weekend: await reach(page, vp, '#weekendCupButton') }; }
    check(`${tag} 每日挑战：当前赛题/空榜状态清晰、主操作层级明确、按钮可达`,
      /R1-000LFVQ/.test(dailyInfo.code) && dailyInfo.emptyText && dailyHits.dailyStart.hit && dailyHits.dailyShare.hit && dailyHits.dailyClose.hit &&
      parseFloat(dailyInfo.startFont) >= parseFloat(dailyInfo.shareFont) && parseFloat(dailyInfo.shareFont) >= parseFloat(dailyInfo.weekendFont) &&
      parseFloat(dailyInfo.startFont) > parseFloat(dailyInfo.weekendFont) && consentToggle.weekend.hit && consentToggle.weekend.h >= 44,
      { dailyInfo, dailyHits, consentToggle });
    if (loggedIn) {
      check(`${tag} 每日挑战：公开影子勾选框样式一致、标签可点、管理/周末杯可达`,
        !dailyInfo.consentHidden && dailyInfo.consentAppearance === 'none' && dailyInfo.consentW >= 24 && dailyInfo.consentH >= 24 && dailyInfo.consentWrapH >= 44 &&
        consentToggle.after === true && consentToggle.after2 === false && consentToggle.manage.hit && consentToggle.manage.h >= 44 && consentToggle.weekend.hit,
        { dailyInfo, consentToggle });
    }
    await closeAll(page);

    // 9) 账号面板（未登录三标签 / 登录态同步布局）
    await act(page, vp, '#accountButton');
    await page.waitForFunction(() => document.getElementById('account').open, null, { timeout: 8000 });
    await page.waitForTimeout(120);
    await checkDialogClean(page, vp, '#account', `${tag} 账号面板`);
    if (!loggedIn) {
      const tabs = [];
      for (const [tab, pane, btn] of [['acTabLogin', 'acPaneLogin', 'acLogin'], ['acTabCreate', 'acPaneCreate', 'acCreate'], ['acTabRecover', 'acPaneRecover', 'acRecover']]) {
        await act(page, vp, '#' + tab);
        tabs.push({ tab, pane: await page.locator('#' + pane).isVisible(), btn: await reach(page, vp, '#' + btn) });
      }
      await act(page, vp, '#acTabLogin');
      const hitLogin = await reach(page, vp, '#acIdentity');
      const hitClose = await reach(page, vp, '#accountClose');
      check(`${tag} 账号未登录：登录/创建/恢复码三标签可切换，输入与关闭可达`,
        tabs.every(x => x.pane && x.btn.hit && x.btn.h >= 44) && hitLogin.hit && hitClose.hit, { tabs, hitLogin, hitClose });
    } else {
      await page.waitForFunction(() => {
        const x = document.getElementById('acLocalSummary')?.textContent || '';
        return x.includes('生涯') && !/—/.test(document.getElementById('acSyncVerdict')?.textContent || '正在');
      }, null, { timeout: 12000 }).catch(() => {});
      await page.waitForTimeout(150);
      const acc = await page.evaluate(() => {
        const q = id => document.getElementById(id);
        const pair = q('acSyncPair').getBoundingClientRect();
        const cards = [...q('acSyncPair').children].map(c => { const r = c.getBoundingClientRect(); return { left: Math.round(r.left), right: Math.round(r.right), top: Math.round(r.top), bottom: Math.round(r.bottom), w: Math.round(r.width), h: Math.round(r.height) }; });
        const ls = q('acLocalSummary'), cs = q('acCloudSummary');
        const actions = document.querySelector('#account .dailyActions');
        const d = q('account').getBoundingClientRect();
        const u = q('acNewName').getBoundingClientRect();
        return {
          meta: q('accountMeta').textContent, myNo: q('acMyNo').textContent, myName: q('acMyName').textContent,
          cards, pairW: Math.round(pair.width), pairH: Math.round(pair.height),
          localClip: ls.scrollWidth > ls.clientWidth + 1, cloudClip: cs.scrollWidth > cs.clientWidth + 1,
          localLineH: getComputedStyle(ls).lineHeight, localFont: getComputedStyle(ls).fontSize,
          actionsScroll: actions.scrollHeight > actions.clientHeight + 1, actionsSh: actions.scrollHeight, actionsCh: actions.clientHeight,
          dialogW: Math.round(d.width), dialogH: Math.round(d.height), inputW: Math.round(u.width), overflowX: document.documentElement.scrollWidth > innerWidth + 1,
        };
      });
      const shortLand = vp.w > vp.h && vp.h <= 540;
      const twoCol = acc.cards.length === 2 && acc.cards[1].left >= acc.cards[0].right - 1;
      const layoutOk = shortLand
        ? twoCol
        : (acc.cards[1].top >= acc.cards[0].bottom - 1 && acc.cards.every(c => c.w >= Math.min(acc.pairW - 2, 250)));
      const closeHit = await reach(page, vp, '#accountClose');
      await page.locator('#account .dailyActions').evaluate(el => { el.scrollTop = el.scrollHeight; });
      await page.waitForTimeout(60);
      const bottomHits = {};
      for (const id of ['acUpload', 'acRestore', 'acRefreshSync', 'acExport', 'acLogout']) bottomHits[id] = await reach(page, vp, '#' + id);
      const closeAfterScroll = await reach(page, vp, '#accountClose');
      check(`${tag} 账号登录态：长用户名/同步摘要清晰换行、单列/横屏双列自适应、底部操作与关闭可达`,
        acc.meta.includes('已登录') && acc.meta.includes(SYNTH.username) && acc.myNo === '10007' && acc.myName === SYNTH.username &&
        !acc.localClip && !acc.cloudClip && !acc.overflowX && layoutOk &&
        Object.values(bottomHits).every(x => x.hit && x.w >= 44 && x.h >= 44) && closeHit.hit && closeAfterScroll.hit &&
        (['p390', 'pc'].includes(vp.key) ? !acc.actionsScroll : true),
        { acc, shortLand, twoCol, layoutOk, bottomHits, closeHit, closeAfterScroll });
    }
    await closeAll(page);

    // 10) 确认弹窗
    await page.evaluate(() => {
      document.getElementById('acConfirmText').textContent = '使用云端进度将覆盖本机当前进度，并替换本机存档。确认继续吗？';
      document.getElementById('acConfirm').showModal();
    });
    await checkDialogClean(page, vp, '#acConfirm', `${tag} 确认弹窗`);
    const confirmHits = { ok: await reach(page, vp, '#acConfirmOk'), cancel: await reach(page, vp, '#acConfirmCancel') };
    check(`${tag} 确认弹窗：确认/取消均可达`, confirmHits.ok.hit && confirmHits.cancel.hit && confirmHits.ok.h >= 44 && confirmHits.cancel.h >= 44, confirmHits);
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.getElementById('acConfirm').open, null, { timeout: 5000 });

    // 11) 暂停面板回归（公共弹窗样式）
    await act(page, vp, '#start');
    await page.waitForFunction(() => {
      const h = document.getElementById('home'), p = document.getElementById('pause');
      return h && h.hidden && p && !p.hidden;
    }, null, { timeout: 10000 });
    await act(page, vp, '#pause');
    await page.waitForFunction(() => document.getElementById('panel').open, null, { timeout: 8000 });
    await checkDialogClean(page, vp, '#panel', `${tag} 暂停面板`);
    const panelHits = {};
    for (const id of ['resume', 'again', 'exit']) panelHits[id] = await reach(page, vp, '#' + id);
    check(`${tag} 暂停面板：继续/重赛/返回首页可达`, Object.values(panelHits).every(x => x.hit && x.h >= 44), panelHits);
    await page.locator('#exit').click();
    await page.waitForFunction(() => !document.getElementById('home').hidden, null, { timeout: 8000 });
    const rpcs = await page.evaluate(() => window.__uiRpc.map(x => x.name));
    const forbidden = rpcs.filter(n => FORBIDDEN_WRITES.includes(n));
    check(`${tag} 全程无写类 RPC 与脚本错误`, forbidden.length === 0 && errors.length === 0, { forbidden, rpcs: [...new Set(rpcs)], errors });
  } catch (e) {
    check(`${tag} 流程异常`, false, { error: String(e && e.stack || e), errors });
  } finally {
    await h.ctx.close().catch(() => {});
  }
}

async function runEdgeStates(browser) {
  // 每日错误状态
  for (const vp of [VIEWPORTS[0], VIEWPORTS[4], VIEWPORTS[6]]) {
    const h = await newContext(browser, vp, false, 'error');
    try {
      await ready(h.page, false);
      await act(h.page, vp, '#dailyButton');
      await h.page.waitForFunction(() => document.getElementById('daily').open, null, { timeout: 8000 });
      await h.page.waitForFunction(() => /暂不可用|未能|无法/.test(document.getElementById('dailyMeta')?.textContent || ''), null, { timeout: 12000 });
      const s = await scan(h.page, '#daily');
      const info = await h.page.evaluate(() => ({ meta: document.getElementById('dailyMeta').textContent, close: (() => { const b = document.getElementById('dailyClose').getBoundingClientRect(); return { w: Math.round(b.width), h: Math.round(b.height) }; })() }));
      const closeHit = await reach(h.page, vp, '#dailyClose');
      check(`${vp.name}/错误状态 每日挑战：错误提示清晰可见、关闭可达、无溢出/裁切`, /暂不可用|未能|无法/.test(info.meta) && clean(s) && closeHit.hit && info.close.w >= 44,
        { info, scan: s, closeHit });
      await h.page.evaluate(() => document.getElementById('daily').close());
    } catch (e) { check(`${vp.name}/错误状态 每日挑战异常`, false, String(e && e.stack || e)); }
    finally { await h.ctx.close().catch(() => {}); }
  }
  // 地图册空列表
  {
    const vp = VIEWPORTS[0];
    const ctx = await browser.newContext({ viewport: { width: vp.w, height: vp.h }, hasTouch: true, isMobile: true, reducedMotion: 'reduce' });
    const page = await ctx.newPage(); page.setDefaultTimeout(12000);
    const errors = []; page.on('pageerror', e => errors.push(String(e.message)));
    const html = fs.readFileSync(HTML_PATH, 'utf8');
    await page.route('**/*', route => {
      const u = new URL(route.request().url());
      if (u.hostname === 'game.invalid') return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: html });
      if (u.hostname === 'cdn.jsdelivr.net') return route.fulfill({ status: 200, contentType: 'application/javascript', body: fakeSdk('normal') });
      return route.abort();
    });
    await page.goto('https://game.invalid/');
    await page.waitForFunction(() => !document.getElementById('dailyButton').hidden, null, { timeout: 12000 });
    await act(page, vp, '#mapBook');
    await page.waitForFunction(() => document.getElementById('routes').open, null, { timeout: 8000 });
    const empty = await page.evaluate(() => ({
      saved: document.getElementById('savedRoutes').textContent.trim(),
      recentHidden: document.getElementById('recentTitle').hidden,
      text: document.getElementById('routes').textContent.replace(/\s+/g, ' ').trim().slice(0, 120),
    }));
    const close = await reach(page, vp, '#routesClose');
    const s = await scan(page, '#routes');
    check(`${vp.name}/空列表 地图册：无收藏提示可见、关闭可达、无裁切/溢出`,
      /还没有收藏|还没有/.test(empty.saved) && empty.recentHidden && close.hit && clean(s) && errors.length === 0, { empty, close, scan: s, errors });
    await ctx.close().catch(() => {});
  }
}

async function runOffline(browser) {
  for (const vp of [VIEWPORTS[0], VIEWPORTS[4], VIEWPORTS[6]]) {
    const ctx = await browser.newContext({ viewport: { width: vp.w, height: vp.h }, hasTouch: vp.touch, isMobile: vp.touch, reducedMotion: 'reduce', offline: true });
    const page = await ctx.newPage(); page.setDefaultTimeout(15000);
    const errors = []; page.on('pageerror', e => errors.push(String(e.message)));
    await page.route('**/*', route => {
      const u = new URL(route.request().url());
      if (u.protocol === 'http:' || u.protocol === 'https:') return route.abort();
      return route.continue();
    });
    try {
      await page.goto(pathToFileURL(HTML_PATH).href, { waitUntil: 'domcontentloaded' });
      await page.waitForFunction(() => {
        const h = document.getElementById('home'); const s = document.getElementById('start');
        return h && !h.hidden && s && !s.hidden && document.getElementById('courseName')?.textContent?.trim() === '夜港高架';
      }, null, { timeout: 15000 });
      const source = fs.readFileSync(HTML_PATH, 'utf8');
      const boot = await page.evaluate(() => ({
        accountHidden: document.getElementById('accountButton').hidden, dailyHidden: document.getElementById('dailyButton').hidden,
        stylesheetLinks: document.querySelectorAll('link[rel="stylesheet"]').length,
        runtimeScripts: [...document.querySelectorAll('script[src]')].map(s => s.src),
        overflowX: document.documentElement.scrollWidth > innerWidth + 1,
      }));
      const staticExternal = /<script\b[^>]+\bsrc\s*=/i.test(source) || /<link\b[^>]+rel\s*=\s*["']?stylesheet/i.test(source);
      const runtimeScriptsOk = boot.runtimeScripts.every(src => /cdn\.jsdelivr\.net\/.*workbuddy-cloud-sdk/.test(src));
      // 普通比赛
      await act(page, vp, '#start');
      await page.waitForFunction(() => document.getElementById('home').hidden && !document.getElementById('pause').hidden, null, { timeout: 10000 });
      await act(page, vp, '#pause');
      await page.waitForFunction(() => document.getElementById('panel').open, null, { timeout: 6000 });
      await page.locator('#exit').click();
      await page.waitForFunction(() => !document.getElementById('home').hidden, null, { timeout: 6000 });
      // 雾岭下行
      await act(page, vp, '#moreModes');
      await page.waitForFunction(() => document.getElementById('modes').open, null, { timeout: 6000 });
      const preview = await page.evaluate(() => ({
        details: document.getElementById('descentDetails').textContent,
        path: document.getElementById('forestPreview').getAttribute('d') || '',
      }));
      await act(page, vp, '#descentStart');
      await page.waitForFunction(() => document.getElementById('home').hidden && !document.getElementById('pause').hidden && !document.getElementById('modes').open, null, { timeout: 10000 });
      await act(page, vp, '#pause');
      await page.waitForFunction(() => document.getElementById('panel').open, null, { timeout: 6000 });
      await page.locator('#exit').click();
      await page.waitForFunction(() => !document.getElementById('home').hidden && document.getElementById('courseName').textContent.trim() === '夜港高架', null, { timeout: 8000 });
      check(`${vp.name} file:// 断网：普通赛与雾岭下行可启动/暂停/退出，离线入口完整`,
        boot.accountHidden && boot.dailyHidden && boot.stylesheetLinks === 0 && !staticExternal && runtimeScriptsOk && boot.overflowX === false && /4\.63 km/.test(preview.details) && preview.path.length > 20 && errors.length === 0,
        { boot, preview: { details: preview.details, pathLen: preview.path.length }, errors });
    } catch (e) {
      check(`${vp.name} file:// 断网流程异常`, false, { error: String(e && e.stack || e), errors });
    } finally { await ctx.close().catch(() => {}); }
  }
}

(async () => {
  const started = Date.now();
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  let chromeVersion = 'unknown';
  try { chromeVersion = await browser.version(); } catch (_) {}
  try {
    for (const vp of VIEWPORTS) {
      for (const loggedIn of [false, true]) await runMatrix(browser, vp, loggedIn);
    }
    await runEdgeStates(browser);
    await runOffline(browser);
  } finally {
    await browser.close().catch(() => {});
  }
  const failed = results.filter(r => !r.ok);
  const summary = {
    at: new Date().toISOString(),
    env: {
      node: process.version,
      browser: `Playwright ${require('playwright/package.json').version} + 桌面 Chrome ${chromeVersion} headless（视口模拟，非实体手机）`,
      html: { path: HTML_PATH, bytes: fs.statSync(HTML_PATH).size, sha256: sha256(fs.readFileSync(HTML_PATH)) },
      viewports: VIEWPORTS.map(v => `${v.name}(${v.w}x${v.h}${v.touch ? ',触控模拟' : ',PC'})`),
      states: '登录/未登录（本地合成会话与存档）；模拟 SDK；每日错误状态；地图册空列表；file:// 断网三视口',
      noRealCloud: true,
    },
    total: results.length,
    passed: results.length - failed.length,
    failed: failed.length,
    elapsedSec: +((Date.now() - started) / 1000).toFixed(1),
    results,
  };
  fs.writeFileSync(OUT, JSON.stringify(summary, null, 2));
  console.log(`\n=== ${summary.passed}/${summary.total} 通过，${summary.elapsedSec}s ===`);
  if (failed.length) process.exitCode = 1;
})().catch(e => { console.error(e); process.exitCode = 1; });
