// 好友目标首期：隔离 PostgreSQL + 隔离 SDK/数据的浏览器完整流程验证。
// 运行：NODE_PATH="$(npm root -g)" node tests/friend-target-browser.cjs
// 环境：桌面 Chrome（Playwright channel=chrome）+ 移动视口模拟（非实体手机实测）；
// 数据：本机回环临时 PostgreSQL 18.4（/tmp/od-friend-pg-browser-20261224:55436）与合成数据。
// 不访问生产云服务、不写线上库、不构建/提交/推送/部署。
'use strict';
const assert = require('assert').strict;
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { chromium } = require('playwright');
let pg;
try { pg = require('/tmp/od-friend-pg-test/node_modules/pg'); } catch (_) { pg = require('pg'); }
const { Client } = pg;

const ROOT = path.join(__dirname, '..');
const DB_DIR = path.join(ROOT, 'docs/superpowers/database');
const HTML = fs.readFileSync(path.join(ROOT, 'overdrive.html'), 'utf8');
const BIN = fs.existsSync('/tmp/od-friend-pg-test/node_modules/@embedded-postgres/darwin-x64/native/bin/postgres')
  ? '/tmp/od-friend-pg-test/node_modules/@embedded-postgres/darwin-x64/native/bin'
  : '/tmp/od-pg-test/node_modules/@embedded-postgres/darwin-x64/native/bin';
const DATA = '/tmp/od-friend-pg-browser-20261224';
const LOG = path.join(DATA, 'server.log');
const HOST = '127.0.0.1';
const PORT = 55436;
const OUTDIR = path.join(ROOT, 'docs/superpowers/evidence/friend-target');
const OUT = path.join(OUTDIR, 'browser-verification.json');
const SHOTS = path.join(OUTDIR, 'shots');
fs.mkdirSync(SHOTS, { recursive: true });

const PLAYER = 'FTUI_PLAYER_ME_00004';
const SECRET_TOKEN = 'SYNTH-TOKEN-SECRET-10007';
const BASE_QUERY = 'sharecode=QRQW5M6N5G&code=SECRET_CODE&access_token=SECRET_TOKEN&player_key=SECRET_PLAYER#frag';
const VIEWPORTS = [
  { name: '竖屏402x776', w: 402, h: 776, touch: true },
  { name: '横屏776x402', w: 776, h: 402, touch: true },
  { name: 'PC1280x800', w: 1280, h: 800, touch: false },
];
const results = [];
function add(item, ok, detail, evidence = 'browser') {
  results.push({ item, ok: !!ok, detail: typeof detail === 'string' ? detail : JSON.stringify(detail), evidence });
  console.log((ok ? 'OK   ' : 'FAIL ') + item + (ok ? '' : ' :: ' + JSON.stringify(detail).slice(0, 420)));
}
const round = (n, d = 1) => +Number(n).toFixed(d);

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
function cfg() { return { host: HOST, port: PORT, user: 'postgres', database: 'postgres' }; }
async function withClient(fn) { const c = new Client(cfg()); await c.connect(); try { return await fn(c); } finally { await c.end(); } }
async function execRpc(role, sql, params = [], write = true) {
  return withClient(async c => {
    await c.query('BEGIN');
    await c.query(`SET LOCAL ROLE ${role === 'authenticated' ? 'authenticated' : 'anon'}`);
    try { const r = await c.query(sql, params); await c.query('COMMIT'); return r.rows[0] ? r.rows[0].r : null; }
    catch (e) { await c.query('ROLLBACK').catch(() => {}); throw e; }
  });
}
async function execSql(sql, params = []) { return withClient(async c => (await c.query(sql, params))); }
const RPC_MAP = {
  current_challenge: 'SELECT public.current_challenge() AS r',
  create_friend_target: 'SELECT public.create_friend_target($1::bigint,$2::bigint) AS r',
  get_friend_target: 'SELECT public.get_friend_target($1::text) AS r',
  my_rank: 'SELECT public.my_rank($1::bigint,$2::text) AS r',
  claim_entry: 'SELECT public.claim_entry($1::bigint,$2::text) AS r',
};
async function rpcBridge(role, name, params = {}) {
  const sql = RPC_MAP[name];
  if (!sql) return { data: null, error: null };
  let args = [];
  if (name === 'create_friend_target') args = [params.p_best_id, params.p_challenge_id];
  else if (name === 'get_friend_target') args = [params.p_target_ref];
  else if (name === 'my_rank') args = [params.p_challenge_id, params.p_player_key];
  else if (name === 'claim_entry') args = [params.p_challenge_id, params.p_player_key];
  try { return { data: await execRpc(role, sql, args), error: null }; }
  catch (e) { console.error('RPC_BRIDGE_ERR', name, e.message); return { data: null, error: { message: e.message, code: e.code } }; }
}
async function restBridge(role, req) {
  if (req.table !== 'daily_best') return { data: [], error: null };
  try {
    const cid = req.filters && req.filters.challenge_id;
    const r = await withClient(async c => {
      await c.query('BEGIN'); await c.query(`SET LOCAL ROLE ${role === 'authenticated' ? 'authenticated' : 'anon'}`);
      const q = await c.query('SELECT id, player_key, time_ms, updated_at FROM public.daily_best WHERE challenge_id=$1 ORDER BY time_ms ASC, updated_at ASC LIMIT 10', [cid]);
      await c.query('COMMIT'); return q.rows;
    });
    return { data: r.map(x => ({ id: Number(x.id), player_key: x.player_key, time_ms: Number(x.time_ms), updated_at: new Date(x.updated_at).toISOString() })), error: null };
  } catch (e) { return { data: null, error: { message: e.message } }; }
}

function fakeSdk() {
  window.__ftCalls = [];
  window.__shareCalls = []; window.__copied = [];
  Object.defineProperty(navigator, 'share', { configurable: true, writable: true, value: undefined });
  Object.defineProperty(navigator, 'clipboard', { configurable: true, writable: true, value: { writeText: async t => { window.__copied.push(t); } } });
  const rpc = async (name, params) => {
    window.__ftCalls.push({ name, params: params || {} });
    const d = window.__ftDelay;
    if (d && name === 'create_friend_target' && params && params.p_best_id === d.bestId) await new Promise(r => setTimeout(r, d.ms));
    if (window.__ftFailRpc && (window.__ftFailRpc === name || (Array.isArray(window.__ftFailRpc) && window.__ftFailRpc.includes(name)))) {
      return { data: null, error: { message: 'simulated cloud unavailable' } };
    }
    if (name === 'resolve_session') return { data: params && params.p_token === window.__ftToken ? 'uid-synth' : null, error: null };
    if (name === 'account_login_identity') return { data: null, error: { message: 'not in test' } };
    if (name === 'save_download') return { data: { status: 'EMPTY' }, error: null };
    try { return await window.__ftRpc({ role: window.__ftRole || 'anon', name, params: params || {} }); } catch (e) { window.__ftErr = String((e && e.stack) || e); throw e; }
  };
  const database = {
    rpc,
    from(table) {
      const st = { table, filters: {}, orders: [], limit: 10 };
      const b = {
        select() { return b; },
        eq(k, v) { st.filters[k] = v; return b; },
        order(k, o) { st.orders.push([k, o && o.ascending]); return b; },
        limit(n) { st.limit = n; return window.__ftRest({ role: window.__ftRole || 'anon', ...st }); },
      };
      return b;
    },
  };
  window.WorkBuddyCloud = { createWorkBuddyCloud: () => ({ database }) };
}

function wrapHtml(prepend) {
  let html = HTML;
  if (prepend) html = html.replace('<head>', '<head><script>' + prepend + '</script>');
  return html;
}
async function newAppPage(ctx, role, opts = {}) {
  const page = await ctx.newPage();
  page.setDefaultTimeout(15000);
  const errs = [];
  page.on('pageerror', e => errs.push(e.message));
  await page.exposeFunction('__ftRpc', p => rpcBridge(p.role, p.name, p.params));
  await page.exposeFunction('__ftRest', p => restBridge(p.role, p));
  const body = wrapHtml(opts.prepend);
  await page.route('**/*', route => {
    const u = new URL(route.request().url());
    if (u.hostname === 'game.invalid') return route.fulfill({ contentType: 'text/html', body });
    if (u.hostname === 'cdn.jsdelivr.net') {
      if (opts.sdkFail) return route.abort();
      return route.fulfill({ contentType: 'text/javascript', body: '(' + fakeSdk.toString() + ')()' });
    }
    return route.abort();
  });
  return { page, errs };
}
const url = (q = '') => 'https://game.invalid/?' + (q ? q : BASE_QUERY);

async function waitDailyOpen(page, timeout = 15000) {
  try {
    await page.waitForFunction(() => {
      const d = document.getElementById('daily');
      if (!d || !d.open) return false;
      const ts = document.getElementById('dailyTargetState')?.textContent || '';
      const meta = document.getElementById('dailyMeta')?.textContent || '';
      const listReady = document.querySelectorAll('#dailyList .row').length > 0 || /还没有成绩/.test(document.getElementById('dailyList')?.textContent || '');
      return meta && meta !== '正在获取今日赛道…' && meta !== '正在连接…' && (!!ts || listReady);
    }, { timeout });
  } catch (e) {
    const dbg = await page.evaluate(() => ({
      href: location.href, open: document.getElementById('daily')?.open,
      meta: document.getElementById('dailyMeta')?.textContent, ts: document.getElementById('dailyTargetState')?.textContent,
      list: document.getElementById('dailyList')?.textContent?.slice(0,200), shareState: document.getElementById('dailyShareState')?.textContent,
      calls: (window.__ftCalls||[]).map(c=>c.name), ftErr: window.__ftErr || null, body: document.body?.innerText.slice(0,300),
    })).catch(err => ({ evalErr: err.message }));
    console.error('WAIT_DAILY_OPEN_FAIL', JSON.stringify(dbg));
    throw e;
  }
}

async function main() {
  const t0 = Date.now();
  freshCluster();
  // seed isolated DB
  const seed = await (async () => {
    return withClient(async c => {
      await c.query(`DO $$ BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon NOLOGIN; END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
      END $$`);
      for (const f of ['001_tables_and_rls.sql', '003_current_challenge.sql', '002_rpc_functions.sql', '009_friend_targets.sql']) {
        for (const s of splitSql(fs.readFileSync(path.join(DB_DIR, f), 'utf8'))) await c.query(s);
      }
      const addChallenge = async (map, date, climate = 'clear') => (await c.query(
        `INSERT INTO public.challenges(challenge_date,version,map_code,climate,difficulty,start_at,end_at)
         VALUES ($1::date,1,$2,$3,1,now()-interval '1 hour',now()+interval '3 hours') RETURNING id`, [date, map, climate])).rows[0].id;
      const otherCid = await addChallenge('R1-0000002', '2098-09-01');
      const cid = await addChallenge('R1-0000001', '2098-09-02');
      const mkPlayer = async (challengeId, key, timeMs, status = 'accepted', map = 'R1-0000001') => {
        const sub = crypto.randomUUID();
        await c.query(`INSERT INTO public.submissions(challenge_id,player_key,submission_id,time_ms,map_code,samples,status,reject_reason)
          VALUES ($1,$2,$3,$4,$5,'[]'::jsonb,$6,$7)`, [challengeId, key, sub, timeMs, map, status, status === 'rejected' ? 'SIMULATED_REJECT' : null]);
        const best = (await c.query(`INSERT INTO public.daily_best(challenge_id,player_key,time_ms,source_submission_id) VALUES ($1,$2,$3,$4) RETURNING id`, [challengeId, key, timeMs, sub])).rows[0].id;
        return { best: Number(best), sub };
      };
      const fast = await mkPlayer(cid, 'FTUI_PLAYER_FAST_0002', 45000);
      const me = await mkPlayer(cid, 'FTUI_PLAYER_ME_00004', 48000);
      const target = await mkPlayer(cid, 'FTUI_PLAYER_TARGET_01', 50000);
      const slow = await mkPlayer(cid, 'FTUI_PLAYER_SLOW_0003', 52000);
      const rejected = await mkPlayer(cid, 'FTUI_PLAYER_REJECTD_5', 56000, 'rejected');
      const expiredP = await mkPlayer(cid, 'FTUI_PLAYER_EXPIRED_6', 53000);
      const brokenP = await mkPlayer(cid, 'FTUI_PLAYER_BROKEN_07', 54000);
      const otherP = await mkPlayer(otherCid, 'FTUI_PLAYER_OTHER__8', 47000, 'accepted', 'R1-0000002');
      // 隐藏辅助玩家，避免干扰榜单显示（目标已创建后移除 daily_best；broken 再删 submissions）
      const createVia = async (bestId, challengeId) => (await c.query('SELECT public.create_friend_target($1,$2) AS r', [bestId, challengeId])).rows[0].r;
      const expiredT = await createVia(expiredP.best, cid);
      await c.query('UPDATE public.friend_targets SET expires_at=now()-interval \'1 minute\' WHERE target_ref=$1', [expiredT.ref]);
      const brokenT = await createVia(brokenP.best, cid);
      await c.query('DELETE FROM public.daily_best WHERE id IN ($1,$2)', [expiredP.best, brokenP.best]);
      await c.query('DELETE FROM public.submissions WHERE submission_id=$1', [brokenP.sub]);
      const otherT = await createVia(otherP.best, otherCid);
      await c.query('DELETE FROM public.daily_best WHERE id=$1', [otherP.best]);
      return { otherCid, cid, fast, me, target, slow, rejected, expiredRef: expiredT.ref, brokenRef: brokenT.ref, otherRef: otherT.ref };
    });
  })();
  console.log('seed', JSON.stringify({ cid: seed.cid, otherCid: seed.otherCid, expiredRef: seed.expiredRef, brokenRef: seed.brokenRef }));

  const browser = await chromium.launch({ channel: 'chrome' });
  const summary = {};
  try {
    for (const vp of VIEWPORTS) {
      for (const loggedIn of [false, true]) {
        const tag = `${vp.name}-${loggedIn ? '登录' : '未登录'}`;
        const ctx = await browser.newContext({
          viewport: { width: vp.w, height: vp.h }, hasTouch: vp.touch, isMobile: vp.touch,
          permissions: ['clipboard-read', 'clipboard-write'],
        });
        await ctx.addInitScript(({ playerKey, loggedIn, token }) => {
          localStorage.setItem('nightshift-daily-player', playerKey);
          if (loggedIn) {
            localStorage.setItem('nightshift-account-session', JSON.stringify({ token, expires_at: '2030-01-01T00:00:00.000Z' }));
            localStorage.setItem('nightshift-account-profile', JSON.stringify({ account_no: 10007, username: 'ft_verify' }));
          }
          window.__ftRole = loggedIn ? 'authenticated' : 'anon';
          window.__ftToken = token;
        }, { playerKey: PLAYER, loggedIn, token: SECRET_TOKEN });
        const role = loggedIn ? 'authenticated' : 'anon';
        const shot = path.join(SHOTS, `${tag.replace(/[^\w\u4e00-\u9fa5-]/g, '_')}-daily.png`);
        let ref50 = null, preparedText = null;
        const step = async (name, fn) => {
          try { const d = await fn(); add(`${tag} ${name}`, true, d); }
          catch (e) { add(`${tag} ${name}`, false, { error: e.message.split('\n')[0], stack: (e.stack || '').split('\n').slice(1, 3) }); }
        };

        // ===== A: 登录状态、榜单按钮布局、选择/分享/复制/手动回退 =====
        const a = await newAppPage(ctx, role);
        try {
          await a.page.goto(url(), { waitUntil: 'domcontentloaded' });
          await a.page.waitForFunction(() => { const b = document.getElementById('dailyButton'); return b && !b.hidden; }, { timeout: 20000 });
          await step('账号登录状态与界面一致', async () => {
            await a.page.locator('#accountButton').click();
            await a.page.waitForTimeout(350);
            const st = await a.page.evaluate(() => ({
              loggedInShown: !document.getElementById('accountLoggedIn').hidden,
              meta: document.getElementById('accountMeta').textContent,
              hasSession: !!localStorage.getItem('nightshift-account-session'),
            }));
            assert.equal(st.loggedInShown, loggedIn, JSON.stringify(st));
            assert.equal(st.hasSession, loggedIn);
            await a.page.locator('#accountClose').click();
            return st;
          });
          await step('榜单「目标」按钮布局与可点击性（竖屏/横屏/PC 无溢出/不遮挡）', async () => {
            await a.page.locator('#dailyButton').click();
            await waitDailyOpen(a.page);
            await a.page.waitForFunction(() => document.querySelectorAll('#dailyList .row').length === 5);
            const layout = await a.page.evaluate(() => {
              const dialog = document.getElementById('daily').getBoundingClientRect();
              const list = document.getElementById('dailyList');
              const listRect = list.getBoundingClientRect();
              const rows = [...list.querySelectorAll('.row')].map(row => {
                const btn = row.querySelector('button');
                row.scrollIntoView({ block: 'nearest', inline: 'nearest' });
                const rr = row.getBoundingClientRect();
                if (!btn) return { hasBtn: false, text: row.textContent };
                const br = btn.getBoundingClientRect();
                const time = row.querySelector('.t').getBoundingClientRect();
                const cx = br.left + br.width / 2, cy = br.top + br.height / 2;
                const hit = document.elementFromPoint(cx, cy);
                const cs = getComputedStyle(btn);
                return {
                  text: row.textContent, hasBtn: true,
                  rect: { x: +br.x.toFixed(1), y: +br.y.toFixed(1), w: +br.width.toFixed(1), h: +br.height.toFixed(1) },
                  row: { x: +rr.x.toFixed(1), w: +rr.width.toFixed(1) },
                  inRow: br.left >= rr.left - 1 && br.right <= rr.right + 1 && br.top >= rr.top - 1 && br.bottom <= rr.bottom + 1,
                  inList: br.left >= listRect.left - 1 && br.right <= listRect.right + 1,
                  inDialog: br.left >= dialog.left - 1 && br.right <= dialog.right + 1,
                  clickable: (hit === btn || btn.contains(hit)) && br.width >= 24 && br.height >= 24 && !btn.disabled,
                  timeNoOverlap: time.right <= br.left + 1,
                  hitText: hit ? hit.tagName + '#' + (hit.id || '') : null,
                };
              });
              const overflow = {
                listScroll: list.scrollWidth, listClient: list.clientWidth,
                dialogScroll: document.getElementById('daily').scrollWidth, dialogClient: document.getElementById('daily').clientWidth,
              };
              return { vw: innerWidth, rows, overflow };
            });
            await a.page.screenshot({ path: shot });
            assert.equal(layout.rows.length, 5, '榜单应显示 5 行');
            for (const r of layout.rows) {
              assert(r.hasBtn, '每行应有目标按钮: ' + r.text);
              assert(r.inRow && r.inList && r.inDialog, '按钮应位于行/列表/面板内: ' + JSON.stringify(r));
              assert(r.clickable, '按钮应可点击且不小于 24px: ' + JSON.stringify(r));
              assert(r.timeNoOverlap, '按钮不得遮挡用时文字: ' + JSON.stringify(r));
            }
            assert(layout.overflow.listScroll <= layout.overflow.listClient + 1, '榜单横向溢出: ' + JSON.stringify(layout.overflow));
            assert(layout.overflow.dialogScroll <= layout.overflow.dialogClient + 1, '面板横向溢出: ' + JSON.stringify(layout.overflow));
            return layout;
          });
          await step('连续选择不同目标：旧响应不覆盖新选择', async () => {
            const bestOfTime = { 45000: seed.fast.best, 50000: seed.target.best };
            await a.page.evaluate(id => { window.__ftDelay = { bestId: id, ms: 500 }; }, bestOfTime[45000]);
            const rowBtn = t => a.page.locator('#dailyList .row').filter({ hasText: t }).locator('button');
            await rowBtn('00:45.000').click();
            await a.page.waitForTimeout(40);
            await rowBtn('00:50.000').click();
            await a.page.waitForFunction(() => document.getElementById('dailyTargetState').textContent.includes('00:50.000 已准备好'), { timeout: 10000 });
            await a.page.waitForTimeout(700);
            const st = await a.page.evaluate(() => ({
              state: document.getElementById('dailyTargetState').textContent,
              shareVisible: !document.getElementById('dailyTargetShare').hidden,
              creates: window.__ftCalls.filter(c => c.name === 'create_friend_target').map(c => c.params.p_best_id),
            }));
            assert(st.state.includes('00:50.000 已准备好'), '较晚返回的旧响应覆盖了新选择: ' + JSON.stringify(st));
            assert(st.shareVisible, '分享按钮应可见');
            return st;
          });
          await step('拒绝源成绩的行：明确失败且不出现分享按钮', async () => {
            const rowBtn = t => a.page.locator('#dailyList .row').filter({ hasText: t }).locator('button');
            await a.page.evaluate(() => { window.__ftDelay = null; });
            await rowBtn('00:56.000').click();
            await a.page.waitForFunction(() => document.getElementById('dailyTargetState').textContent.includes('目标暂不可用'), { timeout: 10000 });
            const st = await a.page.evaluate(() => ({
              state: document.getElementById('dailyTargetState').textContent,
              shareHidden: document.getElementById('dailyTargetShare').hidden,
            }));
            assert(st.shareHidden, '失败时分享按钮应隐藏: ' + JSON.stringify(st));
            return st;
          });
          // 重新选择 00:50 目标
          await a.page.locator('#dailyList .row').filter({ hasText: '00:50.000' }).locator('button').click();
          await a.page.waitForFunction(() => document.getElementById('dailyTargetState').textContent.includes('00:50.000 已准备好'), { timeout: 10000 });
          await step('分享/复制/手动复制回退，链接与文本无敏感参数', async () => {
            // 1) 原生分享
            await a.page.evaluate(() => { navigator.share = async d => { window.__shareCalls.push(d); }; });
            await a.page.locator('#dailyTargetShare').click();
            await a.page.waitForFunction(() => document.getElementById('dailyShareState').textContent.includes('已分享榜单目标'), { timeout: 6000 });
            const share = await a.page.evaluate(() => ({ calls: window.__shareCalls, state: document.getElementById('dailyShareState').textContent }));
            assert(share.calls.length === 1 && share.calls[0].title === '超限环线 · 榜单目标', JSON.stringify(share));
            const text = share.calls[0].text;
            const m = text.match(/打开挑战：(\S+)/); assert(m, '分享文本应包含链接');
            const su = new URL(m[1]);
            const keys = [...su.searchParams.keys()].sort();
            assert.deepEqual(keys, ['share', 'sharecode', 'target'].sort(), '目标链接参数白名单: ' + keys);
            assert.equal(su.searchParams.get('sharecode'), 'QRQW5M6N5G');
            ref50 = su.searchParams.get('target');
            assert(/^[0-9a-f]{32}$/.test(ref50), '目标引用格式');
            assert(text.includes('榜单目标 00:50.000'), '文本含冻结时间');
            for (const secret of ['SECRET_CODE', 'SECRET_TOKEN', 'SECRET_PLAYER', SECRET_TOKEN]) assert(!text.includes(secret), '泄露敏感值: ' + secret);
            preparedText = text;
            // 2) 剪贴板回退
            await a.page.evaluate(() => { navigator.share = undefined; });
            await a.page.locator('#dailyTargetShare').click();
            await a.page.waitForFunction(() => document.getElementById('dailyShareState').textContent.includes('榜单目标已复制'), { timeout: 6000 });
            const copied = await a.page.evaluate(() => window.__copied);
            assert(copied.includes(text), '剪贴板文本与分享文本一致');
            // 3) 手动复制回退
            await a.page.evaluate(() => {
              navigator.share = async () => { throw new Error('share denied'); };
              navigator.clipboard.writeText = async () => { throw new Error('clipboard denied'); };
            });
            await a.page.locator('#dailyTargetShare').click();
            await a.page.waitForFunction(() => !document.getElementById('dailyShareText').hidden, { timeout: 6000 });
            const manual = await a.page.evaluate(() => ({
              state: document.getElementById('dailyShareState').textContent,
              value: document.getElementById('dailyShareText').value,
              active: document.activeElement && document.activeElement.id,
              selAll: document.getElementById('dailyShareText').selectionStart === 0 && document.getElementById('dailyShareText').selectionEnd === document.getElementById('dailyShareText').value.length,
            }));
            assert(manual.value === text && manual.active === 'dailyShareText' && manual.selAll, '手动复制文本/选中状态异常: ' + JSON.stringify(manual));
            assert(manual.state.includes('自动分享不可用'), manual.state);
            return { keys, ref: ref50, shareTitle: share.calls[0].title, manualState: manual.state };
          });
          await step('手动回退后恢复剪贴板分享：手动文本框收起', async () => {
            await a.page.evaluate(() => { navigator.share = undefined; navigator.clipboard.writeText = async t => { window.__copied.push(t); }; });
            await a.page.locator('#dailyTargetShare').click();
            await a.page.waitForFunction(() => document.getElementById('dailyShareState').textContent.includes('榜单目标已复制'), { timeout: 6000 });
            const st = await a.page.evaluate(() => ({ hidden: document.getElementById('dailyShareText').hidden, value: document.getElementById('dailyShareText').value, state: document.getElementById('dailyShareState').textContent }));
            assert(st.hidden, '复制成功后旧手动文本框应隐藏: ' + JSON.stringify(st));
            return st;
          });
          await step('切换目标后：旧手动文本框不残留', async () => {
            await a.page.evaluate(() => {
              navigator.share = async () => { throw new Error('share denied'); };
              navigator.clipboard.writeText = async () => { throw new Error('clipboard denied'); };
            });
            await a.page.locator('#dailyTargetShare').click();
            await a.page.waitForFunction(() => !document.getElementById('dailyShareText').hidden, { timeout: 6000 });
            await a.page.locator('#dailyList .row').filter({ hasText: '00:45.000' }).locator('button').click();
            await a.page.waitForFunction(() => document.getElementById('dailyTargetState').textContent.includes('00:45.000 已准备好'), { timeout: 10000 });
            const st = await a.page.evaluate(() => ({ hidden: document.getElementById('dailyShareText').hidden, value: document.getElementById('dailyShareText').value, state: document.getElementById('dailyTargetState').textContent }));
            assert(st.hidden && st.value === '', '切换新目标后旧手动文本框应隐藏清空: ' + JSON.stringify(st));
            return st;
          });
          await step('旧赛题分享链接（share=id.version）与旧分享按钮、开赛流程', async () => {
            const legacy = url(`sharecode=QRQW5M6N5G&share=${seed.cid}.1&code=SECRET_CODE&access_token=SECRET_TOKEN&player_key=SECRET_PLAYER#frag`);
            await a.page.goto(legacy, { waitUntil: 'domcontentloaded' });
            await waitDailyOpen(a.page);
            await a.page.waitForFunction(() => !document.getElementById('dailyStart').hidden, { timeout: 10000 });
            const st = await a.page.evaluate(() => ({
              meta: document.getElementById('dailyMeta').textContent,
              shareState: document.getElementById('dailyShareState').textContent,
              targetState: document.getElementById('dailyTargetState').textContent,
              getCalls: window.__ftCalls.filter(c => c.name === 'get_friend_target').length,
              startVis: !document.getElementById('dailyStart').hidden,
              shareVis: !document.getElementById('dailyShare').hidden,
            }));
            assert(st.startVis && st.shareVis, JSON.stringify(st));
            assert.equal(st.getCalls, 0, '旧链接不应调用 get_friend_target');
            assert.equal(st.targetState, '', '旧链接不应显示目标状态');
            assert(st.shareState.includes('仍可参与'), st.shareState);
            // 旧分享按钮：复制回退
            await a.page.evaluate(() => { navigator.share = undefined; window.__copied = []; navigator.clipboard.writeText = async t => { window.__copied.push(t); }; });
            await a.page.locator('#dailyShare').click();
            await a.page.waitForFunction(() => document.getElementById('dailyShareState').textContent.includes('分享文本已复制'), { timeout: 6000 });
            const oldShare = await a.page.evaluate(() => window.__copied[0]);
            assert(oldShare && oldShare.includes(`share=${seed.cid}.1`) && oldShare.includes('sharecode=QRQW5M6N5G'), '旧分享文本缺赛题/分享码');
            assert(!/target=/.test(oldShare), '旧分享不应带 target');
            for (const secret of ['SECRET_CODE', 'SECRET_TOKEN', 'SECRET_PLAYER', SECRET_TOKEN]) assert(!oldShare.includes(secret), '旧分享泄露敏感值: ' + secret);
            // 旧流程开始挑战
            await a.page.locator('#dailyStart').click();
            await a.page.waitForFunction(() => !document.getElementById('daily').open && document.getElementById('home').hidden, { timeout: 8000 });
            const calls = await a.page.evaluate(() => window.__ftCalls.filter(c => c.name === 'claim_entry').length);
            assert(calls >= 1, '旧流程应调用 claim_entry');
            return { meta: st.meta, oldShareLen: oldShare.length, claimCalls: calls };
          });
        } finally { await a.page.close().catch(() => {}); }

        // ===== B: 有效/过期/无效/不匹配/断链/错误 share 参数 + 离线/RPC 失败（每链接独立页面） =====
        const linkCases = [
          { key: '有效目标链接：自动打开、冻结时间/对比/有效期、开始挑战', q: `sharecode=QRQW5M6N5G&share=${seed.cid}.1&target=${ref50}&code=SECRET_CODE&access_token=SECRET_TOKEN`, ok: true },
          { key: '过期目标链接：明确失效、不可开赛', q: `sharecode=QRQW5M6N5G&share=${seed.cid}.1&target=${seed.expiredRef}`, type: 'expired' },
          { key: '非法格式目标参数：明确无效、不可开赛', q: `sharecode=QRQW5M6N5G&share=${seed.cid}.1&target=not-a-ref`, type: 'badref' },
          { key: '不存在目标引用：明确不可用、不可开赛', q: `sharecode=QRQW5M6N5G&share=${seed.cid}.1&target=${'f'.repeat(32)}`, type: 'unknown' },
          { key: '不匹配目标（其他赛题）：不切换赛题、不可开赛', q: `sharecode=QRQW5M6N5G&share=${seed.cid}.1&target=${seed.otherRef}`, type: 'mismatch' },
          { key: '源成绩断链目标：不可用、不可开赛', q: `sharecode=QRQW5M6N5G&share=${seed.cid}.1&target=${seed.brokenRef}`, type: 'broken' },
          { key: 'share 参数与目标不一致：不切换、不可开赛', q: `sharecode=QRQW5M6N5G&share=999.1&target=${ref50}`, type: 'mismatch' },
        ];
        for (const c of linkCases) {
          const p = await newAppPage(ctx, role);
          try {
            await p.page.goto(url(c.q), { waitUntil: 'domcontentloaded' });
            await waitDailyOpen(p.page);
            if (c.ok) {
              await step(c.key, async () => {
                await p.page.waitForFunction(() => !document.getElementById('dailyStart').hidden, { timeout: 10000 });
                await p.page.waitForFunction(() => document.querySelectorAll('#dailyList .row').length === 5, { timeout: 10000 });
                const st = await p.page.evaluate(() => ({
                  state: document.getElementById('dailyTargetState').textContent,
                  startVis: !document.getElementById('dailyStart').hidden,
                  shareHidden: document.getElementById('dailyTargetShare').hidden,
                  calls: window.__ftCalls.map(c => c.name),
                  targetParam: (window.__ftCalls.find(c => c.name === 'get_friend_target') || {}).params?.p_target_ref,
                  title: document.title,
                }));
                assert(st.startVis && st.shareHidden, JSON.stringify(st));
                assert(st.state.includes('榜单目标 00:50.000'), '冻结时间: ' + st.state);
                assert(st.state.includes('你的已提交最佳已超越目标'), '服务端最佳对比: ' + st.state);
                assert(st.state.includes('有效期至'), '有效期: ' + st.state);
                assert.equal(st.targetParam, ref50, 'get_friend_target 参数');
                assert(!st.calls.includes('claim_entry'), '自动打开不应领取凭证');
                await p.page.locator('#dailyStart').click();
                await p.page.waitForFunction(() => !document.getElementById('daily').open && document.getElementById('home').hidden, { timeout: 8000 });
                const calls = await p.page.evaluate(() => window.__ftCalls.filter(c => c.name === 'claim_entry').map(c => c.params));
                assert(calls.length >= 1 && Number(calls[0].p_challenge_id) === Number(seed.cid) && calls[0].p_player_key === PLAYER, 'claim_entry 参数: ' + JSON.stringify(calls));
                assert.equal(p.errs.length, 0, 'page errors: ' + p.errs.join('; '));
                return { state: st.state, claim: calls[0] };
              });
            } else {
              await step(c.key, async () => {
                await p.page.waitForFunction(() => {
                  const ts = document.getElementById('dailyTargetState').textContent;
                  return ts.includes('无效') || ts.includes('过期或暂不可用');
                }, { timeout: 10000 });
                await p.page.waitForTimeout(150);
                const st = await p.page.evaluate(() => ({
                  state: document.getElementById('dailyTargetState').textContent,
                  startHidden: document.getElementById('dailyStart').hidden,
                  targetShareHidden: document.getElementById('dailyTargetShare').hidden,
                  meta: document.getElementById('dailyMeta').textContent,
                  calls: window.__ftCalls.map(c => c.name),
                }));
                assert(st.startHidden && st.targetShareHidden, '无效目标不得显示开赛/目标分享: ' + JSON.stringify(st));
                if (c.type === 'badref') assert(st.state.includes('链接无效'), st.state);
                else assert(st.state.includes('过期或暂不可用'), st.state);
                assert(!st.calls.includes('claim_entry'), '无效目标不应领取凭证');
                assert.equal(p.errs.length, 0, 'page errors: ' + p.errs.join('; '));
                return st;
              });
            }
          } finally { await p.page.close().catch(() => {}); }
        }

        // ===== C: 离线/云服务不可用 =====
        {
          const p = await newAppPage(ctx, role, { sdkFail: true });
          try {
            await p.page.goto(url(`sharecode=QRQW5M6N5G&share=${seed.cid}.1&target=${ref50}`), { waitUntil: 'domcontentloaded' });
            await p.page.waitForFunction(() => (document.getElementById('dailyMeta')?.textContent || '').includes('云服务暂不可用'), { timeout: 12000 });
            await step('离线（SDK 不可用）：目标不冒充可用、可关闭继续离线', async () => {
              const st = await p.page.evaluate(() => ({
                meta: document.getElementById('dailyMeta').textContent,
                startHidden: document.getElementById('dailyStart').hidden,
                shareHidden: document.getElementById('dailyShare').hidden,
              }));
              assert(st.startHidden && st.shareHidden, JSON.stringify(st));
              await p.page.locator('#dailyClose').click();
              assert.equal(await p.page.evaluate(() => document.getElementById('daily').open), false, '关闭失败');
              assert.equal(p.errs.length, 0, 'page errors: ' + p.errs.join('; '));
              return st;
            });
          } finally { await p.page.close().catch(() => {}); }
        }
        {
          const p = await newAppPage(ctx, role, { prepend: "window.__ftFailRpc='get_friend_target';" });
          try {
            await p.page.goto(url(`sharecode=QRQW5M6N5G&share=${seed.cid}.1&target=${ref50}`), { waitUntil: 'domcontentloaded' });
            await waitDailyOpen(p.page);
            await p.page.waitForFunction(() => document.getElementById('dailyTargetState').textContent.includes('过期或暂不可用'), { timeout: 10000 });
            await step('云服务 RPC 失败：目标不可用、保留赛题与关闭入口', async () => {
              const st = await p.page.evaluate(() => ({
                state: document.getElementById('dailyTargetState').textContent,
                startHidden: document.getElementById('dailyStart').hidden,
                shareVis: !document.getElementById('dailyShare').hidden,
                meta: document.getElementById('dailyMeta').textContent,
              }));
              assert(st.startHidden, 'RPC 失败不得显示开赛: ' + JSON.stringify(st));
              assert(st.shareVis, '原赛题分享入口应保留');
              await p.page.locator('#dailyClose').click();
              assert.equal(await p.page.evaluate(() => document.getElementById('daily').open), false, '关闭失败');
              assert.equal(p.errs.length, 0, 'page errors: ' + p.errs.join('; '));
              return st;
            });
          } finally { await p.page.close().catch(() => {}); }
        }

        summary[tag] = { ok: results.filter(x => x.item.startsWith(tag + ' ') && x.ok).length, total: results.filter(x => x.item.startsWith(tag + ' ')).length };
        await ctx.close();
      }
    }
  } finally {
    await browser.close().catch(() => {});
    ensureStopped();
  }
  const failedResults = results.filter(x => !x.ok);
  const report = {
    meta: {
      at: new Date().toISOString(), elapsedMs: Date.now() - t0,
      environment: 'Desktop Chrome (Playwright channel=chrome) + viewport/touch emulation; isolated local PostgreSQL 18.4 @127.0.0.1:' + PORT + '; isolated simulated SDK via exposed RPC/REST bridge; synthetic data only',
      notPhysicalPhone: true, cloudTouched: false,
    },
    summary: { total: results.length, passed: results.length - failedResults.length, failed: failedResults.length, byCondition: summary },
    results,
  };
  fs.writeFileSync(OUT, JSON.stringify(report, null, 2));
  console.log('汇总', JSON.stringify(report.summary), 'elapsed', ((Date.now() - t0) / 1000).toFixed(1) + 's');
  if (failedResults.length) process.exitCode = 1;
}
main().catch(e => { console.error(e); try { ensureStopped(); } catch (_) {} process.exitCode = 1; });
