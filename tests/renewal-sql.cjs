// node tests/renewal-sql.cjs
// 每日赛题续期 SQL 的隔离库实跑验证：验证 004 正向 SQL 与回滚 SQL 的可执行性、边界与守护条件。
//
// 安全约束：
// - 仅使用本机回环地址的临时 embedded PostgreSQL（127.0.0.1:55434），拒绝任何远端/生产库。
// - 每次运行先销毁并重建独立 data dir（/tmp/od-renew-pg-20261217），与云端完全隔离。
// - 不访问 WorkBuddy 云服务、不写生产库、不部署、不改线上数据。
//
// 依赖（与 tests/submit-result-concurrency.cjs 同一套，装于 /tmp 不写入项目清单）：
//   pg + @embedded-postgres/darwin-x64
//   require 优先项目内 pg，回退 /tmp/od-pg-test/node_modules/pg。
//
// 验证项：
//   A 基线：灌入与云端一致的 7 行（id 3-9，12-17~12-23），setval 到 9。
//   B 正向：执行 004 正向 SQL，预期 INSERT 0 14，新行 id 10-23。
//   C 覆盖：21 行、min=12-17、max=2027-01-06、generate_series 逐日无缺口。
//   D 字段：14 新行逐行 version=1/clear/1、map_code 与算法一致、窗口为北京时间自然日。
//   E 旧数据：基线 7 行逐字未变（challenge_date/version/map_code/climate/difficulty/start_at/end_at）。
//   F current_challenge：今日（真实 now）仍返回 id=3/R1-000LFVI；跨日边界与次日切换正确；到期后 null。
//   G 防重：重复执行 004 报 23505（唯一约束保护，非覆盖）。
//   H 回滚：先只读确认无成绩引用，执行回滚 SQL 预期 DELETE 0 14，回到 7 行且旧数据未变。
//   I 守护：给一天造一条 submission 引用后回滚，该行不被删；移除引用后回滚删净。

'use strict';
const assert = require('assert').strict;
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

let pg;
try { pg = require('pg'); } catch (_) { pg = require('/tmp/od-pg-test/node_modules/pg'); }
const { Client } = pg;

const BIN = '/tmp/od-pg-test/node_modules/@embedded-postgres/darwin-x64/native/bin';
const DATA = '/tmp/od-renew-pg-20261217';
const LOG = path.join(DATA, 'server.log');
const PORT = 55434;
const HOST = '127.0.0.1';
const ROOT = path.join(__dirname, '..', 'docs', 'superpowers', 'database');
const SEED_SQL = path.join(ROOT, 'seed', '004_renew_challenges_20261224_20270106.sql');
const ROLLBACK_SQL = path.join(ROOT, 'seed', '004_renew_challenges_20261224_20270106_rollback.sql');

function run(bin, args) {
  return execFileSync(path.join(BIN, bin), args, { stdio: 'pipe' }).toString();
}
function ensureStopped() {
  try { run('pg_ctl', ['-D', DATA, '-m', 'immediate', 'stop']); } catch (_) { /* not running */ }
}
function freshCluster() {
  ensureStopped();
  if (fs.existsSync(DATA)) fs.rmSync(DATA, { recursive: true, force: true });
  fs.mkdirSync(DATA, { recursive: true });
  run('initdb', ['-D', DATA, '--auth=trust', '-U', 'postgres', '--no-locale', '-E', 'UTF8']);
  run('pg_ctl', ['-D', DATA, '-o', `-p ${PORT} -h ${HOST} -k ${DATA}`, '-l', LOG, 'start']);
}
function stripAndSplit(text) {
  const cleaned = text.split('\n').filter(l => !l.trim().startsWith('--')).join('\n');
  const out = [];
  let cur = '', tag = null, i = 0;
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
async function execMany(client, statements) {
  for (const s of statements) await client.query(s);
}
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
function bjMidnight(dateStr) {
  return Date.parse(dateStr + 'T00:00:00+08:00');
}
// pg 驱动把 DATE 解析为本地 Date；用本地日期组件还原 YYYY-MM-DD，避免时区/字符串差异。
function fmtDate(v) {
  if (v instanceof Date) {
    return `${v.getFullYear()}-${String(v.getMonth() + 1).padStart(2, '0')}-${String(v.getDate()).padStart(2, '0')}`;
  }
  return String(v);
}
function rowKey(r) {
  return [fmtDate(r.challenge_date), r.version, r.map_code, r.climate, r.difficulty,
    new Date(r.start_at).getTime(), new Date(r.end_at).getTime()].join('|');
}

const CLIENT_CFG = { host: HOST, port: PORT, user: 'postgres', database: 'postgres' };

async function main() {
  console.log('== 隔离库续期 SQL 实跑验证 ==');
  freshCluster();
  const c = new Client(CLIENT_CFG);
  await c.connect();
  try {
    // ---- 建库对象（与云端 001/003 同构）----
    await c.query(`DO $$ BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon NOLOGIN; END IF;
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
    END $$`);
    await execMany(c, stripAndSplit(fs.readFileSync(path.join(ROOT, '001_tables_and_rls.sql'), 'utf8')));
    await execMany(c, stripAndSplit(fs.readFileSync(path.join(ROOT, '003_current_challenge.sql'), 'utf8')));

    // ---- A 基线：与云端一致的 7 行（id 3-9）----
    await c.query(`INSERT INTO challenges (id, challenge_date, version, map_code, climate, difficulty, start_at, end_at) OVERRIDING SYSTEM VALUE VALUES
      (3,'2026-12-17',1,'R1-000LFVI','clear',1,'2026-12-17 00:00:00+08','2026-12-18 00:00:00+08'),
      (4,'2026-12-18',1,'R1-000LFVJ','clear',1,'2026-12-18 00:00:00+08','2026-12-19 00:00:00+08'),
      (5,'2026-12-19',1,'R1-000LFVK','clear',1,'2026-12-19 00:00:00+08','2026-12-20 00:00:00+08'),
      (6,'2026-12-20',1,'R1-000LFVL','clear',1,'2026-12-20 00:00:00+08','2026-12-21 00:00:00+08'),
      (7,'2026-12-21',1,'R1-000LFVM','clear',1,'2026-12-21 00:00:00+08','2026-12-22 00:00:00+08'),
      (8,'2026-12-22',1,'R1-000LFVN','clear',1,'2026-12-22 00:00:00+08','2026-12-23 00:00:00+08'),
      (9,'2026-12-23',1,'R1-000LFVO','clear',1,'2026-12-23 00:00:00+08','2026-12-24 00:00:00+08')`);
    await c.query(`SELECT setval(pg_get_serial_sequence('challenges','id'), 9, true)`);
    const baselineRes = await c.query('SELECT id, challenge_date, version, map_code, climate, difficulty, start_at, end_at FROM challenges ORDER BY id');
    const baseline = new Map(baselineRes.rows.map(r => [r.id, rowKey(r)]));
    assert.equal(baseline.size, 7);
    console.log('A PASS 基线 7 行（id 3-9）就绪，sequence 已设为 9');

    const seedStatements = stripAndSplit(fs.readFileSync(SEED_SQL, 'utf8'));
    assert.equal(seedStatements.length, 1, '正向 SQL 应为单条 INSERT');

    // ---- B 正向执行 ----
    const ins = await c.query(seedStatements[0]);
    assert.equal(ins.rowCount, 14, `正向 INSERT 应为 14，实得 ${ins.rowCount}`);
    console.log('B PASS 正向 SQL 执行成功：INSERT 0 14');

    // ---- C 覆盖与缺口 ----
    const cov = await c.query(`SELECT count(*)::int AS n, min(challenge_date) AS lo, max(challenge_date) AS hi FROM challenges`);
    assert.equal(cov.rows[0].n, 21);
    assert.equal(fmtDate(cov.rows[0].lo), '2026-12-17');
    assert.equal(fmtDate(cov.rows[0].hi), '2027-01-06');
    const gaps = await c.query(`
      SELECT d::date AS missing FROM generate_series(DATE '2026-12-17', DATE '2027-01-06', INTERVAL '1 day') d
      WHERE NOT EXISTS (SELECT 1 FROM challenges ch WHERE ch.challenge_date = d::date) ORDER BY 1`);
    assert.equal(gaps.rowCount, 0, `存在缺口：${gaps.rows.map(r => r.missing)}`);
    console.log('C PASS 覆盖 21 行（12-17~2027-01-06），逐日无缺口');

    // ---- D 新行字段逐项核对 ----
    const newRows = (await c.query(`SELECT id, challenge_date, version, map_code, climate, difficulty, start_at, end_at
      FROM challenges WHERE challenge_date BETWEEN DATE '2026-12-24' AND DATE '2027-01-06' ORDER BY challenge_date`)).rows;
    assert.equal(newRows.length, 14);
    let expectId = 10;
    for (let i = 0; i < 14; i++) {
      const date = addDays('2026-12-24', i);
      const r = newRows[i];
      assert.equal(Number(r.id), expectId++, `id 应递增，第 ${i} 行`);
      assert.equal(fmtDate(r.challenge_date), date);
      assert.equal(r.version, 1);
      assert.equal(r.climate, 'clear');
      assert.equal(r.difficulty, 1);
      assert.equal(r.map_code, codeOf(date), `${date} map_code 算法不符`);
      assert.match(r.map_code, /^R1-[0-9A-Z]{7}$/);
      assert.ok(seedOf(date) <= 0xffffffff);
      assert.equal(new Date(r.start_at).getTime(), bjMidnight(date));
      assert.equal(new Date(r.end_at).getTime(), bjMidnight(addDays(date, 1)));
    }
    console.log('D PASS 14 新行字段全对：id 10-23、map_code 算法吻合、窗口为北京时间自然日');

    // ---- E 旧数据逐字未变 ----
    const recheck = await c.query('SELECT id, challenge_date, version, map_code, climate, difficulty, start_at, end_at FROM challenges WHERE id <= 9 ORDER BY id');
    for (const r of recheck.rows) assert.equal(rowKey(r), baseline.get(r.id), `基线 id=${r.id} 被改动`);
    assert.equal(recheck.rowCount, 7);
    console.log('E PASS 基线 7 行逐字未变');

    // ---- F current_challenge 行为 ----
    async function challengeAt(ts) {
      const r = await c.query(`SELECT id, map_code FROM challenges
        WHERE version=1 AND $1::timestamptz >= start_at AND $1::timestamptz <= end_at
        ORDER BY id DESC LIMIT 1`, [ts]);
      return r.rows[0] || null;
    }
    const today = await challengeAt('2026-12-17 14:42:00+08');
    assert.equal(Number(today.id), 3); assert.equal(today.map_code, 'R1-000LFVI');
    const lastOld = await challengeAt('2026-12-23 12:00:00+08');
    assert.equal(Number(lastOld.id), 9); assert.equal(lastOld.map_code, 'R1-000LFVO');
    const boundary = await challengeAt('2026-12-24 00:00:00+08');
    assert.equal(Number(boundary.id), 10, '跨日边界应切到新 id=10（ORDER BY id DESC）');
    assert.equal(boundary.map_code, 'R1-000LFVP');
    const nextDay = await challengeAt('2026-12-24 12:00:00+08');
    assert.equal(Number(nextDay.id), 10);
    const lastNew = await challengeAt('2027-01-06 12:00:00+08');
    assert.equal(Number(lastNew.id), 23); assert.equal(lastNew.map_code, 'R1-000LFW2');
    const expired = await challengeAt('2027-01-07 00:00:01+08');
    assert.equal(expired, null, '覆盖期结束后应返回 null');
    // 真实函数（云端已部署版）今日行为
    const fnRes = await c.query('SELECT current_challenge() AS c');
    assert.equal(Number(fnRes.rows[0].c.id), 3);
    console.log('F PASS current_challenge：今日仍 id=3；12-24 边界切 id=10；末日 id=23；到期 null');

    // ---- G 防重 ----
    let dupCode = null;
    try { await c.query(seedStatements[0]); } catch (e) { dupCode = e.code; }
    assert.equal(dupCode, '23505', `重复执行应报唯一约束冲突，实得 ${dupCode}`);
    const afterDup = await c.query('SELECT count(*)::int AS n FROM challenges');
    assert.equal(afterDup.rows[0].n, 21);
    console.log('G PASS 重复执行报 23505，行数不变（21），不覆盖');

    // ---- H 回滚（先只读复核引用）----
    for (const t of ['submissions', 'entries', 'daily_best']) {
      const r = await c.query(`SELECT count(*)::int AS n FROM ${t} s JOIN challenges ch ON ch.id=s.challenge_id WHERE ch.challenge_date BETWEEN DATE '2026-12-24' AND DATE '2027-01-06'`);
      assert.equal(r.rows[0].n, 0, `${t} 存在引用，不应回滚`);
    }
    const rollbackStatements = stripAndSplit(fs.readFileSync(ROLLBACK_SQL, 'utf8'));
    assert.equal(rollbackStatements.length, 1, '回滚 SQL 应为单条 DELETE');
    const del = await c.query(rollbackStatements[0]);
    assert.equal(del.rowCount, 14, `回滚 DELETE 应为 14，实得 ${del.rowCount}`);
    const afterRollback = await c.query('SELECT id, challenge_date, version, map_code, climate, difficulty, start_at, end_at FROM challenges ORDER BY id');
    assert.equal(afterRollback.rowCount, 7);
    for (const r of afterRollback.rows) assert.equal(rowKey(r), baseline.get(r.id), '回滚后基线被改动');
    console.log('H PASS 回滚 SQL：DELETE 0 14，回到 7 行且基线逐字未变');

    // ---- I 守护条件：造一条 submission 引用 ----
    await c.query(seedStatements[0]);
    const target = (await c.query(`SELECT id, map_code FROM challenges WHERE challenge_date = DATE '2026-12-30'`)).rows[0];
    assert.ok(target);
    await c.query(`INSERT INTO submissions (challenge_id, player_key, submission_id, time_ms, map_code, samples)
      VALUES ($1, $2, $3, $4, $5, $6)`, [target.id, 'guard-test', crypto.randomUUID(), 12345, target.map_code, '{}']);
    const guardedDel = await c.query(rollbackStatements[0]);
    assert.equal(guardedDel.rowCount, 13, `有引用时只应删 13 行，实得 ${guardedDel.rowCount}`);
    const stillThere = await c.query('SELECT count(*)::int AS n FROM challenges WHERE challenge_date = DATE \'2026-12-30\'');
    assert.equal(stillThere.rows[0].n, 1, '有成绩的日期不应被回滚删除');
    await c.query(`DELETE FROM submissions WHERE player_key = 'guard-test'`);
    const finalDel = await c.query(rollbackStatements[0]);
    assert.equal(finalDel.rowCount, 1, '移除引用后应能删净最后 1 行');
    const finalCount = await c.query('SELECT count(*)::int AS n FROM challenges');
    assert.equal(finalCount.rows[0].n, 7);
    console.log('I PASS 回滚守护：有成绩引用的一天不被删，移除引用后删净，回到 7 行');

    console.log('\n== 全部验证通过（A-I）==');
  } finally {
    await c.end();
    ensureStopped();
  }
}

main().catch(e => {
  console.error('\n== 验证失败 ==');
  console.error(e && e.stack ? e.stack : e);
  try { ensureStopped(); } catch (_) {}
  process.exit(1);
});
