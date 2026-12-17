-- 超限环线 · 每日挑战与排行榜：RPC 函数（SECURITY DEFINER）
-- 设计：../specs/2026-12-17-overdrive-server-design.md
-- 高风险：SECURITY DEFINER 绕过 RLS，创建/切换需用户明确确认后执行。
-- 每个函数独立执行；参数与错误码见下方注释。
--
-- 【状态 2026-12-17】本文件为「目标加固版」可重建资产，依据代码审查建议更新：
--   #6 凭证消费加行锁 + 幂等身份关联；#7 token 改用内置安全随机 + 采样结构校验；
--   #8 服务端按 challenge.version 校验规则版本；提交/消费/榜单更新保持单事务；
--   #9 2026-12-17 13:35 修复 submit_result 锁后幂等复查竞争窗口：相同 submission_id
--      并发请求等待凭证行锁时，持锁方提交后应返回已有成功结果，不再误报 TOKEN_CONSUMED。
-- 【已部署 2026-12-17 13:5x】云端 submit_result 已切换到含 #9 的本版；部署前云端真实基线
--   留档于 rollback/submit_result_20261217_cloud_baseline_before_lock_recheck.sql。
--   部署后只读核对：复查分支 2→3、FOR UPDATE/DEFINER/owner/ACL/config 均不变；
--   受控回归 current_challenge()/my_rank() 与无效凭证失败路径均正确。代码未提交、未推送。
-- 切换 SECURITY DEFINER 需用户授权、按函数逐条执行，不可整体粘贴；客户端 7 参数签名未变。
--
-- 排名口径统一：以 daily_best 单表按 (time_ms, updated_at, id) 行比较计算名次，
--   毫秒整数优先，同分按达到时间再按稳定 ID 兜底（见设计第 6 节）。
-- 支持规则版本：SUPPORTED_VERSION = 1；客户端只接受该版本并在开赛时应用服务端 climate。

-- ===== claim_entry：领取当日参赛凭证（每次领新凭证，支持多次尝试） =====
-- 入参：p_challenge_id BIGINT, p_player_key TEXT
-- 返回：JSON { token, issued_at, expires_at }
-- 规则：校验挑战在当前窗口内；每次调用生成一张新 token（同日可多次领取、多次尝试，
--       每日榜只保留最短用时）；player_key 需为 16~64 位 [A-Za-z0-9_-]；
--       凭证有效期 600 秒，一次性使用。
-- 加固(#7)：托管库无 pgcrypto，改用内置密码学安全随机 gen_random_uuid()，
--       两段 UUID 去连字符拼接为 64 位十六进制，避免 random()/md5 的可预测性。
CREATE OR REPLACE FUNCTION claim_entry(p_challenge_id BIGINT, p_player_key TEXT)
RETURNS JSON
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  c RECORD;
  e RECORD;
  v_token TEXT;
  v_now TIMESTAMPTZ := now();
BEGIN
  IF p_player_key IS NULL OR p_player_key !~ '^[A-Za-z0-9_-]{16,64}$' THEN
    RAISE EXCEPTION 'INVALID_PLAYER_KEY';
  END IF;
  SELECT * INTO c FROM challenges WHERE id = p_challenge_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'CHALLENGE_NOT_FOUND'; END IF;
  IF v_now < c.start_at OR v_now > c.end_at THEN RAISE EXCEPTION 'OUTSIDE_WINDOW'; END IF;

  -- 每次调用发放一张新凭证，支持同日多次尝试；gen_random_uuid() 由内核 CSPRNG 提供。
  v_token := replace(gen_random_uuid()::text,'-','') || replace(gen_random_uuid()::text,'-','');
  INSERT INTO entries (challenge_id, player_key, token)
  VALUES (p_challenge_id, p_player_key, v_token)
  RETURNING * INTO e;
  RETURN json_build_object('token', e.token, 'issued_at', e.issued_at,
    'expires_at', e.issued_at + INTERVAL '600 seconds');
END;
$$;
REVOKE EXECUTE ON FUNCTION claim_entry(BIGINT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION claim_entry(BIGINT, TEXT) TO authenticated, anon;

-- ===== submit_result：提交成绩（幂等、行锁原子、异常过滤） =====
-- 入参：p_submission_id UUID, p_token TEXT, p_challenge_id BIGINT, p_player_key TEXT,
--       p_time_ms INTEGER, p_map_code TEXT, p_samples JSONB
-- 返回：JSON { status, rank }；rejected 时 rank 为 null
-- 规则：单事务内核验凭证有效且未消耗、窗口+600s 宽限、时间范围、地图码、
--       规则版本、样本体积/结构/时间递增/首末一致性；写 submissions、消耗凭证、
--       按更短用时更新 daily_best。重复 submission_id 校验身份一致后返回首次结果；
--       异常成绩 status='rejected' 不入榜。
-- 加固(#6)：凭证行 FOR UPDATE 锁定后才判定 consumed_at，杜绝并发双消费；
--           INSERT ON CONFLICT DO NOTHING 兜底相同 submission_id 的并发重试。
-- 加固(#7)：样本逐项检查类型为 number、四元数组、时间非递减、首末与完赛时间一致。
--           阈值取宽松容错，避免误拒正常影子；客户端采样规则见 overdrive.html
--           sampleStep=3、trace=[ms,x*100,steer*100,yaw*1000]、末点为终点。
-- 加固(#8)：校验 c.version = 1，赛题发布后不可原地改写，旧规则版本不得入榜。
-- 加固(#9)：取得凭证行锁后复查 submissions：相同 submission_id 的并发请求在持锁方
--           提交后返回首次成功结果，不因凭证被消费误报 TOKEN_CONSUMED；不同内容仍冲突。
CREATE OR REPLACE FUNCTION submit_result(
  p_submission_id UUID, p_token TEXT, p_challenge_id BIGINT, p_player_key TEXT,
  p_time_ms INTEGER, p_map_code TEXT, p_samples JSONB
)
RETURNS JSON
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  c RECORD;
  e RECORD;
  prior RECORD;
  v_target RECORD;
  v_status TEXT := 'accepted';
  v_reason TEXT;
  v_rank INT;
  v_now TIMESTAMPTZ := now();
  v_bytes INT;
  v_sample JSONB;
  v_t NUMERIC;
  v_prev NUMERIC := -1;
  v_first NUMERIC;
  v_last NUMERIC;
  v_inserted BIGINT;
  i INT;
BEGIN
  IF p_player_key IS NULL OR p_player_key !~ '^[A-Za-z0-9_-]{16,64}$' THEN
    RAISE EXCEPTION 'INVALID_PLAYER_KEY';
  END IF;

  SELECT * INTO prior FROM submissions WHERE submission_id = p_submission_id;
  IF FOUND THEN
    IF prior.challenge_id <> p_challenge_id OR prior.player_key <> p_player_key
       OR prior.time_ms <> p_time_ms OR prior.map_code <> p_map_code THEN
      RAISE EXCEPTION 'SUBMISSION_ID_CONFLICT';
    END IF;
    IF prior.status <> 'accepted' THEN
      RETURN json_build_object('status', prior.status, 'rank', NULL);
    END IF;
    SELECT time_ms, updated_at, id INTO v_target FROM daily_best
     WHERE challenge_id = prior.challenge_id AND player_key = prior.player_key;
    IF NOT FOUND THEN
      RETURN json_build_object('status', prior.status, 'rank', NULL);
    END IF;
    SELECT count(*) + 1 INTO v_rank FROM daily_best AS d
     WHERE d.challenge_id = prior.challenge_id
       AND (d.time_ms, d.updated_at, d.id) <
           (v_target.time_ms, v_target.updated_at, v_target.id);
    RETURN json_build_object('status', prior.status, 'rank', v_rank);
  END IF;

  SELECT * INTO c FROM challenges WHERE id = p_challenge_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'CHALLENGE_NOT_FOUND'; END IF;
  IF c.version <> 1 THEN RAISE EXCEPTION 'RULE_VERSION_MISMATCH'; END IF;

  SELECT * INTO e FROM entries
   WHERE challenge_id = p_challenge_id AND player_key = p_player_key AND token = p_token
   FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'INVALID_TOKEN'; END IF;

  SELECT * INTO prior FROM submissions WHERE submission_id = p_submission_id;
  IF FOUND THEN
    IF prior.challenge_id <> p_challenge_id OR prior.player_key <> p_player_key
       OR prior.time_ms <> p_time_ms OR prior.map_code <> p_map_code THEN
      RAISE EXCEPTION 'SUBMISSION_ID_CONFLICT';
    END IF;
    IF prior.status <> 'accepted' THEN
      RETURN json_build_object('status', prior.status, 'rank', NULL);
    END IF;
    SELECT time_ms, updated_at, id INTO v_target FROM daily_best
     WHERE challenge_id = prior.challenge_id AND player_key = prior.player_key;
    IF NOT FOUND THEN RETURN json_build_object('status', prior.status, 'rank', NULL); END IF;
    SELECT count(*) + 1 INTO v_rank FROM daily_best AS d
     WHERE d.challenge_id = prior.challenge_id
       AND (d.time_ms, d.updated_at, d.id) <
           (v_target.time_ms, v_target.updated_at, v_target.id);
    RETURN json_build_object('status', prior.status, 'rank', v_rank);
  END IF;

  IF e.consumed_at IS NOT NULL THEN RAISE EXCEPTION 'TOKEN_CONSUMED'; END IF;
  IF v_now > e.issued_at + INTERVAL '600 seconds' THEN RAISE EXCEPTION 'TOKEN_EXPIRED'; END IF;
  IF v_now > c.end_at + INTERVAL '600 seconds' THEN RAISE EXCEPTION 'PAST_GRACE'; END IF;
  IF v_now < c.start_at THEN RAISE EXCEPTION 'BEFORE_WINDOW'; END IF;

  v_bytes := octet_length(p_samples::text);
  IF p_time_ms IS NULL OR p_time_ms <= 0 OR p_time_ms > 600000 THEN
    v_status := 'rejected'; v_reason := 'TIME_OUT_OF_RANGE';
  ELSIF p_map_code IS NULL OR p_map_code <> c.map_code THEN
    v_status := 'rejected'; v_reason := 'MAP_MISMATCH';
  ELSIF p_samples IS NULL OR jsonb_typeof(p_samples) <> 'array' OR
        jsonb_array_length(p_samples) < 2 OR v_bytes > 65536 THEN
    v_status := 'rejected'; v_reason := 'SAMPLES_INVALID';
  ELSE
    FOR v_sample IN SELECT value FROM jsonb_array_elements(p_samples) LOOP
      IF jsonb_typeof(v_sample) <> 'array' OR jsonb_array_length(v_sample) <> 4 THEN
        v_status := 'rejected'; v_reason := 'SAMPLES_INVALID'; EXIT;
      END IF;
      FOR i IN 0..3 LOOP
        IF jsonb_typeof(v_sample->i) <> 'number' THEN
          v_status := 'rejected'; v_reason := 'SAMPLES_INVALID'; EXIT;
        END IF;
      END LOOP;
      IF v_status <> 'accepted' THEN EXIT; END IF;
      v_t := (v_sample->>0)::numeric;
      IF v_t < v_prev OR v_t < 0 OR v_t > 600000 THEN
        v_status := 'rejected'; v_reason := 'SAMPLES_NONMONOTONIC'; EXIT;
      END IF;
      IF v_first IS NULL THEN v_first := v_t; END IF;
      v_prev := v_t; v_last := v_t;
    END LOOP;
    IF v_status = 'accepted' AND
       (v_first > 2000 OR abs(v_last - p_time_ms) > 2000) THEN
      v_status := 'rejected'; v_reason := 'SAMPLES_TIME_MISMATCH';
    END IF;
  END IF;

  INSERT INTO submissions (challenge_id, player_key, submission_id, time_ms,
    map_code, samples, status, reject_reason)
  VALUES (p_challenge_id, p_player_key, p_submission_id, p_time_ms,
    p_map_code, p_samples, v_status, v_reason)
  ON CONFLICT (submission_id) DO NOTHING
  RETURNING id INTO v_inserted;

  IF v_inserted IS NULL THEN
    SELECT * INTO prior FROM submissions WHERE submission_id = p_submission_id;
    IF prior.challenge_id <> p_challenge_id OR prior.player_key <> p_player_key
       OR prior.time_ms <> p_time_ms OR prior.map_code <> p_map_code THEN
      RAISE EXCEPTION 'SUBMISSION_ID_CONFLICT';
    END IF;
    IF prior.status <> 'accepted' THEN
      RETURN json_build_object('status', prior.status, 'rank', NULL);
    END IF;
    SELECT time_ms, updated_at, id INTO v_target FROM daily_best
     WHERE challenge_id = prior.challenge_id AND player_key = prior.player_key;
    IF NOT FOUND THEN RETURN json_build_object('status', prior.status, 'rank', NULL); END IF;
    SELECT count(*) + 1 INTO v_rank FROM daily_best AS d
     WHERE d.challenge_id = prior.challenge_id
       AND (d.time_ms, d.updated_at, d.id) <
           (v_target.time_ms, v_target.updated_at, v_target.id);
    RETURN json_build_object('status', prior.status, 'rank', v_rank);
  END IF;

  UPDATE entries SET consumed_at = v_now WHERE id = e.id AND consumed_at IS NULL;

  IF v_status = 'accepted' THEN
    INSERT INTO daily_best (challenge_id, player_key, time_ms, source_submission_id)
    VALUES (p_challenge_id, p_player_key, p_time_ms, p_submission_id)
    ON CONFLICT (challenge_id, player_key) DO UPDATE
      SET time_ms = LEAST(daily_best.time_ms, EXCLUDED.time_ms),
          source_submission_id = EXCLUDED.source_submission_id,
          updated_at = v_now
      WHERE EXCLUDED.time_ms < daily_best.time_ms;

    SELECT time_ms, updated_at, id INTO v_target FROM daily_best
     WHERE challenge_id = p_challenge_id AND player_key = p_player_key;
    SELECT count(*) + 1 INTO v_rank FROM daily_best AS d
     WHERE d.challenge_id = p_challenge_id
       AND (d.time_ms, d.updated_at, d.id) <
           (v_target.time_ms, v_target.updated_at, v_target.id);
  ELSE
    v_rank := NULL;
  END IF;
  RETURN json_build_object('status', v_status, 'rank', v_rank);
END;
$$;
REVOKE EXECUTE ON FUNCTION submit_result(UUID, TEXT, BIGINT, TEXT, INTEGER, TEXT, JSONB) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION submit_result(UUID, TEXT, BIGINT, TEXT, INTEGER, TEXT, JSONB) TO authenticated, anon;

-- ===== my_rank：查询本人名次与总人数 =====
-- 入参：p_challenge_id BIGINT, p_player_key TEXT
-- 返回：JSON { rank, total, best_ms }；未上榜时 rank 与 best_ms 为 null
CREATE OR REPLACE FUNCTION my_rank(p_challenge_id BIGINT, p_player_key TEXT)
RETURNS JSON
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_target RECORD;
  v_rank INT;
  v_total INT;
BEGIN
  SELECT count(*) INTO v_total FROM daily_best WHERE challenge_id = p_challenge_id;
  SELECT time_ms, updated_at, id INTO v_target FROM daily_best
   WHERE challenge_id = p_challenge_id AND player_key = p_player_key;
  IF NOT FOUND THEN
    RETURN json_build_object('rank', NULL, 'total', v_total, 'best_ms', NULL);
  END IF;
  SELECT count(*) + 1 INTO v_rank FROM daily_best AS d
   WHERE d.challenge_id = p_challenge_id
     AND (d.time_ms, d.updated_at, d.id) <
         (v_target.time_ms, v_target.updated_at, v_target.id);
  RETURN json_build_object('rank', v_rank, 'total', v_total, 'best_ms', v_target.time_ms);
END;
$$;
REVOKE EXECUTE ON FUNCTION my_rank(BIGINT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION my_rank(BIGINT, TEXT) TO authenticated, anon;
