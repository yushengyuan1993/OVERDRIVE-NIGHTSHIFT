# 超限环线 · 服务端详细设计与迁移开发方案

> **文档定位**：把当前运行在 WorkBuddy 托管云服务上的服务端，完整迁移到自建云服务器的详细设计与开发手册。
>
> **事实边界**：标注「现状」的章节记录已实现并端到端验证的事实；标注「迁移方案」的章节为尚未实施的目标设计。两者不可混读为「已经完成」。
>
> 迁移目标：不绑定平台、可用 `docker compose up` 启动、数据可导出可恢复、客户端改动集中在单一适配层。

---

## 0. 事实分级总表

迁移前先明确哪些是真实运行的、哪些只是设计、哪些尚未做。

| 项目 | 状态 | 证据 / 说明 |
| --- | --- | --- |
| 4 张业务表 + RLS + 索引 | 已实现并验证 | `../database/001_tables_and_rls.sql`；查表与 RLS 清单通过 |
| 4 个 RPC 函数（云端运行版） | 已部署并验证 | `../database/002_rpc_functions.sql`（加固版：行锁 + 安全随机 token + 采样/版本校验）与 `../database/003_current_challenge.sql`（服务端权威时间）均已于 2026-12-17 部署到云端；签名/DEFINER/owner/search_path/授权只读核对一致；SQL 端到端回归通过（合法 accepted、幂等、异常 rejected） |
| `submit_result` 并发一致性修正（2026-12-17 11:29 改，11:40 部署） | **已部署到云端并验证** | `002_rpc_functions.sql` 的 `ON CONFLICT` 分支补 `challenge_id/player_key/time_ms/map_code` 一致性校验（不符抛 `SUBMISSION_ID_CONFLICT`），修复同 ID 不同内容借并发拿到首条结果的缺口。部署后只读核对：一致性校验出现 2 处、行锁/DEFINER/owner/ACL 均不变；受控回归：合法提交 accepted、同 ID 不同内容抛 `SUBMISSION_ID_CONFLICT`、同 ID 同内容幂等返回首次结果；测试数据已清理。回滚脚本见 `../database/rollback/submit_result_20261217_pre_concurrency.sql` |
| 客户端云模块（按钮/对话框/提交/重试） | 已部署并验证 | `overdrive.html` 末尾云模块 IIFE（符号名定位）；压缩副本已上线，线上哈希 `ea0e76b1…` 与本地一致（2026-12-17 14:2x 重新部署最新源码，见下），无头浏览器 + 真实 SDK 调用通过 |
| 客户端资格/持久化修复（2026-12-17 11:29 改，11:40 发布） | **已发布并验证** | `submitRecord` 移除凭证过期自动重领（防绕过「先领再跑」）；`queueAdd`/`onFinish`/`flushQueue` 仅在确已写入 localStorage 时才承诺「已保存」。隔离测试 `tests/daily-challenge.cjs` 10 项通过；压缩副本上线后无头回归通过 |
| 7 天预生成挑战 | 已写入 | `challenges` 表 7 行（2026-12-17 至 12-23），今日 `R1-000LFVI` |
| 多次尝试取最短 | 已验证 | 3 次提交保留 55000ms、榜单单行 |
| 限流（5 提交 / 10 领取 每分钟） | **设计已定值，RPC 未实现** | 迁移时需补齐，见第 11 节 |
| 待提交队列（10 条） | **客户端已实现并上线** | `nightshift-daily-queue-v1`，固定 `submission_id`、失败保留、`dailyRetry`/`online` 重试、7 天过期；本次修复了持久化失败误报；真机断网场景待验证 |
| 数据保留期 90 天清理 | **设计已定值，无定时任务** | 迁移时需补维护任务 |
| 真机验证（微信 / Safari / 安卓） | **未做** | 仅无头 Chrome 验证本地源码；完整跑圈提交、断网重试、跨日换题待真机 |
| 部署到线上 | **已完成（最新一次 2026-12-17 14:2x）** | 含资格/持久化修复及移动端布局/交互修复的压缩副本已发布，链接不变，线上哈希 `ea0e76b1…`（前 8 位）与本地副本一致；无头回归通过。11:40 首版哈希 `9a74c8e5…`；14:2x 发现线上仍是旧版（源码已到 `799f749` 但未重新压缩），用同一配置重建并重新发布，线上新哈希 `ea0e76b1…`，回滚基线为 `9a74c8e5…`（本地 `/tmp/od-deploy-index-old-9a74c8e5.html`，非持久）。分享链接见项目根 `.genie` 记录 |
| `submit_result` 锁后幂等复查（2026-12-17 13:45 改，13:5x 部署） | **已部署到云端并核对** | 修复「相同 submission_id + 相同凭证 + 相同内容并发时，等待方误报 `TOKEN_CONSUMED`」的窗口：取得凭证行锁后复查 `submissions`，命中则校验内容并返回首次结果。`tests/submit-result-concurrency.cjs` 在隔离 PostgreSQL 18 真实并发：修复前 4/6（2 项失败复现），修复后 6/6，部署 SQL 材料覆盖后仍 6/6。部署前只读导出云端基线留档 `../database/rollback/submit_result_20261217_cloud_baseline_before_lock_recheck.sql`；部署后只读核对：复查分支 2→3、`FOR UPDATE`/`SUBMISSION_ID_CONFLICT`/owner/ACL/DEFINER/config 均不变；受控回归：`current_challenge()` 与 `my_rank()` 只读 RPC 正常，无效凭证探测返回 `INVALID_TOKEN` 且未产生数据行。部署/回滚 SQL 见 `../database/deploy/` 与 `../database/rollback/submit_result_20261217_pre_lock_recheck.sql`。代码未提交、未推送 |
| 隔离 PostgreSQL 并发测试 | **已完成（隔离实例，2026-12-17）** | 用 `@embedded-postgres/darwin-x64` 二进制 + 临时 data dir 建立回环实例 `127.0.0.1:55432/od_daily_test`；`tests/submit-result-concurrency.cjs` 6/6 真实并发通过，含两项修复前失败复现。测试仅写隔离库，不在生产库代测。真机、跨日边界仍未实测 |

目标读者：把本项目迁到自己服务器的人。迁移时几乎无需搬运业务数据（成绩表已清空，仅 7 行挑战配置），核心工作是 schema 复用、服务端代码落地、客户端适配层替换。

---

## 1. 现状架构（已实现）

### 1.1 组件与数据流

```
overdrive.html（单文件）
 ├─ 离线核心：赛道生成 / 物理 / 结算 / localStorage  —— 不依赖网络
 ├─ window.OD 桥接（闭包内暴露，源码中搜索 `window.OD=`）
 └─ 云模块（源码末尾独立 IIFE，搜索 `const SDK_SRC`；当前约第 5121–5359 行仅作参考）
      ├─ CDN SDK：@tencent-ai/workbuddy-cloud-sdk@dev（全局 WorkBuddyCloud）
      ├─ 查询：cloud.database.from().select().eq().order().limit()
      └─ 调用：cloud.database.rpc(name, params)
              ↓ HTTPS + 匿名会话
WorkBuddy 云服务（应用 wbapp_pq3cvTrWXlXG5n1SZoB8z1）
 ├─ Auth：anon 角色
 ├─ Database：challenges / entries / submissions / daily_best
 └─ RPC（SECURITY DEFINER）：claim_entry / submit_result / my_rank / current_challenge
```

设计原则：**离线比赛与本地结算不依赖网络**；在线模块失败只影响排行榜，不阻塞游戏。迁移后这条原则必须保持。

### 1.2 关键配置位置

云连接参数集中在 `overdrive.html` 云模块 IIFE 内的 `PUB` 常量（`endpoint` / `oauthRelayBaseUrl` / `publishableKey`），以符号名定位。密钥值不复制到本文——**迁移后这些值全部作废**，不应作为长期资产保留。应用 ID 与发布域名见 `../README.md` 所在项目的应用记录。SDK 引用为同 IIFE 内的 `SDK_SRC` 常量（固定版本 `@0.1.4`，动态注入）。

### 1.3 身份与命名（迁移需保持）

- 游客 ID：`localStorage['nightshift-daily-player']`，首次用 `crypto.getRandomValues` 生成 16 字节 → 32 位十六进制字符串，符合 `^[A-Za-z0-9_-]{16,64}$`。
- 匿名车手名：客户端 `alias(key)` 用 8 个固定词 + `key` 末 2 位确定性生成，**服务端不存自由文本**。迁移后端不得新增昵称写入。
- 游客 ID 可篡改、清除后不可恢复，服务端**不为其提供真实性背书**；排行榜标明「基础校验」，不用于有价值奖励。

---

## 2. 现状数据模型（可直接迁移的 DDL）

来源：`../database/001_tables_and_rls.sql`。这四张表是标准 PostgreSQL，可原样用于自建库；自 DateTime 用 `TIMESTAMPTZ`，主键用 `BIGINT IDENTITY`。

| 表 | 用途 | 关键约束 |
| --- | --- | --- |
| `challenges` | 每日挑战配置，管理员写入，客户端只读 | `UNIQUE(challenge_date, version)` |
| `entries` | 一次性参赛凭证 | `token` 唯一；索引 `(challenge_id, player_key)`；同日可多行 |
| `submissions` | 完赛提交 | `submission_id UUID` 唯一（幂等）；索引 `(challenge_id, time_ms)` |
| `daily_best` | 每日每游客最短用时，公开榜数据源 | `UNIQUE(challenge_id, player_key)`；索引 `(challenge_id, time_ms, updated_at)` |

完整建表语句见脚本文件，迁移时直接执行该文件即可。要点：

- **权限模型**：现状用 `GRANT SELECT ... TO authenticated, anon` + `CREATE POLICY ... USING (true)` 实现「榜单公开读、凭证与提交仅经 RPC 写」。
- **自建环境的调整**：若自建库没有 `anon` / `authenticated` 角色（通常没有），改为：应用服务用一个受限数据库角色连接；`challenges` 与 `daily_best` 通过 REST 暴露读；`entries` / `submissions` 不暴露任何直连接口，只允许服务端代码或 SQL 函数写入。RLS 可保留（用应用角色），也可在应用层做权限隔离后移除——二选一，不要两者都不做。
- `SECURITY DEFINER` 在自建环境同样有效，但需确保函数 owner 有表写权限、且 `search_path` 固定为 `public`（现状已固定）。

---

## 3. 现状服务端逻辑（RPC 规则）

来源：`../database/002_rpc_functions.sql`（加固版，2026-12-17 已部署）与 `../database/003_current_challenge.sql`（已部署）。四个函数均为 `SECURITY DEFINER` + `SET search_path=public`，仅授权 `anon` / `authenticated` 调用。

### 3.1 `claim_entry(challenge_id, player_key) → {token, issued_at, expires_at}`

- 校验 `player_key` 格式、挑战存在、当前在 `[start_at, end_at]` 窗口内。
- **每次调用生成新 token**：两段内置 `gen_random_uuid()` 去连字符拼接成 64 位十六进制（托管库无 `pgcrypto`，故不用 `gen_random_bytes`；`gen_random_uuid()` 由内核 CSPRNG 提供，比早期 `md5(random())` 更不可预测），支持同日多次尝试。
- 有效期 600 秒，一次性使用（由 `submit_result` 消耗）。
- 错误码：`INVALID_PLAYER_KEY` / `CHALLENGE_NOT_FOUND` / `OUTSIDE_WINDOW`。

> 迁移建议：自建 PostgreSQL 可 `CREATE EXTENSION pgcrypto` 改用 `encode(gen_random_bytes(32),'hex')`；沿用现状 `gen_random_uuid()` 亦可，无需强改。

### 3.2 `submit_result(...) → {status, rank}`

入参：`p_submission_id UUID, p_token, p_challenge_id, p_player_key, p_time_ms, p_map_code, p_samples JSONB`。

单事务内顺序：

1. 幂等：同 `submission_id` 已存在 → 校验身份与内容一致（不一致抛 `SUBMISSION_ID_CONFLICT`），返回首次状态；`accepted` 时按当前榜重算名次。此校验共 **3 处**：函数入口、`ON CONFLICT` 分支、以及取得凭证行锁之后，均已部署云端（前两处 11:40，锁后复查 13:5x）——若两个相同 `submission_id`/凭证/内容的请求并发，后者入口查不到历史、在行锁上等待，持锁方提交后后者必须优先返回已有结果，不能因 `consumed_at` 已非空误报 `TOKEN_CONSUMED`。回滚脚本：11:40 版见 `../database/rollback/submit_result_20261217_pre_concurrency.sql`；锁后复查版见 `../database/rollback/submit_result_20261217_pre_lock_recheck.sql`。
2. 校验：挑战存在且 `version=1`（否则 `RULE_VERSION_MISMATCH`）；凭证行 **`FOR UPDATE` 加锁**后判定有效未消耗、未过期（600s）、在宽限期（`end_at + 600s`）内、不早于 `start_at`——行锁杜绝并发双消费；**加锁后立即执行上述第 1 项的锁后幂等复查，再判定 `consumed_at`**。
3. 异常过滤：`time_ms` 在 `(0, 600000]`；`map_code` 与挑战一致；`samples` 为数组、长度 ≥ 2、`octet_length ≤ 65536`；**逐点校验**每行为 4 元数值数组、时间非递减（否则 `SAMPLES_NONMONOTONIC`）、首点 ≤ 2000ms 且末点与 `p_time_ms` 相差 ≤ 2000ms（否则 `SAMPLES_TIME_MISMATCH`）。任一不满足 → `status='rejected'`，记录 `reject_reason`，**不入榜**。阈值宽松，避免误拒正常影子。
4. 写 `submissions`（`ON CONFLICT (submission_id) DO NOTHING` 兜底并发重试；若冲突，读回已存在行并同样校验内容一致性，不符抛 `SUBMISSION_ID_CONFLICT`）、消耗凭证（`consumed_at`）。
5. `accepted` 时用 `ON CONFLICT ... DO UPDATE ... WHERE EXCLUDED.time_ms < daily_best.time_ms` 只保留更短用时（较长成绩不覆盖）。
6. 名次：以 `daily_best` 行比较 `(time_ms, updated_at, id)` 计算 `count(*)+1`。

错误码：`INVALID_PLAYER_KEY` / `CHALLENGE_NOT_FOUND` / `RULE_VERSION_MISMATCH` / `SUBMISSION_ID_CONFLICT` / `INVALID_TOKEN` / `TOKEN_CONSUMED` / `TOKEN_EXPIRED` / `PAST_GRACE` / `BEFORE_WINDOW`；拒绝原因：`TIME_OUT_OF_RANGE` / `MAP_MISMATCH` / `SAMPLES_INVALID` / `SAMPLES_NONMONOTONIC` / `SAMPLES_TIME_MISMATCH`。

### 3.3 `my_rank(challenge_id, player_key) → {rank, total, best_ms}`

只读；先查目标行再计数（避免 `SELECT count(*)` 影响 `FOUND`）。未上榜时 `rank` 与 `best_ms` 为 `null`，`total` 为当日入榜人数。名次口径与前端列表完全一致（同一行比较）。

### 3.4 `current_challenge() → 挑战对象 | null`

新增于 2026-12-17（资产 `003_current_challenge.sql`）。以服务端 `now()` 判定当前有效窗口，返回 `version=1` 挑战的 `id/version/map_code/climate/difficulty/start_at/end_at`，无则 `null`。客户端优先调用它、失败再回退设备日期查询。迁移务必实现该函数的等价接口，否则跨日一致性下降。

### 3.5 排名口径（迁移必须一字不差地保持）

前端列表按 `(time_ms ASC, updated_at ASC)` 排序取 Top 10；RPC 名次按 `(time_ms, updated_at, id)` 行比较。两者在前两维一致，`id` 仅作稳定兜底。迁移后若改用不同排序（例如只按 `time_ms`），会出现「列表顺序」与「本人名次」对不上的问题。

---

## 4. 现状客户端契约（迁移必须保持）

迁移的成败取决于：**`overdrive.html` 中末尾云模块 IIFE（搜索 `const SDK_SRC` 起的独立脚本块）的业务代码尽量不改**，只替换 `cloud` 的提供方。因此必须完整保留以下调用签名。行号随源码变动，请以符号名定位。

### 4.1 SDK 调用清单

| 位置 | 调用 | 用途 |
| --- | --- | --- |
| `loadToday()` | `cloud.database.rpc('current_challenge')`（优先；服务端 `now()` 权威判定，返回挑战对象或 null） | 取当前挑战 |
| `loadToday()` 回退 | `cloud.database.from('challenges').select('id,version,map_code,climate,difficulty,challenge_date,start_at,end_at').eq('challenge_date',d).order('id',{ascending:false}).limit(1)`（RPC 失败/空时用设备北京时间日期回退） | 取今日挑战 |
| `loadBoard()` | `cloud.database.from('daily_best').select('player_key,time_ms,updated_at').eq('challenge_id',id).order('time_ms',{ascending:true}).order('updated_at',{ascending:true}).limit(10)` | Top 10 |
| `loadBoard()` | `cloud.database.rpc('my_rank',{p_challenge_id,p_player_key})` | 本人名次 |
| `dailyStart.onclick` | `cloud.database.rpc('claim_entry',{p_challenge_id,p_player_key})` | 领凭证 |
| `submitRecord()` | `cloud.database.rpc('submit_result',{p_submission_id,p_token,p_challenge_id,p_player_key,p_time_ms,p_map_code,p_samples})`（只用原 `submission_id` + 原 token；同 `submission_id` 幂等，已处理但响应丢失的请求拿到首次结果） | 提交 |
| `submitRecord()` 错误分类 | 网络层错误保留队列重试；`TOKEN_EXPIRED`/`INVALID_TOKEN`/`TOKEN_CONSUMED`/`RULE_VERSION_MISMATCH`/`SUBMISSION_ID_CONFLICT` 等业务错误视为不可恢复——出队并提示重新挑战，**不重领凭证补交旧圈**（防绕过「先领凭证再开始」） | 资格判定 |

> 资格规则（迁移必须保持）：凭证是「先领再跑」的准入凭据。客户端**不得**在凭证过期后自动 `claim_entry` 换新凭证补交先前未受理的圈；否则旧圈本已失去资格却被重新激活。旧实现有此绕过，2026-12-17 11:29 已修复并加隔离测试。

所有查询返回 `{data, error}` 结构；`rpc` 返回 `data` 为函数 JSON 结果。客户端校验 `version===SUPPORTED_VERSION(1)`，不匹配禁止开赛。

### 4.2 桥接对象 `window.OD`（游戏引擎 ↔ 云模块）

| 方法 | 作用 |
| --- | --- |
| `startChallenge(mapCode, climate, callback)` | 解析地图码 → `generateCourse(seed)` → `selectRoute()` → 应用服务端下发 `climate`（`forcedClimate`，完赛/取消后清除、不影响普通比赛）→ `start(true)` 启动计时赛；完赛回调回传 `{mapCode, timeMs, samples}` |
| `cancelChallenge()` | 取消当前挑战标记 |
| `_finishTrial()` | 在 `timeTrialResult()` 末尾被调，校验 `course.code===mapCode` 后触发回调 |
| `_afterChallenge(msg)` | 在结算面板追加一行提交状态文字 |

**迁移不要动这段桥接**：它属于离线核心，与云服务无关。

### 4.3 提交数据结构

- `timeMs = Math.round(hero.finish * 1000)`，整数毫秒。
- `samples = trace.map(r => r.slice())`，每行 4 个整数（时间 ms / 横向位置 / 转向 / 偏航）；采样点约 700–880 个，JSON 约 40 KB。
- 地图码：`'R1-' + seed.toString(36).padStart(7,'0').toUpperCase()`；反向 `parseInt(code.slice(3),36)`。服务端下发的 `map_code` 必须是这种格式，否则客户端 `validCode()` 会拒绝。

### 4.4 实施参数（设计第 12 节，迁移沿用）

| 参数 | 取值 | 落地情况 |
| --- | --- | --- |
| 凭证有效期 | 600 秒 | RPC 已实现（加固版已部署） |
| 提交体积上限 | 65,536 字节 | RPC 已实现（加固版已部署） |
| 时间上限 | 600,000 ms | RPC 已实现（加固版已部署） |
| 规则版本 | `SUPPORTED_VERSION = 1` | 客户端校验 + `submit_result` 校验 `c.version=1`；加固版已部署 |
| 采样校验 | 四元数组/数值/时间非递减/首末±2s | 加固版 RPC 已实现并部署（见 002 注释） |
| 服务端权威时间 | `current_challenge()` | 003 RPC 已部署；客户端失败回退设备日期 |
| 限流 | 5 提交 / 10 领取 每游客每分钟 | **未实现，迁移时补** |
| 待提交队列 | 10 条（原设计 20） | **客户端已实现并上线**：`nightshift-daily-queue-v1`，固定 `submission_id`、7 天过期、`dailyRetry`/`online` 重试；真机断网待验证 |
| 数据保留期 | 90 天 | **未实现，迁移时补** |
| 挑战预生成 | 7 天 | 已写入 7 行 |
| 提交宽限期 | 10 分钟（600 秒） | RPC 已实现 |

---

## 5. 迁移目标架构（自建云服务器）

### 5.1 技术栈（沿用原设计，不绑定厂商）

- **运行时**：Node.js LTS；语言 TypeScript。
- **Web 框架**：Fastify。
- **数据库**：PostgreSQL 14+（标准 SQL，直接复用现有 schema 与函数）。
- **部署**：Docker Compose；反代与 HTTPS 用 Caddy（自动证书）或 Nginx + certbot。
- **迁移/备份**：`psql` 执行 SQL 脚本；`pg_dump` / `pg_restore` 做备份恢复。

### 5.2 部署拓扑

```
公网 → Caddy/Nginx(:443, 自动 HTTPS) → Fastify(:3000) → PostgreSQL(:5432)
                                             │
                                       静态托管 overdrive.html
```

- 单应用进程 + 单数据库即可，不引入 Redis、微服务或实时房间。
- 大陆上线需主体、域名与备案；托管不等于免除合规义务。

### 5.3 目录结构（建议）

```
server/
  src/
    index.ts            # Fastify 启动
    routes/rest.ts      # PostgREST 兼容读接口（/rest/:table）
    routes/rpc.ts       # RPC 接口（/rpc/:fn）
    lib/db.ts           # pg 连接池
    lib/auth.ts         # 自建游客鉴权（可选，见 7.2）
    types.ts
  migrations/
    001_tables_and_rls.sql   # 复制自 docs/superpowers/database/
    002_rpc_functions.sql
    003_seed_challenges.sql  # 预生成挑战
  docker-compose.yml
  Caddyfile
  .env.example
  backup.sh
```

---

## 6. REST API 设计（映射现有 SDK 调用）

**核心思路**：让自建端点兼容当前 SDK 的查询语法，这样客户端适配层最薄。给出两种端点风格，任选其一：

### 6.1 方案 A（推荐）：PostgREST 兼容子集

| 端点 | 方法 | 对应现状调用 |
| --- | --- | --- |
| `/rest/challenges?select=...&challenge_date=eq.X&order=id.desc&limit=1` | GET | `from('challenges')...`（`loadToday()` 回退路径） |
| `/rest/daily_best?select=...&challenge_id=eq.N&order=time_ms.asc,updated_at.asc&limit=10` | GET | `from('daily_best')...` |
| `/rpc/current_challenge` | POST | `rpc('current_challenge')`（优先，服务端权威时间） |
| `/rpc/my_rank` | POST | `rpc('my_rank', params)` |
| `/rpc/claim_entry` | POST | `rpc('claim_entry', params)` |
| `/rpc/submit_result` | POST | `rpc('submit_result', params)` |

REST 层只开放 `challenges`、`daily_best` 两张只读表；`entries`、`submissions` **不注册读端点**，从接口层消除泄露面。

### 6.2 方案 B：语义化 REST

| 端点 | 方法 | 说明 |
| --- | --- | --- |
| `/api/challenge/today` | GET | 今日挑战（服务端按 Asia/Shanghai 判定） |
| `/api/board?challengeId=N&limit=10` | GET | Top 10 |
| `/api/me?challengeId=N&playerKey=X` | GET | 本人名次 |
| `/api/claim` | POST | 领凭证 |
| `/api/submit` | POST | 提交 |

语义化更清晰，但适配层要重写查询翻译。若追求最小改动，选方案 A。

### 6.3 错误码映射

现状 RPC 用 `RAISE EXCEPTION 'CODE'`；迁移后 Fastify 应返回结构化错误，并让适配层转成 `{error:{message}}`：

| 现状错误 | HTTP | 客户端表现 |
| --- | --- | --- |
| `OUTSIDE_WINDOW` / `EXPIRED` | 403 | 对话框提示「今日挑战暂不可用」 |
| `INVALID_TOKEN` / `TOKEN_CONSUMED` / `TOKEN_EXPIRED` | 401 / 409 | **不可恢复**：出队并提示凭证已失效、重新领凭证挑战；不自动重领补交旧圈 |
| `RULE_VERSION_MISMATCH` / `SUBMISSION_ID_CONFLICT` / `MAP_MISMATCH` / `SAMPLES_*` / `TIME_OUT_OF_RANGE` | 409 / 422 | **不可恢复**：出队并提示成绩无法计入 |
| `PAST_GRACE` / `BEFORE_WINDOW` | 403 | 仅本地成绩 |
| 校验异常（rejected） | 200 + `{status:'rejected'}` | 提示「成绩异常，未计入排行榜」 |

**关键**：日志与错误响应不得输出完整 `player_key` 或 `token`（现状设计约束，迁移继续遵守）。

---

## 7. 两套服务端实现路线

### 7.1 路线 A：保留 PostgreSQL RPC（推荐，最省事）

现状的四个函数已是标准 PL/pgSQL，逻辑完整且已验证（加固版 2026-12-17 部署）。迁移步骤：

1. 自建库执行 `001_tables_and_rls.sql`、`002_rpc_functions.sql`、`003_current_challenge.sql`（按需替换 `anon`/`authenticated` 角色、`gen_random_uuid()` 可换 `pgcrypto`）。
2. Fastify 只做两件事：把 HTTP 请求翻译成 `SELECT claim_entry($1,$2)` / `SELECT submit_result(...)` / `SELECT my_rank(...)` / `SELECT current_challenge()`；把 PostgREST 风格查询翻译成安全参数化 SQL。
3. 业务逻辑零重写，风险最低。

代价：业务逻辑仍在数据库层，应用服务偏薄；复杂校验的表达力受 SQL 限制。

### 7.2 路线 B：业务逻辑上移到 Fastify

把四个函数（`claim_entry` / `submit_result` / `my_rank` / `current_challenge`）的规则用 TypeScript 实现，数据库退回纯存储。

- 优点：逻辑可读性和可测试性更好，便于加限流、审计、后台。
- 代价：需重写幂等、事务、行锁、排名口径；必须逐条对齐第 3 节规则，否则客户端「列表顺序 vs 本人名次」会不一致。
- **必须保持同一事务内**：幂等检查 → 凭证校验与消耗 → 写 submissions → upsert daily_best；并用行锁或唯一约束防止较慢成绩覆盖较快成绩。

建议：先按路线 A 跑通，再逐步把函数迁到应用层（每次只迁一个函数并回归验证）。

---

## 8. 客户端适配层替换（核心改动）

这是迁移中唯一需要改 `overdrive.html` 的地方。做法：把云模块 IIFE 内的 `SDK_SRC` 动态注入（或其 `<script>` 产物）换成自建适配脚本，把 `PUB` 常量换成自建地址，其余 IIFE 业务代码**原样保留**。SDK 现在由 `loadSdk()` 动态注入而非静态 `<script>` 标签，替换时须保留「加载失败不影响离线核心」的降级语义。

### 8.1 适配层必须实现的接口

```js
cloud.database.from(table)
  .select(cols)                    // 可忽略，返回全部列
  .eq(col, value)                  // 等值过滤
  .order(col, {ascending})         // 多次调用可叠加
  .limit(n)                        // 返回 Promise<{data, error}>
cloud.database.rpc(name, params)   // 返回 Promise<{data, error}>
```

### 8.2 参考实现（方案 A：兼容查询语法）

```js
class Query {
  constructor(base, table) {
    this.url = base + '/rest/' + table;
    this.params = new URLSearchParams();
  }
  select() { return this; }
  eq(col, val) { this.params.set(col, 'eq.' + val); return this; }
  order(col, opt) {
    const s = opt && opt.ascending === false ? col + '.desc' : col + '.asc';
    this.params.append('order', (this.params.get('order') || '') + (this.params.get('order') ? ',' : '') + s);
    return this;
  }
  limit(n) { this.params.set('limit', String(n)); return this; }
  then(res, rej) {
    return fetch(this.url + '?' + this.params.toString())
      .then(r => r.json())
      .then(j => ({ data: j.data || [], error: j.error || null }))
      .then(res, rej);
  }
}
const cloud = {
  database: {
    from(table) { return new Query(API_BASE, table); },
    async rpc(name, params) {
      const r = await fetch(API_BASE + '/rpc/' + name, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(params)
      });
      const j = await r.json();
      return { data: j.data, error: j.error || null };
    }
  }
};
```

`API_BASE` 设为同源地址（如 `https://你的域名`）。若静态页与 API 同域，可不设 CORS；跨域则需 Fastify 加 `@fastify/cors` 并限定 Origin。

### 8.3 改动范围核对

| 区域 | 迁移后动作 |
| --- | --- |
| `window.OD` 桥接（搜索 `window.OD=`） | 不动 |
| 云模块 `SDK_SRC` 动态注入（`loadSdk()`） | 换成自建适配脚本（或内联），保留降级语义 |
| 云模块 `PUB` 常量 | 换成 `API_BASE`（密钥作废） |
| 其余云模块 IIFE 业务逻辑 | 不动 |
| 离线核心 | 不动 |

---

## 9. 数据库迁移与数据导出

### 9.1 导出（从 WorkBuddy 云服务）

托管库通常不提供直接 `pg_dump` 连接串。现状业务数据极少（成绩表已清空，仅 7 行 `challenges`），推荐：

1. 用数据库只读 SQL 导出挑战配置：
   `SELECT challenge_date, version, map_code, climate, difficulty, start_at, end_at FROM challenges;`
2. 若有历史成绩需保留，分页导出 `daily_best` / `submissions` / `entries` 为 JSON/CSV。
3. 挑战配置也可按算法重算，无需搬运：`seed = 1000000 + (date - 2026-01-01).days`，`map_code = 'R1-' + seed.toString(36).toUpperCase().padStart(7,'0')`，窗口为北京时间自然日 `[00:00, 次日00:00)`。

### 9.2 导入（到自建库）

```bash
psql "$DATABASE_URL" -f migrations/001_tables_and_rls.sql
psql "$DATABASE_URL" -f migrations/002_rpc_functions.sql
psql "$DATABASE_URL" -f migrations/003_seed_challenges.sql
```
> 补充：云端已部署第 4 个 RPC `current_challenge()`（资产 `../database/003_current_challenge.sql`，服务端 `now()` 权威判定当前挑战）。自建时把该函数一并落地——可并入自建 `002_rpc_functions.sql`，或另存为 `004_current_challenge.sql` 并在上方脚本清单追加一行；否则客户端会回退到设备日期查询，跨日一致性下降。注意云端资产名 `003_current_challenge.sql` 与自建目录 `003_seed_challenges.sql` 编号相同但用途不同，勿混淆。

导入后用只读 SQL 核对行数与排名口径；**恢复演练不得覆盖已有数据**——先在隔离库做。

### 9.3 RLS 与角色的处理决策

- 保留 RLS：在自建库建 `app_user` 角色，按现状 `GRANT`/`POLICY` 配置，`SECURITY DEFINER` 函数 owner 用具备写权限的角色。
- 移除 RLS：改为完全由 Fastify 做权限隔离，接口层只暴露只读表与四个 RPC（`claim_entry` / `submit_result` / `my_rank` / `current_challenge`）。
- **不要两者都不做**：否则 `entries` / `submissions` 可能被直接读写。

---

## 10. 部署配置

### 10.1 `docker-compose.yml`（要点）

```yaml
services:
  db:
    image: postgres:16-alpine
    environment:
      POSTGRES_DB: ${DB_NAME}
      POSTGRES_USER: ${DB_USER}
      POSTGRES_PASSWORD: ${DB_PASS}
    volumes:
      - pgdata:/var/lib/postgresql/data
      - ./migrations:/docker-entrypoint-initdb.d:ro
  api:
    build: .
    environment:
      DATABASE_URL: postgres://${DB_USER}:${DB_PASS}@db:5432/${DB_NAME}
      PORT: 3000
    depends_on: [db]
  caddy:
    image: caddy:2-alpine
    ports: ["80:80", "443:443"]
    volumes:
      - ./Caddyfile:/etc/caddy/Caddyfile:ro
      - ./site:/srv:ro
      - caddy_data:/data
    depends_on: [api]
volumes: { pgdata: {}, caddy_data: {} }
```

### 10.2 Caddyfile 示例

```
你的域名 {
  root * /srv
  file_server
  handle /rest/* { reverse_proxy api:3000 }
  handle /rpc/*  { reverse_proxy api:3000 }
}
```

静态 `overdrive.html` 放入 `site/`。Caddy 自动申请并续期证书。若用 Nginx，需自行配置 HTTPS 与证书续期。

### 10.3 环境变量

`.env.example` 至少包含 `DB_NAME` / `DB_USER` / `DB_PASS` / `DATABASE_URL` / `PORT`。**不要提交真实密钥**；现状 `publishableKey` 迁移后作废，不写入仓库。

### 10.4 备份脚本（`backup.sh` 要点）

```bash
pg_dump "$DATABASE_URL" -Fc -f "backup-$(date +%F).dump"
# 保留最近 90 天（与设计的数据保留期一致）
find . -name 'backup-*.dump' -mtime +90 -delete
```

异地存储备份文件；定期做恢复演练。

---

## 11. 迁移时需补齐/保留的项（2026-12-17 复核）

1. **限流**：现状 RPC 未实现「5 提交 / 10 领取 每游客每分钟」。自建时在 Fastify 应用层按 `player_key` + 时间窗计数（内存 Map 或 PostgreSQL 计数表），超限返回 429。RPC 里补也可，但应用层更易观测。仅按可伪造的游客 ID 限流无法抵挡恶意滥用，别把它当作反作弊。
2. **待提交队列**：客户端**已实现**——`nightshift-daily-queue-v1`（上限 10、7 天过期、固定 `submission_id` 触发幂等、`dailyRetry`/`online` 重试）。自建适配层须保留这套语义，只替换 `cloud` 提供方；迁移后可酌情把上限调回 20。注意隐私模式 / 清缓存仍会丢队列，不承诺可靠送达。
3. **数据保留期**：90 天清理无定时任务。自建时加每日维护任务删除过期 `submissions` / `entries` / `daily_best`（用 `received_at` / `created_at` 判定），并记录清理日志。
4. **赛题续期维护**：`challenges` 不会自动生成，到期后 `current_challenge()` 返回 null、每日挑战停摆。现状（WorkBuddy 云服务）无 `pg_cron`/SSH/常驻 worker，采用「人工每周一只读巡检 + 剩余 ≤14 天补到 30 天」；2026-12-17 已按此把云端从覆盖 12-23 续到 2027-01-06（正向 SQL `../../database/seed/004_renew_challenges_20261224_20270106.sql`，回滚 SQL 同目录 `_rollback.sql`，隔离库实跑 `../../../tests/renewal-sql.cjs` A–I 通过）。自建时可把同一套 INSERT 模板改为定时任务自动生成，但须保留三约束：只 INSERT 未来新日期、不覆盖/删除已发布赛题、不触碰有成绩的日期。生成规则与验证步骤见 `../plans/2026-12-17-daily-challenge-renewal.md` §3/§4。
5. **备份与恢复**：现状 WorkBuddy 平台无 `pg_dump`/直连/官方备份恢复接口，采用「受控只读 SQL 分页导出 + 游客标识/凭证脱敏 + 行 hash 校验 + 隔离库恢复核对」，恢复绝不覆盖线上；候选 SQL `../../database/backup/005_export_templates.sql`、`005_restore_verify.sql`（表达式经 `../../../tests/backup-sql-syntax.cjs` 合成数据验证 12/12，未对真实数据执行）。15:2x 已按授权完成隔离库完整恢复演练（16/16，脚本 `../../../tests/backup-restore-dryrun.cjs`，核对报告在 /tmp）；当前真实成绩为空故未导出真实数据，未写云端。**15:2x 复核（`../../../tests/backup-recovery-review.cjs`，双隔离库端到端、纯合成 14/14）明确：该导出物是脱敏分析副本，不是完整灾备——md5 身份假名不可逆，恢复后原游客明文 ID 查不到成绩（0/3）、samples 占位不可恢复、entries 不恢复则不可续交；榜单名次与 row_hash 可重现。区分三类状态：①赛题配置恢复已演练 ②合成成绩恢复结果 ③真实线上数据恢复尚未验证。分页导出须固定 as_of 水位/停服窗口保证一致。真实数据备份安全方案（访问控制/加密/存放/保留/删除）见方案 §12，密钥与备份产物不得入 Git（`.gitignore` 已加防护）。** 完整方案、敏感数据分级、待验证项与演练记录见 `../plans/2026-12-17-database-backup-recovery.md` §9–§13。**15:3x 追加**：官方文档一手证实管理页另有「数据库 > 数据 → 导出 CSV」入口（面向用户的控制台能力，助手 MCP 工具面之外，二者不矛盾）；本应用按钮/账号权限因 Electron 内部 UI 无法用工具核实标未验证、已给自核步骤；隔离库合成数据以 PG 标准 COPY CSV 代理验证保真 9/9（脚本 `../../../tests/csv-fidelity.cjs`），但平台 CSV 实际格式/全量性/跨表一致性/元数据覆盖均未验证，**逐表 CSV ≠ 整库灾备**（详见方案 §14）。迁移到自建库后若具备 `pg_dump` 权限，可升级为整库导出以保留可还原身份与 samples，但隔离演练与不覆盖线上两条约束不变。

---

## 12. 迁移验收清单

按顺序执行，任一项失败先修复再继续。

- [ ] 自建库执行四份迁移脚本成功（`001_tables_and_rls` / `002_rpc_functions` / `003_current_challenge` / `003_seed_challenges`，后两者编号相同用途不同），`\dt` 可见 4 张表。
- [ ] 只读接口可查 `challenges` / `daily_best`；`entries` / `submissions` 无法直接读取。
- [ ] 路线 A：四个 RPC 可被 `SELECT claim_entry(...)` 等直接调用并 return JSON（含 `current_challenge()` 服务端权威时间）。
- [ ] 路线 B：TS 实现的规则与第 3 节逐条对齐，端到端结果与现状一致。
- [ ] 端到端：领凭证 → 提交 80000ms → 再提交 55000ms → 榜单仅保留 55000ms → 本人名次正确。
- [ ] 幂等：同 `submission_id` 重复提交返回一致、不重复计次。
- [x] 并发（隔离库，2026-12-17 实测 6/6）：同凭证不同 `submission_id` 并发最多一次成功；同 ID 同内容并发/响应丢失拿到同一结果；同 ID 不同内容两次均抛 `SUBMISSION_ID_CONFLICT`。证据：`tests/submit-result-concurrency.cjs` 隔离 PostgreSQL 18 真实并发。
- [ ] 资格：凭证过期/无效/已消费时客户端不自动重领补交旧圈（`tests/daily-challenge.cjs` 已覆盖客户端侧；RPC 侧边界待隔离库）。
- [ ] 边界时刻：确认 `start_at`/`end_at`/凭证 600s/宽限 600s 的 `<` 与 `<=`，接口、测试、文档一致。
- [ ] 持久化：localStorage 写入失败时不承诺「已保存」（`tests/daily-challenge.cjs` 已覆盖）。
- [ ] 异常：`time_ms=-500` / 地图码不符 / 样本过大 / 时间倒退 / 首尾不符 → `rejected` 且不入榜。
- [ ] 排序：Top 10 列表顺序与 `my_rank` 名次口径一致。
- [ ] 客户端：替换适配层后，按钮出现、对话框拉到今日赛道与榜单、完赛自动提交。
- [ ] 断网：云服务不可用时入口隐藏或提示，普通离线比赛与本地结算不受影响（无头 SDK 阻断已验证入口隐藏，真机待做）。
- [ ] 真机：微信内置浏览器、iPhone Safari、安卓浏览器各跑一遍完整流程。
- [ ] 备份（现状 WorkBuddy 平台无 `pg_dump`/直连，见 [备份与恢复方案](../plans/2026-12-17-database-backup-recovery.md)）：受控只读 SQL 分页导出 + 脱敏 + 行 hash 校验成功；隔离库恢复后**成绩名次与引用可读、无覆盖**，但**身份关联不可恢复**（md5 假名不可逆，原游客明文 ID 查不到成绩）——此为脱敏分析副本，不可当完整灾备。真实线上数据恢复尚未验证。**自建库**若具备 `pg_dump` 权限，应改用整库导出以保留可还原身份与 samples，同样须在隔离库演练且不覆盖线上。
- [ ] 合规：主体、域名、备案与接入商要求核实完成。

---

## 13. 风险与合规

- **成绩真实性**：计时与影子由客户端生成，基础格式校验不能防作弊；不用于有价奖励。需要更高可信度时再评估输入记录、服务端重放及成本。
- ** Origin 与密钥**：现状 `publishableKey` 按 Origin 校验；自建时不要让静态页与 API 跨域裸奔，限定 Origin 并启用 HTTPS。
- **大陆上线**：需核实主办主体、域名、接入商及适用的备案或许可；托管或自建都不免除该义务。参考[工业和信息化部非经营性互联网信息服务备案管理办法](https://wap.miit.gov.cn/zcfg/xxtxl/art/2024/art_7e48434c08c24131b4b7eecfca5b2b6c.html)。
- **不自动部署**：生成镜像等构建产物、以及任何发布到线上，均需另行明确批准。

---

## 相关文档

- [服务端设计（现状云服务版）](2026-12-17-overdrive-server-design.md)
- [账号与云存档需求与技术设计（阶段 1 Q1–Q10 决策版）](2026-12-17-account-cloud-save-design.md)：账号独立榜单身份 + 服务端事件账本/快照的后续阶段设计（未实施）；§1.1 六项源码机制核对、§2.2 逐 `trialKey()` 计时时间/本机影子分离与 baseline 校验、§3.3 认证上下文生成标识（验证前不开放写入）、§3.4 旧成绩只读查询、§3.5 队列切换、§4.4.1 切换点、§4.4.2 覆盖四道闸与 5 版淘汰、§4.4.3 锦标赛分届、§4.6 场景（S1–S24）与 §4.7 验收（AC-1–22）供迁移到自建库时一并参考。决策见[讨论记录](../discussions/2026-12-17-account-cloud-save-decisions.md)；V1–V7 的验证方法/证据/结论见[验证与定案记录](../plans/2026-12-17-account-cloud-save-v1-v7-verification.md)（V1 为实施阻塞项，V2/V3/V5/V7 多项未验证；16:26 用户截图仅补充「四项登录开关已开启、资源点已用 0.0%」的界面观察，应用归属与明细未确认，不改变结论）。新增[账号编号/用户名/密码可行性分析](../plans/2026-12-17-account-number-username-feasibility.md)：平台 Auth 只支持邮箱/手机号/第三方登录，编号/用户名登录与免标识账号不原生支持，六目标待用户取舍；设计 §4.4.3/AC-23 已纳入旧单槽锦标赛档历史届次导入（稳定 `season_id`，显示"第 1 届"不推断实际第一届）。**16:41 用户选 WorkBuddy 账号登录**：编号/用户名仅展示元数据（§3.1.1、AC-24）、密码/找回交平台（AC-25）、游戏侧不自建凭证；锦标赛文案统一"第 1 届（历史导入）"、`season_id=legacy-<size>-<固定标识>`、同源重复导入 no-op。迁移到自建库时须注意：账号展示编号分配、届次标识与历史导入幂等、以及按 uid 的行级隔离均为设计层定案、实现未验证。**16:49 补充**：`display_name` 定为 `^[A-Za-z0-9]{1,16}$`（服务端强校验）；计时合理性阈值按 `trialKey` 对应赛道长度 `L` 动态计算（`lower_ms=floor(L/145*1000*0.5/50)*50`、`upper_ms=min(600000,ceil(L/20*1000/5000)*5000)`，常量来自源码速度上限与制动目标），只做脏值过滤不防作弊；平台书面答复改"确认单 + 未确认即不可用"，不替代 V1 端到端实测。详见[可行性分析 §9](../plans/2026-12-17-account-number-username-feasibility.md#9-1649-三项配合事项的定案与示例)。**17:00 更正（当前有效）**：用户要求游戏侧自生成初始账号（编号 + 用户名 + 初始密码 + 恢复码），WorkBuddy 登录不保留、16:41 让步方案作废；编号 10000 起作登录标识，用户名仅展示，密码/恢复码独立盐 SHA-256（云端无 `pgcrypto`、内置 `sha256` 可用）。V1 改为自建登录 → 服务端 uid → RPC 归属，隔离库 `tests/account-profile-isolation.cjs` 20/20 通过、云端端到端仍阻塞。迁移到自建库时须自建账号表、会话令牌与按 uid 行级隔离；见[可行性分析 §10](../plans/2026-12-17-account-number-username-feasibility.md#10-1700-决策回滚游戏侧自生成初始账号当前有效)。**17:13 安全审查（当前有效，覆盖上文）**：只读核实确认当前平台能力不足以安全实现"免手机号邮箱 + 编号登录 + 自设密码"——加盐 SHA-256 撤回、自建口令存储/会话为硬阻塞 B1/B5（B2–B7 见报告），**当前无可行的安全落地路径**。迁移到自建库时，口令派生算法、会话签发/撤销、ACL/RLS 收紧、匿名 RPC 防爆破均为实现前必须解决项。详见[游戏自生成账号安全落地审查](../plans/2026-12-17-game-account-security-review.md)。
- [实施计划](../plans/2026-12-17-overdrive-server.md)
- [讨论纪要](../discussions/2026-12-17-overdrive-server.md)
- 数据库迁移脚本：`../../database/001_tables_and_rls.sql`、`../../database/002_rpc_functions.sql`（加固版，含 `ON CONFLICT` 一致性校验；2026-12-17 已部署云端）、`../../database/003_current_challenge.sql`（服务端权威时间，2026-12-17 已部署云端）
  - 账号与云存档（2026-12-17 17:4x 已部署云端）：正向 `../../database/006_game_account_cloud_save.sql`（5 表 + 序列 + 11 函数，逐条执行；含处置云端自动 ACL 的 REVOKE）、回滚 `../../database/006_rollback.sql`（删 11 函数+5 表+序列，不影响每日挑战对象）。实施细节与受控验证见 `../plans/2026-12-17-account-cloud-save-implementation.md` §0。注意：这些表启用 RLS 且**不授 anon/authenticated 表 ACL**，所有读写只经 SECURITY DEFINER RPC；云端默认授权需在建表后 REVOKE。客户端接入见 `../../../overdrive.html` 末尾账号模块（搜 `LS_SESSION`）；构建 `../../../tests/build-deploy.cjs`，UI 回归 `../../../tests/account-ui.cjs`（支持 `OD_HTML` 覆盖测部署版）。
  - 回滚材料：`../../database/rollback/submit_result_20261217_pre_concurrency.sql` —— 部署并发一致性校验前的云端 `submit_result` 完整定义（由 `pg_get_functiondef()` 导出），含 owner/ACL/config 留档。若加固版出现兼容性问题，执行该文件并补授权即可回退。
  - 锁后幂等复查（2026-12-17 13:45 改，13:5x 已部署）：部署 SQL `../../database/deploy/submit_result_20261217_lock_recheck.sql`；回滚 SQL `../../database/rollback/submit_result_20261217_pre_lock_recheck.sql`（回退到 git HEAD 基线）；部署前云端真实基线留档 `../../database/rollback/submit_result_20261217_cloud_baseline_before_lock_recheck.sql`（由 `pg_get_functiondef()` 只读导出，若回滚优先用此份以精确还原线上旧版）；生成脚本 `../../database/deploy/generate_submit_result_patch.cjs`。真实并发测试 `../../../tests/submit-result-concurrency.cjs`（隔离 PostgreSQL，可用 `OD_TEST_FUNCTION_SQL` 直接验证部署材料）。实际执行前后 owner/ACL/DEFINER/config 不变，无需重新 GRANT。
  - 注意：本目录自建方案里的 `migrations/003_seed_challenges.sql` 是预生成挑战脚本，与上面的 `003_current_challenge.sql` 编号相同但用途不同，迁移时勿混淆。
- 客户端云模块：`../../../overdrive.html` 中的 `window.OD` 桥接与末尾云模块 IIFE（搜索 `const SDK_SRC`；行号随源码变动，以符号名定位）
- 代码审查与实施结果：[每日挑战与排行榜代码审查和优化建议](../discussions/2026-12-17-overdrive-server-review.md)
- 每日赛题续期（2026-12-17 已执行）：方案与执行记录 `../plans/2026-12-17-daily-challenge-renewal.md`；正向 SQL `../../database/seed/004_renew_challenges_20261224_20270106.sql`（已写入云端，覆盖 12-24~2027-01-06）；回滚 SQL `../../database/seed/004_renew_challenges_20261224_20270106_rollback.sql`（未执行）；隔离库实跑验证 `../../../tests/renewal-sql.cjs`（A–I 通过）。迁移到自建库后，预生成赛题须按 §11.4 的约束追加，勿覆盖已发布日期。
- 数据库备份与恢复（2026-12-17 方案准备，未导出真实数据）：`../plans/2026-12-17-database-backup-recovery.md`（§10–§13 复核三类恢复状态、脱敏副本边界、快照一致性、真实数据安全方案；§14 管理页逐表 CSV 路径核实）；候选导出/恢复 SQL `../../database/backup/005_export_templates.sql` 与 `005_restore_verify.sql`；验证脚本 `../../../tests/backup-sql-syntax.cjs`（合成 12/12）、`../../../tests/backup-restore-dryrun.cjs`（16/16）、`../../../tests/backup-recovery-review.cjs`（纯合成 14/14，4 项数据损失）、`../../../tests/csv-fidelity.cjs`（逐表 CSV 保真代理验证 9/9，5 项未验证）。现状平台无整库导出（但有管理页逐表 CSV 出口、平台实际格式未验证），恢复只在隔离库、不覆盖线上；脱敏副本与逐表 CSV 均不可当完整灾备。
