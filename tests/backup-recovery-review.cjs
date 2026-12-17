// 备份与恢复复核：纯合成数据端到端「源库 → 脱敏导出 → 全新隔离库导入 → 核对」
// 目的：验证当前导出的脱敏副本能否恢复「已有排行榜成绩」及「玩家↔成绩对应关系」。
// 硬约束：仅本机回环两套隔离 PostgreSQL（端口 55441/55442），全部合成数据，绝不连云端、不写云端、不部署、不提交。
// 源库与目标库是两套完全独立的 cluster（不同 data dir / 端口），模拟真实异地恢复到空库。
'use strict';
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
let pg;
try { pg = require('pg'); } catch (_) { pg = require('/tmp/od-pg-test/node_modules/pg'); }
const { Client } = pg;

const BIN = '/tmp/od-pg-test/node_modules/@embedded-postgres/darwin-x64/native/bin';
const SRC = { DATA: '/tmp/od-review-src-20261217', PORT: 55441 };
const DST = { DATA: '/tmp/od-review-dst-20261217', PORT: 55442 };
const HOST = '127.0.0.1';
const ROOT = path.join(__dirname, '..', 'docs', 'superpowers', 'database');
const OUT = '/tmp/od-review-20261217';
const REPORT = path.join(OUT, 'review_report.json');
const UTC = `to_char($COL AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US')`;

function run(bin, args) { return execFileSync(path.join(BIN, bin), args, { stdio: 'pipe' }).toString(); }
function stopCluster(cfg) { try { run('pg_ctl', ['-D', cfg.DATA, '-m', 'immediate', 'stop']); } catch (_) {} }
function freshCluster(cfg) {
  stopCluster(cfg);
  if (fs.existsSync(cfg.DATA)) fs.rmSync(cfg.DATA, { recursive: true, force: true });
  fs.mkdirSync(cfg.DATA, { recursive: true });
  run('initdb', ['-D', cfg.DATA, '--auth=trust', '-U', 'postgres', '--no-locale', '-E', 'UTF8']);
  run('pg_ctl', ['-D', cfg.DATA, '-o', `-p ${cfg.PORT} -h ${HOST} -k ${cfg.DATA}`, '-l', path.join(cfg.DATA, 'server.log'), 'start']);
}
function stripAndSplit(text) {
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
async function execMany(c, stmts) { for (const s of stmts) await c.query(s); }
function fmtDate(v) { if (!v) return v; return (v instanceof Date) ? v.toISOString().slice(0, 10) : String(v).slice(0, 10); }
async function rebuildSchema(c) {
  await execMany(c, [
    `DO $$ BEGIN
       IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon NOLOGIN; END IF;
       IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
     END $$`
  ]);
  for (const f of ['001_tables_and_rls.sql', '002_rpc_functions.sql', '003_current_challenge.sql']) {
    await execMany(c, stripAndSplit(fs.readFileSync(path.join(ROOT, f), 'utf8')));
  }
}
async function connect(cfg) { const c = new Client({ host: HOST, port: cfg.PORT, user: 'postgres', database: 'postgres' }); await c.connect(); return c; }

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  freshCluster(SRC);
  freshCluster(DST);
  const src = await connect(SRC);
  const dst = await connect(DST);
  const checks = [];
  const ck = (name, ok, detail = '') => { checks.push({ name, ok: !!ok, detail }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`); };
  const findings = [];
  const find = (name, detail) => { findings.push({ name, detail }); console.log(`FIND  ${name} — ${detail}`); };

  try {
    // ============ 阶段 1：源库重建 + 纯合成数据 ============
    await rebuildSchema(src);
    await rebuildSchema(dst);

    // 合成赛题：覆盖当前日期窗口，version=1，使 claim/submit RPC 可用
    const today = new Date();
    const dstr = today.toISOString().slice(0, 10);
    const mapCode = 'R1-SYNTHETIC';
    await src.query(
      `INSERT INTO challenges (challenge_date, version, map_code, climate, difficulty, start_at, end_at)
       VALUES ($1::date, 1, $2, 'clear', 1,
               ($1::date || ' 00:00:00+08')::timestamptz,
               (($1::date + 1) || ' 00:00:00+08')::timestamptz)`, [dstr, mapCode]);
    const cidRow = await src.query(`SELECT id FROM challenges WHERE challenge_date=$1::date`, [dstr]);
    const cid = cidRow.rows[0].id;

    // 3 个合成游客（明文 player_key，符合 16-64 位规则），不同成绩
    const players = [
      { key: 'synthetic-player-ALPHA01', ms: 48000 },
      { key: 'synthetic-player-BRAVO02', ms: 55000 },
      { key: 'synthetic-player-CHARLIE3', ms: 62000 },
    ];
    for (let i = 0; i < players.length; i++) {
      const p = players[i];
      const t = await src.query(`SELECT claim_entry($1,$2) AS r`, [cid, p.key]);
      const token = t.rows[0].r.token;
      const sid = `11111111-2222-4333-8444-${String(i + 1).padStart(12, '0')}`;
      const sub = await src.query(
        `SELECT submit_result($1,$2,$3,$4,$5,$6,$7::jsonb) AS r`,
        [sid, token, cid, p.key, p.ms, mapCode, JSON.stringify([[0, 0, 0, 0], [p.ms, 1, 2, 3]])]);
      p.sid = sid;
      p.rank = sub.rows[0].r.rank;
    }
    const srcDaily = await src.query(`SELECT id, challenge_id, player_key, time_ms, source_submission_id, updated_at FROM daily_best ORDER BY (time_ms, updated_at, id)`);
    const srcSubs = await src.query(`SELECT count(*)::int AS n FROM submissions`);
    ck('1.1 源库合成数据就绪（daily_best 3 行 / submissions 3 行）', srcDaily.rows.length === 3 && srcSubs.rows[0].n === 3,
       `daily_best=${srcDaily.rows.length}, submissions=${srcSubs.rows[0].n}`);
    ck('1.2 源库名次口径正确（48000→rank1, 55000→rank2, 62000→rank3）',
       players[0].rank === 1 && players[1].rank === 2 && players[2].rank === 3,
       players.map(p => `${p.ms}:r${p.rank}`).join(','));

    // ============ 阶段 2：用真实 005 模板脱敏分页导出（内存中转，合成数据）============
    // challenges 导出（非敏感）
    const expChallenges = (await src.query(
      `SELECT id, challenge_date, version, map_code, climate, difficulty, start_at, end_at, created_at,
              md5(ROW(challenge_date, version, map_code, climate, difficulty,
                      ${UTC.replace('$COL', 'start_at')}, ${UTC.replace('$COL', 'end_at')})::text) AS row_hash
       FROM challenges WHERE id > $1 ORDER BY id LIMIT $2`, [0, 200])).rows;
    // daily_best 导出（player_key → md5 假名，时间 UTC 文本化）
    const expDaily = (await src.query(
      `SELECT id, challenge_id, md5(player_key) AS player_hash, time_ms, source_submission_id, updated_at,
              ${UTC.replace('$COL', 'updated_at')} AS updated_at_utc,
              md5(ROW(challenge_id, md5(player_key), time_ms, source_submission_id,
                      ${UTC.replace('$COL', 'updated_at')})::text) AS row_hash
       FROM daily_best WHERE id > $1 ORDER BY id LIMIT $2`, [0, 200])).rows;
    // submissions 导出（player_key 假名、去 samples）
    const expSubs = (await src.query(
      `SELECT id, challenge_id, md5(player_key) AS player_hash, submission_id, time_ms, map_code,
              status, reject_reason, received_at, (samples IS NOT NULL) AS has_samples,
              ${UTC.replace('$COL', 'received_at')} AS received_at_utc,
              md5(ROW(challenge_id, md5(player_key), submission_id, time_ms, map_code, status, reject_reason,
                      ${UTC.replace('$COL', 'received_at')})::text) AS row_hash
       FROM submissions WHERE id > $1 ORDER BY id LIMIT $2`, [0, 200])).rows;
    // entries 导出（token 假名）
    const expEntries = (await src.query(
      `SELECT id, challenge_id, md5(player_key) AS player_hash, md5(token) AS token_hash,
              issued_at, consumed_at,
              ${UTC.replace('$COL', 'issued_at')} AS issued_at_utc,
              ${UTC.replace('$COL', 'consumed_at')} AS consumed_at_utc
       FROM entries WHERE id > $1 ORDER BY id LIMIT $2`, [0, 200])).rows;

    const dump = { generated_at: new Date().toISOString(), note: 'SYNTHETIC DATA ONLY', expChallenges, expDaily, expSubs, expEntries };
    fs.writeFileSync(path.join(OUT, 'synthetic_export.json'), JSON.stringify(dump, null, 2));
    // 凭证明文是 64 位 hex；导出侧 token_hash 是 32 位 md5，不应出现 64 位连续 hex
    const tokenPlainLeak = /[0-9a-f]{64}/.test(JSON.stringify(expEntries)) || players.some(p => JSON.stringify(expEntries).includes(p.key));
    ck('2.1 脱敏导出：无明文 player_key、无 samples 明文、无凭证明文',
       !JSON.stringify(expDaily).includes('synthetic-player') && !JSON.stringify(expSubs).includes('synthetic-player') &&
       !('samples' in (expSubs[0] || {})) && !tokenPlainLeak,
       `daily=${expDaily.length}, subs=${expSubs.length}, entries=${expEntries.length}`);

    // 建立 明文→假名 映射（仅内存，用于证明对应关系是否可恢复）
    const keyToHash = {};
    for (const p of players) {
      const h = expDaily.find(r => r.time_ms === p.ms);
      if (h) keyToHash[p.key] = h.player_hash;
    }

    // ============ 阶段 3：导入全新目标库（空库）============
    for (const r of expChallenges) {
      await dst.query(
        `INSERT INTO challenges (id, challenge_date, version, map_code, climate, difficulty, start_at, end_at, created_at)
         OVERRIDING SYSTEM VALUE VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
        [r.id, fmtDate(r.challenge_date), r.version, r.map_code, r.climate, r.difficulty, r.start_at, r.end_at, r.created_at]);
    }
    // daily_best：把假名落回 player_key 列（因为明文不可还原，这是"能恢复的唯一形态"）
    for (const r of expDaily) {
      await dst.query(
        `INSERT INTO daily_best (id, challenge_id, player_key, time_ms, source_submission_id, updated_at)
         OVERRIDING SYSTEM VALUE VALUES ($1,$2,$3,$4,$5,$6)`,
        [r.id, r.challenge_id, r.player_hash, r.time_ms, r.source_submission_id, r.updated_at]);
    }
    // submissions：假名落 player_key；samples NOT NULL → 只能填占位 '[]'（原始采样丢失）
    for (const r of expSubs) {
      await dst.query(
        `INSERT INTO submissions (id, challenge_id, player_key, submission_id, time_ms, map_code, samples, status, reject_reason, received_at)
         OVERRIDING SYSTEM VALUE VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8,$9,$10)`,
        [r.id, r.challenge_id, r.player_hash, r.submission_id, r.time_ms, r.map_code, '[]', r.status, r.reject_reason, r.received_at]);
    }
    // entries：按方案不恢复（目标库 entries 保持 0 行）
    const dstCounts = await dst.query(
      `SELECT (SELECT count(*)::int FROM challenges) AS ch, (SELECT count(*)::int FROM daily_best) AS db,
              (SELECT count(*)::int FROM submissions) AS sb, (SELECT count(*)::int FROM entries) AS en`);
    ck('3.1 恢复库行数：challenges/daily_best/submissions 一致、entries=0',
       dstCounts.rows[0].ch === expChallenges.length && dstCounts.rows[0].db === expDaily.length &&
       dstCounts.rows[0].sb === expSubs.length && dstCounts.rows[0].en === 0,
       `ch=${dstCounts.rows[0].ch},db=${dstCounts.rows[0].db},sb=${dstCounts.rows[0].sb},en=${dstCounts.rows[0].en}`);

    // ============ 阶段 4：关联 / 榜单排序 / row_hash 核对 ============
    const orphan = await dst.query(
      `SELECT (SELECT count(*)::int FROM submissions s LEFT JOIN challenges c ON c.id=s.challenge_id WHERE c.id IS NULL) AS sb,
              (SELECT count(*)::int FROM daily_best d LEFT JOIN challenges c ON c.id=d.challenge_id WHERE c.id IS NULL) AS db`);
    ck('4.1 引用完整性：无孤儿行', orphan.rows[0].sb === 0 && orphan.rows[0].db === 0, `sb=${orphan.rows[0].sb},db=${orphan.rows[0].db}`);
    const badSrc = await dst.query(
      `SELECT count(*)::int AS n FROM daily_best d LEFT JOIN submissions s ON s.submission_id=d.source_submission_id
       WHERE d.source_submission_id IS NOT NULL AND (s.id IS NULL OR s.status<>'accepted')`);
    ck('4.2 source_submission_id 逻辑引用有效', badSrc.rows[0].n === 0, `bad=${badSrc.rows[0].n}`);

    const dstDaily = await dst.query(`SELECT time_ms, updated_at, id FROM daily_best ORDER BY (time_ms, updated_at, id)`);
    const srcOrder = srcDaily.rows.map(r => r.time_ms);
    const dstOrder = dstDaily.rows.map(r => r.time_ms);
    ck('4.3 榜单排序一致（time_ms 升序序列相同）', JSON.stringify(srcOrder) === JSON.stringify(dstOrder),
       `src=[${srcOrder}], dst=[${dstOrder}]`);
    let hashOk = 0;
    for (const r of expDaily) {
      const q = await dst.query(`SELECT md5(ROW($1::bigint,$2::text,$3::int,$4::uuid,$5::text)::text) AS h`,
        [r.challenge_id, r.player_hash, r.time_ms, r.source_submission_id, r.updated_at_utc]);
      if (q.rows[0].h === r.row_hash) hashOk++;
    }
    ck('4.4 行级 row_hash 恢复端可重算', hashOk === expDaily.length, `match=${hashOk}/${expDaily.length}`);

    // ============ 阶段 5：核心问题——原游客身份能否找回成绩（关键）============
    // 5a. 用明文 player_key 查恢复库（原游客在本地持有的 ID）
    const byPlain = [];
    for (const p of players) {
      const r = await dst.query(`SELECT my_rank($1,$2) AS r`, [cid, p.key]);
      byPlain.push({ key: p.key, ...r.rows[0].r });
    }
    const plainFound = byPlain.filter(x => x.best_ms != null).length;
    ck('5.1 原游客用明文 player_key 能找到成绩？——期望 0（证明对应关系丢失）', plainFound === 0,
       `找到=${plainFound}/3；${byPlain.map(x => `${x.key.slice(-6)}:${x.best_ms}`).join(',')}`);
    // 5b. 用假名查（恢复库实际存的 player_key）
    const byHash = [];
    for (const p of players) {
      const h = keyToHash[p.key];
      const r = await dst.query(`SELECT my_rank($1,$2) AS r`, [cid, h]);
      byHash.push({ ms: p.ms, ...r.rows[0].r });
    }
    const hashFound = byHash.filter(x => x.best_ms != null).length;
    ck('5.2 用导出的 md5 假名能找到成绩（恢复库唯一可查形态）', hashFound === 3,
       `找到=${hashFound}/3；${byHash.map(x => `${x.ms}:r${x.rank}`).join(',')}`);
    find('脱敏副本无法恢复「游客明文身份 → 成绩」对应关系',
         '导出用 md5(player_key) 且不可逆；恢复库 player_key 列存的是假名，原游客拿本地明文 ID 查 my_rank 返回 null。榜单名次可重现，但"某个真人/游客"的名次无法认领。');

    // ============ 阶段 6：重复提交行为（幂等）============
    // 6a. 在源库：同 submission_id + 同明文身份重复提交 → 幂等返回首次结果
    const p0 = players[0];
    const reSrc = await src.query(
      `SELECT submit_result($1,$2,$3,$4,$5,$6,$7::jsonb) AS r`,
      [p0.sid, 'any-token', cid, p0.key, p0.ms, mapCode, JSON.stringify([[0, 0, 0, 0], [p0.ms, 1, 2, 3]])]);
    ck('6.1 源库同 submission_id 重复提交幂等（返回 status/rank）',
       reSrc.rows[0].r && reSrc.rows[0].r.status === 'accepted' && reSrc.rows[0].r.rank === 1,
       JSON.stringify(reSrc.rows[0].r));
    // 6b. 在恢复库：原游客用明文身份 + 原 submission_id 再提交 → 期望 SUBMISSION_ID_CONFLICT（身份对不上）
    let conflictErr = null;
    try {
      await dst.query(
        `SELECT submit_result($1,$2,$3,$4,$5,$6,$7::jsonb) AS r`,
        [p0.sid, 'any-token', cid, p0.key, p0.ms, mapCode, JSON.stringify([[0, 0, 0, 0], [p0.ms, 1, 2, 3]])]);
    } catch (e) { conflictErr = e.message; }
    ck('6.2 恢复库原游客明文身份重复提交——期望 SUBMISSION_ID_CONFLICT',
       conflictErr && conflictErr.includes('SUBMISSION_ID_CONFLICT'), conflictErr || '未报错');
    find('恢复库幂等行为与源库不同',
         '恢复库只存假名，重复提交用明文身份会与 stored player_key(假名) 不符 → SUBMISSION_ID_CONFLICT；且 entries 未恢复，任何新提交都会 INVALID_TOKEN。幂等"认领"在脱敏副本上不可用。');
    // 6c. samples 占位
    const sampleState = await dst.query(`SELECT count(*)::int AS n FROM submissions WHERE samples = '[]'::jsonb`);
    find('samples（驾驶采样）无法恢复',
         `恢复库 ${sampleState.rows[0].n}/${expSubs.length} 条 submissions.samples 为占位 '[]'；无法回放/复核成绩合法性、无法做申诉仲裁。`);

    // ============ 阶段 7：分页期间新写入的一致性快照限制（任务60）============
    // 7a. 证明：平台 exec_sql 单条语句、无事务句柄，无法跨多次分页调用持有 REPEATABLE READ 快照。
    //     在隔离库用两条独立查询模拟：第一条分页取快照，期间插入新成绩，第二条再取 → 行数漂移。
    const before = await src.query(`SELECT count(*)::int AS n, max(id) AS hi FROM submissions`);
    const fixedHi = Number(before.rows[0].hi); // 导出开始时捕获并固定水位
    await src.query(
      `INSERT INTO submissions (challenge_id, player_key, submission_id, time_ms, map_code, samples, status)
       VALUES ($1,$2,$3,$4,$5,$6::jsonb,'accepted')`,
      [cid, 'synthetic-player-LATECOMER', '99999999-9999-4999-8999-999999999999', 44000, mapCode, '[[0,0,0,0],[44000,0,0,0]]']);
    const after = await src.query(`SELECT count(*)::int AS n FROM submissions`);
    ck('7.1 分页期间有新写入 → 两次独立查询行数漂移（无快照则不一致）',
       after.rows[0].n === before.rows[0].n + 1, `${before.rows[0].n} → ${after.rows[0].n}`);
    // 7b. 可行替代：导出开始时捕获固定水位，之后每页都带 id <= fixedHi 上界（应用侧固定，非每次重算 max）
    const snap = await src.query(`SELECT count(*)::int AS n FROM submissions WHERE id <= $1`, [fixedHi]);
    ck('7.2 固定 as_of 水位（导出开始时捕获）可排除后续新写入', snap.rows[0].n === Number(before.rows[0].n),
       `水位内=${snap.rows[0].n}（捕获时=${before.rows[0].n}, hi=${fixedHi}, 现总数=${after.rows[0].n}）`);
    find('分页导出的快照一致性限制',
         '平台 exec_sql 为单条语句、无会话/事务句柄，不能跨多次分页调用持有 REPEATABLE READ 事务快照；导出期间若新成绩写入，页间可能重复或漏行。可行替代：①低峰/停服窗口导出；②单条 SQL 内 as_of 水位（max id）固定边界；③导出前后各取一次聚合快照，若不一致则整批重导；④附录 entries 与 daily_best 用同一水位。隔离库已验证 7.1 漂移存在、7.2 水位可行；云端真实并发下未验证。');

    // ============ 输出报告 ============
    const passed = checks.filter(x => x.ok).length;
    const report = {
      generated_at: new Date().toISOString(),
      target: 'two isolated local PostgreSQL clusters ONLY (no cloud connection)',
      source: SRC.DATA + ':' + SRC.PORT, destination: DST.DATA + ':' + DST.PORT,
      data: 'SYNTHETIC ONLY',
      checks, findings,
      summary: { total: checks.length, passed, failed: checks.length - passed, findings: findings.length }
    };
    fs.writeFileSync(REPORT, JSON.stringify(report, null, 2));
    console.log(`\n结果：${passed}/${checks.length} 通过；数据损失发现 ${findings.length} 项；报告：${REPORT}`);
    if (passed !== checks.length) process.exitCode = 1;
  } finally {
    await src.end(); await dst.end();
    stopCluster(SRC); stopCluster(DST);
  }
})().catch(e => { try { stopCluster(SRC); stopCluster(DST); } catch (_) {} console.error('ERROR', e); process.exit(1); });
