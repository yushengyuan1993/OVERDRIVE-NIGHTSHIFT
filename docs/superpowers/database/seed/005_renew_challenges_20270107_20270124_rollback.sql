-- 超限环线 · 续期回滚 SQL（仅删除本次导入的 18 天赛题 2027-01-07 ~ 2027-01-24）
-- 状态：仅生成、隔离库验证；未执行。仅在授权回滚、且确认这些日期没有成绩时执行。
-- 配套正向脚本：005_renew_challenges_20270107_20270124.sql
--
-- 守护条件：只删除 challenge_date 在本次范围内且 version=1 的行；
-- 且要求这些行在 submissions / entries / daily_best 中均无引用——若已有成绩或凭证，
-- 外键与 NOT EXISTS 会保护真实玩家数据（不删除有引用的日期）。执行前仍须先只读复核引用计数。
-- 执行方式：db_exec_sql mode=migrate，单条语句。预期 DELETE 0 18。
DELETE FROM challenges
WHERE challenge_date >= DATE '2027-01-07'
  AND challenge_date <= DATE '2027-01-24'
  AND version = 1
  AND NOT EXISTS (SELECT 1 FROM submissions s WHERE s.challenge_id = challenges.id)
  AND NOT EXISTS (SELECT 1 FROM entries e WHERE e.challenge_id = challenges.id)
  AND NOT EXISTS (SELECT 1 FROM daily_best d WHERE d.challenge_id = challenges.id);
