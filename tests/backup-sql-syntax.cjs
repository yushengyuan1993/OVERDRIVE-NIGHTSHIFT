// 验证备份导出/恢复 SQL 模板的表达式语法与 row_hash 可重算性。
// 纯合成数据 + 本机隔离 PostgreSQL（回环 127.0.0.1:55435），不连云端、不含真实玩家数据。
'use strict';
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
let pg;
try { pg = require('pg'); } catch (_) { pg = require('/tmp/od-pg-test/node_modules/pg'); }
const { Client } = pg;

const BIN = '/tmp/od-pg-test/node_modules/@embedded-postgres/darwin-x64/native/bin';
const DATA = '/tmp/od-backup-sql-syntax-20261217';
const LOG = path.join(DATA, 'server.log');
const PORT = 55435;
const HOST = '127.0.0.1';

function run(bin, args) { return execFileSync(path.join(BIN, bin), args, { stdio: 'pipe' }).toString(); }
function ensureStopped() { try { run('pg_ctl', ['-D', DATA, '-m', 'immediate', 'stop']); } catch (_) {} }
function freshCluster() {
  ensureStopped();
  if (fs.existsSync(DATA)) fs.rmSync(DATA, { recursive: true, force: true });
  fs.mkdirSync(DATA, { recursive: true });
  run('initdb', ['-D', DATA, '--auth=trust', '-U', 'postgres', '--no-locale', '-E', 'UTF8']);
  run('pg_ctl', ['-D', DATA, '-o', `-p ${PORT} -h ${HOST} -k ${DATA}`, '-l', LOG, 'start']);
}

(async () => {
  freshCluster();
  const client = new Client({ host: HOST, port: PORT, user: 'postgres', database: 'postgres' });
  await client.connect();
  const results = [];
  const check = (name, ok, detail = '') => { results.push({ name, ok }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`); };
  try {
    await client.query(`CREATE TABLE challenges (id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY, challenge_date DATE NOT NULL, version INT NOT NULL, map_code TEXT NOT NULL, climate TEXT NOT NULL, difficulty INT NOT NULL, start_at TIMESTAMPTZ NOT NULL, end_at TIMESTAMPTZ NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
    await client.query(`CREATE TABLE daily_best (id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY, challenge_id BIGINT NOT NULL, player_key TEXT NOT NULL, time_ms INT NOT NULL, source_submission_id UUID, updated_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
    await client.query(`CREATE TABLE submissions (id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY, challenge_id BIGINT NOT NULL, player_key TEXT NOT NULL, submission_id UUID NOT NULL, time_ms INT NOT NULL, map_code TEXT NOT NULL, samples JSONB NOT NULL, status TEXT NOT NULL DEFAULT 'accepted', reject_reason TEXT, received_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
    await client.query(`CREATE TABLE entries (id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY, challenge_id BIGINT NOT NULL, player_key TEXT NOT NULL, token TEXT NOT NULL, issued_at TIMESTAMPTZ NOT NULL DEFAULT now(), consumed_at TIMESTAMPTZ)`);

    await client.query(`INSERT INTO challenges (challenge_date,version,map_code,climate,difficulty,start_at,end_at) VALUES ('2026-12-17',1,'R1-000LFVI','clear',1,'2026-12-17 00:00+08','2026-12-18 00:00+08')`);
    const sid = '11111111-1111-4111-8111-111111111111';
    await client.query(`INSERT INTO submissions (challenge_id,player_key,submission_id,time_ms,map_code,samples) VALUES (1,'synthetic-player-A',$1,55000,'R1-000LFVI','{"n":1}'::jsonb)`, [sid]);
    await client.query(`INSERT INTO daily_best (challenge_id,player_key,time_ms,source_submission_id) VALUES (1,'synthetic-player-A',55000,$1)`, [sid]);
    await client.query(`INSERT INTO entries (challenge_id,player_key,token) VALUES (1,'synthetic-player-A','synthetic-token-xyz')`);

    const UTC = `to_char(updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US')`;
    const db = await client.query(`SELECT id, challenge_id, md5(player_key) AS player_hash, time_ms, source_submission_id, ${UTC} AS updated_at_utc, md5(ROW(challenge_id, md5(player_key), time_ms, source_submission_id, ${UTC})::text) AS row_hash FROM daily_best WHERE id > $1 ORDER BY id LIMIT $2`, [0, 100]);
    check('daily_best 导出表达式可执行', db.rows.length === 1, `rows=${db.rows.length}`);
    check('player_key 明文未出现在导出结果', !JSON.stringify(db.rows).includes('synthetic-player-A'));
    check('row_hash 已生成（32 位 hex）', /^[0-9a-f]{32}$/.test(db.rows[0].row_hash), db.rows[0].row_hash);

    const sb = await client.query(`SELECT id, challenge_id, md5(player_key) AS player_hash, submission_id, time_ms, map_code, status, reject_reason, received_at, (samples IS NOT NULL) AS has_samples, md5(ROW(challenge_id, md5(player_key), submission_id, time_ms, map_code, status, reject_reason, received_at)::text) AS row_hash FROM submissions WHERE id > $1 ORDER BY id LIMIT $2`, [0, 100]);
    check('submissions 导出表达式可执行且去 samples', sb.rows.length === 1 && sb.rows[0].has_samples === true && !('samples' in sb.rows[0]));
    check('submissions player_key 明文未出现', !JSON.stringify(sb.rows).includes('synthetic-player-A'));

    const en = await client.query(`SELECT id, challenge_id, md5(player_key) AS player_hash, md5(token) AS token_hash, issued_at, consumed_at, md5(ROW(challenge_id, md5(player_key), md5(token), issued_at, consumed_at)::text) AS row_hash FROM entries WHERE id > $1 ORDER BY id LIMIT $2`, [0, 100]);
    check('entries token 明文未出现', !JSON.stringify(en.rows).includes('synthetic-token-xyz'));

    check('两表 player_hash 一致（同游客可关联）', db.rows[0].player_hash === sb.rows[0].player_hash, db.rows[0].player_hash);

    const r = db.rows[0];
    check('时间戳已 UTC 文本化（避免往返丢精度）', typeof r.updated_at_utc === 'string' && r.updated_at_utc.includes('T'), r.updated_at_utc);
    const re = await client.query(`SELECT md5(ROW($1::bigint, $2::text, $3::int, $4::uuid, $5::text)::text) AS recomputed`, [r.challenge_id, r.player_hash, r.time_ms, r.source_submission_id, r.updated_at_utc]);
    check('恢复端 row_hash 重算与导出侧相等', re.rows[0].recomputed === r.row_hash, `${re.rows[0].recomputed} vs ${r.row_hash}`);

    const page2 = await client.query(`SELECT id FROM daily_best WHERE id > $1 ORDER BY id LIMIT $2`, [r.id, 100]);
    check('分页游标 id > last_id 无重复无遗漏', page2.rows.length === 0, `page2=${page2.rows.length}`);

    const orphan = await client.query(`SELECT 'daily_best' AS tbl, count(*) AS orphans FROM daily_best d LEFT JOIN challenges c ON c.id=d.challenge_id WHERE c.id IS NULL`);
    check('引用完整性查询可执行', Number(orphan.rows[0].orphans) === 0);

    const ext = await client.query(`SELECT count(*)::int AS n FROM pg_extension WHERE extname='pgcrypto'`);
    check('未依赖 pgcrypto 扩展', ext.rows[0].n === 0, `pgcrypto count=${ext.rows[0].n}`);

    const failed = results.filter(x => !x.ok);
    console.log(`\n结果：${results.length - failed.length}/${results.length} 通过`);
    if (failed.length) process.exitCode = 1;
  } finally {
    await client.end();
    ensureStopped();
  }
})().catch(e => { try { ensureStopped(); } catch (_) {} console.error('ERROR', e); process.exit(1); });
