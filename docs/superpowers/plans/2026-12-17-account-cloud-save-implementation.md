# 账号与云存档 · 最小方案实施记录（2026-12-17 17:30 +08；17:4x 生产实施与部署）

> **状态：本地/隔离库实施 + 生产云端建表/权限/受控验证 + 前端接入部署均已完成（用户授权"含前端接入并部署"）。生产会话/限流/隔离的受控验证已用合成账号实测通过并清理，但真实双设备端到端、令牌服务端日志行为、容量费用仍未验证，不声称这些项已通过。未产生费用。**
> 关联：[最小实现方案 v2](2026-12-17-account-cloud-save-minimal-implementation.md)、[设计](../specs/2026-12-17-account-cloud-save-design.md)、[安全审查](2026-12-17-game-account-security-review.md)、[决策讨论](../discussions/2026-12-17-account-cloud-save-decisions.md)、[迁移 SQL 006](../database/006_game_account_cloud_save.sql)、[回滚 006](../database/006_rollback.sql)。

## 0. 生产实施与部署（17:4x，用户授权后执行）

**用户决策**：在"仅建表 / 含前端接入并部署 / 先写前端代码 / 先出核对表"四选项中选 **"含前端接入并部署"**。以下均为实际执行结果，非计划。

### 0.1 生产建表与权限（应用 `wbapp_pq3cvTrWXlXG5n1SZoB8z1`）
- 迁移 SQL 落盘：[006_game_account_cloud_save.sql](../database/006_game_account_cloud_save.sql)（22 条语句，逐条 `mode=migrate` 执行）；回滚：[006_rollback.sql](../database/006_rollback.sql)。
- 建成：序列 `account_no_seq`（START 10000）+ 5 表（`game_account/game_session/auth_attempt/cloud_save/cloud_save_history`）+ 11 函数（3 辅助 + `resolve_session` + 7 业务 RPC）。
- **权限复核发现并处置**：云端 `ALTER DEFAULT PRIVILEGES` 自动给新表授予 `anon=r`、`authenticated=arwdDxtm`。已对 5 表逐条 `REVOKE ALL ... FROM anon, authenticated`，复核后 ACL 仅剩 `service_role` + owner，5 表 `relrowsecurity=true`。这关闭了"客户端绕过 RPC 直连表"的门 1。
- 函数复核：8 个业务 RPC（含 `resolve_session`）均 `prosecdef=true` + `search_path=public`；3 个纯计算辅助函数 `secdef=false`（正确，不访问表）。
- **现有对象未变**：每日挑战 5 表行数保持 `challenges=21 / daily_best=1 / entries=6 / leaderboard=0 / submissions=1`，4 个原 RPC 定义未改。

### 0.2 受控功能验证（合成账号，验证后已清理）
用 2 个 `TEST` 前缀合成账号（10000/10001）在生产实测，通过后按外键顺序删除并复位序列至 10000（`is_called=false`，首真实账号仍为 10000）。结果：

| 场景 | 实测结果 |
| --- | --- |
| 创建账号 | 编号 10000/10001；访问码/恢复码各 43 字符 base64url；只存哈希 |
| 错误凭证 | 返回 `INVALID_CREDENTIAL`，`fail_count` 落库=1（确认限流缺陷修复在生产生效，不再被事务回滚） |
| 正确登录 | 签发令牌，7 天过期；令牌只存哈希 |
| 会话撤销 | `session_revoke` 后 `resolve_session` 返回 null |
| 上传/下载 | 上传 version=1；A 下载读到自身存档；B 下载 `EMPTY`（跨账号隔离）；旧版重复传返回 `STALE_EXPORT` |
| 恢复码 | 重置返回新访问码+新恢复码（v2）；旧访问码失效、旧令牌 null；新恢复码可再轮换（v3）；旧恢复码拒绝（`DATABASE_42501 INVALID_RECOVERY`） |
| 清理后基线 | 5 表全 0 行；序列下一值 10000 |

### 0.3 前端接入与部署
- `overdrive.html`：新增顶栏"账号"按钮（窄屏压缩为 44px 图标，隐藏竖屏意义小的沉浸按钮以保证可点区）、独立账号弹窗（创建/登录/改用户名/上传/恢复/导出/退出/恢复码重置）、覆盖确认弹窗、独立 JS 模块（Web Crypto SHA-256 生成 64 位 payload_hash；凭证仅经 RPC body，不写 URL/控制台；会话令牌仅存 localStorage；存档导出覆盖全部 `nightshift-*` 键但排除身份/队列键）。
- 构建脚本 `tests/build-deploy.cjs`（保守压缩，保护 script/style 内部文本，脚本内容零改动）→ `.deploy-overdrive/index.html`。
- **本地回归**：`tests/account-ui.cjs` 全流程通过（含 URL 卫生、离线降级）；每日挑战 `daily-page.cjs` 通过；设备验证 `device-verification.cjs` 34/34。修复了新增按钮导致的窄屏溢出回归（320/390/402px 复测无溢出）。
- **部署**：复用 appId，`verified=true`，链接不变 `https://overdrive-nightshift-63026.app.workbuddy.host/?sharecode=QRQW5M6N5G`。线上 HTML 哈希 `7b8c9556…` 与本地部署版一致（无缓存残留）。
- **线上只读验证**：真实浏览器打开，账号入口/每日按钮/SDK 均正常、无脚本错误；只读 RPC `current_challenge` 返回真实赛题（id=3）、`resolve_session` 对无效令牌返回 null。**未创建真实账号、未写玩家数据。**

### 0.3b 18:2x UI 视觉修复与复部署（用户授权"应用并重新部署"）
- 用 Playwright + Chrome 对账号弹窗做真实浏览器截图/几何诊断：自动化 34/34 与账号 UI 全流程均通过，但发现**视觉瑕疵**（非功能阻塞）：关闭按钮 `.icon` 未固定宽度，被 `.careerHead` 的 `justify-content:space-between` 拉伸到 220–278px 宽 × 44px 高，把标题「账号与云存档」挤成两行；实测标题与按钮不重叠、弹窗 `overflow-y:auto`、横屏底部按钮可达。
- 修复：仅加一行 CSS `#accountClose{flex:0 0 44px;width:44px;min-width:44px}`（全局 `.icon` 中仅 `#panel .panelTools .icon` 固定了 44px，账号弹窗漏了同样约束）。浏览器临时注入验证：竖屏标题高 69px→35px、横屏 51px→26px，关闭按钮回到 44×44 圆形，标题单行。
- 重建部署产物（[build-deploy.cjs](../../tests/build-deploy.cjs)，保守压缩）→ 新哈希 `d0d0b138…`（源码 288915B / 部署 286937B / gzip 106310B）；源码与部署版全套回归通过（account-ui、device-verification 34/34、daily-page）。
- 复部署 sites_deploy（复用 appId、`userAskedToPublish=true`、`verified=true`）：链接不变，线上哈希 `d0d0b138…` 与本地一致（绕缓存参数核对）。原哈希 `7b8c9556…` 为本次修复前版本。

### 0.5 18:4x 跨设备端到端 + 令牌日志静态审计（用户要求"跑一遍"）
用户要求把此前列为待验证的"真机双设备"和"令牌服务端日志"跑一遍。诚实边界先说明：助手无实体设备、无平台日志查询工具，因此做的是**真实线上 + 真实 SDK + 真实 RPC 的跨设备端到端**（非实体真机）与**代码层静态审计**（非网关日志）。

**A. 跨设备端到端（真实云端，12/12）**：脚本 `/tmp/od-e2e-dualdevice.cjs`，三阶段串行、每阶段独立 Chrome browser（各自隔离 localStorage = 不同设备）。真实线上 URL + CDN SDK 0.1.4 + 真实 RPC，用合成 `TESTE2EA0001` 账号：
- 阶段 A：创建账号并一次性展示编号/访问码/恢复码 → 写本地存档 → 编号+访问码登录 → 上传得云端第 1 版 → 再次上传弹覆盖提示 → 退出登录。
- 阶段 B（全新 browser/设备）：确认初始无会话 → 同编号+访问码登录 → 写不同本地存档 → 恢复前弹覆盖确认 → 恢复出 A 上传的存档（marker 与 level 校验一致）。
- 阶段 C：用 A 的旧 token 直接 `resolve_session` → 返回 null（退出撤销生效）。
- 通用：三阶段所有请求 URL 无访问码/恢复码/令牌；无页面脚本错误。
- 过程修正：两个覆盖提示检查最初因"点后立即判断、对话框尚未由 RPC 异步弹出"误报 FAIL，改为 `waitForFunction(acConfirm.open)` 后 12/12 通过（产品逻辑本身正确）。
- 网络注意：Playwright 里 `waitUntil:'domcontentloaded'` 被 CDN 脚本阻塞超时，改 `waitUntil:'commit'` + 等 `#accountButton` 显现；两个 context 并存会资源竞争，故改串行独立 browser。

**B. 令牌日志静态审计（只读）**：
- 表字段：`game_account` 仅 `access_salt/access_hash/recovery_salt/recovery_hash`，`game_session` 仅 `token_hash`，`cloud_save(_history)` 存 payload，均无明文令牌/访问码/恢复码字段。
- 函数体：11 个函数（`account_create/login/set_username/session_revoke/recovery_reset/save_upload/save_download/resolve_session/new_secret/hash_secret/token_hash`）正则表达式扫描，全部无 `RAISE NOTICE/LOG/WARNING/INFO/DEBUG`、无在 RAISE 中拼接令牌/凭证 → 数据库函数代码层不会把令牌写进服务端日志。
- 边界：平台 HTTP 网关访问日志是否记录 RPC 请求体，助手无对应工具，**未验证**；前端已保证凭证不进 URL / 控制台（本轮再次由三阶段 URL 卫生检查佐证）。需在云端控制台日志侧人工核实。

**清理与基线**：合成账号 10001（首轮）/10002（重跑）均按外键顺序精确删除（cloud_save_history→cloud_save→game_session→auth_attempt→game_account，均带 username='TESTE2EA0001' 条件）；账号表回到测试前 1 个真实账号（10000，用户名"1"，18:38 由玩家创建，未触碰），5 张账号表全 0，每日挑战 21/4/13/8 与测试前一致。序列停在 10002 不回退，下个真实账号为 10003，无冲突。

### 0.4 后续验证清单（用户实体设备 / 待核实，本轮未做）
- 两真机同编号登录 → 上传 → 另一设备恢复 → 覆盖提示 → 退出后旧令牌失效 → DevTools 确认凭证不进 URL/日志。
- 令牌是否进服务端日志（需在云端日志侧核实，本轮未验证）。
- 容量/费用（payload 上限 + 5 版保留成本，V3 未核实）。
- 排行榜遗留表 `leaderboard` 匿名可 INSERT 问题：本轮未改生产权限，另行决定。

## 1. 本轮决策与文档统一（实施前置）

用户 17:30 决策：**采用系统生成的随机访问码代替玩家自设密码**；访问码与恢复码**独立生成**；恢复码一次性使用、用后失效并生成新码；两者都丢失明确提示无法保证找回。实施前按要求统一了文档矛盾：

| 矛盾 | 统一后口径 | 落点 |
| --- | --- | --- |
| "初始密码/自设密码/加盐 SHA-256" | 系统高随机访问码，非玩家自设；SHA-256 因高熵可用 | 方案 v2 §0/§2/§4；可行性 §10.2；设计头部 17:30 声明 |
| "恢复码即访问码" | 独立恢复码、一次性、用后失效并轮换 | 同上 |
| "128-bit 随机" | 单 UUID v4 = 128 位长度、**122 位熵**；双 UUID = 244 位源熵 | 方案 v2 §2 |
| `credential/p_password/p_recovery` 混用 | 统一 `p_account_no/p_access_code/p_recovery_code/p_token/p_expected_version/p_payload` | 方案 v2 §4.3；RPC 定义 |

## 2. 随机源与熵（实测）

- 云端只读实测：`gen_random_uuid()` 可用、`sha256(bytea)` 可用；**`gen_random_bytes()` 不存在**；`random()` 存在但非密码学安全，禁止用于凭证。
- UUID v4 结构实测：version nibble = `4`（固定，损 4 位）、variant nibble = `a/b`（固定 `10`，损 2 位）→ **单 UUID 实际熵 122 位**。
- 凭证生成：`new_secret() = base64url(sha256(uuid1‖uuid2))`，源熵 **244 位**，输出 256 位摘要 → 43 字符 base64url（无 `=`）。访问码、恢复码、会话令牌各自独立调用生成。
- 存储：访问码/恢复码各用独立 UUID v4 盐，`sha256(盐‖明文)` 存 64 位 hex；会话令牌只存 `sha256(令牌)` 作 token_hash。明文只在生成/登录响应返回一次，不落库、不进 URL、不进 body 之外的日志字段（日志实际行为待云端验证）。

## 3. 实施产物（本地文件，非生产）

| 文件 | 内容 |
| --- | --- |
| `tests/game-account-cloud-save.cjs` | 建表（5 张）+ 序列 + 8 个函数（new_secret/hash_secret/token_hash/resolve_session + 7 个业务 RPC）的 SQL 定义模块；可直接跑 |
| `tests/game-account-cloud-save-verify.cjs` | 隔离库全流程验证（31 项） |
| `tests/account-save-ui-logic.cjs` | 覆盖提示/本地导出/凭证不写 URL 的前端纯逻辑验证（9 项） |

RPC 清单（参数已统一）：`account_create(p_username)`、`account_login(p_account_no,p_access_code)`、`account_set_username(p_token,p_new_username)`、`session_revoke(p_token)`、`recovery_reset(p_account_no,p_recovery_code)`、`save_upload(p_token,p_expected_version,p_payload_hash,p_payload)`、`save_download(p_token)`，另 `resolve_session(p_token)` 供内部解析 uid。

## 4. 隔离库验证结果（真实执行）

### 4.1 账号与云存档全流程 31/31 通过（`node tests/game-account-cloud-save-verify.cjs`）

| 组 | 结果 |
| --- | --- |
| 建表与 RPC 定义 | 5 表 + 7 RPC 建好 |
| 编号与凭证 | 编号 10000/10001 唯一；访问码/恢复码均 43 字符 base64url、两两不同；不明文落库、只存 64 位 hex |
| 错误凭证与限流 | 错误码拒绝；连续失败计数落库并触发 15 分钟阻塞；阻塞期正确码也被拒 |
| 登录与会话 | 正确码签发令牌+7 天过期；令牌只存哈希 |
| 用户名 | 可改、非法值（空格/超长）拒绝、A 改不影响 B |
| 上传/隔离/恢复 | 首传版本=1；旧版本重复传返回 `STALE_EXPORT`；另一设备登录同编号可恢复；B 读不到 A 存档（隔离）；带正确版本覆盖成功、旧版入 history |
| 会话撤销/过期 | 退出撤销后令牌失效；过期令牌被拒 |
| 恢复码 | 重置返回新访问码+新恢复码；旧会话全失效；旧恢复码/旧访问码均失效；新码可用且可再次轮换（版本递增） |
| history 上限 | 连续覆盖后最多保留 5 版 |
| 参数校验 | 非法 payload_hash 长度被拒 |

**实施中修复的真实缺陷**：`account_login` 原用 `RAISE EXCEPTION` 报错，会把同事务内写入的失败计数回滚（实测 `auth_attempt` 为空 → 限流失效）。改为返回 `status` JSON（`INVALID_CREDENTIAL`/`LOGIN_BLOCKED`/`OK`）后，计数正确落库、限流生效。此缺陷在隔离测试第 6 项暴露并修复后复测通过。

### 4.2 前端纯逻辑 9/9 通过（`node tests/account-save-ui-logic.cjs`）
本地导出包含全部 `nightshift-*` 键并排除无关键、标记格式版本；首次上传（云端空）不提示覆盖、云端有存档且版本不同才提示、版本相同不提示；凭证与令牌进入 RPC body、不出现在 URL。

### 4.3 离线与每日挑战回归（只读核对）
- 本轮**未修改 `overdrive.html`**：`playerKey()`、本地存档读写（4268–4296、4394–4396、4711、5221–5250）、`claim_entry`/`submit_result`/`current_challenge`/`my_rank` 调用（5268/5357/5369/5371/5432）与离线队列保持原样。
- 本轮**未修改生产云端**任何表/函数/ACL/策略（17:2x 只读核对的 21/1/6/0/1 行数与 4 条 RLS 策略为基线）。
- 结论：离线游玩与每日挑战在代码与数据层面未被本方案触碰；真实端到端回归须在生产部署后执行（见 §6）。

### 4.4 浏览器验证要求（记录，本轮未执行真机）
- **移动端**：Chrome 竖屏 + 横屏各验证：创建账号、编号+访问码登录、上传前覆盖提示、恢复前覆盖提示、本地导出下载、退出登录。
- **PC 常规浏览器**：同流程 + 凭证不出现在地址栏/请求 URL（DevTools Network 核对）。
- 已有设备矩阵与 A–H 验证组见[每日挑战真机验证清单](2026-12-17-daily-challenge-device-verification.md)；账号功能部署后需扩展同类清单。真机 GPU 帧率、实际双设备云恢复待实体设备执行。

## 5. 风险与边界（生产实施后更新）
- 生产会话/限流/隔离已用 2 个合成账号受控实测通过（见 §0.2），但这是**受控合成验证**，不等于真实双设备端到端；真实账号长期使用行为仍待观察。
- 令牌是否进服务端日志：**未验证**，需在云端日志侧核实（前端已保证不写 URL/控制台）。
- `account_login` 失败计数用返回 status 落库，限流生效；阻塞窗口为 5 次/15 分钟，阈值未经真实攻击测试。
- 容量/费用（V3）：payload 上限与 5 版保留的容量成本未核实。
- 排行榜遗留表 `leaderboard` 匿名可 INSERT：单独记录在本方案 v2 §3，**本轮未修改生产权限**。
- 云存档不等于备份；沿用备份方案边界。
- 回滚：执行 [006_rollback.sql](../database/006_rollback.sql) 删除 11 函数 + 5 表 + 序列即可回滚，不影响现有每日挑战对象（生产实施前已导出 `pg_proc`/`pg_class`/`pg_policies`/行数基线，见 §0.1）。

## 6. 生产操作执行记录（原清单，现全部已执行）

原"待授权"7 步已于 17:4x 按用户授权全部执行，逐项结果见 §0：
1. 建表与函数 —— 已完成（§0.1，迁移 006）。
2. 权限 —— 已完成（§0.1，含处置自动 ACL 泄漏）。
3. 只读复核 —— 已完成（§0.1，RLS/SECDEF/现有对象基线）。
4. 受控功能验证 —— 已完成并清理（§0.2）。
5. 前端接入与部署 —— 已完成（§0.3，哈希 7b8c9556…；§0.3b 18:2x UI 修复后复部署，当前哈希 d0d0b138…）。
6. 端到端 —— **部分完成**：线上只读 RPC 连通性已验证（§0.3）；真实双设备端到端与抓包需用户实体设备（§0.4）。
7. 回滚预案 —— 已落盘 006_rollback.sql（未实际回滚）。

## 7. 结论（生产实施后）
- **已完成**：方案 v2 统一口径；随机源与熵实测；隔离库 31/31 + 前端逻辑 9/9；生产建表/权限/受控验证（合成账号全流程通过并清理）；前端接入部署（账号 UI 全流程 + URL 卫生 + 离线降级 + 每日挑战 34/34 回归）；线上只读 RPC 连通性。
- **待用户实体设备验证**：双设备同编号上传/恢复、覆盖提示、退出后旧令牌失效、DevTools 凭证不进 URL/日志、真机 GPU 帧率。
- **待核实**：令牌服务端日志行为、容量费用（V3）、排行榜遗留表权限收紧（另行决定）。
- 部署链接与线上哈希见 §0.3；回滚脚本见 §6。
