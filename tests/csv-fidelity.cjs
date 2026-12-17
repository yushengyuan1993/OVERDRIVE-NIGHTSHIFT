// 逐表 CSV 导出保真度验证（纯合成数据，双隔离库）
// 目的：评估「管理页逐表导出 CSV」这类介质在 全部行/字段/JSONB/时间精度/表间关联 上的保真能力。
// 重要口径：本脚本用 PostgreSQL 标准 COPY TO/FROM CSV 作为「逐表 CSV」的代理模型。
//   平台管理页导出的 CSV 具体格式（列名/时间格式/JSONB 表示/NULL 处理）无法在本地取得，
//   标为「未验证」。本脚本结论适用于「若平台导出的是标准 CSV」的通用保真分析，不冒充已验证平台实际产物。
// 硬约束：仅本机回环两套隔离 PostgreSQL（55443/55444），纯合成数据，绝不连云端、不写云端、不部署、不提交。
'use strict';
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
let pg;
try { pg = require('pg'); } catch (_) { pg = require('/tmp/od-pg-test/node_modules/pg'); }
const { Client } = pg;

const BIN = '/tmp/od-pg-test/node_modules/@embedded-postgres/darwin-x64/native/bin';
const SRC = { DATA: '/tmp/od-csv-src-20261217', PORT: 55443 };
const DST = { DATA: '/tmp/od-csv-dst-20261217', PORT: 55444 };
const HOST = '127.0.0.1';
const ROOT = path.join(__dirname, '..', 'docs', 'superpowers', 'database');
const OUT = '/tmp/od-csv-fidelity-20261217';
const REPORT = path.join(OUT, 'csv_fidelity_report.json');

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
  freshCluster(SRC); freshCluster(DST);
  const src = await connect(SRC); const dst = await connect(DST);
  const checks = [], findings = [];
  const ck = (name, ok, detail = '') => { checks.push({ name, ok: !!ok, detail }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`); };
  const find = (name, detail) => { findings.push({ name, detail }); console.log(`FIND  ${name} — ${detail}`); };
  // timestamptz 微秒文本（UTC 定长），用于精度 round-trip 比对
  const UTC = col => `to_char(${col} AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US')`;

  try {
    await rebuildSchema(src); await rebuildSchema(dst);

    // ---- 源库合成数据：含 JSONB samples、微秒时间、NULL source_submission_id ----
    const dstr = new Date().toISOString().slice(0, 10);
    const mapCode = 'R1-CSVTEST';
    await src.query(
      `INSERT INTO challenges (challenge_date, version, map_code, climate, difficulty, start_at, end_at)
       VALUES ($1::date,1,$2,'clear',1,($1::date||' 00:00:00+08')::timestamptz,(($1::date+1)||' 00:00:00+08')::timestamptz)`, [dstr, mapCode]);
    const cid = (await src.query(`SELECT id FROM challenges WHERE challenge_date=$1::date`, [dstr])).rows[0].id;

    const players = [
      { key: 'csvtest-player-ALPHA01', ms: 47000 },
      { key: 'csvtest-player-BRAVO02', ms: 53000, extra: true }, // extra 用于制造一条 samples 更丰富的记录
    ];
    for (let i = 0; i < players.length; i++) {
      const p = players[i];
      const token = (await src.query(`SELECT claim_entry($1,$2) AS r`, [cid, p.key])).rows[0].r.token;
      const sid = `aaaa1111-bbbb-4ccc-8ddd-${String(i + 1).padStart(12, '0')}`;
      const samples = p.extra
        ? JSON.stringify([[0,0,0,0],[1000,1,2,3],[p.ms,4,5,6]])
        : JSON.stringify([[0,0,0,0],[p.ms,1,2,3]]);
      await src.query(`SELECT submit_result($1,$2,$3,$4,$5,$6,$7::jsonb) AS r`,
        [sid, token, cid, p.key, p.ms, mapCode, samples]);
    }
    // 再插一条 rejected 提交（验证 status/reject_reason 与 JSONB 保真）
    const rToken = (await src.query(`SELECT claim_entry($1,$2) AS r`, [cid, 'csvtest-player-REJECT03'])).rows[0].r.token;
    await src.query(`SELECT submit_result($1,$2,$3,$4,$5,$6,$7::jsonb) AS r`,
      ['bbbb2222-cccc-4ddd-8eee-000000000001', rToken, cid, 'csvtest-player-REJECT03', 999999, 'WRONG-MAP',
       JSON.stringify([[0,0,0,0],[1000,0,0,0]])]);

    // 记录源侧微秒文本与 JSONB 原文（导出前）
    const srcMeta = await src.query(
      `SELECT submission_id, ${UTC('received_at')} AS recv, samples::text AS samples_text
       FROM submissions ORDER BY id`);

    // ---- 逐表 COPY TO CSV（服务端 COPY，代理「逐表导出 CSV」）----
    const tables = ['challenges', 'entries', 'submissions', 'daily_best'];
    for (const t of tables) {
      await src.query(`COPY (SELECT * FROM ${t} ORDER BY id) TO '${OUT}/${t}.csv' WITH CSV HEADER`);
    }
    const subCsv = fs.readFileSync(path.join(OUT, 'submissions.csv'), 'utf8');
    ck('1.1 四表均导出 CSV 文件', tables.every(t => fs.existsSync(path.join(OUT, t + '.csv'))), tables.join(','));
    // 观察 CSV 表示：时间是否含微秒、JSONB 是否为带引号 JSON 串、NULL 是否为空字段
    const hasMicro = /\.\d{6}/.test(subCsv);
    const hasJson = /\[\[\s*0,\s*0,\s*0,\s*0\]/.test(subCsv);
    ck('1.2 CSV 保留 timestamptz 微秒', hasMicro, hasMicro ? '含 6 位微秒' : '未见微秒');
    ck('1.3 JSONB 以 JSON 文本形式出现在 CSV', hasJson, hasJson ? 'samples 为 JSON 数组串' : '未识别');

    // ---- 全新空库导入：staging 表 COPY FROM → INSERT OVERRIDING SYSTEM VALUE（处理 IDENTITY）----
    // 揭示真实问题：CSV 不含类型/IDENTITY 信息，逐表恢复到空库需先建结构并显式处理 identity。
    for (const t of tables) {
      await dst.query(`CREATE TABLE stage_${t} (LIKE ${t} INCLUDING DEFAULTS)`);
      // LIKE 默认含 GENERATED ... IDENTITY，COPY FROM 带 id 列会被拒；这里用不含 identity 的 staging
      await dst.query(`ALTER TABLE stage_${t} ALTER COLUMN id DROP IDENTITY IF EXISTS`);
      await dst.query(`COPY stage_${t} FROM '${OUT}/${t}.csv' WITH CSV HEADER`);
    }
    const stageCounts = await dst.query(
      `SELECT (SELECT count(*)::int FROM stage_challenges) ch,(SELECT count(*)::int FROM stage_entries) en,
              (SELECT count(*)::int FROM stage_submissions) sb,(SELECT count(*)::int FROM stage_daily_best) db`);
    ck('2.1 staging 逐表导入行数与源一致', stageCounts.rows[0].ch === 1 && stageCounts.rows[0].en === 3 &&
       stageCounts.rows[0].sb === 3 && stageCounts.rows[0].db === 2,
       `ch=${stageCounts.rows[0].ch},en=${stageCounts.rows[0].en},sb=${stageCounts.rows[0].sb},db=${stageCounts.rows[0].db}`);

    // JSONB 列：LIKE 保留 jsonb 类型，COPY FROM 直接解析为 jsonb；逐行比对源 samples 原文
    let jsonMatch = 0;
    const dstSamples = await dst.query(`SELECT submission_id, samples::text AS t FROM stage_submissions ORDER BY id`);
    for (const r of dstSamples.rows) {
      const orig = srcMeta.rows.find(s => String(s.submission_id) === String(r.submission_id));
      if (orig && orig.samples_text === r.t) jsonMatch++;
    }
    ck('2.2 JSONB samples 原文往返一致', jsonMatch === srcMeta.rows.length, `match=${jsonMatch}/${srcMeta.rows.length}`);

    // 时间精度：直接比对 CSV 导入后的微秒文本（COPY 保留 timestamptz 原值）
    const dstRecv = await dst.query(`SELECT submission_id, ${UTC('received_at')} AS recv FROM stage_submissions ORDER BY id`);
    let timeMatch = 0;
    for (const r of dstRecv.rows) {
      const o = srcMeta.rows.find(s => String(s.submission_id) === String(r.submission_id));
      if (o && o.recv === r.recv) timeMatch++;
    }
    ck('2.3 timestamptz 微秒往返一致', timeMatch === srcMeta.rows.length, `match=${timeMatch}/${srcMeta.rows.length}`);

    // 正式表：从 staging 导入（保留 id、验证关联与榜单）
    await dst.query(`INSERT INTO challenges (id,challenge_date,version,map_code,climate,difficulty,start_at,end_at,created_at)
                     OVERRIDING SYSTEM VALUE
                     SELECT id,challenge_date,version,map_code,climate,difficulty,start_at,end_at,created_at FROM stage_challenges
                     ON CONFLICT (id) DO NOTHING`);
    await dst.query(`INSERT INTO entries (id,challenge_id,player_key,token,issued_at,consumed_at)
                     OVERRIDING SYSTEM VALUE SELECT * FROM stage_entries ON CONFLICT (id) DO NOTHING`);
    await dst.query(`INSERT INTO submissions (id,challenge_id,player_key,submission_id,time_ms,map_code,samples,received_at,status,reject_reason)
                     OVERRIDING SYSTEM VALUE SELECT * FROM stage_submissions ON CONFLICT (id) DO NOTHING`);
    await dst.query(`INSERT INTO daily_best (id,challenge_id,player_key,time_ms,source_submission_id,updated_at)
                     OVERRIDING SYSTEM VALUE SELECT * FROM stage_daily_best ON CONFLICT (id) DO NOTHING`);

    const orphan = await dst.query(
      `SELECT (SELECT count(*)::int FROM submissions s LEFT JOIN challenges c ON c.id=s.challenge_id WHERE c.id IS NULL) sb,
              (SELECT count(*)::int FROM daily_best d LEFT JOIN challenges c ON c.id=d.challenge_id WHERE c.id IS NULL) db,
              (SELECT count(*)::int FROM daily_best d LEFT JOIN submissions s ON s.submission_id=d.source_submission_id WHERE d.source_submission_id IS NOT NULL AND s.id IS NULL) bad`);
    ck('3.1 表间关联经 CSV 往返保持（字段值层面）',
       orphan.rows[0].sb === 0 && orphan.rows[0].db === 0 && orphan.rows[0].bad === 0,
       `sb=${orphan.rows[0].sb},db=${orphan.rows[0].db},bad=${orphan.rows[0].bad}`);
    const order = await dst.query(`SELECT time_ms FROM daily_best ORDER BY (time_ms, updated_at, id)`);
    ck('3.2 榜单排序一致', JSON.stringify(order.rows.map(r => r.time_ms)) === JSON.stringify([47000, 53000]),
       `dst=[${order.rows.map(r => r.time_ms)}]`);
    const statusOk = await dst.query(`SELECT count(*)::int AS n FROM submissions WHERE status='rejected' AND reject_reason IS NOT NULL`);
    ck('3.3 rejected 状态与原因经 CSV 保留', statusOk.rows[0].n === 1, `rejected=${statusOk.rows[0].n}`);

    // ---- 无法自动保留 / 未验证项 ----
    find('CSV 不含类型/结构/索引/RPC/RLS/权限',
         'CSV 只有数据行与列名，无列类型、主键/唯一/外键、IDENTITY、索引、RLS 策略、GRANT、RPC 函数。本脚本靠 001/002/003 预建结构 + staging DROP IDENTITY + OVERRIDING 才恢复成功；平台逐表 CSV 不含这些元数据，须另行重建。');
    find('CSV 逐表导出无跨表同一时点快照',
         '四表是分四次 COPY/导出，无法保证同一事务快照；平台逐表点击「导出 CSV」同理，页间可能有新写入。本脚本源库静止故未暴露漂移；真实并发一致性未验证。');
    find('NULL 与空串/类型歧义需人工判定',
         'CSV 中 NULL source_submission_id 为空字段，导入时依赖目标列类型判为 NULL；若列被误建为 TEXT 会变成空串。逐表 CSV 恢复对类型正确性高度敏感。');
    find('平台 CSV 实际格式未验证',
         '本脚本用 PG 标准 COPY CSV 作为代理。平台管理页导出 CSV 的列名、时间格式、JSONB 表示、NULL/换行转义、是否全量/分页上限均未取得真实样本，标为未验证；不得据此宣称平台 CSV 恢复已验证。');
    find('玩家身份关联仍受脱敏口径约束',
         '本脚本源库用明文 player_key 逐表导出 CSV，故身份可往返；但平台实际 CSV 是否导出明文 player_key（准敏感）、是否脱敏，未验证。若沿用此前 md5 脱敏口径，身份仍不可认领（见方案 §10）。');

    const passed = checks.filter(x => x.ok).length;
    const report = {
      generated_at: new Date().toISOString(),
      target: 'two isolated local PostgreSQL clusters ONLY (no cloud connection)',
      caveat: 'Standard PG COPY CSV used as PROXY for table-by-table CSV export; platform actual CSV format NOT verified.',
      data: 'SYNTHETIC ONLY', source: `${SRC.DATA}:${SRC.PORT}`, destination: `${DST.DATA}:${DST.PORT}`,
      checks, findings, summary: { total: checks.length, passed, failed: checks.length - passed, findings: findings.length }
    };
    fs.writeFileSync(REPORT, JSON.stringify(report, null, 2));
    console.log(`\n结果：${passed}/${checks.length} 通过；发现/未验证 ${findings.length} 项；报告：${REPORT}`);
    if (passed !== checks.length) process.exitCode = 1;
  } finally {
    await src.end(); await dst.end(); stopCluster(SRC); stopCluster(DST);
  }
})().catch(e => { try { stopCluster(SRC); stopCluster(DST); } catch (_) {} console.error('ERROR', e); process.exit(1); });
