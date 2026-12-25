-- 仅删除周末杯只读查询函数；不修改赛题、成绩、玩家或其他对象。
-- 仅在明确授权后使用；平台可逐条执行。
DROP FUNCTION IF EXISTS public.get_weekend_cup(text);
DROP FUNCTION IF EXISTS public.weekend_cup_snapshot(timestamptz,text);
