// node tests/renewal-sql-20261225.cjs
// 每日赛题续期 005（2027-01-07 ~ 2027-01-24，共 18 天）隔离库实跑验证。
// 安全约束：仅使用本机回环地址的临时 embedded PostgreSQL 17.10；不连接任何云端/生产库；
//          不访问真实账号/成绩；不部署、不提交；旧赛题与合成玩家数据逐行哈希核对不变。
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
const BIN = path.join(PG_ROOT, '@embedded-postgres/darwin-x64/native/bin');
const DATA = '/tmp/od-renew-20261225-pg';
const LOG = path.join(DATA, 'server.log');
const PORT = 55435;
const HOST = '127.0.0.1';
const ROOT = path.join(__dirname, '..');
const DB_ROOT = path.join(ROOT, 'docs', 'superpowers', 'database');
const SEED_SQL = path.join(DB_ROOT, 'seed', '005_renew_challenges_20270107_20270124.sql');
const ROLLBACK_SQL = path.join(DB_ROOT, 'seed', '005_renew_challenges_20270107_20270124_rollback.sql');
const OUTDIR = path.join(ROOT, 'docs', 'superpowers', 'evidence', 'challenge-renewal-20261225');
const OUT = path.join(OUTDIR, 'isolated-verification.json');
fs.mkdirSync(OUTDIR, { recursive: true });

const results = [];
const meta = {
  pgVersion: null,
  sourceSha256: null,
  seedSqlSha256: sha256File(SEED_SQL),
  rollbackSqlSha256: sha256File(ROLLBACK_SQL),
  dataDir: DATA,
  startedAt: new Date().toISOString(),
  summary: {},
};
function sha256File(p) { return crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex'); }
function sha256(v) { return crypto.createHash('sha256').update(v).digest('hex'); }
function addDays(dateStr, n) {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}
function seedOf(dateStr) {
  return 1000000 + Math.round((Date.parse(dateStr + 'T00:00:00Z') - Date.parse('2026-01-01T00:00:00Z')) / 86400000);
}
function codeOf(dateStr) {
  return 'R1-' + seedOf(dateStr).toString(36).toUpperCase().padStart(7, '0');
}
function bjMidnight(dateStr) { return Date.parse(dateStr + 'T00:00:00+08:00'); }
function fmtDate(v) {
  if (v instanceof Date) return `${v.getFullYear()}-${String(v.getMonth() + 1).padStart(2, '0')}-${String(v.getDate()).padStart(2, '0')}`;
  return String(v).slice(0, 10);
}
function rowKey(r) {
  return [fmtDate(r.challenge_date), r.version, r.map_code, r.climate, r.difficulty,
    new Date(r.start_at).getTime(), new Date(r.end_at).getTime()].join('|');
}
function fullRows(rows) {
  return JSON.stringify(rows.map(r => {
    const o = {};
    for (const k of Object.keys(r).sort()) o[k] = r[k] instanceof Date ? r[k].toISOString() : r[k];
    return o;
  }));
}
async function step(name, fn) {
  try {
    await fn();
    results.push({ name, ok: true });
    console.log('PASS ' + name);
  } catch (e) {
    results.push({ name, ok: false, error: String(e && e.message || e), stack: String(e && e.stack || '').split('\n').slice(1, 4) });
    console.log('FAIL ' + name + ' :: ' + (e && e.message || e));
    throw e;
  }
}
function run(bin, args) { return execFileSync(path.join(BIN, bin), args, { stdio: 'pipe' }).toString(); }
function ensureStopped() { try { run('pg_ctl', ['-D', DATA, '-m', 'immediate', 'stop']); } catch (_) {} }
function freshCluster() {
  ensureStopped();
  fs.rmSync(DATA, { recursive: true, force: true });
  fs.mkdirSync(DATA, { recursive: true });
  run('initdb', ['-D', DATA, '--auth=trust', '-U', 'postgres', '--no-locale', '-E', 'UTF8']);
  run('pg_ctl', ['-D', DATA, '-o', `-p ${PORT} -h ${HOST} -k ${DATA}`, '-l', LOG, 'start']);
}
function stripAndSplit(text) {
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
    if (cleaned[i] === ';') {
      if (cur.trim()) out.push(cur.trim());
      cur = ''; i++; continue;
    }
    cur += cleaned[i]; i++;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}
async function execMany(client, statements) { for (const s of statements) await client.query(s); }
async function snapshot(c, table, orderBy = 'id') {
  const r = await c.query(`SELECT * FROM ${table} ORDER BY ${orderBy}`);
  return { rows: r.rowCount, sha256: sha256(fullRows(r.rows)), rowsRaw: r.rows };
}
async function challengeAt(c, ts) {
  const r = await c.query(`SELECT id, map_code FROM challenges
    WHERE version=1 AND $1::timestamptz >= start_at AND $1::timestamptz <= end_at
    ORDER BY id DESC LIMIT 1`, [ts]);
  return r.rows[0] || null;
}

async function main() {
  meta.sourceSha256 = sha256File(path.join(ROOT, 'overdrive.html'));
  freshCluster();
  const c = new Client({ host: HOST, port: PORT, user: 'postgres', database: 'postgres' });
  await c.connect();
  try {
    meta.pgVersion = (await c.query('SHOW server_version')).rows[0].server_version;

    await step('A 环境与基线：PG17.10、001/003 结构、与线上同构 21 行（id 3–23，12-17~2027-01-06）及合成旧数据', async () => {
      await c.query(`DO $$ BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon NOLOGIN; END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
      END $$`);
      await execMany(c, stripAndSplit(fs.readFileSync(path.join(DB_ROOT, '001_tables_and_rls.sql'), 'utf8')));
      await execMany(c, stripAndSplit(fs.readFileSync(path.join(DB_ROOT, '003_current_challenge.sql'), 'utf8')));
      const baselineDates = [];
      for (let d = '2026-12-17'; d <= '2027-01-06'; d = addDays(d, 1)) baselineDates.push(d);
      assert.equal(baselineDates.length, 21);
      let id = 3;
      for (const d of baselineDates) {
        await c.query(`INSERT INTO challenges (id, challenge_date, version, map_code, climate, difficulty, start_at, end_at)
          OVERRIDING SYSTEM VALUE VALUES ($1,$2,1,$3,'clear',1,$4::timestamptz,$5::timestamptz)`,
          [id, d, codeOf(d), `${d} 00:00:00+08`, `${addDays(d, 1)} 00:00:00+08`]);
        id++;
      }
      assert.equal(id - 1, 23);
      await c.query(`SELECT setval(pg_get_serial_sequence('challenges','id'), 23, true)`);
      // 合成旧数据：数量与线上当前聚合一致（submissions=14 / daily_best=8 / entries=20），不涉及真实玩家。
      for (let i = 0; i < 14; i++) {
        const cid = 3 + (i % 9);
        const code = (await c.query('SELECT map_code FROM challenges WHERE id=$1', [cid])).rows[0].map_code;
        const sid = `11111111-1111-4111-8111-${String(i + 1).padStart(12, '0')}`;
        await c.query(`INSERT INTO submissions (challenge_id, player_key, submission_id, time_ms, map_code, samples)
          VALUES ($1,$2,$3,$4,$5,'[[0,0,0,0]]'::jsonb)`, [cid, `ISO_SUB_P${String(i + 1).padStart(2, '0')}`, sid, 50000 + i, code]);
      }
      for (let i = 0; i < 8; i++) {
        const cid = 3 + (i % 8);
        await c.query(`INSERT INTO daily_best (challenge_id, player_key, time_ms) VALUES ($1,$2,$3)`,
          [cid, `ISO_BEST_P${String(i + 1).padStart(2, '0')}`, 51000 + i]);
      }
      for (let i = 0; i < 20; i++) {
        const cid = 3 + (i % 9);
        await c.query(`INSERT INTO entries (challenge_id, player_key, token) VALUES ($1,$2,$3)`,
          [cid, `ISO_ENTRY_P${String(i + 1).padStart(2, '0')}`, `ISO_TOKEN_${String(i + 1).padStart(2, '0')}`]);
      }
      const cov = await c.query(`SELECT count(*)::int n, min(challenge_date) lo, max(challenge_date) hi FROM challenges`);
      assert.equal(cov.rows[0].n, 21);
      assert.equal(fmtDate(cov.rows[0].lo), '2026-12-17');
      assert.equal(fmtDate(cov.rows[0].hi), '2027-01-06');
      const gaps = await c.query(`SELECT d::date AS missing FROM generate_series(DATE '2026-12-17', DATE '2027-01-06', interval '1 day') d
        WHERE NOT EXISTS (SELECT 1 FROM challenges ch WHERE ch.challenge_date=d::date)`);
      assert.equal(gaps.rowCount, 0);
      for (const r of (await c.query('SELECT * FROM challenges ORDER BY id')).rows) {
        assert.equal(r.map_code, codeOf(fmtDate(r.challenge_date)));
        assert.match(r.map_code, /^R1-[0-9A-Z]{7}$/);
        assert.ok(seedOf(fmtDate(r.challenge_date)) <= 0xffffffff);
      }
      const counts = await c.query(`SELECT (SELECT count(*) FROM submissions)::int s,
        (SELECT count(*) FROM daily_best)::int b, (SELECT count(*) FROM entries)::int e`);
      assert.deepEqual(counts.rows[0], { s: 14, b: 8, e: 20 });
      meta.baseline = {
        challenges: await snapshot(c, 'challenges'),
        submissions: await snapshot(c, 'submissions'),
        daily_best: await snapshot(c, 'daily_best'),
        entries: await snapshot(c, 'entries'),
      };
      meta.baselineHashes = {
        challenges: meta.baseline.challenges.sha256,
        submissions: meta.baseline.submissions.sha256,
        daily_best: meta.baseline.daily_best.sha256,
        entries: meta.baseline.entries.sha256,
      };
    });

    const seedStatements = stripAndSplit(fs.readFileSync(SEED_SQL, 'utf8'));
    const rollbackStatements = stripAndSplit(fs.readFileSync(ROLLBACK_SQL, 'utf8'));
    await step('B SQL 文本边界：正向仅单条 INSERT、回滚仅单条 DELETE，均不含 UPDATE 或其他 DML', async () => {
      assert.equal(seedStatements.length, 1);
      assert.equal(rollbackStatements.length, 1);
      assert.match(seedStatements[0], /^INSERT INTO challenges\b/i);
      assert.match(rollbackStatements[0], /^DELETE FROM challenges\b/i);
      const upper = seedStatements[0].toUpperCase();
      assert.ok(!/\b(UPDATE|DELETE)\b/.test(upper.replace(/'[^']*'/g, "''")), '正向 SQL 含非法 DML 关键字');
    });

    let firstForwardIds = null;
    await step('C 正向 SQL 执行：单语句 INSERT 0 18，新增 id 24–41', async () => {
      const ins = await c.query(seedStatements[0]);
      assert.equal(ins.rowCount, 18);
      const newRows = (await c.query(`SELECT id, challenge_date, version, map_code, climate, difficulty, start_at, end_at
        FROM challenges WHERE challenge_date BETWEEN DATE '2027-01-07' AND DATE '2027-01-24' ORDER BY challenge_date`)).rows;
      assert.equal(newRows.length, 18);
      firstForwardIds = newRows.map(r => Number(r.id));
      assert.deepEqual(firstForwardIds, Array.from({ length: 18 }, (_, i) => 24 + i));
    });

    await step('D 字段逐行核对：18 新行日期/version/天气/难度/算法地图码/北京时间窗口，旧 21 行与旧数据哈希不变', async () => {
      const newRows = (await c.query(`SELECT id, challenge_date, version, map_code, climate, difficulty, start_at, end_at
        FROM challenges WHERE challenge_date BETWEEN DATE '2027-01-07' AND DATE '2027-01-24' ORDER BY challenge_date`)).rows;
      assert.equal(newRows.length, 18);
      for (let i = 0; i < 18; i++) {
        const date = addDays('2027-01-07', i);
        const r = newRows[i];
        assert.equal(fmtDate(r.challenge_date), date);
        assert.equal(number(r.id), 24 + i);
        assert.equal(r.version, 1);
        assert.equal(r.climate, 'clear');
        assert.equal(r.difficulty, 1);
        assert.equal(r.map_code, codeOf(date));
        assert.match(r.map_code, /^R1-[0-9A-Z]{7}$/);
        assert.ok(seedOf(date) <= 0xffffffff);
        assert.equal(new Date(r.start_at).getTime(), bjMidnight(date));
        assert.equal(new Date(r.end_at).getTime(), bjMidnight(addDays(date, 1)));
      }
      const oldSnap = await snapshot(c, 'challenges WHERE id <= 23');
      assert.equal(oldSnap.rows, 21);
      assert.equal(oldSnap.sha256, meta.baselineHashes.challenges.replace(/^$/, ''));
      // 基线 snapshot 包含全表，重新按 id<=23 计算可能相同；分开用 rowKey 逐行核对并比对全表旧行哈希。
      const allOldRows = (await c.query('SELECT id, challenge_date, version, map_code, climate, difficulty, start_at, end_at, created_at FROM challenges WHERE id <= 23 ORDER BY id')).rows;
      const baselineOldRows = meta.baseline.challenges.rowsRaw.filter(r => Number(r.id) <= 23);
      assert.deepEqual(allOldRows.map(r => rowKey(r)), baselineOldRows.map(r => rowKey(r)));
      for (const t of ['submissions', 'daily_best', 'entries']) {
        const s = await snapshot(c, t);
        assert.equal(s.sha256, meta.baselineHashes[t], `${t} 旧数据被改动`);
        assert.equal(s.rows, meta.baseline[t].rows);
      }
      meta.afterForward = {
        challenges: await snapshot(c, 'challenges'),
        oldChallengeRows: oldSnap.rows,
        oldRowsUnchanged: true,
      };
    });

    await step('E 覆盖与周末杯：39 行连续 2026-12-17~2027-01-24 无缺口；2026-12-25~2027-01-24 共 15 个周五至周日全部存在', async () => {
      const cov = await c.query(`SELECT count(*)::int n, min(challenge_date) lo, max(challenge_date) hi FROM challenges`);
      assert.equal(cov.rows[0].n, 39);
      assert.equal(fmtDate(cov.rows[0].lo), '2026-12-17');
      assert.equal(fmtDate(cov.rows[0].hi), '2027-01-24');
      const gaps = await c.query(`SELECT d::date AS missing FROM generate_series(DATE '2026-12-17', DATE '2027-01-24', interval '1 day') d
        WHERE NOT EXISTS (SELECT 1 FROM challenges ch WHERE ch.challenge_date=d::date)`);
      assert.equal(gaps.rowCount, 0);
      const weekends = await c.query(`SELECT d::date AS day FROM generate_series(DATE '2026-12-25', DATE '2027-01-24', interval '1 day') d
        WHERE extract(isodow FROM d) IN (5,6,7) AND NOT EXISTS (SELECT 1 FROM challenges ch WHERE ch.challenge_date=d::date AND ch.version=1)
        ORDER BY 1`);
      assert.equal(weekends.rowCount, 0);
      const wkCount = await c.query(`SELECT count(*)::int n FROM generate_series(DATE '2026-12-25', DATE '2027-01-24', interval '1 day') d
        WHERE extract(isodow FROM d) IN (5,6,7)`);
      assert.equal(wkCount.rows[0].n, 15);
      const byWeek = await c.query(`SELECT to_char(date_trunc('week', challenge_date), 'IYYY-"W"IW') AS iso_week, count(*)::int n
        FROM challenges WHERE challenge_date >= DATE '2026-12-25' AND extract(isodow FROM challenge_date) IN (5,6,7)
        GROUP BY 1 ORDER BY 1`);
      assert.ok(byWeek.rows.length >= 5 && byWeek.rows.slice(0, 5).every(r => r.n === 3));
      meta.weekendCoverage = { weekendDays: 15, byIsoWeek: byWeek.rows };
    });

    await step('F current_challenge 行为：今日仍 id=11/R1-000LFVQ；旧末日与新首日边界正确；新末日在窗口内；到期返回 null', async () => {
      const real = await c.query('SELECT current_challenge() AS c');
      assert.equal(Number(real.rows[0].c.id), 11);
      assert.equal(real.rows[0].c.map_code, 'R1-000LFVQ');
      const todaySim = await challengeAt(c, '2026-12-25 12:00:00+08');
      assert.equal(Number(todaySim.id), 11);
      const lastOld = await challengeAt(c, '2027-01-06 12:00:00+08');
      assert.equal(Number(lastOld.id), 23);
      assert.equal(lastOld.map_code, 'R1-000LFW2');
      const firstNewBoundary = await challengeAt(c, '2027-01-07 00:00:00+08');
      assert.equal(Number(firstNewBoundary.id), 24);
      assert.equal(firstNewBoundary.map_code, 'R1-000LFW3');
      const lastNew = await challengeAt(c, '2027-01-24 23:59:59+08');
      assert.equal(Number(lastNew.id), 41);
      assert.equal(lastNew.map_code, 'R1-000LFWK');
      // end_at 在 current_challenge() 中为闭区间（now() <= end_at）：恰好 00:00:00 仍命中末站，次日 00:00:01 起为 null。
      const endInclusive = await challengeAt(c, '2027-01-25 00:00:00+08');
      assert.equal(Number(endInclusive.id), 41);
      const expired = await challengeAt(c, '2027-01-25 00:00:01+08');
      assert.equal(expired, null);
      meta.currentChallenge = {
        realNow: real.rows[0].c,
        boundaries: {
          today: todaySim, lastOld, firstNewBoundary, lastNew, endInclusive, expired,
        },
      };
    });

    await step('G 防重：重复执行正向 SQL 报唯一约束 23505，39 行不变', async () => {
      let code = null;
      try { await c.query(seedStatements[0]); } catch (e) { code = e.code; }
      assert.equal(code, '23505');
      assert.equal((await c.query('SELECT count(*)::int n FROM challenges')).rows[0].n, 39);
    });

    await step('H 回滚 SQL：新日期无引用时 DELETE 0 18，恢复 21 行，旧赛题/旧合成数据哈希不变', async () => {
      for (const t of ['submissions', 'entries', 'daily_best']) {
        const r = await c.query(`SELECT count(*)::int n FROM ${t} s JOIN challenges ch ON ch.id=s.challenge_id
          WHERE ch.challenge_date BETWEEN DATE '2027-01-07' AND DATE '2027-01-24'`);
        assert.equal(r.rows[0].n, 0, `${t} 不应存在新日期引用`);
      }
      const del = await c.query(rollbackStatements[0]);
      assert.equal(del.rowCount, 18);
      assert.equal((await c.query('SELECT count(*)::int n FROM challenges')).rows[0].n, 21);
      const chOld = await snapshot(c, 'challenges');
      assert.equal(chOld.sha256, meta.baselineHashes.challenges, '回滚后旧赛题哈希不一致');
      for (const t of ['submissions', 'daily_best', 'entries']) {
        assert.equal((await snapshot(c, t)).sha256, meta.baselineHashes[t], `回滚后 ${t} 不一致`);
      }
    });

    await step('I 回滚守护：重新应用后对新日期造 submission/entry/daily_best 引用各一条，只删无引用 15 行；移除引用后删净 3 行', async () => {
      const ins2 = await c.query(seedStatements[0]);
      assert.equal(ins2.rowCount, 18);
      assert.equal((await c.query('SELECT count(*)::int n FROM challenges')).rows[0].n, 39);
      const c15 = (await c.query(`SELECT id, map_code FROM challenges WHERE challenge_date=DATE '2027-01-15'`)).rows[0];
      const c16 = (await c.query(`SELECT id, map_code FROM challenges WHERE challenge_date=DATE '2027-01-16'`)).rows[0];
      const c17 = (await c.query(`SELECT id, map_code FROM challenges WHERE challenge_date=DATE '2027-01-17'`)).rows[0];
      await c.query(`INSERT INTO submissions (challenge_id, player_key, submission_id, time_ms, map_code, samples)
        VALUES ($1,'ISO_GUARD_SUB','22222222-2222-4222-8222-222222222222',52000,$2,'[]'::jsonb)`, [c15.id, c15.map_code]);
      await c.query(`INSERT INTO entries (challenge_id, player_key, token) VALUES ($1,'ISO_GUARD_ENTRY','ISO_GUARD_TOKEN')`, [c16.id]);
      await c.query(`INSERT INTO daily_best (challenge_id, player_key, time_ms) VALUES ($1,'ISO_GUARD_BEST',53000)`, [c17.id]);
      const guarded = await c.query(rollbackStatements[0]);
      assert.equal(guarded.rowCount, 15, `有引用时应删 15 行，实得 ${guarded.rowCount}`);
      const remain = (await c.query(`SELECT challenge_date FROM challenges WHERE challenge_date BETWEEN DATE '2027-01-07' AND DATE '2027-01-24' ORDER BY challenge_date`)).rows.map(r => fmtDate(r.challenge_date));
      assert.deepEqual(remain, ['2027-01-15', '2027-01-16', '2027-01-17']);
      // 旧 21 行仍逐字未变
      const oldRows = (await c.query('SELECT id, challenge_date, version, map_code, climate, difficulty, start_at, end_at, created_at FROM challenges WHERE id <= 23 ORDER BY id')).rows;
      assert.deepEqual(oldRows.map(rowKey), meta.baseline.challenges.rowsRaw.filter(r => Number(r.id) <= 23).map(rowKey));
      await c.query(`DELETE FROM submissions WHERE player_key='ISO_GUARD_SUB'`);
      await c.query(`DELETE FROM entries WHERE player_key='ISO_GUARD_ENTRY'`);
      await c.query(`DELETE FROM daily_best WHERE player_key='ISO_GUARD_BEST'`);
      const finalDel = await c.query(rollbackStatements[0]);
      assert.equal(finalDel.rowCount, 3);
      assert.equal((await c.query('SELECT count(*)::int n FROM challenges')).rows[0].n, 21);
      assert.equal((await snapshot(c, 'challenges')).sha256, meta.baselineHashes.challenges);
      for (const t of ['submissions', 'daily_best', 'entries']) {
        assert.equal((await snapshot(c, t)).sha256, meta.baselineHashes[t], `守护测试后 ${t} 不一致`);
      }
    });

    await step('J 序列与结构边界：回滚不重置 IDENTITY，重放 id 递增且不冲突；旧行 id/created_at 未改', async () => {
      const seq = await c.query(`SELECT last_value::bigint AS last_value FROM challenges_id_seq`);
      assert.ok(Number(seq.rows[0].last_value) >= 41, '序列应保持已消耗值，不回退');
      const old = await c.query('SELECT id, created_at FROM challenges ORDER BY id');
      const base = meta.baseline.challenges.rowsRaw.filter(r => Number(r.id) <= 23);
      assert.deepEqual(old.rows.map(r => [Number(r.id), new Date(r.created_at).toISOString()]),
        base.map(r => [Number(r.id), new Date(r.created_at).toISOString()]));
      meta.sequenceAfter = Number(seq.rows[0].last_value);
    });

    meta.summary = { total: results.length, passed: results.filter(r => r.ok).length, failed: results.filter(r => !r.ok).length };
    meta.results = results;
    meta.status = 'passed';
  } finally {
    await c.end().catch(() => {});
    ensureStopped();
  }
}
function number(v) { return typeof v === 'bigint' ? Number(v) : Number(v); }

main().then(() => {
  meta.finishedAt = new Date().toISOString();
  fs.writeFileSync(OUT, JSON.stringify(meta, null, 2));
  console.log(`\n== ${results.length}/${results.length} 隔离库续期验证通过 ==`);
}).catch(e => {
  meta.status = 'failed';
  meta.error = String(e && e.stack || e);
  meta.finishedAt = new Date().toISOString();
  meta.summary = { total: results.length, passed: results.filter(r => r.ok).length, failed: results.filter(r => !r.ok).length };
  fs.writeFileSync(OUT, JSON.stringify({ ...meta, results }, null, 2));
  console.error('\n== 验证失败 ==\n' + (e && e.stack || e));
  process.exitCode = 1;
});
