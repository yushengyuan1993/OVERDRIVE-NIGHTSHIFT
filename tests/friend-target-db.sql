-- 只用于已经部署 009 的隔离测试数据库；禁止在生产执行。
-- 单个 DO 语句内通过子事务回滚全部合成数据，兼容单语句工具。
DO $test$
DECLARE
  cid bigint; bid bigint; ok_id uuid:=gen_random_uuid(); newer_id uuid:=gen_random_uuid();
  rejected_id uuid:=gen_random_uuid(); a json; b json; r json; ref text;
BEGIN
  BEGIN
    INSERT INTO public.challenges(challenge_date,version,map_code,climate,difficulty,start_at,end_at)
      VALUES (DATE '2098-07-19',1,'R1-0000001','clear',1,now()-interval '1 hour',now()+interval '1 hour') RETURNING id INTO cid;
    INSERT INTO public.submissions(challenge_id,player_key,submission_id,time_ms,map_code,samples,status)
      VALUES (cid,'TEST_ONLY_PLAYER_KEY',ok_id,50000,'R1-0000001','[]'::jsonb,'accepted'),
             (cid,'TEST_ONLY_PLAYER_KEY',newer_id,45000,'R1-0000001','[]'::jsonb,'accepted'),
             (cid,'TEST_ONLY_REJECTED',rejected_id,40000,'R1-0000001','[]'::jsonb,'rejected');
    INSERT INTO public.daily_best(challenge_id,player_key,time_ms,source_submission_id)
      VALUES (cid,'TEST_ONLY_PLAYER_KEY',50000,ok_id) RETURNING id INTO bid;
    a:=public.create_friend_target(bid,cid);b:=public.create_friend_target(bid,cid);ref:=a->>'ref';
    IF (a->>'valid')::boolean IS NOT TRUE OR ref IS NULL OR ref<>b->>'ref' OR (a->>'time_ms')::int<>50000
      THEN RAISE EXCEPTION 'create/retry mismatch'; END IF;
    IF a::text ~ 'player_key|submission_id|token|samples' THEN RAISE EXCEPTION 'private field returned'; END IF;
    UPDATE public.daily_best SET time_ms=45000,source_submission_id=newer_id WHERE id=bid;
    r:=public.get_friend_target(ref);
    IF (r->>'valid')::boolean IS NOT TRUE OR (r->>'time_ms')::int<>50000 THEN RAISE EXCEPTION 'target not frozen'; END IF;
    UPDATE public.daily_best SET time_ms=40000,source_submission_id=rejected_id WHERE id=bid;
    r:=public.create_friend_target(bid,cid);
    IF (r->>'valid')::boolean IS DISTINCT FROM false THEN RAISE EXCEPTION 'rejected source accepted'; END IF;
    UPDATE public.friend_targets SET expires_at=now()-interval '1 second' WHERE target_ref=ref;
    r:=public.get_friend_target(ref);
    IF (r->>'valid')::boolean IS DISTINCT FROM false THEN RAISE EXCEPTION 'expired target accepted'; END IF;
    r:=public.get_friend_target('not-a-reference');
    IF (r->>'valid')::boolean IS DISTINCT FROM false THEN RAISE EXCEPTION 'invalid ref accepted'; END IF;
    RAISE EXCEPTION USING ERRCODE='P0002',MESSAGE='ROLLBACK_TEST_FIXTURES';
  EXCEPTION WHEN SQLSTATE 'P0002' THEN
    IF SQLERRM <> 'ROLLBACK_TEST_FIXTURES' THEN RAISE; END IF; -- 仅吞掉主动回滚信号。
  END;
END
$test$;
