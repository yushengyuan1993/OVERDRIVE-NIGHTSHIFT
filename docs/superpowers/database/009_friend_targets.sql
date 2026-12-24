-- 009 好友目标：离线迁移资产，未在云端执行。按块逐条执行，部署需明确授权。
-- 当前平台每次执行一条语句；每个 DO 块在同一事务内建立对象并撤销默认公开权限。
-- 新表仅通过受控 RPC 访问；不修改旧表权限、旧数据或既有函数。
DO $migration$
BEGIN
  CREATE TABLE public.friend_targets (
    target_ref text PRIMARY KEY CHECK (target_ref ~ '^[0-9a-f]{32}$'),
    source_submission_id uuid NOT NULL UNIQUE,
    challenge_id bigint NOT NULL REFERENCES public.challenges(id),
    version integer NOT NULL,
    map_code text NOT NULL,
    climate text NOT NULL,
    time_ms integer NOT NULL CHECK (time_ms > 0),
    expires_at timestamptz NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
  );
  ALTER TABLE public.friend_targets ENABLE ROW LEVEL SECURITY;
  REVOKE ALL ON TABLE public.friend_targets FROM PUBLIC, anon, authenticated;
END
$migration$;

DO $migration$
BEGIN
  EXECUTE $sql$
    CREATE FUNCTION public.create_friend_target(p_best_id bigint, p_challenge_id bigint)
    RETURNS json LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $body$
    DECLARE src record; result record;
    BEGIN
      -- 榜单行 ID 可公开；不能把它或游客标识当作成绩持有者认证。
      SELECT s.submission_id, s.time_ms, c.id AS challenge_id, c.version,
             c.map_code, c.climate, c.end_at
      INTO src
      FROM public.daily_best b
      JOIN public.submissions s ON s.submission_id=b.source_submission_id
        AND s.challenge_id=b.challenge_id AND s.player_key=b.player_key
        AND s.time_ms=b.time_ms AND s.status='accepted'
      JOIN public.challenges c ON c.id=b.challenge_id AND c.map_code=s.map_code
      WHERE b.id=p_best_id AND c.id=p_challenge_id AND c.version=1
        AND now() >= c.start_at AND now() < c.end_at;
      IF NOT FOUND THEN RETURN json_build_object('valid',false,'reason','TARGET_UNAVAILABLE'); END IF;
      INSERT INTO public.friend_targets(target_ref,source_submission_id,challenge_id,version,map_code,climate,time_ms,expires_at)
      VALUES (replace(gen_random_uuid()::text,'-',''),src.submission_id,src.challenge_id,src.version,src.map_code,src.climate,src.time_ms,src.end_at)
      ON CONFLICT (source_submission_id) DO NOTHING;
      SELECT t.* INTO result FROM public.friend_targets t WHERE t.source_submission_id=src.submission_id;
      IF NOT FOUND OR now() >= result.expires_at THEN RETURN json_build_object('valid',false,'reason','TARGET_UNAVAILABLE'); END IF;
      RETURN json_build_object('valid',true,'ref',result.target_ref,'challenge_id',result.challenge_id,
        'version',result.version,'map_code',result.map_code,'climate',result.climate,
        'time_ms',result.time_ms,'expires_at',result.expires_at);
    END
    $body$
  $sql$;
  REVOKE ALL ON FUNCTION public.create_friend_target(bigint,bigint) FROM PUBLIC;
  GRANT EXECUTE ON FUNCTION public.create_friend_target(bigint,bigint) TO anon, authenticated;
END
$migration$;

DO $migration$
BEGIN
  EXECUTE $sql$
    CREATE FUNCTION public.get_friend_target(p_target_ref text)
    RETURNS json LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $body$
    DECLARE result record;
    BEGIN
      IF p_target_ref IS NULL OR p_target_ref !~ '^[0-9a-f]{32}$' THEN
        RETURN json_build_object('valid',false,'reason','TARGET_UNAVAILABLE');
      END IF;
      SELECT t.target_ref,t.challenge_id,t.version,t.map_code,t.climate,t.time_ms,t.expires_at
      INTO result FROM public.friend_targets t
      JOIN public.challenges c ON c.id=t.challenge_id AND c.version=t.version
        AND c.map_code=t.map_code AND c.climate=t.climate
      JOIN public.submissions s ON s.submission_id=t.source_submission_id
        AND s.status='accepted' AND s.challenge_id=t.challenge_id
        AND s.map_code=t.map_code AND s.time_ms=t.time_ms
      WHERE t.target_ref=p_target_ref AND now() >= c.start_at AND now() < c.end_at
        AND now() < t.expires_at AND t.version=1;
      IF NOT FOUND THEN RETURN json_build_object('valid',false,'reason','TARGET_UNAVAILABLE'); END IF;
      RETURN json_build_object('valid',true,'ref',result.target_ref,'challenge_id',result.challenge_id,
        'version',result.version,'map_code',result.map_code,'climate',result.climate,
        'time_ms',result.time_ms,'expires_at',result.expires_at);
    END
    $body$
  $sql$;
  REVOKE ALL ON FUNCTION public.get_friend_target(text) FROM PUBLIC;
  GRANT EXECUTE ON FUNCTION public.get_friend_target(text) TO anon, authenticated;
END
$migration$;
