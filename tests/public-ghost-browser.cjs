// 公开影子首期验收：隔离 PostgreSQL 17.10 + 隔离模拟 SDK 的真实浏览器完整流程。
// 环境：桌面 Chrome（Playwright channel=chrome，SwiftShader）+ 视口/触控模拟（非实体手机）；
//       本机回环临时 PostgreSQL 17.10 + 合成账号/合成成绩；不连接生产云、不写线上库、不构建/提交/推送/部署。
// 运行：NODE_PATH="$(npm root -g)" node tests/public-ghost-browser.cjs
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
const DATA = '/tmp/od-public-ghost-browser-20261224';
const LOG = path.join(DATA, 'server.log');
const HOST = '127.0.0.1';
const PORT = 55618;
const OUTDIR = path.join(ROOT, 'docs/superpowers/evidence/public-ghost');
const OUT = path.join(OUTDIR, 'browser-verification.json');
const SHOTS = path.join(OUTDIR, 'shots');
fs.mkdirSync(SHOTS, { recursive: true });

const SHARECODE = 'QRQW5M6N5G';
const BASE_URL = `https://game.invalid/?sharecode=${SHARECODE}&code=SECRET_CODE&access_token=SECRET_ACCESS&player_key=SECRET_PLAYER&token=SECRET_TOKEN#frag`;
const VIEWPORTS = [
  { key: 'portrait', name: '竖屏402x776', w: 402, h: 776, touch: true },
  { key: 'landscape', name: '横屏776x402', w: 776, h: 402, touch: true },
  { key: 'pc', name: 'PC1280x800', w: 1280, h: 800, touch: false },
];
const results = [];
let CID = null, OTHER_CID = null;
const env = { pg: null, viewports: VIEWPORTS.map(v => `${v.name}(${v.w}x${v.h}${v.touch ? ',移动模拟' : ',桌面'})`), browser: 'Playwright 1.66.0 + 桌面 Chrome channel=chrome headless + SwiftShader', notes: [] };
function check(item, ok, detail) {
  const d = typeof detail === 'string' ? detail : JSON.stringify(detail);
  results.push({ item, ok: !!ok, detail: d });
  console.log((ok ? 'OK   ' : 'FAIL ') + item + (ok ? '' : ' :: ' + (d || '').slice(0, 700)));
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
    if (tag) {
      const end = cleaned.indexOf(tag, i);
      if (end < 0) { cur += cleaned.slice(i); break; }
      cur += cleaned.slice(i, end + tag.length); i = end + tag.length; tag = null; continue;
    }
    if (cleaned[i] === '$') {
      const m = cleaned.slice(i).match(/^\$[A-Za-z0-9_]*\$/);
      if (m) { tag = m[0]; cur += m[0]; i += m[0].length; continue; }
    }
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
async function sqlRows(sql, params = []) { return withClient(c => c.query(sql, params).then(r => r.rows)); }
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
  throw new Error('UNKNOWN_RPC_' + name);
}
async function bridgeRpc(role, name, params) {
  try { return { data: await rpcNode(name, params || {}, role), error: null }; }
  catch (e) { return { data: null, error: { message: e.message, code: e.code } }; }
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

// 隔离模拟 SDK：真实 RPC/REST 桥接 + 可控网络故障/响应丢失/损坏注入。
function fakeSdk() {
  window.__calls = [];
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
    if (window.__offlineSubmit && /^submit_result/.test(name)) return { data: null, error: { message: 'Failed to fetch' } };
    if (window.__dropResponseOnce && name === 'submit_result_with_ghost') {
      window.__dropResponseOnce = false;
      await window.__pgRpc({ role: window.__role || 'anon', name, params: p });
      return { data: null, error: { message: 'network response lost' } };
    }
    const r = await window.__pgRpc({ role: window.__role || 'anon', name, params: p });
    if (name === 'submit_result_with_ghost' && r && r.data && r.data.ghost && r.data.ghost.ref) window.__lastGhostRef = r.data.ghost.ref;
    if (name === 'get_public_ghost' && window.__corruptRef && p.p_ref === window.__corruptRef && r && r.data && r.data.valid) {
      const bad = JSON.parse(JSON.stringify(r.data));
      bad.samples = [[0, 0, 0, 0], [30000, 0.5, 0, 0], [60000, 0, 0, 0]];
      return { data: bad, error: null };
    }
    return r;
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
  `controls();window.runLap=()=>{for(let i=0;i<1400&&phase!=="finish";i++)update(.2);return phase};` +
  `window.__testHome=()=>{home();return phase};` +
  `window.__probe=()=>({phase,daily:!!dailyRun,publicGhost:publicRaceGhost?{time:publicRaceGhost.time,samplesCount:publicRaceGhost.samples?.length}:null,` +
  `sampledGhost:ghost?{d:ghost.d,x:ghost.x,steer:ghost.steer}:null,` +
  `trialBest:trialBest?{time:trialBest.time,samplesCount:trialBest.samples?.length}:null,` +
  `hero:{d:hero.d,v:hero.v,finish:hero.finish},elapsed,rank,courseCode:course.code,` +
  `previewLength:previewRoute?.points?.length||null,previewCode:previewRoute?.code||null,` +
  `drive:{impacts:drive.impacts,perfect:drive.perfect,best:drive.best,uses:drive.uses,close:drive.close}});requestAnimationFrame(loop);`);

let browser;
async function newPage(vpIndex, opts = {}) {
  const vp = VIEWPORTS[vpIndex];
  const playerKey = opts.playerKey || `PG_BROWSER_${vpIndex}_${crypto.randomBytes(4).toString('hex')}`;
  const ctx = await browser.newContext({
    viewport: { width: vp.w, height: vp.h }, hasTouch: vp.touch, isMobile: vp.touch,
    reducedMotion: 'reduce', permissions: ['clipboard-read', 'clipboard-write'],
  });
  await ctx.addInitScript(({ playerKey, session, profile, role }) => {
    localStorage.setItem('nightshift-daily-player', playerKey);
    if (session) {
      localStorage.setItem('nightshift-account-session', JSON.stringify(session));
      localStorage.setItem('nightshift-account-profile', JSON.stringify(profile));
    }
    window.__role = role || 'anon';
    window.__corruptRef = localStorage.getItem('_pgCorruptRef') || null;
  }, { playerKey, session: opts.session || null, profile: opts.profile || null, role: opts.session ? 'authenticated' : 'anon' });
  const page = await ctx.newPage();
  page.setDefaultTimeout(20000);
  const errs = [];
  page.on('pageerror', e => errs.push(e.message));
  page.on('dialog', d => d.accept().catch(() => {}));
  await page.exposeFunction('__pgRpc', p => bridgeRpc(p.role, p.name, p.params));
  await page.exposeFunction('__pgRest', p => bridgeRest(p.role, p));
  await page.route('**/*', route => {
    const u = new URL(route.request().url());
    if (u.hostname === 'game.invalid') return route.fulfill({ contentType: 'text/html', body: HTML_INSTRUMENTED });
    if (u.hostname === 'cdn.jsdelivr.net') return route.fulfill({ contentType: 'text/javascript', body: '(' + fakeSdk.toString() + ')()' });
    return route.abort();
  });
  return { ctx, page, errs, playerKey, vp };
}
async function waitReady(page) {
  await page.waitForFunction(() => {
    const d = document.getElementById('dailyButton'), a = document.getElementById('accountButton');
    return d && !d.hidden && a && !a.hidden;
  }, { timeout: 20000 });
}
async function waitDailyLoaded(page, ghostExpected = false) {
  await page.waitForFunction((wantGhost) => {
    const d = document.getElementById('daily');
    if (!d || !d.open) return false;
    const meta = document.getElementById('dailyMeta')?.textContent || '';
    if (!meta || /正在获取|正在连接/.test(meta)) return false;
    const gs = document.getElementById('dailyGhostState')?.textContent || '';
    if (wantGhost && !gs) return false;
    const list = document.getElementById('dailyList')?.textContent || '';
    return !/正在读取排行榜/.test(list);
  }, ghostExpected, { timeout: 20000 });
}
async function uiLogin(page, acct) {
  if (!(await page.evaluate(() => document.getElementById('account').open))) await page.locator('#accountButton').click();
  await page.waitForFunction(() => document.getElementById('account').open, { timeout: 10000 });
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
  await page.waitForFunction(() => !document.getElementById('account').open, { timeout: 5000 });
}
async function uiLogout(page) {
  const token = await page.evaluate(() => JSON.parse(localStorage.getItem('nightshift-account-session') || 'null')?.token || null);
  if (!(await page.evaluate(() => document.getElementById('account').open))) await page.locator('#accountButton').click();
  await page.waitForFunction(() => document.getElementById('account').open, { timeout: 10000 });
  await page.locator('#acLogout').click();
  await page.waitForFunction(() => document.getElementById('accountMeta')?.textContent.includes('未登录'), { timeout: 10000 });
  await page.evaluate(() => { window.__role = 'anon'; });
  if (await page.evaluate(() => document.getElementById('account').open)) await page.locator('#accountClose').click();
  return token;
}
async function startDailyLap(page, { consent, preStart }) {
  await waitDailyLoaded(page);
  await page.waitForFunction(() => !document.getElementById('dailyStart').hidden && !document.getElementById('dailyStart').disabled, { timeout: 15000 });
  const before = await page.evaluate(() => ({
    consentHidden: document.getElementById('dailyGhostConsentWrap').hidden,
    checked: document.getElementById('dailyGhostConsent').checked,
  }));
  if (consent) {
    assert.equal(before.consentHidden, false, '登录态应显示公开同意勾选框');
    assert.equal(before.checked, false, '每次开赛前默认不勾选');
    await page.locator('#dailyGhostConsent').check();
    assert.equal(await page.locator('#dailyGhostConsent').isChecked(), true);
  } else {
    assert.equal(await page.locator('#dailyGhostConsent').isChecked(), false, '未勾选时不得默认公开');
  }
  if (preStart) await preStart();
  await page.locator('#dailyStart').click();
  await page.waitForFunction(() => {
    const d = document.getElementById('daily');
    const ph = window.__probe().phase;
    return d && !d.open && (ph === 'count' || ph === 'race');
  }, { timeout: 15000 });
  const phase = await page.evaluate(() => window.runLap());
  assert.equal(phase, 'finish', '合成连续驾驶应完成一圈');
  return { before };
}
async function waitStatus(page, pattern, timeout = 15000) {
  await page.waitForFunction(pat => {
    const t = document.getElementById('dailyStatus')?.textContent || '';
    return new RegExp(pat).test(t);
  }, pattern, { timeout });
  return (await page.locator('#dailyStatus').textContent()).trim();
}
async function backToBoard(page) {
  await page.locator('#again').click();
  await page.waitForFunction(() => document.getElementById('daily').open, { timeout: 15000 });
  await waitDailyLoaded(page);
}
async function openDailyManual(page) {
  if (await page.evaluate(() => document.getElementById('daily').open)) await page.locator('#dailyClose').click();
  await page.locator('#dailyButton').click();
  await page.waitForFunction(() => document.getElementById('daily').open, { timeout: 15000 });
  await waitDailyLoaded(page);
}
function safeUrlParams(text) {
  const m = text.match(/https?:\/\/[^\s]+/);
  if (!m) return { url: null, keys: [] };
  const u = new URL(m[0]);
  return { url: u.href, keys: [...u.searchParams.keys()].sort(), params: Object.fromEntries(u.searchParams.entries()), origin: u.origin, path: u.pathname };
}
function safeCallSummary(calls) {
  const counts = {};
  for (const c of calls) { const n = typeof c === 'string' ? c : c && c.name; counts[n] = (counts[n] || 0) + 1; }
  return counts;
}
async function callNames(page) { return page.evaluate(() => window.__calls.slice()); }
async function getClipboard(page) { return page.evaluate(() => window.__clipboard.writes.slice()); }
async function setClipboardFail(page, fail) { await page.evaluate(v => { window.__clipboard.fail = v; }, fail); }

(async () => {
  const t0 = Date.now();
  freshCluster();
  // ---------- 隔离库与合成数据准备 ----------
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
    const blocks = splitSql(fs.readFileSync(path.join(DB_DIR, '010_public_ghosts.sql'), 'utf8'));
    for (const b of blocks) await c.query(b);
    env.migrationBlocks = blocks.length;
  });
  env.pgVersion = (await sqlOne('SELECT version() AS v')).v;
  env.sourceSha256 = sha256(HTML_RAW);
  env.migrationSha256 = sha256(fs.readFileSync(path.join(DB_DIR, '010_public_ghosts.sql')));

  async function mkAccount(username) {
    const created = await rpcNode('account_create', { p_username: username }, 'anon');
    const login = await rpcNode('account_login_identity', { p_login_type: 'ACCOUNT_NO', p_identifier: String(created.account_no), p_access_code: created.access_code }, 'anon');
    assert.equal(login.status, 'OK');
    const uid = (await sqlOne('SELECT uid::text AS uid FROM public.game_account WHERE account_no=$1', [created.account_no])).uid;
    return { username, account_no: created.account_no, access_code: created.access_code, token: login.token, uid };
  }
  const acctA = []; for (let i = 0; i < 3; i++) acctA.push(await mkAccount('PGhostA' + i));
  const acctSpecial = [await mkAccount('PGhostS0'), await mkAccount('PGhostS1'), await mkAccount('PGhostS2')];
  const acctB = await mkAccount('PGhostB');
  const acctC = await mkAccount('PGhostC');
  // 两个活动赛题：current 为最新（id 最大），other 仅用于赛题不匹配。
  const otherCid = (await sqlOne(`INSERT INTO public.challenges(challenge_date,version,map_code,climate,difficulty,start_at,end_at)
    VALUES (DATE '2098-09-01',1,'R1-0000002','clear',1,now()-interval '1 hour',now()+interval '3 hours') RETURNING id`)).id;
  const cid = (await sqlOne(`INSERT INTO public.challenges(challenge_date,version,map_code,climate,difficulty,start_at,end_at)
    VALUES (DATE '2098-09-02',1,'R1-0000001','clear',1,now()-interval '1 hour',now()+interval '3 hours') RETURNING id`)).id;
  CID = Number(cid); OTHER_CID = Number(otherCid);
  env.challenges = { current: CID, other: OTHER_CID };
  // 真实 RPC 写入榜单基础行（同时可作好友目标来源）
  const boardPlayers = [['PG_BOARD_FAST_0001', 45000], ['PG_BOARD_MID_00002', 48000], ['PG_BOARD_SLOW_003', 50000]];
  for (const [pk, ms] of boardPlayers) {
    const ent = await rpcNode('claim_entry', { p_challenge_id: cid, p_player_key: pk }, 'anon');
    const samples = [[0, 0, 0, 0], [ms, 0, 0, 0]];
    const r = await rpcNode('submit_result', { p_submission_id: crypto.randomUUID(), p_token: ent.token, p_challenge_id: cid, p_player_key: pk, p_time_ms: ms, p_map_code: 'R1-0000001', p_samples: samples }, 'anon');
    assert.equal(r.status, 'accepted');
  }

  browser = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--host-resolver-rules=MAP * ~NOTFOUND'] });
  // 读取实际赛道长度（用于构造可回放的夹具影子）
  let previewLength = null;
  {
    const s = await newPage(0, { playerKey: 'PG_PROBE_LENGTH_001' });
    await s.page.goto(BASE_URL, { waitUntil: 'domcontentloaded' });
    await waitReady(s.page);
    previewLength = await s.page.evaluate(() => {
      window.OD.previewChallenge('R1-0000001', 'clear');
      return window.__probe().previewLength;
    });
    await s.ctx.close();
  }
  assert(previewLength > 0 && previewLength % 3 === 0 && previewLength / 3 + 1 <= 2048, '预览赛道长度需满足 3m 采样上限');
  function playableSamples(len, timeMs = 60000) {
    const rows = Math.round(len / 3) + 1, out = [];
    for (let i = 0; i < rows; i++) {
      const t = i === 0 ? 0 : i === rows - 1 ? timeMs : Math.round(i * timeMs / (rows - 1));
      out.push([t, (i % 3 - 1) * 100, (i % 5 - 2) * 10, (i % 7 - 3) * 100]);
    }
    return out;
  }
  const playable = playableSamples(previewLength, 60000);
  async function mkGhostNode(ch, player, timeMs, samples, acct) {
    const ent = await rpcNode('claim_entry', { p_challenge_id: ch, p_player_key: player }, 'anon');
    const sid = crypto.randomUUID();
    const r = await rpcNode('submit_result_with_ghost', {
      p_submission_id: sid, p_token: ent.token, p_challenge_id: ch, p_player_key: player,
      p_time_ms: timeMs, p_map_code: ch === cid ? 'R1-0000001' : 'R1-0000002',
      p_samples: samples, p_publish_ghost: true, p_session_token: acct.token, p_consent_account_no: acct.account_no,
    }, 'anon');
    return { sid, ref: r.ghost && r.ghost.ref, result: r };
  }
  // 夹具影子均用独立合成账号 C 创建；随后移除其 daily_best 行避免干扰榜单。
  const fx = {};
  fx.playable = await mkGhostNode(cid, 'PG_FIX_PLAY_00001', 60000, playable, acctC);
  fx.clientCorrupt = await mkGhostNode(cid, 'PG_FIX_CORR_00002', 60000, playable, acctC);
  fx.expired = await mkGhostNode(cid, 'PG_FIX_EXPD_00003', 60000, playable, acctC);
  fx.revoked = await mkGhostNode(cid, 'PG_FIX_REVK_00004', 60000, playable, acctC);
  fx.corruptServer = await mkGhostNode(cid, 'PG_FIX_SRVR_00005', 60000, playable, acctC);
  fx.mismatch = await mkGhostNode(otherCid, 'PG_FIX_OTHR_00006', 200, [[0, 0, 0, 0], [100, 0, 0, 0], [200, 0, 0, 0]], acctC);
  assert(fx.playable.ref && fx.clientCorrupt.ref && fx.expired.ref && fx.revoked.ref && fx.corruptServer.ref && fx.mismatch.ref, '夹具影子创建失败');
  await sqlExec(`DELETE FROM public.daily_best WHERE player_key LIKE 'PG_FIX_%'`);
  await sqlExec(`UPDATE public.public_ghosts SET expires_at=now()-interval '1 second' WHERE ghost_ref=$1`, [fx.expired.ref]);
  await sqlExec(`UPDATE public.submissions SET samples=$1::jsonb WHERE submission_id=$2::uuid`, ['[[0,0,0,0],[30000,0.5,0,0],[60000,0,0,0]]', fx.corruptServer.sid]);
  const revFx = await rpcNode('revoke_public_ghost', { p_ref: fx.revoked.ref, p_session_token: acctC.token }, 'anon');
  assert.equal(revFx.revoked, true);
  fx.playableLength = playable.length;
  env.fixtures = {
    playable: fx.playable.ref, clientCorrupt: fx.clientCorrupt.ref, expired: fx.expired.ref,
    revoked: fx.revoked.ref, corruptServer: fx.corruptServer.ref, mismatch: fx.mismatch.ref,
    playableLength: playable.length,
  };
  check('夹具：赛道长度/可回放样本/无效与匹配夹具准备',
    playable.length === previewLength / 3 + 1 &&
    (await rpcNode('get_public_ghost', { p_ref: fx.playable.ref }, 'anon')).valid === true &&
    (await rpcNode('get_public_ghost', { p_ref: fx.mismatch.ref }, 'anon')).valid === true &&
    (await rpcNode('get_public_ghost', { p_ref: fx.expired.ref }, 'anon')).valid === false &&
    (await rpcNode('get_public_ghost', { p_ref: fx.revoked.ref }, 'anon')).valid === false &&
    (await rpcNode('get_public_ghost', { p_ref: fx.corruptServer.ref }, 'anon')).valid === false,
    { previewLength, playableRows: playable.length, mismatchServerValid: true });

  // ============ 各视口主流程 ============
  for (let vi = 0; vi < VIEWPORTS.length; vi++) {
    const vp = VIEWPORTS[vi];
    const acct = acctA[vi];
    const tag = `${vp.name}`;
    const shared = {};
    const s = await newPage(vi, { playerKey: `PG_UI_${vi}_MAIN_PLAYER01` });
    try {
      await s.page.goto(BASE_URL, { waitUntil: 'domcontentloaded' });
      await waitReady(s.page);
      await uiLogin(s.page, acct);

      // 面板、布局、未勾选默认
      await openDailyManual(s.page);
      const measure = async (sel) => {
        await s.page.locator(sel).scrollIntoViewIfNeeded();
        return s.page.evaluate((sel) => {
          const dlgEl = document.getElementById('daily');
          const dlg = dlgEl.getBoundingClientRect();
          const el = document.querySelector(sel), rect = el.getBoundingClientRect();
          const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
          const style = getComputedStyle(dlgEl);
          return {
            visible: !el.hidden && rect.width > 0 && rect.height > 0,
            minSize: sel === '#dailyGhostConsent' ? (rect.width >= 16 && rect.height >= 16) : (rect.width >= 44 && rect.height >= 44),
            inViewport: rect.top >= -1 && rect.bottom <= innerHeight + 1 && rect.left >= -1 && rect.right <= innerWidth + 1,
            inDialogHoriz: rect.left >= dlg.left - 1 && rect.right <= dlg.right + 1,
            hit: hit === el || el.contains(hit) || (el.tagName === 'INPUT' && hit === el),
            dialogScrollable: dlgEl.scrollHeight > dlgEl.clientHeight + 1,
            dialogOverflowY: style.overflowY,
          };
        }, sel);
      };
      const consentM = await measure('#dailyGhostConsent');
      const manageM = await measure('#dailyGhostManage');
      await s.page.locator('#daily').evaluate(el => { el.scrollTop = 0; });
      const overflowInfo = await s.page.evaluate(() => { const d = document.getElementById('daily'); return { scrollWidth: d.scrollWidth, clientWidth: d.clientWidth, vw: innerWidth }; });
      const layout = { consentM, manageM, overflowInfo };
      await s.page.screenshot({ path: path.join(SHOTS, `${vi}-${vp.key}-logged-panel.png`) });
      check(`${tag} 登录面板：公开勾选框默认关闭、我的影子入口可滚动到达/可点击且无横向溢出`,
        consentM.visible && consentM.minSize && consentM.inViewport && consentM.inDialogHoriz && consentM.hit &&
        manageM.visible && manageM.minSize && manageM.inViewport && manageM.inDialogHoriz && manageM.hit &&
        overflowInfo.scrollWidth <= overflowInfo.clientWidth + 1,
        layout);

      // 1) 未勾选：仅旧接口，不公开
      const uncheckedPlayer = s.playerKey;
      const unchecked = await startDailyLap(s.page, { consent: false });
      const uncheckedStatus = await waitStatus(s.page, '提交成功|成绩已提交');
      await s.page.waitForTimeout(300);
      const uncheckedCalls = await callNames(s.page);
      const uncheckedSid = (await sqlOne('SELECT submission_id::text AS sid, samples FROM public.submissions WHERE challenge_id=$1 AND player_key=$2 ORDER BY id DESC LIMIT 1', [cid, uncheckedPlayer]));
      const uncheckedGhost = uncheckedSid ? await sqlOne('SELECT count(*)::int AS n FROM public.public_ghosts WHERE source_submission_id=$1', [uncheckedSid.sid]) : { n: 0 };
      check(`${tag} 未勾选同意：走旧 submit_result，成绩可提交且不创建公开影子`,
        unchecked.before.consentHidden === false && unchecked.before.checked === false &&
        uncheckedCalls.includes('submit_result') && !uncheckedCalls.includes('submit_result_with_ghost') &&
        /提交成功|成绩已提交/.test(uncheckedStatus) && uncheckedGhost.n === 0,
        { status: uncheckedStatus, calls: safeCallSummary(uncheckedCalls), ghostRows: uncheckedGhost.n });

      // 2) 逐次同意：完成挑战 -> 新 RPC -> 影子
      await backToBoard(s.page);
      const resetCheck = await s.page.evaluate(() => ({
        checked: document.getElementById('dailyGhostConsent').checked,
        hidden: document.getElementById('dailyGhostConsentWrap').hidden,
      }));
      const consentPlayer = s.playerKey;
      const consented = await startDailyLap(s.page, { consent: true });
      const consentedStatus = await waitStatus(s.page, '影子已公开');
      const ghostRow = await sqlOne(`SELECT g.ghost_ref, g.owner_uid::text AS owner_uid, g.source_submission_id::text AS sid, g.time_ms, s.samples
        FROM public.public_ghosts g JOIN public.submissions s ON s.submission_id=g.source_submission_id
        WHERE s.challenge_id=$1 AND s.player_key=$2 ORDER BY g.created_at DESC LIMIT 1`, [cid, consentPlayer]);
      assert(ghostRow, '应有新公开影子');
      shared.ref = ghostRow.ghost_ref;
      shared.time_ms = Number(ghostRow.time_ms);
      shared.submission_id = ghostRow.sid;
      shared.timeSec = shared.time_ms / 1000;
      const probeAfter = await s.page.evaluate(() => window.__probe());
      const localAfter = await s.page.evaluate(() => {
        const o = {}; for (const k of Object.keys(localStorage)) if (/^nightshift-(?:trial|record|career|garage|maps|cup)/.test(k)) o[k] = localStorage.getItem(k);
        return o;
      });
      check(`${tag} 逐次勾选同意：本圈生成 accepted 成绩与公开影子，归属真实账号，个人最佳为本圈成绩`,
        resetCheck.checked === false && resetCheck.hidden === false &&
        consentedStatus.includes('影子已公开') && ghostRow.owner_uid === acct.uid &&
        probeAfter.trialBest && Math.abs(probeAfter.trialBest.time - shared.timeSec) < 0.002 &&
        !probeAfter.publicGhost,
        { status: consentedStatus, time_ms: shared.time_ms, ownerUidMatches: ghostRow.owner_uid === acct.uid, trialBest: probeAfter.trialBest && probeAfter.trialBest.time });

      // 3) 管理列表布局、复制失败/手动复制/恢复、旧文本不残留
      await backToBoard(s.page);
      await s.page.locator('#dailyGhostManage').click();
      await s.page.waitForFunction(() => document.querySelectorAll('#dailyGhostList > div').length >= 1, { timeout: 15000 });
      await s.page.locator('#dailyGhostList > div').scrollIntoViewIfNeeded();
      const listLayout = await s.page.evaluate(() => {
        const dlg = document.getElementById('daily').getBoundingClientRect(), row = document.querySelector('#dailyGhostList > div');
        const btns = [...row.querySelectorAll('button')].map(b => { const r = b.getBoundingClientRect(); const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return { w: r.width, h: r.height, inDialog: r.left >= dlg.left - 1 && r.right <= dlg.right + 1, inViewport: r.top >= -1 && r.bottom <= innerHeight + 1, clickable: hit === b || b.contains(hit), text: b.textContent }; });
        return { rowText: row.textContent, btns, overflow: document.getElementById('daily').scrollWidth <= document.getElementById('daily').clientWidth + 1 };
      });
      await s.page.screenshot({ path: path.join(SHOTS, `${vi}-${vp.key}-logged-manage.png`) });
      check(`${tag} 我的公开影子列表布局：行/分享/撤销按钮可滚动到达、可点击且无横向溢出`,
        listLayout.rowText.includes('影子') && listLayout.btns.length === 2 &&
        listLayout.btns.every(b => b.w >= 44 && b.h >= 44 && b.inDialog && b.inViewport && b.clickable) && listLayout.overflow, listLayout);

      // 复制失败 -> 手动框；再成功分享 -> 收起并清空
      await setClipboardFail(s.page, true);
      await s.page.locator('#dailyGhostList > div button').nth(0).click();
      await s.page.waitForFunction(() => !document.getElementById('dailyShareText').hidden, { timeout: 10000 });
      const manualText = await s.page.locator('#dailyShareText').inputValue();
      const manualState = await s.page.locator('#dailyGhostState').textContent();
      const manualUrl = safeUrlParams(manualText);
      await s.page.screenshot({ path: path.join(SHOTS, `${vi}-${vp.key}-manual-copy.png`) });
      const secretVals = [String(acct.account_no), acct.access_code, acct.token, acct.uid, s.playerKey, shared.submission_id];
      const manualLeak = secretVals.filter(v => v && (manualText.includes(v) || manualUrl.url && manualUrl.url.includes(v)));
      check(`${tag} 复制失败：显示手动复制文本，链接仅含 sharecode/ghost 且不含账号/游客 key/会话/提交 ID`,
        manualState.includes('手动复制') && manualUrl.keys.join(',') === 'ghost,sharecode' &&
        manualUrl.params.ghost === shared.ref && manualUrl.params.sharecode === SHARECODE && manualLeak.length === 0,
        { state: manualState, url: manualUrl.url, keys: manualUrl.keys, leakCount: manualLeak.length });
      await setClipboardFail(s.page, false);
      await s.page.locator('#dailyGhostList > div button').nth(0).click();
      await s.page.waitForFunction(() => window.__clipboard.writes.length >= 1, { timeout: 10000 });
      await s.page.waitForFunction(() => document.getElementById('dailyShareText').hidden, { timeout: 10000 });
      const copiedText = (await getClipboard(s.page)).at(-1);
      const copiedUrl = safeUrlParams(copiedText);
      const afterSuccess = await s.page.evaluate(() => ({ hidden: document.getElementById('dailyShareText').hidden, value: document.getElementById('dailyShareText').value, state: document.getElementById('dailyGhostState').textContent }));
      check(`${tag} 原生/剪贴板分享成功：链接白名单正确且清除旧手动文本框`,
        copiedUrl.keys.join(',') === 'ghost,sharecode' && copiedUrl.params.ghost === shared.ref &&
        afterSuccess.hidden === true && afterSuccess.value === '' && /已复制/.test(afterSuccess.state) &&
        !secretVals.some(v => v && copiedText.includes(v)),
        { keys: copiedUrl.keys, url: copiedUrl.url, hidden: afterSuccess.hidden, state: afterSuccess.state });

      // 4) 断网重试 / 响应丢失 / 账号切换（分配到三个视口）
      if (vi === 0) {
        // 断网提交 -> 队列保留且不含会话 -> 在线重试成功公开
        const offPlayer = `PG_UI_0_OFFLINE_PLAY01`;
        const special = acctSpecial[vi];
        const off = await newPage(vi, { playerKey: offPlayer, session: { token: special.token, expires_at: '2030-01-01T00:00:00.000Z' }, profile: { account_no: special.account_no, username: special.username } });
        try {
          await off.page.goto(BASE_URL, { waitUntil: 'domcontentloaded' }); await waitReady(off.page);
          await openDailyManual(off.page);
          await off.page.evaluate(() => { window.__offlineSubmit = true; });
          await startDailyLap(off.page, { consent: true });
          const offStatus = await waitStatus(off.page, '本机保存');
          const q = await off.page.evaluate(() => ({ raw: localStorage.getItem('nightshift-daily-queue-v1') || '[]', token: localStorage.getItem('nightshift-account-session') }));
          const qItems = JSON.parse(q.raw);
          const qTok = JSON.parse(q.token || '{}').token;
          const queued = qItems.length === 1 && qItems[0].publish_ghost === true && qItems[0].consent_account_no === special.account_no;
          const noSessInQueue = qTok ? !q.raw.includes(qTok) && !/"p_token"|"session"/.test(q.raw) : false;
          const preDb = await sqlOne('SELECT count(*)::int AS n FROM public.submissions WHERE challenge_id=$1 AND player_key=$2', [cid, offPlayer]);
          await off.page.evaluate(() => { window.__offlineSubmit = false; window.dispatchEvent(new Event('online')); });
          const retryStatus = await waitStatus(off.page, '影子已公开');
          await off.page.waitForFunction(() => JSON.parse(localStorage.getItem('nightshift-daily-queue-v1') || '[]').length === 0, { timeout: 15000 });
          const offDb = await sqlOne(`SELECT g.ghost_ref FROM public.public_ghosts g JOIN public.submissions s ON s.submission_id=g.source_submission_id
            WHERE s.challenge_id=$1 AND s.player_key=$2`, [cid, offPlayer]);
          check(`${tag} 断网重试：队列保存本次授权且不复制会话/令牌，在线后重试成功公开影子`,
            offStatus.includes('本机保存') && queued && noSessInQueue && preDb.n === 0 && retryStatus.includes('影子已公开') && !!offDb && /^[0-9a-f]{32}$/.test(offDb.ghost_ref),
            { offStatus, queued, noSessInQueue, preDb: preDb.n, retryStatus, created: !!offDb });
        } finally { await off.ctx.close(); }
      }
      if (vi === 1) {
        // 响应丢失：服务端已创建但客户端收到网络错误 -> 重试同 submission_id 取得同一 ref 不重复
        const dropPlayer = `PG_UI_1_DROPRESP_PLAY01`;
        const special = acctSpecial[vi];
        const dp = await newPage(vi, { playerKey: dropPlayer, session: { token: special.token, expires_at: '2030-01-01T00:00:00.000Z' }, profile: { account_no: special.account_no, username: special.username } });
        try {
          await dp.page.goto(BASE_URL, { waitUntil: 'domcontentloaded' }); await waitReady(dp.page);
          await openDailyManual(dp.page);
          await dp.page.evaluate(() => { window.__dropResponseOnce = true; });
          await startDailyLap(dp.page, { consent: true });
          const dropStatus = await waitStatus(dp.page, '本机保存');
          const mid = await sqlOne(`SELECT s.submission_id::text AS sid, g.ghost_ref FROM public.submissions s LEFT JOIN public.public_ghosts g ON g.source_submission_id=s.submission_id
            WHERE s.challenge_id=$1 AND s.player_key=$2`, [cid, dropPlayer]);
          await dp.page.evaluate(() => window.dispatchEvent(new Event('online')));
          const retryStatus = await waitStatus(dp.page, '影子已公开');
          await dp.page.waitForFunction(() => JSON.parse(localStorage.getItem('nightshift-daily-queue-v1') || '[]').length === 0, { timeout: 15000 });
          const counts = await sqlOne(`SELECT (SELECT count(*)::int FROM public.submissions WHERE challenge_id=$1 AND player_key=$2) AS subs,
            (SELECT count(*)::int FROM public.public_ghosts g JOIN public.submissions s ON s.submission_id=g.source_submission_id WHERE s.challenge_id=$1 AND s.player_key=$2) AS ghosts`, [cid, dropPlayer]);
          const lastRef = await dp.page.evaluate(() => window.__lastGhostRef || null);
          check(`${tag} 响应丢失重试：同提交幂等恢复同一影子引用，仅 1 条成绩/影子`,
            dropStatus.includes('本机保存') && !!mid && mid.ghost_ref === lastRef && retryStatus.includes('影子已公开') &&
            counts.subs === 1 && counts.ghosts === 1,
            { dropStatus, hadServerGhost: !!(mid && mid.ghost_ref), sameRef: mid && mid.ghost_ref === lastRef, counts });
        } finally { await dp.ctx.close(); }
      }
      if (vi === 2) {
        // 账号切换：离线队列属于 A 的同意，切到 B 重试 -> 旧接口提交成绩但不公开影子，并提示无法确认
        const swPlayer = `PG_UI_2_SWITCH_PLAY01`;
        const special = acctSpecial[vi];
        const sw = await newPage(vi, { playerKey: swPlayer, session: { token: special.token, expires_at: '2030-01-01T00:00:00.000Z' }, profile: { account_no: special.account_no, username: special.username } });
        try {
          await sw.page.goto(BASE_URL, { waitUntil: 'domcontentloaded' }); await waitReady(sw.page);
          await openDailyManual(sw.page);
          await sw.page.evaluate(() => { window.__offlineSubmit = true; });
          await startDailyLap(sw.page, { consent: true });
          await waitStatus(sw.page, '本机保存');
          const beforeSwitch = await sqlOne('SELECT count(*)::int AS n FROM public.submissions WHERE challenge_id=$1 AND player_key=$2', [cid, swPlayer]);
          await sw.page.evaluate(({ token, account_no, username }) => {
            localStorage.setItem('nightshift-account-session', JSON.stringify({ token, expires_at: '2030-01-01T00:00:00.000Z' }));
            localStorage.setItem('nightshift-account-profile', JSON.stringify({ account_no, username }));
            window.__role = 'authenticated';
            window.__offlineSubmit = false;
            window.dispatchEvent(new Event('online'));
          }, { token: acctB.token, account_no: acctB.account_no, username: acctB.username });
          const swStatus = await waitStatus(sw.page, '无法确认影子状态');
          await sw.page.waitForFunction(() => JSON.parse(localStorage.getItem('nightshift-daily-queue-v1') || '[]').length === 0, { timeout: 15000 });
          const db = await sqlOne(`SELECT s.submission_id::text AS sid, s.status,
            (SELECT count(*)::int FROM public.public_ghosts g WHERE g.source_submission_id=s.submission_id) AS ghosts
            FROM public.submissions s WHERE s.challenge_id=$1 AND s.player_key=$2 ORDER BY s.id DESC LIMIT 1`, [cid, swPlayer]);
          const swCalls = await callNames(sw.page);
          check(`${tag} 账号切换重试：回退旧接口提交成绩、不公开影子并提示无法确认状态`,
            beforeSwitch.n === 0 && db && db.status === 'accepted' && db.ghosts === 0 &&
            swStatus.includes('无法确认影子状态') && swCalls.includes('submit_result'),
            { beforeSwitch: beforeSwitch.n, db, status: swStatus, calls: swCalls });
        } finally { await sw.ctx.close(); }
      }

      // 6) 接收者未登录：有效链接主动开赛看到影子；不覆盖个人最佳/存档；每日正常提交
      shared.text = copiedText;
      await runRecipientFlow(vi, shared, fx);

      // 5) 退出登录 -> 重新登录 -> 查询并撤销
      if (await s.page.evaluate(() => document.getElementById('daily').open)) await s.page.locator('#dailyClose').click();
      const oldToken = await uiLogout(s.page);
      const oldResolve = oldToken ? await rpcNode('resolve_session', { p_token: oldToken }, 'anon') : 'NO_TOKEN';
      await uiLogin(s.page, acct);
      const newToken = await s.page.evaluate(() => JSON.parse(localStorage.getItem('nightshift-account-session') || 'null')?.token || null);
      await openDailyManual(s.page);
      await s.page.locator('#dailyGhostManage').click();
      await s.page.waitForFunction(() => document.querySelectorAll('#dailyGhostList > div').length >= 1, { timeout: 15000 });
      const manageAgain = await s.page.evaluate(() => document.querySelector('#dailyGhostList > div')?.textContent || '');
      await s.page.locator('#dailyGhostList > div button').nth(1).click(); // 撤销
      await s.page.waitForFunction(() => document.querySelectorAll('#dailyGhostList > div').length === 0, { timeout: 15000 });
      const revokedRow = await sqlOne('SELECT revoked_at IS NOT NULL AS revoked FROM public.public_ghosts WHERE ghost_ref=$1', [shared.ref]);
      const publicAfterRevoke = await rpcNode('get_public_ghost', { p_ref: shared.ref }, 'anon');
      const listAfter = await rpcNode('list_my_public_ghosts', { p_session_token: newToken, p_offset: 0 }, 'anon');
      await s.page.screenshot({ path: path.join(SHOTS, `${vi}-${vp.key}-revoked.png`) });
      check(`${tag} 退出登录撤销旧会话、重新登录后查询并撤销影子，撤销后列表/公开读取失效`,
        oldResolve === null && newToken && newToken !== oldToken && manageAgain.includes('影子') &&
        revokedRow.revoked === true && publicAfterRevoke.valid === false && listAfter.valid === true &&
        !listAfter.items.some(it => it.ref === shared.ref),
        { oldSessionResolved: oldResolve, reloginNewToken: !!newToken && newToken !== oldToken, revoked: revokedRow.revoked, publicValid: publicAfterRevoke.valid, listCount: listAfter.items.length });

      await s.ctx.close();
    } catch (e) {
      check(`${tag} 主流程异常`, false, { error: e.message, stack: (e.stack || '').split('\n').slice(1, 4) });
      try { await s.ctx.close(); } catch (_) {}
      shared.text = shared.text || '';
    } finally {
      try { await s.ctx.close(); } catch (_) {}
    }

    // ============ 旧分享 / 好友目标 / 普通计时（每视口） ============
    await runRegressionFlow(vi);

  }

  // 链接异常矩阵：三个视口并行执行（各自隔离上下文/页面，仍只连接同一隔离库）
  await Promise.all(VIEWPORTS.map((_, vi) => runInvalidLinks(vi, fx)));

  // 额外：PC 视口登录态接收者也验证有效链接（覆盖登录态接收）
  {
    const vi = 2, vp = VIEWPORTS[vi];
    const acct = acctA[vi];
    // 此时 acctA[2] 的影子已撤销，使用 playable 夹具接收。
    const s = await newPage(vi, { playerKey: `PG_UI_2_LOGGED_RECV`, session: { token: acct.token, expires_at: '2030-01-01T00:00:00.000Z' }, profile: { account_no: acct.account_no, username: acct.username } });
    try {
      const u = new URL(BASE_URL); u.search = `?sharecode=${SHARECODE}&ghost=${fx.playable.ref}`;
      await s.page.goto(u.href, { waitUntil: 'domcontentloaded' });
      await s.page.waitForFunction(() => document.getElementById('daily')?.open, { timeout: 20000 });
      await waitDailyLoaded(s.page, true);
      const st = await s.page.evaluate(() => ({ state: document.getElementById('dailyGhostState').textContent, startHidden: document.getElementById('dailyStart').hidden, calls: window.__calls.slice() }));
      check(`${vp.name} 登录态接收者打开有效夹具影子：显示影子且不自动领证开赛`,
        st.state.includes('公开影子') && !st.startHidden && !st.calls.includes('claim_entry') && !st.calls.includes('submit_result_with_ghost'),
        st);
    } catch (e) { check(`${vp.name} 登录态接收者异常`, false, { error: e.message }); }
    finally { await s.ctx.close(); }
  }

  env.passed = results.filter(x => x.ok).length; env.total = results.length; env.elapsedMs = Date.now() - t0;
  env.failed = results.filter(x => !x.ok).map(x => x.item);
  console.log(`\n${env.passed}/${env.total} checks passed in ${Math.round(env.elapsedMs / 1000)}s`);
  if (env.passed !== env.total) process.exitCode = 1;
})().catch(async e => {
  console.error('FATAL', e && e.stack || e);
  env.fatal = String(e && e.message || e);
  env.passed = results.filter(x => x.ok).length; env.total = results.length;
  process.exitCode = 1;
}).finally(async () => {
  try { if (browser) await browser.close(); } catch (_) {}
  fs.mkdirSync(OUTDIR, { recursive: true });
  fs.writeFileSync(OUT, JSON.stringify({ env, results, timestamp: new Date().toISOString() }, null, 2));
  ensureStopped();
  try { fs.rmSync(DATA, { recursive: true, force: true }); } catch (_) {}
});

// ---------- 接收者流程 ----------
async function runRecipientFlow(vi, shared, fx) {
  const vp = VIEWPORTS[vi], cid = CID;
  const tag = vp.name;
  const recKey = `PG_REC_${vi}_PLAYER_0001`;
  const s = await newPage(vi, { playerKey: recKey });
  try {
    // 先跑一次每日同规则 v1 合成单圈建立个人最佳（不含公开影子、不提交成绩）
    await s.page.goto(BASE_URL, { waitUntil: 'domcontentloaded' });
    await waitReady(s.page);
    await s.page.evaluate(() => {
      window.OD.previewChallenge('R1-0000001', 'clear');
      if (!window.OD.startChallenge('R1-0000001', 'clear', 'seed-pb', () => {})) throw new Error('seed start failed');
    });
    await s.page.waitForFunction(() => ['count', 'race'].includes(window.__probe().phase), { timeout: 15000 });
    await s.page.evaluate(() => window.runLap());
    await s.page.waitForFunction(() => window.__probe().phase === 'finish', { timeout: 10000 });
    await s.page.waitForTimeout(150);
    const pbKeys = await s.page.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('nightshift-trial-v')).sort());
    const pbSnap = await s.page.evaluate(keys => Object.fromEntries(keys.map(k => [k, localStorage.getItem(k)])), pbKeys);
    const pbProbe = await s.page.evaluate(() => window.__probe());
    const saveKeysBefore = await s.page.evaluate(() => Object.keys(localStorage).filter(k => /^nightshift-(career|garage|maps|cup|record)/.test(k)).sort().map(k => [k, localStorage.getItem(k)]));
    // 打开分享影子链接
    const url = new URL(BASE_URL); url.search = `?sharecode=${SHARECODE}&ghost=${shared.ref}`;
    await s.page.goto(url.href, { waitUntil: 'domcontentloaded' });
    await s.page.waitForFunction(() => document.getElementById('daily')?.open, { timeout: 20000 });
    await waitDailyLoaded(s.page, true);
    const open = await s.page.evaluate(() => ({
      state: document.getElementById('dailyGhostState').textContent,
      startHidden: document.getElementById('dailyStart').hidden,
      consentHidden: document.getElementById('dailyGhostConsentWrap').hidden,
      manageHidden: document.getElementById('dailyGhostManage').hidden,
      calls: window.__calls.slice(),
      probe: window.__probe(),
      fileUrl: location.href,
    }));
    check(`${tag} 未登录接收有效影子链接：显示影子、隐藏同意/管理，不自动领证或开赛`,
      open.state.includes('公开影子') && !open.startHidden && open.consentHidden && open.manageHidden &&
      !open.calls.includes('claim_entry') && !open.calls.includes('submit_result_with_ghost') &&
      open.probe.phase === 'home' && open.probe.previewCode === 'R1-0000001',
      { state: open.state, startHidden: open.startHidden, consentHidden: open.consentHidden, manageHidden: open.manageHidden, calls: safeCallSummary(open.calls), phase: open.probe.phase });
    await s.page.screenshot({ path: path.join(SHOTS, `${vi}-${vp.key}-recipient-ghost.png`) });
    // 主动点击开始：真实 claim_entry 并带影子开赛
    await s.page.locator('#dailyStart').click();
    await s.page.waitForFunction(() => ['count', 'race'].includes(window.__probe().phase), { timeout: 15000 });
    await s.page.waitForTimeout(250);
    const startedProbe = await s.page.evaluate(() => window.__probe());
    const startedCalls = await callNames(s.page);
    const startCounts = await sqlOne(`SELECT count(*)::int AS n FROM public.entries e JOIN public.challenges c ON c.id=e.challenge_id
      WHERE e.challenge_id=$1 AND e.player_key=$2 AND e.consumed_at IS NULL`, [cid, recKey]);
    // 个人最佳 & 存档未被影子覆盖
    const pbAfterStart = await s.page.evaluate(keys => ({
      keys: Object.keys(localStorage).filter(k => k.startsWith('nightshift-trial-v')).sort(),
      vals: Object.fromEntries(keys.map(k => [k, localStorage.getItem(k)])),
      saves: Object.keys(localStorage).filter(k => /^nightshift-(career|garage|maps|cup|record)/.test(k)).sort().map(k => [k, localStorage.getItem(k)]),
      probe: window.__probe(),
    }), pbKeys);
    const pbPreserved = JSON.stringify(pbAfterStart.keys) === JSON.stringify(pbKeys) &&
      pbKeys.every(k => pbAfterStart.vals[k] === pbSnap[k]) &&
      JSON.stringify(pbAfterStart.saves) === JSON.stringify(saveKeysBefore || []);
    check(`${tag} 接收者主动开赛：加载公开影子绘制、个人最佳/存档保持不变、不覆盖为对方成绩`,
      startedProbe.publicGhost && startedProbe.publicGhost.time === shared.time_ms / 1000 &&
      startedProbe.publicGhost.samplesCount === fx.playableLength &&
      startedProbe.sampledGhost && pbProbe.trialBest &&
      Math.abs(pbAfterStart.probe.trialBest.time - pbProbe.trialBest.time) < 1e-9 &&
      startedCalls.includes('claim_entry') && startCounts.n === 1 && pbPreserved,
      { publicGhost: startedProbe.publicGhost, sampled: !!startedProbe.sampledGhost, ownBestTime: pbProbe.trialBest && pbProbe.trialBest.time, trialBestAfter: pbAfterStart.probe.trialBest, pbPreserved, entryUnconsumed: startCounts.n });
    // 完成本圈：普通每日成绩提交，无授权不通新接口、不新增个人影子、排名只看自己的成绩
    const fp = await s.page.evaluate(() => window.__probe());
    const finishPhase = await s.page.evaluate(() => window.runLap());
    const recStatus = await waitStatus(s.page, '提交成功|成绩已提交');
    await s.page.waitForTimeout(250);
    const recCalls = await callNames(s.page);
    const recDb = await sqlOne(`SELECT s.submission_id::text AS sid, s.time_ms, s.status,
      (SELECT count(*)::int FROM public.public_ghosts g WHERE g.source_submission_id=s.submission_id) AS ghosts
      FROM public.submissions s WHERE s.challenge_id=$1 AND s.player_key=$2 ORDER BY s.id DESC LIMIT 1`, [cid, recKey]);
    const ghostStillValid = await rpcNode('get_public_ghost', { p_ref: shared.ref }, 'anon');
    check(`${tag} 接收者完成每日挑战：使用旧提交流程、成绩入榜但不自动公开影子，原分享影子仍只读可用`,
      finishPhase === 'finish' && fp.publicGhost && /提交成功|成绩已提交/.test(recStatus) &&
      recCalls.includes('submit_result') && !recCalls.includes('submit_result_with_ghost') &&
      recDb && recDb.status === 'accepted' && recDb.ghosts === 0 && ghostStillValid.valid === true,
      { status: recStatus, calls: safeCallSummary(recCalls), recSub: recDb, ghostValid: ghostStillValid.valid });
  } catch (e) {
    check(`${tag} 接收者流程异常`, false, { error: e.message, stack: (e.stack || '').split('\n').slice(1, 4) });
  } finally { await s.ctx.close(); }

  // 物理 A/B：同条件无影子 vs 有影子，完赛时间/物理状态一致（不参与碰撞/尾流/排名）
  const ab = await newPage(vi, { playerKey: `PG_AB_${vi}_PLAYER_0001` });
  try {
    await ab.page.goto(BASE_URL, { waitUntil: 'domcontentloaded' }); await waitReady(ab.page);
    const runOnce = async (ghost) => {
      await ab.page.evaluate(({ ghost }) => {
        window.__testHome();
        window.OD.previewChallenge('R1-0000001', 'clear');
        const ok = window.OD.startChallenge('R1-0000001', 'clear', 'ab-' + Math.random(), () => {}, ghost);
        if (!ok) throw new Error('startChallenge failed');
      }, { ghost });
      await ab.page.waitForFunction(() => ['count', 'race'].includes(window.__probe().phase), { timeout: 10000 });
      await ab.page.evaluate(() => window.runLap());
      await ab.page.waitForFunction(() => window.__probe().phase === 'finish', { timeout: 10000 });
      const pr = await ab.page.evaluate(() => window.__probe());
      await ab.page.evaluate(() => window.__testHome());
      return { finish: pr.hero.finish, hero: pr.hero, drive: pr.drive, elapsed: pr.elapsed };
    };
    const plain = await runOnce(null);
    const ghostData = await (async () => {
      const g = await rpcNode('get_public_ghost', { p_ref: fx.playable.ref }, 'anon');
      return { time_ms: g.time_ms, samples: g.samples, ref: g.ref };
    })();
    const withGhost = await runOnce(ghostData);
    const samePhysics = Math.abs(plain.finish - withGhost.finish) < 1e-9 &&
      JSON.stringify(plain.drive) === JSON.stringify(withGhost.drive) &&
      Math.abs(plain.hero.d - withGhost.hero.d) < 1e-9 && Math.abs(plain.hero.v - withGhost.hero.v) < 1e-9;
    check(`${tag} 公开影子不参与物理：同条件无/有影子完赛时间、位置速度、碰撞/漂移状态完全一致`,
      samePhysics && plain.finish > 0,
      { plainFinish: plain.finish, withGhostFinish: withGhost.finish, driveEqual: JSON.stringify(plain.drive) === JSON.stringify(withGhost.drive), hero: withGhost.hero });
  } catch (e) {
    check(`${tag} 物理 A/B 异常`, false, { error: e.message });
  } finally { await ab.ctx.close(); }
}

// ---------- 回归流程：普通计时、旧分享、好友目标 ----------
async function runRegressionFlow(vi) {
  const vp = VIEWPORTS[vi], tag = vp.name, cid = CID;
  const s = await newPage(vi, { playerKey: `PG_REG_${vi}_PLAYER_0001` });
  try {
    await s.page.goto(BASE_URL, { waitUntil: 'domcontentloaded' }); await waitReady(s.page);
    // 普通计时入口
    await s.page.locator('#trial').click();
    await s.page.waitForFunction(() => ['count', 'race'].includes(window.__probe().phase), { timeout: 15000 });
    const tProbe = await s.page.evaluate(() => window.__probe());
    await s.page.locator('#pause').click();
    await s.page.waitForFunction(() => document.getElementById('panel').open, { timeout: 10000 });
    await s.page.locator('#exit').click();
    await s.page.waitForFunction(() => window.__probe().phase === 'home', { timeout: 10000 });
    check(`${tag} 普通单圈计时入口仍可进入并退出返回首页`, tProbe.phase === 'count' || tProbe.phase === 'race', { phase: tProbe.phase });

    // 旧分享：面板分享挑战
    await openDailyManual(s.page);
    await setClipboardFail(s.page, false);
    await s.page.locator('#dailyShare').click();
    await s.page.waitForFunction(() => window.__clipboard.writes.length >= 1, { timeout: 10000 });
    const oldShareText = (await getClipboard(s.page)).at(-1);
    const oldShare = safeUrlParams(oldShareText);
    check(`${tag} 旧「分享挑战」仍可用：仅 sharecode/share，无 ghost/target`,
      oldShare.keys.join(',') === 'share,sharecode' && oldShare.params.share === `${cid}.1` && oldShare.params.sharecode === SHARECODE && !oldShareText.includes('ghost=') && !oldShareText.includes('target='),
      { keys: oldShare.keys, url: oldShare.url });
    // 打开旧分享链接
    await s.page.goto(oldShare.url, { waitUntil: 'domcontentloaded' });
    await s.page.waitForFunction(() => document.getElementById('daily')?.open, { timeout: 20000 });
    await waitDailyLoaded(s.page);
    const oldOpen = await s.page.evaluate(() => ({ shareState: document.getElementById('dailyShareState').textContent, startHidden: document.getElementById('dailyStart').hidden, calls: window.__calls.slice() }));
    check(`${tag} 打开旧分享链接自动进入当前赛题且不调用公开影子读取`,
      /仍可参与/.test(oldOpen.shareState) && !oldOpen.startHidden && !oldOpen.calls.includes('get_public_ghost'), { shareState: oldOpen.shareState, startHidden: oldOpen.startHidden, calls: safeCallSummary(oldOpen.calls) });

    // 好友目标：点击榜单行「目标」-> 分享榜单目标 -> 打开目标链接
    if (await s.page.evaluate(() => document.getElementById('daily').open)) await s.page.locator('#dailyClose').click();
    await s.page.goto(BASE_URL, { waitUntil: 'domcontentloaded' }); await waitReady(s.page);
    await openDailyManual(s.page);
    await s.page.waitForFunction(() => document.querySelectorAll('#dailyList .row').length >= 1, { timeout: 15000 });
    await s.page.locator('#dailyList .row button').first().click();
    await s.page.waitForFunction(() => !document.getElementById('dailyTargetShare').hidden, { timeout: 15000 });
    await s.page.locator('#dailyTargetShare').click();
    await s.page.waitForFunction(() => window.__clipboard.writes.length >= 1, { timeout: 10000 });
    const targetText = (await getClipboard(s.page)).at(-1);
    const targetUrl = safeUrlParams(targetText);
    const targetOk = targetUrl.keys.join(',') === 'share,sharecode,target' && /^[0-9a-f]{32}$/.test(targetUrl.params.target || '') && targetUrl.params.share === `${cid}.1`;
    if (targetOk) {
      await s.page.goto(targetUrl.url, { waitUntil: 'domcontentloaded' });
      await s.page.waitForFunction(() => document.getElementById('daily')?.open, { timeout: 20000 });
      await s.page.waitForFunction(() => (document.getElementById('dailyTargetState')?.textContent || '').includes('榜单目标') || (document.getElementById('dailyTargetState')?.textContent || '').includes('目标'), { timeout: 20000 });
      const tState = await s.page.evaluate(() => ({ state: document.getElementById('dailyTargetState').textContent, startHidden: document.getElementById('dailyStart').hidden, calls: window.__calls.slice() }));
      check(`${tag} 好友目标仍可用：榜单行生成目标链接并打开，不自动领证`,
        targetOk && /榜单目标/.test(tState.state) && !tState.startHidden && !tState.calls.includes('claim_entry'),
        { keys: targetUrl.keys, state: tState.state, startHidden: tState.startHidden });
    } else {
      check(`${tag} 好友目标仍可用：榜单行生成目标链接并打开，不自动领证`, false, { keys: targetUrl.keys, url: targetUrl.url });
    }
  } catch (e) {
    check(`${tag} 回归流程异常`, false, { error: e.message, stack: (e.stack || '').split('\n').slice(1, 4) });
  } finally { await s.ctx.close(); }
}

// ---------- 异常链接矩阵 ----------
async function runInvalidLinks(vi, fx) {
  const vp = VIEWPORTS[vi], tag = vp.name, cid = CID;
  const s = await newPage(vi, { playerKey: `PG_BAD_${vi}_PLAYER_0001` });
  try {
    const cases = [
      ['无效格式', `?sharecode=${SHARECODE}&ghost=bad`],
      ['重复 ghost 参数', `?sharecode=${SHARECODE}&ghost=${fx.playable.ref}&ghost=${fx.playable.ref}`],
      ['混合 share 参数', `?sharecode=${SHARECODE}&ghost=${fx.playable.ref}&share=${cid}.1`],
      ['不存在引用', `?sharecode=${SHARECODE}&ghost=${'0'.repeat(32)}`],
      ['已过期影子', `?sharecode=${SHARECODE}&ghost=${fx.expired.ref}`],
      ['已撤销影子', `?sharecode=${SHARECODE}&ghost=${fx.revoked.ref}`],
      ['服务端损坏轨迹', `?sharecode=${SHARECODE}&ghost=${fx.corruptServer.ref}`],
      ['客户端损坏轨迹', `?sharecode=${SHARECODE}&ghost=${fx.clientCorrupt.ref}`],
      ['其他赛题不匹配', `?sharecode=${SHARECODE}&ghost=${fx.mismatch.ref}`],
    ];
    await s.page.goto('https://game.invalid/?sharecode=' + SHARECODE, { waitUntil: 'domcontentloaded' });
    await waitReady(s.page);
    for (const [label, search] of cases) {
      await s.page.evaluate(({ corrupt, ref }) => {
        if (corrupt) localStorage.setItem('_pgCorruptRef', ref); else localStorage.removeItem('_pgCorruptRef');
      }, { corrupt: label === '客户端损坏轨迹', ref: fx.clientCorrupt.ref });
      await s.page.goto('https://game.invalid/' + search, { waitUntil: 'domcontentloaded' });
      await s.page.waitForFunction(() => document.getElementById('daily')?.open, { timeout: 20000 });
      await waitDailyLoaded(s.page, true);
      const st = await s.page.evaluate(() => ({
        state: document.getElementById('dailyGhostState').textContent,
        startHidden: document.getElementById('dailyStart').hidden,
        calls: window.__calls.slice(),
        probe: window.__probe(),
      }));
      check(`${tag} 异常链接「${label}」：明确不可用、隐藏开赛、不自动领证/替换赛题`,
        !st.state.includes('公开影子 ') && st.startHidden && !st.calls.includes('claim_entry') && !st.calls.includes('submit_result') && !st.calls.includes('submit_result_with_ghost') &&
        st.probe.phase === 'home' && st.probe.previewCode === 'R1-0000001',
        { state: st.state, startHidden: st.startHidden, calls: safeCallSummary(st.calls), previewCode: st.probe.previewCode });
    }
    // 真实夹具有效（对照）：客户端未损坏时同一夹具可显示并开赛
    await s.page.evaluate(() => localStorage.removeItem('_pgCorruptRef'));
    await s.page.goto('https://game.invalid/?sharecode=' + SHARECODE + '&ghost=' + fx.playable.ref, { waitUntil: 'domcontentloaded' });
    await s.page.waitForFunction(() => document.getElementById('daily')?.open, { timeout: 20000 });
    await waitDailyLoaded(s.page, true);
    const valid = await s.page.evaluate(() => ({ state: document.getElementById('dailyGhostState').textContent, startHidden: document.getElementById('dailyStart').hidden, calls: window.__calls.slice() }));
    check(`${tag} 有效夹具影子对照：可显示且等待主动开赛（不自动 claim）`,
      valid.state.includes('公开影子') && !valid.startHidden && !valid.calls.includes('claim_entry'),
      { state: valid.state, startHidden: valid.startHidden });
  } catch (e) {
    check(`${tag} 异常链接矩阵异常`, false, { error: e.message, stack: (e.stack || '').split('\n').slice(1, 4) });
  } finally { await s.ctx.close(); }
}
