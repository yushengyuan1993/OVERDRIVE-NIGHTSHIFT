-- 008 回滚脚本 · 账号登录与密码调整（2026-12-18）
-- 仅回滚本迁移：3 个新增函数（new_password / account_login_identity / admin_account_set_password）
--   被覆盖的 6 个函数恢复到 006/007 原定义（account_create / account_login / account_set_username /
--   recovery_reset / admin_account_create / admin_account_set_username）。
-- 【保留】admin_audit 的 CHECK 枚举扩展（动作 SET_PASSWORD；结果 USERNAME_TAKEN / INVALID_PASSWORD）：
--   008 运行期间可能已写入 SET_PASSWORD、USERNAME_TAKEN 审计行，收窄约束会违反既有数据；
--   保留扩展值不影响 007 功能，且审计只记动作/结果不含凭证，无安全副作用。
--   切勿为回滚而删除历史审计行。
-- 不触碰 006 的表/数据、007 的 allowlist/其他管理 RPC、云存档与每日挑战数据。
-- 顺序：先删新增函数，再逐个覆盖函数（每条单独执行，mode=migrate）。
-- 注意：DROP/CREATE OR REPLACE 属高风险操作，执行前先导出基线并确认。

-- ============================================================
-- 第一部分：删除 008 新增函数
-- ============================================================
DROP FUNCTION IF EXISTS public.admin_account_set_password(integer, text);
DROP FUNCTION IF EXISTS public.account_login_identity(text, text, text);
DROP FUNCTION IF EXISTS public.new_password();

-- （第二部分省略：admin_audit 枚举扩展按上述说明保留，不收窄）

-- ============================================================
-- 第三部分：还原 006 原定义（高熵访问码 / 原限流 / 原恢复码轮换）
-- ============================================================

-- account_create（006 原版：new_secret 高熵访问码，无唯一性检查）
CREATE OR REPLACE FUNCTION public.account_create(p_username text) RETURNS json
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO public AS $$
  DECLARE v_uid uuid; v_no integer; v_acc text; v_rec text; v_asalt text; v_rsalt text;
  BEGIN
    IF p_username IS NULL OR p_username !~ '^[A-Za-z0-9]{1,16}$' THEN RAISE EXCEPTION 'INVALID_USERNAME' USING ERRCODE='23514'; END IF;
    v_acc := new_secret(); v_rec := new_secret();
    v_asalt := gen_random_uuid()::text; v_rsalt := gen_random_uuid()::text;
    INSERT INTO game_account (username, access_salt, access_hash, recovery_salt, recovery_hash)
    VALUES (p_username, v_asalt, hash_secret(v_acc,v_asalt), v_rsalt, hash_secret(v_rec,v_rsalt))
    RETURNING uid, account_no INTO v_uid, v_no;
    RETURN json_build_object('account_no', v_no, 'access_code', v_acc, 'recovery_code', v_rec);
  END; $$;

-- account_login（006 原版）
CREATE OR REPLACE FUNCTION public.account_login(p_account_no integer, p_access_code text) RETURNS json
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO public AS $$
  DECLARE a RECORD; v_uid uuid; v_tok text; v_uname text; v_fail integer;
  BEGIN
    SELECT * INTO a FROM auth_attempt WHERE account_no = p_account_no;
    IF FOUND AND a.blocked_until IS NOT NULL AND a.blocked_until > now() THEN
      RETURN json_build_object('status','LOGIN_BLOCKED');
    END IF;
    SELECT uid, username INTO v_uid, v_uname FROM game_account ga
     WHERE ga.account_no = p_account_no
       AND ga.access_hash = hash_secret(p_access_code, ga.access_salt);
    IF v_uid IS NULL THEN
      v_fail := COALESCE((SELECT fail_count FROM auth_attempt WHERE account_no=p_account_no),0) + 1;
      INSERT INTO auth_attempt (account_no, fail_count, first_fail_at, blocked_until)
      VALUES (p_account_no, v_fail, now(), CASE WHEN v_fail >= 5 THEN now() + interval '15 minutes' ELSE NULL END)
      ON CONFLICT (account_no) DO UPDATE SET fail_count = EXCLUDED.fail_count,
        blocked_until = CASE WHEN EXCLUDED.fail_count >= 5 THEN now() + interval '15 minutes' ELSE auth_attempt.blocked_until END;
      RETURN json_build_object('status','INVALID_CREDENTIAL','fail_count',v_fail);
    END IF;
    UPDATE auth_attempt SET fail_count=0, blocked_until=NULL WHERE account_no=p_account_no;
    v_tok := new_secret();
    INSERT INTO game_session (token_hash, uid, expires_at)
    VALUES (token_hash(v_tok), v_uid, now() + interval '7 days');
    RETURN json_build_object('status','OK','token', v_tok, 'expires_at', now() + interval '7 days', 'username', v_uname);
  END; $$;

-- account_set_username（006 原版：无唯一性检查）
CREATE OR REPLACE FUNCTION public.account_set_username(p_token text, p_new_username text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO public AS $$
  DECLARE v_uid uuid;
  BEGIN
    IF p_new_username IS NULL OR p_new_username !~ '^[A-Za-z0-9]{1,16}$' THEN RETURN false; END IF;
    v_uid := resolve_session(p_token);
    IF v_uid IS NULL THEN RETURN false; END IF;
    UPDATE game_account SET username=p_new_username, updated_at=now() WHERE uid=v_uid;
    RETURN true;
  END; $$;

-- recovery_reset（006 原版：new_secret 高熵访问码，无计数清零）
CREATE OR REPLACE FUNCTION public.recovery_reset(p_account_no integer, p_recovery_code text) RETURNS json
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO public AS $$
  DECLARE a RECORD; v_uid uuid; v_acc text; v_rec text; v_asalt text; v_rsalt text; v_ver integer;
  BEGIN
    SELECT * INTO a FROM game_account ga
     WHERE ga.account_no=p_account_no
       AND ga.recovery_hash = hash_secret(p_recovery_code, ga.recovery_salt)
       AND ga.account_no NOT IN (SELECT account_no FROM auth_attempt WHERE blocked_until > now());
    IF NOT FOUND THEN RAISE EXCEPTION 'INVALID_RECOVERY' USING ERRCODE='42501'; END IF;
    v_uid := a.uid;
    v_acc := new_secret(); v_rec := new_secret();
    v_asalt := gen_random_uuid()::text; v_rsalt := gen_random_uuid()::text;
    v_ver := a.recovery_version + 1;
    UPDATE game_account SET access_salt=v_asalt, access_hash=hash_secret(v_acc,v_asalt),
      recovery_salt=v_rsalt, recovery_hash=hash_secret(v_rec,v_rsalt),
      recovery_version=v_ver, updated_at=now() WHERE uid=v_uid;
    UPDATE game_session SET revoked_at=now() WHERE uid=v_uid AND revoked_at IS NULL;
    RETURN json_build_object('access_code', v_acc, 'recovery_code', v_rec, 'recovery_version', v_ver);
  END; $$;

-- ============================================================
-- 第四部分：还原 007 原定义
-- ============================================================

-- admin_account_create（007 原版）
CREATE OR REPLACE FUNCTION public.admin_account_create(p_username text) RETURNS json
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

-- admin_account_set_username（007 原版：无唯一性检查）
CREATE OR REPLACE FUNCTION public.admin_account_set_username(p_account_no integer, p_new_username text) RETURNS json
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

-- 回滚后复核：函数恢复 006/007 原行为；6 位新密码/双方式登录/管理员改密不再可用；
-- 期间由 008 生成的账号密码与数据保持不变（本脚本不回滚数据）。
