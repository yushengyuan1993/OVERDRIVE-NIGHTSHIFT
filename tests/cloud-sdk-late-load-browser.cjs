// 云 SDK 延迟加载修复浏览器验收：离线隔离页 + 受控模拟 SDK + 桌面 Chrome 视口模拟。
// 不访问真实云端、不读写真实账号 10007、不生成构建产物、不提交/部署。
// 运行：NODE_PATH="$(npm root -g)" node tests/cloud-sdk-late-load-browser.cjs
'use strict';
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.join(__dirname, '..');
const HTML = fs.readFileSync(path.join(ROOT, 'overdrive.html'), 'utf8');
const OUTDIR = path.join(ROOT, 'docs/superpowers/evidence/cloud-sdk-late-load');
const SHOTS = path.join(OUTDIR, 'shots');
const OUT_NAME = process.env.OUT_NAME || 'browser-verification.json';
fs.mkdirSync(SHOTS, { recursive: true });

const BASE_URL = 'https://game.invalid/?sharecode=QRQW5M6N5G';
const VIEWPORTS = [
  { key: 'portrait', name: '竖屏402x776', w: 402, h: 776, touch: true },
  { key: 'landscape', name: '横屏776x402', w: 776, h: 402, touch: true },
  { key: 'pc', name: 'PC1280x800', w: 1280, h: 800, touch: false },
];
const results = [];
const environment = {
  browser: 'Playwright + 桌面 Chrome (channel=chrome, headless)，模拟视口，非实体手机',
  url: BASE_URL + '（隔离页面，非线上部署页）',
  source: 'overdrive.html（本地当前源码）',
  mock: '页面路由拦截插入受控内存 SDK；无真实网络、无真实云端/数据库访问',
  testAccount: '合成账号 10007 / 密码 H6FBx8 仅由受控 SDK 校验，未登录或修改真实账号',
  viewports: VIEWPORTS.map(v => `${v.name}${v.touch ? '（触控模拟）' : '（桌面）'}`),
};
let browser;
let startedAt = null;

function check(section, item, ok, detail) {
  const d = detail === undefined ? '' : (typeof detail === 'string' ? detail : JSON.stringify(detail));
  results.push({ section, item, ok: !!ok, detail: d });
  console.log((ok ? 'OK   ' : 'FAIL ') + '[' + section + '] ' + item + (ok ? '' : ' :: ' + (d || '').slice(0, 1000)));
}

// 受控 SDK：所有 RPC/REST 均在本页内存完成；不引用任何真实服务。
function fakeSdk() {
  const S = window.__sdkLog;
  const cfg = window.__mockCfg;
  S.scriptAt = performance.now();
  const validToken = cfg.validToken || 'SYNTH-TOKEN-10007';
  const safeClone = v => { try { return JSON.parse(JSON.stringify(v)); } catch (_) { return String(v); } };

  async function rpc(name, params) {
    params = params || {};
    S.rpcs.push({ name, params: safeClone(params), at: performance.now() });
    if (name === 'resolve_session') {
      const mode = cfg.resolveMode || 'valid';
      if (mode === 'hang') {
        return await new Promise(resolve => {
          window.__mockPending.push({ token: params.p_token, resolve });
        });
      }
      if (mode === 'throw') throw new Error('NETWORK_DOWN');
      if (mode === 'error') return { data: null, error: new Error('NETWORK_DOWN') };
      if (mode === 'malformed') return { error: null };
      if (mode === 'malformed-object') return { data: { unexpected: true }, error: null };
      if (mode === 'invalid') return { data: null, error: null };
      if (mode === 'valid') {
        if (params.p_token === validToken) return { data: 'uid-synth-10007', error: null };
        return { data: null, error: null };
      }
      return { data: null, error: new Error('UNKNOWN_RESOLVE_MODE') };
    }
    if (name === 'account_login_identity') {
      if (params.p_login_type === 'ACCOUNT_NO' && params.p_identifier === '10007' && params.p_access_code === 'H6FBx8') {
        return { data: { status: 'OK', token: validToken, expires_at: '2030-01-01T00:00:00.000Z', account_no: 10007, username: 'verify_10007' }, error: null };
      }
      return { data: { status: 'INVALID_CREDENTIAL' }, error: null };
    }
    if (name === 'session_revoke') return { data: true, error: null };
    if (name === 'save_download') return { data: { status: 'EMPTY', version: 0 }, error: null };
    if (name === 'current_challenge') {
      if (cfg.currentError) return { data: null, error: new Error('CURRENT_UNAVAILABLE') };
      return { data: safeClone(cfg.current || { id: 11, version: 1, map_code: 'R1-000LFVQ', climate: 'rain', challenge_date: '2026-12-25' }), error: null };
    }
    if (name === 'my_rank') return { data: { rank: null, total: 0, best_ms: null }, error: null };
    if (name === 'claim_entry') return { data: { token: 'SYNTH-CLAIM-TOKEN' }, error: null };
    if (name === 'get_public_ghost') return { data: null, error: new Error('NOT_IN_SCOPE') };
    if (name === 'list_my_public_ghosts') return { data: { valid: true, items: [], next_offset: null }, error: null };
    return { data: null, error: null };
  }

  function from(table) {
    const st = { table, filters: {}, orders: [], limit: 10 };
    const builder = {
      select() { return builder; },
      eq(k, v) { st.filters[k] = v; return builder; },
      order(k, o) { st.orders.push([k, o]); return builder; },
      limit(n) {
        st.limit = n;
        S.restCalls.push(safeClone({ table, filters: st.filters, orders: st.orders, limit: st.limit }));
        return Promise.resolve({ data: [], error: null });
      },
    };
    return builder;
  }

  window.WorkBuddyCloud = {
    createWorkBuddyCloud(opts) {
      S.creates++;
      S.createAt.push(performance.now());
      S.createStacks.push(String(new Error().stack || '').split('\n').slice(1, 4).join(' | '));
      S.opts = safeClone(opts);
      return { database: { rpc, from } };
    },
  };
}

async function newHarness(vp, base = {}) {
  const cfg = Object.assign({
    validToken: 'SYNTH-TOKEN-10007',
    resolveMode: 'valid',
    current: { id: 11, version: 1, map_code: 'R1-000LFVQ', climate: 'rain', challenge_date: '2026-12-25' },
    currentError: false,
    seedSession: false,
    sessionToken: null,
    seedProfile: false,
    seedPlayerKey: 'CLOUD_SYNTH_PLAYER_10007',
    seedSave: false,
    clipFail: false,
  }, base);
  const ctx = await browser.newContext({
    viewport: { width: vp.w, height: vp.h },
    hasTouch: vp.touch,
    isMobile: vp.touch,
    deviceScaleFactor: 1,
    reducedMotion: 'reduce',
  });
  await ctx.addInitScript(({ cfg }) => {
    window.__mockCfg = cfg;
    window.__sdkLog = { creates: 0, createAt: [], createStacks: [], rpcs: [], restCalls: [], scriptAt: null };
    window.__mockPending = [];
    window.__clipboardWrites = [];
    window.__shareCalls = [];
    try {
      if (cfg.seedSession) {
        localStorage.setItem('nightshift-account-session', JSON.stringify({ token: cfg.sessionToken || cfg.validToken, expires_at: '2030-01-01T00:00:00.000Z' }));
        localStorage.setItem('nightshift-account-profile', JSON.stringify({ account_no: 10007, username: 'verify_10007' }));
      }
      if (cfg.seedPlayerKey) localStorage.setItem('nightshift-daily-player', cfg.seedPlayerKey);
      if (cfg.seedSave) localStorage.setItem('nightshift-career-v1', JSON.stringify({ xp: 500, races: 3, wins: 1, credits: 100, owned: [] }));
    } catch (_) {}
    Object.defineProperty(navigator, 'share', { configurable: true, writable: true, value: undefined });
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      writable: true,
      value: {
        writeText: async t => { if (cfg.clipFail) throw new Error('clipboard denied'); window.__clipboardWrites.push(t); },
        readText: async () => window.__clipboardWrites.slice(-1)[0] || '',
      },
    });
  }, { cfg });

  const page = await ctx.newPage();
  page.setDefaultTimeout(20000);
  const errors = [];
  const consoleLogs = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', msg => {
    const t = msg.type();
    if (t === 'error' || t === 'warning' || (t === 'info' && /sdk/i.test(msg.text()))) consoleLogs.push(t + ': ' + msg.text());
  });
  const state = { sdkMode: base.sdkMode || 'ok', lateMs: base.lateMs || 12000, sdkRequests: [] };
  await page.route('**/*', async route => {
    const u = new URL(route.request().url());
    if (u.hostname === 'game.invalid') {
      return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: HTML });
    }
    if (u.hostname === 'cdn.jsdelivr.net') {
      state.sdkRequests.push({ at: Date.now(), url: route.request().url() });
      if (state.sdkMode === 'fail') return route.abort('failed');
      if (state.sdkMode === 'late') await new Promise(r => setTimeout(r, state.lateMs));
      try {
        return await route.fulfill({ status: 200, contentType: 'application/javascript; charset=utf-8', body: '(' + fakeSdk.toString() + ')()' });
      } catch (_) { return; }
    }
    return route.abort();
  });
  return { ctx, page, errors, consoleLogs, state, cfg };
}

const waitButtons = (page, timeout = 15000) => page.waitForFunction(() => {
  const d = document.getElementById('dailyButton'), a = document.getElementById('accountButton');
  return d && !d.hidden && a && !a.hidden;
}, null, { timeout });

const waitLabel = (page, text, timeout = 8000) => page.waitForFunction(t => {
  return (document.getElementById('accountLabel')?.textContent || '') === t;
}, text, { timeout });

async function act(page, vp, sel) {
  const loc = page.locator(sel);
  await loc.scrollIntoViewIfNeeded({ timeout: 5000 });
  if (vp.touch) await loc.tap({ timeout: 8000 });
  else await loc.click({ timeout: 8000 });
}

async function hitInfo(page, sel) {
  try { await page.locator(sel).scrollIntoViewIfNeeded({ timeout: 4000 }); } catch (_) {}
  await page.waitForTimeout(60);
  return page.evaluate(s => {
    const el = document.querySelector(s);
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
      scrollW: el.scrollWidth, clientW: el.clientWidth,
    };
  }, sel);
}

async function overflowInfo(page) {
  await page.waitForTimeout(60);
  return page.evaluate(() => {
    const dialogs = [...document.querySelectorAll('dialog[open]')].map(d => {
      const r = d.getBoundingClientRect();
      return {
        id: d.id, left: Math.round(r.left), right: Math.round(r.right), top: Math.round(r.top), bottom: Math.round(r.bottom),
        w: Math.round(r.width), h: Math.round(r.height),
        inViewport: r.left >= -1 && r.top >= -1 && r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1,
        scrollW: d.scrollWidth, clientW: d.clientWidth, scrollH: d.scrollHeight, clientH: d.clientHeight,
      };
    });
    return {
      vw: innerWidth, vh: innerHeight,
      docScrollW: document.documentElement.scrollWidth,
      bodyScrollW: document.body.scrollWidth,
      docOverflow: document.documentElement.scrollWidth > innerWidth + 1,
      dialogs,
    };
  });
}

async function openAccount(page, vp) {
  if (!(await page.evaluate(() => document.getElementById('account').open))) await act(page, vp, '#accountButton');
  await page.waitForFunction(() => document.getElementById('account').open, null, { timeout: 8000 });
  await page.waitForTimeout(100);
}

async function closeDialog(page, vp, dialogId, closeSel) {
  if (await page.evaluate(id => document.getElementById(id).open, dialogId)) {
    await act(page, vp, closeSel);
    await page.waitForFunction(id => !document.getElementById(id).open, dialogId, { timeout: 6000 });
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

async function uiLoginSynthetic(page, vp) {
  await page.selectOption('#acLoginType', 'ACCOUNT_NO');
  await page.fill('#acIdentity', '10007');
  await page.fill('#acCode', 'H6FBx8');
  await act(page, vp, '#acLogin');
  await page.waitForFunction(() => {
    const m = document.getElementById('accountMeta')?.textContent || '';
    const p = JSON.parse(localStorage.getItem('nightshift-account-profile') || 'null');
    return m.startsWith('已登录') && p && p.account_no === 10007 && !!localStorage.getItem('nightshift-account-session');
  }, null, { timeout: 10000 });
}

async function shot(page, name) {
  await page.screenshot({ path: path.join(SHOTS, name + '.png'), fullPage: false });
}

function errDetail(h, extra) {
  return Object.assign({ error: extra && extra.message, stack: extra && String(extra.stack || '').split('\n').slice(1, 4), pageErrors: h.errors, consoleLogs: h.consoleLogs }, extra && extra.extra ? extra.extra : {});
}

// ---------- A. 正常加载：三视口 × 登录/未登录 ----------
async function runNormalMatrix() {
  const section = 'A 正常加载 · 三视口 × 登录/未登录';
  for (const vp of VIEWPORTS) {
    for (const logged of [false, true]) {
      const tag = `${vp.name}/${logged ? '登录' : '未登录'}`;
      const h = await newHarness(vp, { seedSession: false });
      try {
        await h.page.goto(BASE_URL, { waitUntil: 'domcontentloaded' });
        await waitButtons(h.page, 15000);
        const boot = await h.page.evaluate(() => ({
          creates: window.__sdkLog.creates,
          dHidden: document.getElementById('dailyButton').hidden,
          aHidden: document.getElementById('accountButton').hidden,
          sdk: !!window.WorkBuddyCloud,
        }));
        check(section, `${tag} 正常加载：账号/每日入口可见，两模块各初始化一次`, !boot.dHidden && !boot.aHidden && boot.creates === 2 && boot.sdk, boot);
        await h.page.evaluate(() => { const s = document.querySelector('script[src*="workbuddy-cloud-sdk"]'); if (s) s.dispatchEvent(new Event('load')); });
        await h.page.waitForTimeout(400);
        const dup = await h.page.evaluate(() => window.__sdkLog.creates);
        check(section, `${tag} 正常加载：重复 load 事件不重复初始化`, dup === 2, { creates: dup });

        if (!logged) {
          await openAccount(h.page, vp);
          const acc = await h.page.evaluate(() => ({
            open: document.getElementById('account').open,
            meta: document.getElementById('accountMeta').textContent,
            outHidden: document.getElementById('accountLoggedOut').hidden,
            inHidden: document.getElementById('accountLoggedIn').hidden,
            label: document.getElementById('accountLabel').textContent,
            session: localStorage.getItem('nightshift-account-session'),
          }));
          const hit = await hitInfo(h.page, '#acLogin');
          const ov = await overflowInfo(h.page);
          check(section, `${tag} 未登录账号面板：状态正确、入口可点、无横向溢出`,
            acc.open && /未登录 · 离线游玩不受影响/.test(acc.meta) && acc.outHidden === false && acc.inHidden === true &&
            acc.label === '账号' && acc.session === null && hit.hit && !ov.docOverflow &&
            ov.dialogs.length === 1 && ov.dialogs.every(d => d.inViewport && d.scrollW <= d.clientW + 1),
            { acc, hit, ov });
          await shot(h.page, `A-${vp.key}-anon-account`);
          await closeDialog(h.page, vp, 'account', '#accountClose');
        } else {
          await openAccount(h.page, vp);
          await h.page.selectOption('#acLoginType', 'ACCOUNT_NO');
          await h.page.fill('#acIdentity', '10007');
          await h.page.fill('#acCode', 'H6FBx8');
          const loginHit = await hitInfo(h.page, '#acLogin');
          await act(h.page, vp, '#acLogin');
          await h.page.waitForFunction(() => {
            const m = document.getElementById('accountMeta')?.textContent || '';
            return m.startsWith('已登录') && m.includes('10007');
          }, null, { timeout: 10000 });
          const acc = await h.page.evaluate(() => {
            const s = JSON.parse(localStorage.getItem('nightshift-account-session') || 'null');
            const p = JSON.parse(localStorage.getItem('nightshift-account-profile') || 'null');
            const loginCalls = window.__sdkLog.rpcs.filter(r => r.name === 'account_login_identity');
            return {
              open: document.getElementById('account').open,
              meta: document.getElementById('accountMeta').textContent,
              label: document.getElementById('accountLabel').textContent,
              inHidden: document.getElementById('accountLoggedIn').hidden,
              outHidden: document.getElementById('accountLoggedOut').hidden,
              myNo: document.getElementById('acMyNo').textContent,
              myName: document.getElementById('acMyName').textContent,
              note: document.getElementById('accountNote').textContent,
              sessionToken: s && s.token,
              profile: p,
              loginCalls,
            };
          });
          const ov = await overflowInfo(h.page);
          check(section, `${tag} 合成账号 10007 登录：凭据由受控 SDK 校验，登录态与资料正确`,
            loginHit.hit && acc.open && acc.meta.startsWith('已登录') && acc.meta.includes('编号 10007') &&
            acc.label === '已登录' && acc.inHidden === false && acc.outHidden === true &&
            acc.myNo === '10007' && acc.myName === 'verify_10007' && /登录成功/.test(acc.note) &&
            acc.sessionToken === 'SYNTH-TOKEN-10007' && acc.profile && acc.profile.account_no === 10007 &&
            acc.loginCalls.length === 1 && acc.loginCalls[0].params.p_identifier === '10007' &&
            acc.loginCalls[0].params.p_access_code === 'H6FBx8' && acc.loginCalls[0].params.p_login_type === 'ACCOUNT_NO',
            { acc, loginHit, ov });
          check(section, `${tag} 登录后账号面板布局与横向溢出`, !ov.docOverflow &&
            ov.dialogs.length === 1 && ov.dialogs.every(d => d.inViewport && d.scrollW <= d.clientW + 1) && acc.loginCalls.length === 1,
            ov);
          await shot(h.page, `A-${vp.key}-auth-account`);
          await closeDialog(h.page, vp, 'account', '#accountClose');
        }

        await openDaily(h.page, vp);
        const daily = await h.page.evaluate(() => ({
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
        const startHit = await hitInfo(h.page, '#dailyStart');
        const shareHit = await hitInfo(h.page, '#dailyShare');
        const dov = await overflowInfo(h.page);
        check(section, `${tag} 每日挑战面板：赛题加载、开始/分享可用、可滚动点击、无溢出`,
          daily.previewHidden === false && /小雨/.test(daily.meta) && /R1-000LFVQ/.test(daily.code) &&
          daily.startHidden === false && daily.shareHidden === false && daily.list.includes('今天还没有成绩') &&
          (logged ? daily.consentHidden === false && daily.manageHidden === false : daily.consentHidden === true && daily.manageHidden === true) &&
          daily.rpcs.includes('current_challenge') && daily.rpcs.includes('my_rank') && daily.rest.includes('daily_best') &&
          !daily.rpcs.includes('claim_entry') && !daily.rpcs.includes('submit_result') && !daily.rpcs.includes('save_upload') &&
          startHit.hidden === false && startHit.hit && shareHit.hidden === false && shareHit.hit &&
          !dov.docOverflow && dov.dialogs.length === 1 && dov.dialogs.every(d => d.inViewport && d.scrollW <= d.clientW + 1),
          { daily, startHit, shareHit, dov });

        const before = await h.page.evaluate(() => window.__clipboardWrites.length);
        await act(h.page, vp, '#dailyShare');
        await h.page.waitForFunction(n => window.__clipboardWrites.length > n, before, { timeout: 6000 });
        const share = await h.page.evaluate(() => ({
          text: window.__clipboardWrites.slice(-1)[0],
          state: document.getElementById('dailyShareState').textContent,
          textHidden: document.getElementById('dailyShareText').hidden,
        }));
        const urlText = (share.text.match(/https?:\/\/\S+/) || [])[0] || '';
        let parsed = null;
        try { parsed = new URL(urlText); } catch (_) {}
        const keys = parsed ? [...parsed.searchParams.keys()].sort() : [];
        check(section, `${tag} 既有分享入口：仅分享公开标识，无账号/游客/令牌信息`,
          !!parsed && keys.join(',') === 'share,sharecode' &&
          parsed.searchParams.get('share') === '11.1' && parsed.searchParams.get('sharecode') === 'QRQW5M6N5G' &&
          /超限环线 · 每日挑战 #11/.test(share.text) && /R1-000LFVQ/.test(share.text) &&
          !/SYNTH|verify_10007|H6FBx8|CLOUD_SYNTH|token|target=|ghost=/i.test(share.text) &&
          /已复制/.test(share.state) && share.textHidden === true,
          { share, keys, urlText });
        await shot(h.page, `A-${vp.key}-${logged ? 'auth' : 'anon'}-daily`);
        await closeDialog(h.page, vp, 'daily', '#dailyClose');

        const home = await h.page.evaluate(() => ({
          homeVisible: !document.getElementById('home').hidden,
          startVisible: !document.getElementById('start').hidden,
          active: document.getElementById('app').classList.contains('active'),
          label: document.getElementById('accountLabel').textContent,
        }));
        const hitD = await hitInfo(h.page, '#dailyButton');
        const hitA = await hitInfo(h.page, '#accountButton');
        const hov = await overflowInfo(h.page);
        check(section, `${tag} 首页布局与入口可用性`,
          home.homeVisible && home.startVisible && !home.active && hitD.hit && hitA.hit && !hov.docOverflow &&
          (logged ? home.label === '已登录' : home.label === '账号') && h.errors.length === 0,
          { home, hitD, hitA, hov, errors: h.errors });
      } catch (e) {
        check(section, `${tag} 流程异常`, false, errDetail(h, e));
      } finally {
        await h.ctx.close().catch(() => {});
      }
    }
  }
}

// ---------- B. SDK 超过 10 秒迟到加载（三视口 × 登录/未登录，并行等待） ----------
async function runLateLoad() {
  const section = 'B SDK 超过 10 秒后加载恢复';
  const combos = [];
  for (const vp of VIEWPORTS) for (const logged of [false, true]) combos.push({ vp, logged });
  await Promise.all(combos.map(async ({ vp, logged }) => {
    const tag = `${vp.name}/${logged ? '登录' : '未登录'}`;
    const h = await newHarness(vp, { seedSession: logged, sessionToken: 'SYNTH-TOKEN-10007', sdkMode: 'late', lateMs: 12000 });
    try {
      const t0 = Date.now();
      await h.page.goto(BASE_URL, { waitUntil: 'domcontentloaded' });
      const wait = 10600 - (Date.now() - t0);
      if (wait > 0) await h.page.waitForTimeout(wait);
      const mid = await h.page.evaluate(() => ({
        dHidden: document.getElementById('dailyButton').hidden,
        aHidden: document.getElementById('accountButton').hidden,
        creates: window.__sdkLog.creates,
        sdk: !!window.WorkBuddyCloud,
        startVisible: !document.getElementById('start').hidden,
        elapsed: Math.round(performance.now()),
      }));
      check(section, `${tag} 10.6 秒时：SDK 未到达，两入口保持隐藏且未初始化，离线首页可用`,
        mid.dHidden && mid.aHidden && mid.creates === 0 && mid.sdk === false && mid.startVisible &&
        h.state.sdkRequests.length === 1,
        { mid, sdkRequests: h.state.sdkRequests.length });

      await waitButtons(h.page, 9000);
      if (logged) await waitLabel(h.page, '已登录', 5000);
      else await h.page.waitForTimeout(300);
      const post = await h.page.evaluate(() => {
        const nav = performance.getEntriesByType('navigation')[0];
        return {
          creates: window.__sdkLog.creates,
          dHidden: document.getElementById('dailyButton').hidden,
          aHidden: document.getElementById('accountButton').hidden,
          label: document.getElementById('accountLabel').textContent,
          meta: document.getElementById('accountMeta').textContent,
          scriptAt: window.__sdkLog.scriptAt,
          dcl: nav ? nav.domContentLoadedEventEnd : null,
          session: localStorage.getItem('nightshift-account-session'),
          profile: localStorage.getItem('nightshift-account-profile'),
          sdk: !!window.WorkBuddyCloud,
        };
      });
      check(section, `${tag} 迟到加载后两入口恢复，实际脚本加载耗时 > 10 秒，两模块各初始化一次`,
        !post.dHidden && !post.aHidden && post.creates === 2 && post.sdk &&
        typeof post.scriptAt === 'number' && typeof post.dcl === 'number' && (post.scriptAt - post.dcl) > 10000 &&
        h.state.sdkRequests.length === 1,
        { post, scriptMinusDcl: post.scriptAt - post.dcl, sdkRequests: h.state.sdkRequests.length });

      await h.page.evaluate(() => {
        const s = document.querySelector('script[src*="workbuddy-cloud-sdk"]');
        if (s) { s.dispatchEvent(new Event('load')); s.dispatchEvent(new Event('load')); }
      });
      await h.page.waitForTimeout(500);
      const afterExtra = await h.page.evaluate(() => ({
        creates: window.__sdkLog.creates,
        rpcs: window.__sdkLog.rpcs.map(r => r.name),
      }));
      check(section, `${tag} 迟到恢复后重复 load 事件不重复初始化`,
        afterExtra.creates === 2 && h.state.sdkRequests.length === 1,
        { afterExtra, sdkRequests: h.state.sdkRequests.length });

      await openAccount(h.page, vp);
      const acc = await h.page.evaluate(() => ({
        meta: document.getElementById('accountMeta').textContent,
        label: document.getElementById('accountLabel').textContent,
        inHidden: document.getElementById('accountLoggedIn').hidden,
        outHidden: document.getElementById('accountLoggedOut').hidden,
        myNo: document.getElementById('acMyNo').textContent,
        session: localStorage.getItem('nightshift-account-session'),
        profile: localStorage.getItem('nightshift-account-profile'),
      }));
      if (logged) {
        check(section, `${tag} 迟到恢复后账号面板为已登录，原会话/资料保留`,
          acc.meta.startsWith('已登录') && acc.meta.includes('编号 10007') && acc.label === '已登录' &&
          acc.inHidden === false && acc.outHidden === true && acc.myNo === '10007' &&
          !!acc.session && JSON.parse(acc.session).token === 'SYNTH-TOKEN-10007' &&
          !!acc.profile && JSON.parse(acc.profile).account_no === 10007,
          acc);
      } else {
        check(section, `${tag} 迟到恢复后账号面板为未登录`,
          /未登录 · 离线游玩不受影响/.test(acc.meta) && acc.label === '账号' &&
          acc.inHidden === true && acc.outHidden === false && acc.session === null,
          acc);
      }
      await closeDialog(h.page, vp, 'account', '#accountClose');

      await openDaily(h.page, vp);
      const daily = await h.page.evaluate(() => ({
        code: document.getElementById('dailyCode').textContent,
        meta: document.getElementById('dailyMeta').textContent,
        startHidden: document.getElementById('dailyStart').hidden,
        shareHidden: document.getElementById('dailyShare').hidden,
        list: document.getElementById('dailyList').textContent,
        creates: window.__sdkLog.creates,
      }));
      check(section, `${tag} 迟到恢复后每日挑战入口可用并加载当前赛题`,
        /R1-000LFVQ/.test(daily.code) && /小雨/.test(daily.meta) && daily.startHidden === false &&
        daily.shareHidden === false && daily.list.includes('今天还没有成绩') && daily.creates === 2 &&
        h.errors.length === 0,
        { daily, errors: h.errors });
      if ((vp.key === 'portrait' && logged) || (vp.key === 'landscape' && !logged)) await shot(h.page, `B-${vp.key}-${logged ? 'auth' : 'anon'}-late-recovered`);
    } catch (e) {
      check(section, `${tag} 流程异常`, false, errDetail(h, e));
    } finally {
      await h.ctx.close().catch(() => {});
    }
  }));
}

// ---------- C. SDK 明确加载失败、离线游玩与刷新重试 ----------
async function runLoadFailure() {
  const section = 'C SDK 明确加载失败 · 离线游玩与刷新重试';
  await Promise.all(VIEWPORTS.map(async vp => {
    const tag = vp.name;
    const h = await newHarness(vp, { sdkMode: 'fail', seedSession: false });
    try {
      await h.page.goto(BASE_URL, { waitUntil: 'domcontentloaded' });
      await h.page.waitForTimeout(10600);
      const fail = await h.page.evaluate(() => ({
        dHidden: document.getElementById('dailyButton').hidden,
        aHidden: document.getElementById('accountButton').hidden,
        dVisible: getComputedStyle(document.getElementById('dailyButton')).display !== 'none',
        aVisible: getComputedStyle(document.getElementById('accountButton')).display !== 'none',
        creates: window.__sdkLog.creates,
        sdk: !!window.WorkBuddyCloud,
        startVisible: !document.getElementById('start').hidden,
        homeVisible: !document.getElementById('home').hidden,
      }));
      check(section, `${tag} 脚本明确失败后：无重试、两入口隐藏、离线首页可用`,
        fail.dHidden && fail.aHidden && fail.creates === 0 && fail.sdk === false && fail.startVisible && fail.homeVisible &&
        h.state.sdkRequests.length === 1,
        { fail, sdkRequests: h.state.sdkRequests.length, consoleLogs: h.consoleLogs });

      await act(h.page, vp, '#start');
      await h.page.waitForFunction(() => document.getElementById('app').classList.contains('active') && document.getElementById('home').hidden, null, { timeout: 6000 });
      await h.page.waitForTimeout(300);
      const play = await h.page.evaluate(() => ({
        active: document.getElementById('app').classList.contains('active'),
        homeHidden: document.getElementById('home').hidden,
        pauseVisible: !document.getElementById('pause').hidden,
        creates: window.__sdkLog.creates,
      }));
      check(section, `${tag} SDK 失败时离线游玩仍可开始比赛且无脚本错误`,
        play.active && play.homeHidden && play.pauseVisible && play.creates === 0 && h.errors.length === 0,
        { play, errors: h.errors });
      if (vp.key === 'portrait') await shot(h.page, 'C-portrait-sdk-failed-offline-race');

      h.state.sdkMode = 'ok';
      await h.page.reload({ waitUntil: 'domcontentloaded' });
      await waitButtons(h.page, 15000);
      const retried = await h.page.evaluate(() => ({
        dHidden: document.getElementById('dailyButton').hidden,
        aHidden: document.getElementById('accountButton').hidden,
        creates: window.__sdkLog.creates,
        sdk: !!window.WorkBuddyCloud,
        homeVisible: !document.getElementById('home').hidden,
        retryBtnVisible: !document.getElementById('dailyRetry').hidden,
      }));
      check(section, `${tag} 脚本失败后刷新重试：入口恢复、两模块各初始化一次（共两次脚本请求）`,
        !retried.dHidden && !retried.aHidden && retried.creates === 2 && retried.sdk && retried.homeVisible &&
        retried.retryBtnVisible === false && h.state.sdkRequests.length === 2 && h.errors.length === 0,
        { retried, sdkRequests: h.state.sdkRequests.length, errors: h.errors });

      await openAccount(h.page, vp);
      const accMeta = await h.page.evaluate(() => document.getElementById('accountMeta').textContent);
      check(section, `${tag} 刷新重试后账号面板可用`, /未登录 · 离线游玩不受影响/.test(accMeta), { accMeta });
      await closeDialog(h.page, vp, 'account', '#accountClose');
      await openDaily(h.page, vp);
      const daily = await h.page.evaluate(() => ({ code: document.getElementById('dailyCode').textContent, startHidden: document.getElementById('dailyStart').hidden }));
      check(section, `${tag} 刷新重试后每日挑战可用`, /R1-000LFVQ/.test(daily.code) && daily.startHidden === false && h.errors.length === 0, { daily, errors: h.errors });
      await closeDialog(h.page, vp, 'daily', '#dailyClose');
    } catch (e) {
      check(section, `${tag} 流程异常`, false, errDetail(h, e));
    } finally {
      await h.ctx.close().catch(() => {});
    }
  }));
}

// ---------- D. 分享弹窗已显示超时错误：关闭重开恢复；失败需刷新 ----------
async function runShareTimeoutBoundary() {
  const section = 'D 分享弹窗超时边界';
  const vp = VIEWPORTS[0];
  const h = await newHarness(vp, { sdkMode: 'late', lateMs: 12000 });
  try {
    const url = 'https://game.invalid/?sharecode=QRQW5M6N5G&share=11.1';
    const t0 = Date.now();
    await h.page.goto(url, { waitUntil: 'domcontentloaded' });
    await h.page.waitForFunction(() => document.getElementById('daily').open, null, { timeout: 11200 });
    const openedAt = Date.now() - t0;
    const early = await h.page.evaluate(() => ({
      open: document.getElementById('daily').open,
      state: document.getElementById('dailyShareState').textContent,
      stateClass: document.getElementById('dailyShareState').className,
      meta: document.getElementById('dailyMeta').textContent,
      startHidden: document.getElementById('dailyStart').hidden,
      shareHidden: document.getElementById('dailyShare').hidden,
      dHidden: document.getElementById('dailyButton').hidden,
      aHidden: document.getElementById('accountButton').hidden,
      creates: window.__sdkLog.creates,
      rpcs: window.__sdkLog.rpcs.map(r => r.name),
    }));
    check(section, `分享链接 + SDK 超过 8 秒未达：弹窗自动打开并显示超时/无法确认错误`,
      early.open && /暂时无法确认好友分享的每日挑战 #11/.test(early.state) && /云服务未加载完成/.test(early.state) &&
      early.stateClass.includes('isError') && /云服务暂不可用/.test(early.meta) &&
      early.startHidden && early.shareHidden && early.dHidden && early.aHidden && early.creates === 0 &&
      early.rpcs.length === 0 && h.state.sdkRequests.length === 1,
      { openedAt, early });
    await shot(h.page, 'D-portrait-share-timeout-error');

    await waitButtons(h.page, 8000);
    await h.page.waitForTimeout(400);
    const afterLoad = await h.page.evaluate(() => ({
      creates: window.__sdkLog.creates,
      dHidden: document.getElementById('dailyButton').hidden,
      aHidden: document.getElementById('accountButton').hidden,
      open: document.getElementById('daily').open,
      state: document.getElementById('dailyShareState').textContent,
      meta: document.getElementById('dailyMeta').textContent,
      startHidden: document.getElementById('dailyStart').hidden,
      label: document.getElementById('accountLabel').textContent,
      rpcs: window.__sdkLog.rpcs.map(r => r.name),
    }));
    check(section, `SDK 迟到恢复后：入口恢复但已打开的分享弹窗不自动刷新（保留超时错误）`,
      afterLoad.creates === 2 && !afterLoad.dHidden && !afterLoad.aHidden && afterLoad.open &&
      /暂时无法确认好友分享的每日挑战 #11/.test(afterLoad.state) && afterLoad.startHidden === true &&
      afterLoad.label === '账号' && !afterLoad.rpcs.includes('current_challenge'),
      afterLoad);
    await shot(h.page, 'D-portrait-share-timeout-still-open-after-sdk');

    await closeDialog(h.page, vp, 'daily', '#dailyClose');
    const createsBefore = await h.page.evaluate(() => window.__sdkLog.creates);
    await act(h.page, vp, '#dailyButton');
    await h.page.waitForFunction(() => {
      const d = document.getElementById('daily');
      if (!d || !d.open) return false;
      const st = document.getElementById('dailyShareState')?.textContent || '';
      return !/正在核对/.test(st) && st.length > 0;
    }, null, { timeout: 10000 });
    await waitDailyLoaded(h.page);
    const reopened = await h.page.evaluate(() => ({
      open: document.getElementById('daily').open,
      state: document.getElementById('dailyShareState').textContent,
      stateClass: document.getElementById('dailyShareState').className,
      code: document.getElementById('dailyCode').textContent,
      startHidden: document.getElementById('dailyStart').hidden,
      shareHidden: document.getElementById('dailyShare').hidden,
      creates: window.__sdkLog.creates,
      rpcs: window.__sdkLog.rpcs.map(r => r.name),
    }));
    check(section, `分享超时弹窗关闭后重新打开：正常核对分享并恢复可参与`,
      reopened.open && /好友分享的每日挑战 #11 仍可参与/.test(reopened.state) && reopened.stateClass.includes('isShare') &&
      /R1-000LFVQ/.test(reopened.code) && reopened.startHidden === false && reopened.shareHidden === false &&
      reopened.creates === 2 && createsBefore === 2 && reopened.rpcs.includes('current_challenge') &&
      h.errors.length === 0,
      { reopened, errors: h.errors });
    await shot(h.page, 'D-portrait-share-reopened-recovered');
  } catch (e) {
    check(section, `流程异常`, false, errDetail(h, e));
  } finally {
    await h.ctx.close().catch(() => {});
  }
}

// ---------- E. 会话验证：网络失败/异常响应/明确失效/过期响应 ----------
async function runSessionFailureAndRecovery(vp) {
  const section = 'E 会话验证 · 网络失败与恢复';
  const tag = vp.name;
  const h = await newHarness(vp, { seedSession: true, sessionToken: 'SYNTH-TOKEN-10007', resolveMode: 'error', seedSave: true });
  try {
    await h.page.goto(BASE_URL, { waitUntil: 'domcontentloaded' });
    await waitButtons(h.page, 15000);
    await waitLabel(h.page, '待验证', 6000);
    const pending = await h.page.evaluate(() => ({
      label: document.getElementById('accountLabel').textContent,
      meta: document.getElementById('accountMeta').textContent,
      session: localStorage.getItem('nightshift-account-session'),
      profile: localStorage.getItem('nightshift-account-profile'),
      save: localStorage.getItem('nightshift-career-v1'),
      resolveCalls: window.__sdkLog.rpcs.filter(r => r.name === 'resolve_session').length,
    }));
    check(section, `${tag} 会话验证网络失败：保留本地登录/资料/存档并标记待验证`,
      pending.label === '待验证' && pending.meta.includes('已保存登录 · 待验证') && pending.meta.includes('编号 10007') &&
      !!pending.session && JSON.parse(pending.session).token === 'SYNTH-TOKEN-10007' &&
      !!pending.profile && JSON.parse(pending.profile).account_no === 10007 &&
      pending.save === JSON.stringify({ xp: 500, races: 3, wins: 1, credits: 100, owned: [] }) &&
      pending.resolveCalls >= 1,
      pending);

    await openAccount(h.page, vp);
    const openState = await h.page.evaluate(() => ({
      open: document.getElementById('account').open,
      meta: document.getElementById('accountMeta').textContent,
      note: document.getElementById('accountNote').textContent,
      outHidden: document.getElementById('accountLoggedOut').hidden,
      inHidden: document.getElementById('accountLoggedIn').hidden,
      myNo: document.getElementById('acMyNo').textContent,
      myName: document.getElementById('acMyName').textContent,
    }));
    const syncHit = await hitInfo(h.page, '#acRefreshSync');
    const ov = await overflowInfo(h.page);
    check(section, `${tag} 待验证账号面板：明确显示待验证、可点检查且无溢出`,
      openState.open && openState.meta.includes('已保存登录 · 待验证') && openState.meta.includes('编号 10007') &&
      /暂时无法验证登录状态/.test(openState.note) && openState.outHidden === true && openState.inHidden === false &&
      openState.myNo === '10007' && openState.myName === 'verify_10007' && syncHit.hit &&
      !ov.docOverflow && ov.dialogs.length === 1 && ov.dialogs.every(d => d.inViewport && d.scrollW <= d.clientW + 1),
      { openState, syncHit, ov });
    if (vp.key === 'portrait') await shot(h.page, 'E-portrait-session-pending');

    await h.page.evaluate(() => { window.__mockCfg.resolveMode = 'valid'; window.dispatchEvent(new Event('online')); });
    await waitLabel(h.page, '已登录', 6000);
    const recovered = await h.page.evaluate(() => ({
      label: document.getElementById('accountLabel').textContent,
      meta: document.getElementById('accountMeta').textContent,
      note: document.getElementById('accountNote').textContent,
      session: localStorage.getItem('nightshift-account-session'),
      profile: localStorage.getItem('nightshift-account-profile'),
      save: localStorage.getItem('nightshift-career-v1'),
      resolveCalls: window.__sdkLog.rpcs.filter(r => r.name === 'resolve_session').length,
    }));
    check(section, `${tag} 联网恢复后重新验证成功：恢复已登录且会话/资料/存档保留`,
      recovered.label === '已登录' && recovered.meta.startsWith('已登录') && recovered.meta.includes('编号 10007') &&
      /登录状态已验证/.test(recovered.note) && !!recovered.session &&
      JSON.parse(recovered.session).token === 'SYNTH-TOKEN-10007' && !!recovered.profile &&
      recovered.save === JSON.stringify({ xp: 500, races: 3, wins: 1, credits: 100, owned: [] }) &&
      recovered.resolveCalls === 2 && h.errors.length === 0,
      { recovered, errors: h.errors });
    await closeDialog(h.page, vp, 'account', '#accountClose');
  } catch (e) {
    check(section, `${tag} 流程异常`, false, errDetail(h, e));
  } finally {
    await h.ctx.close().catch(() => {});
  }
}

async function runSessionMalformed() {
  const section = 'F 会话验证 · 异常响应与恢复';
  const vp = VIEWPORTS[0];
  for (const mode of ['malformed', 'malformed-object']) {
    const h = await newHarness(vp, { seedSession: true, sessionToken: 'SYNTH-TOKEN-10007', resolveMode: mode });
    try {
      await h.page.goto(BASE_URL, { waitUntil: 'domcontentloaded' });
      await waitButtons(h.page, 15000);
      await waitLabel(h.page, '待验证', 6000);
      const pending = await h.page.evaluate(() => ({
        label: document.getElementById('accountLabel').textContent,
        meta: document.getElementById('accountMeta').textContent,
        note: document.getElementById('accountNote').textContent,
        session: localStorage.getItem('nightshift-account-session'),
        profile: localStorage.getItem('nightshift-account-profile'),
      }));
      check(section, `异常响应(${mode})：不误清本地会话/资料，显示待验证`,
        pending.label === '待验证' && pending.meta.includes('已保存登录 · 待验证') && pending.meta.includes('编号 10007') &&
        /暂时无法验证登录状态/.test(pending.note) &&
        !!pending.session && JSON.parse(pending.session).token === 'SYNTH-TOKEN-10007' &&
        !!pending.profile && JSON.parse(pending.profile).account_no === 10007,
        pending);
      await h.page.evaluate(() => { window.__mockCfg.resolveMode = 'valid'; window.dispatchEvent(new Event('online')); });
      await waitLabel(h.page, '已登录', 6000);
      const recovered = await h.page.evaluate(() => ({
        label: document.getElementById('accountLabel').textContent,
        meta: document.getElementById('accountMeta').textContent,
        note: document.getElementById('accountNote').textContent,
        session: localStorage.getItem('nightshift-account-session'),
        resolveCalls: window.__sdkLog.rpcs.filter(r => r.name === 'resolve_session').length,
      }));
      check(section, `异常响应(${mode})后联网恢复：重新验证成功`,
        recovered.label === '已登录' && recovered.meta.startsWith('已登录') && /登录状态已验证/.test(recovered.note) &&
        !!recovered.session && JSON.parse(recovered.session).token === 'SYNTH-TOKEN-10007' &&
        recovered.resolveCalls === 2 && h.errors.length === 0,
        { recovered, errors: h.errors });
    } catch (e) {
      check(section, `异常响应(${mode})流程异常`, false, errDetail(h, e));
    } finally {
      await h.ctx.close().catch(() => {});
    }
  }
}

async function runSessionInvalid() {
  const section = 'G 会话验证 · 服务端明确失效';
  const vp = VIEWPORTS[0];
  const h = await newHarness(vp, { seedSession: true, sessionToken: 'SYNTH-TOKEN-10007', resolveMode: 'invalid' });
  try {
    await h.page.goto(BASE_URL, { waitUntil: 'domcontentloaded' });
    await waitButtons(h.page, 15000);
    await waitLabel(h.page, '账号', 6000);
    const cleared = await h.page.evaluate(() => ({
      label: document.getElementById('accountLabel').textContent,
      meta: document.getElementById('accountMeta').textContent,
      session: localStorage.getItem('nightshift-account-session'),
      profile: localStorage.getItem('nightshift-account-profile'),
      resolveCalls: window.__sdkLog.rpcs.filter(r => r.name === 'resolve_session').length,
    }));
    check(section, `明确失效(resolve_session=null)：清除本地登录/资料并回未登录`,
      cleared.label === '账号' && /未登录 · 离线游玩不受影响/.test(cleared.meta) &&
      cleared.session === null && cleared.profile === null && cleared.resolveCalls >= 1,
      cleared);
    await openAccount(h.page, vp);
    const panel = await h.page.evaluate(() => ({
      meta: document.getElementById('accountMeta').textContent,
      note: document.getElementById('accountNote').textContent,
      outHidden: document.getElementById('accountLoggedOut').hidden,
      inHidden: document.getElementById('accountLoggedIn').hidden,
    }));
    check(section, `明确失效后账号面板：登录已过期提示、切回未登录表单`,
      /登录已过期/.test(panel.note) && /未登录/.test(panel.meta) &&
      panel.outHidden === false && panel.inHidden === true && h.errors.length === 0,
      { panel, errors: h.errors });
    await closeDialog(h.page, vp, 'account', '#accountClose');
  } catch (e) {
    check(section, `流程异常`, false, errDetail(h, e));
  } finally {
    await h.ctx.close().catch(() => {});
  }
}

async function runSessionStaleResponse() {
  const section = 'H 会话验证 · 旧请求返回不影响新会话';
  const vp = VIEWPORTS[0];
  const h = await newHarness(vp, { seedSession: true, sessionToken: 'OLD-TOKEN-10007', resolveMode: 'hang' });
  try {
    await h.page.goto(BASE_URL, { waitUntil: 'domcontentloaded' });
    await waitButtons(h.page, 15000);
    await h.page.waitForFunction(() => window.__mockPending.length === 1, null, { timeout: 6000 });
    await h.page.waitForTimeout(100);
    const before = await h.page.evaluate(() => ({
      pending: window.__mockPending.length,
      resolveCalls: window.__sdkLog.rpcs.filter(r => r.name === 'resolve_session').map(r => r.params.p_token),
      session: localStorage.getItem('nightshift-account-session'),
    }));
    check(section, `旧会话校验请求挂起中（旧 token）`,
      before.pending === 1 && before.resolveCalls.length === 1 && before.resolveCalls[0] === 'OLD-TOKEN-10007' &&
      !!before.session && JSON.parse(before.session).token === 'OLD-TOKEN-10007',
      before);

    await openAccount(h.page, vp);
    const pendingPanel = await h.page.evaluate(() => ({
      meta: document.getElementById('accountMeta').textContent,
      label: document.getElementById('accountLabel').textContent,
      inHidden: document.getElementById('accountLoggedIn').hidden,
    }));
    check(section, `挂起期间打开面板显示待验证`, pendingPanel.meta.includes('已保存登录 · 待验证') &&
      pendingPanel.label === '待验证' && pendingPanel.inHidden === false, pendingPanel);

    await act(h.page, vp, '#acLogout');
    await h.page.waitForFunction(() => !localStorage.getItem('nightshift-account-session') && !localStorage.getItem('nightshift-account-profile'), null, { timeout: 6000 });
    const afterLogout = await h.page.evaluate(() => ({
      label: document.getElementById('accountLabel').textContent,
      meta: document.getElementById('accountMeta').textContent,
      note: document.getElementById('accountNote').textContent,
      outHidden: document.getElementById('accountLoggedOut').hidden,
    }));
    check(section, `退出登录清本地会话并显示未登录表单`,
      afterLogout.label === '账号' && /未登录/.test(afterLogout.meta) && /已退出登录/.test(afterLogout.note) &&
      afterLogout.outHidden === false, afterLogout);

    await uiLoginSynthetic(h.page, vp);
    const newSession = await h.page.evaluate(() => ({
      label: document.getElementById('accountLabel').textContent,
      meta: document.getElementById('accountMeta').textContent,
      note: document.getElementById('accountNote').textContent,
      session: localStorage.getItem('nightshift-account-session'),
      profile: localStorage.getItem('nightshift-account-profile'),
      pending: window.__mockPending.length,
    }));
    check(section, `切换为新会话（10007 合成登录成功）`,
      newSession.label === '已登录' && newSession.meta.startsWith('已登录') && newSession.meta.includes('编号 10007') &&
      /登录成功/.test(newSession.note) && !!newSession.session &&
      JSON.parse(newSession.session).token === 'SYNTH-TOKEN-10007' &&
      !!newSession.profile && JSON.parse(newSession.profile).account_no === 10007 && newSession.pending === 1,
      newSession);

    // 旧请求此时返回无效空会话，不得清除新会话
    await h.page.evaluate(() => { const p = window.__mockPending.shift(); p.resolve({ data: null, error: null }); });
    await h.page.waitForTimeout(500);
    const afterOld = await h.page.evaluate(() => ({
      label: document.getElementById('accountLabel').textContent,
      meta: document.getElementById('accountMeta').textContent,
      note: document.getElementById('accountNote').textContent,
      session: localStorage.getItem('nightshift-account-session'),
      profile: localStorage.getItem('nightshift-account-profile'),
      pending: window.__mockPending.length,
      resolveCalls: window.__sdkLog.rpcs.filter(r => r.name === 'resolve_session').map(r => r.params.p_token),
      loginCalls: window.__sdkLog.rpcs.filter(r => r.name === 'account_login_identity').length,
    }));
    check(section, `旧请求迟到返回 null 不影响新会话与登录态`,
      afterOld.label === '已登录' && afterOld.meta.startsWith('已登录') && afterOld.meta.includes('编号 10007') &&
      !!afterOld.session && JSON.parse(afterOld.session).token === 'SYNTH-TOKEN-10007' &&
      !!afterOld.profile && JSON.parse(afterOld.profile).account_no === 10007 &&
      afterOld.pending === 0 && afterOld.resolveCalls.length === 1 && afterOld.resolveCalls[0] === 'OLD-TOKEN-10007' &&
      afterOld.loginCalls === 1 && h.errors.length === 0,
      { afterOld, errors: h.errors });
    await closeDialog(h.page, vp, 'account', '#accountClose');
  } catch (e) {
    check(section, `流程异常`, false, errDetail(h, e));
  } finally {
    await h.ctx.close().catch(() => {});
  }
}

(async () => {
  startedAt = Date.now();
  browser = await chromium.launch({ channel: 'chrome', headless: true });
  environment.chromeVersion = browser.version();
  console.log('环境：' + JSON.stringify(environment));
  try {
    await runNormalMatrix();
    await runLateLoad();
    await runLoadFailure();
    await runShareTimeoutBoundary();
    for (const vp of VIEWPORTS) await runSessionFailureAndRecovery(vp);
    await runSessionMalformed();
    await runSessionInvalid();
    await runSessionStaleResponse();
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
  fs.writeFileSync(path.join(OUTDIR, OUT_NAME), JSON.stringify(summary, null, 2));
  console.log(`\n=== ${summary.passed}/${summary.total} 通过，耗时 ${(summary.durationMs / 1000).toFixed(1)}s ===`);
  for (const r of failed) console.log('FAILED: [' + r.section + '] ' + r.item + ' :: ' + r.detail.slice(0, 500));
  if (failed.length) process.exitCode = 1;
  else console.log('云 SDK 延迟加载修复浏览器验收全部通过（桌面 Chrome 视口模拟，非实体手机）');
})().catch(e => { console.error('FATAL', e); process.exitCode = 1; });
