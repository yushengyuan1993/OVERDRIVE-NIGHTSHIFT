# 每日挑战公开影子首期：云端只读核对与最小接口建议

时间：2026-12-24 22:09–22:24（GMT+8），约 15 分钟。
依据：[首期方案与云端核对](../plans/2026-12-24-public-ghost-preflight.md)。
范围：**仅只读核对线上结构、权限、函数定义、聚合计数与数值范围，并修改项目文档**；未读取或输出真实玩家轨迹、游客标识、会话或令牌；未执行线上写入、构建、提交、推送或部署。证据见 `docs/superpowers/evidence/public-ghost-preflight/readonly-check.json`。

## 0. 结论摘要

1. **现有线上数据链路与仓库语义一致，但没有玩家身份认证。** `submit_result`、`claim_entry`、`current_challenge`、`my_rank` 四个函数的主体规范化哈希与仓库 `002_rpc_functions.sql` / `003_current_challenge.sql` 逐字符一致；表结构/约束/索引与仓库 `001` 一致（但云端 `entries`/`submissions` 表级 ACL 比仓库宽，由无策略 RLS 兜底）。`player_key` 在公开榜单中可读，`claim_entry` 可对任意传入的 `player_key` 发凭证，`submit_result` 也只以 `player_key` + 一次性 `entry token` 识别成绩；**`player_key`、榜单 ID、entry token 均不能作为公开影子的拥有者或同意凭据**。
2. **可用的真实身份只有现有账号会话。** `game_account`/`game_session` 已存在且仅服务端可达，`resolve_session(p_token)` 会校验 `token_hash`、`revoked_at` 与 `expires_at` 后返回 `uid`。首期公开影子必须要求**登录账号会话**才能启用公开；未登录或旧客户端仍可正常提交普通成绩，但不会创建公开影子。
3. **现有 `submit_result` 的采样校验明显宽于 `validTrial()`。** 服务端只检查四元数组、number 类型、时间非递减、首末 2 秒容差与 64 KB 上限；不检查整数、横向/转向/偏航范围、严格递增、首点 0、末点精确等于成绩时间，也不检查采样数是否匹配赛道长度。当前线上 14 条 accepted 样本的脱敏结构聚合恰好都满足这些严格条件，但这是当前样本的事实，**不是服务端保证**。公开影子的发布门槛与回放前校验必须显著更严格，并明确拒绝/降级而非修补轨迹。
4. **最小可行方案**：新增单表 `public_ghosts`（server-only、RLS 无策略、无 `anon`/`authenticated` 表权限）+ 三个新 RPC：`submit_result_with_ghost`（在同一事务中完成原有提交并仅在明确同意+有效登录会话+严格轨迹有效+新建成绩时创建影子）、`get_public_ghost`（公开白名单读取）、`revoke_public_ghost`（凭登录会话撤销、幂等）。**不改现有 `submit_result` 七参数签名与语义**，旧客户端与既有离线队列保持兼容；新客户端仅对逐次明确勾选的成绩走新链路。
5. **平台能力边界未变**：WorkBuddy 官方文档未公布 PostgreSQL/PostgREST RPC 请求/响应体字节上限、数据库或本应用剩余容量/资源点；仅 `plpgsql` 扩展，无 `pg_cron`/常驻清理/官方整库备份证据。现有数据库约 12,048,051 字节（11 MB）；影子表建议只存元数据、按 `source_submission_id` 关联既有 `submissions.samples`，不复制 15–20 KB 轨迹；每成绩最多 1 个影子、读取时校验到期与撤销、不承诺自动删除。
6. **隔离验证可行但需补齐 PG 17 工具**：本机已有 Playwright 1.66.0 + Chrome 与模拟 SDK 的隔离浏览器测试链；本机目前只安装了嵌入式 PostgreSQL 18.4，未安装 `postgres`/`psql`/`pg_dump`，npm 上有 `@embedded-postgres/darwin-x64@17.10.0-beta.17` 可在 `/tmp` 隔离环境安装；云端为 17.11，属于同主版本的小版本差异，需在验证记录中注明。

## 1. 线上结构、权限与函数事实（只读）

### 1.1 函数定义与仓库一致性

对 `pg_proc.prosrc` 去除空白后计算长度与 MD5，与仓库 SQL 函数体做字节级比对（未读取任何玩家数据）：

| 函数 | 线上签名 | 规范化长度 | 规范化 MD5 | 与仓库 |
|---|---|---|---|---|
| `submit_result` | `(p_submission_id uuid, p_token text, p_challenge_id bigint, p_player_key text, p_time_ms integer, p_map_code text, p_samples jsonb) RETURNS json` | 5411 | `18c0be64df7b4cdf763dae3cdd84bbb7` | 与 `002_rpc_functions.sql` **一致** |
| `claim_entry` | `(p_challenge_id bigint, p_player_key text) RETURNS json` | 661 | `095163fa33c3c397a5e4a6085ed1b8ac` | 与 `002_rpc_functions.sql` **一致** |
| `current_challenge` | `() RETURNS json` | 365 | `199e7458f174140765c5ab9f4062cead` | 与 `003_current_challenge.sql` **一致** |
| `my_rank` | `(p_challenge_id bigint, p_player_key text) RETURNS json` | 567 | `51b4862af3f89704f836db73b517ee2b` | 与 `002_rpc_functions.sql` **一致** |

四者均为 `SECURITY DEFINER`、owner `cloudbase_postgres_postgres_8ivzd4tg`、`search_path=public`，ACL 为 `anon=X / authenticated=X / service_role=X / owner=X`（`PUBLIC` 已撤销 EXECUTE）。此前记录中“线上函数长度与仓库文件长度不同”已查明为**函数外注释/换行排版差异**，不是逻辑差异。

### 1.2 表结构、约束、索引、RLS/ACL

- **列结构**：`challenges`、`entries`、`submissions`、`daily_best` 的列名、类型、非空与默认值与 `001_tables_and_rls.sql` 逐项一致；四张表均无业务触发器。
- **约束/索引差异**：无差异。
  - `submissions`：PK `id`、`UNIQUE(submission_id)`、FK `challenge_id→challenges(id)`、索引 `(challenge_id,time_ms)`；`samples jsonb NOT NULL`、`status text NOT NULL DEFAULT 'accepted'`、`reject_reason text`。
  - `daily_best`：PK `id`、`UNIQUE(challenge_id,player_key)`、FK `challenge_id→challenges(id)`、索引 `(challenge_id,time_ms,updated_at)`；`source_submission_id uuid` **可空、无 FK、无唯一约束**。
  - `entries`：PK `id`、`UNIQUE(token)`、FK `challenge_id→challenges(id)`、索引 `(challenge_id,player_key)`。
  - `challenges`：PK `id`、`UNIQUE(challenge_date,version)`；**没有 track length / sample_count / 采样步长等轨迹元数据**。
- **RLS**：四张表均开启 RLS（`relforcerowsecurity=false`），策略仅 4 条：`challenges_read_all`、`daily_best_read_all` 对 `anon,authenticated` 的 SELECT `USING(true)`，以及 `leaderboard` 的读写策略。`entries`/`submissions` 均无策略，客户端默认被拒。
- **ACL 差异**：云端 `challenges`/`entries`/`submissions`/`daily_best` 表 ACL 实际均为 `anon=r`、`authenticated=arwdDxtm`、`service_role=arwdDxtm`、owner；仓库 `001` 中 `entries`/`submissions` 未授予 `anon`/`authenticated`。客户端直接读写 `entries`/`submissions` 目前靠“RLS 无策略”兜底拒绝（`42501`），并非表级 ACL 拒绝；本轮不修改既有 ACL。`game_account`/`game_session` 表 ACL 仅 `service_role`/owner，RLS 无策略，仅账号 RPC 可访问。
- **现有账号/会话函数**：`resolve_session(p_token text) RETURNS uuid` 为 `STABLE SECURITY DEFINER`，`token_hash = token_hash(p_token)` 查找 `game_session`，并在 `revoked_at IS NOT NULL OR expires_at <= now()` 时返回 `null`，否则返回 `uid`；`session_revoke(p_token text)` 更新 `revoked_at`。新影子 RPC 可直接复用 `resolve_session`，不需要新扩展或新登录体系。

### 1.3 脱敏聚合数据（仅计数/范围，无行内容）

- `submissions`：14 行，`accepted=14`，非 accepted `0`；`time_ms` 24,791–31,622。
- `daily_best`：8 行，`source_submission_id` 非空 8、为空 0；与 accepted 提交的挑战/玩家/时间关联一致 8/8，断链 0。
- `entries`：20 行，已消耗 14、未消耗 6。
- 当前活动 v1 挑战 1 个（当时 id=10，`R1-000LFVP`，`clear`）；该活动挑战当时 `daily_best=0`。
- **`submissions.samples` 结构只读聚合（14 条）**：
  - 全部为 JSON 数组（14/14），JSON 文本长度 15,103–20,443 字节（均 ≤ 65,536），数组长度 737–887（4 种不同长度，对应不同地图）；
  - 全部四元数组且元素均为数值（14/14）；全部整数（14/14）；x/steer/yaw 全部在客户端界限内（14/14）；严格递增（14/14）；首点全部为 0（14/14）；末点全部精确等于 `time_ms`（14/14）。
  - **未验证**每条长度是否精确等于各自赛道的 `L/sampleStep+1`：`challenges` 没有 L/采样数元数据，且不读取真实轨迹内容来倒推。
  - 以上只说明现有样本在结构上兼容严格回放；服务端当前并不强制这些条件。

### 1.4 事务边界、状态与关键语义

- **`claim_entry`**：单条 PL/pgSQL 函数调用即一个事务；校验 `player_key` 格式（`^[A-Za-z0-9_-]{16,64}$`）、挑战存在且 `now()` 在 `[start_at, end_at]`（`v_now > end_at` 才拒绝，恰在 `end_at` 仍可领）；每次 `gen_random_uuid()` 两段拼接生成 64 位十六进制 token，插入 `entries` 后返回 `{token, issued_at, expires_at=issued_at+600s}`。**不检查账号会话，也不限制同一 `player_key` 领取次数/其他调用者冒用 `player_key`**。
- **`current_challenge`**：只读返回当前 `version=1` 且 `now() BETWEEN start_at AND end_at`（两端含）的最新一条，字段 `{id,version,map_code,climate,difficulty,start_at,end_at}`；否则 `null`。
- **`submit_result`**：单次调用单事务：
  1. 校验 `player_key` 格式；最先按 `submission_id` 查既有提交（幂等分支），若身份/内容（仅 `challenge_id/player_key/time_ms/map_code`，**不比较 `samples`**）不一致抛 `SUBMISSION_ID_CONFLICT`，一致则返回既有 `{status,rank}`（rejected 时 `rank=null`）。
  2. 查挑战、要求 `version=1`（否则 `RULE_VERSION_MISMATCH`）；按 `(challenge_id,player_key,token)` 查 `entries` 并 `FOR UPDATE`；锁后再次查询 `submissions` 做相同的幂等复查；再检查 `consumed_at IS NULL`、`now() <= issued_at+600s`、`now() <= c.end_at+600s`、`now() >= c.start_at`。
  3. 校验成绩与采样（见 §3），生成 `accepted` 或 `rejected` 状态后写入 `submissions`（`ON CONFLICT (submission_id) DO NOTHING`，冲突分支再做同一套幂等复查）；随后 `UPDATE entries SET consumed_at=now()`（无论 accepted/rejected 都消耗凭证）；仅 `accepted` 时按“更短才更新”写 `daily_best`（`ON CONFLICT (challenge_id,player_key) DO UPDATE SET time_ms=LEAST(...), source_submission_id=EXCLUDED..., updated_at=now() WHERE EXCLUDED.time_ms < daily_best.time_ms`）；返回 `{status,rank}`。
  4. **边界**：`claim_entry` 在 `now() > end_at` 拒绝，`current_challenge` 用 `now() <= end_at`，`submit_result` 允许到 `end_at+600s`；存在 600 秒宽限期。
  5. **幂等分支的样本缺口**：相同 `submission_id` + 相同元数据但不同 `samples` 的重试会直接拿到首次结果，不校验也不替换样本；公开影子若只依赖既有重复分支，必须从已存 `submissions.samples` 读取并校验，不能使用重试请求里新传入的样本。

## 2. 现有客户端提交、离线队列与兼容性

- `validTrial()`（客户端本机影子）：要求 `time>0`、`samples` 为数组且长度**精确等于 `L/sampleStep+1`**（`sampleStep=3`）、每行四元且全部 `Number.isInteger`、首行 `row[0]===0`、之后时间**严格递增**、`abs(x)<=850`、`abs(steer)<=100`、`abs(yaw)<=630`、末行 `row[0]===Math.round(time*1000)`。不满足的记录不成为本机有效最佳/影子。
- `sampleTrial()`：每 3 米记录 `[ms, x*100, steer*100, yaw*1000]` 的整数采样；最后一点为终点。
- 每日提交：`timeTrialResult()` 在完赛时把 `{mapCode,timeMs:Math.round(hero.finish*1000),samples:trace.map(r=>r.slice())}` 传给回调；`onFinish()` 立即组装 `{...entry, time_ms, map_code, samples, created_at}` 写入 `nightshift-daily-queue-v1`（上限 10、TTL 7 天，按 `submission_id` 去重），立即尝试提交，成功后出队；网络层错误保留队列（`online` 事件与 `#dailyRetry` 触发 `flushQueue()`）；`fatalSubmitError()` 中的业务/凭证错误出队并提示重赛。队列可能因 localStorage 不可用/满/过期而丢失，不能承诺可靠送达。
- 旧客户端：只调用现有七参数 `submit_result`，不会携带公开意图；**必须保证旧客户端继续完全可用且绝不自动创建公开影子**。新字段只能作为可选扩展，不能让旧函数签名或返回语义发生破坏性变化。
- 结论：**不要给现有 `submit_result` 直接加参数或用新语义替换**。保留原函数作为无公开影子的旧路径；新增独立 RPC 与客户端分支，旧客户端/旧队列记录（无公开字段）一律走原路径。

## 3. 线上 `submit_result` 采样校验 vs 客户端 `validTrial()` / 影子回放要求

| 检查项 | 线上 `submit_result`（只读函数体） | 客户端 `validTrial()` | 公开影子要求 |
|---|---|---|---|
| `time_ms` | 非空、`1..600000` 整数 | `time>0` 有限数 | 整数毫秒 `1..600000` |
| `samples` 容器/字节 | JSON array、长度 `>=2`、`octet_length(text) <= 65536` | 数组，长度精确 `L/sampleStep+1` | 数组、≤65536 字节、长度 `2..2048`（若已知期望值则精确相等） |
| 每行结构 | 数组长度 4、四元素类型为 JSON `number` | 四元数组、四元素 `Number.isInteger` | 四元数组、四元素均为整数（`numeric=trunc`，不接受小数/指数歧义） |
| 时间范围/顺序 | `0 <= t <= 600000`；`t >= prev`（**允许相等**） | 首点 `0`，之后 `t > prev`（**严格递增**） | 首点 `0`、严格递增、末点精确等于 `time_ms` |
| 首末时间容差 | 首点 `<=2000`、末点与 `time_ms` 差 `<=2000` | 无容差：首点 0、末点精确 `Math.round(time*1000)` | 无容差；不修补/插值/截断 |
| 数值范围 | 不检查 x/steer/yaw | `|x|<=850`、`|steer|<=100`、`|yaw|<=630` | 同客户端界限，整数 |
| 赛道长度/采样步长 | 不检查，不存 L/采样数 | 精确 `L/sampleStep+1` | 客户端精确校验；服务端需元数据或只做结构与上限校验（见下） |
| 其他 | 不校验 `status` 枚举/CHECK；同 ID 重试不比较样本 | 仅本机最佳/影子路径 | 发布时严格校验；读取后客户端再次硬校验 |

**差距结论**：服务端当前会接受小数采样值、重复时间戳、首点非 0（≤2000）、末点与 `time_ms` 差至多 2 秒、x/steer/yaw 越界/非整数、长度不匹配赛道的轨迹；这些在公开影子回放前**必须**由发布门槛与客户端双重拦截。

### 3.1 建议的严格回放校验（`valid_public_ghost`，服务端与客户端共同口径）

在服务端发布门槛与客户端渲染前各执行一次（相同字段规则）：

1. `samples` 为数组；`octet_length(samples::text) <= 65536`；数组长度在 `2..2048` 内；若挑战元数据提供 `sample_count`，必须严格等于 `sample_count`（对应 `L/sampleStep+1`），否则服务端返回 `GHOST_SAMPLES_INVALID`、客户端拒绝显示。
2. 每行恰为 4 个 JSON 数值且都为整数（不接受小数、字符串、null）；时间 `t` 为 `0..600000` 毫秒整数；`x` 整数绝对值 `<=850`、`steer` 整数绝对值 `<=100`、`yaw` 整数绝对值 `<=630`。
3. 首行 `t=0`；后续每行 `t > 上一行 t`（严格递增）；末行 `t === time_ms`（精确相等，无 2 秒容差）；`time_ms` 为 1..600000 的整数。
4. 客户端额外校验：`samples.length === L/sampleStep+1`，其中 `L` 来自当前加载的赛道（活动每日 v1、`sampleStep=3`）；`time_ms` 与当前回复/显示口径一致；不得修改、补齐、裁剪或重采样任何行，任何一项不符即丢弃整个影子并显示不可用。
5. **服务端精确长度所需的元数据缺口**：线上 `challenges` 目前没有 `track_length_m`/`sample_count`，`submissions` 也没有 L；plpgsql 无法从 `map_code`/`climate` 推导客户端 JS 生成的实际赛道长度。若要求服务端也精确校验长度，需在后续迁移为未来赛题增加不可变 `sample_count`（或 `track_length_m`，由同一赛道生成器在发布赛题时写入；老赛题可为空且不允许发布公开影子），或者明确接受“服务端做结构与绝对上限+客户端做精确 L 硬拒绝”的分工。**建议采用前者**，否则服务端无法独立判定采样长度与赛道匹配。两条路都不需要新扩展、调度器、长连接或常驻服务。

### 3.2 异常与降级矩阵

| 场景 | 服务端行为 | 客户端行为 |
|---|---|---|
| 未登录/会话无效/会话过期 | 新 RPC 在**新建**公开影子时返回/抛出 `AUTH_REQUIRED`（不创建影子、不改变既有提交）；旧 `submit_result` 仍可完成普通成绩提交 | 不显示公开入口；若离线队列重试时登录失效，回退调用旧 `submit_result` 提交成绩并提示“影子未公开（需重新登录）”；不伪造公开 |
| 未明确同意（默认） | 不调用新 RPC 或 `p_publish_ghost=false`；不创建影子 | 旧路径原样提交；不使用 `player_key`/榜单/entry token 代替同意 |
| 成绩被现有规则拒绝（如时间越界/地图不符/凭证错误） | 与旧 `submit_result` 相同：`rejected` 记录、消耗凭证、`rank=null`；不创建影子 | 显示原有失败/重赛提示；不重试不可恢复错误 |
| 成绩 accepted 但轨迹不满足严格回放校验 | 可正常接收成绩（保持现有评分规则），不创建公开影子，响应 `ghost:null` + `ghost_reason='GHOST_SAMPLES_INVALID'`（不消耗额外重试；凭证按正常提交消耗） | 显示成绩结果，明确“影子未公开：轨迹不兼容”，不补造/修改采样；无需重试公开 |
| 提交在 `end_at` 后 600s 宽限期到达 | 成绩按现有规则可 accepted；若已过挑战结束时间，不创建影子（`GHOST_WINDOW_CLOSED`）或按明确 TTL 规则；建议首期拒绝创建避免生来过期 | 成绩可正常提交；提示影子不可公开；旧链接/其他功能不受影响 |
| 同一 `submission_id` 并发/重试（响应丢失） | 旧幂等分支返回首次 `status/rank`；新 RPC 仅对**本次新建且 accepted** 建影子；重复请求若已有同一 owner 的影子返回同一 `ghost_ref`，若已有但已撤销返回 `GHOST_REVOKED`，若事先无影子返回 `GHOST_NOT_CREATED`；`UNIQUE(source_submission_id)` 保证至多 1 条 | 固定 `submission_id` + 同一记录重试；仅 `publish_ghost` 为明确 true 时走新 RPC；网络错误保留队列；成功后出队；响应丢失后重试拿回同一 ref 或明确未公开，不重复创建/不意外公开 |
| 切换账号/退出后队列重试 | 服务端仅以当前有效会话 `uid` 授权；不会用 `player_key` 推断归属 | 队列记录保存同意时的 `account_no`（仅作非权威防错），当前账号不一致/无会话时回退旧 `submit_result`（成绩提交但不公开），避免把 A 的同意绑定到 B 的账号 |
| 打开无效/不存在/过期/已撤销/源成绩断链的影子链接 | `get_public_ghost` 统一返回 `{valid:false, reason:'GHOST_UNAVAILABLE'}`，不区分内部原因、不泄漏 owner/player_key/uid/submission_id | 面板显示不可用并允许关闭；不替换当前赛题、不自动领证/开赛；离线继续普通游玩 |
| 影子字段/赛道不匹配（challenge/version/map_code/climate/time_ms） | 服务端仅返回匹配且有效记录；不匹配源数据不返回 | 客户端再次核对与当前每日赛题完全一致；不匹配则不显示影子、不自动切换赛题 |
| 撤销 | `revoke_public_ghost` 校验有效会话 `uid` 与 `owner_uid`，仅更新本人影子 `revoked_at=COALESCE(revoked_at, now())`；非本人/不存在统一 `{revoked:false, reason:'GHOST_UNAVAILABLE'}`；重复调用成功幂等，不删除可审计行；撤销后公开读取立即不可用 | 登录态可撤销当前账号的影子；显示已撤销状态，继续重试安全；不承诺收回已下载/截图内容 |
| 旧客户端/旧链接 | 旧 `submit_result` 完全不变；`share`/`target` 旧链接不受影响；新 `?ghost=` 链接独立解析 | 旧客户端忽略新字段且不会调用新 RPC；新客户端解析旧队列记录时缺失公开字段按 `false` 处理；新客户端不依赖旧链接携带任何凭据 |

## 4. 推荐的最小接口（供 Codex 实现前决策）

> 以下是建议草案，**本任务未创建迁移、未修改产品代码、未执行任何 SQL 写入**。命名可按仓库风格微调，但签名与边界需保持等价。

### 4.1 新表 `public.public_ghosts`（仅服务端）

```sql
CREATE TABLE public.public_ghosts (
  ghost_ref            text PRIMARY KEY CHECK (ghost_ref ~ '^[0-9a-f]{32}$'),
  source_submission_id uuid NOT NULL UNIQUE REFERENCES public.submissions(submission_id),
  owner_uid            uuid NOT NULL REFERENCES public.game_account(uid),
  challenge_id         bigint NOT NULL REFERENCES public.challenges(id),
  version              integer NOT NULL CHECK (version = 1),
  map_code             text NOT NULL,
  climate              text NOT NULL,
  time_ms              integer NOT NULL CHECK (time_ms > 0),
  consent_version      smallint NOT NULL CHECK (consent_version = 1),
  expires_at           timestamptz NOT NULL,
  revoked_at           timestamptz,
  created_at           timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.public_ghosts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.public_ghosts FROM PUBLIC, anon, authenticated;
```

- **0 条 RLS 策略**，无 `anon`/`authenticated` 表级权限；仅经 RPC 访问（与 `friend_targets` 相同的 server-only 模式）。
- **不复制 `samples`**：读取时按 `source_submission_id` 关联 `submissions`，要求 `s.status='accepted'` 且 challenge/map/time 与影子一致；避免每个影子额外复制 15–20 KB 轨迹，也避免轨迹副本不同步。若未来清理 `submissions`，先处理引用影子（FK 默认 restrict；不自动删除）。
- **不存 `player_key`、账号编号、token、会话、采样哈希外的敏感信息**；`owner_uid` 仅用于服务端权限/撤销，不公开返回。
- `expires_at` 建议首期等于 `c.end_at`（与每日赛题同生命周期）；若在挑战结束后的 600s 宽限期才到达提交，建议不创建影子并返回 `GHOST_WINDOW_CLOSED`（成绩仍按旧规则提交），避免创建即过期。若产品需要更长展示期，必须显式定义有界 TTL 并同步服务端/客户端，不能默认为永久。
- 每个 `source_submission_id` 唯一 → **每个成绩最多 1 个公开影子**；撤销后状态终态，不重新启用同一提交，新的尝试必须产生新 `submission_id`。
- 读取后不可修改；过期仅读取时不可用，**不自动删除**；保留期沿用 90 天设计值但当前无自动清理。

### 4.2 新 RPC 1：`submit_result_with_ghost`（不改旧 `submit_result`）

建议签名：

```sql
submit_result_with_ghost(
  p_submission_id uuid, p_token text, p_challenge_id bigint, p_player_key text,
  p_time_ms integer, p_map_code text, p_samples jsonb,
  p_publish_ghost boolean, p_session_token text
) RETURNS json
```

- `SECURITY DEFINER`、`SET search_path = pg_catalog, public`（或与现有函数一致并固定）、`REVOKE ALL FROM PUBLIC`、`GRANT EXECUTE TO anon, authenticated`（不授予 PUBLIC）；owner 为现有服务角色。
- **仅用于 `p_publish_ghost IS TRUE` 的新提交路径**；`false/null` 不创建影子（新客户端此时直接走旧 `submit_result`）。旧客户端永远不调用本函数。
- 事务：与 `submit_result` 相同的幂等检查/凭证锁/宽限/状态分支/`submissions`+`entries`+`daily_best` 单事务；**只有本次调用实际插入并 accepted 的 submissions 行**才允许创建影子。不要在不能区分“本次新建 vs 既有重复”的情况下简单外包调用 `submit_result` 后凭 `p_samples` 插入影子；并发/重复请求只能由 `UNIQUE(source_submission_id)` 与 `owner_uid` 共同约束，且使用已存 `submissions.samples` 做严格校验（而非信任重复请求的新样本）。
- 新建公开影子前：
  1. 通过 `SELECT public.resolve_session(p_session_token)` 校验会话并得到 `v_uid`；无效/过期/撤销返回 `AUTH_REQUIRED`（在事务插入前，旧路径不受影响，客户端可回退旧 `submit_result`）。
  2. 要求 `p_publish_ghost IS TRUE` 且明确是本事务新建、`status='accepted'`；
  3. 对已存 `samples` 执行 §3.1 严格校验（含 64 KB、整数、范围、首点 0、严格递增、末点=`time_ms`、长度上限；若引入 `sample_count` 则精确匹配）；失败时**不拒绝成绩**，仅不创建影子并返回 `ghost_reason='GHOST_SAMPLES_INVALID'`；
  4. 生成 `ghost_ref`（`replace(gen_random_uuid()::text,'-','')`，32 hex），`expires_at=c.end_at`，`owner_uid=v_uid`，`consent_version=1`，插入 `public_ghosts`；唯一冲突时按幂等分支读取既有行，不覆盖、不重建。
- 返回 JSON 建议：
  - 正常：`{status:'accepted'|'rejected', rank:..., ghost:{ref, expires_at, challenge_id, version, map_code, climate, time_ms}|null, ghost_reason?:...}`
  - `ghost_reason` 建议白名单：`AUTH_REQUIRED`、`GHOST_WINDOW_CLOSED`、`GHOST_SAMPLES_INVALID`、`GHOST_NOT_CREATED`、`GHOST_REVOKED`、`GHOST_UNAVAILABLE`。
  - **绝不返回** `owner_uid`、`player_key`、账号、`submission_id`（响应本身已有原提交参数但不应回显不必要字段）、`p_session_token`、电脑/手机令牌或任何撤销密钥。
- 幂等/并发语义：
  - 首次新提交（publish=true, accepted, 严格有效）→ 同一事务插入 1 个影子，返回 ref；
  - 同 `submission_id` 重试（响应丢失/并发）：返回首次 `status/rank`；若该提交已有影子且请求会话能解析为同一 `owner_uid`（或允许按公开 ghost_ref 返回以便重试），返回同一 `ghost`；若已撤销返回 `ghost:null + GHOST_REVOKED`；若该提交原本无影子（旧客户端/未同意/曾因轨迹无效未创建）→ 不补建，返回 `ghost:null + GHOST_NOT_CREATED`；
  - 不同内容同 ID 仍沿用 `SUBMISSION_ID_CONFLICT`；`rejected` 永不创建影子。
  - 说明：若为了“响应丢失后会话也过期”而希望重试仍能取回已存在影子，重复分支可在 `p_publish_ghost=true` 且已有影子时返回既有公开 `ghost`（仅当会话 uid 匹配既有 owner 更严谨；会话失效则返回 `ghost:null + AUTH_REQUIRED`，客户端回退旧提交即可保留成绩，原影子已存在不受影响）。至少必须保证**任何分支都不会新建第二个影子或将旧提交事后绑定**。

### 4.3 新 RPC 2：`get_public_ghost`

建议签名：`get_public_ghost(p_ghost_ref text) RETURNS json`（只读 `STABLE SECURITY DEFINER`，固定 `search_path=pg_catalog, public`，`REVOKE ALL FROM PUBLIC`，`GRANT EXECUTE TO anon, authenticated`）。

- 先校验 `p_ghost_ref` 为 32 位小写十六进制；不合法直接统一 `{valid:false, reason:'GHOST_UNAVAILABLE'}`。
- 查询 `public_ghosts g` 并连接 `challenges c` 与 `submissions s`：
  - `g.revoked_at IS NULL`、`now() < g.expires_at`、`now() >= c.start_at`、`now() < c.end_at`（或明确允许的挑战/展示窗口）、`c.version=g.version=1`、`c.map_code=g.map_code`、`c.climate=g.climate`；
  - `s.submission_id=g.source_submission_id`、`s.status='accepted'`、`s.challenge_id=g.challenge_id`、`s.map_code=g.map_code`、`s.time_ms=g.time_ms`。
- 有效仅返回白名单：`{valid:true, ref, challenge_id, version, map_code, climate, time_ms, expires_at, samples}`（`samples` 原样返回，不改写/不补齐）；可选返回 `sample_count`（若实现元数据）。**不得返回** `player_key`、`owner_uid`、`account_no`、`username`、`submission_id`、`session/token`、任何撤销凭据或内部状态。`samples` 客户端仍必须按 §3.1 严格校验并拒绝损坏/长度不匹配/不兼容；服务端返回 `valid=false` 时客户端不渲染影子、不自动开赛、不修改存档/榜单。
- 读取接口不授予参赛资格：客户端仍需用 `current_challenge` + `claim_entry`（自己的 `player_key` token）正常开赛/提交；不得因带 `?ghost=` 自动领证或把 ref 当参赛/提交权限。

### 4.4 新 RPC 3：`revoke_public_ghost`

建议签名：`revoke_public_ghost(p_ghost_ref text, p_session_token text) RETURNS json`（`SECURITY DEFINER`，固定 `search_path`，`REVOKE PUBLIC`，`GRANT anon,authenticated`）。

- `p_ghost_ref` 格式校验；`SELECT public.resolve_session(p_session_token)` 得 `v_uid`；无效/过期/撤销返回 `AUTH_REQUIRED`。
- `UPDATE public.public_ghosts SET revoked_at = COALESCE(revoked_at, now()) WHERE ghost_ref=p_ghost_ref AND owner_uid=v_uid RETURNING revoked_at`；
  - 匹配本人：`{revoked:true, already_revoked:bool, revoked_at}`（重复撤销幂等，不删除行、不新建、不延长有效期）；
  - 不存在或属于他人：统一 `{revoked:false, reason:'GHOST_UNAVAILABLE'}`（不泄漏存在性）；
  - 客户端在登录态显示撤销按钮/结果，失败允许重试；撤销后新打开链接立即 `GHOST_UNAVAILABLE`，但不声称收回已下载/截图内容。
- 不提供“按公开 ref 无认证撤销”，也不把撤销 token 放进分享链接；撤销凭据就是账号会话 token（仅存本机、只走 HTTPS RPC body、不进 URL/日志/公开返回）。如未来要求“无账号会话也能撤销”，需另设计客户端生成的高熵撤销密钥+哈希存储与丢失恢复方案，首期不增加复杂度。

### 4.5 客户端需要修改的真实位置（`overdrive.html`）

1. **逐次同意入口与记录**：在每日挑战开赛/完成提交流程中为已登录用户提供**每次新成绩单独、默认关闭、不持久化默认勾选**的“公开本次影子”选择；未登录不显示可公开路径。由于现有 `onFinish()` 完赛即自动提交，建议最小兼容做法是把该选择绑定到本次尝试（开赛前/完赛确认时显式勾选，仅本次有效），使提交时能随请求传 `p_publish_ghost=true` 与会话 token；若改为完赛后面板确认后再提交，必须确保在玩家选择前不会先走旧提交把同一成绩定型，且断网/刷新仍不丢失队列记录。
2. **队列记录**：在 `nightshift-daily-queue-v1` 记录中增加可选字段（如 `publish_ghost:true`、`consent_account_no`，不存撤销凭据/不存额外会话副本；会话 token 沿用现有 `LS_SESSION`）。旧记录缺字段按 `false` 处理；旧客户端忽略未知字段仍能用旧 RPC 提交成绩。队列重试/`flushQueue()`/`#dailyRetry` 继续使用固定 `submission_id` 与 `entry token`；仅当记录 `publish_ghost===true` 且当前登录账号与会话账号一致时调用 `submit_result_with_ghost`，否则回退旧 `submit_result`（成绩不丢，影子不公开）并清除队列、提示原因。
3. **提交与错误分支**：扩展 `submitRecord()` 选择路径；`fatalSubmitError()` 保留现有凭证/冲突错误；新 RPC 的 `AUTH_REQUIRED`（新建）可安全回退旧 `submit_result` 一次并使用同一 `submission_id`/token（若首次响应丢失已成功，旧 RPC 幂等返回原结果；若首次未建影子，旧 RPC 只提交成绩）。`GHOST_SAMPLES_INVALID`/`GHOST_WINDOW_CLOSED` 属于已提交但未公开，不进入无限重试；网络层错误保留队列等待重连。**不得在未明确同意时调用新 RPC 或把字段默认 true。**
4. **公开影子链接与展示**：新增独立查询参数（如 `ghost=<32hex>`），生成链接只保留平台 `sharecode` + `ghost`（沿用现有白名单清理思路，不带 `code/access_token/player_key/token/state`、不带成绩时间/撤销凭据/账号）；`autoOpenShared` 识别 `ghost` 参数自动打开每日面板；`openDaily` 并行调用 `get_public_ghost`，与当前赛题/规则/地图/天气不匹配、过期、撤销或网络失败均显示明确不可用并保留关闭/离线游玩，不替换当前赛题、不自动领证/开赛。
5. **回放前严格校验**：实现类似 `validTrial()` 的 `validPublicGhost(data, currentTrackLength)`，执行 §3.1 全部检查（尤其 `samples.length === L/sampleStep+1`、整数、范围、首点 0、严格递增、末点精确 `time_ms`）；任何失败丢弃整个影子并提示，不插入/补全/裁剪采样。影子只参与绘制，复用 `sampleGhost()` 的渲染方式但数据源独立，不参与碰撞、尾流、加速、成绩、排名、个人最佳、云存档或历史；与现有 `trialDelta()`/`trialBest` 口径分离。
6. **撤销 UI**：登录态在影子已发布/分享面板提供撤销按钮（调用 `revoke_public_ghost`），本地记录公开 `ghost_ref`（非秘密）；撤销成功后更新 UI，重试幂等；不把会话 token/撤销调用参数放进分享文本或 URL。

## 5. 平台请求大小、容量、清理、计费与备份边界

- **请求/响应大小**：线上 `submit_result` 自身限制 `p_samples::text` 不超过 65,536 字节；当前 14 条线上 accepted 样本 JSON 为 15,103–20,443 字节。新影子 `get_public_ghost` 返回同一量级样本（~15–20 KB）+ 少量元数据，应保持 ≤64 KB 样本上限；但 **WorkBuddy 平台/网关/PostgREST HTTP 请求体与响应体字节上限未核实**，官方文档未给出该接口的 payload 上限；CloudBase 的 16 MB/6 MB/16 MB 指标适用对象不同，不能套用。若实现上传/读取新 RPC，仍需把样本上限作为服务端硬约束并在真实/隔离边界测试中验证（本轮未测）。
- **数据库容量/配额**：只读查询当前数据库大小 12,048,051 字节（约 11 MB），四张旧表合计约 0.4 MB；`max_connections=2048`、`statement_timeout=0`、`idle_in_transaction_session_timeout=0`；仅 `plpgsql:1.0` 扩展。**平台容量上限、本应用剩余资源点、写入吞吐/数据库磁盘配额未核实**（工具面无配额端点；WorkBuddy 文档仅给出会员档共享资源点规则，用量延迟 1–3 小时，资源点耗尽暂停所有应用、数据保留 30 天；本应用当前余额未读）。新影子建议不复制轨迹、每成绩上限 1 条，避免额外大对象；仍不能承诺无限容量。
- **清理/保留**：无 `pg_cron`、无已确认定时/worker 能力；设计中的 90 天保留未自动执行。影子过期只在读取时失效，不自动删除；`public_ghosts` 行和源 `submissions` 都不会因过期自动清理。手工清理需另获授权并按精确 `WHERE` 删除/记录影响行数；清理 `submissions` 前需处理影子 FK 引用；不作“自动删除/完整灾备”承诺。
- **计费/资源点**：沿用 WorkBuddy 官方会员档资源点共享机制（体验版 10 应用/15,000 点等，周期刷新不累计，具体单价以腾讯云 CloudBase 价格文档为准；本应用实际会员档与资源点余额未核实）；新增影子读取/存储会消耗数据库资源点，无法给出准确费用估算，不编造配额或成本数字。
- **备份/审计**：MCP 工具无 `pg_dump`/整库导出/官方备份恢复端点；管理页逐表 CSV 导出非事务一致性整库备份。`public_ghosts` 的同意/撤销记录可在表内通过 `owner_uid/consent_version/created_at/revoked_at` 审计；不新增明文凭据、日志不放 token/session。平台网关日志是否记录 RPC body 仍未验证（凭证只走请求体不进 URL，但网关日志边界未确认）。
- **限流**：当前 PostgREST 路径没有应用层限流；公开读取 RPC 可能被枚举/刷取；`ghost_ref` 122 位随机不可枚举，但若链接泄露则持链接者可读；首期按“持链接者可见，非私密访问控制”定义。建议至少保持每成绩 1 条、服务端严格体积/长度上限；若需要按账号/IP 限流，当前平台能力未确认，需另行设计并验证。

## 6. 隔离 PostgreSQL 17 / 隔离 SDK 验证条件

- **现状**：`postgres`、`psql`、`pg_ctl`、`initdb` 均未安装；`/tmp` 中既有 friend-target 测试使用 `@embedded-postgres/darwin-x64@18.4.0-beta.17`（PostgreSQL 18.4）。npm registry 上存在 `@embedded-postgres/darwin-x64@17.10.0-beta.17`（以及 17.x beta 版本），可在 `/tmp/public-ghost-pg-test` 隔离目录安装使用；云端为 17.11，若使用 17.10 包需在验证文档明确小版本差异；若需要严格 17.11 需另找匹配二进制/环境（当前未发现）。
- **可行测试方案（待 Codex 迁移与实现后执行，本轮未执行）**：
  1. 隔离 PostgreSQL 17（或最接近的 17.10 并记录差异）回环实例，按 `001/003/002` 基线（注意本地 001 与云端差异：如需复现云端 ACL，测试前显式给 `entries`/`submissions` 加同宽 ACL 或仅在测试夹具中说明）顺序应用既有迁移和新的 `010_public_ghosts.sql`；验证表/约束/索引/RLS（0 策略）/ACL、函数 `SECURITY DEFINER`/固定 `search_path`/ACL、`anon/authenticated` 直接表访问 `42501`、RPC 仅白名单执行。
  2. 合成数据覆盖：有效提交+登录会话 → 创建唯一影子；并发同 `submission_id`/同源创建只 1 行；不同账号/无会话/撤销会话/过期会话不能创建；旧客户端/无公开标志不创建；严格校验各失败项（小数、重复时间戳、首点非 0、末点偏差、越界、长度错误、>64KB）都不创建影子但成绩按既有规则处理；读取有效/过期/撤销/源断链/赛题地图不匹配均统一不可用；撤销幂等、跨账号拒绝、不删除行；旧 `submit_result`/`claim_entry` 回归不变；用 8 个独立连接测试并发与 `SET ROLE anon/authenticated` 权限（参考既有 `tests/friend-target-isolated-db.cjs` 模式）。
  3. 隔离 SDK/浏览器：Playwright 1.66.0 + 桌面 Chrome（`channel=chrome`，非实体手机）三视口（402×776、776×402、1280×800）× 登录/未登录；通过 `addInitScript` 注入模拟 SDK，将 RPC 桥接到本地 PG 真实 RPC（或至少桥接新/旧 RPC），验证：仅登录+明确勾选才创建公开影子；未勾选/旧队列记录/旧客户端不创建；有效期/撤销/损坏/不匹配链接降级；影子只绘制不影响碰撞/成绩/本机存档/排名；分享链接只含 `sharecode`+`ghost`；撤销后重新打开不可用；旧 `share`/`target` 流程与旧每日提交流程回归。凭证不出现在 URL/日志/公开返回；不访问真实云端、不向生产库写入。
- 上述测试均**未在本轮执行**（本轮仅只读核对与文档修改）。

## 7. 未读取/未验证 / 明确边界

- 未读取或输出任何真实玩家轨迹内容、`player_key`、账号、会话 token、entry token 或具体玩家行；只读查询仅返回目录/函数定义/行数/范围与聚合计数。
- 未写入云端对象或数据；未执行 `CREATE/ALTER/DROP`、RPC 写入、构建、提交、推送、部署；未运行浏览器/数据库实现验证。
- 未核实：平台实际请求/响应体字节上限、数据库配额/容量上限、资源点余额与具体计费数字、官方整库备份/时点恢复、网关日志保留期、真实设备/GPU、实体手机、真实云端端到端并发。线上 `entries`/`submissions` ACL 与仓库 `001` 的偏差本轮未修复。
- 需 Codex/产品决策的开放项：① 是否新增 `challenges.sample_count`（或 `track_length_m`）以支持服务端精确长度校验（推荐）；② 影子有效期是否固定为 `c.end_at` 或另定有界 TTL；③ 撤销是否仅使用账号会话（本建议）还是额外客户端撤销密钥；④ 是否需要按账号/资源配额限制影子数量（首期建议每成绩 1 条 + 严格校验，限流能力待平台核实）。
