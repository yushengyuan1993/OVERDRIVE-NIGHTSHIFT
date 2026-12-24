-- 009 回滚草案：执行会删除所有已创建的目标引用；任何云端执行须获得明确授权。
-- 回滚前评估有效链接影响；不触碰每日赛、提交、账号或存档数据。
DROP FUNCTION IF EXISTS public.get_friend_target(text);
DROP FUNCTION IF EXISTS public.create_friend_target(bigint,bigint);
DROP TABLE IF EXISTS public.friend_targets;
