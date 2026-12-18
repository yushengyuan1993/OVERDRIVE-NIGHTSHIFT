-- 008 · 账号登录与密码调整 · 生产迁移 SQL（2026-12-18，方案见 plans/2026-12-18-account-login-update.md）
-- 应用：wbapp_pq3cvTrWXlXG5n1SZoB8z1
-- 状态：仅完成代码与隔离测试，【尚未在生产云端执行】。生产变更需用户明确授权。
--
-- 前提：006_game_account_cloud_save.sql（game_account / auth_attempt / new_secret / hash_secret /
--       account_create / account_login / account_set_username / recovery_reset 等）与
--       007_account_admin.sql（admin_guard / admin_audit / 管理 RPC）均已执行。
-- 回滚：008_rollback.sql。
-- 执行：每条语句单独通过 db_exec_sql 执行；含 $$ 的函数用 sql 原样传（JSON 换行），失败再改 sqlBase64。
--
-- 安全边界（务必知悉）：当前平台仅 plpgsql、仅 md5/sha256 快速哈希、无 pgcrypto/crypt/argon2、
--   无 captcha、无常驻服务、当前角色无建权。6 位密码只能用【加盐 SHA-256】存储，
--   数据库泄露后纯数字 6 位密码（10^6）可被离线爆破。本迁移实现功能与在线限流，
--   但【不声称】已解决离线口令存储风险；详见方案文档的平台能力核实章节。
--   恢复码与会话令牌仍使用 43 字符高熵 new_secret()，未缩短。

-- ============================================================
-- 第一部分：6 位密码生成函数（密码学安全随机源 + 拒绝采样，无 random()）
-- ============================================================

-- 字母表 62 字符：A-Z a-z 0-9；允许纯数字或纯字母；大小写敏感。
-- 随机源：双 gen_random_uuid()（UUID v4，各 122 位源熵）经 sha256 得 256 位（64 个 hex 字符）；
-- 每 2 个十六进制字符（8 bit，0–255）为一组，丢弃 >= 248 的值（248=62*4，保证 mod 62 无偏），
-- 共 32 组足以为 6 位密码采样；不足则再取一轮新摘要。绝不使用 random()。
CREATE FUNCTION public.new_password() RETURNS text LANGUAGE plpgsql VOLATILE AS $$
  DECLARE
    alphabet constant text := 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
    v_hex text;
    v text := '';
    v_num int;
    i int;
  BEGIN
    WHILE length(v) < 6 LOOP
      v_hex := encode(sha256(convert_to(gen_random_uuid()::text || gen_random_uuid()::text,'UTF8')),'hex');
      FOR i IN 0..31 LOOP
        v_num := ('x' || substr(v_hex, i*2+1, 2))::bit(8)::int;
        IF v_num < 248 THEN
          v := v || substr(alphabet, (v_num % 62) + 1, 1);
          EXIT WHEN length(v) >= 6;
        END IF;
      END LOOP;
    END LOOP;
    RETURN v;
  END; $$;

-- ============================================================
-- 第二部分：创建账号 —— 新密码 + 用户名唯一性并发保护（覆盖 006 定义）
-- ============================================================

-- 变化：访问码改用 6 位 new_password()；恢复码仍 new_secret()（不缩短）；
--       新建用户名前取事务级 advisory lock 并检查唯一性，并发同用户名只有一个成功。
--       成功仍返回 account_no / access_code / recovery_code，明文仅此一次。
CREATE OR REPLACE FUNCTION public.account_create(p_username text) RETURNS json
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO public AS $$
  DECLARE
    v_uid uuid; v_no integer; v_acc text; v_rec text; v_asalt text; v_rsalt text;
  BEGIN
    IF p_username IS NULL OR p_username !~ '^[A-Za-z0-9]{1,16}$' THEN
      RAISE EXCEPTION 'INVALID_USERNAME' USING ERRCODE='23514';
    END IF;
    -- 服务端可靠处理并发冲突：同一用户名串行化，检查与写入在同一事务锁内。
    PERFORM pg_advisory_xact_lock(hashtext('uname:' || p_username));
    IF EXISTS (SELECT 1 FROM game_account WHERE username = p_username) THEN
      RETURN json_build_object('status','USERNAME_TAKEN');
    END IF;
    v_acc := new_password(); v_rec := new_secret();
    v_asalt := gen_random_uuid()::text; v_rsalt := gen_random_uuid()::text;
    INSERT INTO game_account (username, access_salt, access_hash, recovery_salt, recovery_hash)
    VALUES (p_username, v_asalt, hash_secret(v_acc,v_asalt), v_rsalt, hash_secret(v_rec,v_rsalt))
    RETURNING uid, account_no INTO v_uid, v_no;
    RETURN json_build_object('account_no', v_no, 'access_code', v_acc, 'recovery_code', v_rec);
  END; $$;

-- ============================================================
-- 第三部分：双方式登录（编号或用户名），失败计数按账号归一化统一计数
-- ============================================================

-- 编号登录（兼容原入口）：修正并发失败计数的丢失更新，计数逻辑与双方式入口一致。
CREATE OR REPLACE FUNCTION public.account_login(p_account_no integer, p_access_code text) RETURNS json
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO public AS $$
  DECLARE a RECORD; v_uid uuid; v_tok text; v_uname text; v_fail integer; v_blocked timestamptz;
  BEGIN
    SELECT blocked_until INTO v_blocked FROM auth_attempt WHERE account_no = p_account_no;
    IF v_blocked IS NOT NULL AND v_blocked > now() THEN
      RETURN json_build_object('status','LOGIN_BLOCKED');
    END IF;
    SELECT uid, username INTO v_uid, v_uname FROM game_account ga
     WHERE ga.account_no = p_account_no
       AND ga.access_hash = hash_secret(p_access_code, ga.access_salt);
    IF v_uid IS NULL THEN
      -- 原子递增：ON CONFLICT 基于最新提交行计算，避免并发失败计数被覆盖。
      INSERT INTO auth_attempt (account_no, fail_count, first_fail_at, blocked_until)
      VALUES (p_account_no, 1, now(), NULL)
      ON CONFLICT (account_no) DO UPDATE SET
        fail_count = auth_attempt.fail_count + 1,
        blocked_until = CASE WHEN auth_attempt.fail_count + 1 >= 5
          THEN now() + interval '15 minutes' ELSE auth_attempt.blocked_until END;
      SELECT fail_count INTO v_fail FROM auth_attempt WHERE account_no = p_account_no;
      RETURN json_build_object('status','INVALID_CREDENTIAL','fail_count',v_fail);
    END IF;
    UPDATE auth_attempt SET fail_count=0, blocked_until=NULL WHERE account_no=p_account_no;
    v_tok := new_secret();
    INSERT INTO game_session (token_hash, uid, expires_at)
    VALUES (token_hash(v_tok), v_uid, now() + interval '7 days');
    RETURN json_build_object('status','OK','token', v_tok, 'expires_at', now() + interval '7 days',
      'username', v_uname, 'account_no', p_account_no);
  END; $$;

-- 双方式登录：p_login_type = 'ACCOUNT_NO' | 'USERNAME'；p_identifier 为编号字符串或用户名。
-- 用户名大小写敏感精确匹配；多个同名账号返回 AMBIGUOUS_USERNAME，不自动选择、不泄露是否存在；
-- 两种入口最终都归一化到 account_no 计数，编号与用户名不得互相绕过限流。
CREATE FUNCTION public.account_login_identity(p_login_type text, p_identifier text, p_access_code text)
RETURNS json LANGUAGE plpgsql SECURITY DEFINER SET search_path TO public AS $$
  DECLARE
    v_no integer; v_cnt int; v_uid uuid; v_uname text; v_fail integer;
    v_tok text; v_blocked timestamptz;
  BEGIN
    IF p_access_code IS NULL OR length(p_access_code) = 0 THEN
      RETURN json_build_object('status','INVALID_CREDENTIAL');
    END IF;
    IF p_login_type = 'ACCOUNT_NO' THEN
      IF p_identifier IS NULL OR p_identifier !~ '^[0-9]+$' THEN
        RETURN json_build_object('status','INVALID_IDENTIFIER');
      END IF;
      v_no := p_identifier::integer;
    ELSIF p_login_type = 'USERNAME' THEN
      IF p_identifier IS NULL OR p_identifier !~ '^[A-Za-z0-9]{1,16}$' THEN
        RETURN json_build_object('status','INVALID_IDENTIFIER');
      END IF;
      SELECT count(*) INTO v_cnt FROM game_account WHERE username = p_identifier;
      IF v_cnt > 1 THEN
        RETURN json_build_object('status','AMBIGUOUS_USERNAME');
      END IF;
      IF v_cnt = 0 THEN
        -- 不区分"账号不存在"与"凭证错误"，避免用户名枚举。
        RETURN json_build_object('status','INVALID_CREDENTIAL');
      END IF;
      SELECT account_no INTO v_no FROM game_account WHERE username = p_identifier;
    ELSE
      RETURN json_build_object('status','INVALID_LOGIN_TYPE');
    END IF;

    SELECT blocked_until INTO v_blocked FROM auth_attempt WHERE account_no = v_no;
    IF v_blocked IS NOT NULL AND v_blocked > now() THEN
      RETURN json_build_object('status','LOGIN_BLOCKED');
    END IF;
    SELECT uid, username INTO v_uid, v_uname FROM game_account ga
     WHERE ga.account_no = v_no
       AND ga.access_hash = hash_secret(p_access_code, ga.access_salt);
    IF v_uid IS NULL THEN
      INSERT INTO auth_attempt (account_no, fail_count, first_fail_at, blocked_until)
      VALUES (v_no, 1, now(), NULL)
      ON CONFLICT (account_no) DO UPDATE SET
        fail_count = auth_attempt.fail_count + 1,
        blocked_until = CASE WHEN auth_attempt.fail_count + 1 >= 5
          THEN now() + interval '15 minutes' ELSE auth_attempt.blocked_until END;
      SELECT fail_count INTO v_fail FROM auth_attempt WHERE account_no = v_no;
      RETURN json_build_object('status','INVALID_CREDENTIAL','fail_count',v_fail);
    END IF;
    UPDATE auth_attempt SET fail_count=0, blocked_until=NULL WHERE account_no=v_no;
    v_tok := new_secret();
    INSERT INTO game_session (token_hash, uid, expires_at)
    VALUES (token_hash(v_tok), v_uid, now() + interval '7 days');
    RETURN json_build_object('status','OK','token', v_tok, 'expires_at', now() + interval '7 days',
      'username', v_uname, 'account_no', v_no);
  END; $$;

-- ============================================================
-- 第四部分：改用户名的唯一性并发保护（覆盖 006 定义）
-- ============================================================

CREATE OR REPLACE FUNCTION public.account_set_username(p_token text, p_new_username text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO public AS $$
  DECLARE v_uid uuid;
  BEGIN
    IF p_new_username IS NULL OR p_new_username !~ '^[A-Za-z0-9]{1,16}$' THEN RETURN false; END IF;
    v_uid := resolve_session(p_token);
    IF v_uid IS NULL THEN RETURN false; END IF;
    PERFORM pg_advisory_xact_lock(hashtext('uname:' || p_new_username));
    IF EXISTS (SELECT 1 FROM game_account WHERE username = p_new_username AND uid <> v_uid) THEN
      RETURN false;
    END IF;
    UPDATE game_account SET username=p_new_username, updated_at=now() WHERE uid=v_uid;
    RETURN true;
  END; $$;

-- ============================================================
-- 第五部分：恢复码重置 —— 新密码 + 轮换恢复码 + 会话撤销 + 计数清零（覆盖 006 定义）
-- ============================================================

-- 轮换规则（保持原有安全语义）：一次性使用；成功即换新登录密码(6位)与新恢复码(43字符)，
-- 旧密码/旧恢复码立即失效，recovery_version+1，撤销该账号全部会话，失败计数清零。
-- 仍处于封禁期的账号不得用恢复码绕过限流（保留原约束）。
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
    v_acc := new_password(); v_rec := new_secret();
    v_asalt := gen_random_uuid()::text; v_rsalt := gen_random_uuid()::text;
    v_ver := a.recovery_version + 1;
    UPDATE game_account SET access_salt=v_asalt, access_hash=hash_secret(v_acc,v_asalt),
      recovery_salt=v_rsalt, recovery_hash=hash_secret(v_rec,v_rsalt),
      recovery_version=v_ver, updated_at=now() WHERE uid=v_uid;
    UPDATE game_session SET revoked_at=now() WHERE uid=v_uid AND revoked_at IS NULL;
    UPDATE auth_attempt SET fail_count=0, blocked_until=NULL, first_fail_at=now() WHERE account_no=p_account_no;
    RETURN json_build_object('access_code', v_acc, 'recovery_code', v_rec, 'recovery_version', v_ver);
  END; $$;

-- ============================================================
-- 第六部分：管理端补丁 —— 用户名唯一性 + 管理员设置密码
-- ============================================================

-- 扩展审计动作/结果枚举（原 CHECK 不覆盖 SET_PASSWORD）。
ALTER TABLE public.admin_audit DROP CONSTRAINT admin_audit_action_check;
ALTER TABLE public.admin_audit ADD CONSTRAINT admin_audit_action_check
  CHECK (action IN ('LOOKUP','CREATE','SET_USERNAME','RESET_ACCESS','SET_PASSWORD'));
ALTER TABLE public.admin_audit DROP CONSTRAINT admin_audit_result_check;
ALTER TABLE public.admin_audit ADD CONSTRAINT admin_audit_result_check
  CHECK (result IN ('OK','NOT_FOUND','USERNAME_MISMATCH','INVALID_USERNAME','USERNAME_TAKEN','INVALID_PASSWORD','FORBIDDEN'));

-- 管理员创建账号：account_create 现在可能返回 USERNAME_TAKEN，需正确透出且不写错误审计。
CREATE OR REPLACE FUNCTION public.admin_account_create(p_username text) RETURNS json
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO public AS $$
  DECLARE v json; v_no integer;
  BEGIN
    IF NOT admin_guard('CREATE', NULL) THEN
      RETURN json_build_object('status', 'FORBIDDEN');
    END IF;
    v := account_create(p_username);
    IF v->>'status' = 'USERNAME_TAKEN' THEN
      RETURN json_build_object('status', 'USERNAME_TAKEN');
    END IF;
    v_no := (v->>'account_no')::integer;
    INSERT INTO admin_audit (actor_uid, account_no, action, result)
    VALUES (auth.uid(), v_no, 'CREATE', 'OK');
    RETURN json_build_object('status','OK','account_no',v_no,
      'access_code',v->>'access_code','recovery_code',v->>'recovery_code');
    EXCEPTION WHEN check_violation THEN
      RETURN json_build_object('status', 'INVALID_USERNAME');
  END; $$;

-- 管理员改用户名：加唯一性并发保护（与玩家自助一致）。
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
    PERFORM pg_advisory_xact_lock(hashtext('uname:' || p_new_username));
    IF EXISTS (SELECT 1 FROM game_account WHERE username = p_new_username AND account_no <> p_account_no) THEN
      INSERT INTO admin_audit (actor_uid, account_no, action, result)
      VALUES (auth.uid(), p_account_no, 'SET_USERNAME', 'USERNAME_TAKEN');
      RETURN json_build_object('status', 'USERNAME_TAKEN');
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

-- 管理员按编号设置新密码（管理员指定 6 位，服务端校验格式）：
--   经 admin_guard 校验 allowlist；撤销该账号全部旧会话；失败计数清零；
--   保留存档与用户名；不返回旧密码（平台本就不存明文），审计不记录任何密码。
CREATE FUNCTION public.admin_account_set_password(p_account_no integer, p_new_password text) RETURNS json
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO public AS $$
  DECLARE a RECORD; v_asalt text;
  BEGIN
    IF NOT admin_guard('SET_PASSWORD', p_account_no) THEN
      RETURN json_build_object('status', 'FORBIDDEN');
    END IF;
    IF p_new_password IS NULL OR p_new_password !~ '^[A-Za-z0-9]{6}$' THEN
      INSERT INTO admin_audit (actor_uid, account_no, action, result)
      VALUES (auth.uid(), p_account_no, 'SET_PASSWORD', 'INVALID_PASSWORD');
      RETURN json_build_object('status', 'INVALID_PASSWORD');
    END IF;
    SELECT * INTO a FROM game_account WHERE account_no = p_account_no;
    IF NOT FOUND THEN
      INSERT INTO admin_audit (actor_uid, account_no, action, result)
      VALUES (auth.uid(), p_account_no, 'SET_PASSWORD', 'NOT_FOUND');
      RETURN json_build_object('status', 'NOT_FOUND');
    END IF;
    v_asalt := gen_random_uuid()::text;
    UPDATE game_account SET access_salt=v_asalt, access_hash=hash_secret(p_new_password,v_asalt),
      updated_at=now() WHERE uid=a.uid;
    UPDATE game_session SET revoked_at=now() WHERE uid=a.uid AND revoked_at IS NULL;
    UPDATE auth_attempt SET fail_count=0, blocked_until=NULL, first_fail_at=now() WHERE account_no=p_account_no;
    INSERT INTO admin_audit (actor_uid, account_no, action, result)
    VALUES (auth.uid(), p_account_no, 'SET_PASSWORD', 'OK');
    RETURN json_build_object('status','OK','account_no',p_account_no,'username',a.username);
  END; $$;

-- ============================================================
-- 第七部分：权限收口
-- ============================================================

-- 新密码生成仅内部 SECURITY DEFINER 调用，不暴露给客户端。
REVOKE ALL ON FUNCTION public.new_password() FROM PUBLIC, anon, authenticated;

-- 双方式登录需匿名可调用（未登录玩家登录）；与其他登录 RPC 一致。
REVOKE ALL ON FUNCTION public.account_login_identity(text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.account_login_identity(text, text, text) TO anon, authenticated;

-- 管理员改密仅 authenticated（再由服务端 allowlist 判定）。
REVOKE ALL ON FUNCTION public.admin_account_set_password(integer, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_account_set_password(integer, text) TO authenticated;
