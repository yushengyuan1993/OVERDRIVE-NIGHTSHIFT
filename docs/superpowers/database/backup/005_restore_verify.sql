-- 超限环线 · 隔离库恢复与核对 SQL 模板（候选，未执行）
-- 运行环境：本机隔离 PostgreSQL（独立 data dir / 空闲端口），与云端物理隔离
-- 硬约束：本文件所有语句只在隔离库执行；严禁指向云端 write/migrate
-- 依据：../plans/2026-12-17-database-backup-recovery.md §4
--
-- 步骤 0（重建结构/RPC，逐条单独执行，用隔离库 psql 或 pg 客户端）：
--   \i ../001_tables_and_rls.sql
--   \i ../002_rpc_functions.sql
--   \i ../003_current_challenge.sql
-- 注意：导入脱敏数据时，player_hash / token_hash 直接落到同名列或临时核对表的对应字段；
--       由于明文不可还原，导入后用下列"可见字段"重算 row_hash 与导出 row_hash 比对。

-- ===== 1. 行级 hash 核对（示例：daily_best）=====
-- 把导出 JSON 的可见字段导入临时表
--   exp_daily_best(id, challenge_id, player_hash, time_ms, source_submission_id, updated_at, updated_at_utc, row_hash) 后：
-- 注意：时间用导出的 *_utc 定长文本重算，不用 timestamptz（往返丢微秒，见 005 导出模板顶部说明）。
SELECT count(*) AS total,
       count(*) FILTER (WHERE recomputed = row_hash) AS hash_match,
       count(*) FILTER (WHERE recomputed <> row_hash) AS hash_mismatch
FROM (
  SELECT row_hash,
         md5(ROW(challenge_id, player_hash, time_ms, source_submission_id, updated_at_utc)::text) AS recomputed
  FROM exp_daily_best
) t;
-- hash_mismatch 必须为 0。

-- submissions 同理（可见字段与 005_export_templates.sql §3 保持一致）：
SELECT count(*) AS total,
       count(*) FILTER (WHERE recomputed = row_hash) AS hash_match,
       count(*) FILTER (WHERE recomputed <> row_hash) AS hash_mismatch
FROM (
  SELECT row_hash,
         md5(ROW(challenge_id, player_hash, submission_id, time_ms, map_code, status, reject_reason, received_at_utc)::text) AS recomputed
  FROM exp_submissions
) t;

-- challenges（重生成或导入后核对；可重建，不强制要求 hash 相等，但字段应一致）：
SELECT count(*) AS total,
       count(*) FILTER (WHERE recomputed = row_hash) AS hash_match
FROM (
  SELECT row_hash,
         md5(ROW(challenge_date, version, map_code, climate, difficulty, start_at_utc, end_at_utc)::text) AS recomputed
  FROM exp_challenges
) t;

-- ===== 2. 引用完整性 =====
-- 业务表的 challenge_id 都能在 challenges 找到（应为 0 行）
SELECT 'entries' AS tbl, count(*) AS orphans FROM entries e LEFT JOIN challenges c ON c.id=e.challenge_id WHERE c.id IS NULL
UNION ALL
SELECT 'submissions', count(*) FROM submissions s LEFT JOIN challenges c ON c.id=s.challenge_id WHERE c.id IS NULL
UNION ALL
SELECT 'daily_best', count(*) FROM daily_best d LEFT JOIN challenges c ON c.id=d.challenge_id WHERE c.id IS NULL;

-- daily_best.source_submission_id 逻辑引用：非空时须指向存在的、accepted 的提交（应为 0 行）
SELECT count(*) AS bad_source
FROM daily_best d
LEFT JOIN submissions s ON s.submission_id = d.source_submission_id
WHERE d.source_submission_id IS NOT NULL AND (s.id IS NULL OR s.status <> 'accepted');

-- ===== 3. 约束生效（重建后应存在）=====
SELECT conrelid::regclass AS tbl, conname, contype
FROM pg_constraint
WHERE connamespace='public'::regnamespace
  AND conrelid::regclass::text IN ('challenges','entries','submissions','daily_best')
  AND contype IN ('p','u','f')
ORDER BY 1,2;

-- ===== 4. 聚合快照核对（与导出侧 §5 比对）=====
SELECT (SELECT count(*) FROM challenges)  AS n_challenges,
       (SELECT count(*) FROM daily_best)   AS n_daily_best,
       (SELECT count(*) FROM submissions)  AS n_submissions,
       (SELECT count(*) FROM entries)      AS n_entries;

SELECT challenge_id, count(*) AS rows, min(time_ms) AS min_ms, max(updated_at) AS max_updated
FROM daily_best GROUP BY challenge_id ORDER BY challenge_id;

-- ===== 5. RPC 回归（用隔离库客户端调用）=====
-- SELECT current_challenge();                       -- 当日赛题（以隔离库 clock 为准）
-- SELECT my_rank(<challenge_id>, <player_hash>);    -- 假名应与导出侧一致
-- 幂等：同一 submission_id 重复调用 submit_result 应返回同一结果、不重复计次（见提交并发测试脚本）
