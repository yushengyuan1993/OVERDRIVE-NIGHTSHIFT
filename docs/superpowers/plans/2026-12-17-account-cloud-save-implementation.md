# 账号与云存档 · 最小方案实施记录（2026-12-17 17:30 +08）

> **范围：本地/隔离库实施 + 验证；未在生产云端建表/改权限、未部署 overdrive.html、未提交推送、未产生费用。生产端到端（会话/限流/隔离）未完成验证，本记录不声称已安全可用。**
> 关联：[最小实现方案 v2](2026-12-17-account-cloud-save-minimal-implementation.md)、[设计](../specs/2026-12-17-account-cloud-save-design.md)、[安全审查](2026-12-17-game-account-security-review.md)、[决策讨论](../discussions/2026-12-17-account-cloud-save-decisions.md)。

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

## 5. 风险与边界
- 生产云端会话、限流、数据隔离端到端**未验证**；隔离库 31/31 是机制与流程验证，不等于云端安全验证。
- 令牌是否进服务端日志：未验证，需部署后抓包/查日志。
- 容量/费用（V3）：payload 上限与 5 版保留的容量成本未核实。
- 排行榜遗留表 `leaderboard` 匿名可 INSERT：单独记录在本方案 v2 §3，**本轮未修改生产权限**。
- 云存档不等于备份；沿用备份方案边界。

## 6. 生产云端操作清单（本轮不执行，待用户授权）

> 以下步骤**尚未执行**。需用户明确授权后才在生产应用 `wbapp_pq3cvTrWXlXG5n1SZoB8z1` 执行；每步都需先备份现有对象定义与数据。

1. **建表与函数**：以迁移 SQL 形式创建 `game_account/game_session/auth_attempt/cloud_save/cloud_save_history` 与 8 个函数（define from `tests/game-account-cloud-save.cjs` 的 SQL_SCHEMA/SQL_RPC，改为生产 schema 与命名）。执行前导出 `pg_proc`/`pg_class` 基线用于回滚。
2. **权限**：5 表启用 RLS；`anon`/`authenticated` 不授写 ACL；仅 `service_role` 或 SECURITY DEFINER 函数可读写；函数 `SECURITY DEFINER` + 固定 `search_path`。
3. **只读复核**：断言 `relrowsecurity=true`、`prosecdef=true`、无写 ACL 泄漏；复核现有 4 RPC/5 表行数与定义未变。
4. **受控功能验证**：注入 2 个合成账号做建/登录/上传/恢复/撤销/重置，验证后立即清理合成数据；不写真实玩家数据。
5. **前端接入**：在 `overdrive.html` 接入账号入口与存档同步（含覆盖弹窗、本地导出）；重新压缩部署，线上哈希与回滚基线记录。
6. **端到端**：两真机登录同编号 → 上传 → 另一设备恢复 → 覆盖提示 → 退出后旧令牌失效 → 抓包确认凭证不进 URL/日志；每日挑战 claim→submit→my_rank + 断网队列回补回归。
7. **回滚预案**：保留建表前的对象定义与数据快照；删除新建表/函数即回滚（不影响现有每日挑战对象）。

## 7. 结论
- **已完成（隔离/本地）**：方案 v2 统一口径；随机源与熵实测；账号/会话/恢复码/存档/隔离全流程 31/31；前端逻辑 9/9；每日挑战与离线代码数据未被触碰。
- **待授权**：生产云端建表/权限/部署与端到端验证（§6）；排行榜遗留表权限收紧（另行决定）。
- **待验证（部署后）**：令牌日志行为、容量费用、真机双设备恢复、跨浏览器覆盖弹窗。
