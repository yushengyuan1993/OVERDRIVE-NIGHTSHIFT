-- 超限环线 · 每日挑战与排行榜：建表与 RLS
-- 设计：../specs/2026-12-17-overdrive-server-design.md
-- 约定：主键 BIGINT IDENTITY；时间 TIMESTAMPTZ DEFAULT now()；所有表启用 RLS；
--       先 GRANT 到 authenticated, anon 再建策略；每条语句单独执行。
-- 注意：本文件为可重建资产记录，执行时用 db_exec_sql 逐条提交，勿整体粘贴。

-- 1. challenges：每日挑战配置，由管理员 migrate 写入，客户端只读且不可原地修改
CREATE TABLE challenges (
  id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  challenge_date DATE NOT NULL,
  version       INTEGER NOT NULL,
  map_code      TEXT NOT NULL,
  climate       TEXT NOT NULL,
  difficulty    INTEGER NOT NULL,
  start_at      TIMESTAMPTZ NOT NULL,
  end_at        TIMESTAMPTZ NOT NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT challenges_date_version_key UNIQUE (challenge_date, version)
);
COMMENT ON TABLE challenges IS '每日挑战配置；按北京时间自然日发布，规则不可原地修改';

-- 2. entries：一次性参赛凭证，同玩家同日唯一；仅经 RPC 写入
CREATE TABLE entries (
  id           BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  challenge_id BIGINT NOT NULL REFERENCES challenges(id),
  player_key   TEXT NOT NULL,
  token        TEXT NOT NULL,
  issued_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  consumed_at  TIMESTAMPTZ,
  CONSTRAINT entries_token_key UNIQUE (token)
);
COMMENT ON TABLE entries IS '参赛凭证；同挑战同游客可持多张（每次尝试领一张），token 唯一';
CREATE INDEX entries_player ON entries (challenge_id, player_key);

-- 3. submissions：完赛提交，submission_id 幂等；仅经 RPC 写入
CREATE TABLE submissions (
  id             BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  challenge_id   BIGINT NOT NULL REFERENCES challenges(id),
  player_key     TEXT NOT NULL,
  submission_id  UUID NOT NULL,
  time_ms        INTEGER NOT NULL,
  map_code       TEXT NOT NULL,
  samples        JSONB NOT NULL,
  received_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  status         TEXT NOT NULL DEFAULT 'accepted',
  reject_reason  TEXT,
  CONSTRAINT submissions_id_key UNIQUE (submission_id)
);
COMMENT ON TABLE submissions IS '完赛提交；幂等、异常记为 rejected 且不入榜';
CREATE INDEX submissions_board ON submissions (challenge_id, time_ms);

-- 4. daily_best：每日每游客最佳成绩，公开只读；仅经 RPC 写入
CREATE TABLE daily_best (
  id                  BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  challenge_id        BIGINT NOT NULL REFERENCES challenges(id),
  player_key          TEXT NOT NULL,
  time_ms             INTEGER NOT NULL,
  source_submission_id UUID,
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT daily_best_challenge_player_key UNIQUE (challenge_id, player_key)
);
COMMENT ON TABLE daily_best IS '每日每游客最短有效用时；公开排行榜数据源';
CREATE INDEX daily_best_board ON daily_best (challenge_id, time_ms, updated_at);

-- ===== RLS：挑战表公开只读 =====
ALTER TABLE challenges ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON TABLE public.challenges TO authenticated, anon;
DROP POLICY IF EXISTS challenges_read_all ON challenges;
CREATE POLICY challenges_read_all ON challenges FOR SELECT TO authenticated, anon USING (true);

-- ===== RLS：凭证表不向客户端开放，仅 RPC 经 SECURITY DEFINER 写入 =====
ALTER TABLE entries ENABLE ROW LEVEL SECURITY;
-- 不 GRANT 任何权限给 anon/authenticated：客户端无法直接读写。

-- ===== RLS：提交表不向客户端开放，仅 RPC 经 SECURITY DEFINER 写入 =====
ALTER TABLE submissions ENABLE ROW LEVEL SECURITY;
-- 不 GRANT 任何权限给 anon/authenticated。

-- ===== RLS：每日最佳公开只读 =====
ALTER TABLE daily_best ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON TABLE public.daily_best TO authenticated, anon;
DROP POLICY IF EXISTS daily_best_read_all ON daily_best;
CREATE POLICY daily_best_read_all ON daily_best FOR SELECT TO authenticated, anon USING (true);
