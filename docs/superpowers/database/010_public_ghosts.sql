-- 010 公开影子：隔离迁移草案，尚未在线上执行。每个 DO 块都是单语句原子迁移。
DO $migration$
BEGIN
 CREATE TABLE public.public_ghosts (
  ghost_ref text PRIMARY KEY CHECK (ghost_ref ~ '^[0-9a-f]{32}$'),
  source_submission_id uuid NOT NULL UNIQUE REFERENCES public.submissions(submission_id),
  owner_uid uuid NOT NULL REFERENCES public.game_account(uid),
  challenge_id bigint NOT NULL REFERENCES public.challenges(id),
  version integer NOT NULL CHECK(version=1), map_code text NOT NULL, climate text NOT NULL,
  time_ms integer NOT NULL CHECK(time_ms>0), expires_at timestamptz NOT NULL,
  revoked_at timestamptz, created_at timestamptz NOT NULL DEFAULT now()
 );
 ALTER TABLE public.public_ghosts ENABLE ROW LEVEL SECURITY;
 REVOKE ALL ON TABLE public.public_ghosts FROM PUBLIC,anon,authenticated;
END
$migration$;

DO $migration$
BEGIN
 EXECUTE $sql$ CREATE FUNCTION public.valid_public_ghost_samples(s jsonb,ms integer)
 RETURNS boolean LANGUAGE plpgsql IMMUTABLE SET search_path=pg_catalog,public AS $body$
 DECLARE r jsonb; v numeric; prev numeric:=-1; n integer:=0; i integer;
 BEGIN
  IF ms IS NULL OR ms<1 OR ms>600000 OR s IS NULL OR jsonb_typeof(s)<>'array'
     OR jsonb_array_length(s)<2 OR jsonb_array_length(s)>2048 OR octet_length(s::text)>65536 THEN RETURN false; END IF;
  FOR r IN SELECT value FROM jsonb_array_elements(s) LOOP
   IF jsonb_typeof(r)<>'array' OR jsonb_array_length(r)<>4 THEN RETURN false; END IF;
   FOR i IN 0..3 LOOP
    IF jsonb_typeof(r->i)<>'number' THEN RETURN false; END IF;
    v:=(r->>i)::numeric;
    IF v<>trunc(v) THEN RETURN false; END IF;
    IF (i=0 AND (v<0 OR v>ms OR (n=0 AND v<>0) OR (n>0 AND v<=prev))) OR
       (i=1 AND abs(v)>850) OR (i=2 AND abs(v)>100) OR (i=3 AND abs(v)>630) THEN RETURN false; END IF;
    IF i=0 THEN prev:=v; END IF;
   END LOOP;
   n:=n+1;
  END LOOP;
  RETURN prev=ms;
 END $body$ $sql$;
 REVOKE ALL ON FUNCTION public.valid_public_ghost_samples(jsonb,integer) FROM PUBLIC,anon,authenticated;
END
$migration$;

DO $migration$
BEGIN
 EXECUTE $sql$ CREATE FUNCTION public.public_ghost_response(sid uuid,uid uuid,st text,rnk integer)
 RETURNS json LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $body$
 DECLARE g record;
 BEGIN
  SELECT ghost_ref,challenge_id,version,map_code,climate,time_ms,expires_at INTO g
  FROM public.public_ghosts WHERE source_submission_id=sid AND owner_uid=uid AND revoked_at IS NULL AND now()<expires_at;
  IF NOT FOUND THEN RETURN json_build_object('status',st,'rank',rnk,'ghost',NULL); END IF;
  RETURN json_build_object('status',st,'rank',rnk,'ghost',json_build_object('ref',g.ghost_ref,
   'challenge_id',g.challenge_id,'version',g.version,'map_code',g.map_code,'climate',g.climate,'time_ms',g.time_ms,'expires_at',g.expires_at));
 END $body$ $sql$;
 REVOKE ALL ON FUNCTION public.public_ghost_response(uuid,uuid,text,integer) FROM PUBLIC,anon,authenticated;
END
$migration$;

DO $migration$
BEGIN
 EXECUTE $sql$ CREATE FUNCTION public.get_public_ghost(p_ref text)
 RETURNS json LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $body$
 DECLARE g record;
 BEGIN
  IF p_ref IS NULL OR p_ref !~ '^[0-9a-f]{32}$' THEN RETURN json_build_object('valid',false,'reason','GHOST_UNAVAILABLE'); END IF;
  SELECT p.ghost_ref,p.challenge_id,p.version,p.map_code,p.climate,p.time_ms,p.expires_at,s.samples INTO g
  FROM public.public_ghosts p JOIN public.challenges c ON c.id=p.challenge_id AND c.version=p.version AND c.map_code=p.map_code AND c.climate=p.climate
  JOIN public.submissions s ON s.submission_id=p.source_submission_id AND s.status='accepted' AND s.challenge_id=p.challenge_id AND s.map_code=p.map_code AND s.time_ms=p.time_ms
  WHERE p.ghost_ref=p_ref AND p.revoked_at IS NULL AND now()>=c.start_at AND now()<c.end_at AND now()<p.expires_at AND p.version=1;
  IF NOT FOUND THEN RETURN json_build_object('valid',false,'reason','GHOST_UNAVAILABLE'); END IF;
  IF NOT public.valid_public_ghost_samples(g.samples,g.time_ms) THEN RETURN json_build_object('valid',false,'reason','GHOST_UNAVAILABLE'); END IF;
  RETURN json_build_object('valid',true,'ref',g.ghost_ref,'challenge_id',g.challenge_id,'version',g.version,'map_code',g.map_code,'climate',g.climate,'time_ms',g.time_ms,'expires_at',g.expires_at,'samples',g.samples);
 END $body$ $sql$;
 REVOKE ALL ON FUNCTION public.get_public_ghost(text) FROM PUBLIC;
 GRANT EXECUTE ON FUNCTION public.get_public_ghost(text) TO anon,authenticated;
END
$migration$;

DO $migration$
BEGIN
 EXECUTE $sql$ CREATE FUNCTION public.revoke_public_ghost(p_ref text,p_session_token text)
 RETURNS json LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $body$
 DECLARE u uuid; g record;
 BEGIN
  u:=public.resolve_session(p_session_token);
  IF u IS NULL THEN RETURN json_build_object('revoked',false,'reason','AUTH_REQUIRED'); END IF;
  SELECT ghost_ref,revoked_at INTO g FROM public.public_ghosts WHERE ghost_ref=p_ref AND owner_uid=u FOR UPDATE;
  IF NOT FOUND THEN RETURN json_build_object('revoked',false,'reason','GHOST_UNAVAILABLE'); END IF;
  IF g.revoked_at IS NULL THEN UPDATE public.public_ghosts SET revoked_at=now() WHERE ghost_ref=g.ghost_ref; END IF;
  RETURN json_build_object('revoked',true,'already_revoked',g.revoked_at IS NOT NULL);
 END $body$ $sql$;
 REVOKE ALL ON FUNCTION public.revoke_public_ghost(text,text) FROM PUBLIC;
 GRANT EXECUTE ON FUNCTION public.revoke_public_ghost(text,text) TO anon,authenticated;
END
$migration$;

DO $migration$
BEGIN
 EXECUTE $sql$ CREATE FUNCTION public.list_my_public_ghosts(p_session_token text,p_offset integer DEFAULT 0)
 RETURNS json LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $body$
 DECLARE u uuid; items json;
 BEGIN
  u:=public.resolve_session(p_session_token);
  IF u IS NULL THEN RETURN json_build_object('valid',false,'reason','AUTH_REQUIRED'); END IF;
  IF p_offset IS NULL OR p_offset<0 THEN RETURN json_build_object('valid',false,'reason','INVALID_OFFSET'); END IF;
  SELECT coalesce(json_agg(row_to_json(q)),'[]'::json) INTO items FROM (
   SELECT ghost_ref AS ref,challenge_id,version,map_code,climate,time_ms,expires_at
   FROM public.public_ghosts WHERE owner_uid=u AND revoked_at IS NULL AND now()<expires_at
   ORDER BY created_at DESC,ghost_ref LIMIT 100 OFFSET p_offset
  ) q;
  RETURN json_build_object('valid',true,'items',items,'next_offset',CASE WHEN json_array_length(items)=100 THEN p_offset+100 ELSE NULL END);
 END $body$ $sql$;
 REVOKE ALL ON FUNCTION public.list_my_public_ghosts(text,integer) FROM PUBLIC;
 GRANT EXECUTE ON FUNCTION public.list_my_public_ghosts(text,integer) TO anon,authenticated;
END
$migration$;

-- 按 002 复制原提交语义，以 INSERT RETURNING 确定首次插入，避免旧客户端并发竞争误公开。
DO $migration$
BEGIN
 EXECUTE $sql$
CREATE FUNCTION public.submit_result_with_ghost(
  p_submission_id UUID, p_token TEXT, p_challenge_id BIGINT, p_player_key TEXT,
  p_time_ms INTEGER, p_map_code TEXT, p_samples JSONB,
  p_publish_ghost BOOLEAN, p_session_token TEXT, p_consent_account_no INTEGER
)
RETURNS JSON
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $body$
DECLARE
  v_uid uuid;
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
  v_uid := public.resolve_session(p_session_token);
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.game_account WHERE uid=v_uid AND account_no=p_consent_account_no) THEN RAISE EXCEPTION 'CONSENT_ACCOUNT_MISMATCH'; END IF;
  IF p_publish_ghost IS NOT TRUE THEN RAISE EXCEPTION 'CONSENT_REQUIRED'; END IF;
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
      RETURN public.public_ghost_response(p_submission_id,v_uid,prior.status,NULL);
    END IF;
    SELECT time_ms, updated_at, id INTO v_target FROM daily_best
     WHERE challenge_id = prior.challenge_id AND player_key = prior.player_key;
    IF NOT FOUND THEN
      RETURN public.public_ghost_response(p_submission_id,v_uid,prior.status,NULL);
    END IF;
    SELECT count(*) + 1 INTO v_rank FROM daily_best AS d
     WHERE d.challenge_id = prior.challenge_id
       AND (d.time_ms, d.updated_at, d.id) <
           (v_target.time_ms, v_target.updated_at, v_target.id);
    RETURN public.public_ghost_response(p_submission_id,v_uid,prior.status,v_rank);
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
      RETURN public.public_ghost_response(p_submission_id,v_uid,prior.status,NULL);
    END IF;
    SELECT time_ms, updated_at, id INTO v_target FROM daily_best
     WHERE challenge_id = prior.challenge_id AND player_key = prior.player_key;
    IF NOT FOUND THEN RETURN public.public_ghost_response(p_submission_id,v_uid,prior.status,NULL); END IF;
    SELECT count(*) + 1 INTO v_rank FROM daily_best AS d
     WHERE d.challenge_id = prior.challenge_id
       AND (d.time_ms, d.updated_at, d.id) <
           (v_target.time_ms, v_target.updated_at, v_target.id);
    RETURN public.public_ghost_response(p_submission_id,v_uid,prior.status,v_rank);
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
      RETURN public.public_ghost_response(p_submission_id,v_uid,prior.status,NULL);
    END IF;
    SELECT time_ms, updated_at, id INTO v_target FROM daily_best
     WHERE challenge_id = prior.challenge_id AND player_key = prior.player_key;
    IF NOT FOUND THEN RETURN public.public_ghost_response(p_submission_id,v_uid,prior.status,NULL); END IF;
    SELECT count(*) + 1 INTO v_rank FROM daily_best AS d
     WHERE d.challenge_id = prior.challenge_id
       AND (d.time_ms, d.updated_at, d.id) <
           (v_target.time_ms, v_target.updated_at, v_target.id);
    RETURN public.public_ghost_response(p_submission_id,v_uid,prior.status,v_rank);
  END IF;

  -- 仅首次真正插入的成绩可公开；旧提交、竞争落败和重试不能事后取得授权。
  IF v_status='accepted' AND v_now<c.end_at AND public.valid_public_ghost_samples(p_samples,p_time_ms) THEN
    INSERT INTO public.public_ghosts(ghost_ref,source_submission_id,owner_uid,challenge_id,version,map_code,climate,time_ms,expires_at)
    VALUES(replace(gen_random_uuid()::text,'-',''),p_submission_id,v_uid,c.id,c.version,c.map_code,c.climate,p_time_ms,c.end_at);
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
  RETURN public.public_ghost_response(p_submission_id,v_uid,v_status,v_rank);
END;
$body$
 $sql$;
 REVOKE ALL ON FUNCTION public.submit_result_with_ghost(uuid,text,bigint,text,integer,text,jsonb,boolean,text,integer) FROM PUBLIC;
 GRANT EXECUTE ON FUNCTION public.submit_result_with_ghost(uuid,text,bigint,text,integer,text,jsonb,boolean,text,integer) TO anon,authenticated;
END
$migration$;
