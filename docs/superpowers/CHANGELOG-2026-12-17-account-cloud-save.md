# 变更说明：账号与云存档（2026-12-17）

> 提交 `826c38c` · 应用 `wbapp_pq3cvTrWXlXG5n1SZoB8z1` · 状态：**已上线**
> 面向团队同步。全文区分「已实测 / 已部署 / 未验证」，未验证项不声称通过。

---

## 一、这次改了什么（TL;DR）

为游戏新增「游戏侧自生成账号 + 云存档」能力：玩家无需手机号、邮箱或第三方账号，即可创建一个从 **10000** 起编号的账号，获得系统生成的**访问码**与**恢复码**；登录后可以把本机游戏进度手动上传到云端，或在另一台设备用「编号 + 访问码」登录恢复。

该能力与原有每日挑战 / 排行榜**完全解耦**，不改变原有玩法、数据结构与线上成绩。

## 二、为什么做

- **目标**：让玩家跨设备保留生涯、车库、锦标赛、竞速个人最佳、地图收藏等进度，同时不引入手机号 / 邮箱 / 第三方账号。
- **平台约束**：WorkBuddy 托管云只支持邮箱 / 手机 OTP / OAuth 登录，不支持编号 / 用户名 / 匿名登录；云端仅有 `plpgsql` 扩展，哈希仅 `md5` / `sha256`（无 `pgcrypto` / bcrypt / argon2）。
- **方案取舍**：因此采用「**服务端生成高熵随机访问码 + 服务端会话表 + SHA-256**」的最小方案，而非玩家自设人类密码——后者在没有慢哈希的环境下不安全。访问码 / 恢复码各自独立、恢复码一次性使用。

## 三、玩家可见的变化

- 页面顶栏新增「**账号**」按钮；窄屏压缩为 44px 图标并隐藏沉浸按钮，避免工具栏溢出。
- 账号弹窗支持：创建账号、编号 + 访问码登录、改用户名、上传存档、恢复存档、恢复码重置、退出登录、本地导出。
- **覆盖确认**：当云端已有存档且版本不同时，上传 / 恢复前弹出确认，防止误覆盖。
- **本地导出**：一键下载包含全部 `nightshift-*` 存档键的本地备份（排除身份 / 队列键），带格式版本标记。
- 凭证只经 RPC 请求体传输，**不写入 URL、地址栏或控制台**；会话令牌只存本地 `localStorage`。
- 离线游玩、每日挑战入口与榜单保持原样。

## 四、服务端变更

- **新建对象**：序列 `account_no_seq`（`START 10000`）+ 5 张表（`game_account` / `game_session` / `auth_attempt` / `cloud_save` / `cloud_save_history`）+ 11 个函数（3 个计算辅助 + `resolve_session` + 7 个业务 RPC）。
- **业务 RPC（8 个，均 `SECURITY DEFINER` + `search_path=public`）**：
  `account_create`、`account_login`、`account_set_username`、`session_revoke`、`recovery_reset`、`save_upload`、`save_download`、`resolve_session`。
- **权限收紧**：云端默认权限会自动给新表授予 `anon` / `authenticated` 读写；已对 5 张表逐表 `REVOKE ALL`，复核后 ACL 仅剩 `service_role` + owner，5 张表均开启 RLS——关闭了客户端绕过 RPC 直查表的通道。3 个纯计算辅助函数保持 `secdef=false`（正确，不访问表）。
- **既有对象零改动**：每日挑战 5 张表行数保持 `challenges=21 / daily_best=1 / entries=6 / leaderboard=0 / submissions=1`，原有 4 个 RPC 定义未变。

## 五、验证结论

| 验证项 | 环境 / 方式 | 结果 |
| --- | --- | --- |
| 账号与云存档全流程（31 项） | 本机隔离库合成账号 | ✅ 31/31 通过 |
| 前端覆盖提示 / 本地导出 / URL 卫生（9 项） | 纯逻辑测试 | ✅ 9/9 通过 |
| 设备布局 / 交互 / 降级 / 旋转（34 项） | Playwright，竖屏 + 横屏 | ✅ 34/34 通过；320/390/402px 无溢出 |
| 每日挑战页面回归 | `daily-page.cjs`，指向部署产物 | ✅ 通过 |
| 生产功能验证 | 2 个 `TEST` 合成账号，验后清理 | ✅ 创建 / 登录 / 限流落库 / 会话撤销 / 跨账号隔离 / `STALE_EXPORT` / 恢复码轮换均通过 |
| 线上只读连通性 | 真实浏览器 | ✅ `current_challenge` 返回真实赛题（id=3）；无效令牌 `resolve_session` 返回 `null`；无脚本错误 |
| **跨设备端到端（18:4x）** | **真实线上 + 真实 SDK + 真实 RPC，3 个独立浏览器会话（隔离 localStorage）** | ✅ **12/12 通过**：A 建号上传（第 1 版）→ A 覆盖提示 → A 退出 → B 另一会话同编号登录 → B 恢复前覆盖确认 → B 恢复出 A 的存档 → 旧令牌 `resolve_session`=null → 三阶段 URL 无凭证、无脚本错误。**非实体真机** |
| **令牌服务端日志（18:4x 静态审计）** | **只读查云端 11 个函数体 + 5 张表字段定义** | ✅ **函数代码层无泄露**：11 个函数体均无 `RAISE NOTICE/LOG/WARNING`、无打印令牌/访问码/恢复码；5 张表只存 `token_hash` / `access_hash` / `recovery_hash` + salt，无明文字段。⚠️ 平台网关访问日志是否记录请求体，助手无日志查询工具，**未验证** |
| 实体真机（GPU 帧率 / 真实触控 / 真实网络切换） | 用户实体设备 | ⚠️ **未验证**（助手无实体设备；双会话端到端不等于真机） |
| 容量 / 费用（V3） | — | ⚠️ **未验证** |

跨设备端到端使用合成 TEST 账号（10001、10002），验后按外键顺序精确删除，账号表回到测试前的 1 个真实账号（编号 10000），5 张账号表全 0，每日挑战数据（4/13/8/21）与测试前一致。序列停在 10002（消耗的号码不回退，避免号码冲突）。**未写入任何真实玩家数据。**

> 实施中修复的一处真实缺陷：`account_login` 原用 `RAISE EXCEPTION` 报错，会把同事务写入的失败计数回滚导致限流失效；改为返回 `status` JSON 后计数正确落库，限流（5 次 / 15 分钟）生效。

## 六、发布信息

- 线上地址：<https://overdrive-nightshift-63026.app.workbuddy.host/?sharecode=QRQW5M6N5G>
- 应用 ID：`wbapp_pq3cvTrWXlXG5n1SZoB8z1`
- 复用原应用，`verified=true`，链接不变；**当前线上 HTML 哈希 `d0d0b138…`** 与本地部署产物一致（无缓存残留）。
- **未产生费用。**
- **18:2x UI 视觉修复复部署**：UI 验证时发现账号弹窗关闭按钮被 flex 拉伸到 220–278px 宽，把标题「账号与云存档」挤成两行（功能不受影响、按钮均可达）。给 `#accountClose` 加 `flex:0 0 44px;width:44px;min-width:44px` 后标题恢复单行、关闭按钮回到 44×44 圆形；源码与部署产物全套回归通过（账号 UI / 34/34 设备 / 每日挑战），重新部署后线上哈希由 `7b8c9556…` 更新为 `d0d0b138…`，链接不变。

## 七、安全设计要点

- 凭证为系统生成的随机访问码（43 字符 base64url），**非玩家自设**。随机源：两个 UUID v4 拼接（源熵 244 位）经 `sha256` 摘要；UUID v4 单个体实际熵 122 位。
- 只存哈希：访问码 / 恢复码各用独立 UUID 盐做 `sha256(盐‖明文)`，令牌只存 `sha256(令牌)`；明文仅生成 / 登录时返回一次，不落库、不进 URL、不进控制台。
- `gen_random_bytes()` 在云端不存在、`random()` 非密码学安全，均禁用；仅用实测可用的 `gen_random_uuid()` + `sha256`。
- 恢复码一次性使用，用后失效并轮换；访问码与恢复码**同时丢失时无法保证找回**（已在方案中明确该边界）。
- 会话过期 7 天；退出 / 改密 / 恢复重置均撤销旧会话；登录失败限流 5 次 / 15 分钟。
- 客户端绕过 RPC 直连表的通道已通过表级 ACL 关闭。

## 八、已知限制与待办

1. **待真机验证**：两设备同编号登录 → 上传 → 另一设备恢复 → 覆盖提示 → 退出后旧令牌失效；DevTools 核对凭证不进 URL / 请求日志；真机 GPU 帧率。
2. **待核实**：令牌是否进入服务端日志；容量 / 费用（payload 上限 + 5 版留存成本）。
3. **遗留项**：历史空表 `leaderboard` 对匿名仍有 `INSERT` 权限且 RLS `with_check=true`（每日榜单 `daily_best` 无法绕过 RPC 直写，不受影响）。本轮**未改生产权限**，是否收紧另行决定。
4. 云存档不是备份，沿用既有备份方案的边界说明。

## 九、回滚

执行 [`database/006_rollback.sql`](database/006_rollback.sql) 删除 11 个函数 + 5 张表 + 序列即可回滚；不影响每日挑战对象。生产实施前已导出 `pg_proc` / `pg_class` / `pg_policies` / 行数基线。前端回滚可将部署产物换回上一版 `.deploy-overdrive/index.html` 并重新发布。

## 十、本次变更文件（提交 `826c38c`）

| 类别 | 文件 |
| --- | --- |
| 生产迁移 | `docs/superpowers/database/006_game_account_cloud_save.sql`、`006_rollback.sql` |
| 前端 | `overdrive.html`（含 18:2x 关闭按钮 44×44 修复）、`.deploy-overdrive/index.html`（重建产物） |
| 测试 | `tests/account-ui.cjs`、`tests/build-deploy.cjs`、`tests/daily-page.cjs`、`tests/device-verification.cjs` |
| 文档 | `docs/superpowers/README.md`、`plans/2026-12-17-account-cloud-save-implementation.md`、`discussions/2026-12-17-account-cloud-save-decisions.md`、`specs/2026-12-17-overdrive-server-migration.md`、`.workbuddy/memory/2026-12-17.md` |

## 十一、相关文档

- [实施记录（生产部署细节）](plans/2026-12-17-account-cloud-save-implementation.md)
- [最小实现方案 v2](plans/2026-12-17-account-cloud-save-minimal-implementation.md)
- [技术设计](specs/2026-12-17-account-cloud-save-design.md)
- [安全落地审查](plans/2026-12-17-game-account-security-review.md)
- [决策讨论](discussions/2026-12-17-account-cloud-save-decisions.md)
