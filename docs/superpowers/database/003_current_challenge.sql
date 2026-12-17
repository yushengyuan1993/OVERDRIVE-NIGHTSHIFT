-- 超限环线 · 每日挑战：服务端权威时间 RPC
-- 依据：代码审查建议 #9（服务端时间与跨日）
-- 高风险：SECURITY DEFINER 绕过 RLS，创建/切换需用户明确确认后执行。
--
-- 【状态 2026-12-17】新增函数，云端尚未部署。客户端已内置兼容：
--   调用失败或返回空时回退到按设备日期查询，线上旧版本不会中断。
--   因此本函数可独立部署，不要求同时切换 002_rpc_functions.sql。
--
-- 作用：由服务端 now() 判定当前有效的挑战窗口，消除客户端设备时钟导致的跨日偏差。
-- 返回：当前窗口内 version=1 的挑战对象（含 id/version/map_code/climate/difficulty/
--       start_at/end_at）；无有效挑战时返回 JSON null。
-- 客户端：cloud.database.rpc('current_challenge')，data 为该对象或 null。

CREATE OR REPLACE FUNCTION current_challenge()
RETURNS JSON
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  c RECORD;
BEGIN
  -- 服务端时钟为准；仅返回当前有效窗口、受支持规则版本的挑战。
  SELECT id, version, map_code, climate, difficulty, start_at, end_at
    INTO c
    FROM challenges
   WHERE version = 1
     AND now() >= start_at
     AND now() <= end_at
   ORDER BY id DESC
   LIMIT 1;

  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  RETURN json_build_object(
    'id', c.id,
    'version', c.version,
    'map_code', c.map_code,
    'climate', c.climate,
    'difficulty', c.difficulty,
    'start_at', c.start_at,
    'end_at', c.end_at
  );
END;
$$;
REVOKE EXECUTE ON FUNCTION current_challenge() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION current_challenge() TO authenticated, anon;
