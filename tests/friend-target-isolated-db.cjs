// 好友目标 009 迁移：本机隔离 PostgreSQL 实跑验证（只使用回环临时库，不访问云服务/生产库）。
// 运行：node tests/friend-target-isolated-db.cjs
// 依赖：/tmp/od-friend-pg-test/node_modules/pg（测试临时目录，不写入项目依赖清单）
// 数据库二进制：/tmp/od-pg-test/node_modules/@embedded-postgres/darwin-x64/native/bin
'use strict';
const assert = require('assert').strict;
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

let pg;
try { pg = require('/tmp/od-friend-pg-test/node_modules/pg'); }
catch (_) { pg = require('pg'); }
const { Client } = pg;

const ROOT = path.join(__dirname, '..');
const DB_DIR = path.join(ROOT, 'docs/superpowers/database');
const BIN = fs.existsSync('/tmp/od-friend-pg-test/node_modules/@embedded-postgres/darwin-x64/native/bin/postgres')
  ? '/tmp/od-friend-pg-test/node_modules/@embedded-postgres/darwin-x64/native/bin'
  : '/tmp/od-pg-test/node_modules/@embedded-postgres/darwin-x64/native/bin';
const DATA = '/tmp/od-friend-pg-20261224';
const LOG = path.join(DATA, 'server.log');
const HOST = '127.0.0.1';
const PORT = 55435;
const OUT = path.join(ROOT, 'docs/superpowers/evidence/friend-target/db-isolated-verification.json');
const results = [];

function add(item, ok, detail, evidence = 'isolated PostgreSQL') {
  results.push({ item, ok: !!ok, detail: typeof detail === 'string' ? detail : JSON.stringify(detail), evidence });
  console.log((ok ? 'OK   ' : 'FAIL ') + item + (ok ? '' : ' :: ' + JSON.stringify(detail).slice(0, 500)));
}
function run(bin, args) {
  return execFileSync(path.join(BIN, bin), args, { stdio: 'pipe' }).toString();
}
function ensureStopped() {
  try { run('pg_ctl', ['-D', DATA, '-m', 'immediate', 'stop']); } catch (_) {}
}
function freshCluster() {
  ensureStopped();
  fs.rmSync(DATA, { recursive: true, force: true });
  fs.mkdirSync(DATA, { recursive: true });
  run('initdb', ['-D', DATA, '--auth=trust', '-U', 'postgres', '--no-locale', '-E', 'UTF8']);
  run('pg_ctl', ['-D', DATA, '-o', `-p ${PORT} -h ${HOST} -k ${DATA}`, '-l', LOG, 'start']);
}
function splitSql(text) {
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
    if (cleaned[i] === ';') { if (cur.trim()) out.push(cur.trim()); cur = ''; i++; continue; }
    cur += cleaned[i]; i++;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}
async function execMany(c, stmts) { for (const s of stmts) await c.query(s); }
function cfg(database = 'postgres') { return { host: HOST, port: PORT, user: 'postgres', database }; }
async function withClient(fn, database = 'postgres') {
  const c = new Client(cfg(database));
  await c.connect();
  try { return await fn(c); } finally { await c.end(); }
}
function rowsHash(rows) {
  return crypto.createHash('sha256').update(JSON.stringify(rows)).digest('hex');
}
async function snapshotOldTables(c) {
  const challenges = (await c.query('SELECT id, challenge_date::text, version, map_code, climate, difficulty, start_at, end_at, created_at FROM public.challenges ORDER BY id')).rows;
  const submissions = (await c.query('SELECT id, challenge_id, player_key, submission_id, time_ms, map_code, samples, received_at, status, reject_reason FROM public.submissions ORDER BY id')).rows;
  const dailyBest = (await c.query('SELECT id, challenge_id, player_key, time_ms, source_submission_id, updated_at FROM public.daily_best ORDER BY id')).rows;
  return { challenges: { count: challenges.length, hash: rowsHash(challenges) }, submissions: { count: submissions.length, hash: rowsHash(submissions) }, daily_best: { count: dailyBest.length, hash: rowsHash(dailyBest) } };
}
async function insertChallenge(c, startOffset, endOffset, opts = {}) {
  const map = opts.map || 'R1-FT00001';
  const version = opts.version == null ? 1 : opts.version;
  const climate = opts.climate || 'clear';
  const r = await c.query(
    `INSERT INTO public.challenges(challenge_date, version, map_code, climate, difficulty, start_at, end_at)
     VALUES (COALESCE($1::date, DATE '2098-08-01'), $2, $3, $4, 1, now() + ($5 || ' seconds')::interval, now() + ($6 || ' seconds')::interval)
     RETURNING id`, [opts.date || null, version, map, climate, String(startOffset), String(endOffset)]);
  return r.rows[0].id;
}
async function insertSubmission(c, cid, playerKey, submissionId, timeMs, status = 'accepted', opts = {}) {
  await c.query(
    `INSERT INTO public.submissions(challenge_id, player_key, submission_id, time_ms, map_code, samples, status, reject_reason)
     VALUES ($1,$2,$3,$4,$5,'[]'::jsonb,$6,$7)`,
    [cid, playerKey, submissionId, timeMs, opts.map || 'R1-FT00001', status, status === 'rejected' ? 'TIME_OUT_OF_RANGE' : null]);
}
async function insertDailyBest(c, cid, playerKey, timeMs, sourceId) {
  const r = await c.query(
    `INSERT INTO public.daily_best(challenge_id, player_key, time_ms, source_submission_id)
     VALUES ($1,$2,$3,$4) RETURNING id`, [cid, playerKey, timeMs, sourceId]);
  return r.rows[0].id;
}
const FIELDS = ['valid', 'ref', 'challenge_id', 'version', 'map_code', 'climate', 'time_ms', 'expires_at'];
function keysOf(x) { return Object.keys(x || {}).sort(); }
function assertValidWhitelist(x, label) {
  assert.deepEqual(keysOf(x), [...FIELDS].sort(), label + ' 返回字段必须为白名单');
  assert.equal(x.valid, true, label + ' valid');
  assert.match(x.ref, /^[0-9a-f]{32}$/, label + ' ref 格式');
  assert.ok(!/player_key|submission_id|token|samples|access_hash|recovery/i.test(JSON.stringify(x)), label + ' 不得泄露内部字段');
}

async function main() {
  const t0 = Date.now();
  freshCluster();
  const main = new Client(cfg());
  await main.connect();
  try {
    await main.query(`DO $$ BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon NOLOGIN; END IF;
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
    END $$`);

    // 与云端同构的既有基线对象（001 表/RLS/ACL + 003/002 RPC）
    for (const f of ['001_tables_and_rls.sql', '003_current_challenge.sql', '002_rpc_functions.sql']) {
      const stmts = splitSql(fs.readFileSync(path.join(DB_DIR, f), 'utf8'));
      await execMany(main, stmts);
    }
    add('基线 001/003/002 在隔离库逐条执行成功', true, '3 files applied');

    // 迁移前旧数据（模拟合法既有数据；无真实玩家）
    const legacyCid = await insertChallenge(main, -3600, 3600, { date: '2098-07-01' });
    const legacySub = crypto.randomUUID();
    await insertSubmission(main, legacyCid, 'LEGACY_PLAYER_KEY_0001', legacySub, 52000);
    const legacyBest = await insertDailyBest(main, legacyCid, 'LEGACY_PLAYER_KEY_0001', 52000, legacySub);
    const before009 = await snapshotOldTables(main);
    add('迁移前旧表快照已记录', before009.challenges.count === 1 && before009.submissions.count === 1 && before009.daily_best.count === 1, before009);

    // 逐条执行 009
    const mig009 = splitSql(fs.readFileSync(path.join(DB_DIR, '009_friend_targets.sql'), 'utf8'));
    let applyErr = null;
    for (const s of mig009) { try { await main.query(s); } catch (e) { applyErr = { sql: s.slice(0, 80), message: e.message, code: e.code }; break; } }
    add(`009_friend_targets.sql 逐条执行（${mig009.length} 条）`, !applyErr, applyErr || { statements: mig009.length });
    if (applyErr) throw new Error('009 apply failed');

    const tbl = await main.query(`SELECT c.relrowsecurity, c.relforcerowsecurity, pg_get_userbyid(c.relowner) AS owner,
      array_to_string(c.relacl,' | ') AS acl,
      (SELECT count(*)::int FROM pg_policies WHERE schemaname='public' AND tablename='friend_targets') AS policies
      FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relname='friend_targets'`);
    const t = tbl.rows[0];
    add('新表存在且启用 RLS、无策略、无 anon/authenticated/PUBLIC 授权',
      t && t.relrowsecurity === true && t.relforcerowsecurity === false && t.policies === 0 &&
      /^postgres=arwdDxtm\/postgres$/.test(t.acl || '') &&
      !/anon=|authenticated=/.test(t.acl || ''),
      t);
    const cols = (await main.query(`SELECT column_name, data_type, is_nullable FROM information_schema.columns WHERE table_schema='public' AND table_name='friend_targets' ORDER BY ordinal_position`)).rows;
    add('新表列与约束符合设计', cols.length === 9 && cols.find(x => x.column_name === 'target_ref').is_nullable === 'NO' &&
      cols.find(x => x.column_name === 'source_submission_id').is_nullable === 'NO', cols);
    const cons = (await main.query(`SELECT conname, pg_get_constraintdef(oid) AS def FROM pg_constraint WHERE conrelid='public.friend_targets'::regclass ORDER BY conname`)).rows;
    const defs = cons.map(x => x.def);
    add('新表含主键、source_submission_id 唯一、challenge_id 外键、target_ref 格式与 time_ms 正数检查',
      defs.some(d => /PRIMARY KEY \(target_ref\)/.test(d)) &&
      defs.some(d => /UNIQUE \(source_submission_id\)/.test(d)) &&
      defs.some(d => /FOREIGN KEY \(challenge_id\) REFERENCES challenges\(id\)/.test(d)) &&
      defs.some(d => /target_ref ~/.test(d)) && defs.some(d => /time_ms > 0/.test(d)), cons);

    const fn = (await main.query(`SELECT p.proname, p.prosecdef, p.proconfig, pg_get_userbyid(p.proowner) AS owner,
      pg_get_function_identity_arguments(p.oid) AS args, pg_get_function_result(p.oid) AS result,
      array_to_string(p.proacl,' | ') AS acl,
      has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_exec,
      has_function_privilege('authenticated', p.oid, 'EXECUTE') AS auth_exec
      FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
      WHERE n.nspname='public' AND p.proname IN ('create_friend_target','get_friend_target') ORDER BY p.proname`)).rows;
    const aclOk = x => (x.acl || '').split(' | ').every(entry => /^(postgres|anon|authenticated)=X\/[a-z_]+$/.test(entry));
    add('两个 RPC 为 SECURITY DEFINER、固定 search_path、仅 anon/authenticated 可执行',
      fn.length === 2 && fn.every(x => x.prosecdef && (x.proconfig || []).includes('search_path=pg_catalog, public') &&
        x.anon_exec && x.auth_exec && aclOk(x)),
      fn);

    // 旧数据在迁移后未变
    const aclOfOld = async () => (await main.query(`SELECT relname, array_to_string(relacl,' | ') AS acl, relrowsecurity FROM pg_class WHERE relnamespace='public'::regnamespace AND relname IN ('challenges','submissions','daily_best','entries') ORDER BY relname`)).rows;
    const oldAclBase = await aclOfOld();
    const after009 = await snapshotOldTables(main);
    add('009 迁移不修改旧表/旧数据', JSON.stringify(after009) === JSON.stringify(before009), { before009, after009 });

    // 运行仓库提供的 friend-target-db.sql（单语句 DO，内含子事务回滚）
    let sqlTestErr = null;
    const sqlTest = fs.readFileSync(path.join(ROOT, 'tests/friend-target-db.sql'), 'utf8').trim();
    try { await main.query(sqlTest); } catch (e) { sqlTestErr = { message: e.message, code: e.code, where: e.where }; }
    add('tests/friend-target-db.sql 单语句执行通过', !sqlTestErr, sqlTestErr || 'passed');
    const afterSqlTest = await snapshotOldTables(main);
    add('tests/friend-target-db.sql 合成数据全部回滚', JSON.stringify(afterSqlTest) === JSON.stringify(after009), { afterSqlTest });

    // ===== 独立功能与边界验证（仅在隔离库，使用合成数据） =====
    const ast = async sql => (await main.query(sql)).rows;
    const cid = await insertChallenge(main, -3600, 3600, { date: '2098-08-02', map: 'R1-FT00002' });
    const sub1 = crypto.randomUUID(), sub2 = crypto.randomUUID(), subRej = crypto.randomUUID();
    await insertSubmission(main, cid, 'FT_PLAYER_ONE_0001', sub1, 50000, 'accepted', { map: 'R1-FT00002' });
    await insertSubmission(main, cid, 'FT_PLAYER_TWO_0002', sub2, 45000, 'accepted', { map: 'R1-FT00002' });
    await insertSubmission(main, cid, 'FT_PLAYER_REJ_0003', subRej, 40000, 'rejected', { map: 'R1-FT00002' });
    const best1 = await insertDailyBest(main, cid, 'FT_PLAYER_ONE_0001', 50000, sub1);
    const best2 = await insertDailyBest(main, cid, 'FT_PLAYER_TWO_0002', 45000, sub2);

    // 1. 正常创建 + 返回白名单
    const a = (await main.query('SELECT public.create_friend_target($1,$2) AS r', [best1, cid])).rows[0].r;
    assertValidWhitelist(a, 'create');
    assert.equal(Number(a.challenge_id), Number(cid)); assert.equal(a.time_ms, 50000); assert.equal(a.map_code, 'R1-FT00002');
    assert.equal(a.climate, 'clear'); assert.equal(a.version, 1);
    add('正常创建 + 返回字段白名单（无游客 key/提交 ID/令牌/轨迹）', true, a);

    // 2. 重试幂等
    const a2 = (await main.query('SELECT public.create_friend_target($1,$2) AS r', [best1, cid])).rows[0].r;
    const cnt = (await main.query('SELECT count(*)::int AS n FROM public.friend_targets WHERE source_submission_id=$1', [sub1])).rows[0].n;
    add('同来源重试返回相同 ref 且仅一行', a2.ref === a.ref && cnt === 1, { ref1: a.ref, ref2: a2.ref, cnt });

    // 3. 并发创建同一来源（8 个独立连接，独立事务）
    const ccid = await insertChallenge(main, -3600, 3600, { date: '2098-08-03', map: 'R1-FT00003' });
    const csub = crypto.randomUUID();
    await insertSubmission(main, ccid, 'FT_CONCURRENT_PLAYER', csub, 44000, 'accepted', { map: 'R1-FT00003' });
    const cbest = await insertDailyBest(main, ccid, 'FT_CONCURRENT_PLAYER', 44000, csub);
    const clients = await Promise.all(Array.from({ length: 8 }, async () => { const c = new Client(cfg()); await c.connect(); return c; }));
    let concOut, concErr = null;
    try {
      concOut = await Promise.all(clients.map(c => c.query('SELECT public.create_friend_target($1,$2) AS r', [cbest, ccid]).then(r => r.rows[0].r)));
    } catch (e) { concErr = e.message; } finally { await Promise.all(clients.map(c => c.end())); }
    const crows = (await main.query('SELECT count(*)::int AS n FROM public.friend_targets WHERE source_submission_id=$1', [csub])).rows[0].n;
    add('并发创建同一来源：8 连接全部成功、同一 ref、仅 1 行',
      !concErr && concOut && concOut.length === 8 && concOut.every(x => x.valid === true && x.ref === concOut[0].ref) && crows === 1,
      { concErr, refs: concOut && concOut.map(x => x.ref), crows });

    // 4. 并发不同来源
    const dsub1 = crypto.randomUUID(), dsub2 = crypto.randomUUID();
    const dcid = await insertChallenge(main, -3600, 3600, { date: '2098-08-04', map: 'R1-FT00004' });
    await insertSubmission(main, dcid, 'FT_DIFF_ONE_0001', dsub1, 46000, 'accepted', { map: 'R1-FT00004' });
    await insertSubmission(main, dcid, 'FT_DIFF_TWO_0002', dsub2, 47000, 'accepted', { map: 'R1-FT00004' });
    const dbest1 = await insertDailyBest(main, dcid, 'FT_DIFF_ONE_0001', 46000, dsub1);
    const dbest2 = await insertDailyBest(main, dcid, 'FT_DIFF_TWO_0002', 47000, dsub2);
    const c2 = await Promise.all([dbest1, dbest2].map(async b => {
      return withClient(c => c.query('SELECT public.create_friend_target($1,$2) AS r', [b, dcid]).then(r => r.rows[0].r));
    }));
    add('并发不同来源生成不同 ref', c2.length === 2 && c2.every(x => x.valid) && c2[0].ref !== c2[1].ref, c2);

    // 5. get_friend_target 有效 + 字段
    const g = (await main.query('SELECT public.get_friend_target($1) AS r', [a.ref])).rows[0].r;
    assertValidWhitelist(g, 'get');
    assert.equal(g.time_ms, a.time_ms); assert.equal(g.ref, a.ref); assert.ok(Date.parse(g.expires_at) > Date.now());
    add('get_friend_target 有效返回冻结字段', true, g);

    // 6. 冻结：源成绩刷新后旧目标不变、新建目标为新成绩
    const subNew = crypto.randomUUID();
    await insertSubmission(main, cid, 'FT_PLAYER_ONE_0001', subNew, 42000, 'accepted', { map: 'R1-FT00002' });
    await main.query('UPDATE public.daily_best SET time_ms=42000, source_submission_id=$1, updated_at=now() WHERE id=$2', [subNew, best1]);
    const gFrozen = (await main.query('SELECT public.get_friend_target($1) AS r', [a.ref])).rows[0].r;
    const aNew = (await main.query('SELECT public.create_friend_target($1,$2) AS r', [best1, cid])).rows[0].r;
    add('刷新个人最佳不改变已发目标；同一榜单行新来源生成新目标',
      gFrozen.valid === true && gFrozen.time_ms === 50000 && gFrozen.ref === a.ref && aNew.valid === true && aNew.time_ms === 42000 && aNew.ref !== a.ref,
      { oldRef: a.ref, oldFrozen: gFrozen.time_ms, newRef: aNew.ref, newTime: aNew.time_ms });

    // 7. 拒绝/断链/空值/不匹配来源
    const rcid = await insertChallenge(main, -3600, 3600, { date: '2098-08-05', map: 'R1-FT00005' });
    const rsubRej = crypto.randomUUID(), rsubMissing = crypto.randomUUID(), rsubOk = crypto.randomUUID();
    await insertSubmission(main, rcid, 'FT_REJ_PLAYER', rsubRej, 41000, 'rejected', { map: 'R1-FT00005' });
    await insertSubmission(main, rcid, 'FT_OK_PLAYER', rsubOk, 43000, 'accepted', { map: 'R1-FT00005' });
    const bestRej = await insertDailyBest(main, rcid, 'FT_REJ_PLAYER', 41000, rsubRej);
    const bestMissing = await insertDailyBest(main, rcid, 'FT_MISS_PLAYER', 42500, rsubMissing);
    const bestNull = await insertDailyBest(main, rcid, 'FT_NULL_PLAYER', 42600, null);
    const bestWrongTime = await insertDailyBest(main, rcid, 'FT_OK_PLAYER', 43001, rsubOk);
    const checks = {};
    for (const [name, bestId] of [['rejected', bestRej], ['missingSource', bestMissing], ['nullSource', bestNull], ['timeMismatch', bestWrongTime]]) {
      checks[name] = (await main.query('SELECT public.create_friend_target($1,$2) AS r', [bestId, rcid])).rows[0].r;
    }
    const wrongChallenge = (await main.query('SELECT public.create_friend_target($1,$2) AS r', [best1, rcid])).rows[0].r;
    add('被拒绝/源提交缺失/空关联/时间不匹配/错误挑战均返回 TARGET_UNAVAILABLE',
      ['rejected', 'missingSource', 'nullSource', 'timeMismatch'].every(k => checks[k].valid === false && checks[k].reason === 'TARGET_UNAVAILABLE') &&
      wrongChallenge.valid === false && wrongChallenge.reason === 'TARGET_UNAVAILABLE',
      { checks, wrongChallenge });

    // 8. 版本/窗口/过期/读取时重验
    const vcid = await insertChallenge(main, -3600, 3600, { date: '2098-08-06', map: 'R1-FT00006', version: 2 });
    const vsub = crypto.randomUUID();
    await insertSubmission(main, vcid, 'FT_VER_PLAYER', vsub, 47000, 'accepted', { map: 'R1-FT00006' });
    const vbest = await insertDailyBest(main, vcid, 'FT_VER_PLAYER', 47000, vsub);
    const vCreate = (await main.query('SELECT public.create_friend_target($1,$2) AS r', [vbest, vcid])).rows[0].r;
    const fcid = await insertChallenge(main, 3600, 7200, { date: '2098-08-07', map: 'R1-FT00007' });
    const fsub = crypto.randomUUID();
    await insertSubmission(main, fcid, 'FT_FUTURE_PLAYER', fsub, 47000, 'accepted', { map: 'R1-FT00007' });
    const fbest = await insertDailyBest(main, fcid, 'FT_FUTURE_PLAYER', 47000, fsub);
    const fCreate = (await main.query('SELECT public.create_friend_target($1,$2) AS r', [fbest, fcid])).rows[0].r;
    const ecid = await insertChallenge(main, -7200, -3600, { date: '2098-08-08', map: 'R1-FT00008' });
    const esub = crypto.randomUUID();
    await insertSubmission(main, ecid, 'FT_ENDED_PLAYER', esub, 47000, 'accepted', { map: 'R1-FT00008' });
    const ebest = await insertDailyBest(main, ecid, 'FT_ENDED_PLAYER', 47000, esub);
    const eCreate = (await main.query('SELECT public.create_friend_target($1,$2) AS r', [ebest, ecid])).rows[0].r;
    add('版本≠1、未开始、已结束挑战均不能创建',
      vCreate.valid === false && fCreate.valid === false && eCreate.valid === false, { vCreate, fCreate, eCreate });

    // 新挑战用于过期/失效读取
    const gcid = await insertChallenge(main, -3600, 3600, { date: '2098-08-09', map: 'R1-FT00009' });
    const gsub = crypto.randomUUID();
    await insertSubmission(main, gcid, 'FT_GET_PLAYER', gsub, 48000, 'accepted', { map: 'R1-FT00009' });
    const gbest = await insertDailyBest(main, gcid, 'FT_GET_PLAYER', 48000, gsub);
    const gt = (await main.query('SELECT public.create_friend_target($1,$2) AS r', [gbest, gcid])).rows[0].r;
    const invalids = {};
    for (const [name, ref] of [['nonHex', 'zzzz'], ['short', 'abc'], ['null', null], ['unknown', 'f'.repeat(32)]]) {
      invalids[name] = (await main.query('SELECT public.get_friend_target($1) AS r', [ref])).rows[0].r;
    }
    await main.query('UPDATE public.friend_targets SET expires_at=now()-interval \'1 second\' WHERE target_ref=$1', [gt.ref]);
    const gExpired = (await main.query('SELECT public.get_friend_target($1) AS r', [gt.ref])).rows[0].r;
    add('get: 非法格式/空/不存在/过期均 TARGET_UNAVAILABLE',
      ['nonHex', 'short', 'null', 'unknown'].every(k => invalids[k].valid === false && invalids[k].reason === 'TARGET_UNAVAILABLE') &&
      gExpired.valid === false && gExpired.reason === 'TARGET_UNAVAILABLE', { invalids, gExpired });

    const hcid = await insertChallenge(main, -3600, 3600, { date: '2098-08-10', map: 'R1-FT00010' });
    const hsub = crypto.randomUUID();
    await insertSubmission(main, hcid, 'FT_HEAL_PLAYER', hsub, 49000, 'accepted', { map: 'R1-FT00010' });
    const hbest = await insertDailyBest(main, hcid, 'FT_HEAL_PLAYER', 49000, hsub);
    const ht = (await main.query('SELECT public.create_friend_target($1,$2) AS r', [hbest, hcid])).rows[0].r;
    const gBefore = (await main.query('SELECT public.get_friend_target($1) AS r', [ht.ref])).rows[0].r;
    await main.query('UPDATE public.submissions SET status=\'rejected\', reject_reason=\'MANUAL_TEST\' WHERE submission_id=$1', [hsub]);
    const gRej = (await main.query('SELECT public.get_friend_target($1) AS r', [ht.ref])).rows[0].r;
    await main.query('UPDATE public.submissions SET status=\'accepted\', reject_reason=NULL WHERE submission_id=$1', [hsub]);
    await main.query('UPDATE public.challenges SET end_at=now()-interval \'1 second\' WHERE id=$1', [hcid]);
    const gEnded = (await main.query('SELECT public.get_friend_target($1) AS r', [ht.ref])).rows[0].r;
    await main.query('UPDATE public.challenges SET end_at=now()+interval \'1 hour\' WHERE id=$1', [hcid]);
    const gRestored = (await main.query('SELECT public.get_friend_target($1) AS r', [ht.ref])).rows[0].r;
    const gWrong = (await main.query('SELECT public.get_friend_target($1) AS r', [a.ref.slice(0, 31) + (a.ref.endsWith('0') ? '1' : '0')])).rows[0].r;
    add('get 重验源提交 accepted 与挑战窗口：变更后失效，恢复后有效',
      gBefore.valid === true && gRej.valid === false && gEnded.valid === false && gRestored.valid === true && gWrong.valid === false,
      { gBefore: gBefore.valid, gRej, gEnded, gRestored: gRestored.valid, gWrong });

    // 9. 直接访问表权限（SET ROLE anon/authenticated）与 RPC 权限
    const direct = {};
    for (const role of ['anon', 'authenticated']) {
      await main.query(`SET ROLE ${role}`);
      const r = {};
      for (const [name, sql] of [
        ['select', 'SELECT * FROM public.friend_targets LIMIT 1'],
        ['insert', `INSERT INTO public.friend_targets(target_ref,source_submission_id,challenge_id,version,map_code,climate,time_ms,expires_at) VALUES ('${'a'.repeat(32)}', '${crypto.randomUUID()}', ${cid}, 1, 'R1-FT00002', 'clear', 1, now()+interval '1 hour')`],
        ['update', `UPDATE public.friend_targets SET time_ms=1 WHERE target_ref='${a.ref}'`],
        ['delete', `DELETE FROM public.friend_targets WHERE target_ref='${a.ref}'`],
      ]) {
        try { await main.query(sql); r[name] = 'ALLOWED'; } catch (e) { r[name] = e.code; }
      }
      try { r.rpcGet = (await main.query('SELECT public.get_friend_target($1) AS r', [a.ref])).rows[0].r.valid; } catch (e) { r.rpcGet = 'ERR:' + e.code; }
      try { r.rpcCreate = (await main.query('SELECT public.create_friend_target($1,$2) AS r', [best2, cid])).rows[0].r.valid; } catch (e) { r.rpcCreate = 'ERR:' + e.code; }
      await main.query('RESET ROLE');
      direct[role] = r;
      add(`${role} 直接 SELECT/INSERT/UPDATE/DELETE 新表全部拒绝（42501），RPC 可执行`,
        ['select', 'insert', 'update', 'delete'].every(k => r[k] === '42501') && r.rpcGet === true && r.rpcCreate === true, r);
    }

    // 10. 旧数据行数没有因目标操作改变（除本轮合成测试行）；回滚影响
    const beforeRollback = await snapshotOldTables(main);
    const targetsBefore = (await main.query('SELECT count(*)::int AS n FROM public.friend_targets')).rows[0].n;
    const rollback = splitSql(fs.readFileSync(path.join(DB_DIR, '009_friend_targets_rollback.sql'), 'utf8'));
    let rbErr = null;
    for (const s of rollback) { try { await main.query(s); } catch (e) { rbErr = e.message; break; } }
    const afterRollback = await snapshotOldTables(main);
    const gone = (await main.query(`SELECT to_regclass('public.friend_targets') AS t, count(*)::int AS f FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname IN ('create_friend_target','get_friend_target')`)).rows[0];
    let getAfterRollback;
    try { await main.query('SELECT public.get_friend_target($1)', [a.ref]); getAfterRollback = 'ALLOWED'; } catch (e) { getAfterRollback = e.code; }
    add('回滚逐条成功：新表/两 RPC 删除，旧表数据逐字节不变，旧目标不可再读',
      !rbErr && gone.t === null && gone.f === 0 && JSON.stringify(afterRollback) === JSON.stringify(beforeRollback) && getAfterRollback === '42883',
      { rbErr, gone, getAfterRollback, targetsBefore, oldUnchanged: JSON.stringify(afterRollback) === JSON.stringify(beforeRollback) });

    // 11. 回滚后可重新应用 009 并重跑 friend-target-db.sql
    let reapplyErr = null;
    for (const s of mig009) { try { await main.query(s); } catch (e) { reapplyErr = e.message; break; } }
    let sqlTest2Err = null;
    if (!reapplyErr) { try { await main.query(sqlTest); } catch (e) { sqlTest2Err = e.message; } }
    add('回滚后可重新应用 009 并再次通过 friend-target-db.sql', !reapplyErr && !sqlTest2Err, { reapplyErr, sqlTest2Err });

    // 12. 009 不触碰旧表 ACL/RLS（只新增对象）；仓库基线中 entries/submissions 无客户端授权（云端偏差见只读核对记录）
    const oldAcl = await aclOfOld();
    add('009 不修改旧表 ACL/RLS（与迁移前基线一致）', JSON.stringify(oldAcl) === JSON.stringify(oldAclBase) &&
      oldAcl.find(r => r.relname === 'challenges').acl.includes('anon=r/') &&
      oldAcl.find(r => r.relname === 'daily_best').acl.includes('anon=r/') &&
      oldAcl.find(r => r.relname === 'entries').acl === null &&
      oldAcl.find(r => r.relname === 'submissions').acl === null, { oldAcl, oldAclBase });

  } finally {
    await main.end().catch(() => {});
    ensureStopped();
  }
  const summary = { total: results.length, passed: results.filter(x => x.ok).length, failed: results.filter(x => !x.ok).length };
  const report = { meta: { at: new Date().toISOString(), elapsedMs: Date.now() - t0, environment: 'isolated local embedded PostgreSQL 18.4 @127.0.0.1:' + PORT + ' data=' + DATA, cloudTouched: false }, summary, results };
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, JSON.stringify(report, null, 2));
  console.log('汇总', JSON.stringify(summary), 'elapsed', ((Date.now() - t0) / 1000).toFixed(1) + 's');
  if (summary.failed) process.exitCode = 1;
}
main().catch(e => { console.error(e); process.exitCode = 1; });
