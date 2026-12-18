-- 007 · 简易账号管理后台 · 回滚 SQL（2026-12-18）
-- 仅移除本迁移新增的管理表/函数；不触碰 006 的玩家账号、云存档和每日挑战数据。
-- 顺序：先删依赖 admin_guard 的 RPC，再删守卫，最后删表。

DROP FUNCTION IF EXISTS public.admin_account_reset_access(integer, text);
DROP FUNCTION IF EXISTS public.admin_probe();
DROP FUNCTION IF EXISTS public.admin_account_set_username(integer, text);
DROP FUNCTION IF EXISTS public.admin_account_create(text);
DROP FUNCTION IF EXISTS public.admin_account_lookup(integer);
DROP FUNCTION IF EXISTS public.admin_guard(text, integer);

DROP TABLE IF EXISTS public.admin_audit;
DROP TABLE IF EXISTS public.admin_allowlist;
