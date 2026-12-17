# 账号与云存档 · 基于当前平台能力的最小实现方案（v2 · 17:30 实施定案）

> **状态：v2 实施定案。用户 17:30 确认采用"系统生成的随机访问码"代替自设密码，并要求统一文档矛盾描述后实施。本版统一访问码/恢复码/RPC 参数口径，落地实施记录见[实施记录](2026-12-17-account-cloud-save-implementation.md)。**
> **本轮范围：先只读核实 + 文档统一，再在隔离/本地环境实施与验证；未在生产云端建表/改权限、未部署、未提交推送、未产生费用。**
> 关联：[设计](../specs/2026-12-17-account-cloud-save-design.md)、[安全审查](2026-12-17-game-account-security-review.md)、[可行性分析](2026-12-17-account-number-username-feasibility.md)、[V1–V7 验证](2026-12-17-account-cloud-save-v1-v7-verification.md)、[决策讨论](../discussions/2026-12-17-account-cloud-save-decisions.md)。

## 0. 本版统一口径（覆盖此前所有矛盾表述）

此前文档出现过四类矛盾，本版一次性统一；**凡旧文档与本节冲突，以本节为准**：

| 矛盾点 | 旧表述（作废） | 本版统一口径 |
| --- | --- | --- |
| 凭证形态 | "初始密码 / 玩家自设密码 / 加盐 SHA-256" | **系统生成高随机访问码**；不设玩家自设人类密码；访问码即登录凭证 |
| 恢复码关系 | "恢复码即访问码，丢失不可找回" | **独立生成恢复码**；用于重置访问码；**一次性使用、用后失效并生成新恢复码** |
| 随机熵 | "128-bit 随机" / "UUID 128 位" | 区分**长度**与**熵**：单个 UUID v4 = 128 位长度、**122 位随机熵**；访问码/恢复码/令牌由**两个 UUID 拼接（244 位源熵）**经 SHA-256 得到 256 位摘要 |
| RPC 参数 | `credential` / `p_password` / `p_recovery` 混用 | 统一参数名：`p_account_no`、`p_access_code`、`p_recovery_code`、`p_new_access_code`、`p_new_recovery_code`、`p_token`、`p_expected_version`、`p_payload`（详见 §4.3） |

**结论摘要**：
- 用户目标"自设人类密码"已由用户 17:30 **主动改为系统随机访问码**，慢哈希阻塞 B1 因此不再适用（高熵凭证无离线字典猜测问题，SHA-256 存储足够）。
- 会话签发/校验/撤销、账号数据隔离机制可行、云端未实现；本轮在隔离库实施验证，生产云端建表/权限/部署仅列清单待授权。
- 每日挑战与排行榜保持不动；匿名离线游玩不变。
- 排行榜直写检查：`daily_best` 无法绕过 RPC 直写；遗留空表 `leaderboard` 允许匿名 INSERT，单独记录、本轮不改生产权限。

## 1. 平台能力核实（四项）

档位：**平台正式支持**＝官方 SDK/管理契约列出；**实际测试**＝本轮/上轮云端只读 SQL 实测；**未验证**＝未文档化或未实测。应用 ID `wbapp_pq3cvTrWXlXG5n1SZoB8z1`。

| 能力项 | 档位 | 证据 | 对方案的影响 |
| --- | --- | --- | --- |
| PostgreSQL 17.11 + `SECURITY DEFINER` RPC + SDK `database.rpc/from` | 实际测试 | 云端 `pg_proc.prosecdef=true` ×4；前端 5268/5357/5371/5432/5369 | 新账号/存档用新表+新 RPC，不动现有四个每日 RPC |
| 密码哈希：仅 `plpgsql` 扩展、`md5`/`sha256` | 实际测试 | `pg_extension`/`pg_proc` 只读 | 自设密码 B1 阻塞；**改用高熵访问码后不再是阻塞** |
| 平台 Auth 密码/会话 API | 平台正式支持 | cloud-service 5.13.1 Auth reference | 绑定平台用户与 email/phone，与本方案无关，不复用 |
| 安全随机源 `gen_random_uuid()`（UUID v4）、`sha256(bytea)` | 实际测试 | 云端 `pg_proc`；实测 version nibble=4、variant=a/b | 访问码/恢复码/令牌的熵来源（见 §2） |
| `gen_random_bytes()` | **不可用（实际测试）** | 云端 `pg_proc` 无该函数 | 不依赖它；用双 UUID 拼接补足熵 |
| `random()` | 实际测试存在但**非密码学安全** | `pg_proc` 有 `random()` | **禁止**用于任何凭证/令牌生成 |
| RLS + 表 ACL | 实际测试 | 5 表 `relrowsecurity=true`、`relacl`、4 条策略 | 新表按 uid 隔离，仅走 RPC |
| 会话有效期/限流阈值/令牌是否入日志 | 未验证 | 未文档化、未实测 | 自建会话表+失败计数；日志风险标未验证、不写 URL |

## 2. 随机源与熵（用户指定：写明实际位数）

**实测事实**：`gen_random_uuid()` 产生 UUID v4，格式 `xxxxxxxx-xxxx-4xxx-[89ab]xxx-xxxxxxxxxxxx`：
- `version` nibble 固定为 `4`（损失 4 位）；
- `variant` nibble 为 `8/9/a/b`，即最高两位固定 `10`（损失 2 位）；
- **单个 UUID v4 实际随机熵 = 128 − 4 − 2 = 122 位**，不是 128 位。

**凭证生成口径（本地/隔离库实现，生产未部署）**：

| 项目 | 生成表达式（概念） | 源熵 | 输出形态 | 存储 |
| --- | --- | --- | --- | --- |
| 访问码 `access_code` | `base64url(sha256(uuid1‖uuid2))` | 两个 UUID v4 = **244 位** | SHA-256 摘要 256 位 → base64url 约 43 字符（无 `=` 填充） | 明文仅返回一次；库中只存 `sha256(独立盐‖访问码)` |
| 恢复码 `recovery_code` | 同上，**独立再生成两个 UUID** | **244 位** | base64url 约 43 字符 | 只存 `sha256(独立盐‖恢复码)`；一次性、用后失效轮换 |
| 会话令牌 `session_token` | 同上，登录时独立生成 | **244 位** | base64url 约 43 字符 | 只存 `sha256(令牌)` 作为 token_hash；明文仅返回一次 |

- 摘要输出 256 位，但**有效熵受输入限制为 244 位**（两次 UUID 拼接）；不宣称"256 位随机"或"128 位随机"。
- 每个凭证的盐是独立 UUID v4（122 位熵），与凭证本身无关，防彩虹表。
- **不把凭证写入 URL**：登录、重置、上传、恢复全部走 RPC 参数（请求体），客户端不拼进查询串、不写进 URL 相关字段、不进日志；客户端用会话内状态保存，退出清除。
- 高熵凭证下 SHA-256 足够：244 位源熵远超在线猜测可行范围；失败计数仅为在线限流，不作为"防数据库泄露后离线猜测"的依赖。

## 3. 排行榜直写检查（用户指定项）

**结论：每日榜单 `daily_best` 无法绕过 RPC 直写；遗留空表 `leaderboard` 可匿名直写，本轮不改。**

| 表 | 榜单数据源 | anon ACL | 写策略 | 能否绕过 RPC 直写 |
| --- | --- | --- | --- | --- |
| `daily_best` | ✅ 是 | `r`（仅 SELECT） | 无 INSERT/UPDATE/DELETE 策略 | **否** |
| `submissions`/`entries`/`challenges` | 间接/配置 | `r` | 无写策略 | **否** |
| `leaderboard` | ❌ 否（0 行、前端不引用、无 RPC 写） | `ar`（SELECT+INSERT） | `leaderboard_insert` `with_check=true` | **能** — 遗留面，单独记录 |

4 条 RLS 策略：`challenges_read_all`、`daily_best_read_all`（SELECT true）、`leaderboard_insert`（INSERT true）、`leaderboard_read_all`（SELECT true）。`entries`/`submissions` 无策略，RLS 默认拒绝，仅 `SECURITY DEFINER` RPC 可读写——这是榜单不可篡改的关键。前端只读 `daily_best`（5369），从不引用 `leaderboard`。

## 4. 最小实现方案

### 4.1 设计原则
1. **离线优先**：不登录照常游玩、`localStorage` 存档、匿名 `player_key` 与待提交队列保持现状。
2. **手动上传/恢复、不自动合并**：首期只做整份快照上传与下载覆盖。
3. **覆盖前提示 + 本地导出退路**：上传/恢复前先比对版本并弹窗确认，覆盖前允许导出本地 `nightshift-*` 为 JSON。
4. **账号与每日挑战解耦**：账号用独立新表/新 RPC；现有四 RPC 与五表不动。
5. **不碰生产**：本轮只在隔离/本地实施验证。

### 4.2 数据模型（新增表；本轮不建到生产）

- `game_account(uid UUID PK, account_no INTEGER UNIQUE, username TEXT, access_salt, access_hash, recovery_salt, recovery_hash, recovery_version INT, created_at, updated_at)` — 编号从 10000 起序列分配；`username` 匹配 `^[A-Za-z0-9]{1,16}$`、可改、仅展示、不参与认证。
- `game_session(token_hash TEXT PK, uid UUID, issued_at, expires_at, revoked_at)` — 只存令牌哈希；支持过期与撤销。
- `auth_attempt(account_no INTEGER, fail_count INT, first_fail_at, blocked_until)` — 登录失败计数/退避。
- `cloud_save(uid UUID PK, payload JSONB, version BIGINT, payload_hash TEXT, updated_at)` — 整份快照。
- `cloud_save_history(uid UUID, version BIGINT, payload JSONB, saved_at, PK(uid,version))` — 覆盖前留档，保留最近 5 版。
- 全部启用 RLS 按 `uid = 会话解析出的 uid` 隔离；`anon`/`authenticated` 不授写 ACL，一切经 `SECURITY DEFINER` RPC。

### 4.3 RPC 清单（统一参数名；本轮不建到生产）

| RPC | 参数 | 返回 | 身份来源 |
| --- | --- | --- | --- |
| `account_create` | `p_username` | `account_no` + `access_code` + `recovery_code`（均只显示一次） | 匿名创建 |
| `account_set_username` | `p_token, p_new_username` | bool | 会话令牌 |
| `account_login` | `p_account_no, p_access_code` | `token` + `expires_at` + `username` | 匿名，失败计数限流 |
| `session_revoke` | `p_token` | bool | 会话令牌（退出/改码后撤销） |
| `recovery_reset` | `p_account_no, p_recovery_code` | 新 `access_code` + 新 `recovery_code`；**旧恢复码失效、撤销全部旧会话** | 匿名 + 一次性恢复码 |
| `save_upload` | `p_token, p_expected_version, p_payload_hash, p_payload` | 新 `version`；`STALE_EXPORT` 表示版本冲突 | 会话令牌→uid |
| `save_download` | `p_token` | `payload` + `version` | 会话令牌→uid |

所有参数含义单一，不再出现 `credential`/`p_password`/`p_recovery` 等旧名。

### 4.4 覆盖保护与本地退路
- 上传前 `save_download` 读云端 `version/updated_at` 与本地比较 → 弹窗"云端存档更新于 X，将覆盖本机" → 确认后带 `p_expected_version` 上传。
- 服务端乐观锁：版本不符返回 `STALE_EXPORT`，提示重新比对。
- 恢复前弹窗"将用云端存档覆盖本机进度"，覆盖前把本地 `nightshift-*` 导出 JSON（`Blob` 下载）或保留别名。
- 计时影子 `nightshift-trial-v1*`、每日 `player_key`、待提交队列不纳入覆盖。

## 5. 玩家体验流程（首期）
1. 匿名离线游玩照旧；"账号"入口可创建账号 → 分配编号 + 生成访问码与恢复码 → 一次性展示，提示分别抄写保存。
2. 登录：编号 + 访问码 → 失败计数限流 → 成功签会话令牌（客户端安全存储，退出清除）。
3. 上传：登录后先读云端版本比对 → 弹窗确认 → 上传整份快照。
4. 恢复：另一设备登录同编号 → 弹窗确认 + 本地导出退路 → 下载覆盖。
5. 改用户名：登录后修改 `username`（仅展示）。
6. 退出/重置：撤销全部旧会话；新设备需重新登录。
7. 忘访问码：用恢复码重置 → 返回新访问码 + 新恢复码，旧恢复码立即失效，旧会话全撤销。
8. 两者都丢失：明确提示"无法保证找回"，不提供人工找回。

## 6. 风险清单

| 编号 | 风险 | 状态 | 缓解 |
|---|---|---|---|
| R1 | 人类密码慢哈希缺失 | 已规避 | 改高熵访问码；244 位源熵无离线猜测 |
| R2 | 令牌进日志/URL、无过期/撤销 | 未验证+待实现 | 令牌走 RPC 参数不进 URL；session 表存哈希+过期+撤销；日志待云端实测 |
| R3 | 登录失败无限流 | 未验证+待实现 | `auth_attempt` 计数+退避 |
| R4 | 绕过 RPC 直读/写账号或存档表 | 待实现约束 | RLS+不授 anon/authenticated 写 ACL+仅 SECURITY DEFINER RPC |
| R5 | 覆盖丢失本地进度 | 待实现 | 弹窗+乐观锁+本地导出 |
| R6 | 容量/费用未知 | 未验证 | 5 版上限+payload 上限；待 V3 |
| R7 | 遗留 `leaderboard` 匿名可 INSERT | 已核实 | 单独记录，本轮不改生产权限 |
| R8 | 云存档≠备份 | 已确认 | 沿用备份方案边界 |

## 7. 验证方法（本轮在隔离/本地执行）
- **V-A 隔离库**：两账号隔离、错误凭证拒绝、会话过期/撤销、恢复码一次性+重置后旧会话失效、上传恢复、版本冲突 `STALE_EXPORT`、改写用户名。
- **V-B 每日挑战回归**：现有四 RPC 函数体与五表结构未变；离线队列回补仍通过。
- **V-C 覆盖提示/本地导出**：本地导出函数 + 覆盖弹窗逻辑（前端/本地可验证部分）。
- **V-D 浏览器验证**：移动端 Chrome 竖/横屏 + PC 常规浏览器；真机 GPU 帧率与实际登录待实体设备。
- **V-E 生产云端**：仅列操作清单待授权，本轮不执行。

具体脚本与结果见[实施记录](2026-12-17-account-cloud-save-implementation.md)。

## 8. 本轮边界
- 云端只读核实随机源/权限；隔离/本地实施与验证；未建生产表、未改生产权限、未部署、未提交、未产生费用。
- 生产云端会话、限流、数据隔离端到端未验证，测试前不声称已安全可用。
- 排行榜遗留表匿名写入单独记录，本轮不修改生产权限。
