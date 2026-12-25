// 公开影子首期验收：隔离 PostgreSQL 17（嵌入式 17.10）逐块执行 010 并以真实账号 RPC 验证。
// 仅本机回环临时库 + 合成数据；不连接云端/生产库，不构建/提交/推送/部署。
// 运行：node tests/public-ghost-acceptance-db.cjs
// 依赖：/tmp/od-public-ghost-pg-test/node_modules/{pg,@embedded-postgres/darwin-x64}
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
const DATA = '/tmp/od-public-ghost-db-20261224';
const LOG = path.join(DATA, 'server.log');
const HOST = '127.0.0.1';
const PORT = 55617;
const OUT = path.join(ROOT, 'docs/superpowers/evidence/public-ghost/db-acceptance.json');
const results = [];
const env = {};

function add(item, ok, detail, evidence = 'isolated PostgreSQL 17.10') {
  results.push({ item, ok: !!ok, detail: typeof detail === 'string' ? detail : JSON.stringify(detail), evidence });
  console.log((ok ? 'OK   ' : 'FAIL ') + item + (ok ? '' : ' :: ' + JSON.stringify(detail).slice(0, 600)));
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
// 以客户端角色（anon/authenticated）执行单事务；真实平台由 PostgREST 按 JWT 设 role。
async function rpcAs(role, sql, params = []) {
  return withClient(async c => {
    await c.query('BEGIN');
    await c.query(`SET LOCAL ROLE ${role}`);
    try { const r = await c.query(sql, params); await c.query('COMMIT'); return r.rows[0] ? r.rows[0].v : null; }
    catch (e) { await c.query('ROLLBACK').catch(() => {}); throw e; }
  });
}
async function rpcError(role, sql, params = []) {
  try { await rpcAs(role, sql, params); return null; }
  catch (e) { return e; }
}
const keysOf = x => Object.keys(x || {}).sort();
function assertKeys(x, expected, label) {
  assert.deepEqual(keysOf(x), [...expected].sort(), label + ' 字段必须严格白名单: ' + JSON.stringify(keysOf(x)));
}

async function main() {
  const t0 = Date.now();
  freshCluster();
  const main = await new Client(cfg()); await main.connect();
  const migrations = {};
  try {
    env.pg = (await main.query('SELECT version() AS v, current_setting(\'server_version_num\') AS num')).rows[0];
    env.db = (await main.query('SELECT current_database() AS db, current_user AS role')).rows[0];
    env.pgDataDir = DATA; env.pgPort = PORT;

    await main.query(`DO $$ BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon NOLOGIN; END IF;
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN CREATE ROLE service_role NOLOGIN; END IF;
    END $$`);
    await main.query(`CREATE SCHEMA auth`);
    await main.query(`CREATE FUNCTION auth.uid() RETURNS text LANGUAGE sql STABLE AS $$
      SELECT NULLIF(current_setting('request.jwt.claim.sub', true), '');
    $$`);

    // 基线：001/003/002 + 006/007/008 真实账号体系 + 009 既有好友目标；全部仅隔离库。
    for (const f of ['001_tables_and_rls.sql', '003_current_challenge.sql', '002_rpc_functions.sql',
      '006_game_account_cloud_save.sql', '007_account_admin.sql', '008_account_login_update.sql', '009_friend_targets.sql']) {
      const stmts = splitSql(fs.readFileSync(path.join(DB_DIR, f), 'utf8'));
      for (const s of stmts) await main.query(s);
      migrations[f] = { statements: stmts.length, sha256: sha256(fs.readFileSync(path.join(DB_DIR, f))) };
    }
    const oldSubmitBefore = (await main.query(`SELECT md5(regexp_replace(prosrc,'\\s+','','g')) AS md5, length(prosrc) AS len FROM pg_proc WHERE oid='public.submit_result(uuid,text,bigint,text,integer,text,jsonb)'::regprocedure`)).rows[0];
    add('基线 001/003/002/006/007/008/009 在隔离库逐条执行', true, Object.keys(migrations));

    const migPath = path.join(DB_DIR, '010_public_ghosts.sql');
    const migText = fs.readFileSync(migPath, 'utf8');
    env.migrationSha256 = sha256(migText);
    const blocks = splitSql(migText);
    const blockInfo = [];
    for (let i = 0; i < blocks.length; i++) {
      const b = blocks[i];
      const started = Date.now();
      // 每个 DO 块单独一次 query（自动提交），与平台单语句执行一致，不包事务。
      await main.query(b);
      blockInfo.push({ block: i + 1, bytes: Buffer.byteLength(b), sha256: sha256(b), ms: Date.now() - started, kind: (b.match(/^DO\s+\$migration\$/) || [])[0] ? 'DO' : 'OTHER' });
    }
    env.migrationBlocks = blockInfo;
    add('010 按平台单语句逐块执行（7 个 DO 块，逐条提交成功）', blockInfo.length === 7 && blockInfo.every(b => b.kind === 'DO'), blockInfo);

    // 结构与 ACL
    const cols = (await main.query(`SELECT column_name, data_type, is_nullable FROM information_schema.columns WHERE table_schema='public' AND table_name='public_ghosts' ORDER BY ordinal_position`)).rows;
    const colNames = cols.map(c => c.column_name);
    assert.deepEqual(colNames, ['ghost_ref', 'source_submission_id', 'owner_uid', 'challenge_id', 'version', 'map_code', 'climate', 'time_ms', 'expires_at', 'revoked_at', 'created_at']);
    assert.equal(colNames.includes('samples'), false, '影子表不复制轨迹');
    assert.equal(colNames.includes('player_key'), false, '影子表不存游客 key');
    const meta = (await main.query(`SELECT c.relrowsecurity, c.relacl::text AS acl, pg_get_userbyid(c.relowner) AS owner,
      (SELECT count(*)::int FROM pg_policies p WHERE p.schemaname='public' AND p.tablename='public_ghosts') AS policies,
      (SELECT string_agg(conname||':'||contype::text, ',' ORDER BY contype, conname) FROM pg_constraint WHERE conrelid=c.oid) AS cons,
      (SELECT string_agg(indexname, ',' ORDER BY indexname) FROM pg_indexes WHERE schemaname='public' AND tablename='public_ghosts') AS idx
      FROM pg_class c WHERE c.oid='public.public_ghosts'::regclass`)).rows[0];
    env.table = meta;
    add('表结构/约束：无轨迹副本，PK/唯一来源/FK/CHECK 完整',
      colNames.length === 11 && /public_ghosts_pkey:p/.test(meta.cons) && /source_submission_id.*:u/.test(meta.cons) &&
      (meta.cons.match(/:f/g) || []).length === 3 && (meta.cons.match(/:c/g) || []).length === 3,
      { columns: colNames, constraints: meta.cons, indexes: meta.idx });
    add('表权限：RLS 开启、0 策略、表 ACL 无 PUBLIC/anon/authenticated',
      meta.relrowsecurity === true && meta.policies === 0 && !/\b(?:anon|authenticated|PUBLIC)=/.test(meta.acl || '') && meta.owner === 'postgres',
      { rls: meta.relrowsecurity, policies: meta.policies, acl: meta.acl, owner: meta.owner });

    const fns = (await main.query(`SELECT p.proname, pg_get_function_identity_arguments(p.oid) AS args, pg_get_function_result(p.oid) AS result,
      p.prosecdef, p.provolatile, p.proconfig, p.proacl::text AS acl, pg_get_userbyid(p.proowner) AS owner
      FROM pg_proc p WHERE p.pronamespace='public'::regnamespace AND p.proname IN
      ('valid_public_ghost_samples','public_ghost_response','get_public_ghost','revoke_public_ghost','list_my_public_ghosts','submit_result_with_ghost')
      ORDER BY p.proname`)).rows;
    const fnMap = Object.fromEntries(fns.map(f => [f.proname, f]));
    env.functions = fns;
    const rpcNames = ['get_public_ghost', 'revoke_public_ghost', 'list_my_public_ghosts', 'submit_result_with_ghost'];
    const helperNames = ['valid_public_ghost_samples', 'public_ghost_response'];
    add('4 个客户端 RPC 均为 SECURITY DEFINER、固定 search_path、仅 anon/authenticated 可执行（无 PUBLIC）',
      rpcNames.every(n => fnMap[n] && fnMap[n].prosecdef === true &&
        JSON.stringify(fnMap[n].proconfig) === JSON.stringify(['search_path=pg_catalog, public']) &&
        /anon=X/.test(fnMap[n].acl) && /authenticated=X/.test(fnMap[n].acl) && !/(^|,)=X\/postgres/.test(fnMap[n].acl) && !/PUBLIC=X/.test(fnMap[n].acl)),
      rpcNames.map(n => fnMap[n] && { def: fnMap[n].prosecdef, cfg: fnMap[n].proconfig, acl: fnMap[n].acl }));
    add('2 个内部辅助函数不向 PUBLIC/anon/authenticated 暴露 EXECUTE',
      helperNames.every(n => fnMap[n] && !/anon=X/.test(fnMap[n].acl) && !/authenticated=X/.test(fnMap[n].acl) && !/(^|,)=X\/postgres/.test(fnMap[n].acl)),
      helperNames.map(n => fnMap[n] && { acl: fnMap[n].acl }));
    const oldSubmitAfter = (await main.query(`SELECT md5(regexp_replace(prosrc,'\\s+','','g')) AS md5, length(prosrc) AS len FROM pg_proc WHERE oid='public.submit_result(uuid,text,bigint,text,integer,text,jsonb)'::regprocedure`)).rows[0];
    add('既有 submit_result 七参数签名/正文未变，旧接口保留',
      oldSubmitBefore.md5 === oldSubmitAfter.md5 && oldSubmitBefore.len === oldSubmitAfter.len, { before: oldSubmitBefore, after: oldSubmitAfter });

    // 真实账号 RPC 机制（008）：创建合成账号 A/B 并登录
    const acctA = await rpcAs('anon', 'SELECT public.account_create($1::text) AS v', ['PGhostA01']);
    const acctB = await rpcAs('anon', 'SELECT public.account_create($1::text) AS v', ['PGhostB02']);
    assert.equal(acctA.account_no > 0 && /^[A-Za-z0-9]{6}$/.test(acctA.access_code), true);
    const loginA = await rpcAs('anon', `SELECT public.account_login_identity($1::text,$2::text,$3::text) AS v`, ['USERNAME', 'PGhostA01', acctA.access_code]);
    const loginB = await rpcAs('anon', `SELECT public.account_login_identity($1::text,$2::text,$3::text) AS v`, ['USERNAME', 'PGhostB02', acctB.access_code]);
    assert.equal(loginA.status, 'OK'); assert.equal(loginB.status, 'OK');
    const tokenA = loginA.token, tokenB = loginB.token;
    const uidA = (await main.query('SELECT uid::text AS uid FROM public.game_account WHERE account_no=$1', [acctA.account_no])).rows[0].uid;
    const uidB = (await main.query('SELECT uid::text AS uid FROM public.game_account WHERE account_no=$1', [acctB.account_no])).rows[0].uid;
    assert.notEqual(uidA, uidB);
    const resA = await rpcAs('anon', 'SELECT public.resolve_session($1::text)::text AS v', [tokenA]);
    const resB = await rpcAs('anon', 'SELECT public.resolve_session($1::text)::text AS v', [tokenB]);
    add('真实账号 RPC：创建/登录/解析会话得到不同真实 uid', resA === uidA && resB === uidB && uidA !== uidB,
      { accountA: acctA.account_no, accountB: acctB.account_no, uidA, uidB });
    env.accountNos = { A: acctA.account_no, B: acctB.account_no };

    // 活动赛题（使用真实 claim_entry 领取凭证）
    const cid = (await main.query(`INSERT INTO public.challenges(challenge_date,version,map_code,climate,difficulty,start_at,end_at)
      VALUES (DATE '2098-08-01',1,'R1-0000001','clear',1,now()-interval '1 hour',now()+interval '3 hours') RETURNING id`)).rows[0].id;
    env.challengeId = Number(cid);
    const cid2 = (await main.query(`INSERT INTO public.challenges(challenge_date,version,map_code,climate,difficulty,start_at,end_at)
      VALUES (DATE '2098-08-02',1,'R1-0000002','clear',1,now()-interval '1 hour',now()+interval '3 hours') RETURNING id`)).rows[0].id;
    async function entryFor(ch, player = 'PG_GHOST_PLAYER_00001') {
      const r = await rpcAs('anon', 'SELECT public.claim_entry($1::bigint,$2::text) AS v', [ch, player]);
      return r.token;
    }
    const pKey = 'PG_GHOST_PLAYER_00001';
    const validSamples = [[0, 0, 0, 0], [100, 120, -35, 250], [200, -80, 20, -150]];
    async function submitNew(opts = {}) {
      const sid = opts.sid || crypto.randomUUID();
      const ch = opts.ch || cid;
      const token = opts.token || await entryFor(ch, opts.player || pKey);
      const player = opts.player || pKey;
      const session = opts.session === undefined ? tokenA : opts.session;
      const accNo = opts.accNo === undefined ? acctA.account_no : opts.accNo;
      const publish = opts.publish === undefined ? true : opts.publish;
      const samples = opts.samples || validSamples;
      const timeMs = opts.timeMs === undefined ? 200 : opts.timeMs;
      const mapCode = opts.mapCode || 'R1-0000001';
      const role = opts.role || 'anon';
      const sql = `SELECT public.submit_result_with_ghost($1::uuid,$2::text,$3::bigint,$4::text,$5::integer,$6::text,$7::jsonb,$8::boolean,$9::text,$10::integer) AS v`;
      return { sid, token, player, promise: rpcAs(role, sql, [sid, token, ch, player, timeMs, mapCode, JSON.stringify(samples), publish, session, accNo]) };
    }

    // 授权/同意前置拒绝
    const falseSid = crypto.randomUUID(), falseTok = await entryFor(cid);
    let e = await rpcError('anon', `SELECT public.submit_result_with_ghost($1::uuid,$2::text,$3::bigint,$4::text,$5::integer,$6::text,$7::jsonb,false,$8::text,$9::integer) AS v`, [falseSid, falseTok, cid, pKey, 200, 'R1-0000001', JSON.stringify(validSamples), tokenA, acctA.account_no]);
    add('未勾选同意（publish=false）拒绝且不写入成绩/影子', e && /CONSENT_REQUIRED/.test(e.message) &&
      (await main.query('SELECT count(*)::int AS n FROM public.submissions WHERE submission_id=$1', [falseSid])).rows[0].n === 0,
      { error: e && e.message });
    const r = { sid: falseSid, token: falseTok, player: pKey };
    e = await rpcError('anon', `SELECT public.submit_result_with_ghost($1::uuid,$2::text,$3::bigint,$4::text,$5::integer,$6::text,$7::jsonb,true,$8::text,$9::integer) AS v`, [r.sid, r.token, cid, r.player, 200, 'R1-0000001', JSON.stringify(validSamples), 'INVALID-SESSION-TOKEN-X', acctA.account_no]);
    add('无效/不存在会话返回 AUTH_REQUIRED 且不写入', e && /AUTH_REQUIRED/.test(e.message) &&
      (await main.query('SELECT count(*)::int AS n FROM public.submissions WHERE submission_id=$1', [r.sid])).rows[0].n === 0,
      { error: e && e.message });
    e = await rpcError('anon', `SELECT public.submit_result_with_ghost($1::uuid,$2::text,$3::bigint,$4::text,$5::integer,$6::text,$7::jsonb,true,$8::text,$9::integer) AS v`, [r.sid, r.token, cid, r.player, 200, 'R1-0000001', JSON.stringify(validSamples), tokenB, acctA.account_no]);
    add('账号切换/同意编号不一致返回 CONSENT_ACCOUNT_MISMATCH 且不写入', e && /CONSENT_ACCOUNT_MISMATCH/.test(e.message) &&
      (await main.query('SELECT count(*)::int AS n FROM public.submissions WHERE submission_id=$1', [r.sid])).rows[0].n === 0,
      { error: e && e.message });
    e = await rpcError('anon', `SELECT public.submit_result_with_ghost($1::uuid,$2::text,$3::bigint,$4::text,$5::integer,$6::text,$7::jsonb,true,$8::text,$9::integer) AS v`, [r.sid, r.token, cid, 'bad', 200, 'R1-0000001', JSON.stringify(validSamples), tokenA, acctA.account_no]);
    add('非法 player_key 被拒绝', e && /INVALID_PLAYER_KEY/.test(e.message), { error: e && e.message });
    e = await rpcError('anon', `SELECT public.submit_result_with_ghost($1::uuid,$2::text,$3::bigint,$4::text,$5::integer,$6::text,$7::jsonb,true,$8::text,$9::integer) AS v`, [crypto.randomUUID(), 'INVALID_TOKEN_X', cid, pKey, 200, 'R1-0000001', JSON.stringify(validSamples), tokenA, acctA.account_no]);
    add('无效参赛凭证被拒绝且无成绩/影子', e && /INVALID_TOKEN/.test(e.message) &&
      (await main.query('SELECT count(*)::int AS n FROM public.submissions WHERE player_key=$1', [pKey])).rows[0].n === 0,
      { error: e && e.message });

    // 正常首次提交：真实账号 RPC + 真实 claim_entry 凭证
    const first = await submitNew();
    const firstRes = await first.promise;
    const ref1 = firstRes.ghost && firstRes.ghost.ref;
    add('首次新成绩+有效会话+明确同意：accepted/rank 且创建唯一公开影子',
      firstRes.status === 'accepted' && Number.isSafeInteger(firstRes.rank) && /^[0-9a-f]{32}$/.test(ref1 || ''),
      firstRes);
    assertKeys(firstRes, ['status', 'rank', 'ghost'], '新 RPC 响应');
    assertKeys(firstRes.ghost, ['ref', 'challenge_id', 'version', 'map_code', 'climate', 'time_ms', 'expires_at'], '新 RPC ghost 对象');
    const pub1 = await rpcAs('anon', 'SELECT public.get_public_ghost($1::text) AS v', [ref1]);
    add('公开读取（anon）返回白名单字段与原样轨迹',
      pub1.valid === true && pub1.ref === ref1 && pub1.challenge_id === Number(cid) && pub1.version === 1 &&
      pub1.map_code === 'R1-0000001' && pub1.climate === 'clear' && pub1.time_ms === 200 &&
      typeof pub1.expires_at === 'string' && JSON.stringify(pub1.samples) === JSON.stringify(validSamples),
      pub1);
    assertKeys(pub1, ['valid', 'ref', 'challenge_id', 'version', 'map_code', 'climate', 'time_ms', 'expires_at', 'samples'], 'get_public_ghost');
    const leaks = [uidA, uidB, tokenA, tokenB, acctA.access_code, acctB.access_code, pKey, first.sid, first.token].filter(Boolean);
    add('公开/提交响应与影子表不泄露账号 uid、会话、游客 key、access code、提交/凭证 ID、账号编号',
      !leaks.some(s => JSON.stringify(firstRes).includes(s) || JSON.stringify(pub1).includes(s)) &&
      !Object.prototype.hasOwnProperty.call(meta, 'samples'),
      { leaked: leaks.filter(s => JSON.stringify(firstRes).includes(s) || JSON.stringify(pub1).includes(s)) });
    const row1 = (await main.query(`SELECT ghost_ref,source_submission_id::text,owner_uid::text,challenge_id,version,map_code,climate,time_ms,revoked_at,
      (SELECT count(*)::int FROM information_schema.columns WHERE table_name='public_ghosts' AND column_name='samples') AS has_samples FROM public.public_ghosts WHERE ghost_ref=$1`, [ref1])).rows[0];
    const sub1 = (await main.query('SELECT samples,time_ms,status FROM public.submissions WHERE submission_id=$1', [first.sid])).rows[0];
    const best1 = (await main.query('SELECT source_submission_id::text,time_ms FROM public.daily_best WHERE challenge_id=$1 AND player_key=$2', [cid, pKey])).rows[0];
    add('影子行绑定首次提交、归属真实会话 uid、到期=c.end_at，原轨迹仅在 submissions 保存一份',
      row1 && row1.source_submission_id === first.sid && row1.owner_uid === uidA && Number(row1.challenge_id) === Number(cid) &&
      row1.time_ms === 200 && row1.revoked_at === null && row1.has_samples === 0 &&
      JSON.stringify(sub1.samples) === JSON.stringify(validSamples) && sub1.status === 'accepted' &&
      best1 && best1.source_submission_id === first.sid,
      { row1, best1 });

    // 幂等重试 / 响应丢失
    const retrySame = await rpcAs('anon', `SELECT public.submit_result_with_ghost($1::uuid,$2::text,$3::bigint,$4::text,$5::integer,$6::text,$7::jsonb,true,$8::text,$9::integer) AS v`,
      [first.sid, first.token, cid, pKey, 200, 'R1-0000001', JSON.stringify([[0, 0, 0, 0], [200, 1, 1, 1]]), tokenA, acctA.account_no]);
    const subAfter = (await main.query('SELECT samples FROM public.submissions WHERE submission_id=$1', [first.sid])).rows[0];
    add('响应丢失重试：返回同一状态/名次/影子引用，不采用重试轨迹也不重复建影子',
      retrySame.status === firstRes.status && retrySame.rank === firstRes.rank && retrySame.ghost && retrySame.ghost.ref === ref1 &&
      JSON.stringify(subAfter.samples) === JSON.stringify(validSamples) &&
      (await main.query('SELECT count(*)::int AS n FROM public.public_ghosts WHERE source_submission_id=$1', [first.sid])).rows[0].n === 1,
      retrySame);
    const crossRetry = await rpcAs('anon', `SELECT public.submit_result_with_ghost($1::uuid,$2::text,$3::bigint,$4::text,$5::integer,$6::text,$7::jsonb,true,$8::text,$9::integer) AS v`,
      [first.sid, first.token, cid, pKey, 200, 'R1-0000001', JSON.stringify(validSamples), tokenB, acctB.account_no]);
    add('其他账号重试同一提交不返回他人影子引用，且不新增影子',
      crossRetry.status === 'accepted' && crossRetry.ghost === null &&
      (await main.query('SELECT count(*)::int AS n FROM public.public_ghosts WHERE source_submission_id=$1', [first.sid])).rows[0].n === 1,
      crossRetry);
    const oldAgain = await rpcAs('anon', `SELECT public.submit_result($1::uuid,$2::text,$3::bigint,$4::text,$5::integer,$6::text,$7::jsonb) AS v`,
      [first.sid, first.token, cid, pKey, 200, 'R1-0000001', JSON.stringify(validSamples)]);
    add('旧接口对已公开提交仍保持原幂等返回与签名，不新增影子',
      oldAgain.status === 'accepted' && (await main.query('SELECT count(*)::int AS n FROM public.public_ghosts WHERE source_submission_id=$1', [first.sid])).rows[0].n === 1,
      oldAgain);

    // 旧接口先提交 → 新接口不得补建
    const oldSid = crypto.randomUUID(), oldTok = await entryFor(cid);
    await rpcAs('anon', `SELECT public.submit_result($1::uuid,$2::text,$3::bigint,$4::text,$5::integer,$6::text,$7::jsonb) AS v`,
      [oldSid, oldTok, cid, pKey, 200, 'R1-0000001', JSON.stringify(validSamples)]);
    const afterOld = await rpcAs('anon', `SELECT public.submit_result_with_ghost($1::uuid,$2::text,$3::bigint,$4::text,$5::integer,$6::text,$7::jsonb,true,$8::text,$9::integer) AS v`,
      [oldSid, oldTok, cid, pKey, 200, 'R1-0000001', JSON.stringify(validSamples), tokenA, acctA.account_no]);
    add('旧客户端/历史成绩后调用新 RPC 不得补建公开影子',
      afterOld.status === 'accepted' && afterOld.ghost === null &&
      (await main.query('SELECT count(*)::int AS n FROM public.public_ghosts WHERE source_submission_id=$1', [oldSid])).rows[0].n === 0,
      afterOld);

    // 严格轨迹校验：现有服务端可接受但回放不合规时必须 accepted + ghost null
    const badeCases = [
      ['小数采样', { samples: [[0, 0, 0, 0], [100, 0.5, 0, 0], [200, 0, 0, 0]] }],
      ['时间重复/非严格递增', { samples: [[0, 0, 0, 0], [0, 0, 0, 0], [200, 0, 0, 0]] }],
      ['首点非 0（容差内）', { samples: [[1, 0, 0, 0], [200, 0, 0, 0]] }],
      ['末点与成绩差 1ms', { samples: [[0, 0, 0, 0], [199, 0, 0, 0]] }],
      ['横向越界 851', { samples: [[0, 0, 0, 0], [100, 851, 0, 0], [200, 0, 0, 0]] }],
      ['转向越界 101', { samples: [[0, 0, 0, 0], [100, 0, 101, 0], [200, 0, 0, 0]] }],
      ['偏航越界 631', { samples: [[0, 0, 0, 0], [100, 0, 0, 631], [200, 0, 0, 0]] }],
      ['超过 2048 行上限', { timeMs: 2048, samples: Array.from({ length: 2049 }, (_, i) => [i, 0, 0, 0]) }],
    ];
    let badOk = 0;
    for (const [label, o] of badeCases) {
      const t = await submitNew(o);
      try {
        const v = await t.promise;
        const gcount = (await main.query('SELECT count(*)::int AS n FROM public.public_ghosts WHERE source_submission_id=$1', [t.sid])).rows[0].n;
        const good = v.status === 'accepted' && v.ghost === null && gcount === 0;
        if (good) badOk++;
        else add('严格校验拒绝（' + label + '）', false, { v, gcount });
      } catch (err) {
        add('严格校验拒绝（' + label + '）', false, { error: err.message });
      }
    }
    add('严格轨迹校验：8 类服务端宽松可通过但回放不合规轨迹仍接受成绩且不公开影子', badOk === badeCases.length, { passed: badOk, total: badeCases.length });
    // 服务端既有拒绝轨迹（rejected）同样无影子
    const rej = await submitNew({ timeMs: 0, samples: [[0, 0, 0, 0], [0, 0, 0, 0]] });
    const rejRes = await rej.promise;
    add('既有规则 rejected 成绩不创建影子（rank=null）', rejRes.status === 'rejected' && rejRes.rank === null && rejRes.ghost === null &&
      (await main.query('SELECT count(*)::int AS n FROM public.public_ghosts WHERE source_submission_id=$1', [rej.sid])).rows[0].n === 0, rejRes);
    // 严格校验函数边界（仅数据库 owner 直接调用，内部函数不暴露客户端）
    const vb = (await main.query(`SELECT public.valid_public_ghost_samples($1::jsonb,600000) AS maxok,
      public.valid_public_ghost_samples($2::jsonb,-1) AS negtime,
      public.valid_public_ghost_samples($3::jsonb,200) AS nullrows`, [
      JSON.stringify([[0, 850, -100, 630], [600000, -850, 100, -630]]),
      JSON.stringify([[0, 0, 0, 0], [200, 0, 0, 0]]), 'null'])).rows[0];
    add('严格校验函数边界：整数边界/最大时长通过，负时间与 null 拒绝',
      vb.maxok === true && vb.negtime === false && vb.nullrows === false, vb);

    // 撤销：跨账号拒绝、本人幂等、撤销后读取/管理失效、不可重新公开
    const revByB = await rpcAs('anon', 'SELECT public.revoke_public_ghost($1::text,$2::text) AS v', [ref1, tokenB]);
    add('跨账号撤销统一返回 GHOST_UNAVAILABLE，不改变影子', revByB.revoked === false && revByB.reason === 'GHOST_UNAVAILABLE' &&
      (await rpcAs('anon', 'SELECT public.get_public_ghost($1::text) AS v', [ref1])).valid === true, revByB);
    const revBadSess = await rpcAs('anon', 'SELECT public.revoke_public_ghost($1::text,$2::text) AS v', [ref1, 'NOT-A-SESSION']);
    add('撤销需要有效会话（无效会话 AUTH_REQUIRED）', revBadSess.revoked === false && revBadSess.reason === 'AUTH_REQUIRED', revBadSess);
    const revA = await rpcAs('anon', 'SELECT public.revoke_public_ghost($1::text,$2::text) AS v', [ref1, tokenA]);
    const revRow = (await main.query('SELECT revoked_at IS NOT NULL AS revoked FROM public.public_ghosts WHERE ghost_ref=$1', [ref1])).rows[0];
    add('本人撤销成功并设置 revoked_at（保留审计行不删除）', revA.revoked === true && revA.already_revoked === false && revRow.revoked === true, { revA, revRow });
    const revAgain = await rpcAs('anon', 'SELECT public.revoke_public_ghost($1::text,$2::text) AS v', [ref1, tokenA]);
    add('重复撤销幂等（already_revoked=true）', revAgain.revoked === true && revAgain.already_revoked === true, revAgain);
    const pubAfterRev = await rpcAs('anon', 'SELECT public.get_public_ghost($1::text) AS v', [ref1]);
    add('撤销后公开读取立即失效（统一 GHOST_UNAVAILABLE）', pubAfterRev.valid === false && pubAfterRev.reason === 'GHOST_UNAVAILABLE', pubAfterRev);
    const retryAfterRev = await rpcAs('anon', `SELECT public.submit_result_with_ghost($1::uuid,$2::text,$3::bigint,$4::text,$5::integer,$6::text,$7::jsonb,true,$8::text,$9::integer) AS v`,
      [first.sid, first.token, cid, pKey, 200, 'R1-0000001', JSON.stringify(validSamples), tokenA, acctA.account_no]);
    add('撤销后重试提交不重新公开（ghost=null，撤销终态）',
      retryAfterRev.status === 'accepted' && retryAfterRev.ghost === null &&
      (await main.query('SELECT count(*)::int AS n FROM public.public_ghosts WHERE source_submission_id=$1 AND revoked_at IS NULL', [first.sid])).rows[0].n === 0, retryAfterRev);

    // 新成绩/列表/重新登录/会话撤销
    const second = await submitNew();
    const secondRes = await second.promise;
    const ref2 = secondRes.ghost && secondRes.ghost.ref;
    assert(ref2 && ref2 !== ref1);
    const listA = await rpcAs('anon', 'SELECT public.list_my_public_ghosts($1::text,0) AS v', [tokenA]);
    add('我的有效影子列表：仅返回本人未撤销/未过期项，字段白名单',
      listA.valid === true && listA.items.length === 1 && listA.items[0].ref === ref2 &&
      !leaks.some(s => JSON.stringify(listA).includes(s)) &&
      listA.items.every(it => keysOf(it).sort().join(',') === 'challenge_id,climate,expires_at,map_code,ref,time_ms,version'),
      listA);
    const listB = await rpcAs('anon', 'SELECT public.list_my_public_ghosts($1::text,0) AS v', [tokenB]);
    add('其他账号影子列表为空（看不到他人影子）', listB.valid === true && listB.items.length === 0, listB);
    const listBadSess = await rpcAs('anon', 'SELECT public.list_my_public_ghosts($1::text,0) AS v', ['BAD-SESSION']);
    const listNeg = await rpcAs('anon', 'SELECT public.list_my_public_ghosts($1::text,-1) AS v', [tokenA]);
    add('列表接口无效会话 AUTH_REQUIRED、负偏移 INVALID_OFFSET',
      listBadSess.valid === false && listBadSess.reason === 'AUTH_REQUIRED' && listNeg.valid === false && listNeg.reason === 'INVALID_OFFSET', { listBadSess, listNeg });

    // 撤销会话 → 禁止创建/撤销/列表；重新登录后查询并可撤销
    const revokeSess = await rpcAs('anon', 'SELECT public.session_revoke($1::text) AS v', [tokenA]);
    const resolveAfter = await rpcAs('anon', 'SELECT public.resolve_session($1::text)::text AS v', [tokenA]);
    const expiredTry = await submitNew();
    const expErr = await (async () => { try { await expiredTry.promise; return null; } catch (err) { return err; } })();
    const revAfterSess = await rpcAs('anon', 'SELECT public.revoke_public_ghost($1::text,$2::text) AS v', [ref2, tokenA]);
    const listAfterSess = await rpcAs('anon', 'SELECT public.list_my_public_ghosts($1::text,0) AS v', [tokenA]);
    add('撤销会话后（resolve_session=null）创建/撤销/列表均被拒绝且无新影子',
      revokeSess === true && resolveAfter === null && expErr && /AUTH_REQUIRED/.test(expErr.message) &&
      revAfterSess.reason === 'AUTH_REQUIRED' && listAfterSess.reason === 'AUTH_REQUIRED' &&
      (await main.query('SELECT count(*)::int AS n FROM public.public_ghosts WHERE source_submission_id=$1', [expiredTry.sid])).rows[0].n === 0,
      { revokeSess, resolveAfter, error: expErr && expErr.message, revAfterSess, listAfterSess });
    const reloginA = await rpcAs('anon', `SELECT public.account_login_identity($1::text,$2::text,$3::text) AS v`, ['ACCOUNT_NO', String(acctA.account_no), acctA.access_code]);
    const tokenA2 = reloginA.token;
    const listAgain = await rpcAs('anon', 'SELECT public.list_my_public_ghosts($1::text,0) AS v', [tokenA2]);
    const revA2 = await rpcAs('anon', 'SELECT public.revoke_public_ghost($1::text,$2::text) AS v', [ref2, tokenA2]);
    const listAgain2 = await rpcAs('anon', 'SELECT public.list_my_public_ghosts($1::text,0) AS v', [tokenA2]);
    add('重新登录（新真实会话）后仍可查询并撤销本人影子',
      reloginA.status === 'OK' && listAgain.valid === true && listAgain.items.some(x => x.ref === ref2) &&
      revA2.revoked === true && revA2.already_revoked === false && listAgain2.valid === true && listAgain2.items.length === 0,
      { relogin: reloginA.status, listAgain, revA2, listAgain2 });
    // 会话过期（过期时间）
    const loginExp = await rpcAs('anon', `SELECT public.account_login_identity($1::text,$2::text,$3::text) AS v`, ['ACCOUNT_NO', String(acctB.account_no), acctB.access_code]);
    await main.query('UPDATE public.game_session SET expires_at=now()-interval \'1 second\' WHERE token_hash=public.token_hash($1::text)', [loginExp.token]);
    const expResolve = await rpcAs('anon', 'SELECT public.resolve_session($1::text)::text AS v', [loginExp.token]);
    const expRevoke = await rpcAs('anon', 'SELECT public.revoke_public_ghost($1::text,$2::text) AS v', [ref2, loginExp.token]);
    add('过期会话 resolve_session=null 且撤销被拒', expResolve === null && expRevoke.revoked === false && expRevoke.reason === 'AUTH_REQUIRED', { expResolve, expRevoke });

    // 无效/过期/损坏/赛题不匹配/源状态失效
    const badReads = [];
    for (const badRef of [null, '', 'zz', 'ABCDEF0123456789ABCDEF0123456789', '0'.repeat(32), '0123456789abcdef0123456789abcdef']) {
      const v = await rpcAs('anon', 'SELECT public.get_public_ghost($1::text) AS v', [badRef]);
      badReads.push(v.valid === false && v.reason === 'GHOST_UNAVAILABLE' && keysOf(v).length === 2);
    }
    add('非法格式/不存在引用统一返回 {valid:false, reason:GHOST_UNAVAILABLE} 不泄露内部原因', badReads.every(Boolean), { count: badReads.length });

    const third = await submitNew({ session: tokenA2, accNo: acctA.account_no });
    const thirdRes = await third.promise;
    const ref3 = thirdRes.ghost.ref;
    env.thirdRef = ref3;
    // 有效期过期
    await main.query(`UPDATE public.public_ghosts SET expires_at=now()-interval '1 second' WHERE ghost_ref=$1`, [ref3]);
    const expGhost = await rpcAs('anon', 'SELECT public.get_public_ghost($1::text) AS v', [ref3]);
    const listExp = await rpcAs('anon', 'SELECT public.list_my_public_ghosts($1::text,0) AS v', [tokenA2]);
    add('到期影子读取与列表均不可用', expGhost.valid === false && expGhost.reason === 'GHOST_UNAVAILABLE' &&
      !listExp.items.some(x => x.ref === ref3), { expGhost, listRefs: listExp.items.map(x => x.ref) });
    await main.query(`UPDATE public.public_ghosts SET expires_at=now()+interval '1 hour' WHERE ghost_ref=$1`, [ref3]);
    // 赛题不匹配（map_code / switch challenge version / start window）
    await main.query(`UPDATE public.public_ghosts SET map_code='R1-0000009' WHERE ghost_ref=$1`, [ref3]);
    const mapBad = await rpcAs('anon', 'SELECT public.get_public_ghost($1::text) AS v', [ref3]);
    await main.query(`UPDATE public.public_ghosts SET map_code='R1-0000001' WHERE ghost_ref=$1`, [ref3]);
    await main.query(`UPDATE public.challenges SET map_code='R1-0000008' WHERE id=$1`, [cid]);
    const chalBad = await rpcAs('anon', 'SELECT public.get_public_ghost($1::text) AS v', [ref3]);
    await main.query(`UPDATE public.challenges SET map_code='R1-0000001' WHERE id=$1`, [cid]);
    await main.query(`UPDATE public.challenges SET start_at=now()+interval '1 hour' WHERE id=$1`, [cid]);
    const windowBad = await rpcAs('anon', 'SELECT public.get_public_ghost($1::text) AS v', [ref3]);
    await main.query(`UPDATE public.challenges SET start_at=now()-interval '1 hour' WHERE id=$1`, [cid]);
    const restored3 = await rpcAs('anon', 'SELECT public.get_public_ghost($1::text) AS v', [ref3]);
    add('赛题/地图/窗口不匹配时读取不可用，恢复匹配后重新有效',
      mapBad.valid === false && chalBad.valid === false && windowBad.valid === false && restored3.valid === true,
      { mapBad, chalBad, windowBad, restored: restored3.valid });
    // 源提交状态/时间/断链
    await main.query(`UPDATE public.submissions SET status='rejected' WHERE submission_id=$1`, [third.sid]);
    const srcRej = await rpcAs('anon', 'SELECT public.get_public_ghost($1::text) AS v', [ref3]);
    await main.query(`UPDATE public.submissions SET status='accepted' WHERE submission_id=$1`, [third.sid]);
    await main.query(`UPDATE public.submissions SET time_ms=201 WHERE submission_id=$1`, [third.sid]);
    const srcTime = await rpcAs('anon', 'SELECT public.get_public_ghost($1::text) AS v', [ref3]);
    await main.query(`UPDATE public.submissions SET time_ms=200 WHERE submission_id=$1`, [third.sid]);
    let deleteSourceBlocked = false;
    try { await main.query('DELETE FROM public.submissions WHERE submission_id=$1', [third.sid]); }
    catch (err) { deleteSourceBlocked = err.code === '23503'; }
    add('源提交被拒/时间不一致/尝试删除断链时不可用或被 FK 阻止',
      srcRej.valid === false && srcTime.valid === false && deleteSourceBlocked,
      { srcRej, srcTime, deleteSourceBlocked });

    // 并发：8 连接同请求
    const cSid = crypto.randomUUID(), cPlayer = 'PG_CONCURRENT_000001', cTok = await entryFor(cid, cPlayer);
    const workers = Array.from({ length: 8 }, () => new Client(cfg()));
    await Promise.all(workers.map(w => w.connect()));
    try {
      const callSql = `SELECT public.submit_result_with_ghost($1::uuid,$2::text,$3::bigint,$4::text,$5::integer,$6::text,$7::jsonb,true,$8::text,$9::integer) AS v`;
      const vals = await Promise.all(workers.map(async w => {
        await w.query('BEGIN'); await w.query('SET LOCAL ROLE anon');
        try { const rr = await w.query(callSql, [cSid, cTok, cid, cPlayer, 200, 'R1-0000001', JSON.stringify(validSamples), tokenA2, acctA.account_no]); await w.query('COMMIT'); return rr.rows[0].v; }
        catch (err) { await w.query('ROLLBACK').catch(() => {}); throw err; }
      }));
      const refs = vals.map(v => v.ghost && v.ghost.ref);
      const counts = (await main.query(`SELECT (SELECT count(*)::int FROM public.submissions WHERE submission_id=$1) AS subs,
        (SELECT count(*)::int FROM public.public_ghosts WHERE source_submission_id=$1) AS ghosts`, [cSid])).rows[0];
      add('8 个独立连接并发同一新提交：全部成功、同一影子引用、仅 1 条成绩/影子',
        vals.every(v => v.status === 'accepted' && v.rank !== undefined) && new Set(refs).size === 1 && /^[0-9a-f]{32}$/.test(refs[0] || '') &&
        counts.subs === 1 && counts.ghosts === 1,
        { refs: [...new Set(refs)], counts });
    } finally { await Promise.all(workers.map(w => w.end())); }

    // 并发：旧接口 vs 新接口相同 submission_id（相同/不同凭证、交替顺序）
    const races = [];
    for (let i = 0; i < 8; i++) {
      const rsid = crypto.randomUUID(), rTok1 = await entryFor(cid), rTok2 = i >= 4 ? await entryFor(cid) : rTok1;
      const oldC = new Client(cfg()), newC = new Client(cfg());
      await Promise.all([oldC.connect(), newC.connect()]);
      try {
        const oldRun = async (delay) => { if (delay) await new Promise(res => setTimeout(res, delay)); await oldC.query('BEGIN'); await oldC.query('SET LOCAL ROLE anon'); try { const x = await oldC.query(`SELECT public.submit_result($1::uuid,$2::text,$3::bigint,$4::text,$5::integer,$6::text,$7::jsonb) AS v`, [rsid, rTok1, cid, pKey, 200, 'R1-0000001', JSON.stringify(validSamples)]); await oldC.query('COMMIT'); return x.rows[0].v; } catch (err) { await oldC.query('ROLLBACK').catch(() => {}); throw err; } };
        const newRun = async (delay) => { if (delay) await new Promise(res => setTimeout(res, delay)); await newC.query('BEGIN'); await newC.query('SET LOCAL ROLE anon'); try { const x = await newC.query(`SELECT public.submit_result_with_ghost($1::uuid,$2::text,$3::bigint,$4::text,$5::integer,$6::text,$7::jsonb,true,$8::text,$9::integer) AS v`, [rsid, rTok2, cid, pKey, 200, 'R1-0000001', JSON.stringify(validSamples), tokenA2, acctA.account_no]); await newC.query('COMMIT'); return x.rows[0].v; } catch (err) { await newC.query('ROLLBACK').catch(() => {}); throw err; } };
        // 前 4 轮旧接口先发起；后 4 轮新接口先发起、旧接口延迟 25ms，确保两种胜者都实际覆盖。
        const [ov, nv] = i < 4 ? await Promise.all([oldRun(0), newRun(0)]) : await Promise.all([newRun(0), oldRun(25)]).then(([n, o]) => [o, n]);
        const n = (await main.query(`SELECT (SELECT count(*)::int FROM public.submissions WHERE submission_id=$1) AS subs,
          (SELECT count(*)::int FROM public.public_ghosts WHERE source_submission_id=$1) AS ghosts`, [rsid])).rows[0];
        const ok = ov.status === 'accepted' && nv.status === 'accepted' && n.subs === 1 && n.ghosts === (nv.ghost ? 1 : 0);
        races.push({ i, sameToken: i < 4, newHadGhost: !!nv.ghost, ghosts: n.ghosts, ok });
      } finally { await oldC.end(); await newC.end(); }
    }
    add('旧/新接口并发竞争同一提交：均成功且最终影子数=新接口是否获胜（不事后补建）',
      races.every(x => x.ok) && races.some(x => x.ghosts === 0) && races.some(x => x.ghosts === 1), races);

    // 权限：anon/authenticated 直接访问表与内部函数被 42501 拒绝
    const tableDenied = [];
    for (const role of ['anon', 'authenticated']) {
      for (const sql of ['SELECT count(*) FROM public.public_ghosts', 'INSERT INTO public.public_ghosts(ghost_ref,source_submission_id,owner_uid,challenge_id,version,map_code,climate,time_ms,expires_at) VALUES (\'x\',NULL,NULL,1,1,\'x\',\'x\',1,now())', 'UPDATE public.public_ghosts SET time_ms=1', 'DELETE FROM public.public_ghosts']) {
        const er = await rpcError(role, sql);
        tableDenied.push(er && er.code === '42501');
      }
      for (const sql of [`SELECT public.valid_public_ghost_samples('[]'::jsonb,1)`, `SELECT public.public_ghost_response(NULL::uuid,NULL::uuid,'accepted',1)`]) {
        const er = await rpcError(role, sql);
        tableDenied.push(er && er.code === '42501');
      }
    }
    const eff = (await main.query(`SELECT has_table_privilege('anon','public.public_ghosts','SELECT') AS a1,
      has_table_privilege('authenticated','public.public_ghosts','DELETE') AS a2,
      has_function_privilege('anon','public.submit_result_with_ghost(uuid,text,bigint,text,integer,text,jsonb,boolean,text,integer)','EXECUTE') AS a3,
      has_function_privilege('authenticated','public.get_public_ghost(text)','EXECUTE') AS a4,
      has_function_privilege('anon','public.valid_public_ghost_samples(jsonb,integer)','EXECUTE') AS a5,
      has_function_privilege('authenticated','public.public_ghost_response(uuid,uuid,text,integer)','EXECUTE') AS a6`)).rows[0];
    add('anon/authenticated 直读直写影子表与内部函数均 42501，四个 RPC 可执行',
      tableDenied.every(Boolean) && eff.a1 === false && eff.a2 === false && eff.a3 === true && eff.a4 === true && eff.a5 === false && eff.a6 === false,
      { tableDenied, eff });

    // 回滚：先记录旧表数据哈希，逐条执行回滚脚本，核对无删除/修改
    const beforeHash = async () => {
      const tables = ['challenges', 'submissions', 'daily_best', 'entries', 'game_account', 'game_session', 'friend_targets'];
      const out = {};
      for (const t of tables) {
        const rr = await main.query(`SELECT * FROM public.${t} ORDER BY 1`);
        out[t] = { count: rr.rows.length, hash: sha256(JSON.stringify(rr.rows)) };
      }
      return out;
    };
    const preRollback = await beforeHash();
    const rollbackText = fs.readFileSync(path.join(DB_DIR, '010_public_ghosts_rollback.sql'), 'utf8');
    const rbStmts = splitSql(rollbackText);
    for (const s of rbStmts) await main.query(s);
    const postRollback = await beforeHash();
    const gone = (await main.query(`SELECT to_regclass('public.public_ghosts') IS NULL AS tbl,
      to_regprocedure('public.submit_result_with_ghost(uuid,text,bigint,text,integer,text,jsonb,boolean,text,integer)') IS NULL AS f1,
      to_regprocedure('public.list_my_public_ghosts(text,integer)') IS NULL AS f2,
      to_regprocedure('public.revoke_public_ghost(text,text)') IS NULL AS f3,
      to_regprocedure('public.get_public_ghost(text)') IS NULL AS f4,
      to_regprocedure('public.public_ghost_response(uuid,uuid,text,integer)') IS NULL AS f5,
      to_regprocedure('public.valid_public_ghost_samples(jsonb,integer)') IS NULL AS f6,
      to_regprocedure('public.submit_result(uuid,text,bigint,text,integer,text,jsonb)') IS NOT NULL AS oldSubmit`)).rows[0];
    add('回滚逐条执行：仅删除 010 新表/6 函数，旧表与既有数据逐字节不变，旧 RPC 保留',
      rbStmts.length === 7 && Object.values(gone).every(Boolean) && gone.oldsubmit === true &&
      JSON.stringify(preRollback) === JSON.stringify(postRollback),
      { rollbackStatements: rbStmts.length, gone, tables: Object.keys(preRollback).map(t => ({ t, n: postRollback[t].count, same: preRollback[t].hash === postRollback[t].hash })), preRollbackSubs: preRollback.submissions.count, post: postRollback.submissions.count });
    // 回滚后可重新按块应用（确认无不可逆残留）
    for (const b of splitSql(migText)) await main.query(b);
    const reapplied = (await main.query(`SELECT to_regclass('public.public_ghosts') IS NOT NULL AS tbl,
      (SELECT count(*)::int FROM public.public_ghosts) AS rows`)).rows[0];
    add('回滚后可重新按块应用 010（结构恢复、新表为空）', reapplied.tbl === true && reapplied.rows === 0, reapplied);

    env.passed = results.filter(x => x.ok).length; env.total = results.length; env.elapsedMs = Date.now() - t0;
    console.log(`\n${env.passed}/${env.total} checks passed in ${Math.round(env.elapsedMs / 1000)}s`);
    if (env.passed !== env.total) process.exitCode = 1;
  } catch (err) {
    console.error('FATAL', err && err.stack || err);
    env.fatal = String(err && err.message || err);
    env.passed = results.filter(x => x.ok).length; env.total = results.length; env.elapsedMs = Date.now() - t0;
    process.exitCode = 1;
  } finally {
    try { await main.end(); } catch (_) {}
    fs.mkdirSync(path.dirname(OUT), { recursive: true });
    fs.writeFileSync(OUT, JSON.stringify({ env, results, timestamp: new Date().toISOString() }, null, 2));
    ensureStopped();
    try { fs.rmSync(DATA, { recursive: true, force: true }); } catch (_) {}
  }
}
main();
