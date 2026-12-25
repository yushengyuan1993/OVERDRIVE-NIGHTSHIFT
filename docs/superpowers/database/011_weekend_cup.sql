-- 011 周末杯只读汇总。尚未线上执行；每个 DO 块为平台可逐条执行的原子语句。
-- 内部函数只对 owner 可执行：传入时间仅用于隔离验证，客户端不可伪造赛事时钟。
DO $migration$
BEGIN
 EXECUTE $sql$
 CREATE FUNCTION public.weekend_cup_snapshot(p_at timestamptz,p_player_key text)
 RETURNS jsonb LANGUAGE sql STABLE SET search_path=pg_catalog,public AS $body$
 WITH local_clock AS (
   SELECT (p_at AT TIME ZONE 'Asia/Shanghai')::date AS today
 ), week AS (
   SELECT today-((extract(isodow FROM today)::integer+2)%7) AS friday FROM local_clock
 ), expected AS (
   SELECT w.friday,n,(w.friday+n)::date AS day FROM week w CROSS JOIN generate_series(0,2) n
 ), configured AS (
   SELECT e.friday,e.n,e.day,c.id,c.map_code,c.climate,c.start_at,c.end_at,
     CASE WHEN c.id IS NULL THEN 'missing'
       WHEN c.start_at<>(e.day::timestamp AT TIME ZONE 'Asia/Shanghai')
         OR c.end_at<>((e.day+1)::timestamp AT TIME ZONE 'Asia/Shanghai') THEN 'invalid'
       WHEN p_at<c.start_at THEN 'scheduled'
       WHEN p_at<c.end_at THEN 'ongoing'
       WHEN p_at<=c.end_at+interval '600 seconds' THEN 'grace'
       ELSE 'complete' END AS state
   FROM expected e LEFT JOIN public.challenges c ON c.challenge_date=e.day AND c.version=1
 ), stage_ranks AS (
   SELECT c.n,b.player_key,b.time_ms,
     rank() OVER(PARTITION BY c.n ORDER BY b.time_ms ASC) AS stage_rank
   FROM configured c JOIN public.daily_best b ON b.challenge_id=c.id
   WHERE c.state IN ('ongoing','grace','complete') AND b.time_ms>0
 ), scored AS (
   SELECT n,player_key,time_ms,stage_rank,
     CASE stage_rank WHEN 1 THEN 10 WHEN 2 THEN 8 WHEN 3 THEN 6 WHEN 4 THEN 5 WHEN 5 THEN 4 WHEN 6 THEN 3 ELSE 1 END AS points
   FROM stage_ranks
 ), totals AS (
   SELECT player_key,sum(points)::integer AS points,count(*)::integer AS completed,sum(time_ms)::bigint AS total_time_ms,
     jsonb_agg(jsonb_build_object('stage',n+1,'points',points,'time_ms',time_ms,'rank',stage_rank) ORDER BY n) AS results
   FROM scored GROUP BY player_key
 ), ranked AS (
   SELECT *,rank() OVER(ORDER BY points DESC,completed DESC,total_time_ms ASC) AS overall_rank FROM totals
 ), presentation AS (
   SELECT player_key,overall_rank,points,completed,total_time_ms,results,
     upper(substr(md5(player_key),1,8)) AS tag,(player_key=p_player_key) IS TRUE AS is_me
   FROM ranked
 ), top_rows AS (
   SELECT * FROM presentation ORDER BY overall_rank,tag,player_key LIMIT 10
 )
 SELECT jsonb_build_object(
   'week_start',(SELECT friday::text FROM week),
   'status',CASE WHEN EXISTS(SELECT 1 FROM configured WHERE state IN ('missing','invalid')) THEN 'incomplete'
     WHEN (SELECT bool_and(state='complete') FROM configured) THEN 'finished'
     WHEN (SELECT state='grace' FROM configured WHERE n=2) THEN 'grace' ELSE 'in_progress' END,
   'stages',(SELECT jsonb_agg(jsonb_build_object('stage',n+1,'date',day::text,'status',state,'challenge_id',id,'map_code',map_code,'climate',climate) ORDER BY n) FROM configured),
   'leaderboard',coalesce((SELECT jsonb_agg(jsonb_build_object('rank',overall_rank,'tag',tag,'points',points,'completed',completed,'total_time_ms',total_time_ms,'results',results,'is_me',is_me) ORDER BY overall_rank,tag,player_key) FROM top_rows),'[]'::jsonb),
   'mine',(SELECT jsonb_build_object('rank',overall_rank,'points',points,'completed',completed,'total_time_ms',total_time_ms,'results',results) FROM presentation WHERE player_key=p_player_key LIMIT 1)
 );
 $body$
 $sql$;
 REVOKE ALL ON FUNCTION public.weekend_cup_snapshot(timestamptz,text) FROM PUBLIC,anon,authenticated;
END
$migration$;

DO $migration$
BEGIN
 EXECUTE $sql$
 CREATE FUNCTION public.get_weekend_cup(p_player_key text DEFAULT NULL)
 RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $body$
  SELECT public.weekend_cup_snapshot(now(),CASE WHEN p_player_key ~ '^[A-Za-z0-9_-]{16,64}$' THEN p_player_key ELSE NULL END);
 $body$
 $sql$;
 REVOKE ALL ON FUNCTION public.get_weekend_cup(text) FROM PUBLIC;
 GRANT EXECUTE ON FUNCTION public.get_weekend_cup(text) TO anon,authenticated;
END
$migration$;
