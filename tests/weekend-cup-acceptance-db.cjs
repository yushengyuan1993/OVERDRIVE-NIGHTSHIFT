// 周末三站杯首期验收：隔离 PostgreSQL 17.10（嵌入式）按平台单语句逐块执行 011 与逐条回滚。
// 仅本机回环临时库 + 合成赛题/成绩；不连接云端/生产库，不写线上库、构建/提交/推送/部署。
// 运行：node tests/weekend-cup-acceptance-db.cjs
'use strict';
const assert = require('assert').strict;
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const PG_ROOT = '/tmp/od-public-ghost-pg-test/node_modules';
let pg;
try { pg = require(path.join(PG_ROOT, 'pg')); } catch (_) { pg = require('pg'); }
const { Client } = pg;

const ROOT = path.join(__dirname, '..');
const DB_DIR = path.join(ROOT, 'docs/superpowers/database');
const BIN = path.join(PG_ROOT, '@embedded-postgres/darwin-x64/native/bin');
const DATA = '/tmp/od-weekend-cup-db-20261225';
const LOG = path.join(DATA, 'server.log');
const HOST = '127.0.0.1';
const PORT = 55629;
const OUTDIR = path.join(ROOT, 'docs/superpowers/evidence/weekend-cup');
fs.mkdirSync(OUTDIR, { recursive: true });
const OUT = path.join(OUTDIR, 'db-acceptance.json');
const results = [];
const env = {};

function add(item, ok, detail, evidence = 'isolated PostgreSQL 17.10') {
  results.push({ item, ok: !!ok, detail: typeof detail === 'string' ? detail : JSON.stringify(detail), evidence });
  console.log((ok ? 'OK   ' : 'FAIL ') + item + (ok ? '' : ' :: ' + JSON.stringify(detail).slice(0, 800)));
}
function sha256(buf) { return crypto.createHash('sha256').update(buf).digest('hex'); }
function md5(s) { return crypto.createHash('md5').update(s).digest('hex'); }
function tagOf(key) { return md5(key).slice(0, 8).toUpperCase(); }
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
function functionBodyOf(sql, name) {
  const re = new RegExp('CREATE FUNCTION public\\.' + name + '[\\s\\S]*?AS \\$body\\$([\\s\\S]*?)\\$body\\$');
  const m = sql.match(re);
  if (!m) throw new Error('NO_BODY_' + name);
  return m[1];
}
function normMd5(s) { return md5(s.replace(/\s+/g, '')); }
const cfg = () => ({ host: HOST, port: PORT, user: 'postgres', database: 'postgres' });
async function withClient(fn) {
  const c = new Client(cfg()); await c.connect();
  try { return await fn(c); } finally { await c.end(); }
}
async function rpcAs(role, sql, params = []) {
  return withClient(async c => {
    await c.query('BEGIN'); await c.query(`SET LOCAL ROLE ${role}`);
    try { const r = await c.query(sql, params); await c.query('COMMIT'); return r.rows[0] ? r.rows[0].v : null; }
    catch (e) { await c.query('ROLLBACK').catch(() => {}); throw e; }
  });
}
async function rpcError(role, sql, params = []) {
  try { await rpcAs(role, sql, params); return null; } catch (e) { return e; }
}
const keysOf = x => Object.keys(x || {}).sort();
function assertKeys(x, expected, label) {
  assert.deepEqual(keysOf(x), [...expected].sort(), label + ' 字段必须严格白名单: ' + JSON.stringify(keysOf(x)));
}
function quoteIdent(s) { return '"' + String(s).replace(/"/g, '""') + '"'; }

async function snapshotDb(c) {
  const tables = (await c.query(`SELECT c.relname, c.relrowsecurity, c.relacl::text AS acl, pg_get_userbyid(c.relowner) AS owner
    FROM pg_class c WHERE c.relnamespace='public'::regnamespace AND c.relkind='r' ORDER BY c.relname`)).rows;
  const policies = (await c.query(`SELECT tablename, policyname, cmd, roles::text AS roles, qual, with_check
    FROM pg_policies WHERE schemaname='public' ORDER BY tablename, policyname`)).rows;
  const functions = (await c.query(`SELECT p.proname, pg_get_function_identity_arguments(p.oid) AS args,
    pg_get_function_result(p.oid) AS result, p.prosecdef, p.provolatile, p.proconfig::text AS cfg, p.proacl::text AS acl,
    pg_get_userbyid(p.proowner) AS owner, md5(regexp_replace(p.prosrc,'\\s+','','g')) AS body_norm_md5
    FROM pg_proc p WHERE p.pronamespace='public'::regnamespace ORDER BY p.proname, args`)).rows;
  const schema = (await c.query(`SELECT nspacl::text AS acl FROM pg_namespace WHERE nspname='public'`)).rows[0];
  const seqs = (await c.query(`SELECT sequencename, last_value FROM pg_sequences WHERE schemaname='public' ORDER BY sequencename`)).rows;
  const triggers = (await c.query(`SELECT count(*)::int AS n FROM pg_trigger t JOIN pg_class cl ON cl.oid=t.tgrelid
    WHERE NOT t.tgisinternal AND cl.relnamespace='public'::regnamespace`)).rows[0].n;
  const rows = {};
  for (const t of tables) {
    const r = (await c.query(`SELECT count(*)::int AS n, md5(coalesce(string_agg(x::text, E'\\n' ORDER BY x::text),'')) AS hash
      FROM public.${quoteIdent(t.relname)} x`)).rows[0];
    rows[t.relname] = r;
  }
  return { tables, policies, functions, schema, seqs, triggers, rows };
}

async function main() {
  const t0 = Date.now();
  freshCluster();
  const main = await new Client(cfg()); await main.connect();
  try {
    env.pg = (await main.query(`SELECT version() AS v, current_setting('server_version_num') AS num`)).rows[0];
    env.db = (await main.query(`SELECT current_database() AS db, current_user AS role`)).rows[0];
    env.pgDataDir = DATA; env.pgPort = PORT;

    await main.query(`DO $$ BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon NOLOGIN; END IF;
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN CREATE ROLE service_role NOLOGIN; END IF;
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='client_probe') THEN CREATE ROLE client_probe NOLOGIN; END IF;
    END $$`);
    await main.query(`GRANT USAGE ON SCHEMA public TO client_probe`);
    await main.query(`CREATE SCHEMA auth`);
    await main.query(`CREATE FUNCTION auth.uid() RETURNS text LANGUAGE sql STABLE AS $$
      SELECT NULLIF(current_setting('request.jwt.claim.sub', true), '');
    $$`);

    // 贴近线上基线的隔离结构：001/003/002 + 006/007/008 + 009 + 010（逐条执行）。
    for (const f of ['001_tables_and_rls.sql', '003_current_challenge.sql', '002_rpc_functions.sql',
      '006_game_account_cloud_save.sql', '007_account_admin.sql', '008_account_login_update.sql', '009_friend_targets.sql']) {
      for (const s of splitSql(fs.readFileSync(path.join(DB_DIR, f), 'utf8'))) await main.query(s);
    }
    for (const b of splitSql(fs.readFileSync(path.join(DB_DIR, '010_public_ghosts.sql'), 'utf8'))) await main.query(b);

    // 合成既有账号/会话，使旧表数据也纳入只读快照
    const acct = await rpcAs('anon', 'SELECT public.account_create($1::text) AS v', ['WCUPACCEPT01']);
    const login = await rpcAs('anon', `SELECT public.account_login_identity($1::text,$2::text,$3::text) AS v`,
      ['ACCOUNT_NO', String(acct.account_no), acct.access_code]);
    assert.equal(login.status, 'OK');

    // ---------- 合成赛题与每日最佳夹具 ----------
    async function addChallenge(date, { version = 1, startAt = null, endAt = null, map = 'R1-0000001' } = {}) {
      const s = startAt || new Date(date + 'T00:00:00+08:00').toISOString();
      const e = endAt || new Date(new Date(date + 'T00:00:00+08:00').getTime() + 86400000).toISOString();
      const r = await main.query(`INSERT INTO public.challenges(challenge_date,version,map_code,climate,difficulty,start_at,end_at)
        VALUES ($1::date,$2::int,$3,'clear',1,$4::timestamptz,$5::timestamptz) RETURNING id`, [date, version, map, s, e]);
      return Number(r.rows[0].id);
    }
    async function addBest(cid, key, ms) {
      await main.query(`INSERT INTO public.daily_best(challenge_id,player_key,time_ms) VALUES ($1,$2,$3)`, [cid, key, ms]);
    }
    const C = {};
    // 上一周（周四/周五跨周对照）
    for (const d of ['2026-12-18', '2026-12-19', '2026-12-20']) C['P_' + d] = await addChallenge(d);
    await addBest(C['P_2026-12-18'], 'PLAYER_PREV_A_0001', 30000);
    await addBest(C['P_2026-12-18'], 'PLAYER_PREV_B_0002', 31000);
    await addBest(C['P_2026-12-19'], 'PLAYER_PREV_A_0001', 35000);

    // 本周 2026-12-25..27：并列、各名次积分、前三站
    for (const d of ['2026-12-25', '2026-12-26', '2026-12-27']) C[d] = await addChallenge(d);
    const A = {
      ALPHA: 'PLAYER_ALPHA_000001', BETA: 'PLAYER_BETA_000002', GAMMA: 'PLAYER_GAMMA_00003',
      DELTA: 'PLAYER_DELTA_000004', EPSILON: 'PLAYER_EPSILON_0005', ZETA: 'PLAYER_ZETA_000006', ETA: 'PLAYER_ETA_00000007',
    };
    const weekA = {
      '2026-12-25': [[A.ALPHA, 30000], [A.BETA, 30000], [A.GAMMA, 31000], [A.DELTA, 40000], [A.EPSILON, 41000], [A.ZETA, 42000], [A.ETA, 43000]],
      '2026-12-26': [[A.BETA, 35000], [A.GAMMA, 36000], [A.DELTA, 37000], [A.ALPHA, 38000], [A.EPSILON, 39000], [A.ZETA, 40000], [A.ETA, 41000]],
      '2026-12-27': [[A.GAMMA, 50000], [A.BETA, 51000], [A.DELTA, 52000], [A.ALPHA, 53000], [A.EPSILON, 54000], [A.ZETA, 55000], [A.ETA, 56000]],
    };
    for (const [d, list] of Object.entries(weekA)) for (const [k, ms] of list) await addBest(C[d], k, ms);

    // 跨年 2027-01-01..03：总名次并列、完成站数、总时间、并列名次
    for (const d of ['2027-01-01', '2027-01-02', '2027-01-03']) C[d] = await addChallenge(d);
    const Y = {
      A1: 'TB_A1_PLAYER_000001', A2: 'TB_A2_PLAYER_000002', COMP1: 'TB_COMP1_PLAYER_00001', A4: 'TB_A4_PLAYER_000004',
      A5: 'TB_A5_PLAYER_000005', COMP2: 'TB_COMP2_PLAYER_00002', FAST1: 'TB_FAST1_PLAYER_0001', SLOW1: 'TB_SLOW1_PLAYER_0001',
      B1: 'TB_B1_PLAYER_000001', B2: 'TB_B2_PLAYER_000002', B3: 'TB_B3_PLAYER_000003', B4: 'TB_B4_PLAYER_000004', B5: 'TB_B5_PLAYER_000005',
      EQ1: 'TB_EQ1_PLAYER_000001', EQ2: 'TB_EQ2_PLAYER_000002',
    };
    const weekY = {
      '2027-01-01': [[Y.A1, 10000], [Y.A2, 20000], [Y.COMP1, 30000], [Y.A4, 40000], [Y.A5, 50000], [Y.COMP2, 60000], [Y.FAST1, 80000], [Y.SLOW1, 90000]],
      '2027-01-02': [[Y.B1, 10000], [Y.B2, 20000], [Y.B3, 30000], [Y.B4, 40000], [Y.B5, 50000], [Y.COMP2, 60000]],
      '2027-01-03': [[Y.EQ1, 30000], [Y.EQ2, 30000]],
    };
    for (const [d, list] of Object.entries(weekY)) for (const [k, ms] of list) await addBest(C[d], k, ms);

    // 2027-01-15..17：12 名玩家（前十以外本人名次）
    for (const d of ['2027-01-15', '2027-01-16', '2027-01-17']) C[d] = await addChallenge(d);
    const TOP = [];
    for (let i = 0; i < 12; i++) {
      const k = 'TOP_PLAYER_' + String(i + 1).padStart(4, '0') + '_X';
      TOP.push(k);
      await addBest(C['2027-01-15'], k, 10000 + i * 10000);
    }

    // 2027-01-22..24：单站窗口异常、另一站只有 v2、另一站缺失
    C['2027-01-22'] = await addChallenge('2027-01-22');
    C['2027-01-23_bad'] = await addChallenge('2027-01-23', { startAt: '2027-01-23T08:00:00+08:00' });
    C['2027-01-24_v2'] = await addChallenge('2027-01-24', { version: 2 });
    const KU = { S1: 'INV_STAGE1_PLAYER_01', BAD: 'INV_BADWIN_PLAYER_02', V2: 'INV_V2ONLY_PLAYER_03' };
    await addBest(C['2027-01-22'], KU.S1, 50000);
    await addBest(C['2027-01-23_bad'], KU.BAD, 10000);
    await addBest(C['2027-01-24_v2'], KU.V2, 20000);

    // 2027-02-05..07：三站有效但无榜单（空榜、已结束）
    for (const d of ['2027-02-05', '2027-02-06', '2027-02-07']) C[d] = await addChallenge(d);
    // 2027-01-29..31：全部无赛题（缺失）
    // 不创建任何挑战。

    env.fixtures = { challenges: Object.keys(C).length, dailyBest: (await main.query('SELECT count(*)::int AS n FROM public.daily_best')).rows[0].n };

    // 011 之前快照（表数据/ACL/RLS/策略/旧函数/序列/触发器）
    const baseline = await snapshotDb(main);
    env.baselineTables = baseline.rows;
    env.baselineFunctionCount = baseline.functions.length;

    // ---------- 逐块执行 011（每块单独 query 自动提交） ----------
    const migPath = path.join(DB_DIR, '011_weekend_cup.sql');
    const migText = fs.readFileSync(migPath, 'utf8');
    env.migrationSha256 = sha256(migText);
    const blocks = splitSql(migText);
    env.migrationStatements = blocks.length;
    const blockInfo = [];
    for (let i = 0; i < blocks.length; i++) {
      const b = blocks[i]; const started = Date.now();
      await main.query(b); // 单语句自动提交，不包事务，贴合平台单语句执行
      blockInfo.push({ block: i + 1, bytes: Buffer.byteLength(b), sha256: sha256(b), ms: Date.now() - started, kind: /^DO\s+\$migration\$/.test(b) ? 'DO' : 'OTHER' });
      if (i === 0) {
        const f1 = (await main.query(`SELECT proname FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname IN ('weekend_cup_snapshot','get_weekend_cup') ORDER BY proname`)).rows.map(x => x.proname);
        blockInfo[0].after = f1;
        add('第 1 块执行后：仅创建内部 snapshot，公开 RPC 尚未创建', JSON.stringify(f1) === JSON.stringify(['weekend_cup_snapshot']), f1);
      } else {
        const f2 = (await main.query(`SELECT proname FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname IN ('weekend_cup_snapshot','get_weekend_cup') ORDER BY proname`)).rows.map(x => x.proname);
        blockInfo[1].after = f2;
        add('第 2 块执行后：公开 RPC 创建成功，两个函数齐全', JSON.stringify(f2) === JSON.stringify(['get_weekend_cup', 'weekend_cup_snapshot']), f2);
      }
    }
    env.migrationBlocks = blockInfo;
    add('011 按平台单语句逐块执行（2 个原子 DO 块，逐条提交成功）',
      blocks.length === 2 && blockInfo.length === 2 && blockInfo.every(b => b.kind === 'DO'), blockInfo);

    // 函数定义、属性、权限核对
    const fns = (await main.query(`SELECT p.proname, pg_get_function_identity_arguments(p.oid) AS args,
      pg_get_function_arguments(p.oid) AS full_args, pg_get_function_result(p.oid) AS result,
      p.prosecdef, p.provolatile, p.proconfig::text AS cfg, p.proacl::text AS acl,
      pg_get_userbyid(p.proowner) AS owner, md5(regexp_replace(p.prosrc,'\\s+','','g')) AS body_norm_md5,
      p.prosrc
      FROM pg_proc p WHERE p.pronamespace='public'::regnamespace AND p.proname IN ('weekend_cup_snapshot','get_weekend_cup')
      ORDER BY p.proname`)).rows;
    const fn = Object.fromEntries(fns.map(f => [f.proname, f]));
    env.functions = fns.map(f => ({ proname: f.proname, args: f.args, result: f.result, prosecdef: f.prosecdef, provolatile: f.provolatile, cfg: f.cfg, acl: f.acl, owner: f.owner, body_norm_md5: f.body_norm_md5 }));
    const snapMd5 = normMd5(functionBodyOf(migText, 'weekend_cup_snapshot'));
    const cupMd5 = normMd5(functionBodyOf(migText, 'get_weekend_cup'));
    add('两函数均 owner=postgres、固定 search_path=pg_catalog,public、STABLE；正文规范化 MD5 与脚本原文一致',
      fns.length === 2 && fn.weekend_cup_snapshot.owner === 'postgres' && fn.get_weekend_cup.owner === 'postgres' &&
      /pg_catalog/.test(fn.weekend_cup_snapshot.cfg) && /public/.test(fn.weekend_cup_snapshot.cfg) &&
      /pg_catalog/.test(fn.get_weekend_cup.cfg) && /public/.test(fn.get_weekend_cup.cfg) &&
      fn.weekend_cup_snapshot.provolatile === 's' && fn.get_weekend_cup.provolatile === 's' &&
      fn.weekend_cup_snapshot.body_norm_md5 === snapMd5 && fn.get_weekend_cup.body_norm_md5 === cupMd5,
      { snapMd5, actualSnap: fn.weekend_cup_snapshot.body_norm_md5, cupMd5, actualCup: fn.get_weekend_cup.body_norm_md5, cfg: fn.get_weekend_cup.cfg });
    add('内部 snapshot 非 SECURITY DEFINER；公开 RPC 为 SECURITY DEFINER',
      fn.weekend_cup_snapshot.prosecdef === false && fn.get_weekend_cup.prosecdef === true,
      { snapSecdef: fn.weekend_cup_snapshot.prosecdef, cupSecdef: fn.get_weekend_cup.prosecdef });
    add('签名仅公开 RPC 接收游客 key（默认 NULL），内部函数才接收 timestamptz p_at',
      fn.get_weekend_cup.args === 'p_player_key text' && /DEFAULT NULL/.test(fn.get_weekend_cup.full_args) &&
      fn.weekend_cup_snapshot.args === 'p_at timestamp with time zone, p_player_key text',
      { publicArgs: fn.get_weekend_cup.args, internalArgs: fn.weekend_cup_snapshot.args, publicFull: fn.get_weekend_cup.full_args });
    const priv = (await main.query(`SELECT
      has_function_privilege('anon','public.weekend_cup_snapshot(timestamptz,text)','EXECUTE') AS anon_snap,
      has_function_privilege('authenticated','public.weekend_cup_snapshot(timestamptz,text)','EXECUTE') AS auth_snap,
      has_function_privilege('client_probe','public.weekend_cup_snapshot(timestamptz,text)','EXECUTE') AS other_snap,
      has_function_privilege('anon','public.get_weekend_cup(text)','EXECUTE') AS anon_cup,
      has_function_privilege('authenticated','public.get_weekend_cup(text)','EXECUTE') AS auth_cup,
      has_function_privilege('client_probe','public.get_weekend_cup(text)','EXECUTE') AS other_cup`)).rows[0];
    env.privileges = priv;
    add('内部 snapshot 对 anon/authenticated/其他客户端角色均不可执行；公开 RPC 仅 anon/authenticated 可执行',
      priv.anon_snap === false && priv.auth_snap === false && priv.other_snap === false &&
      priv.anon_cup === true && priv.auth_cup === true && priv.other_cup === false, priv);
    const aclNoPublic = (acl) => !!acl && !/(^|,)=X\//.test(acl) && !/PUBLIC=X/.test(acl);
    add('内部函数 ACL 无 PUBLIC/anon/authenticated；公开函数 ACL 无 PUBLIC 默认执行且含 anon/authenticated',
      aclNoPublic(fn.weekend_cup_snapshot.acl) && !/anon=X/.test(fn.weekend_cup_snapshot.acl || '') && !/authenticated=X/.test(fn.weekend_cup_snapshot.acl || '') &&
      aclNoPublic(fn.get_weekend_cup.acl) && /anon=X/.test(fn.get_weekend_cup.acl || '') && /authenticated=X/.test(fn.get_weekend_cup.acl || ''),
      { snapAcl: fn.weekend_cup_snapshot.acl, cupAcl: fn.get_weekend_cup.acl });

    // ---------- 功能性断言 ----------
    async function snap(pAt, key = null) {
      const r = await main.query('SELECT public.weekend_cup_snapshot($1::timestamptz,$2::text) AS v', [pAt, key]);
      return r.rows[0].v;
    }
    function checkShape(data, label, key = null) {
      assertKeys(data, ['week_start', 'status', 'stages', 'leaderboard', 'mine'], label);
      assert.equal(data.stages.length, 3, label + ' 必须三站');
      for (const st of data.stages) assertKeys(st, ['stage', 'date', 'status', 'challenge_id', 'map_code', 'climate'], label + ' stage');
      assert(Array.isArray(data.leaderboard) && data.leaderboard.length <= 10, label + ' 前十限长');
      for (const row of data.leaderboard) {
        assertKeys(row, ['rank', 'tag', 'points', 'completed', 'total_time_ms', 'results', 'is_me'], label + ' board');
        assert(/^[0-9A-F]{8}$/.test(row.tag), label + ' tag 格式');
        for (const rr of row.results) assertKeys(rr, ['stage', 'points', 'time_ms', 'rank'], label + ' result');
      }
      if (data.mine !== null) {
        assertKeys(data.mine, ['rank', 'points', 'completed', 'total_time_ms', 'results'], label + ' mine');
        for (const rr of data.mine.results) assertKeys(rr, ['stage', 'points', 'time_ms', 'rank'], label + ' mine result');
      }
      if (key) assert(!JSON.stringify(data).includes(key), label + ' 响应不得包含原始游客 key');
    }
    const resultsCanon = arr => JSON.stringify((arr || []).map(r => [r.stage, r.points, r.time_ms, r.rank]));

    // 1) 北京时间跨周：周四 23:59:59 属于上一周，周五 00:00 切换到新一届
    let dPrev = await snap('2026-12-24T23:59:59+08:00', 'PLAYER_PREV_A_0001');
    checkShape(dPrev, '上一周快照', 'PLAYER_PREV_A_0001');
    add('周四 23:59:59+08 仍展示上一届（2026-12-18 起），已结束且有本人成绩',
      dPrev.week_start === '2026-12-18' && dPrev.status === 'finished' && dPrev.mine && dPrev.mine.points === 20 &&
      dPrev.mine.completed === 2 && dPrev.mine.results.length === 2, { week_start: dPrev.week_start, status: dPrev.status, mine: dPrev.mine });
    let dFri = await snap('2026-12-25T00:00:00+08:00', A.ALPHA);
    checkShape(dFri, '周五 00:00 快照', A.ALPHA);
    add('周五 00:00:00+08 切换到新一届（2026-12-25 起），第 1 站进行中、2/3 站尚未开始、榜单暂定',
      dFri.week_start === '2026-12-25' && dFri.status === 'in_progress' &&
      dFri.stages.map(s => s.status).join(',') === 'ongoing,scheduled,scheduled' &&
      dFri.stages.map(s => s.date).join(',') === '2026-12-25,2026-12-26,2026-12-27' &&
      dFri.leaderboard.length === 7,
      { week_start: dFri.week_start, status: dFri.status, stages: dFri.stages.map(s => s.status), n: dFri.leaderboard.length });

    // 2) 三站并列积分、竞赛排名、名次积分表
    let dSat = await snap('2026-12-26T00:00:00+08:00', A.ALPHA);
    checkShape(dSat, '周六快照', A.ALPHA);
    add('第 1 站同毫秒并列第 1（1,1,3），第 2 站进行中；跨站积分相加正确（30 秒 10 分、31 秒 6 分等）',
      dSat.status === 'in_progress' && dSat.stages[0].status === 'grace' && dSat.stages[1].status === 'ongoing' && dSat.stages[2].status === 'scheduled' &&
      dSat.mine.points === 15 && dSat.mine.completed === 2 && dSat.mine.total_time_ms === 68000 &&
      resultsCanon(dSat.mine.results) === JSON.stringify([[1, 10, 30000, 1], [2, 5, 38000, 4]]),
      { stages: dSat.stages.map(s => s.status), mine: dSat.mine });
    // 第 1 站独立验证并列名次与积分（周五快照）
    const stage1Points = dFri.leaderboard.map(r => ({ tag: r.tag, points: r.points, rank: r.rank, results: r.results }));
    add('第 1 站并列与积分：ALPHA/BETA 并列 10 分、GAMMA 第 3 得 6 分、第 4-6 得 5/4/3 分、第 7 得 1 分',
      stage1Points.length === 7 &&
      dFri.leaderboard.filter(r => r.rank === 1).length === 2 &&
      dFri.leaderboard.filter(r => r.rank === 3).length === 1 &&
      dFri.leaderboard.find(r => r.tag === tagOf(A.GAMMA)).rank === 3 &&
      dFri.leaderboard.find(r => r.tag === tagOf(A.GAMMA)).points === 6 &&
      dFri.leaderboard.find(r => r.tag === tagOf(A.DELTA)).points === 5 &&
      dFri.leaderboard.find(r => r.tag === tagOf(A.EPSILON)).points === 4 &&
      dFri.leaderboard.find(r => r.tag === tagOf(A.ZETA)).points === 3 &&
      dFri.leaderboard.find(r => r.tag === tagOf(A.ETA)).points === 1 &&
      dFri.leaderboard.every(r => r.results.length === 1 && r.results[0].stage === 1),
      stage1Points);

    // 3) 末站 600 秒补交边界（周日进行中 -> 周一宽限 -> 恰好 +600 秒仍宽限 -> +600.000001 秒结束）
    let dSun = await snap('2026-12-27T23:59:59+08:00', A.ALPHA);
    add('周日 23:59:59+08 第 3 站进行中、整体进行中', dSun.status === 'in_progress' && dSun.stages[2].status === 'ongoing' && dSun.stages[0].status === 'complete' && dSun.stages[1].status === 'complete',
      { status: dSun.status, stages: dSun.stages.map(s => s.status) });
    let dGrace0 = await snap('2026-12-28T00:00:00+08:00', A.ALPHA);
    add('周一 00:00:00+08 第 3 站进入补交宽限、整体标记等待补交（积分暂定）', dGrace0.status === 'grace' && dGrace0.stages[2].status === 'grace',
      { status: dGrace0.status, stages: dGrace0.stages.map(s => s.status) });
    let dGrace600 = await snap('2026-12-28T00:10:00+08:00', A.ALPHA);
    add('周一 00:10:00+08（恰好 600 秒）仍在宽限/等待补交，与既有 submit_result 边界一致', dGrace600.status === 'grace' && dGrace600.stages[2].status === 'grace',
      { status: dGrace600.status, stages: dGrace600.stages.map(s => s.status) });
    let dAfter = await snap('2026-12-28T00:10:00.000001+08:00', A.ALPHA);
    add('周一 00:10:00.000001+08 超过 600 秒：第 3 站结束、赛事已结束', dAfter.status === 'finished' && dAfter.stages[2].status === 'complete',
      { status: dAfter.status, stages: dAfter.stages.map(s => s.status) });
    checkShape(dAfter, '结束快照', A.ALPHA);
    add('三站积分与总时间：BETA 28 分第 1、GAMMA 24 分第 2、ALPHA 20 分第 3（竞赛排名 1..7）',
      dAfter.leaderboard.map(r => r.points).join(',') === '28,24,20,17,12,9,3' &&
      dAfter.leaderboard.map(r => r.rank).join(',') === '1,2,3,4,5,6,7' &&
      dAfter.mine.points === 20 && dAfter.mine.rank === 3 && dAfter.mine.completed === 3 && dAfter.mine.total_time_ms === 121000,
      { rows: dAfter.leaderboard.map(r => ({ rank: r.rank, tag: r.tag, points: r.points, completed: r.completed, total: r.total_time_ms })), mine: dAfter.mine });

    // 4) 跨年与 UTC 日期错位：2026-12-31T16:00Z = 2027-01-01 00:00+08
    let dYearThu = await snap('2026-12-31T15:59:59Z', null);
    add('UTC 2026-12-31 15:59:59（北京 12-31 23:59:59）仍属 2026-12-25 届', dYearThu.week_start === '2026-12-25' && dYearThu.status === 'finished',
      { week_start: dYearThu.week_start, status: dYearThu.status });
    let dYear = await snap('2026-12-31T16:00:00Z', Y.A1);
    checkShape(dYear, '跨年快照', Y.A1);
    add('UTC 2026-12-31 16:00（北京 2027-01-01 00:00）切换到 2027-01-01 届，第 1 站进行中',
      dYear.week_start === '2027-01-01' && dYear.status === 'in_progress' && dYear.stages[0].status === 'ongoing' &&
      dYear.stages[1].status === 'scheduled' && dYear.stages[2].status === 'scheduled',
      { week_start: dYear.week_start, stages: dYear.stages.map(s => s.status) });
    let dYearEnd = await snap('2027-01-04T00:10:00+08:00', Y.A1);
    let dYearDone = await snap('2027-01-04T00:10:00.000001+08:00', Y.A1);
    add('跨年周一 00:10:00+08 宽限、00:10:00.000001+08 结束；跨年后周归属仍为 2027-01-01 届',
      dYearEnd.week_start === '2027-01-01' && dYearEnd.status === 'grace' && dYearDone.week_start === '2027-01-01' && dYearDone.status === 'finished',
      { grace: dYearEnd.status, done: dYearDone.status });

    // 5) 整体并列/完成站数/总时间 tie-break 与并列名次
    const yKeys = Object.fromEntries(Object.entries(Y).map(([k, v]) => [tagOf(v), k]));
    const rowOf = (data, key) => {
      if (data.mine !== null && data.mine.rank) { /* mine doesn't carry tag */ }
      return data.leaderboard.find(r => r.is_me) || null;
    };
    // 逐个查 mine 获取本人 rank/points/completed/total；对超出前十者也适用
    const mineY = {};
    for (const [k, key] of Object.entries(Y)) {
      const r = await main.query('SELECT public.weekend_cup_snapshot($1::timestamptz,$2::text) AS v', ['2027-01-04T00:10:01+08:00', key]);
      mineY[k] = r.rows[0].v.mine;
    }
    add('总分相同、完成站数多者靠前（COMP2 6 分/2 站/120000ms 排在 COMP1 6 分/1 站/30000ms 前）',
      mineY.COMP2 && mineY.COMP1 && mineY.COMP2.points === 6 && mineY.COMP1.points === 6 &&
      mineY.COMP2.completed === 2 && mineY.COMP1.completed === 1 && mineY.COMP2.rank === 7 && mineY.COMP1.rank === 8 &&
      mineY.COMP2.total_time_ms === 120000 && mineY.COMP1.total_time_ms === 30000,
      { comp2: mineY.COMP2, comp1: mineY.COMP1 });
    add('总分与完成站数相同，总时间短者靠前（FAST1 80000ms 排 SLOW1 90000ms 前，均 1 分/1 站）',
      mineY.FAST1 && mineY.SLOW1 && mineY.FAST1.points === 1 && mineY.SLOW1.points === 1 &&
      mineY.FAST1.completed === 1 && mineY.SLOW1.completed === 1 &&
      mineY.FAST1.rank === 14 && mineY.SLOW1.rank === 15 && mineY.FAST1.total_time_ms === 80000 && mineY.SLOW1.total_time_ms === 90000,
      { fast: mineY.FAST1, slow: mineY.SLOW1 });
    add('三项均相同并列名次：A1/B1 并列第 1（下一名第 3）、EQ1/EQ2 并列第 3、B3 与 COMP1 并列第 8、A4/B4 并列第 10',
      mineY.A1.rank === 1 && mineY.B1.rank === 1 && mineY.EQ1.rank === 3 && mineY.EQ2.rank === 3 &&
      mineY.B3.rank === 8 && mineY.COMP1.rank === 8 && mineY.A4.rank === 10 && mineY.B4.rank === 10 &&
      !Object.values(mineY).some(m => m.rank === 2 || m.rank === 9),
      Object.fromEntries(Object.entries(mineY).map(([k, v]) => [k, v.rank])));
    add('三站结果按站序排列且缺席站不生成结果（COMP2 两站、A1 一站、EQ1 一站）',
      resultsCanon(mineY.COMP2.results) === JSON.stringify([[1, 3, 60000, 6], [2, 3, 60000, 6]]) &&
      mineY.A1.results.length === 1 && mineY.A1.results[0].stage === 1 &&
      mineY.EQ1.results.length === 1 && mineY.EQ1.results[0].stage === 3 &&
      mineY.EQ1.results[0].rank === 1 && mineY.EQ1.results[0].points === 10,
      { comp2: mineY.COMP2.results, a1: mineY.A1.results, eq1: mineY.EQ1.results });
    add('同一总分并列时前十仅返回 10 行且按 (名次, tag, key) 稳定排序；并列第 10 的另一行不额外突破 10 行上限',
      dYearDone.leaderboard.length === 10 &&
      dYearDone.leaderboard.every((r, i, arr) => i === 0 || arr[i - 1].rank <= r.rank) &&
      dYearDone.leaderboard.filter(r => r.rank === 10).length === 1,
      dYearDone.leaderboard.map(r => ({ rank: r.rank, tag: r.tag, points: r.points, completed: r.completed, total: r.total_time_ms })));

    // 6) 前十以外本人名次、缺席、空榜
    const dTopDone = await snap('2027-01-18T00:10:01+08:00', TOP[10]);
    checkShape(dTopDone, '前十以外快照', TOP[10]);
    add('仅返回前 10 行；第 11 名本人仍可见名次 11、1 分、1 站与逐站明细',
      dTopDone.leaderboard.length === 10 && dTopDone.leaderboard.map(r => r.rank).join(',') === '1,2,3,4,5,6,7,8,9,10' &&
      dTopDone.mine && dTopDone.mine.rank === 11 && dTopDone.mine.points === 1 && dTopDone.mine.completed === 1 &&
      resultsCanon(dTopDone.mine.results) === JSON.stringify([[1, 1, 110000, 11]]) &&
      !dTopDone.leaderboard.some(r => r.tag === tagOf(TOP[10])),
      { n: dTopDone.leaderboard.length, mine: dTopDone.mine });
    const dTop12 = await snap('2027-01-18T00:10:01+08:00', TOP[11]);
    add('第 12 名本人名次 12、1 分且不在前十行内', dTop12.mine && dTop12.mine.rank === 12 && dTop12.mine.points === 1 &&
      !dTop12.leaderboard.some(r => r.tag === tagOf(TOP[11])), dTop12.mine);
    const dAbsent = await snap('2027-01-18T00:10:01+08:00', 'ABSENT_PLAYER_000001');
    add('未参加玩家不虚构成绩：mine=null 且不出现在榜单', dAbsent.mine === null && dAbsent.leaderboard.length === 10, { mine: dAbsent.mine });
    add('第 1 站第 1-6 名积分与第 7 名起 1 分：TOP 榜 points 10,8,6,5,4,3,1...',
      dTopDone.leaderboard.map(r => r.points).join(',') === '10,8,6,5,4,3,1,1,1,1', dTopDone.leaderboard.map(r => r.points));

    // 7) 赛题缺失 / 窗口异常 / 仅 v2 / 全部缺失 / 空榜
    const dInv = await snap('2027-01-25T00:10:01+08:00', KU.BAD);
    checkShape(dInv, '缺失异常快照', KU.BAD);
    add('窗口异常站标 invalid 且成绩被排除、仅 v2 站视为 missing、整体 incomplete',
      dInv.status === 'incomplete' && dInv.stages.map(s => s.status).join(',') === 'complete,invalid,missing' &&
      dInv.stages[0].challenge_id === C['2027-01-22'] && dInv.stages[1].challenge_id === C['2027-01-23_bad'] &&
      dInv.stages[2].challenge_id === null && dInv.stages[2].map_code === null &&
      dInv.leaderboard.length === 1 && dInv.leaderboard[0].tag === tagOf(KU.S1) && dInv.leaderboard[0].points === 10 &&
      dInv.mine === null,
      { status: dInv.status, stages: dInv.stages, board: dInv.leaderboard.map(r => r.tag) });
    const dInvOther = await snap('2027-01-25T00:10:01+08:00', KU.V2);
    add('仅 v2 赛题上的成绩不参与积分也不虚构本人成绩', dInvOther.mine === null && dInvOther.leaderboard.length === 1,
      { mine: dInvOther.mine, board: dInvOther.leaderboard.length });
    const dMissing = await snap('2027-02-01T00:10:01+08:00', 'PLAYER_ALPHA_000001');
    add('整届无赛题：incomplete、三站均 missing、空榜、mine=null',
      dMissing.status === 'incomplete' && dMissing.stages.every(s => s.status === 'missing' && s.challenge_id === null && s.map_code === null) &&
      dMissing.week_start === '2027-01-29' && dMissing.leaderboard.length === 0 && dMissing.mine === null,
      { status: dMissing.status, week_start: dMissing.week_start, stages: dMissing.stages });
    const dEmpty = await snap('2027-02-08T00:10:01+08:00', 'PLAYER_ALPHA_000001');
    checkShape(dEmpty, '空榜快照');
    add('三站配置有效但无任何成绩：finished、三站 complete、空榜、mine=null',
      dEmpty.status === 'finished' && dEmpty.stages.every(s => s.status === 'complete') &&
      dEmpty.leaderboard.length === 0 && dEmpty.mine === null, { status: dEmpty.status, stages: dEmpty.stages.map(s => s.status) });
    const dEmptyOngoing = await snap('2027-02-07T12:00:00+08:00', null);
    add('空榜但第 3 站尚在进行：in_progress、空榜', dEmptyOngoing.status === 'in_progress' && dEmptyOngoing.stages[2].status === 'ongoing' && dEmptyOngoing.leaderboard.length === 0,
      { status: dEmptyOngoing.status, stages: dEmptyOngoing.stages.map(s => s.status) });

    // 8) 公开 RPC：服务端 now()、角色权限、非法参数与时间参数不可指定
    const eqNow = await main.query(`SELECT public.get_weekend_cup($1::text) = public.weekend_cup_snapshot(now(),$1::text) AS eq`, [A.ALPHA]);
    add('公开 RPC 以服务端 now() 调用内部函数，与同一时刻快照结果一致', eqNow.rows[0].eq === true, eqNow.rows[0]);
    const cupAnon = await rpcAs('anon', 'SELECT public.get_weekend_cup($1::text) AS v', [A.ALPHA]);
    const cupAuth = await rpcAs('authenticated', 'SELECT public.get_weekend_cup($1::text) AS v', [A.ALPHA]);
    add('anon 与 authenticated 均可调用公开 RPC 且结果一致；当前窗口为 2026-12-25 届（服务端真实时钟）',
      JSON.stringify(cupAnon) === JSON.stringify(cupAuth) && cupAnon.week_start === '2026-12-25' && cupAnon.mine && cupAnon.mine.points > 0 &&
      cupAnon.stages[0].status === 'ongoing',
      { week_start: cupAnon.week_start, status: cupAnon.status, stages: cupAnon.stages.map(s => s.status), mine: cupAnon.mine });
    const noArg = await rpcAs('anon', 'SELECT public.get_weekend_cup() AS v');
    const nullArg = await rpcAs('anon', 'SELECT public.get_weekend_cup(NULL) AS v');
    const badKeys = ['short', 'A'.repeat(15), 'A'.repeat(65), "x' OR true--", 'key with space 123456', '中文键中文键中文键中文键中文键中文键'];
    const badResults = [];
    for (const k of badKeys) badResults.push(await rpcAs('anon', 'SELECT public.get_weekend_cup($1::text) AS v', [k]));
    add('不传 key / NULL / 非法 key（过短、过长、空白、注入、非 ASCII）均安全返回且 mine=null',
      noArg.mine === null && nullArg.mine === null &&
      badResults.every(r => r && r.mine === null && r.week_start === '2026-12-25' && r.leaderboard.length === noArg.leaderboard.length &&
        JSON.stringify(r) === JSON.stringify(noArg)),
      { noArgMine: noArg.mine, badCount: badResults.length, sample: badResults.map(r => r.mine),
        diffs: badResults.map((r, i) => [badKeys[i], JSON.stringify(r) === JSON.stringify(noArg),
          JSON.stringify(r).length, JSON.stringify(noArg).length]).filter(x => !x[1]) });
    const validLen16 = await rpcAs('anon', 'SELECT public.get_weekend_cup($1::text) AS v', ['A'.repeat(16)]);
    const validLen64 = await rpcAs('anon', 'SELECT public.get_weekend_cup($1::text) AS v', ['A-b_'.repeat(16)]);
    add('合法长度边界 key（16 / 64 字符，字母数字_-）正常查询且不报错', validLen16 && validLen64 && validLen16.mine === null && validLen64.mine === null,
      { len16: !!validLen16, len64: !!validLen64 });
    const snapAnonErr = await rpcError('anon', 'SELECT public.weekend_cup_snapshot(now(),NULL) AS v');
    const snapAuthErr = await rpcError('authenticated', 'SELECT public.weekend_cup_snapshot(now(),NULL) AS v');
    const snapOtherErr = await rpcError('client_probe', 'SELECT public.weekend_cup_snapshot(now(),NULL) AS v');
    add('客户端角色直接调用内部时间函数全部被拒绝（42501），无法伪造赛事时间',
      snapAnonErr && snapAuthErr && snapOtherErr && snapAnonErr.code === '42501' && snapAuthErr.code === '42501' && snapOtherErr.code === '42501',
      { anon: snapAnonErr && snapAnonErr.code, auth: snapAuthErr && snapAuthErr.code, other: snapOtherErr && snapOtherErr.code });
    const extraArg = await rpcError('anon', `SELECT public.get_weekend_cup(now(), $1::text) AS v`, [A.ALPHA]);
    const namedTime = await rpcError('anon', `SELECT public.get_weekend_cup(p_at => now(), p_player_key => $1::text) AS v`, [A.ALPHA]);
    add('公开 RPC 仅一个 text 参数，传入时间参数/命名时间参数均不存在（42883），不能指定赛事时间',
      extraArg && namedTime && extraArg.code === '42883' && namedTime.code === '42883',
      { extraArg: extraArg && extraArg.code, namedTime: namedTime && namedTime.code });
    // 尝试把时间塞进 key：被当作普通 key，mine=null，不影响 week
    const injectTime = await rpcAs('anon', 'SELECT public.get_weekend_cup($1::text) AS v', ['2026-12-18T00:00:00+08:00']);
    add('把时间字符串塞入 p_player_key 不会改变赛事窗口，仅作为未知 key',
      injectTime.week_start === '2026-12-25' && injectTime.mine === null && injectTime.stages.map(s => s.date).join(',') === '2026-12-25,2026-12-26,2026-12-27',
      { week_start: injectTime.week_start, mine: injectTime.mine });

    // 9) 查询只读：快照对比旧表数据/权限/旧函数/序列/触发器
    const afterQueries = await snapshotDb(main);
    env.afterQueriesTables = afterQueries.rows;
    add('所有查询后旧表数据逐字节不变（行数 + 内容哈希）',
      JSON.stringify(afterQueries.rows) === JSON.stringify(baseline.rows),
      { before: baseline.rows, after: afterQueries.rows });
    add('旧表 ACL/RLS、策略、schema ACL、旧函数定义与 ACL、序列、触发器均未变（仅新增 2 个函数）',
      JSON.stringify(afterQueries.tables) === JSON.stringify(baseline.tables) &&
      JSON.stringify(afterQueries.policies) === JSON.stringify(baseline.policies) &&
      JSON.stringify(afterQueries.schema) === JSON.stringify(baseline.schema) &&
      JSON.stringify(afterQueries.seqs) === JSON.stringify(baseline.seqs) &&
      afterQueries.triggers === baseline.triggers &&
      afterQueries.functions.length === baseline.functions.length + 2 &&
      JSON.stringify(afterQueries.functions.filter(f => !['weekend_cup_snapshot', 'get_weekend_cup'].includes(f.proname))) === JSON.stringify(baseline.functions),
      { baselineFns: baseline.functions.length, afterFns: afterQueries.functions.length, triggers: afterQueries.triggers });

    // ---------- 逐条回滚 ----------
    const rbPath = path.join(DB_DIR, '011_weekend_cup_rollback.sql');
    const rbText = fs.readFileSync(rbPath, 'utf8');
    env.rollbackSha256 = sha256(rbText);
    const rbStmts = splitSql(rbText);
    const rbInfo = [];
    for (let i = 0; i < rbStmts.length; i++) {
      const started = Date.now();
      await main.query(rbStmts[i]);
      const left = (await main.query(`SELECT proname FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname IN ('weekend_cup_snapshot','get_weekend_cup') ORDER BY proname`)).rows.map(x => x.proname);
      rbInfo.push({ stmt: i + 1, bytes: Buffer.byteLength(rbStmts[i]), sha256: sha256(rbStmts[i]), ms: Date.now() - started, remaining: left });
      if (i === 0) add('回滚第 1 条 DROP 后仅移除公开 RPC，内部 snapshot 仍在', JSON.stringify(left) === JSON.stringify(['weekend_cup_snapshot']), left);
      else add('回滚第 2 条 DROP 后两函数均已移除', left.length === 0, left);
    }
    env.rollbackStatements = rbInfo;
    add('011 回滚按平台单语句逐条执行（2 条 DROP FUNCTION）', rbStmts.length === 2 && rbInfo.length === 2 && rbInfo.every(x => x.sha256), rbInfo);
    const afterRollback = await snapshotDb(main);
    add('回滚后旧表数据、ACL/RLS、策略、旧函数完整恢复且与 011 前逐字节一致',
      JSON.stringify(afterRollback.rows) === JSON.stringify(baseline.rows) &&
      JSON.stringify(afterRollback.tables) === JSON.stringify(baseline.tables) &&
      JSON.stringify(afterRollback.policies) === JSON.stringify(baseline.policies) &&
      JSON.stringify(afterRollback.schema) === JSON.stringify(baseline.schema) &&
      JSON.stringify(afterRollback.seqs) === JSON.stringify(baseline.seqs) &&
      JSON.stringify(afterRollback.functions) === JSON.stringify(baseline.functions),
      { tablesEqual: JSON.stringify(afterRollback.rows) === JSON.stringify(baseline.rows), fns: afterRollback.functions.length });
    const goneCall = await rpcError('anon', 'SELECT public.get_weekend_cup($1::text) AS v', [A.ALPHA]);
    add('回滚后公开 RPC 调用失败（42883）', goneCall && goneCall.code === '42883', { code: goneCall && goneCall.code });

    // 回滚后重新按 2 块应用 011（确认可重复部署）
    for (const b of blocks) await main.query(b);
    const reCup = await rpcAs('anon', 'SELECT public.get_weekend_cup($1::text) AS v', [A.ALPHA]);
    const reapplied = await snapshotDb(main);
    add('回滚后可重新逐块应用 011：函数恢复、查询可用且旧表数据/权限仍不变',
      reCup && reCup.week_start === '2026-12-25' && reCup.mine && reCup.mine.points > 0 &&
      JSON.stringify(reapplied.rows) === JSON.stringify(baseline.rows) &&
      JSON.stringify(reapplied.tables) === JSON.stringify(baseline.tables) &&
      JSON.stringify(reapplied.functions.filter(f => !['weekend_cup_snapshot', 'get_weekend_cup'].includes(f.proname))) === JSON.stringify(baseline.functions),
      { week_start: reCup && reCup.week_start, mine: reCup && reCup.mine });

    env.elapsedMs = Date.now() - t0;
    env.passed = results.filter(r => r.ok).length;
    env.total = results.length;
    const report = { env, results };
    fs.writeFileSync(OUT, JSON.stringify(report, null, 2));
    console.log(`SUMMARY ${env.passed}/${env.total} passed in ${(env.elapsedMs / 1000).toFixed(1)}s -> ${path.relative(ROOT, OUT)}`);
  } finally {
    await main.end().catch(() => {});
  }
}

main().catch(e => {
  env.error = e && (e.stack || String(e));
  env.elapsedMs = 0;
  add('验收脚本异常终止', false, env.error);
  const report = { env, results };
  fs.mkdirSync(OUTDIR, { recursive: true });
  fs.writeFileSync(OUT, JSON.stringify(report, null, 2));
  console.error(e);
  process.exitCode = 1;
}).finally(() => {
  try { run('pg_ctl', ['-D', DATA, '-m', 'immediate', 'stop']); } catch (_) {}
  try { fs.rmSync(DATA, { recursive: true, force: true }); } catch (_) {}
});
