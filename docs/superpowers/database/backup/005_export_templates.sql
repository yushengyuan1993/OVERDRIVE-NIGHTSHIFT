-- 超限环线 · 受控 SQL 分页导出模板（候选，未执行）
-- 执行通道：db_exec_sql mode=read，单条 SQL；$1=上一页末 id（首页传 0），$2=页大小（建议 100-500）
-- 硬约束：只读；明文 player_key / token 不进入结果集；导出行落本地受控目录，不进日志/对话/提交
-- 依据：../plans/2026-12-17-database-backup-recovery.md §2/§3
-- 说明：row_hash 用"可见字段"（已脱敏）拼接，恢复端重算同一表达式比对，校验传输/导入无篡改与错位。
-- 重要（隔离库实跑发现）：timestamptz 不能直接进 ROW(...)::text 做 hash——
--   经 JSON/客户端往返会丢微秒精度，导致恢复端重算不一致。凡时间字段一律先
--   to_char(ts AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US') 转成 UTC 定长文本再入 hash，
--   并把该文本列一并导出供恢复端重算。证据：tests/backup-sql-syntax.cjs（12/12，修正前该项 FAIL）。

-- ===== 1. challenges（非敏感，可完整导出；亦可按 seed 算法重生成）=====
-- 首页：parameters=[0, 200]；下一页把 $1 换成上一页最后一行的 id
SELECT id, challenge_date, version, map_code, climate, difficulty, start_at, end_at, created_at,
       md5(ROW(challenge_date, version, map_code, climate, difficulty,
                to_char(start_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US'),
                to_char(end_at   AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US'))::text) AS row_hash
FROM challenges
WHERE id > $1
ORDER BY id
LIMIT $2;

-- ===== 2. daily_best（假名化；排行榜数据源）=====
-- md5(player_key) 与 submissions 侧同算法，保留关联核对能力；明文不落地
SELECT id, challenge_id, md5(player_key) AS player_hash, time_ms, source_submission_id, updated_at,
       to_char(updated_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US') AS updated_at_utc,
       md5(ROW(challenge_id, md5(player_key), time_ms, source_submission_id,
                to_char(updated_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US'))::text) AS row_hash
FROM daily_best
WHERE id > $1
ORDER BY id
LIMIT $2;

-- ===== 3. submissions（假名化 + 去 samples；保留幂等键）=====
-- samples 不导出，仅保留 has_samples 标志；submission_id 保留用于幂等核对
SELECT id, challenge_id, md5(player_key) AS player_hash, submission_id, time_ms, map_code,
       status, reject_reason, received_at, (samples IS NOT NULL) AS has_samples,
       to_char(received_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US') AS received_at_utc,
       md5(ROW(challenge_id, md5(player_key), submission_id, time_ms, map_code, status, reject_reason,
                to_char(received_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US'))::text) AS row_hash
FROM submissions
WHERE id > $1
ORDER BY id
LIMIT $2;

-- ===== 4. entries（默认不导出；仅审计时按此脱敏模板）=====
-- token 仅以 md5 占位，不导出明文；一次性凭证通常无需备份
SELECT id, challenge_id, md5(player_key) AS player_hash, md5(token) AS token_hash,
       issued_at, consumed_at,
       to_char(issued_at  AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US') AS issued_at_utc,
       to_char(consumed_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US') AS consumed_at_utc,
       md5(ROW(challenge_id, md5(player_key), md5(token),
                to_char(issued_at  AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US'),
                to_char(consumed_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US'))::text) AS row_hash
FROM entries
WHERE id > $1
ORDER BY id
LIMIT $2;

-- ===== 5. 导出侧聚合快照（导出完成后取一次，供恢复端 §2.3 第 5 项比对）=====
SELECT (SELECT count(*) FROM challenges)  AS n_challenges,
       (SELECT count(*) FROM daily_best)   AS n_daily_best,
       (SELECT count(*) FROM submissions)  AS n_submissions,
       (SELECT count(*) FROM entries)      AS n_entries;

SELECT challenge_id, count(*) AS rows, min(time_ms) AS min_ms, max(updated_at) AS max_updated
FROM daily_best GROUP BY challenge_id ORDER BY challenge_id;
