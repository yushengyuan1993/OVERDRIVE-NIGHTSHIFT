-- 超限环线 · 每日赛题续期候选 SQL（2026-12-24 ~ 2027-01-06，共 14 天）
-- 状态：仅生成、未执行、未部署。需用户审阅并明确授权后才可写入云端。
-- 生成时间：2026-12-17 14:3x（只读检查后）；方案见 ../plans/2026-12-17-daily-challenge-renewal.md
--
-- 安全设计：
-- 1) 只 INSERT 指定新日期，不含 UPDATE/DELETE，不触碰已发布赛题与任何成绩表。
-- 2) 依赖 UNIQUE(challenge_date, version) 防重；即使重复执行也只是报错，不会覆盖。
-- 3) map_code 由 seed=1000000+(日期-2026-01-01) 的 base36 生成，与现有 7 行算法一致（已只读核对 7/7 吻合）。
-- 4) version=1、climate='clear'、difficulty=1 与现有 7 行口径一致；如需轮换天气/难度，先改方案再改本文件。
-- 5) 窗口为北京时间自然日 [D 00:00, D+1 00:00)；id 由 IDENTITY 递增，新行 id > 现有最大 id(9)。
--
-- 执行方式（授权后）：db_exec_sql mode=migrate，单条语句执行下面这一段（含 VALUES）。
-- 预期：INSERT 0 14；重复执行因唯一约束报 23505（属预期保护，不是失败）。
-- 回滚：见同目录 004_renew_challenges_20261224_20270106_rollback.sql（按 id 精确删除，带守护条件）。
INSERT INTO challenges (challenge_date, version, map_code, climate, difficulty, start_at, end_at)
VALUES
  ('2026-12-24'::date, 1, 'R1-000LFVP', 'clear', 1, '2026-12-24 00:00:00+08'::timestamptz, '2026-12-25 00:00:00+08'::timestamptz),
  ('2026-12-25'::date, 1, 'R1-000LFVQ', 'clear', 1, '2026-12-25 00:00:00+08'::timestamptz, '2026-12-26 00:00:00+08'::timestamptz),
  ('2026-12-26'::date, 1, 'R1-000LFVR', 'clear', 1, '2026-12-26 00:00:00+08'::timestamptz, '2026-12-27 00:00:00+08'::timestamptz),
  ('2026-12-27'::date, 1, 'R1-000LFVS', 'clear', 1, '2026-12-27 00:00:00+08'::timestamptz, '2026-12-28 00:00:00+08'::timestamptz),
  ('2026-12-28'::date, 1, 'R1-000LFVT', 'clear', 1, '2026-12-28 00:00:00+08'::timestamptz, '2026-12-29 00:00:00+08'::timestamptz),
  ('2026-12-29'::date, 1, 'R1-000LFVU', 'clear', 1, '2026-12-29 00:00:00+08'::timestamptz, '2026-12-30 00:00:00+08'::timestamptz),
  ('2026-12-30'::date, 1, 'R1-000LFVV', 'clear', 1, '2026-12-30 00:00:00+08'::timestamptz, '2026-12-31 00:00:00+08'::timestamptz),
  ('2026-12-31'::date, 1, 'R1-000LFVW', 'clear', 1, '2026-12-31 00:00:00+08'::timestamptz, '2027-01-01 00:00:00+08'::timestamptz),
  ('2027-01-01'::date, 1, 'R1-000LFVX', 'clear', 1, '2027-01-01 00:00:00+08'::timestamptz, '2027-01-02 00:00:00+08'::timestamptz),
  ('2027-01-02'::date, 1, 'R1-000LFVY', 'clear', 1, '2027-01-02 00:00:00+08'::timestamptz, '2027-01-03 00:00:00+08'::timestamptz),
  ('2027-01-03'::date, 1, 'R1-000LFVZ', 'clear', 1, '2027-01-03 00:00:00+08'::timestamptz, '2027-01-04 00:00:00+08'::timestamptz),
  ('2027-01-04'::date, 1, 'R1-000LFW0', 'clear', 1, '2027-01-04 00:00:00+08'::timestamptz, '2027-01-05 00:00:00+08'::timestamptz),
  ('2027-01-05'::date, 1, 'R1-000LFW1', 'clear', 1, '2027-01-05 00:00:00+08'::timestamptz, '2027-01-06 00:00:00+08'::timestamptz),
  ('2027-01-06'::date, 1, 'R1-000LFW2', 'clear', 1, '2027-01-06 00:00:00+08'::timestamptz, '2027-01-07 00:00:00+08'::timestamptz);
