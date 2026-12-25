// 周末三站杯：隔离 PostgreSQL 17.10 合成规模下的三站榜单聚合成本测量。
// 仅本机回环临时库 + 合成成绩；不连接云端/生产库，不写线上库、不构建/提交/推送/部署。
// 运行：node tests/weekend-cup-perf.cjs
'use strict';
const assert = require('assert').strict;
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { performance } = require('perf_hooks');
const PG_ROOT = '/tmp/od-public-ghost-pg-test/node_modules';
let pg;
try { pg = require(path.join(PG_ROOT, 'pg')); } catch (_) { pg = require('pg'); }
const { Client } = pg;

const ROOT = path.join(__dirname, '..');
const DB_DIR = path.join(ROOT, 'docs/superpowers/database');
const BIN = path.join(PG_ROOT, '@embedded-postgres/darwin-x64/native/bin');
const DATA = '/tmp/od-weekend-cup-perf-20261225';
const LOG = path.join(DATA, 'server.log');
const HOST = '127.0.0.1';
const PORT = 55630;
const OUTDIR = path.join(ROOT, 'docs/superpowers/evidence/weekend-cup');
fs.mkdirSync(OUTDIR, { recursive: true });
const OUT = path.join(OUTDIR, 'perf-query-cost.json');

function run(bin, args) { return execFileSync(path.join(BIN, bin), args, { stdio: 'pipe' }).toString(); }
function sha256(buf) { return crypto.createHash('sha256').update(buf).digest('hex'); }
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
function bodyOf(sql, name) {
  const m = sql.match(new RegExp('CREATE FUNCTION public\\.' + name + '[\\s\\S]*?AS \\$body\\$([\\s\\S]*?)\\$body\\$'));
  if (!m) throw new Error('NO_BODY_' + name);
  return m[1];
}
function median(a) { const s = [...a].sort((x, y) => x - y); const m = Math.floor(s.length / 2); return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; }
function round(n, d = 2) { return Math.round(n * 10 ** d) / 10 ** d; }
function flattenPlan(node, out = {}, depth = 0) {
  const t = node['Node Type'];
  out[t] = out[t] || { nodes: 0, maxActualRows: 0, maxTotalMs: 0 };
  out[t].nodes++;
  if (node['Actual Rows'] != null) out[t].maxActualRows = Math.max(out[t].maxActualRows, node['Actual Rows']);
  if (node['Actual Total Time'] != null) out[t].maxTotalMs = Math.max(out[t].maxTotalMs, node['Actual Total Time']);
  for (const ch of node.Plans || []) flattenPlan(ch, out, depth + 1);
  return out;
}

(async () => {
  const t0 = Date.now();
  try { run('pg_ctl', ['-D', DATA, '-m', 'immediate', 'stop']); } catch (_) {}
  fs.rmSync(DATA, { recursive: true, force: true });
  fs.mkdirSync(DATA, { recursive: true });
  run('initdb', ['-D', DATA, '--auth=trust', '-U', 'postgres', '--no-locale', '-E', 'UTF8']);
  run('pg_ctl', ['-D', DATA, '-o', `-p ${PORT} -h ${HOST} -k ${DATA}`, '-l', LOG, 'start']);
  const c = new Client({ host: HOST, port: PORT, user: 'postgres', database: 'postgres' });
  await c.connect();
  const report = { env: {}, migration: {}, scales: [], notes: [] };
  try {
    report.env.pg = (await c.query('SELECT version() AS v')).rows[0].v;
    report.env.settings = (await c.query(`SELECT current_setting('work_mem') AS work_mem, current_setting('shared_buffers') AS shared_buffers,
      current_setting('max_connections') AS max_connections, current_setting('statement_timeout') AS statement_timeout,
      current_setting('TimeZone') AS time_zone`)).rows[0];
    report.env.machine = { platform: process.platform, arch: process.arch, cpus: require('os').cpus().length, totalMemMB: Math.round(require('os').totalmem() / 1048576) };
    await c.query('CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN');
    for (const s of splitSql(fs.readFileSync(path.join(DB_DIR, '001_tables_and_rls.sql'), 'utf8'))) await c.query(s);
    const migPath = path.join(DB_DIR, '011_weekend_cup.sql');
    const migText = fs.readFileSync(migPath, 'utf8');
    report.migration.sha256 = sha256(migText);
    const blocks = splitSql(migText);
    for (const b of blocks) await c.query(b);
    report.migration.blocks = blocks.length;

    // 三站：2026-12-25/26/27（周五六日，与当前系统北京日期同周），用于 p_at = 2026-12-28 00:10:01+08 已结束条件与真实 get_weekend_cup 的 now()。
    const cids = [];
    for (const d of ['2026-12-25', '2026-12-26', '2026-12-27']) {
      const s = new Date(d + 'T00:00:00+08:00').toISOString();
      const e = new Date(new Date(d + 'T00:00:00+08:00').getTime() + 86400000).toISOString();
      const r = await c.query(`INSERT INTO public.challenges(challenge_date,version,map_code,climate,difficulty,start_at,end_at)
        VALUES ($1::date,1,'R1-0000001','clear',1,$2::timestamptz,$3::timestamptz) RETURNING id`, [d, s, e]);
      cids.push(Number(r.rows[0].id));
    }

    const body = bodyOf(migText, 'weekend_cup_snapshot');
    const pAtLiteral = "TIMESTAMPTZ '2026-12-28T00:10:01+08:00'";
    async function explainFor(key) {
      const sql = body
        .replace(/\bp_at\b/g, pAtLiteral)
        .replace(/\bp_player_key\b/g, `'${key.replace(/'/g, "''")}'`);
      const r = await c.query('EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ' + sql);
      const j = r.rows[0]['QUERY PLAN'][0];
      return {
        planningMs: j['Planning Time'], executionMs: j['Execution Time'],
        totalCost: j.Plan['Total Cost'], planRows: j.Plan['Plan Rows'], actualRows: j.Plan['Actual Rows'],
        nodeTypes: flattenPlan(j.Plan),
        fullPlan: j.Plan,
      };
    }
    async function measure(N) {
      const started = Date.now();
      await c.query('TRUNCATE public.daily_best');
      await c.query(`INSERT INTO public.daily_best(challenge_id,player_key,time_ms)
        SELECT cl.id, 'PERF_PLAYER_' || lpad(i::text,6,'0') || '_X', 30000 + ((i * 7) % 60000)
        FROM public.challenges cl CROSS JOIN generate_series(1,$1::int) i
        WHERE cl.id = ANY($2::bigint[])`, [N, cids]);
      await c.query('ANALYZE public.daily_best');
      await c.query('ANALYZE public.challenges');
      const meta = (await c.query(`SELECT count(*)::bigint AS rows, pg_size_pretty(pg_total_relation_size('public.daily_best'::regclass)) AS size_pretty,
        pg_total_relation_size('public.daily_best'::regclass) AS size_bytes FROM public.daily_best`)).rows[0];
      const key = 'PERF_PLAYER_' + String(Math.min(N, 25000)).padStart(6, '0') + '_X';
      // 预热 2 次 + 采样 5 次（persistent connection，role anon）
      await c.query('SET ROLE anon');
      const rpcMs = [];
      let outBytes = 0, last = null;
      for (let i = 0; i < 7; i++) {
        const s = performance.now();
        const r = await c.query('SELECT public.get_weekend_cup($1::text) AS v', [key]);
        const ms = performance.now() - s;
        last = r.rows[0].v;
        if (i >= 2) rpcMs.push(ms);
        outBytes = Buffer.byteLength(JSON.stringify(last));
      }
      await c.query('RESET ROLE');
      const explain = await explainFor(key);
      const result = {
        playersPerStage: N, totalDailyBestRows: Number(meta.rows), tableSize: meta.size_pretty, tableBytes: Number(meta.size_bytes),
        rpcMs: { median: round(median(rpcMs)), min: round(Math.min(...rpcMs)), max: round(Math.max(...rpcMs)), samples: rpcMs.map(x => round(x)) },
        responseBytes: outBytes, leaderboardRows: last.leaderboard.length, hasMine: !!last.mine, mineRank: last.mine && last.mine.rank,
        explain: { planningMs: round(explain.planningMs), executionMs: round(explain.executionMs), totalCost: round(explain.totalCost, 1),
          planRows: explain.planRows, actualRows: explain.actualRows, nodeTypes: explain.nodeTypes, fullPlan: explain.fullPlan },
        loadAndAnalyzeMs: Date.now() - started,
      };
      report.scales.push(result);
      return result;
    }
    for (const n of [100, 1000, 10000, 50000]) {
      const r = await measure(n);
      console.log(`N=${n} rows=${r.totalDailyBestRows} rpcMedian=${r.rpcMs.median}ms explainExec=${r.explain.executionMs}ms out=${r.responseBytes}B size=${r.tableSize}`);
    }
    report.notes = [
      'LIMIT 10 只限制最终返回的榜单行数；服务端仍需对三站全部 daily_best 行做扫描、分站窗口 rank()、按游客聚合与整体 rank() 排序，成本随三站参与行数增长。',
      '以上为本机隔离 PostgreSQL 17.10 合成数据的中位数与 EXPLAIN ANALYZE 结果，不等同于云端 17.11 的实例规格、并发、缓存与网络表现。',
      '平台请求/响应上限、数据库容量与资源点计费、PostgREST/网关超时与限流、赛题人工续期机制仍未核实；不能由有限返回条数推断服务端计算成本有上限。',
    ];
    report.elapsedMs = Date.now() - t0;
    fs.writeFileSync(OUT, JSON.stringify(report, null, 2));
    console.log(`DONE ${path.relative(ROOT, OUT)} in ${(report.elapsedMs / 1000).toFixed(1)}s`);
  } finally {
    await c.end().catch(() => {});
  }
})().catch(e => {
  console.error(e);
  process.exitCode = 1;
}).finally(() => {
  try { run('pg_ctl', ['-D', DATA, '-m', 'immediate', 'stop']); } catch (_) {}
  try { fs.rmSync(DATA, { recursive: true, force: true }); } catch (_) {}
});
