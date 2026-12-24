# 好友目标首期：隔离库与浏览器验证记录

时间：2026-12-24 21:10–21:27（GMT+8），约 17 分钟。
状态：**隔离环境与浏览器专项通过**；发现 1 项产品交互缺陷并已修复复验；**未对线上数据库执行迁移，未构建、提交、推送或部署**。

依据：[首期计划](../plans/2026-12-24-friend-target-first-phase.md)、[实现交接](2026-12-24-friend-target-implementation.md)、[云端只读能力核对](2026-12-24-friend-target-readonly-capability-check.md)。

## 1. 实际验证环境

- **数据库**：本机回环隔离 PostgreSQL 18.4（`@embedded-postgres/darwin-x64` 临时集群 `/tmp/od-friend-pg-20261224:55435` 与 `/tmp/od-friend-pg-browser-20261224:55436`），按 001/003/002 基线 + `009_friend_targets.sql` 逐条执行，仅使用合成数据；不使用云服务、不触碰生产库。（云端为 PostgreSQL 17.11，版本差异项见未验证边界。）
- **浏览器**：桌面 Chrome（Playwright `channel=chrome`）+ 视口/触控模拟；浏览器页通过隔离模拟 SDK 桥接到隔离库的真实 RPC/REST（`anon` 或 `authenticated` 角色），验证真实 SQL RPC 返回与前端交互。**非实体手机实测**。
- **条件**：竖屏 402×776、横屏 776×402（`hasTouch/isMobile`）、PC 1280×800；未登录 / 合成登录会话（账号 10007 模拟 UI，仅隔离环境）；未写入真实玩家数据。

## 2. 隔离 PostgreSQL 验证（25/25 通过）

测试脚本：`tests/friend-target-isolated-db.cjs`；证据：`evidence/friend-target/db-isolated-verification.json`。

- `009_friend_targets.sql` 三个 DO 块逐条执行成功；`tests/friend-target-db.sql` 单语句执行通过，且其合成数据全部回滚（表行数与迁移前一致）。
- 新表 `friend_targets` 有主键、`source_submission_id UNIQUE`、`challenge_id` 外键、`target_ref` 十六进制检查、`time_ms>0`、RLS 开启、**0 条策略**、表级 ACL 仅 owner（无 anon/authenticated/PUBLIC 授权）。
- 两个 RPC 均为 `SECURITY DEFINER`、`search_path=pg_catalog, public`，仅 `anon`/`authenticated` 有 EXECUTE；返回字段严格白名单（`valid/ref/challenge_id/version/map_code/climate/time_ms/expires_at`），非法时仅 `valid=false, reason=TARGET_UNAVAILABLE`，无游客 key/提交 ID/令牌/轨迹字段。
- **并发**：8 个独立连接并发对同一来源创建，8/8 成功且同一 `ref`，`friend_targets` 仅 1 行；并发不同来源生成不同 `ref`。
- **冻结**：刷新 `daily_best` 为更快的新提交后，旧目标仍返回原冻结时间；重新创建同一榜单行产生新目标/新时间。
- **边界**：拒绝源成绩、源提交缺失、`daily_best.source_submission_id` 为空、时间不匹配、错误挑战、版本≠1、未开始/已结束挑战均不可创建；无效格式/空/不存在/过期 `ref` 读取失败；源提交改为 rejected、过有效期或挑战结束后的目标失效，恢复后重新有效。
- **权限**：`SET ROLE anon` 与 `SET ROLE authenticated` 对新表直接 SELECT/INSERT/UPDATE/DELETE 均返回 `42501`，同时两个 RPC 可正常执行。
- **回滚**：回滚脚本逐条执行成功，删除新表与两 RPC；旧表（challenges/submissions/daily_best）数据哈希逐字节不变、旧表 ACL/RLS 与迁移前一致；旧目标读取报函数不存在（42883）；回滚后可重新应用 009 并再次通过 `tests/friend-target-db.sql`。
- 注：隔离库基线中 `entries`/`submissions` 表级 ACL 为空（按仓库 001）；云端实测 ACL 偏宽（见只读核对），不属于本次 009 变更，009 对旧表无修改。

## 3. 浏览器专项（修复后 102/102 通过）

测试脚本：`tests/friend-target-browser.cjs`；证据：`evidence/friend-target/browser-verification.json`（修复前 `browser-before-stale-fix.json` 保留失败证据）。每个条件 17 项：3 视口 × 登录/未登录 = 6 组各 17/17。

覆盖与结果：
- **榜单与布局**：5 行榜单每行出现「目标」按钮；竖屏/横屏/PC 均位于行/列表/面板内、不遮挡用时文字、无横向溢出、可命中点击（截图见 `evidence/friend-target/shots/`）。
- **选择与分享**：延迟首个目标 RPC 后连续选择不同目标，较晚返回的旧响应不覆盖新选择；原生分享 → 剪贴板复制 → 手动文本框回退均成功；手动复制文本可选中。目标链接查询参数仅 `sharecode`、`share`、`target`，不含初始 URL 中的 `code`/`access_token`/`player_key`/令牌，也不含游客 key/凭证。
- **有效目标链接**：自动打开并显示冻结时间、有效期、服务端 `my_rank` 对比（合成账号最佳 00:48 超越目标 00:50）；未自动 `claim_entry`；点击「开始挑战」以当前赛题与合成身份领取凭证并开赛。
- **异常链接**：过期、非法格式、不存在引用、其他赛题的目标（不匹配）、源提交断链目标、`share` 与目标不一致均明确失效/无效，隐藏开始与目标分享，不领取凭证、不替换当前赛题。
- **旧流程**：`?share=<id>.<version>` 旧链接自动打开且不调用 `get_friend_target`；原「分享挑战」按钮文本保留 `share`、`sharecode`、无 `target`；旧 `dailyStart` 调用 `claim_entry` 正常开赛。
- **离线/云不可用**：SDK 不可用时目标链接提示云服务暂不可用、不显示开赛、可关闭；`get_friend_target` RPC 失败时目标显示不可用、保留原赛题分享入口、可关闭；页面无脚本错误。
- **登录/未登录**：隔离账号 UI 与登录状态一致，上述流程六种组合全部通过。

### 发现并修复的缺陷（FT-1，已复验）

- **现象**：① 手动复制回退显示文本后，再以分享/剪贴板成功时旧文本框仍显示；② 手动文本框显示后切换「目标」选择新目标，旧目标文本框与链接仍保留，而状态提示新目标已就绪，可能误导手动复制旧目标。修复前 102 项中 12 项失败（6 组 × 2 项），证据保留于 `browser-before-stale-fix.json` 与 `browser-verification-before-fix.log`。
- **修复**：`overdrive.html`（当前 SHA-256 `19e86ef3…`）仅在目标分享成功（原生分享/剪贴板）时收起并清空 `dailyShareText`；切换目标开始生成时收起并清空旧手动文本。未放宽或删除任何断言，新增 2 项回归断言。修复后重跑 **102/102 通过**。
- 早前首轮运行 84/90 的 6 项失败为测试探针读取时机早于排行榜刷新（对比文本未及时出现），补齐等待榜单渲染后再断言，非产品缺陷；相关记录保留在证据日志中。

## 4. 相关回归（修复后重跑，全部通过）

- `tests/friend-target.cjs`、`tests/friend-target-flow.cjs`：通过。
- `tests/daily-challenge.cjs`：全部通过。
- `tests/daily-share.cjs`：84/84；`tests/daily-share-autoopen.cjs`：48/48；`tests/daily-page.cjs`：通过。
- `tests/d9-r2-daily.cjs`、`tests/d9-r2-book.cjs`、`tests/d9-r2-cloud.cjs`：通过。
- 日志：`evidence/friend-target/related-node-regressions.log`。

## 5. 未执行 / 未验证与已知边界

- **未执行**：云端 009 迁移、线上数据库写操作、线上部署、构建、提交、推送；未运行完整历史浏览器全量回归（仅运行上述相关专项与受影响 Node/浏览器回归；无关历史套件未执行，不计通过）。
- **未验证**：实体手机、微信内置浏览器、真实 GPU、真实云端 SDK 网络、真实玩家数据；隔离库为 PostgreSQL 18.4（云端 17.11），未在云端同版本执行迁移。
- **已知产品/平台边界**：目标创建不要求登录（按游客公开榜单设计，无法证明账号归属，UI 已用「分享榜单目标」措辞）；平台容量上限、速率限制、自动清理与整库备份仍未核实；目标过期仅读取时失效，无自动删除/清理任务，每个已接受来源唯一去重不能替代限流/容量治理；`entries/submissions` 云端 ACL 偏差未在本次迁移中处理。
- 临时 PostgreSQL 进程已在测试结束后停止；未遗留测试进程。
