# 账号与云存档 V1–V7 验证与定案记录（2026-12-17 16:08–16:14 +08；16:26 截图补充；16:41 登录方案收敛；16:49 V4 阈值定案；17:00 自生成账号纠正；17:13 安全审查）

> 本轮范围：只做验证、文档与定案；**未编写产品代码、未修改生产数据、未部署、未提交推送**。17:00 用户纠正"自己为用户生成一个初始的账号"；**17:13 只读安全审查（[完整报告](2026-12-17-game-account-security-review.md)）撤回加盐 SHA-256、确认自建口令存储与会话为开发前硬阻塞（B1/B5），并把计时阈值降级为提示信号，详见下方「17:13 只读核实」节**。16:41 的 WorkBuddy 方案与 17:00 的"20/20 通过"均保留为历史/机制证据，不作为安全放行结论。
> 需要云端验证时只用只读工具与只读查询；需要机制验证时使用本机隔离 PostgreSQL 与合成账号/合成数据，并在文末说明清理。
> 结论口径：**通过**＝本轮实际执行且有证据；**不支持**＝已核实的能力面明确不具备；**未验证**＝本轮无法取得可核验证据。文档型官方说明标为「文档说明」，不冒充本应用实测。
> 关联：[设计文档](../specs/2026-12-17-account-cloud-save-design.md)、[决策讨论](../discussions/2026-12-17-account-cloud-save-decisions.md)、[能力对比](../discussions/2026-12-17-workbuddy-capability-comparison.md)、[备份方案](2026-12-17-database-backup-recovery.md)。

## 0. 环境与共用证据

| 项 | 值 / 说明 |
| --- | --- |
| 应用 | 超限环线 NIGHTSHIFT，`wbapp_pq3cvTrWXlXG5n1SZoB8z1`（取自 `.workbuddy/applications.yaml`） |
| 云端只读工具 | `workbuddy_cloud_service inspect` / `activate reuse`（只读复用绑定）；`db_list_tables` / `db_list_rls` / `db_exec_sql mode=read`；`user_list_end_users` |
| 云端状态（16:09） | `activated=true`、`billingStatus=normal`、`lifecycleState=active`；PG 17.11；`current_user=cloudbase_postgres_postgres_8ivzd4tg`、`current_database()=postgres-8ivzd4tg` |
| publicConfig（16:10，只读复用） | `oauthRelayBaseUrl` 存在、`publishableKey` 存在、`endpoint` 与本应用发布域名一致；**web 应用无 `workBuddyOAuthClientId`（该字段仅小程序需要），不作为缺失缺陷** |
| 注册终端用户 | `user_list_end_users` 返回 `[]`（本应用当前无登录终端用户） |
| 本机隔离库 | PostgreSQL（embedded 二进制 `/tmp/od-pg-test/.../bin`），端口 55432（旧 RLS 机制）、55437（17:00 自生成账号机制）；库 `postgres`、回环地址；仅用于机制验证 |
| 17:00 测试脚本 | `tests/account-profile-isolation.cjs`；合成账号 `test-uid-A` / `test-uid-B`，不连云端、不创建真实玩家账号 |
| 17:00 云端只读探针 | `db_exec_sql mode=read`：`pg_extension` 无 `pgcrypto` / `uuid-ossp`；内置 `encode(sha256(convert_to('probe','UTF8')),'hex')` 返回 64 位 hex |
| 官方资料 | [WorkBuddy 云服务文档](https://www.workbuddy.cn/docs/workbuddy/From-Beginner-to-Expert-Guide/Function-Description/App-Publishing/Cloud-Services)（2026-12-17 读取，16:26 按 V2 问题定向复读）；[腾讯云 CloudBase 计费概述](https://cloud.tencent.com/document/product/876/127357)（页内最近更新 2026-12-14）；[计费能力项说明](https://cloud.tencent.com/document/product/876/120713)（页内最近更新 2026-12-03）；本地 cloud-service skill 的 Auth/Database reference（随 WorkBuddy 客户端发布） |
| 用户提供截图（16:26） | 本地文件 `/Users/admin/.workbuddy/clipboard-images/clipboard-2026-12-17T08-26-41-701Z-6edc67a0.jpg`；WorkBuddy 5.13.1、登录用户 `yushare`；设置界面「数据管理 → 云服务 → 身份认证」显示邮箱、手机验证码、微信、WorkBuddy 账号登录四项均标「已开启」，顶部显示「资源点已用 0.0%」。**范围限制**：截图未显示应用名/应用 ID、Provider 的 `enabled/configured/state` 明细、回调域名或额度绝对值，背景会话名为 NIGHTSHIFT 但不足以证明该面板属于本应用。 |

**重要范围声明**：腾讯云 CloudBase 文档描述的是 CloudBase 通用/底层能力；本应用经 WorkBuddy 托管层暴露哪些能力须以 WorkBuddy 管理页与模型可调用工具为准。两套会员档位/资源点额度**不同**，不可直接等同。

---

## V1 认证与账号归属

- **验证方法**
  1. 云端只读：查 `auth.uid()` 是否存在及其定义；查三个 RPC 的参数、`SECURITY DEFINER` 标志与函数体；查 RLS 策略；查工具连接的 JWT claim 状态。
  2. 本机隔离库机制测试：用与云端同名同定义的 `uid()`、两张非超级用户角色、`owner_id TEXT DEFAULT uid()` 的 RLS 表，以两个**合成 uid**（`test-uid-A` / `test-uid-B`，非真实终端用户）覆盖未登录 / 本人 / 跨账号；`/tmp/od-v1-rls-test.cjs`。
  3. **17:00 新增**：按自生成账号模型，在隔离库验证账号编号分配、用户名校验、密码/恢复码哈希与重置、自建 `uid` 会话隔离；`tests/account-profile-isolation.cjs`（20 项断言）。
- **环境与日期**：云端 2026-12-17 16:09–16:10 与 17:00 只读探针；隔离库 16:11 与 17:00。
- **证据来源 / 可复现步骤**
  - 云端只读 SQL：`SELECT ... FROM pg_proc ... WHERE nspname='auth' AND proname='uid'` 返回 1 行，定义为 `coalesce(nullif(current_setting('request.jwt.claim.sub',true),''),(nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'sub'))::text`，`STABLE`，返回 `text`。
  - 云端只读 SQL：工具会话 `current_user=cloudbase_postgres_postgres_8ivzd4tg`、`request.jwt.claim.sub=<null>`、`request.jwt.claims=<null>`、`auth.uid()=null` → **SQL 工具以管理角色运行、不带终端用户会话**，不能借此证明终端用户请求行为。
  - 云端只读：`claim_entry(p_challenge_id bigint,p_player_key text)`、`my_rank(...)`、`submit_result(p_submission_id uuid,p_token text,p_challenge_id bigint,p_player_key text,p_time_ms integer,p_map_code text,p_samples jsonb)` 全部 `SECURITY DEFINER=true`；函数体中**没有任何 `auth.uid()` 或 uid 归属判断**，身份完全来自客户端明文 `p_player_key`（正则 `^[A-Za-z0-9_-]{16,64}$`）。
  - 云端 `db_list_rls`：`challenges/daily_best` 为 public `USING true`；`leaderboard` 为 public `WITH CHECK true` 与 `USING true`；**现有表没有 `owner_id = auth.uid()` 的策略**（`entries/submissions` 虽 `RLSOn=true` 但无面向终端用户的策略，走 `SECURITY DEFINER` RPC）。
  - 隔离库机制测试（16:11，6/6 通过）：未登录插入 `42501`、未登录可见 `[]`、A 只见 A、B 只见 B、B 伪造 A 属主插入 `42501`、B 改 A 行影响 `0` 行。
  - **17:00 自生成账号隔离库测试（20/20 通过）**：两个合成账号并发生成编号集合 `{10000,10001}` 且唯一；用户名合法通过、空值/空格/符号/超长/中文/emoji 全拒且不消耗编号；密码/恢复码不明文落库（64 位 hex 哈希），正确密码恢复本人 uid、错误密码空；错误恢复码拒绝重置，正确恢复码重置后旧密码失效新密码生效；未登录读不到账号，A/B 会话各只读自己、互不串号。
  - 云端只读探针（17:00）：`pg_extension` 无 `pgcrypto`；内置 `sha256(bytea)` 可用，支持加盐 SHA-256 方案（但非工作因子哈希）。
- **结论（17:00 口径）**
  - **机制层：通过**。旧 RLS 机制 6/6 证明 uid 隔离可行；新自生成账号机制 20/20 证明编号/用户名/密码/恢复码/会话隔离可行。
  - **本应用云端实现：未支持**。现有三个 RPC 仍为明文 `p_player_key` + `SECURITY DEFINER`、无 uid 归属；自建账号 RPC 尚未实现，云端未验证。
  - **端到端（自建登录 → 会话 → RPC → uid 归属）：未验证**。这是当前实施阻塞项；不再以真实 WorkBuddy 账号为前置。
- **对设计的影响**：云存档与账号榜单身份仍不得开放。Q3「先验证服务端能可靠校验身份，未验证前不开放账号榜单身份写入」保持生效；不得把隔离库机制通过写成云端已通过。
- **尚需配合**：① 用户提供已发布域名窗口与写入许可（是否允许 `TEST-` 前缀数据、测试后清理方式）；② 由我方生成两个隔离的合成测试账号（用户不提供密码/恢复码原文，也不需要具备 WorkBuddy 账号）；③ 实现后实测会话令牌签发/过期/撤销与 RPC 内 uid 归属。

---

## 17:13 只读核实（密码存储 / 身份会话 / 玩家体验 / 计时阈值）

> 完整方法与逐项结论见[游戏自生成账号安全落地审查](2026-12-17-game-account-security-review.md)。本节为 V1–V7 记录的同步摘要。**全部为云端只读查询 + 本地契约阅读，未写、未部署、未登录**。

- **方法与证据（实际测试，云端 mode=read）**：
  - `SELECT extname,extversion FROM pg_extension` → 仅 `plpgsql`；**无 pgcrypto**。
  - `pg_proc` 按 `crypt/digest/hmac/gen_salt/sha256/md5/argon2/scrypt/pbkdf2` 匹配 → 仅 `pg_catalog.md5`×2、`pg_catalog.sha256`×1；**无慢哈希函数**。
  - `pg_proc` public 函数 → `claim_entry/current_challenge/my_rank/submit_result` 全部 `prosecdef=true`，owner 为管理角色，无 uid 归属。
  - `pg_class.relacl` → 五表对 `anon` 有 SELECT（leaderboard 另 INSERT），`authenticated` 全权限；`pg_policies` → 仅 4 条 `USING true` 公开策略，无按 uid 归属策略。
  - 本地 cloud-service skill 5.13.1 Auth reference：平台密码服务须 email/phone + OTP 注册；明确不支持匿名/用户名/自定义标识登录、captcha、device-code；`/auth/users` 只读；"Never log tokens or put them in a URL" 仅约束平台 token。

- **结论（覆盖相关 V 项）**：
  - **密码存储（B1，阻塞）**：加盐 SHA-256 是快速哈希，加盐只防彩虹表，不防数据库泄露后的离线密码猜测；在线限流对离线猜测无效。**撤回 17:00 的"加盐 SHA-256 为当前可行实现"**；平台密码服务须 email/phone，与免手机号邮箱冲突；不自行实现密码学算法。
  - **身份会话（B2–B5，阻塞/未验证）**：客户端可绕过 RPC 直查表；明文标识 + DEFINER 无认证归属；平台会话绑定平台 Auth 用户、自建账号无法复用；会话签发/校验/撤销缺失；令牌进 URL/日志未验证；匿名 RPC 防爆破未验证。**隔离库 20/20 不是云端安全验证**。
  - **玩家体验（B6，阻塞）**：初始密码展示失败/未保存、玩家改自设密码、恢复码一次性使用与重置后撤销会话的闭环未定案。
  - **计时阈值（B7，阻塞/数据）**：`[lower_ms,upper_ms]` 未经真实数据验证，上界误判停车/低速/挂机合法慢成绩；降级为提示/标记，不再自动丢弃，保留原始记录，按审查 §5.3 用真实分布校准。

- **档位标注**：上述云端项为**实际测试**；平台 Auth 能力为**平台正式支持（文档/契约）**；平台密码哈希细节、限流参数、会话撤销即时性、自建账号可用能力为**未验证/不在契约内**。

---

## V2 登录方式

- **验证方法**：读取 WorkBuddy 官方云服务文档「身份认证」段、cloud-service skill 的 Auth reference；对照本应用只读状态；16:26 复核用户提供的 WorkBuddy 设置界面截图。**没有**发起真实登录、没有开启/关闭 Provider。
- **环境与日期**：2026-12-17 16:12 官方文档 + 本地 skill reference；16:26 用户截图（WorkBuddy 5.13.1）定向复读官方页面。
- **证据来源 / 可复现步骤**
  - WorkBuddy 云服务文档原文要点（16:26 复读确认）：支持 WorkBuddy 统一登录 / 邮箱 / 手机验证码 / 微信；其中邮箱登录可使用平台托管发信，也可配置自定义发信服务与模板；统一登录跳转 WorkBuddy 托管统一登录页，首次登录自动成为该应用注册用户并计入统计；**在云服务页开启登录方式仅允许使用认证方式，不会自动添加登录入口或登录功能，需要用户明确要求 WorkBuddy 添加对应功能**。本页**未说明**普通游戏玩家使用条件、账号找回/恢复流程或回调域名规则；回调域名要求仅见本地 Auth reference（须已发布 HTTPS 站点根路径，localhost/预览被 Relay 拒绝）。
  - 用户截图（16:26，界面观察）：四种方式均显示「已开启」。这与官方文档「开启仅允许使用认证方式」并不矛盾，但截图**没有显示应用名/ID 与 Provider 明细状态**，也没有显示应用内是否已经加入登录入口；因此只能记为**界面观察层面的开启状态**，不能记为「本应用登录可用」。
  - Auth reference（一手随客户端）：web 的 WorkBuddy 账号登录走 `signInWithOAuth({provider:'workbuddy',redirectTo})` + `handleWorkBuddyCallback()`，`redirectTo` 必须是**已发布 HTTPS 站点根路径**，localhost 与预览被 Relay 拒绝；需要 `oauthRelayBaseUrl`，由平台 Relay 托管凭据，应用不持有 client id/secret；`configured=true` 只代表管理开关可写，**不等于真实登录可用**。
  - 本应用：`publicConfig.oauthRelayBaseUrl` 存在；`inspect` 的 `llm.followMode=authenticated` 提示服务端认为「已有登录方式」（按 skill 规则：任一登录方式启用 → authenticated），但这是**间接信号**，不是 Provider 明细；`user_list_end_users` 为空；没有模型可调用的 Provider 列表/详情端点。
  - 手机验证码：官方文档「短信成功提交至运营商后按条计费，即使未成功送达也产生消耗；仅开启手机验证码登录不消耗资源点」；cloud-service Auth reference 说明平台提供【workbuddy】签名与正文、详情端点不含签名/模板/额度字段，送达率与短信余额**不在可观测面**。
- **结论（17:00 更新）**
  - 官方能力：**文档说明通过**（四种平台登录方式为平台声明能力）；但**当前产品方案不采用**这些方式。
  - 界面开关：曾观察到四项「已开启」（截图、应用归属未确认）；与本方案无关，不作为登录可用证明。
  - 本应用应用级开通/回调/真实登录：**未验证且不在本期范围**。
  - 当前登录方式：**游戏侧自生成账号**——隔离库 20/20 机制通过，云端端到端未验证（见 V1）。
- **对设计的影响**：**17:00 Q9 更正——登录方式为游戏侧自生成账号**（编号 + 用户名 + 初始密码 + 恢复码），WorkBuddy 账号登录**不保留**；16:41 的"用户主动让步"记录已作废，见[可行性分析 §10](../plans/2026-12-17-account-number-username-feasibility.md#10-1700-决策回滚游戏侧自生成初始账号当前有效)。
- **尚需配合**：不再需要用户提供真实 WorkBuddy 账号、Provider 明细或回调登记说明；需要已发布域名窗口与写入许可，用于自建账号端到端实测。短信登录不再评估，无需授权测试号码。

---

## V3 覆盖前版本（5 版）容量与资源点

- **验证方法**：基于已发布官方单价与本应用快照字段结构做**估算**，不编造本应用实际用量；本应用会员档/余额属 V7，未取得，故本项不给确定性费用结论。
- **环境与日期**：2026-12-17 16:12；官方计费文档 + 设计文档 §4.8 数据模型。
- **证据来源 / 可复现步骤**
  - WorkBuddy 云服务文档：资源点由会员档决定，体验/标准/高级/旗舰 = 5,000 / 25,000 / 50,000 / 150,000 点（月）；按量消耗，数据库容量/CPU、服务调用、短信分别计量；管理页可看用量（每小时更新）。
  - 腾讯云 CloudBase 计费概述：`1000 点 = 1 元`；上海 PostgreSQL 数据库容量 `0.5 点/GB/小时`，CPU `342 点/(核·小时)`；新加坡容量 `3.68 点/GB/小时`、CPU `587 点/(核·小时)`；云开发 API 调用 `100 点/万次`；身份认证调用 `500 点/万次`。**WorkBuddy 档位与 CloudBase 套餐未映射，故这些单价只用于估算方法，不代表本应用实际扣减率。**
  - CloudBase 能力说明：微型实例最大存储 500MB（上海表述），达到上限进入只读；标准实例按分配空间计费且只可扩不可缩。
- **估算方法（可复现）**
  1. 测单份快照体积 `B_snap`：`pg_column_size(to_jsonb(row))` 对 `save_snapshot` 逐字段求和，加上事件账本增量；实现前在隔离库用合成数据测得上界。
  2. 月容量成本 ≈ `5 版 × 账号数 × B_snap × 720 小时 × 容量单价(点/GB/小时) / 1e9`；写入/恢复调用成本 ≈ `调用次数 × 对应调用单价 / 10000`。
  3. 以体验版 5,000 点/月为预算上限反推可承载账号数；若 `5×账号数×B_snap` 逼近微型实例 500MB 上限，则不可行。
- **结论**：**未验证（缺本应用会员档、实际用量、实测快照体积）**；估算方法与官方单价已给出，**不编造具体费用数字**。5 版（Q6）暂定维持，容量上限与淘汰策略须以实测复核。
- **对设计的影响**：保留 Q6「暂定 5 版 + 版本升序淘汰 + 引用中不淘汰」；必须把「容量/资源点待验证」写为实施前置；若微型实例 500MB 上限成立，5 版 × 全量快照可能不可行，应改为「只存差异/限制版数/限制账号范围」。
- **尚需用户 / 平台配合**：本应用会员档与当期资源点余额、管理页用量明细；确认本应用底层实例规格（微型/标准）与容量上限；确认 WorkBuddy 档位对应的实际单价。

---

## V4 计时时间合理性边界

- **验证方法**：源码只读核对（赛道、trialKey、`validTrial()`、现有成绩校验），不写代码、不改数据。
- **环境与日期**：2026-12-17 16:12；`overdrive.html` 源码。
- **证据来源 / 可复现步骤**
  - `trialKey()`（4269）= `'nightshift-trial-v1-'+course.id+suffix(trialClimate())`，维度为赛道 id + 天气后缀；`suffix`（4267）仅 `clear` 无后缀，其余 `-weather-<id>`。
  - 赛道 `courses`（1423–1470）6 条固定赛道；`makeTrack()`（1578）以 `n=Math.round(len/6)*6` 生成轨道点，`L=track.length`（1611）；随机赛道来自 `course.code`。
  - `sampleStep=3`（1870），`validTrial()`（1881–1887）要求：`time` 有限且 >0、`samples` 长度 `L/3+1`、每行 4 个整数、首行时间 0、时间严格递增、`|x|≤850 |steer|≤100 |yaw|≤630`、末行 `round(time*1000)`。
  - 现有服务端 `submit_result`（云端只读函数体）对每日成绩的边界：`0 < p_time_ms ≤ 600000`、`samples` 为数组且 ≥2 行、`octet_length ≤ 65536`、每行 4 个数值、单调、首值 ≤2000、`abs(末值-p_time_ms) ≤ 2000`；拒绝原因 `TIME_OUT_OF_RANGE / SAMPLES_INVALID / SAMPLES_NONMONOTONIC / SAMPLES_TIME_MISMATCH`。该规则**只用于每日挑战**，不等价于计时赛判定。
- **定案（边界与数据来源）**
  1. **格式校验**：`time` 必须为有限数且 >0；单位统一为毫秒整数（`round(time*1000)`），不接受字符串/NaN/Infinity。
  2. **结构校验（有时间+影子时）**：旧档同时含 `samples` 时按 `validTrial()` 全量校验；只校验时间不重建、不伪造 `samples`。
  3. **异常过滤（自动导入门槛）**：`0 < time_ms ≤ 600000`（沿用现有 `submit_result` 硬上限）；**16:49 定案替代原"历史 PB 分位数"思路**（无历史数据不可执行）：按 `trialKey` 对应赛道长度 `L` 动态计算 `lower_ms = floor(L/145*1000*0.5/50)*50`、`upper_ms = min(600000, ceil(L/20*1000/5000)*5000)`；`145` 来自源码玩家速度上限 `134.4+s.speed+slip*5`（约 142，向上取整），`20` 来自制动目标 `22` 向下取整。六赛道示例：port 19200–280000ms、bay 14000–205000、ice 21000–310000、mesa 18400–270000、orbit 21800–320000、rift 24600–360000。完整表见[可行性分析 §9.4](2026-12-17-account-number-username-feasibility.md#94-v4-计时合理性阈值定案过滤脏值不证明成绩真实)。
  4. **防作弊不在本项范围**：简单上下限只能过滤明显错误，**不能证明成绩真实**；服务端未做物理回放，仍按上报观测处理（与 §4.2 一致）。
  5. **超界/无法判断的旧记录**：保留原始 `nightshift-trial-v1…` 键与原始值，提示「该计时记录未能校验，已保留原始数据」，**不导入、不修复、玩家确认也不绕过校验**；界面只显示云端/本机已校验值。
- **结论**：**定案通过（设计层，16:49）**——阈值公式、常量来源与六赛道示例已定；实现回归**未验证**（待 AC-18 构造脏值测试）。
- **对设计的影响**：Q2 的「格式和数值合理性可验证」有了可执行定义（格式+结构+`600000ms` 硬上限+按 `L` 动态区间）；阈值只是脏值过滤，**不证明成绩真实、不构成防作弊**；超界旧档保留原始、不导入，玩家确认不绕过校验。
- **尚需用户 / 平台配合**：实现后按 §9.4 公式回归 AC-18（含边界值与超界构造）；无需再提供 PB 历史（原"分位数"思路已废弃）。平台侧认证能力验证仍属 V1，不在本项。

---

## V5 平台备份恢复

- **验证方法**：官方资料一手读取 + 已完成的本地隔离库验证结果复核；**本轮未连云端导出**、未改生产数据。
- **环境与日期**：2026-12-17 16:12；官方文档页面 + 既有测试记录与脚本（`tests/backup-*.cjs`）。
- **证据来源 / 可复现步骤**
  - WorkBuddy 云服务文档：数据导出入口为「数据库 > 数据」切表「导出 CSV」；暂停期间**无法访问或导出**；删除应用会永久删除数据/文件/注册用户且不可恢复；文档**未提**整库导出、整库恢复、时点恢复。
  - 腾讯云 CloudBase 计费概述：PostgreSQL「数据回档」在 CloudBase 侧按套餐提供（免费体验版与个人版 `-`，标准/企业/企业高级为 7/14/30 天）；「数据导入/导出」各档均 `✓`。这是**底层 CloudBase 能力说明**，不等于本 WorkBuddy 应用已开通或可操作。
  - CloudBase 能力说明：「回档」定义支持恢复到指定时间点；但本应用模型可调用工具无回档端点，WorkBuddy 管理页是否暴露回档入口**未验证**。
  - 本应用已完成的本地隔离验证（既有记录）：`tests/backup-sql-syntax.cjs` 12/12、`tests/backup-restore-dryrun.cjs` 16/16、`tests/backup-recovery-review.cjs` 14/14 + 4 项损失发现、`tests/csv-fidelity.cjs` 9/9（PG 标准 COPY CSV 代理）。结论：脱敏副本可重现赛题配置/名次顺序/行数/引用完整性；`md5(player_key)` 使原明文身份 0/3 命中、`samples` 省略、`entries` 不恢复则不可续交。
- **结论**
  - 管理页**逐表 CSV 导出**：**文档说明通过（入口存在）；本应用实际按钮与权限未验证**；CSV 实际格式/全量性/跨表一致性/是否含结构与权限**未验证**。
  - 整库导出：**不支持（本工具面）/ 平台产品层未验证**。
  - 整库恢复：**未验证**（本地隔离库恢复已演练，仅证明合成数据可恢复）。
  - 时点恢复：**底层 CloudBase 文档说明存在且按套餐分级；本 WorkBuddy 应用可用性未验证**。
- **对设计的影响**：V5 不得描述为「已具备灾备」；逐表 CSV 与同库快照都不是完整灾备。设计继续把「整库灾备未解决」列为风险，覆盖保护只防误覆盖。
- **尚需用户 / 平台配合**：在 WorkBuddy 管理页实际点开「导出 CSV」核对表清单、字段、是否明文 `player_key`、是否含结构/RPC/RLS；向平台确认本应用是否可申请 CloudBase 数据回档（7/14/30 天）及操作入口；若做真实恢复演练，须用隔离应用/隔离库而非生产。

---

## V6 锦标赛届次实现范围

- **验证方法**：源码只读评估实现范围与复杂点，不写代码。
- **环境与日期**：2026-12-17 16:13；`overdrive.html` 源码 + 设计文档 §4.4.3。
- **证据来源 / 可复现步骤**
  - 源码：`cupKey(size)` 每 size 单槽 `{size,start,level,rounds[]}`（4705 附近）；`newSeason()` 覆盖同键（4721、4821）；`saveCup()`（4744）。当前**没有届次 ID**，跨届覆盖无法区分。
  - 设计：`cup_round` 事件带 `(season_id,size,round_index)`，按 `(uid,season_id,round_index)` 去重；每 size 当前届指针；同届冲突与不同届分存规则见 §4.4.3。
- **预计实现范围**：① 数据模型新增 `season_id` 与当前届指针，历史单槽旧档迁移到「第 1 届」；② `cup_round` 事件与去重键改造，服务端按 `(uid,season_id,round_index)` 校验；③ 每 size 的届次列表/当前届查询入口与切换 UI；④ 恢复顺序与离线事件补发；⑤ 隔离库测试与浏览器验收（AC-7、S7）。
- **主要复杂点**：旧单槽档的届次归属只能约定为「第 1 届」；同届同站冲突需明确拒绝/幂等语义；多届并存使 UI 从单槽变列表；未选中届的可查询入口；与 baseline 切换点共用状态锁。
- **验证方法（实施阶段）**：隔离库构造两届同序号站、重复导入、离线补发；浏览器构造切换当前届、查询未选中届；断言不静默合并/覆盖。
- **重新评估触发条件**：① 届次列表/指针/查询入口的实现与测试成本明显超过单届方案；② 资源点/容量因多届数据增长超预算（联动 V3）；③ 平台无法可靠支持按 uid 的事件去重（联动 V1）；④ 真实玩家并不使用「多届续赛」。触发时**重新评估但不得静默合并或覆盖不同届次站次**，需回到用户决策。
- **结论**：**设计范围定案完成（设计层通过）；实现可行性未验证**（本轮不写产品代码）。
- **对设计的影响**：Q8 规则保持；新增触发条件写入风险与未决事项。
- **尚需用户 / 平台配合**：实施阶段的资源预算（V3）。**16:35 已定、16:41 文案与幂等定案**：旧单槽档作为历史届次导入，界面**统一显示"第 1 届（历史导入）"**；`season_id=legacy-<size>-<固定标识>`（旧档来源 key + 首次导入服务端 UUID，一次固定、不随进度重算）；同账号/同 size/同源 key 重复导入为 no-op、不生成第二个届次；不推断玩家实际第一届。见设计 §4.4.3 / AC-23 与[可行性分析 §8.4](2026-12-17-account-number-username-feasibility.md#84-锦标赛历史届次文案与幂等口径定案)。

---

## V7 当前应用状态

- **验证方法**：云端只读 inspect / activate reuse、只读 `user_list_end_users`、数据库只读自检；未开启/关闭任何 Provider，未发送短信，未产生任何费用。
- **环境与日期**：2026-12-17 16:09–16:10 云端只读；16:26 用户提供的 WorkBuddy 设置界面截图（只读观察）。
- **证据来源 / 可复现步骤**
  - `inspect`：`activated=true`、`billingStatus=normal`、`lifecycleState=active`；`paymentConfigurationLinks` 返回配置入口链接（本轮未打开，因为它属于付费/配置面）。
  - `activate reuse`（不改变配置、不二次确认）：`provisionStatus=assigned`、`publicConfig` 含 `endpoint`/`oauthRelayBaseUrl`/`publishableKey`/`resourceId`。
  - `user_list_end_users` → `[]`。
  - 数据库只读：PG 17.11、当前角色 `cloudbase_postgres_postgres_8ivzd4tg`（非超级用户，沿用既有探查）。
  - 用户截图（16:26，界面观察）：「资源点已用 0.0%」；四项登录方式均「已开启」。官方页面说明管理页可查看已用资源点、明细与剩余刷新天数，数据每小时更新；截图只显示**已用比例**，不含额度绝对值、会员档、各计费项明细或 Provider 明细状态。截图面板未显示应用 ID，**不能确认就是本应用**。
  - **会员档位、资源点余额/额度、Provider 的 `enabled/configured/state`、回调域名登记**：模型可调用工具**未提供**读取端点；用户截图只提供界面层有限信息，不能替代上述明细。
  - 短信送达/费用：未测试；官方文档只说明按条计费，且需用户授权测试号码与费用。
- **结论**
  - 云服务可用状态：**通过**（normal/active/assigned，只读确认）。
  - Provider 开关：**已开启（截图观察，应用归属未确认；非 Provider 明细验证）**。
  - 资源点：仅观察到「已用 0.0%」；会员档/额度/余额/明细：**未验证**。
  - 回调域名与短信送达/费用：**未验证（且未授权，不自行产生费用）**。
- **对设计的影响**：V7 的多数子项仍是实施前置；不得据「已用 0.0%」推断额度充足，也不得据开关/`followMode`/`billingStatus=normal` 推断登录可用。
- **尚需用户 / 平台配合**：确认截图面板归属；在管理页读取当期资源点**绝对值与额度**、会员档和计费项明细；Provider 卡片明细；回调域名；如需短信测试，用户指定号码并确认按条计费授权。

---

## 8. 汇总表

| 项 | 结论 | 关键依据 | 对实施的影响 |
| --- | --- | --- | --- |
| 17:13 密码存储 B1 | **阻塞** | 云端只读：扩展仅 plpgsql、哈希仅 md5/sha256（快速哈希）、无慢哈希；平台密码服务须 email/phone | 加盐 SHA-256 撤回；不自实现密码学；见[安全审查 §2](2026-12-17-game-account-security-review.md#2-密码存储重新评估阻塞项-b1) |
| 17:13 身份会话 B2–B5 | **阻塞/未验证** | 表对 anon/authenticated 有 ACL；RPC 全 DEFINER 无 uid 归属；平台会话无法用于自建账号；令牌/防爆破未验证 | 隔离库 20/20 非云端安全验证；见[安全审查 §3](2026-12-17-game-account-security-review.md#3-身份与会话链路核实阻塞项-b2b5) |
| 17:13 玩家体验 B6 | **阻塞（设计）** | 初始/自设密码衔接、恢复码一次性与会话撤销未定案 | 见[安全审查 §4](2026-12-17-game-account-security-review.md#4-玩家体验初始密码与自设密码的衔接阻塞项-b6) |
| V1 机制层 | **通过（机制演示）** | 隔离库 6/6 + 20/20 | 仅证明流程可跑通，不是安全验证，不得据此放行 |
| V1 本应用云端 | **未支持** | RPC 明文 `p_player_key` + `SECURITY DEFINER`，无 uid 归属 | **实施阻塞** |
| V1 自建登录端到端 | **未验证且被 B1/B5 阻塞** | 无会话签发/撤销与可信口令存储 | **实施阻塞** |
| V2 官方能力 | **文档说明（非本方案）** | 四种平台登录方式为文档能力；17:00 已改为游戏侧自生成账号 | WorkBuddy Provider 开关与本方案无关 |
| V2 开关界面 | **已开启（截图观察，归属未确认）** | 16:26 截图四项均「已开启」；未显示应用 ID/明细/入口 | 不等于本应用登录可用 |
| V2 本应用应用级开通/回调/真实登录 | **未验证** | 无 Provider 端点；`followMode` 仅间接信号 | 不得声称登录可用 |
| V3 5 版容量 | **未验证（有估算方法）** | 官方单价 + 未知本应用档位/快照体积 | 实施前置，5 版暂定 |
| V4 边界定案 | **17:13 修订：阈值降级为提示，不作自动丢弃（B7）** | 公式未经真实数据验证，上界误判停车/低速合法慢成绩；结构校验仍为硬门槛 | 保留原始记录+标记，按[安全审查 §5.3](2026-12-17-game-account-security-review.md#53-后续验证方式启用阈值前必须完成)真实数据校准；不证明成绩真实 |
| V5 逐表 CSV | **文档说明 / 本应用未验证** | 管理页导出入口；暂停不可导出 | 不是灾备 |
| V5 整库导出/恢复 | **不支持（工具面）/ 未验证（产品层）** | 无工具端点；底层 CloudBase 有回档说明 | 整库灾备未解决 |
| V6 届次方案 | **设计层通过；实现未验证** | 单槽无届次 ID，需新增事件与指针 | 触发条件已定义；16:41 定案"第 1 届（历史导入）"、`season_id=legacy-<size>-<固定标识>`、同源重复导入 no-op |
| V7 云服务状态 | **通过** | normal/active/assigned | 可继续只读操作 |
| V7 Provider 开关 | **已开启（截图观察，归属未确认）** | 16:26 截图四项均「已开启」；无明细状态 | 不等于 Provider 健康或登录可用 |
| V7 会员/额度/明细/回调/短信 | **未验证** | 截图仅「已用 0.0%」；端点与管理页明细不可达；未授权付费 | 实施前置 |

## 9. 清理说明

- **云端**：本轮只执行只读查询与 `inspect`/`activate reuse`（幂等复用绑定，未改变配置）；17:13 只读核实仅 `db_exec_sql mode=read`（`pg_extension`/`pg_proc`/`pg_class`/`pg_policies`），**未执行任何 `mode=write` / `mode=migrate`**，生产数据未改动，无测试数据写入云端，因此无需云端清理。
- **本机隔离库**：旧 RLS 机制测试用 `test-uid-A` / `test-uid-B` 合成账号与合成行，测试后执行 `DROP SCHEMA IF EXISTS od_v1_test CASCADE`、`DROP ROLE IF EXISTS od_v1_anon, od_v1_auth`，并 `pg_ctl stop` 停止 55432 端口实例。17:00 自生成账号测试使用 `tests/account-profile-isolation.cjs`，端口 55437、数据目录 `/tmp/od-game-account-test-20261217`，脚本结束时 `pg_ctl stop` 并删除该临时目录；该脚本进入项目目录，只含合成数据。
- **浏览器 / 付费**：未发起真实登录、未打开付费配置链接、未发送短信、未产生费用；16:26 用户截图为本地图片文件，仅作只读观察，未上传到云端、未触发任何配置变更。用户提供的游戏域名 `https://overdrive-nightshift-63026.app.workbuddy.host/?sharecode=QRQW5M6N5G` 本轮未做登录/写入测试。
