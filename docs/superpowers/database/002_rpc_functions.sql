-- 超限环线 · 每日挑战与排行榜：RPC 函数（SECURITY DEFINER）
-- 设计：../specs/2026-12-17-overdrive-server-design.md
-- 高风险：SECURITY DEFINER 绕过 RLS，创建/切换需用户明确确认后执行。
-- 每个函数独立执行；参数与错误码见下方注释。
-- 排名口径统一：以 daily_best 单表按 (time_ms, updated_at, id) 行比较计算名次，
--   毫秒整数优先，同分按达到时间再按稳定 ID 兜底（见设计第 6 节）。

-- ===== claim_entry：领取当日参赛凭证（每次领新凭证，支持多次尝试） =====
-- 入参：p_challenge_id BIGINT, p_player_key TEXT
-- 返回：JSON { token, issued_at, expires_at }
-- 规则：校验挑战在当前窗口内；每次调用生成一个新 token（同日可多次领取、多次尝试，
--       每日榜只保留最短用时）；player_key 需为 16~64 位 [A-Za-z0-9_-]；
--       凭证有效期 600 秒（设计第 12 节），一次性使用。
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

  -- 每次调用发放一张新凭证，支持同日多次尝试。
  -- 托管库未装载 pgcrypto，用 random()+时间戳经 md5 生成 32 位十六进制 token。
  v_token := md5(random()::text || clock_timestamp()::text || p_player_key);
  INSERT INTO entries (challenge_id, player_key, token)
  VALUES (p_challenge_id, p_player_key, v_token)
  RETURNING * INTO e;
  RETURN json_build_object('token', e.token, 'issued_at', e.issued_at,
    'expires_at', e.issued_at + INTERVAL '600 seconds');
END;
$$;
REVOKE EXECUTE ON FUNCTION claim_entry(BIGINT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION claim_entry(BIGINT, TEXT) TO authenticated, anon;

-- ===== submit_result：提交成绩（幂等、原子、异常过滤） =====
-- 入参：p_submission_id UUID, p_token TEXT, p_challenge_id BIGINT, p_player_key TEXT,
--       p_time_ms INTEGER, p_map_code TEXT, p_samples JSONB
-- 返回：JSON { status, rank }；rejected 时 rank 为 null
-- 规则：单事务内核验凭证有效且未消耗、窗口+600s 宽限、时间范围、地图码、
--       样本体积与结构；写 submissions、消耗凭证、按更短用时更新 daily_best。
--       重复 submission_id 返回首次结果；异常成绩 status='rejected' 不入榜。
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
BEGIN
  IF p_player_key IS NULL OR p_player_key !~ '^[A-Za-z0-9_-]{16,64}$' THEN
    RAISE EXCEPTION 'INVALID_PLAYER_KEY';
  END IF;

  -- 幂等：重复提交返回首次状态；accepted 时按当前榜单重算名次。
  SELECT * INTO prior FROM submissions WHERE submission_id = p_submission_id;
  IF FOUND THEN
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

  SELECT * INTO e FROM entries
   WHERE challenge_id = p_challenge_id AND player_key = p_player_key AND token = p_token;
  IF NOT FOUND THEN RAISE EXCEPTION 'INVALID_TOKEN'; END IF;
  IF e.consumed_at IS NOT NULL THEN RAISE EXCEPTION 'TOKEN_CONSUMED'; END IF;
  IF v_now > e.issued_at + INTERVAL '600 seconds' THEN RAISE EXCEPTION 'TOKEN_EXPIRED'; END IF;
  IF v_now > c.end_at + INTERVAL '600 seconds' THEN RAISE EXCEPTION 'PAST_GRACE'; END IF;
  IF v_now < c.start_at THEN RAISE EXCEPTION 'BEFORE_WINDOW'; END IF;

  -- 基础异常过滤（诚实边界：只能过滤明显异常，不能证明比赛真实）
  v_bytes := octet_length(p_samples::text);
  IF p_time_ms IS NULL OR p_time_ms <= 0 OR p_time_ms > 600000 THEN
    v_status := 'rejected'; v_reason := 'TIME_OUT_OF_RANGE';
  ELSIF p_map_code IS NULL OR p_map_code <> c.map_code THEN
    v_status := 'rejected'; v_reason := 'MAP_MISMATCH';
  ELSIF p_samples IS NULL OR jsonb_typeof(p_samples) <> 'array' OR
        jsonb_array_length(p_samples) < 2 OR v_bytes > 65536 THEN
    v_status := 'rejected'; v_reason := 'SAMPLES_INVALID';
  END IF;

  INSERT INTO submissions (challenge_id, player_key, submission_id, time_ms,
    map_code, samples, status, reject_reason)
  VALUES (p_challenge_id, p_player_key, p_submission_id, p_time_ms,
    p_map_code, p_samples, v_status, v_reason);

  UPDATE entries SET consumed_at = v_now WHERE id = e.id;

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
