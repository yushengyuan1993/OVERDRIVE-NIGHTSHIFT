-- 006 回滚脚本 · 游戏自生成账号与云存档（仅在需要回滚时执行）
-- 目标应用：wbapp_pq3cvTrWXlXG5n1SZoB8z1
-- 影响：仅删除 006 新增的 5 表 + 1 序列 + 11 函数；不触碰现有每日挑战 5 表/4 RPC。
-- 顺序：先删函数（避免依赖），再删表，最后删序列。每条单独执行（mode=migrate）。
-- 注意：DROP TABLE / DROP FUNCTION 属高风险不可逆操作，执行前必须先导出基线并确认;

-- 函数（11 个：4 辅助 + 7 业务 + resolve_session 已计入辅助）
DROP FUNCTION IF EXISTS public.save_download(text);
DROP FUNCTION IF EXISTS public.save_upload(text, bigint, text, jsonb);
DROP FUNCTION IF EXISTS public.recovery_reset(integer, text);
DROP FUNCTION IF EXISTS public.session_revoke(text);
DROP FUNCTION IF EXISTS public.account_set_username(text, text);
DROP FUNCTION IF EXISTS public.account_login(integer, text);
DROP FUNCTION IF EXISTS public.account_create(text);
DROP FUNCTION IF EXISTS public.resolve_session(text);
DROP FUNCTION IF EXISTS public.token_hash(text);
DROP FUNCTION IF EXISTS public.hash_secret(text, text);
DROP FUNCTION IF EXISTS public.new_secret();

-- 表（5 张，含其上的 RLS 策略随表删除）
DROP TABLE IF EXISTS public.cloud_save_history;
DROP TABLE IF EXISTS public.cloud_save;
DROP TABLE IF EXISTS public.auth_attempt;
DROP TABLE IF EXISTS public.game_session;
DROP TABLE IF EXISTS public.game_account;

-- 序列
DROP SEQUENCE IF EXISTS public.account_no_seq;

-- 回滚后复核：现有对象应恢复为 5 表 + 5 序列 + 4 RPC；行数 challenges=21 daily_best=1 entries=6 leaderboard=0 submissions=1。
