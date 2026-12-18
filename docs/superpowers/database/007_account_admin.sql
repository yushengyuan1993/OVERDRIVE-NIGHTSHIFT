-- 007 · 简易单页账号管理后台 · 生产迁移 SQL（2026-12-18，方案待授权执行）
-- 应用：wbapp_pq3cvTrWXlXG5n1SZoB8z1
-- 状态：仅完成代码与隔离测试，【尚未在生产云端执行】。生产变更需用户明确授权。
--
-- 权限模型（核心）：
--   1. 服务端用 auth.uid() 获取 WorkBuddy 登录会话身份（text），不信客户端传入的角色或 uid。
--   2. admin_allowlist 是唯一授权来源，只有 service_role/owner 可写；anon/authenticated 无表 ACL。
--   3. 4 个管理 RPC 均为 SECURITY DEFINER + 固定 search_path，只授予 authenticated；anon 无 EXECUTE。
--   4. 每次调用先过 admin_guard：不在 allowlist 就写 DENIED 审计并返回 FORBIDDEN，不泄露任何账号数据。
--   5. 审计只记 uid/编号/动作/结果/时间，不记访问码、恢复码、令牌或哈希。
-- 前提：006_game_account_cloud_save.sql 已执行（game_account / game_session / account_no_seq / new_secret / hash_secret / account_create 存在）。
-- 回滚：007_rollback.sql。
-- 注意：云端若存在 ALTER DEFAULT PRIVILEGES 自动给 anon/authenticated 授权，末尾显式 REVOKE 必须复核。

-- ============================================================
-- 第一部分：授权表与审计表
-- ============================================================

-- [1] 管理员 allowlist：只存 WorkBuddy uid，不存任何凭证
CREATE TABLE public.admin_allowlist (
  uid text PRIMARY KEY,
  label text,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- [2] 管理操作审计：无凭证字段
CREATE TABLE public.admin_audit (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  actor_uid text NOT NULL DEFAULT '',
  account_no integer,
  action text NOT NULL CHECK (action IN ('LOOKUP','CREATE','SET_USERNAME','RESET_ACCESS')),
  result text NOT NULL CHECK (result IN ('OK','NOT_FOUND','USERNAME_MISMATCH','INVALID_USERNAME','FORBIDDEN')),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- [3] 启用 RLS 且不建任何面向 anon/authenticated 的策略 → 客户端直查表一律 42501
ALTER TABLE public.admin_allowlist ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_audit ENABLE ROW LEVEL SECURITY;

-- ============================================================
-- 第二部分：服务端守卫（PUBLIC EXECUTE 已撤销，仅 SECURITY DEFINER 内部调用）
-- ============================================================

-- [4] 权限守卫：不在 allowlist 写 DENIED 审计并返回 false（不抛异常，审计才能落库）
CREATE FUNCTION public.admin_guard(p_action text, p_account_no integer) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO public AS $$
  DECLARE v_uid text := auth.uid();
  BEGIN
    IF v_uid IS NULL OR NOT EXISTS (SELECT 1 FROM admin_allowlist WHERE uid = v_uid) THEN
      INSERT INTO admin_audit (actor_uid, account_no, action, result)
      VALUES (COALESCE(v_uid, ''), p_account_no, p_action, 'FORBIDDEN');
      RETURN false;
    END IF;
    RETURN true;
  END; $$;

-- ============================================================
-- 第三部分：探针 + 4 个管理 RPC（均 SECURITY DEFINER + 固定 search_path）
-- ============================================================

-- [5] 权限探针：未登录只回 FORBIDDEN；已登录（含未授权）回自身 uid，供页面显示并登记授权。
--     只返回调用者自己的 uid，不泄露他人信息、不写审计、不返回任何账号数据。
CREATE FUNCTION public.admin_probe() RETURNS json
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO public AS $$
  DECLARE v_uid text := auth.uid();
  BEGIN
    IF v_uid IS NULL THEN
      RETURN json_build_object('status', 'FORBIDDEN');
    END IF;
    IF NOT EXISTS (SELECT 1 FROM admin_allowlist WHERE uid = v_uid) THEN
      RETURN json_build_object('status', 'FORBIDDEN', 'uid', v_uid);
    END IF;
    RETURN json_build_object('status', 'OK', 'uid', v_uid);
  END; $$;

-- [6] 查询账号：只返回展示字段，绝不返回哈希、盐、凭证或令牌
CREATE FUNCTION public.admin_account_lookup(p_account_no integer) RETURNS json
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO public AS $$
  DECLARE a RECORD;
  BEGIN
    IF NOT admin_guard('LOOKUP', p_account_no) THEN
      RETURN json_build_object('status', 'FORBIDDEN');
    END IF;
    SELECT account_no, username, created_at, updated_at INTO a
      FROM game_account WHERE account_no = p_account_no;
    IF NOT FOUND THEN
      INSERT INTO admin_audit (actor_uid, account_no, action, result)
      VALUES (auth.uid(), p_account_no, 'LOOKUP', 'NOT_FOUND');
      RETURN json_build_object('status', 'NOT_FOUND');
    END IF;
    INSERT INTO admin_audit (actor_uid, account_no, action, result)
    VALUES (auth.uid(), p_account_no, 'LOOKUP', 'OK');
    RETURN json_build_object('status','OK','account_no',a.account_no,'username',a.username,
      'created_at',a.created_at,'updated_at',a.updated_at);
  END; $$;

-- [7] 创建账号：沿用 006 的编号分配/用户名规则/高熵凭证；明文仅此一次返回
CREATE FUNCTION public.admin_account_create(p_username text) RETURNS json
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO public AS $$
  DECLARE v json; v_no integer;
  BEGIN
    IF NOT admin_guard('CREATE', NULL) THEN
      RETURN json_build_object('status', 'FORBIDDEN');
    END IF;
    v := account_create(p_username);
    v_no := (v->>'account_no')::integer;
    INSERT INTO admin_audit (actor_uid, account_no, action, result)
    VALUES (auth.uid(), v_no, 'CREATE', 'OK');
    RETURN json_build_object('status','OK','account_no',v_no,
      'access_code',v->>'access_code','recovery_code',v->>'recovery_code');
    EXCEPTION WHEN check_violation THEN
      RETURN json_build_object('status', 'INVALID_USERNAME');
  END; $$;

-- [8] 修改用户名：按编号定位，保留 1–16 位 ASCII 字母数字规则
CREATE FUNCTION public.admin_account_set_username(p_account_no integer, p_new_username text) RETURNS json
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO public AS $$
  BEGIN
    IF NOT admin_guard('SET_USERNAME', p_account_no) THEN
      RETURN json_build_object('status', 'FORBIDDEN');
    END IF;
    IF p_new_username IS NULL OR p_new_username !~ '^[A-Za-z0-9]{1,16}$' THEN
      INSERT INTO admin_audit (actor_uid, account_no, action, result)
      VALUES (auth.uid(), p_account_no, 'SET_USERNAME', 'INVALID_USERNAME');
      RETURN json_build_object('status', 'INVALID_USERNAME');
    END IF;
    UPDATE game_account SET username = p_new_username, updated_at = now()
     WHERE account_no = p_account_no;
    IF NOT FOUND THEN
      INSERT INTO admin_audit (actor_uid, account_no, action, result)
      VALUES (auth.uid(), p_account_no, 'SET_USERNAME', 'NOT_FOUND');
      RETURN json_build_object('status', 'NOT_FOUND');
    END IF;
    INSERT INTO admin_audit (actor_uid, account_no, action, result)
    VALUES (auth.uid(), p_account_no, 'SET_USERNAME', 'OK');
    RETURN json_build_object('status','OK','account_no',p_account_no,'username',p_new_username);
  END; $$;

-- [9] 重置访问码：必须带当前用户名二次确认；同一事务换访问码+恢复码、撤销全部旧会话、递增恢复版本
CREATE FUNCTION public.admin_account_reset_access(p_account_no integer, p_expected_username text) RETURNS json
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO public AS $$
  DECLARE a RECORD; v_acc text; v_rec text; v_asalt text; v_rsalt text; v_ver integer;
  BEGIN
    IF NOT admin_guard('RESET_ACCESS', p_account_no) THEN
      RETURN json_build_object('status', 'FORBIDDEN');
    END IF;
    SELECT * INTO a FROM game_account WHERE account_no = p_account_no;
    IF NOT FOUND THEN
      INSERT INTO admin_audit (actor_uid, account_no, action, result)
      VALUES (auth.uid(), p_account_no, 'RESET_ACCESS', 'NOT_FOUND');
      RETURN json_build_object('status', 'NOT_FOUND');
    END IF;
    IF a.username IS DISTINCT FROM p_expected_username THEN
      INSERT INTO admin_audit (actor_uid, account_no, action, result)
      VALUES (auth.uid(), p_account_no, 'RESET_ACCESS', 'USERNAME_MISMATCH');
      RETURN json_build_object('status', 'USERNAME_MISMATCH');
    END IF;
    v_acc := new_secret(); v_rec := new_secret();
    v_asalt := gen_random_uuid()::text; v_rsalt := gen_random_uuid()::text;
    v_ver := a.recovery_version + 1;
    UPDATE game_account SET access_salt = v_asalt, access_hash = hash_secret(v_acc, v_asalt),
      recovery_salt = v_rsalt, recovery_hash = hash_secret(v_rec, v_rsalt),
      recovery_version = v_ver, updated_at = now()
     WHERE uid = a.uid;
    UPDATE game_session SET revoked_at = now() WHERE uid = a.uid AND revoked_at IS NULL;
    INSERT INTO admin_audit (actor_uid, account_no, action, result)
    VALUES (auth.uid(), p_account_no, 'RESET_ACCESS', 'OK');
    RETURN json_build_object('status','OK','account_no',p_account_no,
      'access_code',v_acc,'recovery_code',v_rec,'recovery_version',v_ver);
  END; $$;

-- ============================================================
-- 第四部分：权限收口（必须复核云端自动授权是否把这些权限又加回去）
-- ============================================================

REVOKE ALL ON TABLE public.admin_allowlist FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.admin_audit FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.admin_allowlist TO service_role;
GRANT ALL ON TABLE public.admin_audit TO service_role;

REVOKE ALL ON FUNCTION public.admin_guard(text, integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.admin_probe() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_probe() TO authenticated;

REVOKE ALL ON FUNCTION public.admin_account_lookup(integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_account_lookup(integer) TO authenticated;

REVOKE ALL ON FUNCTION public.admin_account_create(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_account_create(text) TO authenticated;

REVOKE ALL ON FUNCTION public.admin_account_set_username(integer, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_account_set_username(integer, text) TO authenticated;

REVOKE ALL ON FUNCTION public.admin_account_reset_access(integer, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_account_reset_access(integer, text) TO authenticated;
