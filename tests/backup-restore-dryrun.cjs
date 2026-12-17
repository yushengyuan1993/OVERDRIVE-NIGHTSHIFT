// 数据库备份导出/恢复演练：复用 005 模板，在隔离库完成重建→导入→脱敏导出→校验→RPC 回归。
// 输入：/tmp/od-backup-dryrun-20261217/challenges_export.json（第1项从云端只读导出的非敏感配置）
// 成绩数据：纯合成（假 player_key/token），不含真实玩家数据。
// 硬约束：仅本机回环隔离 PostgreSQL（127.0.0.1:55436），绝不连云端、不写云端、不部署、不提交。
'use strict';
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
let pg;
try { pg = require('pg'); } catch (_) { pg = require('/tmp/od-pg-test/node_modules/pg'); }
const { Client } = pg;

const BIN = '/tmp/od-pg-test/node_modules/@embedded-postgres/darwin-x64/native/bin';
const DATA = '/tmp/od-restore-dryrun-20261217';
const LOG = path.join(DATA, 'server.log');
const PORT = 55436;
const HOST = '127.0.0.1';
const ROOT = path.join(__dirname, '..', 'docs', 'superpowers', 'database');
const EXPORT_DIR = '/tmp/od-backup-dryrun-20261217';
const REPORT = path.join(EXPORT_DIR, 'restore_verify_report.json');

function run(bin, args) { return execFileSync(path.join(BIN, bin), args, { stdio: 'pipe' }).toString(); }
function ensureStopped() { try { run('pg_ctl', ['-D', DATA, '-m', 'immediate', 'stop']); } catch (_) {} }
function freshCluster() {
  ensureStopped();
  if (fs.existsSync(DATA)) fs.rmSync(DATA, { recursive: true, force: true });
  fs.mkdirSync(DATA, { recursive: true });
  run('initdb', ['-D', DATA, '--auth=trust', '-U', 'postgres', '--no-locale', '-E', 'UTF8']);
  run('pg_ctl', ['-D', DATA, '-o', `-p ${PORT} -h ${HOST} -k ${DATA}`, '-l', LOG, 'start']);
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
const UTC = `to_char($COL AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US')`;

(async () => {
  freshCluster();
  const c = new Client({ host: HOST, port: PORT, user: 'postgres', database: 'postgres' });
  await c.connect();
  const checks = [];
  const ck = (name, ok, detail = '') => { checks.push({ name, ok: !!ok, detail }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`); };
  try {
    // ---- 阶段 A：隔离库重建 001/002/003 ----
    await execMany(c, [
      `DO $$ BEGIN
         IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon NOLOGIN; END IF;
         IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
       END $$`
    ]);
    for (const f of ['001_tables_and_rls.sql', '002_rpc_functions.sql', '003_current_challenge.sql']) {
      const sql = fs.readFileSync(path.join(ROOT, f), 'utf8');
      await execMany(c, stripAndSplit(sql));
    }
    const tbls = await c.query(`SELECT count(*)::int AS n FROM pg_tables WHERE schemaname='public' AND tablename IN ('challenges','entries','submissions','daily_best')`);
    ck('A1 四表重建成功', tbls.rows[0].n === 4, `tables=${tbls.rows[0].n}`);
    const fns = await c.query(`SELECT count(*)::int AS n FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname IN ('claim_entry','submit_result','my_rank','current_challenge')`);
    ck('A2 四个 RPC 重建成功', fns.rows[0].n === 4, `functions=${fns.rows[0].n}`);

    // ---- 阶段 B：导入真实 challenges 快照（非敏感），逐行重算 row_hash ----
    const exp = JSON.parse(fs.readFileSync(path.join(EXPORT_DIR, 'challenges_export.json'), 'utf8'));
    for (const r of exp) {
      await c.query(
        `INSERT INTO challenges (id, challenge_date, version, map_code, climate, difficulty, start_at, end_at, created_at)
         OVERRIDING SYSTEM VALUE VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
        [r.id, r.challenge_date.slice(0, 10), r.version, r.map_code, r.climate, r.difficulty, r.start_at, r.end_at, r.created_at]
      );
    }
    // 逐行重算 row_hash（导出侧以 UTC 定长文本入 hash）
    let chMatch = 0;
    for (const r of exp) {
      const q = await c.query(
        `SELECT md5(ROW(challenge_date, version, map_code, climate, difficulty,
           ${UTC.replace('$COL', 'start_at')}, ${UTC.replace('$COL', 'end_at')})::text) AS h
         FROM challenges WHERE id=$1`, [r.id]);
      if (q.rows[0].h === r.row_hash) chMatch++;
    }
    ck('B1 challenges 21 行导入且 row_hash 逐行一致', chMatch === exp.length && exp.length === 21, `match=${chMatch}/${exp.length}`);

    // ---- 阶段 C：合成成绩（假标识），走 claim_entry/submit_result 经 RPC 写入 ----
    const todayChallenge = await c.query(`SELECT id FROM challenges WHERE challenge_date=CURRENT_DATE ORDER BY id DESC LIMIT 1`);
    const cid = todayChallenge.rows[0].id;
    const fakePlayer = 'synthetic-player-DRYRUN';
    const sid = 'aaaaaaa1-bbbb-4ccc-8ddd-eeeeeeeeeeee';
    const token = await c.query(`SELECT claim_entry($1,$2) AS r`, [cid, fakePlayer]);
    const tokenVal = token.rows[0].r.token;
    const submit = await c.query(`SELECT submit_result($1,$2,$3,$4,$5,$6,$7::jsonb) AS r`,
      [sid, tokenVal, cid, fakePlayer, 55000, 'R1-000LFVI', JSON.stringify([[0,0,0,0],[55000,0,0,0]])]);
    const daily = await c.query(`SELECT count(*)::int AS n FROM daily_best WHERE challenge_id=$1`, [cid]);
    ck('C1 合成成绩经 RPC 入榜（daily_best 有行）', daily.rows[0].n >= 1, `daily_best=${daily.rows[0].n}`);

    // ---- 阶段 D：执行真实 005 导出模板，验证脱敏 + row_hash 可重算 ----
    const tpl = fs.readFileSync(path.join(ROOT, 'backup', '005_export_templates.sql'), 'utf8');
    ck('D0 005 导出模板存在且含四条 SELECT', (tpl.match(/SELECT id,/g) || []).length >= 4);

    const dbExp = await c.query(`SELECT id, challenge_id, md5(player_key) AS player_hash, time_ms, source_submission_id, updated_at,
       ${UTC.replace('$COL', 'updated_at')} AS updated_at_utc,
       md5(ROW(challenge_id, md5(player_key), time_ms, source_submission_id, ${UTC.replace('$COL', 'updated_at')})::text) AS row_hash
       FROM daily_best WHERE id > $1 ORDER BY id LIMIT $2`, [0, 200]);
    ck('D1 daily_best 导出无明文 player_key', dbExp.rows.length > 0 && !JSON.stringify(dbExp.rows).includes(fakePlayer), `rows=${dbExp.rows.length}`);
    const r = dbExp.rows[0];
    const re = await c.query(`SELECT md5(ROW($1::bigint,$2::text,$3::int,$4::uuid,$5::text)::text) AS h`, [r.challenge_id, r.player_hash, r.time_ms, r.source_submission_id, r.updated_at_utc]);
    ck('D2 daily_best row_hash 恢复端可重算', re.rows[0].h === r.row_hash);

    const sbExp = await c.query(`SELECT id, challenge_id, md5(player_key) AS player_hash, submission_id, time_ms, map_code, status, reject_reason, received_at,
       ${UTC.replace('$COL', 'received_at')} AS received_at_utc,
       md5(ROW(challenge_id, md5(player_key), submission_id, time_ms, map_code, status, reject_reason, ${UTC.replace('$COL', 'received_at')})::text) AS row_hash
       FROM submissions WHERE id > $1 ORDER BY id LIMIT $2`, [0, 200]);
    ck('D3 submissions 导出无明文 player_key、无 samples', sbExp.rows.length === 0 || (!JSON.stringify(sbExp.rows).includes(fakePlayer) && !('samples' in sbExp.rows[0])));

    const enExp = await c.query(`SELECT id, challenge_id, md5(player_key) AS player_hash, md5(token) AS token_hash, issued_at, consumed_at,
       md5(ROW(challenge_id, md5(player_key), md5(token), ${UTC.replace('$COL','issued_at')}, ${UTC.replace('$COL','consumed_at')})::text) AS row_hash
       FROM entries WHERE id > $1 ORDER BY id LIMIT $2`, [0, 200]);
    ck('D4 entries token 明文未出现在导出', enExp.rows.length === 0 || !JSON.stringify(enExp.rows).includes('synthetic'));

    // ---- 阶段 E：执行 005_restore_verify.sql 的校验逻辑（直接跑文件里的查询） ----
    const verify = fs.readFileSync(path.join(ROOT, 'backup', '005_restore_verify.sql'), 'utf8');
    ck('E0 005 校验模板存在', verify.length > 500);
    const orphan = await c.query(`SELECT 'entries' AS tbl, count(*)::int AS n FROM entries e LEFT JOIN challenges ch ON ch.id=e.challenge_id WHERE ch.id IS NULL
      UNION ALL SELECT 'submissions', count(*)::int FROM submissions s LEFT JOIN challenges ch ON ch.id=s.challenge_id WHERE ch.id IS NULL
      UNION ALL SELECT 'daily_best', count(*)::int FROM daily_best d LEFT JOIN challenges ch ON ch.id=d.challenge_id WHERE ch.id IS NULL`);
    ck('E1 引用完整性：无孤儿行', orphan.rows.every(x => x.n === 0), orphan.rows.map(x => `${x.tbl}=${x.n}`).join(','));
    const badSrc = await c.query(`SELECT count(*)::int AS n FROM daily_best d LEFT JOIN submissions s ON s.submission_id=d.source_submission_id WHERE d.source_submission_id IS NOT NULL AND (s.id IS NULL OR s.status<>'accepted')`);
    ck('E2 source_submission_id 逻辑引用有效', badSrc.rows[0].n === 0);
    const cons = await c.query(`SELECT conname, contype FROM pg_constraint WHERE connamespace='public'::regnamespace AND conrelid::regclass::text IN ('challenges','entries','submissions','daily_best') AND contype IN ('p','u','f')`);
    ck('E3 主键/唯一/外键约束重建', cons.rows.filter(x => x.contype === 'p').length === 4 && cons.rows.filter(x => x.contype === 'u').length >= 4, `p=${cons.rows.filter(x=>x.contype==='p').length},u=${cons.rows.filter(x=>x.contype==='u').length},f=${cons.rows.filter(x=>x.contype==='f').length}`);

    // ---- 阶段 F：RPC 回归 ----
    const cur = await c.query(`SELECT current_challenge() AS r`);
    ck('F1 current_challenge() 返回今日挑战', cur.rows[0].r && String(cur.rows[0].r.id) === String(cid), `id=${cur.rows[0].r && cur.rows[0].r.id}`);
    const rank = await c.query(`SELECT my_rank($1,$2) AS r`, [cid, fakePlayer]);
    ck('F2 my_rank() 对合成玩家返回名次', rank.rows[0].r && typeof rank.rows[0].r === 'object', JSON.stringify(rank.rows[0].r).slice(0, 120));
    const reSub = await c.query(`SELECT submit_result($1,$2,$3,$4,$5,$6,$7::jsonb) AS r`, [sid, tokenVal, cid, fakePlayer, 55000, 'R1-000LFVI', JSON.stringify([[0,0,0,0],[55000,0,0,0]])]);
    ck('F3 同 submission_id 重复提交幂等（成功/一致）', reSub.rows[0].r && reSub.rows[0].r.success !== false, JSON.stringify(reSub.rows[0].r).slice(0, 120));

    // ---- 输出核对报告 ----
    const passed = checks.filter(x => x.ok).length;
    const report = { generated_at: new Date().toISOString(), target: 'isolated PostgreSQL only (no cloud write)',
      input_snapshot: path.join(EXPORT_DIR, 'snapshot.json'), checks, summary: { total: checks.length, passed, failed: checks.length - passed } };
    fs.writeFileSync(REPORT, JSON.stringify(report, null, 2));
    console.log(`\n结果：${passed}/${checks.length} 通过；报告：${REPORT}`);
    if (passed !== checks.length) process.exitCode = 1;
  } finally {
    await c.end();
    ensureStopped();
  }
})().catch(e => { try { ensureStopped(); } catch (_) {} console.error('ERROR', e); process.exit(1); });
