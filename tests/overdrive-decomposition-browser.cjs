// 超限环线 · HTML 解构第一阶段浏览器验收
// 环境：桌面 Chrome（Playwright headless）+ 视口模拟移动端竖屏/横屏/PC（非实体手机）；
//       受控内存 SDK/路由桩，不连接真实云端、不访问真实账号数据、不写入线上、不生成部署产物。
// 范围：原基线 vs 由 src/overdrive 重组生成的根入口逐字节一致 -> 三视口 × 登录/未登录主矩阵
//       （首页、菜单/车库、普通开赛/暂停退出、单圈计时、每日/账号面板）；
//       另验证 HTTP 断网普通赛、file:// 本地离线、SDK >10 秒延迟加载与明确失败后刷新恢复、
//       旧分享链接、模拟旧档。
// 运行：NODE_PATH="$(npm root -g)" OVERDRIVE_BASELINE_HTML=/tmp/overdrive-decomposition-baseline/overdrive.html node tests/overdrive-decomposition-browser.cjs
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { pathToFileURL } = require('url');
const { chromium } = require('playwright');

const ROOT = path.join(__dirname, '..');
const ROOT_HTML = path.join(ROOT, 'overdrive.html');
const BASELINE_HTML = process.env.OVERDRIVE_BASELINE_HTML || '/tmp/overdrive-decomposition-baseline/overdrive.html';
const OUTDIR = path.join(ROOT, 'docs/superpowers/evidence/overdrive-html-decomposition');
const SHOTS = path.join(OUTDIR, 'shots');
const OUT_JSON = path.join(OUTDIR, process.env.OUT_NAME || 'browser-verification.json');
fs.mkdirSync(SHOTS, { recursive: true });

const VIEWPORTS = [
  { key: 'portrait', name: '竖屏402x776', w: 402, h: 776, touch: true },
  { key: 'landscape', name: '横屏776x402', w: 776, h: 402, touch: true },
  { key: 'pc', name: 'PC1280x800', w: 1280, h: 800, touch: false },
];
const BASE_URL = 'https://game.invalid/';
const SHARE_URL = 'https://game.invalid/?sharecode=QRQW5M6N5G&share=11.1';
const ACCOUNT = { no: '10007', code: 'H6FBx8', token: 'SYNTH-TOKEN-10007', username: 'verify_10007' };
const OLD_SAVE = {
  'nightshift-career-v1': JSON.stringify({ xp: 5000, credits: 12345, races: 40, wins: 15, owned: ['no77'] }),
};
const sha256 = buf => crypto.createHash('sha256').update(buf).digest('hex');
const MARKER = 'loadCourse(0);resetRace();resize();controls();requestAnimationFrame(loop);';
const PROBE_INJECT = 'loadCourse(0);resetRace();resize();controls();window.__probe=()=>({phase,trial:!!trial,daily:!!dailyRun});requestAnimationFrame(loop);';

const results = [];
let browser;
let startedAt;
const environment = {
  browser: 'Playwright + 桌面 Chrome（channel=chrome, headless），视口模拟，非实体手机',
  viewports: VIEWPORTS.map(v => `${v.name}${v.touch ? '（触控模拟）' : '（桌面）'}`),
  baseline: BASELINE_HTML,
  generated: ROOT_HTML,
  mock: '页面路由拦截 + 受控内存 SDK；HTTP 资源均在本机桩内完成，无真实云端/账号/线上访问',
  testAccount: '合成账号 10007 / H6FBx8 仅由受控 SDK 校验；不读写真实账号存档、密码或资料',
  notes: '',
};

function check(section, item, ok, detail) {
  const d = detail === undefined ? '' : (typeof detail === 'string' ? detail : JSON.stringify(detail));
  results.push({ section, item, ok: !!ok, detail: d });
  console.log((ok ? 'OK   ' : 'FAIL ') + '[' + section + '] ' + item + (ok ? '' : ' :: ' + (d || '').slice(0, 900)));
}
const sleep = ms => new Promise(r => setTimeout(r, ms));

function fakeSdk() {
  const S = window.__sdkLog;
  const cfg = window.__mockCfg || {};
  S.scriptAt = performance.now();
  const token = 'SYNTH-TOKEN-10007';
  const safe = v => { try { return JSON.parse(JSON.stringify(v)); } catch (_) { return String(v); } };
  async function rpc(name, params) {
    params = params || {};
    S.rpcs.push({ name, params: safe(params) });
    if (name === 'resolve_session') {
      return params.p_token === token ? { data: 'uid-synth-10007', error: null } : { data: null, error: null };
    }
    if (name === 'account_login_identity') {
      if (params.p_login_type === 'ACCOUNT_NO' && params.p_identifier === '10007' && params.p_access_code === 'H6FBx8') {
        return { data: { status: 'OK', token, expires_at: '2030-01-01T00:00:00.000Z', account_no: 10007, username: 'verify_10007' }, error: null };
      }
      return { data: { status: 'INVALID_CREDENTIAL' }, error: null };
    }
    if (name === 'session_revoke') return { data: true, error: null };
    if (name === 'save_download') return { data: { status: 'EMPTY', version: 0 }, error: null };
    if (name === 'current_challenge') {
      if (cfg.currentError) return { data: null, error: new Error('CURRENT_UNAVAILABLE') };
      return { data: safe(cfg.current || { id: 11, version: 1, map_code: 'R1-000LFVQ', climate: 'rain', challenge_date: '2026-12-25' }), error: null };
    }
    if (name === 'my_rank') return { data: { rank: null, total: 0, best_ms: null }, error: null };
    if (name === 'claim_entry') return { data: { token: 'SYNTH-CLAIM-TOKEN' }, error: null };
    if (name === 'get_weekend_cup') return { data: null, error: new Error('NOT_IN_SCOPE') };
    if (name === 'list_my_public_ghosts') return { data: { valid: true, items: [], next_offset: null }, error: null };
    return { data: null, error: null };
  }
  function from(table) {
    const st = { table, limitN: 10 };
    const builder = {
      select() { return builder; },
      eq() { return builder; },
      order() { return builder; },
      limit(n) { st.limitN = n; S.restCalls.push({ table, limit: n }); return Promise.resolve({ data: [], error: null }); },
    };
    return builder;
  }
  window.WorkBuddyCloud = {
    createWorkBuddyCloud() {
      S.creates++;
      return { database: { rpc, from } };
    },
  };
}

function instrument(html) {
  const n = html.split(MARKER).length - 1;
  if (n !== 1) throw new Error('探针注入点数量异常: ' + n);
  return html.replace(MARKER, () => PROBE_INJECT);
}

const entries = (() => {
  if (!fs.existsSync(BASELINE_HTML)) throw new Error('缺少拆分前基线副本: ' + BASELINE_HTML);
  const rawBase = fs.readFileSync(BASELINE_HTML, 'utf8');
  const rawRoot = fs.readFileSync(ROOT_HTML, 'utf8');
  const shaBase = sha256(Buffer.from(rawBase, 'utf8'));
  const shaRoot = sha256(Buffer.from(rawRoot, 'utf8'));
  return [
    { key: 'baseline', label: '原基线', path: BASELINE_HTML, raw: rawBase, sha: shaBase, instrumented: instrument(rawBase) },
    { key: 'generated', label: '重组入口', path: ROOT_HTML, raw: rawRoot, sha: shaRoot, instrumented: instrument(rawRoot) },
  ];
})();

async function newHarness(entry, vp, opts = {}) {
  const cfg = Object.assign({ current: { id: 11, version: 1, map_code: 'R1-000LFVQ', climate: 'rain', challenge_date: '2026-12-25' }, currentError: false }, opts.cfg || {});
  const ctx = await browser.newContext({
    viewport: { width: vp.w, height: vp.h },
    hasTouch: vp.touch,
    isMobile: vp.touch,
    deviceScaleFactor: 1,
    reducedMotion: 'reduce',
  });
  const seedSession = !!opts.seedSession;
  const seedOldSave = opts.seedOldSave || null;
  const playerKey = opts.playerKey || null;
  await ctx.addInitScript(({ cfg, seedSession, seedOldSave, playerKey }) => {
    window.__mockCfg = cfg;
    window.__sdkLog = { creates: 0, rpcs: [], restCalls: [], scriptAt: null };
    window.__clipboardWrites = [];
    try {
      if (seedSession) {
        localStorage.setItem('nightshift-account-session', JSON.stringify({ token: 'SYNTH-TOKEN-10007', expires_at: '2030-01-01T00:00:00.000Z' }));
        localStorage.setItem('nightshift-account-profile', JSON.stringify({ account_no: 10007, username: 'verify_10007' }));
      }
      if (seedOldSave) for (const k of Object.keys(seedOldSave)) localStorage.setItem(k, seedOldSave[k]);
      if (playerKey) localStorage.setItem('nightshift-daily-player', playerKey);
    } catch (_) {}
    Object.defineProperty(navigator, 'share', { configurable: true, value: undefined });
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: async t => { window.__clipboardWrites.push(t); }, readText: async () => '' },
    });
  }, { cfg, seedSession, seedOldSave, playerKey });

  const page = await ctx.newPage();
  page.setDefaultTimeout(20000);
  const errors = [];
  const consoleLogs = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', msg => {
    if (msg.type() === 'error') consoleLogs.push(msg.text().slice(0, 200));
  });
  const state = { sdkMode: opts.sdkMode || 'ok', lateMs: opts.lateMs || 12000, sdkRequests: [] };
  await page.route('**/*', async route => {
    const u = new URL(route.request().url());
    if (u.hostname === 'game.invalid') {
      return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: entry.instrumented });
    }
    if (u.hostname === 'cdn.jsdelivr.net') {
      state.sdkRequests.push({ at: Date.now(), url: route.request().url() });
      if (state.sdkMode === 'fail') return route.abort('failed');
      if (state.sdkMode === 'late') await sleep(state.lateMs);
      try {
        return await route.fulfill({ status: 200, contentType: 'application/javascript; charset=utf-8', body: '(' + fakeSdk.toString() + ')()' });
      } catch (_) { return; }
    }
    return route.abort();
  });
  return { ctx, page, errors, consoleLogs, state, cfg };
}

async function waitReady(page, timeout = 15000) {
  await page.waitForFunction(() => {
    const d = document.getElementById('dailyButton'), a = document.getElementById('accountButton');
    return d && !d.hidden && a && !a.hidden;
  }, null, { timeout });
}
async function waitLabel(page, text, timeout = 8000) {
  await page.waitForFunction(t => (document.getElementById('accountLabel')?.textContent || '') === t, text, { timeout });
}
async function act(page, vp, sel) {
  const loc = page.locator(sel);
  await loc.scrollIntoViewIfNeeded({ timeout: 5000 });
  if (vp.touch) await loc.tap({ timeout: 8000 });
  else await loc.click({ timeout: 8000 });
  await page.waitForTimeout(40);
}
async function shot(page, name) {
  try { await page.screenshot({ path: path.join(SHOTS, name + '.png'), fullPage: false }); } catch (_) {}
}
async function hitInfo(page, sel) {
  await page.locator(sel).scrollIntoViewIfNeeded({ timeout: 4000 }).catch(() => {});
  await page.waitForTimeout(40);
  return page.evaluate(s => {
    const el = document.querySelector(s);
    if (!el) return { missing: true };
    const r = el.getBoundingClientRect();
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    const hit = document.elementFromPoint(cx, cy);
    const cs = getComputedStyle(el);
    return {
      hidden: !!el.hidden, display: cs.display, w: Math.round(r.width), h: Math.round(r.height),
      inViewport: r.left >= -1 && r.top >= -1 && r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1,
      hit: hit === el || (!!hit && el.contains(hit)),
    };
  }, sel);
}
async function overflowInfo(page) {
  await page.waitForTimeout(40);
  return page.evaluate(() => {
    const dialogs = [...document.querySelectorAll('dialog[open]')].map(d => {
      const r = d.getBoundingClientRect();
      return {
        id: d.id, left: Math.round(r.left), right: Math.round(r.right), top: Math.round(r.top), bottom: Math.round(r.bottom),
        inViewport: r.left >= -1 && r.top >= -1 && r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1,
        scrollW: d.scrollWidth, clientW: d.clientWidth,
      };
    });
    return {
      vw: innerWidth, vh: innerHeight,
      docOverflow: document.documentElement.scrollWidth > innerWidth + 1,
      dialogs,
    };
  });
}
const overflowOk = ov => !ov.docOverflow && ov.dialogs.every(d => d.inViewport && d.scrollW <= d.clientW + 1);

async function openAccount(page, vp) {
  if (!(await page.evaluate(() => document.getElementById('account').open))) await act(page, vp, '#accountButton');
  await page.waitForFunction(() => document.getElementById('account').open, null, { timeout: 8000 });
  await page.waitForTimeout(120);
}
async function closeDialog(page, vp, id, sel) {
  if (await page.evaluate(i => document.getElementById(i).open, id)) {
    await act(page, vp, sel);
    await page.waitForFunction(i => !document.getElementById(i).open, id, { timeout: 6000 });
  }
}
async function waitDailyLoaded(page) {
  await page.waitForFunction(() => {
    const d = document.getElementById('daily');
    if (!d || !d.open) return false;
    const p = document.getElementById('dailyPreview');
    const meta = document.getElementById('dailyMeta')?.textContent || '';
    const list = document.getElementById('dailyList')?.textContent || '';
    return p && !p.hidden && !/正在/.test(meta) && /今天还没有成绩/.test(list);
  }, null, { timeout: 12000 });
}
async function openDaily(page, vp) {
  if (await page.evaluate(() => document.getElementById('daily').open)) await closeDialog(page, vp, 'daily', '#dailyClose');
  await act(page, vp, '#dailyButton');
  await page.waitForFunction(() => document.getElementById('daily').open, null, { timeout: 8000 });
  await waitDailyLoaded(page);
}

async function inspectDaily(h, vp, logged, shotName) {
  const page = h.page;
  await openDaily(page, vp);
  const d = await page.evaluate(() => ({
    meta: document.getElementById('dailyMeta').textContent,
    code: document.getElementById('dailyCode').textContent,
    previewHidden: document.getElementById('dailyPreview').hidden,
    startHidden: document.getElementById('dailyStart').hidden,
    shareHidden: document.getElementById('dailyShare').hidden,
    list: document.getElementById('dailyList').textContent,
    consentHidden: document.getElementById('dailyGhostConsentWrap').hidden,
    manageHidden: document.getElementById('dailyGhostManage').hidden,
    rpcs: window.__sdkLog.rpcs.map(r => r.name),
    rest: window.__sdkLog.restCalls.map(r => r.table),
  }));
  const startHit = await hitInfo(page, '#dailyStart');
  const shareHit = await hitInfo(page, '#dailyShare');
  const ov = await overflowInfo(page);
  if (shotName) await shot(page, shotName);
  await closeDialog(page, vp, 'daily', '#dailyClose');
  return { d, startHit: { hidden: startHit.hidden, hit: startHit.hit }, shareHit: { hidden: shareHit.hidden, hit: shareHit.hit }, ovOk: overflowOk(ov), ov, passed: d.previewHidden === false && /小雨/.test(d.meta) && /R1-000LFVQ/.test(d.code) && d.startHidden === false && d.shareHidden === false && d.list.includes('今天还没有成绩') && (logged ? (d.consentHidden === false && d.manageHidden === false) : (d.consentHidden === true && d.manageHidden === true)) && d.rpcs.includes('current_challenge') && d.rpcs.includes('my_rank') && d.rest.includes('daily_best') && !d.rpcs.includes('claim_entry') && !d.rpcs.includes('submit_result') && !d.rpcs.includes('save_upload') && startHit.hidden === false && startHit.hit && shareHit.hidden === false && shareHit.hit && overflowOk(ov) };
}

async function inspectAccount(h, vp, logged, shotName) {
  const page = h.page;
  await openAccount(page, vp);
  const a = await page.evaluate(() => {
    const s = JSON.parse(localStorage.getItem('nightshift-account-session') || 'null');
    const p = JSON.parse(localStorage.getItem('nightshift-account-profile') || 'null');
    return {
      open: document.getElementById('account').open,
      meta: document.getElementById('accountMeta').textContent,
      label: document.getElementById('accountLabel').textContent,
      inHidden: document.getElementById('accountLoggedIn').hidden,
      outHidden: document.getElementById('accountLoggedOut').hidden,
      myNo: document.getElementById('acMyNo').textContent,
      myName: document.getElementById('acMyName').textContent,
      hasSession: !!s, token: s && s.token, profileNo: p && p.account_no, profileName: p && p.username,
    };
  });
  const ov = await overflowInfo(page);
  if (shotName) await shot(page, shotName);
  await closeDialog(page, vp, 'account', '#accountClose');
  const passed = logged
    ? (a.open && a.meta.startsWith('已登录') && a.meta.includes('编号 10007') && a.label === '已登录' && a.inHidden === false && a.outHidden === true && a.myNo === '10007' && a.myName === 'verify_10007' && a.hasSession && a.token === ACCOUNT.token && a.profileNo === 10007 && a.profileName === 'verify_10007' && overflowOk(ov))
    : (a.open && /未登录 · 离线游玩不受影响/.test(a.meta) && a.label === '账号' && a.outHidden === false && a.inHidden === true && !a.hasSession && overflowOk(ov));
  return { a, ovOk: overflowOk(ov), passed };
}

async function uiLogin(h, vp) {
  const page = h.page;
  await openAccount(page, vp);
  await page.selectOption('#acLoginType', 'ACCOUNT_NO');
  await page.fill('#acIdentity', ACCOUNT.no);
  await page.fill('#acCode', ACCOUNT.code);
  const loginHit = await hitInfo(page, '#acLogin');
  await act(page, vp, '#acLogin');
  await page.waitForFunction(() => {
    const m = document.getElementById('accountMeta')?.textContent || '';
    const p = JSON.parse(localStorage.getItem('nightshift-account-profile') || 'null');
    return m.startsWith('已登录') && m.includes('10007') && p && p.account_no === 10007 && !!localStorage.getItem('nightshift-account-session');
  }, null, { timeout: 10000 });
  const res = await page.evaluate(() => {
    const s = JSON.parse(localStorage.getItem('nightshift-account-session') || 'null');
    const p = JSON.parse(localStorage.getItem('nightshift-account-profile') || 'null');
    return {
      meta: document.getElementById('accountMeta').textContent,
      label: document.getElementById('accountLabel').textContent,
      inHidden: document.getElementById('accountLoggedIn').hidden,
      outHidden: document.getElementById('accountLoggedOut').hidden,
      myNo: document.getElementById('acMyNo').textContent,
      myName: document.getElementById('acMyName').textContent,
      note: document.getElementById('accountNote').textContent,
      sessionToken: s && s.token, profile: p,
      loginCalls: window.__sdkLog.rpcs.filter(r => r.name === 'account_login_identity'),
    };
  });
  const ov = await overflowInfo(page);
  await closeDialog(page, vp, 'account', '#accountClose');
  const calls = res.loginCalls;
  const passed = loginHit.hit && res.meta.startsWith('已登录') && res.meta.includes('编号 10007') && res.label === '已登录' && res.inHidden === false && res.outHidden === true && res.myNo === '10007' && res.myName === 'verify_10007' && /登录成功/.test(res.note) && res.sessionToken === ACCOUNT.token && res.profile && res.profile.account_no === 10007 && calls.length === 1 && calls[0].params.p_login_type === 'ACCOUNT_NO' && calls[0].params.p_identifier === '10007' && calls[0].params.p_access_code === 'H6FBx8' && overflowOk(ov);
  return { meta: res.meta, label: res.label, inHidden: res.inHidden, outHidden: res.outHidden, myNo: res.myNo, myName: res.myName, token: res.sessionToken, profileNo: res.profile && res.profile.account_no, profileName: res.profile && res.profile.username, loginCalls: calls.length, loginParams: calls[0] && calls[0].params, hit: loginHit.hit, ovOk: overflowOk(ov), passed };
}

async function uiLogout(h, vp) {
  const page = h.page;
  await openAccount(page, vp);
  const revokeBefore = await page.evaluate(() => window.__sdkLog.rpcs.filter(r => r.name === 'session_revoke').length);
  await act(page, vp, '#acLogout');
  await page.waitForFunction(() => {
    return document.getElementById('accountLabel')?.textContent === '账号' && localStorage.getItem('nightshift-account-session') === null;
  }, null, { timeout: 8000 });
  const res = await page.evaluate(revBefore => {
    const rs = window.__sdkLog.rpcs.filter(r => r.name === 'session_revoke');
    return {
      label: document.getElementById('accountLabel').textContent,
      meta: document.getElementById('accountMeta').textContent,
      session: localStorage.getItem('nightshift-account-session'),
      note: document.getElementById('accountNote').textContent,
      revokes: rs.length,
      lastToken: rs.length ? rs[rs.length - 1].params.p_token : null,
      revokeAdded: rs.length > revBefore,
      outHidden: document.getElementById('accountLoggedOut').hidden,
      inHidden: document.getElementById('accountLoggedIn').hidden,
    };
  }, revokeBefore);
  await closeDialog(page, vp, 'account', '#accountClose');
  const passed = res.label === '账号' && /未登录 · 离线游玩不受影响/.test(res.meta) && res.session === null && /已退出登录/.test(res.note) && res.revokeAdded && res.lastToken === ACCOUNT.token && res.outHidden === false && res.inHidden === true;
  return { label: res.label, session: res.session, revokes: res.revokes, lastToken: res.lastToken, outHidden: res.outHidden, inHidden: res.inHidden, passed };
}

async function runRace(h, vp) {
  const page = h.page;
  await act(page, vp, '#start');
  await page.waitForFunction(() => window.__probe && ['count', 'race'].includes(window.__probe().phase), null, { timeout: 15000 });
  const started = await page.evaluate(() => ({
    phase: window.__probe().phase,
    homeHidden: document.getElementById('home').hidden,
    pauseHidden: document.getElementById('pause').hidden,
    active: document.getElementById('app').classList.contains('active'),
    trial: window.__probe().trial,
  }));
  await act(page, vp, '#pause');
  await page.waitForFunction(() => document.getElementById('panel').open && window.__probe().phase === 'paused', null, { timeout: 8000 });
  const paused = await page.evaluate(() => ({
    panelOpen: document.getElementById('panel').open,
    resumeHidden: document.getElementById('resume').hidden,
    resumeText: document.getElementById('resume').textContent,
    exitHidden: document.getElementById('exit').hidden,
  }));
  await act(page, vp, '#exit');
  await page.waitForFunction(() => window.__probe().phase === 'home' && !document.getElementById('home').hidden, null, { timeout: 8000 });
  const exited = await page.evaluate(() => ({
    phase: window.__probe().phase,
    panelOpen: document.getElementById('panel').open,
    homeHidden: document.getElementById('home').hidden,
    pauseHidden: document.getElementById('pause').hidden,
    active: document.getElementById('app').classList.contains('active'),
  }));
  const passed = ['count', 'race'].includes(started.phase) && started.homeHidden && !started.pauseHidden && started.active && !started.trial && paused.panelOpen && !paused.resumeHidden && /继续比赛/.test(paused.resumeText) && !paused.exitHidden && exited.phase === 'home' && !exited.panelOpen && !exited.homeHidden && exited.pauseHidden && !exited.active;
  return { started, paused, exited, passed };
}

async function runTiming(h, vp) {
  const page = h.page;
  await act(page, vp, '#trial');
  await page.waitForFunction(() => window.__probe && ['count', 'race'].includes(window.__probe().phase) && window.__probe().trial, null, { timeout: 15000 });
  const started = await page.evaluate(() => ({
    phase: window.__probe().phase,
    trial: window.__probe().trial,
    homeHidden: document.getElementById('home').hidden,
    pauseHidden: document.getElementById('pause').hidden,
  }));
  await act(page, vp, '#pause');
  await page.waitForFunction(() => document.getElementById('panel').open && window.__probe().phase === 'paused', null, { timeout: 8000 });
  const paused = await page.evaluate(() => ({ panelOpen: document.getElementById('panel').open, exitHidden: document.getElementById('exit').hidden }));
  await act(page, vp, '#exit');
  await page.waitForFunction(() => window.__probe().phase === 'home' && !document.getElementById('home').hidden, null, { timeout: 8000 });
  const exited = await page.evaluate(() => ({ phase: window.__probe().phase, homeHidden: document.getElementById('home').hidden }));
  const passed = ['count', 'race'].includes(started.phase) && started.trial === true && started.homeHidden && !started.pauseHidden && paused.panelOpen && !paused.exitHidden && exited.phase === 'home' && !exited.homeHidden;
  return { started, paused, exited, passed };
}

async function runMenuAndGarage(h, vp) {
  const page = h.page;
  const before = await page.evaluate(() => document.getElementById('moreTools').getAttribute('aria-expanded'));
  await act(page, vp, '#moreTools');
  await page.waitForFunction(() => document.getElementById('moreTools').getAttribute('aria-expanded') === 'true', null, { timeout: 5000 });
  const openState = await page.evaluate(() => ({
    expanded: document.getElementById('moreTools').getAttribute('aria-expanded'),
    cls: document.querySelector('.tools').classList.contains('more-open'),
    panelVisible: getComputedStyle(document.getElementById('morePanel')).display !== 'none' || document.querySelector('.tools').classList.contains('more-open'),
    items: document.querySelectorAll('#morePanel button').length,
  }));
  await act(page, vp, '#moreTools');
  await page.waitForFunction(() => document.getElementById('moreTools').getAttribute('aria-expanded') === 'false', null, { timeout: 5000 });
  const closedState = await page.evaluate(() => ({
    expanded: document.getElementById('moreTools').getAttribute('aria-expanded'),
    cls: document.querySelector('.tools').classList.contains('more-open'),
  }));
  await act(page, vp, '#garageButton');
  await page.waitForFunction(() => window.__probe && window.__probe().phase === 'garage' && !document.getElementById('garage').hidden, null, { timeout: 10000 });
  const garageOpen = await page.evaluate(() => ({
    phase: window.__probe().phase,
    garageHidden: document.getElementById('garage').hidden,
    homeHidden: document.getElementById('home').hidden,
  }));
  await act(page, vp, '#leaveGarage');
  await page.waitForFunction(() => window.__probe().phase === 'home' && !document.getElementById('home').hidden, null, { timeout: 8000 });
  const garageClosed = await page.evaluate(() => ({
    phase: window.__probe().phase,
    garageHidden: document.getElementById('garage').hidden,
    homeHidden: document.getElementById('home').hidden,
  }));
  const passed = before === 'false' && openState.expanded === 'true' && openState.cls && openState.items > 0 && closedState.expanded === 'false' && !closedState.cls && garageOpen.phase === 'garage' && !garageOpen.garageHidden && garageOpen.homeHidden && garageClosed.phase === 'home' && garageClosed.garageHidden && !garageClosed.homeHidden;
  return { before, openState, closedState, garageOpen, garageClosed, passed };
}

async function runMatrixFlow(entry, vp, initialLogged) {
  const section = 'A 主矩阵（原基线 vs 重组入口）';
  const tag = `${entry.label}/${vp.name}/${initialLogged ? '登录' : '未登录'}`;
  const h = await newHarness(entry, vp, { seedSession: initialLogged, playerKey: `ODDECOMP_${vp.key}_0001` });
  const snap = {};
  try {
    await h.page.goto(BASE_URL, { waitUntil: 'domcontentloaded' });
    await waitReady(h.page);
    if (initialLogged) {
      await h.page.waitForFunction(() => {
        const l = document.getElementById('accountLabel')?.textContent;
        const m = document.getElementById('accountMeta')?.textContent || '';
        return l === '已登录' && m.startsWith('已登录');
      }, null, { timeout: 10000 });
    }
    const boot = await h.page.evaluate(() => {
      const s = JSON.parse(localStorage.getItem('nightshift-account-session') || 'null');
      const p = JSON.parse(localStorage.getItem('nightshift-account-profile') || 'null');
      return {
        label: document.getElementById('accountLabel').textContent,
        meta: document.getElementById('accountMeta').textContent,
        dHidden: document.getElementById('dailyButton').hidden,
        aHidden: document.getElementById('accountButton').hidden,
        creates: window.__sdkLog.creates,
        rpcs: window.__sdkLog.rpcs.map(r => r.name).sort(),
        hasSession: !!s, token: s && s.token, profileNo: p && p.account_no, profileName: p && p.username,
        homeHidden: document.getElementById('home').hidden,
        startHidden: document.getElementById('start').hidden,
        weekendButtonHidden: document.getElementById('weekendCupButton').hidden,
      };
    });
    const hitStart = await hitInfo(h.page, '#start');
    const hitDaily = await hitInfo(h.page, '#dailyButton');
    const hitAccount = await hitInfo(h.page, '#accountButton');
    const bootOv = await overflowInfo(h.page);
    check(section, `${tag} 启动：入口就绪、两模块各初始化一次、首页可交互无溢出`,
      !boot.dHidden && !boot.aHidden && boot.creates === 2 && boot.homeHidden === false && boot.startHidden === false && boot.weekendButtonHidden === true &&
      hitStart.hidden === false && hitStart.hit && hitDaily.hidden === false && hitDaily.hit && hitAccount.hidden === false && hitAccount.hit && overflowOk(bootOv) &&
      (initialLogged ? (boot.label === '已登录' && boot.meta.startsWith('已登录') && boot.hasSession && boot.token === ACCOUNT.token && boot.profileNo === 10007 && boot.rpcs.includes('resolve_session')) : (boot.label === '账号' && /未登录 · 离线游玩不受影响/.test(boot.meta) && !boot.hasSession && !boot.rpcs.includes('resolve_session'))),
      { boot, hitStart, hitDaily, hitAccount, bootOv });
    snap.boot = { label: boot.label, dHidden: boot.dHidden, aHidden: boot.aHidden, creates: boot.creates, hasSession: boot.hasSession, token: boot.token, profileNo: boot.profileNo, rpcs: boot.rpcs, homeHidden: boot.homeHidden, startHidden: boot.startHidden, weekendButtonHidden: boot.weekendButtonHidden, hit: [hitStart.hit, hitDaily.hit, hitAccount.hit], ovOk: overflowOk(bootOv) };
    if (entry.key === 'generated' && !initialLogged && vp.key === 'portrait') await shot(h.page, 'matrix-portrait-anon-home');

    const menu = await runMenuAndGarage(h, vp);
    check(section, `${tag} 菜单/车库：更多工具展开收起、车库进入与返回首页`, menu.passed, menu);
    snap.menu = menu;

    if (initialLogged) {
      const dAuth = await inspectDaily(h, vp, true, entry.key === 'generated' && vp.key === 'landscape' ? 'matrix-landscape-auth-daily' : null);
      check(section, `${tag} 每日挑战面板（登录态）：赛题加载、勾选/管理入口、可点无溢出`, dAuth.passed, dAuth);
      snap.dailyLoggedIn = dAuth;
      const aAuth = await inspectAccount(h, vp, true, entry.key === 'generated' && vp.key === 'pc' ? 'matrix-pc-auth-account' : null);
      check(section, `${tag} 账号面板（登录态）：资料/会话/布局正确`, aAuth.passed, aAuth);
      snap.accountLoggedIn = aAuth;
    } else {
      const dAnon = await inspectDaily(h, vp, false, entry.key === 'generated' && vp.key === 'portrait' ? 'matrix-portrait-anon-daily' : null);
      check(section, `${tag} 每日挑战面板（未登录）：赛题加载、开始/分享可用无溢出`, dAnon.passed, dAnon);
      snap.dailyLoggedOut = dAnon;
      const aAnon = await inspectAccount(h, vp, false, null);
      check(section, `${tag} 账号面板（未登录）：登录表单可用、状态正确`, aAnon.passed, aAnon);
      snap.accountLoggedOut = aAnon;
    }

    const race = await runRace(h, vp);
    check(section, `${tag} 普通开赛/暂停/返回首页`, race.passed, race);
    snap.race = race;

    const timing = await runTiming(h, vp);
    check(section, `${tag} 单圈计时入口/暂停/返回首页`, timing.passed, timing);
    snap.timing = timing;

    if (!initialLogged) {
      const login = await uiLogin(h, vp);
      check(section, `${tag} 合成账号登录：凭据由受控 SDK 校验、登录态与资料正确`, login.passed, login);
      snap.login = login;
      const dAuth = await inspectDaily(h, vp, true, entry.key === 'generated' && vp.key === 'pc' ? 'matrix-pc-auth-daily' : null);
      check(section, `${tag} 登录后每日挑战面板：登录态入口可用`, dAuth.passed, dAuth);
      snap.dailyLoggedIn = dAuth;
      const aAuth = await inspectAccount(h, vp, true, entry.key === 'generated' && vp.key === 'landscape' ? 'matrix-landscape-auth-account' : null);
      check(section, `${tag} 登录后账号面板：资料/会话正确`, aAuth.passed, aAuth);
      snap.accountLoggedIn = aAuth;
    }

    const logout = await uiLogout(h, vp);
    check(section, `${tag} 退出登录：会话清除并撤销、返回未登录`, logout.passed, logout);
    snap.logout = logout;

    if (initialLogged) {
      const dAnon = await inspectDaily(h, vp, false, null);
      check(section, `${tag} 退出后每日挑战面板（未登录）：入口恢复未登录态`, dAnon.passed, dAnon);
      snap.dailyLoggedOut = dAnon;
      const aAnon = await inspectAccount(h, vp, false, null);
      check(section, `${tag} 退出后账号面板（未登录）：状态恢复`, aAnon.passed, aAnon);
      snap.accountLoggedOut = aAnon;
    }

    check(section, `${tag} 全流程无脚本异常`, h.errors.length === 0, { pageErrors: h.errors });
    snap.pageErrors = h.errors.length;
  } catch (e) {
    check(section, `${tag} 流程异常`, false, { error: e.message, stack: String(e.stack || '').split('\n').slice(1, 4), pageErrors: h.errors });
    snap.exception = e.message;
  } finally {
    await h.ctx.close().catch(() => {});
  }
  return snap;
}

function diffValues(a, b, prefix = '', out = []) {
  if (a === b) return out;
  if (typeof a !== typeof b || a === null || b === null || typeof a !== 'object') {
    out.push(`${prefix || '<root>'}: ${JSON.stringify(a)} != ${JSON.stringify(b)}`);
    return out;
  }
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) {
      out.push(`${prefix}: array mismatch ${JSON.stringify(a)} != ${JSON.stringify(b)}`);
      return out;
    }
    for (let i = 0; i < a.length; i++) diffValues(a[i], b[i], `${prefix}[${i}]`, out);
    return out;
  }
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const k of keys) diffValues(a[k], b[k], prefix ? `${prefix}.${k}` : k, out);
  return out;
}

async function runMainMatrix() {
  const section = 'A 主矩阵（原基线 vs 重组入口）';
  const snaps = {};
  for (const vp of VIEWPORTS) {
    for (const initialLogged of [false, true]) {
      for (const entry of entries) {
        const key = `${vp.key}/${initialLogged ? 'login' : 'anon'}/${entry.key}`;
        snaps[key] = await runMatrixFlow(entry, vp, initialLogged);
      }
      const baseKey = `${vp.key}/${initialLogged ? 'login' : 'anon'}/baseline`;
      const genKey = `${vp.key}/${initialLogged ? 'login' : 'anon'}/generated`;
      const diff = diffValues(snaps[baseKey], snaps[genKey]);
      check(section, `${vp.name}/${initialLogged ? '登录' : '未登录'} 原基线与重组入口行为快照一致`, diff.length === 0, diff);
    }
  }
}

async function runHttpOffline() {
  const section = 'B HTTP 断网普通赛';
  for (const vp of VIEWPORTS) {
    const snaps = {};
    for (const entry of entries) {
      const tag = `${entry.label}/${vp.name}`;
      const h = await newHarness(entry, vp, { playerKey: `ODDECOMP_OFF_${vp.key}_0001` });
      try {
        await h.page.goto(BASE_URL, { waitUntil: 'domcontentloaded' });
        await waitReady(h.page);
        await h.ctx.setOffline(true);
        await act(h.page, vp, '#start');
        await h.page.waitForFunction(() => window.__probe && ['count', 'race'].includes(window.__probe().phase), null, { timeout: 15000 });
        const started = await h.page.evaluate(() => ({
          phase: window.__probe().phase,
          offline: navigator.onLine === false,
          homeHidden: document.getElementById('home').hidden,
          pauseHidden: document.getElementById('pause').hidden,
          active: document.getElementById('app').classList.contains('active'),
        }));
        await act(h.page, vp, '#pause');
        await h.page.waitForFunction(() => document.getElementById('panel').open && window.__probe().phase === 'paused', null, { timeout: 8000 });
        await act(h.page, vp, '#exit');
        await h.page.waitForFunction(() => window.__probe().phase === 'home' && !document.getElementById('home').hidden, null, { timeout: 8000 });
        const back = await h.page.evaluate(() => ({ phase: window.__probe().phase, homeHidden: document.getElementById('home').hidden }));
        const passed = started.offline && ['count', 'race'].includes(started.phase) && started.homeHidden && !started.pauseHidden && started.active && back.phase === 'home' && !back.homeHidden && h.errors.length === 0;
        check(section, `${tag} 页面就绪后断网仍可进入普通比赛并暂停退出`, passed, { started, back, errors: h.errors });
        snaps[entry.key] = { started, back, pageErrors: h.errors.length };
      } catch (e) {
        check(section, `${tag} 断网普通赛异常`, false, { error: e.message, pageErrors: h.errors });
        snaps[entry.key] = { exception: e.message };
      } finally { await h.ctx.close().catch(() => {}); }
    }
    const diff = diffValues(snaps.baseline, snaps.generated);
    check(section, `${vp.name} 原基线与重组入口断网普通赛快照一致`, diff.length === 0, diff);
  }
}

async function runFileOffline() {
  const section = 'C file:// 本地离线入口';
  for (const vp of VIEWPORTS) {
    const snaps = {};
    for (const entry of entries) {
      const tag = `${entry.label}/${vp.name}`;
      const ctx = await browser.newContext({ viewport: { width: vp.w, height: vp.h }, hasTouch: vp.touch, isMobile: vp.touch, deviceScaleFactor: 1, reducedMotion: 'reduce' });
      const page = await ctx.newPage();
      page.setDefaultTimeout(20000);
      const errors = [];
      const aborted = [];
      page.on('pageerror', e => errors.push(e.message));
      await page.route(/^https?:\/\//, route => { aborted.push(route.request().url()); return route.abort(); });
      try {
        await page.goto(pathToFileURL(entry.path).href, { waitUntil: 'load' });
        await page.waitForFunction(() => document.getElementById('start') && !document.getElementById('start').hidden && !document.getElementById('home').hidden, null, { timeout: 15000 });
        const boot = await page.evaluate(() => ({
          protocol: location.protocol,
          homeHidden: document.getElementById('home').hidden,
          startHidden: document.getElementById('start').hidden,
          dailyHidden: document.getElementById('dailyButton').hidden,
          accountHidden: document.getElementById('accountButton').hidden,
          externalTags: document.querySelectorAll('link[rel="stylesheet"], script[src]').length,
          hasStartGame: typeof document.getElementById('start').onclick === 'function',
        }));
        const hitStart = await hitInfo(page, '#start');
        await act(page, vp, '#start');
        await page.waitForFunction(() => document.getElementById('home').hidden && !document.getElementById('pause').hidden && document.getElementById('app').classList.contains('active'), null, { timeout: 15000 });
        const started = await page.evaluate(() => ({ homeHidden: document.getElementById('home').hidden, pauseHidden: document.getElementById('pause').hidden, active: document.getElementById('app').classList.contains('active') }));
        await act(page, vp, '#pause');
        await page.waitForFunction(() => document.getElementById('panel').open, null, { timeout: 8000 });
        const paused = await page.evaluate(() => ({ panelOpen: document.getElementById('panel').open, exitHidden: document.getElementById('exit').hidden }));
        await act(page, vp, '#exit');
        await page.waitForFunction(() => !document.getElementById('home').hidden && document.getElementById('pause').hidden, null, { timeout: 8000 });
        const exited = await page.evaluate(() => ({ homeHidden: document.getElementById('home').hidden, pauseHidden: document.getElementById('pause').hidden }));
        const passed = boot.protocol === 'file:' && !boot.homeHidden && !boot.startHidden && hitStart.hit && !hitStart.hidden && boot.dailyHidden && boot.accountHidden && started.active && started.homeHidden && !started.pauseHidden && paused.panelOpen && !paused.exitHidden && !exited.homeHidden && exited.pauseHidden && errors.length === 0;
        check(section, `${tag} 直接以 file:// 打开：离线普通赛可开赛/暂停/退出，无外链样式或脚本标签`, passed, { boot, hitStart, started, paused, exited, errors, abortedCount: aborted.length });
        snaps[entry.key] = { boot: { protocol: boot.protocol, homeHidden: boot.homeHidden, startHidden: boot.startHidden, dailyHidden: boot.dailyHidden, accountHidden: boot.accountHidden, externalTags: boot.externalTags }, hitStart: hitStart.hit, started, paused, exited, pageErrors: errors.length };
      } catch (e) {
        check(section, `${tag} file:// 流程异常`, false, { error: e.message, pageErrors: errors });
        snaps[entry.key] = { exception: e.message };
      } finally { await ctx.close().catch(() => {}); }
    }
    const diff = diffValues(snaps.baseline, snaps.generated);
    check(section, `${vp.name} 原基线与重组入口 file:// 快照一致`, diff.length === 0, diff);
  }
}

async function runLateLoad() {
  const section = 'D SDK 超过 10 秒延迟加载';
  const combos = [];
  for (const entry of entries) for (const vp of VIEWPORTS) combos.push({ entry, vp });
  const snaps = {};
  await Promise.all(combos.map(async ({ entry, vp }) => {
    const tag = `${entry.label}/${vp.name}`;
    const h = await newHarness(entry, vp, { sdkMode: 'late', lateMs: 12000, playerKey: `ODDECOMP_LATE_${vp.key}_0001` });
    try {
      const t0 = Date.now();
      await h.page.goto(BASE_URL, { waitUntil: 'domcontentloaded' });
      const wait = 10600 - (Date.now() - t0);
      if (wait > 0) await sleep(wait);
      const mid = await h.page.evaluate(() => ({
        dHidden: document.getElementById('dailyButton').hidden,
        aHidden: document.getElementById('accountButton').hidden,
        creates: window.__sdkLog.creates,
        sdk: !!window.WorkBuddyCloud,
        startVisible: !document.getElementById('start').hidden,
      }));
      await waitReady(h.page, 9000);
      await h.page.waitForTimeout(400);
      const post = await h.page.evaluate(() => {
        const nav = performance.getEntriesByType('navigation')[0];
        return {
          creates: window.__sdkLog.creates,
          dHidden: document.getElementById('dailyButton').hidden,
          aHidden: document.getElementById('accountButton').hidden,
          label: document.getElementById('accountLabel').textContent,
          scriptAt: window.__sdkLog.scriptAt,
          dcl: nav ? nav.domContentLoadedEventEnd : null,
        };
      });
      await h.page.evaluate(() => {
        const s = document.querySelector('script[src*="workbuddy-cloud-sdk"]');
        if (s) { s.dispatchEvent(new Event('load')); s.dispatchEvent(new Event('load')); }
      });
      await h.page.waitForTimeout(400);
      const afterExtra = await h.page.evaluate(() => ({ creates: window.__sdkLog.creates }));
      const daily = await inspectDaily(h, vp, false, null);
      check(section, `${tag} 10.6 秒仍隐藏且未初始化；迟到加载后两入口恢复、各初始化一次、重复 load 不重复初始化，每日面板可用`,
        mid.dHidden && mid.aHidden && mid.creates === 0 && mid.sdk === false && mid.startVisible &&
        !post.dHidden && !post.aHidden && post.creates === 2 && post.label === '账号' && typeof post.scriptAt === 'number' && typeof post.dcl === 'number' && (post.scriptAt - post.dcl) > 10000 &&
        afterExtra.creates === 2 && h.state.sdkRequests.length === 1 && daily.passed && h.errors.length === 0,
        { mid, post, scriptMinusDcl: post.scriptAt - post.dcl, afterExtra, sdkRequests: h.state.sdkRequests.length, dailyPassed: daily.passed, errors: h.errors });
      snaps[`${vp.key}/${entry.key}`] = { mid, postCreates: post.creates, over10s: (post.scriptAt - post.dcl) > 10000, afterExtra: afterExtra.creates, sdkRequests: h.state.sdkRequests.length, dailyPassed: daily.passed, pageErrors: h.errors.length };
    } catch (e) {
      check(section, `${tag} 延迟加载测试异常`, false, { error: e.message, pageErrors: h.errors });
      snaps[`${vp.key}/${entry.key}`] = { exception: e.message };
    } finally { await h.ctx.close().catch(() => {}); }
  }));
  for (const vp of VIEWPORTS) {
    const diff = diffValues(snaps[`${vp.key}/baseline`], snaps[`${vp.key}/generated`]);
    check(section, `${vp.name} 原基线与重组入口延迟加载结果一致（除耗时数值外）`, diff.length === 0, diff);
  }
}

async function runLoadFailure() {
  const section = 'E SDK 明确加载失败与刷新恢复';
  const combos = [];
  for (const entry of entries) for (const vp of VIEWPORTS) combos.push({ entry, vp });
  const snaps = {};
  await Promise.all(combos.map(async ({ entry, vp }) => {
    const tag = `${entry.label}/${vp.name}`;
    const h = await newHarness(entry, vp, { sdkMode: 'fail', playerKey: `ODDECOMP_FAIL_${vp.key}_0001` });
    try {
      await h.page.goto(BASE_URL, { waitUntil: 'domcontentloaded' });
      await sleep(10600);
      const mid = await h.page.evaluate(() => ({
        dHidden: document.getElementById('dailyButton').hidden,
        aHidden: document.getElementById('accountButton').hidden,
        creates: window.__sdkLog.creates,
        sdk: !!window.WorkBuddyCloud,
        startVisible: !document.getElementById('start').hidden,
      }));
      const failRequests = h.state.sdkRequests.length;
      const race = await runRace(h, vp);
      h.state.sdkMode = 'ok';
      await h.page.reload({ waitUntil: 'domcontentloaded' });
      await waitReady(h.page, 15000);
      const post = await h.page.evaluate(() => ({
        dHidden: document.getElementById('dailyButton').hidden,
        aHidden: document.getElementById('accountButton').hidden,
        creates: window.__sdkLog.creates,
        label: document.getElementById('accountLabel').textContent,
        sdk: !!window.WorkBuddyCloud,
      }));
      const daily = await inspectDaily(h, vp, false, null);
      const passed = mid.dHidden && mid.aHidden && mid.creates === 0 && mid.sdk === false && mid.startVisible && failRequests === 1 &&
        race.passed && !post.dHidden && !post.aHidden && post.creates === 2 && post.sdk && post.label === '账号' &&
        h.state.sdkRequests.length === 2 && daily.passed && h.errors.length === 0;
      check(section, `${tag} 明确失败后入口隐藏、离线可开赛、不自动重试；刷新后恢复且两模块各初始化一次`,
        passed, { mid, failRequests, racePassed: race.passed, post, totalRequests: h.state.sdkRequests.length, dailyPassed: daily.passed, errors: h.errors });
      snaps[`${vp.key}/${entry.key}`] = { mid, failRequests, racePassed: race.passed, post, totalRequests: h.state.sdkRequests.length, dailyPassed: daily.passed, pageErrors: h.errors.length };
    } catch (e) {
      check(section, `${tag} 加载失败测试异常`, false, { error: e.message, pageErrors: h.errors });
      snaps[`${vp.key}/${entry.key}`] = { exception: e.message };
    } finally { await h.ctx.close().catch(() => {}); }
  }));
  for (const vp of VIEWPORTS) {
    const diff = diffValues(snaps[`${vp.key}/baseline`], snaps[`${vp.key}/generated`]);
    check(section, `${vp.name} 原基线与重组入口加载失败/刷新恢复结果一致`, diff.length === 0, diff);
  }
}

async function runShareLink() {
  const section = 'F 旧分享链接';
  for (const vp of VIEWPORTS) {
    const snaps = {};
    for (const entry of entries) {
      const tag = `${entry.label}/${vp.name}`;
      const h = await newHarness(entry, vp, { playerKey: `ODDECOMP_SHARE_${vp.key}_0001` });
      try {
        await h.page.goto(SHARE_URL, { waitUntil: 'domcontentloaded' });
        await h.page.waitForFunction(() => document.getElementById('daily').open, null, { timeout: 15000 });
        await h.page.waitForFunction(() => {
          const el = document.getElementById('dailyShareState');
          const t = el?.textContent || '';
          return !!t && !t.includes('正在核对');
        }, null, { timeout: 15000 });
        const state = await h.page.evaluate(() => ({
          open: document.getElementById('daily').open,
          shareState: document.getElementById('dailyShareState').textContent,
          startHidden: document.getElementById('dailyStart').hidden,
          rpcs: window.__sdkLog.rpcs.map(r => r.name),
          ov: (() => { const d = document.getElementById('daily').getBoundingClientRect(); return { inViewport: d.left >= -1 && d.top >= -1 && d.right <= innerWidth + 1 && d.bottom <= innerHeight + 1 }; })(),
        }));
        await closeDialog(h.page, vp, 'daily', '#dailyClose');
        const home = await h.page.evaluate(() => ({ startVisible: !document.getElementById('start').hidden, homeHidden: document.getElementById('home').hidden }));
        const passed = state.open && /仍可参与/.test(state.shareState) && state.startHidden === false && !state.rpcs.includes('claim_entry') && !state.rpcs.includes('submit_result') && state.ov.inViewport && home.startVisible && !home.homeHidden && h.errors.length === 0;
        check(section, `${tag} 直接打开旧分享链接：自动展示并核对为仍可参与、不自称开赛/提交、可关闭返回首页`, passed, { state, home, errors: h.errors });
        snaps[entry.key] = { shareState: state.shareState, startHidden: state.startHidden, rpcs: state.rpcs.slice().sort(), ov: state.ov, home, pageErrors: h.errors.length };
      } catch (e) {
        check(section, `${tag} 旧分享链接异常`, false, { error: e.message, pageErrors: h.errors });
        snaps[entry.key] = { exception: e.message };
      } finally { await h.ctx.close().catch(() => {}); }
    }
    const diff = diffValues(snaps.baseline, snaps.generated);
    check(section, `${vp.name} 原基线与重组入口旧分享链接快照一致`, diff.length === 0, diff);
  }
}

async function runOldSave() {
  const section = 'G 模拟旧档';
  for (const vp of VIEWPORTS) {
    const snaps = {};
    for (const entry of entries) {
      const tag = `${entry.label}/${vp.name}`;
      const h = await newHarness(entry, vp, { seedOldSave: OLD_SAVE, playerKey: `ODDECOMP_OLD_${vp.key}_0001` });
      try {
        await h.page.goto(BASE_URL, { waitUntil: 'domcontentloaded' });
        await waitReady(h.page);
        const boot = await h.page.evaluate(old => {
          const now = {};
          for (const k of Object.keys(old)) now[k] = localStorage.getItem(k);
          return {
            stored: now,
            unchanged: Object.keys(old).every(k => now[k] === old[k]),
            startHidden: document.getElementById('start').hidden,
            levelChip: document.getElementById('levelChip').textContent,
            label: document.getElementById('accountLabel').textContent,
          };
        }, OLD_SAVE);
        const race = await runRace(h, vp);
        const after = await h.page.evaluate(old => {
          const now = {};
          for (const k of Object.keys(old)) now[k] = localStorage.getItem(k);
          return Object.keys(old).every(k => now[k] === old[k]);
        }, OLD_SAVE);
        const passed = boot.unchanged && boot.startHidden === false && !!boot.levelChip && boot.label === '账号' && race.passed && after && h.errors.length === 0;
        check(section, `${tag} 旧版生涯存档字段启动后保持原样、可正常开赛/暂停退出`, passed, { boot, racePassed: race.passed, unchangedAfterRace: after, errors: h.errors });
        snaps[entry.key] = { unchanged: boot.unchanged, startHidden: boot.startHidden, levelChip: boot.levelChip, label: boot.label, racePassed: race.passed, unchangedAfterRace: after, pageErrors: h.errors.length };
      } catch (e) {
        check(section, `${tag} 模拟旧档异常`, false, { error: e.message, pageErrors: h.errors });
        snaps[entry.key] = { exception: e.message };
      } finally { await h.ctx.close().catch(() => {}); }
    }
    const diff = diffValues(snaps.baseline, snaps.generated);
    check(section, `${vp.name} 原基线与重组入口模拟旧档快照一致`, diff.length === 0, diff);
  }
}

(async () => {
  startedAt = Date.now();
  environment.entries = entries.map(e => ({ key: e.key, path: e.path, bytes: Buffer.byteLength(e.raw, 'utf8'), sha256: e.sha }));
  check('0 入口一致性', '原基线副本与重组入口逐字节一致', entries[0].raw === entries[1].raw && entries[0].sha === entries[1].sha, { baseline: entries[0].sha, generated: entries[1].sha });
  browser = await chromium.launch({ channel: 'chrome', headless: true });
  environment.chromeVersion = browser.version();
  console.log('环境：' + JSON.stringify(environment));
  try {
    await runMainMatrix();
    await runHttpOffline();
    await runFileOffline();
    await runLateLoad();
    await runLoadFailure();
    await runShareLink();
    await runOldSave();
  } catch (e) {
    check('总控', '运行异常', false, { error: e.message, stack: String(e.stack || '').split('\n').slice(0, 6) });
  } finally {
    await browser.close().catch(() => {});
  }
  const failed = results.filter(r => !r.ok);
  const summary = {
    environment,
    startedAt: new Date(startedAt).toISOString(),
    durationMs: Date.now() - startedAt,
    total: results.length,
    passed: results.length - failed.length,
    failed: failed.length,
    results,
  };
  fs.writeFileSync(OUT_JSON, JSON.stringify(summary, null, 2));
  console.log(`\n=== ${summary.passed}/${summary.total} 通过，耗时 ${(summary.durationMs / 1000).toFixed(1)}s ===`);
  for (const r of failed) console.log('FAILED: [' + r.section + '] ' + r.item + ' :: ' + r.detail.slice(0, 500));
  if (failed.length) process.exitCode = 1;
  else console.log('HTML 解构第一阶段浏览器验收全部通过（桌面 Chrome 视口模拟，非实体手机）');
})().catch(e => { console.error('FATAL', e); process.exitCode = 1; });
