-- 此脚本会永久删除公开影子授权与撤销记录；仅在明确授权并处理数据后执行。
-- 不删除原始成绩、账号、会话、赛题或旧 RPC；每条 DROP 可由平台单独执行。
DROP FUNCTION IF EXISTS public.submit_result_with_ghost(uuid,text,bigint,text,integer,text,jsonb,boolean,text,integer);
DROP FUNCTION IF EXISTS public.list_my_public_ghosts(text,integer);
DROP FUNCTION IF EXISTS public.revoke_public_ghost(text,text);
DROP FUNCTION IF EXISTS public.get_public_ghost(text);
DROP FUNCTION IF EXISTS public.public_ghost_response(uuid,uuid,text,integer);
DROP FUNCTION IF EXISTS public.valid_public_ghost_samples(jsonb,integer);
DROP TABLE IF EXISTS public.public_ghosts;
