# 公开影子首期：隔离 PostgreSQL 17 与浏览器验收记录

时间：2026-12-24 23:20 – 2026-12-25 00:06（GMT+8），约 46 分钟。
状态：**隔离 PostgreSQL 17.10 与隔离 SDK 浏览器专项通过；未授权线上数据库写入、构建、提交、推送或部署，未连接生产库**。

依据：[首期方案与云端核对](../plans/2026-12-24-public-ghost-preflight.md)、[云端只读能力核对](2026-12-24-public-ghost-readonly-capability-check.md)、[本地实现](2026-12-24-public-ghost-implementation.md)。

本轮**未修改产品代码与迁移**：`overdrive.html` SHA-256 `53e02013c46a2a593e3d090b6cab70420594d4ea8e60eff299b9c3f1dca6e41a`，`010_public_ghosts.sql` SHA-256 `fb70050ee6d8a1ae4f589d85d48057c8d46f59cae0d1011c70ec88661bc52b64`，`010_public_ghosts_rollback.sql` SHA-256 `feeb3c0724a4f5202da277656ace69fbb2c403890596f6fea3be7458ba77741f`。未发现需修复的产品缺陷；验收脚本自身问题修正后保留失败运行证据。

## 1. 数据库验收（45/45）

- **环境**：本机回环临时集群 `/tmp/od-public-ghost-db-20261224:55617`，嵌入式 `@embedded-postgres/darwin-x64@17.10.0-beta.17`，实测 `PostgreSQL 17.10 (server_version_num 170010)`；**与云端 17.11 存在小版本差异**，未连接云端。
- **迁移方式**：按平台单语句方式，将 `010_public_ghosts.sql` 拆为 **7 个 `DO $migration$` 块**，每块单独一次 `query` 自动提交（不包整体事务），逐块记录字节数/SHA-256/耗时，7/7 成功。基线按 001/003/002 + 006/007/008（真实账号表/会话/登录 RPC；`auth.uid()` 为隔离桩）+ 009（既有好友目标）逐条执行。
- **覆盖与结果**（脚本 `tests/public-ghost-acceptance-db.cjs`，证据 `evidence/public-ghost/db-acceptance.json`）：
  1. 表结构 11 列无 `samples`/`player_key` 副本；PK、`source_submission_id` 唯一、3 个 FK、3 个 CHECK、索引正确；RLS 启用、0 策略、表 ACL 无 PUBLIC/anon/authenticated。
  2. 4 个客户端 RPC 均 `SECURITY DEFINER`、固定 `search_path=pg_catalog, public`、仅 owner/anon/authenticated 有 EXECUTE（无 PUBLIC）；2 个内部辅助函数对客户端全部不可执行；既有七参数 `submit_result` 正文未变。
  3. 使用**真实账号 RPC 机制**：`account_create` → `account_login_identity`（合成账号）取得真实会话，`resolve_session` 返回对应 uid，`session_revoke` 撤销后返回 null；过期会话同样失效；重新登录后可查询/撤销本人影子。
  4. 授权与拒绝：`publish=false` 触发 `CONSENT_REQUIRED`；无效/不存在会话 `AUTH_REQUIRED`；其他账号/同意编号不一致 `CONSENT_ACCOUNT_MISMATCH`；非法 `player_key`、无效参赛 token 均拒绝且不写入任何成绩/影子。
  5. 首次有效提交：`accepted`/`rank`/`ghost.ref`；响应字段严格白名单；影子行归属真实会话 uid、`expires_at=c.end_at`、仅引用 `source_submission_id`（原轨迹只在 `submissions` 存一份）；`get_public_ghost` 返回严格 9 字段白名单，不泄露 uid/会话/access code/游客 key/提交 ID/凭证/账号编号。
  6. 重试与历史：响应丢失后同 `submission_id` 重试返回同一 ref 且不采用重试轨迹、不覆盖已存样本；其他账号重试不返回他人 ref；旧接口对已公开提交幂等不变；旧接口先提交后新 RPC 不补建影子。
  7. 严格轨迹校验：8 类服务端宽松可接受（小数、重复时间、首点非 0、末点差 1ms、越界 x/steer/yaw、超过 2048 行）均 accepted 但 `ghost=null` 且不建影子；既有规则 `rejected` 成绩不建影子；内部严格校验函数边界正确。
  8. 撤销：跨账号撤销统一 `GHOST_UNAVAILABLE` 不改变影子；无会话 `AUTH_REQUIRED`；本人撤销成功并保留行、重复撤销幂等；撤销后公开读取失效、列表排除、重试不重新公开。
  9. 异常读取：非法格式/空/不存在/全零引用统一 `{valid:false,reason:'GHOST_UNAVAILABLE'}`；到期、赛题/地图/窗口不匹配、源提交 rejected、源时间不一致均失效（恢复匹配后有效）；尝试删除被影子引用的源提交被 FK 阻止。
  10. 并发：8 个独立连接并发同一新提交全部成功且同一 ref，仅 1 条成绩/影子；旧/新接口同 `submission_id`（相同/不同凭证）8 轮竞争含两种胜者顺序，最终影子数等于新接口是否获胜，不事后补建。
  11. 权限：`anon`/`authenticated` 直接 SELECT/INSERT/UPDATE/DELETE 影子表，以及调用两个内部辅助函数，均为 `42501`；4 个客户端 RPC 可执行。
  12. 回滚：逐条执行 7 条 `DROP`，仅删除新表/6 个函数，旧 RPC 保留；既有 7 张表数据行数与内容哈希逐字节不变（`submissions` 22 行等）；回滚后可重新按 7 块应用 010（表恢复、空表）。
- 临时集群已在测试结束后停止并清理，不遗留数据库进程。

## 2. 浏览器验收（80/80，488 秒）

- **环境**：Playwright 1.66.0 + 桌面 Chrome（`channel=chrome` headless，SwiftShader），视口/触控模拟 **竖屏 402×776、横屏 776×402（`hasTouch/isMobile`）、PC 1280×800**；**非实体手机/真机实测**。页面通过隔离模拟 SDK 桥接本机隔离 PostgreSQL 的真实 RPC/REST，账号由真实 `account_create`/`account_login_identity` 创建与登录；无外部网络。测试页仅做 `runLap`/`__probe`/`__testHome` 注入式观测，不改产品逻辑。证据 `evidence/public-ghost/browser-verification.json`、`shots/`（15 张截图）。
- **每个视口（竖屏/横屏/PC）均覆盖**：
  1. 登录面板布局：公开勾选框默认关闭、我的公开影子入口可见；横屏/竖屏可纵向滚动到达（横屏 776×402 面板内容需滚动，无横向溢出），按钮/勾选框命中可点击；截图存档。
  2. 未勾选：走旧 `submit_result`，成绩 accepted/入榜，不创建公开影子；每次开赛勾选框复位。
  3. 逐次同意：完成真实合成单圈（真实 `claim_entry` → `sampleTrial` 轨迹 → `submit_result_with_ghost`），创建 accepted 成绩与公开影子，影子归属真实合成账号；个人最佳为本圈成绩。
  4. 管理列表：布局与分享/撤销按钮可滚动到达、可点击、无横向溢出。
  5. 复制失败与手动复制：剪贴板失败显示手动文本框；链接/文本参数仅 `sharecode`+`ghost`，不含账号编号、access code、会话 token、uid、游客 key、提交 ID；再次复制成功清除旧手动文本框。
  6. 接收者未登录：打开有效链接自动展示影子但**不自动领证/开赛**；主动点击开始后才 `claim_entry` 并携带影子开赛；影子实际进入绘制（`publicGhost`/`sampledGhost`），个人最佳与存档键保持不变；完成本圈按旧接口提交成绩、不自动公开影子，原影子仍只读可用；同一条件下无/有影子的完赛时间、位置速度、碰撞/漂移计数完全一致（物理 A/B 无差异）。
  7. 退出登录：`session_revoke` 撤销旧会话（`resolve_session=null`）；重新登录得到新会话后管理列表仍可查询影子，撤销后影子失效、列表清空、公开读取不可用；撤销后旧链接在异常矩阵中显示不可用。
  8. 旧「分享挑战」仍生成仅 `sharecode`+`share` 的链接并可自动打开核对；榜单「目标」仍生成 `sharecode`+`share`+`target` 链接并可打开（未自动领证）；普通单圈计时可进入/退出。
  9. 异常链接矩阵（每视口 9 类 + 有效夹具对照）：无效格式、重复 `ghost`、混合 `share`、不存在引用、过期、已撤销、服务端损坏轨迹、客户端注入损坏轨迹（服务端返回合法但样本被篡改）、其他赛题不匹配；全部明确不可用、隐藏开始、不调用 `claim_entry`/`submit_result*`、不自动开赛、不切换当前赛题（预览仍为 `R1-0000001`）；有效夹具可显示并等待主动开赛。
- **跨视口专项**：
  - 竖屏登录态断网重试：队列保留 `publish_ghost:true`/同意账号编号且不复制会话令牌；离线时无成绩/影子；恢复在线重试后创建影子。
  - 横屏登录态响应丢失：服务端已创建成绩+影子但客户端收到网络错误后保留队列；重试同 `submission_id` 恢复同一 ref，仅 1 条成绩/1 个影子。
  - PC 登录态账号切换：离线队列由账号 A 授权，切到账号 B 后重试回退旧 `submit_result` 提交成绩、不公开影子，并提示「无法确认影子状态」。
  - 额外 PC 登录态接收者打开有效夹具影子：显示影子且不自动领证/开赛。
- **失败证据与修正**：测试脚本在搭建过程中出现两轮失败运行，已保留于 `browser-run-before-harness-fix.{json,log}`（71/77）与 `browser-run-before-fixture-length-fix.{json,log}`（77/80）；失败均来自测试脚本自身（调用计数汇总、上下文顺序、全局变量作用域、横屏滚动定位、夹具属性名），**非产品缺陷**，未删除或放宽任何产品验收断言；修正后最终 80/80。

## 3. 相关回归

- **公开影子本地 Node**：`public-ghost-{validation,submit,links,flow,replay,start,db}.cjs` 全部通过。
- **受影响 Node**（日志 `evidence/public-ghost/related-node-regressions.log`）：`daily-challenge.cjs`、`d9-r2-daily.cjs`、`d9-r2-book.cjs`、`d9-r2-cloud.cjs`、`friend-target.cjs`、`friend-target-flow.cjs`、`a5-trial-result.cjs`、`e1-trial-recap.cjs`、`a5-rule-isolation.cjs`、`a5-v2-physics.cjs` 全部通过。
- **相关浏览器回归**（日志 `evidence/public-ghost/related-browser-regressions.log`、`related-daily-page.log`）：`daily-page.cjs` 通过；`daily-share.cjs` 84/84；`daily-share-autoopen.cjs` 48/48。

## 4. 未验证项与平台边界

- **未执行**：云端 010 迁移/任何线上写入、构建、提交、推送、部署；未运行完整历史套件，仅执行上述公开影子专项与受影响回归。
- **未验证环境**：云端 PostgreSQL 17.11 精确版本与平台逐条语句网关/PostgREST 实际行为；真实云端 SDK/网络与平台账号登录（本验收用隔离 PG 的真实账号 RPC + 模拟 SDK，非真实云端身份/JWT 端到端）；实体手机、微信内置浏览器、真实 GPU、系统原生分享面板；真实玩家数据。
- **平台能力边界未核实**：RPC 请求/响应体字节上限、数据库/应用容量与资源点计费、应用层限流、自动清理（当前仅读取时失效，无 `pg_cron`/常驻清理，90 天保留仍为设计值）、官方整库备份/时点恢复、网关日志保留期。既有线上 `entries`/`submissions` 表级 ACL 偏宽差异未在本次变更中处理。
- 按用户要求本轮未授权以上任何云端写入或发布操作；后续如获授权，发布前仍需在真实云端环境单独核对迁移执行、部署与线上验证。
