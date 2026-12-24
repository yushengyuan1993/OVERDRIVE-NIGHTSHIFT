# 好友目标首期：云端只读能力核对

时间：2026-12-24 20:45–20:50（GMT+8）。依据 [好友目标首期计划](../plans/2026-12-24-friend-target-first-phase.md)。
应用：`wbapp_pq3cvTrWXlXG5n1SZoB8z1`（超限环线 NIGHTSHIFT），数据库 `postgres-8ivzd4tg`，PostgreSQL 17.11。
**本轮严格只读**：仅调用 `db_list_tables`、`db_describe_table`、`db_list_rls` 与 `db_exec_sql(mode=read)`；未创建/修改/删除任何云端对象或真实玩家行，未导出真实玩家数据、令牌或轨迹，未进行长时间浏览器回归、构建、提交、推送或部署。

## 0. 结论摘要

- **无硬性技术阻塞**：当前角色与 PostgreSQL 17 支持建表、唯一约束、RLS、`SECURITY DEFINER` RPC；现有 SDK 的 `cloud.database.rpc(name, params)` 可直接调用新增 RPC。
- **主要边界/风险**：
  1. `daily_best.source_submission_id` 在真实成功路径中由 `submit_result` 与 `submissions` 同一事务写入，当前线上 8 行 `daily_best` 全部非空且指向 status=`accepted` 的提交；但**列可空、无 FK/唯一约束**，数据库不强制关联，旧数据或未来手工清理 `submissions` 可能出现空值或断链。
  2. `submissions`/`daily_best` 只有游客 `player_key`，与 `game_account.uid` 无映射；服务端**不能证明分享者拥有该成绩或游戏账号归属**，界面必须按计划标注为「分享榜单目标」，不得声称「某账号的已认证成绩」。
  3. 线上 `entries`/`submissions` 的表级 ACL 与仓库 `001_tables_and_rls.sql` 不一致（实际给了 `anon=r`、`authenticated=arwdDxtm`），虽然 RLS 已启用且无策略、客户端默认拒绝，但纵深防御口径需后续加固。
  4. 平台容量上限、速率限制、官方整库备份/时点恢复与自动清理能力**未核实**；仅 `plpgsql` 扩展，无 `pg_cron`、常驻 worker。90 天保留是设计值，未落地自动清理。

## 1. 线上结构与仓库 SQL 差异

### 1.1 表结构（列/主键/外键/索引）

`challenges`、`submissions`、`daily_best`、`entries` 的列名、类型、可空性、默认值与主键均与 `docs/superpowers/database/001_tables_and_rls.sql` **逐项一致**。

| 表 | 主键 | 唯一约束 / 索引 | 外键 | 与仓库差异 |
|---|---|---|---|---|
| `challenges` | `id` bigint | `challenges_date_version_key UNIQUE(challenge_date, version)`；`challenges_pkey` | 无 | 无；线上表注释为空（仓库有 `COMMENT ON TABLE`） |
| `entries` | `id` bigint | `entries_token_key UNIQUE(token)`；`entries_player (challenge_id, player_key)` | `challenge_id → challenges(id)` | 无 |
| `submissions` | `id` bigint | `submissions_id_key UNIQUE(submission_id)`；`submissions_board (challenge_id, time_ms)` | `challenge_id → challenges(id)` | 无；`samples jsonb` NOT NULL，`status text NOT NULL DEFAULT 'accepted'`，`reject_reason text` 可空 |
| `daily_best` | `id` bigint | `daily_best_challenge_player_key UNIQUE(challenge_id, player_key)`；`daily_best_board (challenge_id, time_ms, updated_at)` | `challenge_id → challenges(id)` | 无；**`source_submission_id uuid` 可空且无外键、无唯一约束**（与仓库设计一致：逻辑引用，由 RPC 保证） |

`pg_class` 显示四张表 `relrowsecurity=true`、`relforcerowsecurity=false`，owner 均为 `cloudbase_postgres_postgres_8ivzd4tg`。
注意：`db_describe_table` 返回 `RLSOn=false`，与 `db_list_tables` 和 `pg_class.relrowsecurity=true` 不一致；以 `pg_class` 为准，此为工具字段口径差异。

### 1.2 RLS 与 ACL（关键差异）

`pg_policies` 实际仅 4 条策略，均对 `anon, authenticated` 生效：

| 表 | 策略 | 命令 | 条件 |
|---|---|---|---|
| `challenges` | `challenges_read_all` | SELECT | `true` |
| `daily_best` | `daily_best_read_all` | SELECT | `true` |
| `leaderboard` | `leaderboard_read_all` / `leaderboard_insert` | SELECT / INSERT | `true` / `true` |

`entries` 与 `submissions` **无 RLS 策略**（RLS 已开启 → 客户端默认拒绝），但表级 ACL 实际为：
`anon=r/...`、`authenticated=arwdDxtm/...`、`service_role=arwdDxtm/...`、`owner=arwdDxtm/...`。
四张表 ACL 相同，仓库 `001_tables_and_rls.sql` 中「`entries`/`submissions` 不 GRANT 任何权限给 anon/authenticated」的表述与线上不一致。当前无策略兜底，客户端不可直接读写，但建议后续在明确授权下收回 `entries`/`submissions` 的 `anon`/`authenticated` 表级权限以对齐资产记录。

### 1.3 RPC 签名、返回字段与权限

四个 RPC 均为 `SECURITY DEFINER`、`SET search_path=public`、owner=`cloudbase_postgres_postgres_8ivzd4tg`，ACL 为 `anon=X | authenticated=X | service_role=X | owner=X`（均允许匿名与登录调用）。

| 函数 | 签名 | 返回字段 | 与仓库差异 |
|---|---|---|---|
| `current_challenge()` | `()` | JSON：`id, version, map_code, climate, difficulty, start_at, end_at`；无有效窗口返回 JSON `null` | 与 `003_current_challenge.sql` 一致；只读调用实测返回 `id=10, version=1, map_code=R1-000LFVP, climate=clear, difficulty=1, start_at=2026-12-24T00:00:00+08:00, end_at=2026-12-25T00:00:00+08:00` |
| `submit_result` | `(p_submission_id uuid, p_token text, p_challenge_id bigint, p_player_key text, p_time_ms integer, p_map_code text, p_samples jsonb)` | JSON：`{status, rank}`；rejected 时 `rank=null` | 与 `002_rpc_functions.sql` 签名/返回一致；部署函数体含 `FOR UPDATE`、锁后复查、幂等 `ON CONFLICT (submission_id) DO NOTHING`、`RULE_VERSION_MISMATCH`、`SUBMISSION_ID_CONFLICT`、`600 seconds` 宽限、`LEAST(daily_best.time_ms, EXCLUDED.time_ms)` 与 `source_submission_id` 写入。规范化函数体长度 5411 字符，与仓库 `deploy/submit_result_20261217_lock_recheck.sql`（5601 字符）不逐字符一致，差异来源未核实；**本轮未调用写类 RPC** |
| `my_rank` | `(p_challenge_id bigint, p_player_key text)` | JSON：`{rank, total, best_ms}`；未上榜 `rank`/`best_ms` 为 `null` | 与 `002_rpc_functions.sql` 一致；合成不存在键实测 `{"best_ms":null,"rank":null,"total":0}` |
| `claim_entry` | `(p_challenge_id bigint, p_player_key text)` | JSON：`{token, issued_at, expires_at}` | 与 `002_rpc_functions.sql` 一致；本轮未调用 |

客户端 `overdrive.html` 已使用 `WorkBuddyCloud.createWorkBuddyCloud({endpoint, oauthRelayBaseUrl, publishableKey})` 与 `cloud.database.rpc(name, params)`（如 `submit_result`/`current_challenge`/`my_rank`/`claim_entry`），因此新增 RPC 无需引入新 SDK 形态，匿名与登录态均可调用。

## 2. 已接受成绩与 `daily_best.source_submission_id` 的关联可靠性

**写入路径（可靠）**：`submit_result` 在单事务内先 `INSERT INTO submissions(... status, reject_reason)`，再在 `v_status='accepted'` 时 `INSERT INTO daily_best (..., source_submission_id) VALUES (..., p_submission_id) ON CONFLICT (challenge_id, player_key) DO UPDATE ... WHERE EXCLUDED.time_ms < daily_best.time_ms`。因此当前 RPC 写入的 `daily_best` 行，其 `source_submission_id` 稳定指向同一挑战、同一 `player_key`、同一 `time_ms` 的 accepted 提交；刷新个人最佳时才替换为新提交 ID。

**数据库约束（不可靠）**：`source_submission_id` 可空、无外键、无唯一约束；`submissions` 与 `daily_best` 均有 `challenge_id → challenges(id)` 外键，但两表之间无引用完整性保证。

**线上只读聚合核对（仅计数，无明细导出）**：
- `challenges` 21 行；`submissions` 14 行（accepted 14、rejected 0）；`daily_best` 8 行。
- `daily_best` 中 `source_submission_id IS NULL`：0；指向不存在 `submissions` 行：0；指向非 accepted：0；`challenge_id`/`player_key`/`time_ms` 与源提交不一致：0；重复 `source_submission_id`：0。
- 数据量很小（且早期记录显示线上曾无真实玩家成绩），不能据此推定未来真实数据永远完整。

**旧数据风险**：仓库 `001_tables_and_rls.sql` 自初始提交 `b89252a` 已包含该列，所有留档的 `submit_result` 历史版本均写入 `source_submission_id`，未见「早期版本不写该列」的证据；但手工导入、CSV 恢复、清空 `submissions` 而保留 `daily_best`、或直接改表均可能造成空值或断链。因此**好友目标创建接口必须直接以 `submissions.status='accepted'` 为权威来源并复核 `challenges`，不能无条件信任 `daily_best.source_submission_id`**；若引用 `daily_best`，必须先验证其关联行存在且 accepted。

## 3. 角色、SDK 与平台能力边界

| 项 | 核对结果 | 证据/口径 |
|---|---|---|
| 当前数据库角色 | `cloudbase_postgres_postgres_8ivzd4tg`；非 superuser，`rolbypassrls=true`、`rolcanlogin=true`、`rolcreatedb=false`、`rolcreaterole=false` | `pg_roles` |
| 建表/索引/策略 | `has_schema_privilege(current_user,'public','CREATE')=true`、`USAGE=true`、`has_database_privilege(...,'CREATE')=true`；拥有四张表与现有函数 | `pg_class`/`pg_proc` owner；`db_exec_sql(mode=migrate)` 走管理员角色绕过 RLS |
| `SECURITY DEFINER` RPC | 支持；已存在 20+ 个 definer 函数；`has_language_privilege(current_user,'plpgsql','USAGE')=true`；仅 `plpgsql` 扩展 | `pg_proc`/`pg_extension` |
| 唯一约束与事务 | PostgreSQL 17.11 支持 `UNIQUE`、`UNIQUE NULLS NOT DISTINCT`、部分唯一索引；`db_exec_sql` 单条语句，原子性需在单个 plpgsql 函数内实现，迁移需逐条提交 | `version()`；工具说明 |
| 匿名 SDK 执行权限 | 可通过 `REVOKE EXECUTE FROM PUBLIC; GRANT EXECUTE TO authenticated, anon;` 开放新 RPC；现有 4 个 RPC 均如此配置 | `pg_proc.proacl` |
| 当前库体量 | `pg_database_size=11,982,515 B`（约 11.4 MiB）；`submissions` 240 kB、`daily_best` 64 kB、`entries` 64 kB、`challenges` 48 kB、`cloud_save` 328 kB、`cloud_save_history` 280 kB；`max_connections=2048` | `pg_database_size`/`pg_total_relation_size`/`pg_settings` |
| 容量/配额上限 | **未核实**：现有文档明确「平台实际配额、计费规则、容量上限未核实」，本轮工具面无配额端点 | `capability-comparison.md`、`server-review.md`、`database-backup-recovery.md` |
| 保留期与自动清理 | **设计值 90 天，未落地自动清理**；无 `pg_cron`（仅 `plpgsql` 扩展）、无常驻 worker、无平台调度能力证据；过期目标必须读取时失效 | `overdrive-server-design.md` §12、`server-review.md` §10、`pg_extension` |
| 手动维护方式 | 已证实：`db_exec_sql(mode=write)` 带精确 `WHERE` 修数/删除；`mode=migrate` 建表改表；云服务面板逐表 CSV 导出/数据删除（CSV 非一致性整库备份） | 工具说明、`database-backup-recovery.md` §12 |
| 官方备份/时点恢复 | **未核实**：无 `pg_dump`/直连/官方备份恢复端点；逐表 CSV 不是整库备份 | `database-backup-recovery.md` §0/§10/§12 |
| 应用层限流 | **未落地**：PostgREST 无应用层限流；设计阈值（每游客每分钟 5 次提交、10 次领取）未实现 | `capability-comparison.md`、`server-review.md` §10 |

## 4. 阻塞项与前置约束

1. **身份归属不可证明（产品口径阻塞）**：`game_account(uid, account_no, username, ...)` 与 `game_session` 均无 `player_key` 列，`submissions`/`daily_best` 也无 `uid`。服务端无法把游客成绩认领到游戏账号；界面只能按计划显示「分享榜单目标」，不得宣称「某账号的已认证成绩」。
2. **关联非数据库强制**：`daily_best.source_submission_id` 可空无 FK；创建目标必须以 `submissions` accepted 行为权威并复核，不能仅凭 `daily_best` 存在即认为可分享。
3. **ACL 与资产记录偏差**：`entries`/`submissions` 表级 GRANT 过宽（目前由无策略 RLS 兜底），新增表必须严格 server-only，建议后续授权后收敛旧表 ACL。
4. **容量/保留/备份未知**：没有自动清理和已核实容量上限；不得宣称自动删除、完整备份或无限容量；到期目标在读取时失效，手动清理需带精确 `WHERE` 且经授权。

## 5. 适用于当前平台的最小接口建议（供 Codex 实施）

### 5.1 单表 + 白名单读取（最小对象数）

新建 `public.friend_targets`（admin `migrate`，逐条执行）：

```sql
CREATE TABLE friend_targets (
  target_ref           TEXT PRIMARY KEY,          -- 高熵公开引用，服务端生成，例如两段 gen_random_uuid() 去连字符
  source_submission_id UUID NOT NULL UNIQUE,      -- 幂等去重键；同一权威成绩只产生一个稳定目标
  challenge_id         BIGINT NOT NULL REFERENCES challenges(id),
  version              INTEGER NOT NULL,
  map_code             TEXT NOT NULL,
  climate              TEXT NOT NULL,
  time_ms              INTEGER NOT NULL,
  expires_at           TIMESTAMPTZ NOT NULL,      -- 冻结；不自动延长，不替换赛题
  created_at           TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE friend_targets ENABLE ROW LEVEL SECURITY;
-- server-only：不 GRANT 给 anon/authenticated，无策略；客户端仅经下列两个 SECURITY DEFINER RPC 访问
```

- 不把 `player_key`、账号、token、轨迹或可篡改时间写入目标表；公开字段仅 `target_ref, challenge_id, version, map_code, climate, time_ms, expires_at`。
- 可选外键 `FOREIGN KEY (source_submission_id) REFERENCES submissions(submission_id)`：若未来手工清理 `submissions`，需同步处理目标行；若不加 FK，必须在 `get_friend_target` 复核源提交 status=`accepted`，并在清理流程记录该逻辑依赖。
- 若希望限制单赛题单目标可加 `UNIQUE(challenge_id, ...)`，但不要用可伪造的 `player_key` 作唯一键；`UNIQUE(source_submission_id)` 已满足并发去重与抗重试。

### 5.2 两个 RPC（SECURITY DEFINER，返回 JSON 白名单）

1. `create_friend_target(p_source_submission_id UUID) RETURNS JSON`
   - 仅以服务端 `p_source_submission_id` 为输入；校验长度/格式。
   - 单事务内 `SELECT ... FROM submissions s JOIN challenges c ON c.id=s.challenge_id WHERE s.submission_id=p_source_submission_id AND s.status='accepted' AND c.version=1 AND now() <= c.end_at`（赛题仍在可参与时段；过期不再创建）。
   - 冻结 `challenge_id, version, map_code, climate, time_ms, expires_at`（例如 `LEAST(c.end_at, now() + interval '7 days')`，具体有效期由产品定），服务端生成高熵 `target_ref`。
   - `INSERT ... ON CONFLICT (source_submission_id) DO NOTHING` 后 `SELECT` 既有行返回，保证并发重试幂等且返回同一 `target_ref`；不返回 `player_key`。
   - `REVOKE EXECUTE ... FROM PUBLIC; GRANT EXECUTE ... TO authenticated, anon;`；`SET search_path = public`。

2. `get_friend_target(p_target_ref TEXT) RETURNS JSON`
   - 校验 `p_target_ref` 长度与字符集；`SELECT` 目标行并复核 `now() < expires_at`、`c.version=1`、`now() <= c.end_at`、源提交 `status='accepted'` 且字段一致。
   - 有效返回 `{valid:true, target_ref, challenge_id, version, map_code, climate, time_ms, start_at, end_at, expires_at}`；无效/过期/不存在统一返回 `{valid:false, reason:'TARGET_UNAVAILABLE'}`，不泄露内部行或是否存在差异。
   - 只读，可声明 `STABLE SECURITY DEFINER SET search_path = public`；不提供开赛资格或提交授权，客户端仍走 `current_challenge` + `claim_entry` + `submit_result`。

### 5.3 运维与清理口径

- 过期目标**读取时失效**，不依赖定时任务；手动清理仅按 `WHERE expires_at < now() - interval '<保留期>'` 精确删除，执行前需用户授权并记录影响行数。
- 不设基于未核实配额的容量承诺；客户端在 RPC 失败/目标不可用时降级为原赛题分享，不阻塞离线游玩。
- 测试与实施阶段不得导出真实玩家行/令牌/轨迹；不把 CSV 当作一致性整库备份。

## 6. 未执行项

- 未创建任何云端对象或执行写类 RPC；未验证新增 RPC 的实际并发压测、线上创建/读取往返与浏览器端到端流程（留待 Codex 实施与独立测试环境验证）。
- 未核实平台容量上限、速率限制、官方整库备份/时点恢复、网关访问日志保留期；实体手机、真实 GPU、真实云端写入本轮不涉及。
