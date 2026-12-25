// 周末三站杯首期验收：隔离 PostgreSQL 17.10 + 隔离模拟 SDK 的桌面 Chrome 浏览器验收。
// 环境：Playwright 1.66.0 + 桌面 Chrome（channel=chrome headless + SwiftShader 或默认 GPU）模拟视口；
//       本机回环临时 PostgreSQL 17.10 + 合成赛题/成绩/账号；不连接生产云、不写线上库、不构建/提交/推送/部署。
// 运行：NODE_PATH="$(npm root -g)" node tests/weekend-cup-browser.cjs
'use strict';
const assert = require('assert').strict;
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { chromium } = require('playwright');
const PG_ROOT = '/tmp/od-public-ghost-pg-test/node_modules';
let pg;
try { pg = require(path.join(PG_ROOT, 'pg')); } catch (_) { pg = require('pg'); }
const { Client } = pg;

const ROOT = path.join(__dirname, '..');
const DB_DIR = path.join(ROOT, 'docs/superpowers/database');
const BIN = path.join(PG_ROOT, '@embedded-postgres/darwin-x64/native/bin');
const DATA = '/tmp/od-weekend-cup-browser-20261225';
const LOG = path.join(DATA, 'server.log');
const HOST = '127.0.0.1';
const PORT = 55631;
const OUTDIR = path.join(ROOT, 'docs/superpowers/evidence/weekend-cup');
const OUT = path.join(OUTDIR, 'browser-verification.json');
const SHOTS = path.join(OUTDIR, 'shots');
fs.mkdirSync(SHOTS, { recursive: true });

const SHARECODE = 'QRQW5M6N5G';
const BASE_URL = `https://game.invalid/?sharecode=${SHARECODE}&code=SECRET_CODE&access_token=SECRET_ACCESS&player_key=SECRET_PLAYER&token=SECRET_TOKEN#frag`;
const VIEWPORTS = [
  { key: 'portrait', name: '竖屏402x776', w: 402, h: 776, touch: true },
  { key: 'landscape', name: '横屏776x402', w: 776, h: 402, touch: true },
  { key: 'pc', name: 'PC1280x800', w: 1280, h: 800, touch: false },
  { key: 'short', name: '短视口360x560', w: 360, h: 560, touch: true },
];
const CUP_STATUS = { in_progress: '赛事进行中 · 积分暂定', grace: '等待最后一站补交 · 积分暂定', finished: '赛事已结束 · 结果按当前榜单汇总', incomplete: '赛事配置不完整 · 积分仅供参考' };
const STAGE_STATUS = { missing: '赛题未发布', invalid: '赛题配置异常', scheduled: '尚未开始', ongoing: '进行中', grace: '等待补交', complete: '已结束' };
const results = [];
const env = { viewports: VIEWPORTS.map(v => `${v.name}(${v.w}x${v.h}${v.touch ? ',移动视口模拟' : ',桌面'})`), notes: [] };
let browser;
let CID = null;
let DATES = null;
let MODE_PAT = null;
const ACCTS = [];

function check(item, ok, detail) {
  const d = typeof detail === 'string' ? detail : JSON.stringify(detail);
  results.push({ item, ok: !!ok, detail: d });
  console.log((ok ? 'OK   ' : 'FAIL ') + item + (ok ? '' : ' :: ' + (d || '').slice(0, 900)));
}
function sha256(buf) { return crypto.createHash('sha256').update(buf).digest('hex'); }
function run(bin, args) { return execFileSync(path.join(BIN, bin), args, { stdio: 'pipe' }).toString(); }
function ensureStopped() { try { run('pg_ctl', ['-D', DATA, '-m', 'immediate', 'stop']); } catch (_) {} }
function freshCluster() {
  ensureStopped();
  fs.rmSync(DATA, { recursive: true, force: true });
  fs.mkdirSync(DATA, { recursive: true });
  run('initdb', ['-D', DATA, '--auth=trust', '-U', 'postgres', '--no-locale', '-E', 'UTF8']);
  run('pg_ctl', ['-D', DATA, '-o', `-p ${PORT} -h ${HOST} -k ${DATA}`, '-l', LOG, 'start']);
}
function splitSql(text) {
  const cleaned = text.split('\n').filter(l => !l.trim().startsWith('--')).join('\n');
  const out = []; let cur = '', tag = null, i = 0;
  while (i < cleaned.length) {
    if (tag) { const end = cleaned.indexOf(tag, i); if (end < 0) { cur += cleaned.slice(i); break; } cur += cleaned.slice(i, end + tag.length); i = end + tag.length; tag = null; continue; }
    if (cleaned[i] === '$') { const m = cleaned.slice(i).match(/^\$[A-Za-z0-9_]*\$/); if (m) { tag = m[0]; cur += m[0]; i += m[0].length; continue; } }
    if (cleaned[i] === ';') { if (cur.trim()) out.push(cur.trim()); cur = ''; i++; continue; }
    cur += cleaned[i]; i++;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}
const cfg = () => ({ host: HOST, port: PORT, user: 'postgres', database: 'postgres' });
async function withClient(fn) {
  const c = new Client(cfg()); await c.connect();
  try { return await fn(c); } finally { await c.end(); }
}
async function rpcAs(role, sql, params = []) {
  return withClient(async c => {
    await c.query('BEGIN'); await c.query(`SET LOCAL ROLE ${role}`);
    try { const r = await c.query(sql, params); await c.query('COMMIT'); return r.rows[0] ? r.rows[0].r : null; }
    catch (e) { await c.query('ROLLBACK').catch(() => {}); throw e; }
  });
}
async function sqlOne(sql, params = []) { return withClient(c => c.query(sql, params).then(r => r.rows[0])); }
async function sqlExec(sql, params = []) { return withClient(c => c.query(sql, params)); }
const SQL = {
  current_challenge: 'SELECT public.current_challenge() AS r',
  my_rank: 'SELECT public.my_rank($1::bigint,$2::text) AS r',
  claim_entry: 'SELECT public.claim_entry($1::bigint,$2::text) AS r',
  submit_result: 'SELECT public.submit_result($1::uuid,$2::text,$3::bigint,$4::text,$5::integer,$6::text,$7::jsonb) AS r',
  submit_result_with_ghost: 'SELECT public.submit_result_with_ghost($1::uuid,$2::text,$3::bigint,$4::text,$5::integer,$6::text,$7::jsonb,$8::boolean,$9::text,$10::integer) AS r',
  get_public_ghost: 'SELECT public.get_public_ghost($1::text) AS r',
  revoke_public_ghost: 'SELECT public.revoke_public_ghost($1::text,$2::text) AS r',
  list_my_public_ghosts: 'SELECT public.list_my_public_ghosts($1::text,$2::integer) AS r',
  resolve_session: 'SELECT public.resolve_session($1::text)::text AS r',
  session_revoke: 'SELECT public.session_revoke($1::text) AS r',
  account_login_identity: 'SELECT public.account_login_identity($1::text,$2::text,$3::text) AS r',
  account_create: 'SELECT public.account_create($1::text) AS r',
  save_download: 'SELECT public.save_download($1::text) AS r',
  create_friend_target: 'SELECT public.create_friend_target($1::bigint,$2::bigint) AS r',
  get_friend_target: 'SELECT public.get_friend_target($1::text) AS r',
  get_weekend_cup: 'SELECT public.get_weekend_cup($1::text) AS r',
};
async function rpcNode(name, params = {}, role = 'anon') {
  if (name === 'current_challenge') return rpcAs(role, SQL.current_challenge);
  if (name === 'my_rank') return rpcAs(role, SQL.my_rank, [params.p_challenge_id, params.p_player_key]);
  if (name === 'claim_entry') return rpcAs(role, SQL.claim_entry, [params.p_challenge_id, params.p_player_key]);
  if (name === 'submit_result') return rpcAs(role, SQL.submit_result, [params.p_submission_id, params.p_token, params.p_challenge_id, params.p_player_key, params.p_time_ms, params.p_map_code, JSON.stringify(params.p_samples)]);
  if (name === 'submit_result_with_ghost') return rpcAs(role, SQL.submit_result_with_ghost, [params.p_submission_id, params.p_token, params.p_challenge_id, params.p_player_key, params.p_time_ms, params.p_map_code, JSON.stringify(params.p_samples), params.p_publish_ghost, params.p_session_token, params.p_consent_account_no]);
  if (name === 'get_public_ghost') return rpcAs(role, SQL.get_public_ghost, [params.p_ref]);
  if (name === 'revoke_public_ghost') return rpcAs(role, SQL.revoke_public_ghost, [params.p_ref, params.p_session_token]);
  if (name === 'list_my_public_ghosts') return rpcAs(role, SQL.list_my_public_ghosts, [params.p_session_token, params.p_offset || 0]);
  if (name === 'resolve_session') return rpcAs(role, SQL.resolve_session, [params.p_token]);
  if (name === 'session_revoke') return rpcAs(role, SQL.session_revoke, [params.p_token]);
  if (name === 'account_login_identity') return rpcAs(role, SQL.account_login_identity, [params.p_login_type, params.p_identifier, params.p_access_code]);
  if (name === 'account_create') return rpcAs(role, SQL.account_create, [params.p_username]);
  if (name === 'save_download') return rpcAs(role, SQL.save_download, [params.p_token]);
  if (name === 'create_friend_target') return rpcAs(role, SQL.create_friend_target, [params.p_best_id, params.p_challenge_id]);
  if (name === 'get_friend_target') return rpcAs(role, SQL.get_friend_target, [params.p_target_ref]);
  if (name === 'get_weekend_cup') return rpcAs(role, SQL.get_weekend_cup, [params.p_player_key]);
  throw new Error('UNKNOWN_RPC_' + name);
}
async function bridgeRpc(role, name, params) {
  try {
    if (name === 'get_weekend_cup' && params && params.mode && params.mode !== 'live') {
      const pAt = MODE_PAT[params.mode];
      if (!pAt) throw new Error('UNKNOWN_CUP_MODE_' + params.mode);
      const r = await sqlOne('SELECT public.weekend_cup_snapshot($1::timestamptz,$2::text) AS r', [pAt, params.p_player_key]);
      return { data: r.r, error: null };
    }
    return { data: await rpcNode(name, params || {}, role), error: null };
  } catch (e) { return { data: null, error: { message: e.message, code: e.code } }; }
}
async function bridgeRest(role, req) {
  if (req.table !== 'daily_best') return { data: [], error: null };
  try {
    const cid = req.filters && req.filters.challenge_id;
    const rows = await withClient(async c => {
      await c.query('BEGIN'); await c.query(`SET LOCAL ROLE ${role}`);
      const q = await c.query('SELECT id, player_key, time_ms, updated_at FROM public.daily_best WHERE challenge_id=$1 ORDER BY time_ms ASC, updated_at ASC LIMIT 10', [cid]);
      await c.query('COMMIT'); return q.rows;
    });
    return { data: rows.map(x => ({ id: Number(x.id), player_key: x.player_key, time_ms: Number(x.time_ms), updated_at: new Date(x.updated_at).toISOString() })), error: null };
  } catch (e) { return { data: null, error: { message: e.message } }; }
}

function fakeSdk() {
  window.__calls = [];
  window.__cupMode = 'live';
  window.__clipboard = { fail: false, writes: [] };
  Object.defineProperty(navigator, 'share', { configurable: true, writable: true, value: undefined });
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true, writable: true,
    value: {
      writeText: async t => { if (window.__clipboard.fail) throw new Error('clipboard denied'); window.__clipboard.writes.push(t); },
      readText: async () => window.__clipboard.writes.slice(-1)[0] || '',
    },
  });
  const rpc = async (name, params) => {
    const p = params || {};
    window.__calls.push(name);
    if (name === 'get_weekend_cup') {
      const mode = window.__cupMode || 'live';
      if (mode === 'error') return { data: null, error: { message: 'Failed to fetch', code: 'NETWORK' } };
      if (mode === 'slow') {
        const res = await window.__pgRpc({ role: window.__role || 'anon', name, params: { p_player_key: p.p_player_key, mode: 'live' } });
        await new Promise(resolve => { window.__releaseCup = resolve; });
        return res;
      }
      return window.__pgRpc({ role: window.__role || 'anon', name, params: { p_player_key: p.p_player_key, mode } });
    }
    return window.__pgRpc({ role: window.__role || 'anon', name, params: p });
  };
  const database = {
    rpc,
    from(table) {
      const st = { table, filters: {}, orders: [], limit: 10 };
      const b = {
        select() { return b; },
        eq(k, v) { st.filters[k] = v; return b; },
        order(k, o) { st.orders.push([k, o && o.ascending]); return b; },
        limit(n) { st.limit = n; return window.__pgRest({ role: window.__role || 'anon', ...st }); },
      };
      return b;
    },
  };
  window.WorkBuddyCloud = { createWorkBuddyCloud: () => ({ database }) };
}

const HTML_RAW = fs.readFileSync(path.join(ROOT, 'overdrive.html'), 'utf8');
const MARKER = 'controls();requestAnimationFrame(loop);';
assert.equal(HTML_RAW.split(MARKER).length - 1, 1, '需要唯一注入点');
const HTML_INSTRUMENTED = HTML_RAW.replace(MARKER,
  `controls();window.__probe=()=>({phase,daily:!!dailyRun,previewCode:previewRoute?.code||null});` +
  `window.__testHome=()=>{home();return phase};requestAnimationFrame(loop);`);

const pk = (vi, logged) => `WCUP_${logged ? 'AUTH' : 'ANON'}_${vi}_PLAYER_0001`;
function fmt(ms) { const t = Math.round(ms); return String(Math.floor(t / 60000)).padStart(2, '0') + ':' + String(Math.floor(t / 1000) % 60).padStart(2, '0') + '.' + String(t % 1000).padStart(3, '0'); }
function addMs(dateStr, ms) { return new Date(new Date(dateStr + 'T00:00:00+08:00').getTime() + ms).toISOString(); }

async function newPage(vi, opts = {}) {
  const vp = VIEWPORTS[vi];
  const playerKey = opts.playerKey || pk(vi, false);
  const ctx = await browser.newContext({
    viewport: { width: vp.w, height: vp.h }, hasTouch: vp.touch, isMobile: vp.touch, reducedMotion: 'reduce',
  });
  await ctx.addInitScript(({ playerKey }) => {
    localStorage.setItem('nightshift-daily-player', playerKey);
    window.__role = 'anon';
    window.__cupMode = 'live';
  }, { playerKey });
  const page = await ctx.newPage();
  page.setDefaultTimeout(20000);
  const errs = [];
  page.on('pageerror', e => errs.push(e.message));
  page.on('dialog', d => d.accept().catch(() => {}));
  await page.exposeFunction('__pgRpc', p => bridgeRpc(p.role, p.name, p.params));
  await page.exposeFunction('__pgRest', p => bridgeRest(p.role, p));
  const sdkToUse = opts.noCloud ? '' : '(' + fakeSdk.toString() + ')()';
  await page.route('**/*', route => {
    const u = new URL(route.request().url());
    if (u.hostname === 'game.invalid') return route.fulfill({ contentType: 'text/html', body: HTML_INSTRUMENTED });
    if (u.hostname === 'cdn.jsdelivr.net') return route.fulfill({ contentType: 'text/javascript', body: sdkToUse });
    return route.abort();
  });
  return { ctx, page, errs, playerKey, vp };
}
async function waitReady(page) {
  await page.waitForFunction(() => {
    const d = document.getElementById('dailyButton'), a = document.getElementById('accountButton');
    return d && !d.hidden && a && !a.hidden;
  }, { timeout: 25000 });
}
async function waitDailyLoaded(page) {
  await page.waitForFunction(() => {
    const d = document.getElementById('daily');
    if (!d || !d.open) return false;
    const meta = document.getElementById('dailyMeta')?.textContent || '';
    if (!meta || /正在获取|正在连接/.test(meta)) return false;
    const list = document.getElementById('dailyList')?.textContent || '';
    return !/正在读取排行榜/.test(list);
  }, null, { timeout: 20000 });
  await page.waitForFunction(() => document.querySelectorAll('#dailyList .row').length >= 1, null, { timeout: 15000 });
}
async function openDailyManual(page) {
  if (await page.evaluate(() => document.getElementById('daily').open)) await page.locator('#dailyClose').click();
  await page.locator('#dailyButton').click();
  await page.waitForFunction(() => document.getElementById('daily').open, null, { timeout: 15000 });
  await waitDailyLoaded(page);
}
async function uiLogin(page, acct) {
  if (!(await page.evaluate(() => document.getElementById('account').open))) await page.locator('#accountButton').click();
  await page.waitForFunction(() => document.getElementById('account').open, null, { timeout: 10000 });
  await page.selectOption('#acLoginType', 'ACCOUNT_NO');
  await page.fill('#acIdentity', String(acct.account_no));
  await page.fill('#acCode', acct.access_code);
  await page.locator('#acLogin').click();
  await page.waitForFunction(no => {
    const m = document.getElementById('accountMeta')?.textContent || '';
    const p = JSON.parse(localStorage.getItem('nightshift-account-profile') || 'null');
    return m.includes('已登录') && p && p.account_no === no && localStorage.getItem('nightshift-account-session');
  }, acct.account_no, { timeout: 15000 });
  await page.evaluate(() => { window.__role = 'authenticated'; });
  if (await page.evaluate(() => document.getElementById('account').open)) await page.locator('#accountClose').click();
  await page.waitForFunction(() => !document.getElementById('account').open, null, { timeout: 5000 });
}
async function callNames(page) { return page.evaluate(() => window.__calls.slice()); }
async function cupExpected(key, mode = 'live') {
  if (mode === 'live') return rpcAs('anon', SQL.get_weekend_cup, [key]);
  const r = await sqlOne('SELECT public.weekend_cup_snapshot($1::timestamptz,$2::text) AS r', [MODE_PAT[mode], key]);
  return r.r;
}
async function scrapeCup(page) {
  return page.evaluate(() => ({
    title: document.getElementById('weekendCupTitle').textContent,
    status: document.getElementById('weekendCupStatus').textContent,
    stages: [...document.querySelectorAll('#weekendCupStages > div')].map(e => e.textContent),
    board: [...document.querySelectorAll('#weekendCupBoard > div')].map(e => ({
      text: e.textContent, rank: e.children[0]?.textContent, name: e.children[1]?.textContent, points: e.children[2]?.textContent,
    })),
    boardText: document.getElementById('weekendCupBoard').textContent,
    mine: document.getElementById('weekendCupMine').textContent,
    panelText: document.getElementById('weekendCupPanel').innerText,
    expanded: document.getElementById('weekendCupButton').getAttribute('aria-expanded'),
    hidden: document.getElementById('weekendCupPanel').hidden,
    calls: window.__calls.slice(),
  }));
}
function cupMismatch(ui, exp, key) {
  const mism = [];
  const wantTitle = '周末三站杯 · ' + exp.week_start + ' 起';
  if (ui.title !== wantTitle) mism.push(['title', ui.title, wantTitle]);
  const wantStatus = CUP_STATUS[exp.status];
  if (ui.status !== wantStatus) mism.push(['status', ui.status, wantStatus]);
  if (ui.stages.length !== 3) mism.push(['stagesLen', ui.stages.length]);
  exp.stages.forEach((st, i) => {
    const own = exp.mine && exp.mine.results.find(r => r && r.stage === st.stage);
    const want = '第 ' + st.stage + ' 站 · ' + st.date + ' · ' + STAGE_STATUS[st.status] +
      (own ? ' · 本机 ' + fmt(own.time_ms) + ' / ' + own.points + ' 分' : ' · 本机暂无成绩');
    if (ui.stages[i] !== want) mism.push(['stage' + (i + 1), ui.stages[i], want]);
  });
  if (ui.board.length !== exp.leaderboard.length) mism.push(['boardLen', ui.board.length, exp.leaderboard.length]);
  exp.leaderboard.forEach((row, i) => {
    const got = ui.board[i] || {};
    const wantName = '车手 ' + row.tag + (row.is_me ? '（你）' : '');
    if (got.rank !== '#' + row.rank || got.name !== wantName || got.points !== row.points + ' 分') {
      mism.push(['boardRow' + i, { rank: got.rank, name: got.name, points: got.points }, { rank: '#' + row.rank, name: wantName, points: row.points + ' 分' }]);
    }
  });
  if (exp.leaderboard.length === 0 && ui.boardText !== '本届暂时没有成绩。') mism.push(['emptyBoardText', ui.boardText]);
  const wantMine = exp.mine && Number.isSafeInteger(exp.mine.rank) && Number.isSafeInteger(exp.mine.points) && Number.isSafeInteger(exp.mine.completed)
    ? '本机 #' + exp.mine.rank + ' · ' + exp.mine.points + ' 分 · 已完成 ' + exp.mine.completed + '/3 站'
    : '本机本届尚无成绩。';
  if (ui.mine !== wantMine) mism.push(['mine', ui.mine, wantMine]);
  if (ui.panelText.includes(key) || /WCUP_/.test(ui.panelText)) mism.push(['rawKeyLeak', ui.panelText.slice(0, 120)]);
  return mism;
}
async function hitOf(page, sel) {
  await page.locator(sel).scrollIntoViewIfNeeded();
  await page.waitForTimeout(80);
  return page.evaluate(sel => {
    const el = document.querySelector(sel); if (!el) return { missing: true };
    const r = el.getBoundingClientRect();
    const dlg = document.getElementById('daily'); const d = dlg ? dlg.getBoundingClientRect() : null;
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return {
      w: Math.round(r.width), h: Math.round(r.height), x: Math.round(r.left), y: Math.round(r.top),
      hidden: el.hidden, inViewport: r.top >= -1 && r.bottom <= innerHeight + 1 && r.left >= -1 && r.right <= innerWidth + 1,
      inDialog: !d || (r.left >= d.left - 1 && r.right <= d.right + 1),
      hit: hit === el || el.contains(hit), hitEl: hit && (hit.id || hit.tagName),
    };
  }, sel);
}
async function shot(page, name) { await page.screenshot({ path: path.join(SHOTS, name), fullPage: false }); }

// ---------- 主流程：每视口 × 登录/未登录 ----------
async function runMainFlow(vi, logged) {
  const vp = VIEWPORTS[vi], tag = `${vp.name}${logged ? '登录' : '未登录'}`, key = pk(vi, logged);
  const s = await newPage(vi, { playerKey: key });
  try {
    await s.page.goto(BASE_URL, { waitUntil: 'domcontentloaded' });
    await waitReady(s.page);
    if (logged) await uiLogin(s.page, ACCTS[vi]);
    await openDailyManual(s.page);
    const init = await s.page.evaluate(() => ({
      cupHidden: document.getElementById('weekendCupPanel').hidden,
      cupBtnHidden: document.getElementById('weekendCupButton').hidden,
      expanded: document.getElementById('weekendCupButton').getAttribute('aria-expanded'),
      consentHidden: document.getElementById('dailyGhostConsentWrap').hidden,
      consentChecked: document.getElementById('dailyGhostConsent').checked,
      manageHidden: document.getElementById('dailyGhostManage').hidden,
      startHidden: document.getElementById('dailyStart').hidden,
      shareHidden: document.getElementById('dailyShare').hidden,
      rows: document.querySelectorAll('#dailyList .row').length,
      targetBtns: document.querySelectorAll('#dailyList .row button').length,
      calls: window.__calls.slice(),
    }));
    check(`${tag} 初始：周末三站杯按钮可见、面板默认隐藏且未自动查询；每日入口/目标按钮仍在`,
      init.cupBtnHidden === false && init.cupHidden === true && init.expanded === 'false' &&
      !init.calls.includes('get_weekend_cup') && init.startHidden === false && init.shareHidden === false &&
      init.rows >= 10 && init.targetBtns === init.rows &&
      (logged ? (init.consentHidden === false && init.consentChecked === false && init.manageHidden === false) : (init.consentHidden === true && init.manageHidden === true)),
      init);
    const btnHit = await hitOf(s.page, '#weekendCupButton');
    check(`${tag} 周末三站杯按钮可滚动到达、尺寸≥44px、目录内可点击`, btnHit.hidden === false && btnHit.w >= 44 && btnHit.h >= 44 && btnHit.inViewport && btnHit.inDialog && btnHit.hit, btnHit);

    const callsBefore = await callNames(s.page);
    await s.page.locator('#weekendCupButton').click();
    await s.page.waitForFunction(() => {
      const p = document.getElementById('weekendCupPanel'), st = document.getElementById('weekendCupStatus');
      return p && !p.hidden && st && st.textContent && st.textContent !== '正在读取赛事…';
    }, null, { timeout: 15000 });
    const ui = await scrapeCup(s.page);
    const exp = await cupExpected(key, 'live');
    const mism = cupMismatch(ui, exp, key);
    const deltaCalls = ui.calls.slice(callsBefore.length);
    check(`${tag} 展开面板：标题/赛事状态/逐站日期与本人成绩积分/前十/本人摘要与真实 RPC 一致`,
      ui.hidden === false && ui.expanded === 'true' && mism.length === 0 &&
      !ui.panelText.includes('WCUP_') && !ui.panelText.includes(key),
      { mism, status: ui.status, title: ui.title, stages: ui.stages, board: ui.board.length, mine: ui.mine });
    check(`${tag} 展开只读取 get_weekend_cup，不触发领证/提交/写入类 RPC`,
      deltaCalls.length === 1 && deltaCalls[0] === 'get_weekend_cup' &&
      !ui.calls.includes('claim_entry') && !ui.calls.some(c => /^submit_result/.test(c)) && !ui.calls.includes('create_friend_target'),
      { deltaCalls });

    // 布局、滚动与点击
    const layout = await s.page.evaluate(() => {
      const dlg = document.getElementById('daily'), panel = document.getElementById('weekendCupPanel');
      const d = dlg.getBoundingClientRect(), p = panel.getBoundingClientRect();
      const actions = document.querySelector('.dailyActions');
      return {
        vw: innerWidth, vh: innerHeight,
        panelHidden: panel.hidden,
        panelInDialogHoriz: p.left >= d.left - 1 && p.right <= d.right + 1,
        panelInViewportHoriz: p.left >= -1 && p.right <= innerWidth + 1,
        dialogHorizOverflow: dlg.scrollWidth <= dlg.clientWidth + 1,
        panelHorizOverflow: panel.scrollWidth <= panel.clientWidth + 1,
        docHorizOverflow: document.documentElement.scrollWidth <= innerWidth + 1,
        dialogScrollable: dlg.scrollHeight > dlg.clientHeight + 1,
        actionsScrollable: actions ? actions.scrollHeight > actions.clientHeight + 1 : false,
        boardRows: document.querySelectorAll('#weekendCupBoard > div').length,
      };
    });
    await shot(s.page, `main-${vp.key}-${logged ? 'auth' : 'anon'}-open.png`);
    await s.page.locator('#weekendCupBoard > div').last().scrollIntoViewIfNeeded();
    await s.page.waitForTimeout(100);
    const reach = await s.page.evaluate(() => {
      const rows = [...document.querySelectorAll('#weekendCupBoard > div')];
      const el = rows[rows.length - 1]; const r = el ? el.getBoundingClientRect() : null;
      const dlg = document.getElementById('daily'), d = dlg ? dlg.getBoundingClientRect() : null;
      const actions = document.querySelector('.dailyActions'), ar = actions ? actions.getBoundingClientRect() : null;
      return r ? {
        text: el.textContent,
        inViewport: r.top >= -1 && r.bottom <= innerHeight + 1,
        inDialogVert: d ? (r.top >= d.top - 1 && r.bottom <= d.bottom + 1) : false,
        inActionsVert: ar ? (r.top >= ar.top - 1 && r.bottom <= ar.bottom + 1) : true,
        bottom: Math.round(r.bottom), vh: innerHeight,
      } : null;
    });
    check(`${tag} 面板与榜单无横向溢出；榜单末行可滚动到达视口/滚动容器内`,
      layout.panelHidden === false && layout.panelInDialogHoriz && layout.panelInViewportHoriz &&
      layout.dialogHorizOverflow && layout.panelHorizOverflow && layout.docHorizOverflow &&
      layout.boardRows === exp.leaderboard.length && reach && reach.inViewport && reach.inDialogVert && reach.inActionsVert,
      { layout, reach });
    // 滚动后按钮仍可点击关闭
    await s.page.locator('#weekendCupButton').scrollIntoViewIfNeeded();
    const btnAfter = await hitOf(s.page, '#weekendCupButton');
    await s.page.locator('#weekendCupButton').click();
    await s.page.waitForFunction(() => document.getElementById('weekendCupPanel').hidden, null, { timeout: 5000 });
    const closed = await s.page.evaluate(() => ({
      hidden: document.getElementById('weekendCupPanel').hidden,
      expanded: document.getElementById('weekendCupButton').getAttribute('aria-expanded'),
      startHidden: document.getElementById('dailyStart').hidden, shareHidden: document.getElementById('dailyShare').hidden,
      consentHidden: document.getElementById('dailyGhostConsentWrap').hidden, consentChecked: document.getElementById('dailyGhostConsent').checked,
      targetBtns: document.querySelectorAll('#dailyList .row button').length,
      calls: window.__calls.slice(),
    }));
    check(`${tag} 再次点击可关闭面板（aria-expanded=false），关闭后每日开始/分享/目标/公开影子入口仍在`,
      btnAfter.hit && closed.hidden === true && closed.expanded === 'false' &&
      closed.startHidden === false && closed.shareHidden === false && closed.targetBtns >= 10 &&
      (logged ? (closed.consentHidden === false && closed.consentChecked === false) : closed.consentHidden === true),
      { btnAfter, closed });
    // 短视口额外验证：面板内容底部（说明文字）也能滚动到达且不溢出
    if (vp.key === 'short' || vp.key === 'landscape') {
      await s.page.locator('#weekendCupButton').click();
      await s.page.waitForFunction(() => !document.getElementById('weekendCupPanel').hidden && document.getElementById('weekendCupStatus').textContent !== '正在读取赛事…', null, { timeout: 15000 });
      await s.page.locator('#weekendCupPanel > p').last().scrollIntoViewIfNeeded();
      await s.page.waitForTimeout(80);
      const foot = await s.page.evaluate(() => {
        const el = document.querySelector('#weekendCupPanel > p:last-child'); const r = el.getBoundingClientRect();
        const dlg = document.getElementById('daily'); const d = dlg.getBoundingClientRect();
        const actions = document.querySelector('.dailyActions'), ar = actions.getBoundingClientRect();
        const inActions = actions.scrollHeight > actions.clientHeight + 1;
        return {
          text: el.textContent.trim(), inViewport: r.top >= -1 && r.bottom <= innerHeight + 1,
          inDialogVert: r.top >= d.top - 1 && r.bottom <= d.bottom + 1,
          inScrollVert: inActions ? (r.top >= ar.top - 1 && r.bottom <= ar.bottom + 1) : true,
          scrollMode: inActions ? 'dailyActions' : 'dialog',
          dlgScrollable: dlg.scrollHeight > dlg.clientHeight + 1,
        };
      });
      check(`${tag} 短视口面板底部说明可滚动到达且不超出对话框`, foot.inViewport && foot.inDialogVert && foot.inScrollVert && (foot.scrollMode === 'dailyActions' || foot.dlgScrollable), foot);
      await s.page.locator('#weekendCupButton').scrollIntoViewIfNeeded();
      await s.page.locator('#weekendCupButton').click();
      await s.page.waitForFunction(() => document.getElementById('weekendCupPanel').hidden, null, { timeout: 5000 });
    }
    check(`${tag} 页面无脚本异常`, s.errs.length === 0, s.errs);

    // 回归：公开影子入口（登录）/旧分享/好友目标在部分场景验证
    if (logged) {
      const manage = await hitOf(s.page, '#dailyGhostManage');
      check(`${tag} 登录态公开影子入口仍可见可点击（默认未勾选公开）`,
        manage.hidden === false && manage.h >= 44 && manage.hit && closed.consentChecked === false, manage);
    }
    // 每日挑战入口：未登录时实际开始 -> 暂停 -> 退出返回首页
    if (!logged && (vi === 0 || vi === 2)) {
      const pre = await callNames(s.page);
      await s.page.locator('#dailyStart').click();
      await s.page.waitForFunction(() => ['count', 'race'].includes(window.__probe().phase), null, { timeout: 15000 });
      const afterStart = await s.page.evaluate(() => ({ phase: window.__probe().phase, dailyOpen: document.getElementById('daily').open, calls: window.__calls.slice() }));
      check(`${tag} 每日挑战仍可开始（真实 claim_entry、进入比赛、关闭面板）`,
        afterStart.dailyOpen === false && ['count', 'race'].includes(afterStart.phase) &&
        afterStart.calls.slice(pre.length).includes('claim_entry'), { phase: afterStart.phase, dailyOpen: afterStart.dailyOpen });
      await s.page.locator('#pause').click();
      await s.page.waitForFunction(() => document.getElementById('panel').open, null, { timeout: 10000 });
      await s.page.locator('#exit').click();
      await s.page.waitForFunction(() => window.__probe().phase === 'home', null, { timeout: 10000 });
      check(`${tag} 每日挑战暂停退出后返回首页`, (await s.page.evaluate(() => window.__probe().phase)) === 'home', null);
    }
  } catch (e) {
    check(`${tag} 主流程异常`, false, { error: e.message, stack: (e.stack || '').split('\n').slice(1, 4) });
  } finally {
    await s.ctx.close().catch(() => {});
  }
}

// ---------- 状态矩阵（含缺赛题/空榜/失败/迟到响应） ----------
async function runStateMatrix(vi) {
  const vp = VIEWPORTS[vi], tag = vp.name, key = pk(vi, false);
  const s = await newPage(vi, { playerKey: key });
  try {
    await s.page.goto(BASE_URL, { waitUntil: 'domcontentloaded' });
    await waitReady(s.page);
    await openDailyManual(s.page);
    const modes = ['grace', 'finished', 'incomplete', 'empty', 'missing'];
    for (const mode of modes) {
      await s.page.evaluate(m => { window.__cupMode = m; }, mode);
      if (!(await s.page.evaluate(() => document.getElementById('weekendCupPanel').hidden))) await s.page.locator('#weekendCupButton').click();
      const before = (await callNames(s.page)).length;
      await s.page.locator('#weekendCupButton').click();
      await s.page.waitForFunction(() => {
        const p = document.getElementById('weekendCupPanel'), st = document.getElementById('weekendCupStatus');
        return p && !p.hidden && st && st.textContent && st.textContent !== '正在读取赛事…';
      }, null, { timeout: 15000 });
      const ui = await scrapeCup(s.page);
      const exp = await cupExpected(key, mode);
      const mism = cupMismatch(ui, exp, key);
      const delta = ui.calls.slice(before);
      check(`${tag} 状态[${mode}]：状态/三站/榜单/本人摘要渲染正确且只调用 get_weekend_cup`,
        ui.hidden === false && ui.expanded === 'true' && mism.length === 0 && delta.length === 1 && delta[0] === 'get_weekend_cup',
        { mism, status: ui.status, stages: ui.stages, board: ui.board.length, mine: ui.mine });
      if (mode === 'grace' || mode === 'finished' || mode === 'empty') await shot(s.page, `state-${vp.key}-${mode}.png`);
      await s.page.locator('#weekendCupButton').click();
      await s.page.waitForFunction(() => document.getElementById('weekendCupPanel').hidden, null, { timeout: 5000 });
    }
    // 查询失败
    await s.page.evaluate(() => { window.__cupMode = 'error'; });
    const beforeErr = (await callNames(s.page)).length;
    await s.page.locator('#weekendCupButton').click();
    await s.page.waitForFunction(() => document.getElementById('weekendCupStatus').textContent.includes('暂不可用'), null, { timeout: 15000 });
    const errUi = await s.page.evaluate(() => ({
      hidden: document.getElementById('weekendCupPanel').hidden,
      title: document.getElementById('weekendCupTitle').textContent,
      status: document.getElementById('weekendCupStatus').textContent,
      stages: document.querySelectorAll('#weekendCupStages > div').length,
      board: document.querySelectorAll('#weekendCupBoard > div').length,
      boardText: document.getElementById('weekendCupBoard').textContent,
      mine: document.getElementById('weekendCupMine').textContent,
      startHidden: document.getElementById('dailyStart').hidden, startDisabled: document.getElementById('dailyStart').disabled,
      shareHidden: document.getElementById('dailyShare').hidden,
      calls: window.__calls.slice(),
    }));
    check(`${tag} 查询失败：明确提示不可用、清空内容且不禁用每日挑战/分享，无脚本异常`,
      errUi.hidden === false && errUi.status === '赛事暂不可用，请稍后重试。' && errUi.stages === 0 && errUi.board === 0 && errUi.mine === '' &&
      errUi.startHidden === false && errUi.startDisabled === false && errUi.shareHidden === false &&
      errUi.calls.slice(beforeErr).includes('get_weekend_cup') && s.errs.length === 0,
      { errUi, errs: s.errs });
    await s.page.locator('#weekendCupButton').click();
    await s.page.waitForFunction(() => document.getElementById('weekendCupPanel').hidden, null, { timeout: 5000 });
    // 失败后恢复 live
    await s.page.evaluate(() => { window.__cupMode = 'live'; });
    await s.page.locator('#weekendCupButton').click();
    await s.page.waitForFunction(() => {
      const st = document.getElementById('weekendCupStatus').textContent;
      return !document.getElementById('weekendCupPanel').hidden && st && st !== '正在读取赛事…' && !st.includes('暂不可用');
    }, null, { timeout: 15000 });
    const rec = await scrapeCup(s.page);
    const recExp = await cupExpected(key, 'live');
    check(`${tag} 查询失败后可重新展开恢复真实数据`, cupMismatch(rec, recExp, key).length === 0, { status: rec.status });
    await s.page.locator('#weekendCupButton').click();
    await s.page.waitForFunction(() => document.getElementById('weekendCupPanel').hidden, null, { timeout: 5000 });

    // 关闭后的迟到响应（仅竖屏跑一次）
    if (vi === 0) {
      await s.page.evaluate(() => { window.__cupMode = 'slow'; });
      await s.page.locator('#weekendCupButton').click();
      await s.page.waitForFunction(() => typeof window.__releaseCup === 'function', null, { timeout: 15000 });
      const callsBeforeClose = (await callNames(s.page)).length;
      await s.page.locator('#weekendCupButton').click();
      await s.page.waitForFunction(() => document.getElementById('weekendCupPanel').hidden, null, { timeout: 5000 });
      const closedState = await s.page.evaluate(() => ({ hidden: document.getElementById('weekendCupPanel').hidden, expanded: document.getElementById('weekendCupButton').getAttribute('aria-expanded') }));
      await s.page.evaluate(() => { window.__releaseCup(); });
      await s.page.waitForTimeout(300);
      const late = await s.page.evaluate(() => ({
        hidden: document.getElementById('weekendCupPanel').hidden,
        status: document.getElementById('weekendCupStatus').textContent,
        stages: document.querySelectorAll('#weekendCupStages > div').length,
        board: document.querySelectorAll('#weekendCupBoard > div').length,
        mine: document.getElementById('weekendCupMine').textContent,
        calls: window.__calls.slice(),
      }));
      check(`${tag} 关闭面板后的迟到响应不更新隐藏面板`,
        closedState.hidden && closedState.expanded === 'false' && late.hidden && late.stages === 0 && late.board === 0 && late.mine === '' &&
        late.calls.length === callsBeforeClose, { closedState, late });
      await s.page.evaluate(() => { window.__cupMode = 'live'; });
    }
    // 关闭整个每日面板再打开：周末杯回到默认隐藏/未展开
    await s.page.evaluate(() => { window.__cupMode = 'live'; });
    await s.page.locator('#weekendCupButton').click();
    await s.page.waitForFunction(() => !document.getElementById('weekendCupPanel').hidden, null, { timeout: 10000 });
    await s.page.locator('#dailyClose').click();
    await s.page.waitForFunction(() => !document.getElementById('daily').open, null, { timeout: 5000 });
    const callsBeforeReopen = (await callNames(s.page)).length;
    await s.page.locator('#dailyButton').click();
    await s.page.waitForFunction(() => document.getElementById('daily').open, null, { timeout: 15000 });
    await waitDailyLoaded(s.page);
    const reset = await s.page.evaluate(() => ({
      hidden: document.getElementById('weekendCupPanel').hidden,
      expanded: document.getElementById('weekendCupButton').getAttribute('aria-expanded'),
      calls: window.__calls.slice(),
    }));
    check(`${tag} 关闭并重新打开每日面板：周末杯恢复默认隐藏且不自动查询`,
      reset.hidden === true && reset.expanded === 'false' && !reset.calls.slice(callsBeforeReopen).includes('get_weekend_cup'),
      { hidden: reset.hidden, expanded: reset.expanded, newCalls: reset.calls.slice(callsBeforeReopen) });
    check(`${tag} 状态矩阵页面无脚本异常`, s.errs.length === 0, s.errs);
  } catch (e) {
    check(`${tag} 状态矩阵异常`, false, { error: e.message, stack: (e.stack || '').split('\n').slice(1, 4) });
  } finally {
    await s.ctx.close().catch(() => {});
  }
}

// ---------- 旧功能回归（分享/好友目标/离线游玩） ----------
async function runRegressionFlow() {
  const vp = VIEWPORTS[0];
  const s = await newPage(0, { playerKey: pk(0, false) });
  try {
    await s.page.goto(BASE_URL, { waitUntil: 'domcontentloaded' });
    await waitReady(s.page);
    await openDailyManual(s.page);
    // 旧分享
    await s.page.locator('#dailyShare').click();
    await s.page.waitForFunction(() => window.__clipboard.writes.length >= 1, null, { timeout: 10000 });
    const shareText = await s.page.evaluate(() => window.__clipboard.writes.slice(-1)[0]);
    const urlMatch = shareText.match(/https?:\/\/[^\s]+/);
    const shareUrl = urlMatch ? new URL(urlMatch[0]) : null;
    check('旧「分享挑战」仍可用：仅 sharecode/share 参数，不夹带 target/ghost/账号令牌',
      !!shareUrl && [...shareUrl.searchParams.keys()].sort().join(',') === 'share,sharecode' &&
      shareUrl.searchParams.get('share') === `${CID}.1` && shareUrl.searchParams.get('sharecode') === SHARECODE &&
      !shareText.includes('target=') && !shareText.includes('ghost=') && !/token|code=SECRET/i.test(shareText),
      { url: shareUrl && shareUrl.href, keys: shareUrl && [...shareUrl.searchParams.keys()] });
    // 好友目标：点击榜单行目标 -> 分享榜单目标
    await s.page.locator('#dailyList .row button').first().click();
    await s.page.waitForFunction(() => !document.getElementById('dailyTargetShare').hidden, null, { timeout: 15000 });
    await s.page.locator('#dailyTargetShare').click();
    await s.page.waitForFunction(() => window.__clipboard.writes.length >= 2, null, { timeout: 10000 });
    const targetText = await s.page.evaluate(() => window.__clipboard.writes.slice(-1)[0]);
    const tMatch = targetText.match(/https?:\/\/[^\s]+/);
    const targetUrl = tMatch ? new URL(tMatch[0]) : null;
    const targetState = await s.page.locator('#dailyTargetState').textContent();
    check('好友目标仍可用：榜单目标按钮生成目标链接（sharecode/share/target）并显示已准备',
      !!targetUrl && [...targetUrl.searchParams.keys()].sort().join(',') === 'share,sharecode,target' &&
      /^[0-9a-f]{32}$/.test(targetUrl.searchParams.get('target') || '') &&
      targetUrl.searchParams.get('share') === `${CID}.1` && /榜单目标/.test(targetState),
      { url: targetUrl && targetUrl.href, state: targetState });
    await s.page.locator('#dailyClose').click();
    await s.page.waitForFunction(() => !document.getElementById('daily').open, null, { timeout: 5000 });
  } catch (e) {
    check('旧功能回归流程异常', false, { error: e.message, stack: (e.stack || '').split('\n').slice(1, 4) });
  } finally { await s.ctx.close().catch(() => {}); }

  // 离线游玩：SDK 未加载（空脚本）仍可开始游戏
  const o = await newPage(0, { playerKey: pk(0, false), noCloud: true });
  try {
    await o.page.goto(BASE_URL, { waitUntil: 'domcontentloaded' });
    await o.page.waitForFunction(() => !!window.__probe && document.getElementById('start') && !document.getElementById('start').hidden, null, { timeout: 15000 });
    const pre = await o.page.evaluate(() => ({
      startVisible: !document.getElementById('start').hidden,
      dailyHidden: document.getElementById('dailyButton').hidden,
      phase: window.__probe().phase,
      sdkPresent: typeof window.WorkBuddyCloud !== 'undefined',
    }));
    await o.page.locator('#start').click();
    await o.page.waitForFunction(() => ['count', 'race'].includes(window.__probe().phase), null, { timeout: 15000 });
    const phase = await o.page.evaluate(() => window.__probe().phase);
    check('云 SDK 不可用时离线游戏仍可开始（无云入口但开始比赛可用、进入比赛）',
      pre.startVisible && pre.dailyHidden === true && pre.sdkPresent === false && ['count', 'race'].includes(phase) && o.errs.length === 0,
      { pre, phase, errs: o.errs });
  } catch (e) {
    check('离线游玩回归异常', false, { error: e.message, stack: (e.stack || '').split('\n').slice(1, 4) });
  } finally { await o.ctx.close().catch(() => {}); }
}

(async () => {
  const t0 = Date.now();
  freshCluster();
  // 隔离库基线（001/003/002 + 006/007/008/009 + 010 逐条）与 011 逐块
  await withClient(async c => {
    await c.query(`DO $$ BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon NOLOGIN; END IF;
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN CREATE ROLE service_role NOLOGIN; END IF;
    END $$`);
    await c.query('CREATE SCHEMA auth');
    await c.query(`CREATE FUNCTION auth.uid() RETURNS text LANGUAGE sql STABLE AS $$
      SELECT NULLIF(current_setting('request.jwt.claim.sub', true), '');
    $$`);
    for (const f of ['001_tables_and_rls.sql', '003_current_challenge.sql', '002_rpc_functions.sql', '006_game_account_cloud_save.sql', '007_account_admin.sql', '008_account_login_update.sql', '009_friend_targets.sql']) {
      for (const s of splitSql(fs.readFileSync(path.join(DB_DIR, f), 'utf8'))) await c.query(s);
    }
    for (const b of splitSql(fs.readFileSync(path.join(DB_DIR, '010_public_ghosts.sql'), 'utf8'))) await c.query(b);
    const migText = fs.readFileSync(path.join(DB_DIR, '011_weekend_cup.sql'), 'utf8');
    const blocks = splitSql(migText);
    for (const b of blocks) await c.query(b); // 平台单语句逐块
    env.migrationSha256 = sha256(migText);
    env.migrationBlocks = blocks.length;
  });
  env.pg = (await sqlOne('SELECT version() AS v')).v;
  env.sourceSha256 = sha256(HTML_RAW);
  env.browser = await (async () => {
    const b = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'], ignoreDefaultArgs: ['--disable-gpu-sandbox'] });
    const v = b.version(); await b.close(); return `Playwright + 桌面 Chrome ${v} headless（SwiftShader 软件 WebGL）`;
  })();

  // 计算当前北京日期与本周五，构造三站及状态矩阵周
  const dateRow = await sqlOne(`SELECT (now() AT TIME ZONE 'Asia/Shanghai')::date::text AS today,
    ((now() AT TIME ZONE 'Asia/Shanghai')::date - ((extract(isodow FROM (now() AT TIME ZONE 'Asia/Shanghai')::date)::integer + 2) % 7))::text AS friday,
    current_setting('TimeZone') AS pg_tz, now()::text AS now_text`);
  DATES = { today: dateRow.today, friday: dateRow.friday, pgTz: dateRow.pg_tz, now: dateRow.now_text };
  env.dates = DATES;
  async function insertChallenge(date, { version = 1, startAt = null, endAt = null, map = 'R1-0000001' } = {}) {
    const s = startAt || new Date(date + 'T00:00:00+08:00').toISOString();
    const e = endAt || new Date(new Date(date + 'T00:00:00+08:00').getTime() + 86400000).toISOString();
    const r = await sqlOne(`INSERT INTO public.challenges(challenge_date,version,map_code,climate,difficulty,start_at,end_at)
      VALUES ($1::date,$2::int,$3,'clear',1,$4::timestamptz,$5::timestamptz) RETURNING id`, [date, version, map, s, e]);
    return Number(r.id);
  }
  // 本周五/六/日
  const fri = DATES.friday;
  // 用北京日期字符串（避免 UTC 日期偏差）
  function bjDate(dateStr, days) { return new Date(new Date(dateStr + 'T00:00:00+08:00').getTime() + days * 86400000 + 8 * 3600000).toISOString().slice(0, 10); }
  const days = [bjDate(fri, 0), bjDate(fri, 1), bjDate(fri, 2)];
  const weekCids = [];
  for (const d of days) weekCids.push(await insertChallenge(d));
  const active = await sqlOne(`SELECT id FROM public.challenges WHERE version=1 AND now()>=start_at AND now()<=end_at ORDER BY id DESC LIMIT 1`);
  assert(active && active.id, '当前北京时间应处于本周某一站窗口内');
  CID = Number(active.id);
  env.challenges = { active: CID, weekCids, days };
  // 本周榜单：6 个填充玩家 + 8 个上下文玩家，经真实 claim_entry/submit_result 写入
  const times = [
    ['WCUP_FILLER_FAST_0001', 30000], ['WCUP_FILLER_FAST_0002', 31000], ['WCUP_FILLER_FAST_0003', 32000], ['WCUP_FILLER_FAST_0004', 33000],
    ['WCUP_FILLER_SLOW_0001', 40000], ['WCUP_FILLER_SLOW_0002', 41000],
    [pk(0, false), 25000], [pk(0, true), 26000], [pk(1, false), 34000], [pk(1, true), 35000],
    [pk(2, false), 36000], [pk(2, true), 37000], [pk(3, false), 38000], [pk(3, true), 39000],
  ];
  const activeMap = 'R1-0000001';
  for (const [key, ms] of times) {
    const ent = await rpcNode('claim_entry', { p_challenge_id: CID, p_player_key: key }, 'anon');
    const r = await rpcNode('submit_result', {
      p_submission_id: crypto.randomUUID(), p_token: ent.token, p_challenge_id: CID, p_player_key: key,
      p_time_ms: ms, p_map_code: activeMap, p_samples: [[0, 0, 0, 0], [ms, 0, 0, 0]],
    }, 'anon');
    assert.equal(r.status, 'accepted', '夹具成绩应 accepted: ' + key);
  }
  // 额外周：不完整、空榜、全缺失
  const incFri = bjDate(fri, 7), emptyFri = bjDate(fri, 14), missFri = bjDate(fri, 21);
  const incCids = [
    await insertChallenge(bjDate(incFri, 0)),
    await insertChallenge(bjDate(incFri, 1), { startAt: new Date(bjDate(incFri, 1) + 'T08:00:00+08:00').toISOString() }),
    await insertChallenge(bjDate(incFri, 2), { version: 2 }),
  ];
  await sqlExec(`INSERT INTO public.daily_best(challenge_id,player_key,time_ms) VALUES ($1,'WCUP_INC_STAGE1_PLAYER',50000),($2,'WCUP_INC_BADWIN_PLAYER',10000),($3,'WCUP_INC_V2ONLY_PLAYER',10000)`, incCids);
  const emptyCids = [await insertChallenge(bjDate(emptyFri, 0)), await insertChallenge(bjDate(emptyFri, 1)), await insertChallenge(bjDate(emptyFri, 2))];
  MODE_PAT = {
    grace: addMs(fri, 3 * 86400000 + 10 * 60000),           // 周一 00:10:00+08 = 恰好 600s
    finished: addMs(fri, 3 * 86400000 + 10 * 60000 + 1000),
    incomplete: addMs(incFri, 3 * 86400000 + 10 * 60000 + 1000),
    empty: addMs(emptyFri, 3 * 86400000 + 10 * 60000 + 1000),
    missing: addMs(missFri, 3 * 86400000 + 10 * 60000 + 1000),
  };
  env.modePat = MODE_PAT;

  // 合成账号（真实 account_create/login RPC）
  for (let i = 0; i < VIEWPORTS.length; i++) {
    const username = 'WCUPUI0' + (i + 1);
    const created = await rpcNode('account_create', { p_username: username }, 'anon');
    assert(created && created.account_no && created.access_code, 'account_create 失败');
    const login = await rpcNode('account_login_identity', { p_login_type: 'ACCOUNT_NO', p_identifier: String(created.account_no), p_access_code: created.access_code }, 'anon');
    assert.equal(login.status, 'OK');
    ACCTS.push({ username, account_no: created.account_no, access_code: created.access_code });
  }
  env.accounts = ACCTS.map(a => ({ username: a.username, account_no: a.account_no }));

  browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--host-resolver-rules=MAP * ~NOTFOUND'] });
  env.browserVersion = await browser.version();
  for (let vi = 0; vi < VIEWPORTS.length; vi++) {
    await runMainFlow(vi, false);
    await runMainFlow(vi, true);
  }
  for (let vi = 0; vi < 3; vi++) await runStateMatrix(vi);
  await runRegressionFlow();
  await browser.close();
  env.elapsedMs = Date.now() - t0;
  env.passed = results.filter(r => r.ok).length;
  env.total = results.length;
  env.screenshots = fs.readdirSync(SHOTS).filter(f => /\.png$/.test(f)).sort();
  fs.writeFileSync(OUT, JSON.stringify({ env, results }, null, 2));
  console.log(`SUMMARY ${env.passed}/${env.total} passed in ${(env.elapsedMs / 1000).toFixed(1)}s -> ${path.relative(ROOT, OUT)}`);
})().catch(e => {
  env.error = e && (e.stack || String(e));
  env.elapsedMs = env.elapsedMs || 0;
  check('浏览器验收脚本异常终止', false, env.error);
  try { fs.writeFileSync(OUT, JSON.stringify({ env, results }, null, 2)); } catch (_) {}
  console.error(e);
  process.exitCode = 1;
}).finally(async () => {
  try { if (browser) await browser.close(); } catch (_) {}
  try { run('pg_ctl', ['-D', DATA, '-m', 'immediate', 'stop']); } catch (_) {}
  try { fs.rmSync(DATA, { recursive: true, force: true }); } catch (_) {}
});
