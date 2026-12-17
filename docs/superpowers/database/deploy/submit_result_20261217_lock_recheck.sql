-- 部署：submit_result 锁后幂等复查（#9，未执行）
-- 本文件由 generate_submit_result_patch.cjs 从可重建资产生成，供人工审阅后按函数逐条执行。
-- 注意：函数体内单行注释已剔除，避免整行 -- 注释压缩时吞掉函数体。
-- 执行前后 owner/ACL/SECURITY DEFINER/search_path 不变，无需重新 GRANT。
-- 目标：相同 submission_id 并发请求在持锁方提交后返回首次结果，不再误报 TOKEN_CONSUMED。
-- 验证：隔离 PostgreSQL 18 真实并发 6/6 通过（修复前 4/6，2 项失败已复现）。
-- 状态：仅生成，未部署到任何云端/生产库。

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
