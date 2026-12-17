-- 超限环线 · 续期回滚 SQL（仅删除本次导入的 14 天赛题）
-- 状态：仅生成、未执行。仅在授权回滚、且确认这些日期没有成绩时执行。
-- 配套正向脚本：004_renew_challenges_20261224_20270106.sql
--
-- 守护条件（重要）：只删除 challenge_date 在本次范围 内的行；
-- 且要求这些行在 submissions / entries / daily_best 中均无引用——若已有成绩或凭证，
-- 删除会因外键约束失败，从而保护真实玩家数据。执行前仍须先只读复核引用计数。
-- 执行方式：db_exec_sql mode=write 或 migrate，单条语句。预期 DELETE 0 14。
DELETE FROM challenges
WHERE challenge_date >= DATE '2026-12-24'
  AND challenge_date <= DATE '2027-01-06'
  AND version = 1
  AND NOT EXISTS (SELECT 1 FROM submissions s WHERE s.challenge_id = challenges.id)
  AND NOT EXISTS (SELECT 1 FROM entries e WHERE e.challenge_id = challenges.id)
  AND NOT EXISTS (SELECT 1 FROM daily_best d WHERE d.challenge_id = challenges.id);
