// node tests/submit-result-concurrency.cjs
// 真实 PostgreSQL 并发测试：验证 submit_result 的幂等与凭证消费语义。
//
// 安全约束：
// - 仅允许连接显式配置的本机/回环地址（OD_TEST_PG_HOST 默认 127.0.0.1），拒绝远端/生产库。
// - 每次运行先 DROP 并重建四张测试表，测试数据隔离于独立数据库。
// - 不访问 WorkBuddy 云服务，不写生产库，不部署，不改线上数据。
//
// 运行前置：本机隔离 PostgreSQL（如 Homebrew postgresql@16 + initdb 临时 data dir）。
//   OD_TEST_PG_PORT=55432 OD_TEST_PG_DATABASE=od_daily_test node tests/submit-result-concurrency.cjs
// 可选 OD_TEST_FUNCTION_SQL=/path/to/submit_result.sql：建表后用该文件覆盖 submit_result，
// 用于直接验证「部署 SQL 材料」与本地资产等价；不指定时使用 002_rpc_functions.sql。
//
// pg 驱动为测试专用，安装到 /tmp/od-pg-test，不写入项目依赖清单。

'use strict';
const assert = require('assert').strict;
const crypto = require('crypto');
const fs = require('fs');
const net = require('net');
const path = require('path');

let pg;
try { pg = require('pg'); } catch (_) { pg = require('/tmp/od-pg-test/node_modules/pg'); }
const { Client } = pg;

const HOST = process.env.OD_TEST_PG_HOST || '127.0.0.1';
const PORT = +(process.env.OD_TEST_PG_PORT || 55432);
const DATABASE = process.env.OD_TEST_PG_DATABASE || 'od_daily_test';
const USER = process.env.OD_TEST_PG_USER || 'postgres';
const PASSWORD = process.env.OD_TEST_PG_PASSWORD;
const MAP = 'R1-TEST01';

if (!isLoopback(HOST)) {
  throw new Error(`拒绝连接非回环地址 ${HOST}：本测试只允许隔离本机 PostgreSQL`);
}

function isLoopback(h) {
  if (h === 'localhost' || h === '127.0.0.1' || h === '::1') return true;
  const n = net.isIP(h);
  return n === 4 ? h.startsWith('127.') : n === 6 && h === '::1';
}

const cfg = {host: HOST, port: PORT, database: DATABASE, user: USER};
if (PASSWORD) cfg.password = PASSWORD;

function stripCommentsAndSplit(text) {
  const cleaned = text.split('\n').filter(l => !l.trim().startsWith('--')).join('\n');
  const out = [];
  let cur = '', tag = null, i = 0;
  while (i < cleaned.length) {
    if (tag) {
      const end = cleaned.indexOf(tag, i);
      if (end < 0) { cur += cleaned.slice(i); break; }
      cur += cleaned.slice(i, end + tag.length);
      i = end + tag.length; tag = null; continue;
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

async function connect() {
  const c = new Client(cfg);
  await c.connect();
  return c;
}

async function setup(client) {
  await execMany(client, [
    'DROP TABLE IF EXISTS daily_best, submissions, entries, challenges CASCADE',
    `DO $$ BEGIN
       IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon NOLOGIN; END IF;
       IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
     END $$`
  ]);
  const root = path.join(__dirname, '..', 'docs', 'superpowers', 'database');
  for (const f of ['001_tables_and_rls.sql', '002_rpc_functions.sql']) {
    const sql = fs.readFileSync(path.join(root, f), 'utf8');
    await execMany(client, stripCommentsAndSplit(sql));
  }
  if (process.env.OD_TEST_FUNCTION_SQL) {
    const override = fs.readFileSync(process.env.OD_TEST_FUNCTION_SQL, 'utf8');
    const cleaned = override.split('\n').filter(l => !l.trim().startsWith('--')).join('\n').trim();
    for (const stmt of cleaned.split(/;\s*(?=REVOKE|GRANT|$)/)) {
      if (stmt.trim()) await client.query(stmt.trim());
    }
  }
  const r = await client.query(
    `INSERT INTO challenges (challenge_date, version, map_code, climate, difficulty, start_at, end_at)
     VALUES (CURRENT_DATE, 1, $1, 'clear', 1, now() - INTERVAL '1 hour', now() + INTERVAL '1 day')
     RETURNING id`, [MAP]);
  return r.rows[0].id;
}

const key = tag => 't_' + tag + '_' + crypto.randomBytes(7).toString('hex');
const samples = ms => JSON.stringify([[0, 0, 0, 0], [ms, 0, 0, 0]]);

async function claim(client, challengeId, playerKey) {
  const r = await client.query('SELECT claim_entry($1,$2) AS r', [challengeId, playerKey]);
  return r.rows[0].r.token;
}

async function callRpc(client, args) {
  const r = await client.query(
    'SELECT submit_result($1,$2,$3,$4,$5,$6,$7::jsonb) AS r', args);
  return r.rows[0].r;
}

function errMsg(e) { return (e && e.message ? e.message : String(e)).split('\n')[0].trim(); }

async function waitBlocked(monitor, target, settledRef, timeout = 5000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    if (settledRef.settled) throw new Error('第二个请求提前结束，未形成并发阻塞');
    const r = await monitor.query(
      `SELECT wait_event_type, state FROM pg_stat_activity WHERE pid=$1`, [target.processID]);
    if (r.rows[0] && r.rows[0].wait_event_type === 'Lock') return true;
    await new Promise(res => setTimeout(res, 25));
  }
  throw new Error('第二个请求未在凭证行锁上阻塞');
}

const results = [];
async function scenario(label, fn) {
  try { await fn(); results.push({label, ok: true}); console.log('  ok -', label); }
  catch (e) { results.push({label, ok: false, err: errMsg(e)}); console.log('  FAIL -', label, '|', errMsg(e)); }
}

async function main() {
  console.log('submit_result 真实 PostgreSQL 并发测试');
  console.log(`目标库 ${HOST}:${PORT}/${DATABASE}（回环隔离）`);
  const admin = await connect();
  const challengeId = await setup(admin);

  // 场景 1（核心竞争窗口）：相同 submission_id + 相同凭证 + 相同内容并发。
  // S1 外部事务持有凭证行锁并抢占写入；S2 顶部已查不到 prior，阻塞在行锁上。
  // S1 提交后 S2 获得锁：应先复查幂等并返回已有成功结果，不得抛 TOKEN_CONSUMED。
  await scenario('相同提交并发：两次均返回已有成功结果且只记一次', async () => {
    const k = key('same'), sid = crypto.randomUUID(), token = await claim(admin, challengeId, k);
    const args = [sid, token, challengeId, k, 55000, MAP, samples(55000)];
    const s1 = await connect(), s2 = await connect();
    try {
      await s1.query('BEGIN');
      await s1.query('SELECT id FROM entries WHERE token=$1 FOR UPDATE', [token]);
      const settled = {settled: false};
      const p2 = (async () => {
        try { return {ok: true, r: await callRpc(s2, args)}; }
        catch (e) { return {ok: false, err: errMsg(e)}; }
        finally { settled.settled = true; }
      })();
      await waitBlocked(admin, s2, settled);
      const r1 = await callRpc(s1, args);
      await s1.query('COMMIT');
      const out2 = await p2;
      assert.equal(r1.status, 'accepted');
      assert(out2.ok, `第二次请求失败：${out2.err}`);
      assert.equal(out2.r.status, 'accepted');
      assert.equal(out2.r.rank, r1.rank, '两次请求应返回相同名次');
      const n = await admin.query('SELECT count(*)::int AS n FROM submissions WHERE submission_id=$1', [sid]);
      assert.equal(n.rows[0].n, 1, '只应有一条提交记录');
      const b = await admin.query('SELECT count(*)::int AS n FROM daily_best WHERE challenge_id=$1 AND player_key=$2', [challengeId, k]);
      assert.equal(b.rows[0].n, 1, '只应有一条最佳成绩');
    } finally {
      try { await s1.query('ROLLBACK'); } catch (_) {}
      await s1.end(); await s2.end();
    }
  });

  // 场景 2：同凭证不同 submission_id 并发，至多一次成功。
  await scenario('同凭证不同提交 ID 并发：最多一次成功', async () => {
    const k = key('tok'), token = await claim(admin, challengeId, k);
    const sid1 = crypto.randomUUID(), sid2 = crypto.randomUUID();
    const args1 = [sid1, token, challengeId, k, 55000, MAP, samples(55000)];
    const args2 = [sid2, token, challengeId, k, 56000, MAP, samples(56000)];
    const s1 = await connect(), s2 = await connect();
    try {
      await s1.query('BEGIN');
      await s1.query('SELECT id FROM entries WHERE token=$1 FOR UPDATE', [token]);
      const settled = {settled: false};
      const p2 = (async () => {
        try { return {ok: true, r: await callRpc(s2, args2)}; }
        catch (e) { return {ok: false, err: errMsg(e)}; }
        finally { settled.settled = true; }
      })();
      await waitBlocked(admin, s2, settled);
      const r1 = await callRpc(s1, args1);
      await s1.query('COMMIT');
      const out2 = await p2;
      assert.equal(r1.status, 'accepted');
      assert(!out2.ok, '第二个不同 ID 请求不应成功');
      assert.match(out2.err, /TOKEN_CONSUMED/, `期望 TOKEN_CONSUMED，实际 ${out2.err}`);
      const n = await admin.query('SELECT count(*)::int AS n FROM submissions WHERE player_key=$1', [k]);
      assert.equal(n.rows[0].n, 1, '同凭证应只记一条提交');
    } finally {
      try { await s1.query('ROLLBACK'); } catch (_) {}
      await s1.end(); await s2.end();
    }
  });

  // 场景 3：相同 submission_id 不同内容并发，必须报冲突且不覆盖原成绩。
  await scenario('相同提交 ID 不同内容并发：SUBMISSION_ID_CONFLICT 且不覆盖', async () => {
    const k = key('conflict'), token = await claim(admin, challengeId, k);
    const sid = crypto.randomUUID();
    const args1 = [sid, token, challengeId, k, 55000, MAP, samples(55000)];
    const args2 = [sid, token, challengeId, k, 56000, MAP, samples(56000)];
    const s1 = await connect(), s2 = await connect();
    try {
      await s1.query('BEGIN');
      await s1.query('SELECT id FROM entries WHERE token=$1 FOR UPDATE', [token]);
      const settled = {settled: false};
      const p2 = (async () => {
        try { return {ok: true, r: await callRpc(s2, args2)}; }
        catch (e) { return {ok: false, err: errMsg(e)}; }
        finally { settled.settled = true; }
      })();
      await waitBlocked(admin, s2, settled);
      const r1 = await callRpc(s1, args1);
      await s1.query('COMMIT');
      const out2 = await p2;
      assert.equal(r1.status, 'accepted');
      assert(!out2.ok, '不同内容的相同 ID 不应成功');
      assert.match(out2.err, /SUBMISSION_ID_CONFLICT/, `期望 SUBMISSION_ID_CONFLICT，实际 ${out2.err}`);
      const rows = await admin.query('SELECT time_ms FROM submissions WHERE submission_id=$1', [sid]);
      assert.equal(rows.rows.length, 1);
      assert.equal(rows.rows[0].time_ms, 55000, '原成绩不应被覆盖');
    } finally {
      try { await s1.query('ROLLBACK'); } catch (_) {}
      await s1.end(); await s2.end();
    }
  });

  // 场景 4：响应丢失后的顺序重试（相同 submission_id、相同 token、相同内容）。
  await scenario('响应丢失顺序重试：返回首次结果且不重复计次', async () => {
    const k = key('retry'), token = await claim(admin, challengeId, k);
    const sid = crypto.randomUUID();
    const args = [sid, token, challengeId, k, 55000, MAP, samples(55000)];
    const r1 = await callRpc(admin, args);
    const r2 = await callRpc(admin, args);
    assert.equal(r1.status, 'accepted');
    assert.equal(r2.status, 'accepted');
    assert.equal(r2.rank, r1.rank);
    const n = await admin.query('SELECT count(*)::int AS n FROM submissions WHERE submission_id=$1', [sid]);
    assert.equal(n.rows[0].n, 1);
  });

  // 场景 5：同凭证不同 submission_id 顺序提交，第二张不同 ID 被拒。
  await scenario('同凭证不同提交 ID 顺序提交：第二张被拒', async () => {
    const k = key('tokseq'), token = await claim(admin, challengeId, k);
    const sid1 = crypto.randomUUID(), sid2 = crypto.randomUUID();
    const r1 = await callRpc(admin, [sid1, token, challengeId, k, 55000, MAP, samples(55000)]);
    await assert.rejects(
      callRpc(admin, [sid2, token, challengeId, k, 56000, MAP, samples(56000)]),
      /TOKEN_CONSUMED/);
    assert.equal(r1.status, 'accepted');
    const n = await admin.query('SELECT count(*)::int AS n FROM submissions WHERE player_key=$1', [k]);
    assert.equal(n.rows[0].n, 1);
  });

  // 场景 6：相同 submission_id 不同内容顺序提交，报冲突且不覆盖。
  await scenario('相同提交 ID 不同内容顺序提交：冲突且不覆盖', async () => {
    const k = key('confseq'), token = await claim(admin, challengeId, k);
    const sid = crypto.randomUUID();
    const r1 = await callRpc(admin, [sid, token, challengeId, k, 55000, MAP, samples(55000)]);
    await assert.rejects(
      callRpc(admin, [sid, token, challengeId, k, 56000, MAP, samples(56000)]),
      /SUBMISSION_ID_CONFLICT/);
    assert.equal(r1.status, 'accepted');
    const rows = await admin.query('SELECT time_ms FROM submissions WHERE submission_id=$1', [sid]);
    assert.equal(rows.rows[0].time_ms, 55000);
  });

  await admin.end();
  const failed = results.filter(r => !r.ok);
  console.log(`\n结果：${results.length - failed.length}/${results.length} 通过，${failed.length} 失败`);
  if (failed.length) process.exitCode = 1;
}

main().catch(e => { console.error('测试环境/脚本错误：', e); process.exitCode = 1; });
