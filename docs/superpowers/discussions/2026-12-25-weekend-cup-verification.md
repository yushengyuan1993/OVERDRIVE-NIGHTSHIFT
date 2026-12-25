# 周末三站杯首期：隔离 PostgreSQL 与浏览器验收记录

时间：2026-12-25 09:20 – 09:38（GMT+8），约 18 分钟。
状态：**隔离 PostgreSQL 17.10 与隔离 SDK 浏览器专项通过；本轮未修改产品代码或迁移，未授权/未执行线上数据库写入、构建、提交、推送或部署**。

依据：[首期方案](../plans/2026-12-25-weekend-cup.md)、[本地实现与交接](2026-12-25-weekend-cup-implementation.md)。当前源码与验收版本一致：`overdrive.html` SHA-256 `8605390c05e802e8380dbd807c93d1e58e3e72245fdb4afc7ba4bf219e2033f6`，`011_weekend_cup.sql` SHA-256 `50fcf7e3e358d198dbd1a555d90430d1c017f10ee859dae7880fe962eef0c25f`，`011_weekend_cup_rollback.sql` SHA-256 `c452d4fe89eb25af856c17a18a6541193d898f5665fc9db88c86ace1575b7c82`。

## 1. 隔离数据库验收（49/49）

- **环境**：本机回环临时集群 `/tmp/od-weekend-cup-db-20261225:55629`，嵌入式 `@embedded-postgres/darwin-x64@17.10.0-beta.17`，实测 `PostgreSQL 17.10 (server_version_num 170010)`；**与线上 17.11 有小版本差异**，全程未连接生产库。
- **基线**：按 001/003/002 + 006/007/008 + 009（真实账号/会话/好友目标）逐条应用，010 按 7 个 `DO` 块逐条应用，再以合成账号 `account_create`/`account_login_identity` 写入会话；合成赛题与 `daily_best` 覆盖跨周、三站并列、跨年、前十以外、异常配置、空榜与缺赛题。
- **011 执行方式**：拆为 **2 个 `DO $migration$` 块**，每块单独一次 `query` 自动提交（不包事务，模拟平台单语句网关）。第 1 块后核对仅 `weekend_cup_snapshot` 存在；第 2 块后核对两函数齐全。两函数均 owner=`postgres`、`STABLE`、固定 `search_path=pg_catalog,public`，规范化正文 MD5 与脚本原文一致；`weekend_cup_snapshot` 非 `SECURITY DEFINER`，`get_weekend_cup` 为 `SECURITY DEFINER`。内部函数 ACL 无 PUBLIC/anon/authenticated，公开 RPC ACL 无 PUBLIC 默认执行且含 anon/authenticated；`service_role`/其他角色未被授权（通过独立 `client_probe` 验证）。
- **覆盖与结果**（脚本 `tests/weekend-cup-acceptance-db.cjs`，证据 `evidence/weekend-cup/db-acceptance.json`）：
  1. **北京时间跨周/跨年**：周四 23:59:59+08 仍展示上一届（`2026-12-18` 起，已结束）；周五 00:00:00+08 切换新一届（`2026-12-25` 起）；UTC `2026-12-31T15:59:59Z` 仍属 `2026-12-25` 届，UTC `2026-12-31T16:00:00Z`（北京 `2027-01-01 00:00`）切换 `2027-01-01` 届；跨年后周一归属仍正确。
  2. **三站并列与积分**：第 1 站同毫秒并列第 1（排名 1,1,3），第 1-6 名 10/8/6/5/4/3 分、第 7 名 1 分；三站合计 7 名玩家按总分 28/24/20/17/12/9/3 排 1..7。总名次 tie-break 验证：同分完成 2 站优先于 1 站（COMP2 6 分/2 站/120000ms 排 COMP1 6 分/1 站/30000ms 前）；同分同完成站数总时间短者靠前（FAST1 80000ms 排 SLOW1 90000ms 前）；三项全同并列名次（A1/B1 并列第 1，下一名为第 3；EQ1/EQ2 并列第 3；B3/COMP1 并列第 8；A4/B4 并列第 10），无第 2/9 名。
  3. **缺席与本人名次**：缺席站不生成 `results`，未参加玩家 `mine=null` 且不入榜；12 人测试中榜单严格返回 10 行，第 11 名仍显示 `rank=11 / 1 分 / 1 站` 与逐站明细，第 12 名 `rank=12`；并列第 10 的另一行不突破 10 行输出上限，行顺序按 `(名次, tag, key)` 稳定排序。
  4. **末站 600 秒宽限**：周日 23:59:59+08 第 3 站进行中；周一 00:00:00+08 进入 `grace`，整体「等待最后一站补交」；周一 00:10:00+08（恰好 600 秒）仍为 `grace`；00:10:00.000001+08 转为 `complete`/`finished`，与既有 `submit_result` 的 `now() <= end_at + 600s` 边界一致。跨年届同样验证 600 秒边界。
  5. **缺失与异常配置**：第 1 站有效 + 第 2 站 `start_at` 偏移 8 小时（`invalid`，其 `daily_best` 被排除）+ 第 3 站仅有 v2 赛题（视为 `missing`），整体 `incomplete`，只有第 1 站玩家入选且 `mine=null`；整届无赛题 → 三站 `missing`、空榜、`mine=null`；三站有效但无成绩 → `finished`、空榜；空榜且第 3 站进行中 → `in_progress`、空榜。
  6. **权限与只读**：`anon`/`authenticated`/`client_probe` 直接调用 `weekend_cup_snapshot(now(),...)` 均为 `42501`；`get_weekend_cup(now(), key)` 与命名 `p_at =>` 均 `42883`（不存在时间参数）；把时间字符串塞入 `p_player_key` 不会改变赛事窗口（仅视为未知 key）；`anon`/`authenticated` 调用公开 RPC 结果一致。所有查询前后对全部旧表行数+内容哈希、表 ACL/RLS、策略、schema ACL、序列、触发器和旧函数定义/ACL 做快照比对，**逐字节一致**（仅新增 2 个函数）。
  7. **回滚**：按平台单语句逐条执行 2 条 `DROP FUNCTION`；第 1 条后仅公开 RPC 消失、内部函数仍在，第 2 条后两函数均移除；回滚后旧表数据/ACL/RLS/旧函数与 011 前逐字节一致，公开 RPC 调用返回 `42883`；随后重新逐块应用 011 成功且旧表仍不变。
- **验收脚本自身修正（非产品缺陷）**：首次运行 44/49 失败，均为脚本预期/比较写法错误（上一周积分期望写错、JSONB 键序与对象字面量字符串比较、bad-key 测试误判榜长为 10），修正后 49/49；脚本期间还修正了合成账号用户名非法下划线。早期失败日志未单独留存，最终脚本与日志为 `db-acceptance.{json,log}`。未删除或放宽任何产品/迁移断言。

## 2. 浏览器验收（99/99，147.4 秒）

- **环境**：Playwright + 桌面 Chrome `159.0.8154.113` headless（`--enable-unsafe-swiftshader --use-angle=swiftshader`，软件 WebGL）；**非实体手机/真机**。视口模拟：竖屏 `402×776`、横屏 `776×402`（`hasTouch/isMobile`）、PC `1280×800`、短视口 `360×560`（`hasTouch/isMobile`）。页面通过隔离模拟 SDK 桥接本机隔离 PostgreSQL 17.10 的真实 RPC/REST（无外部网络）；账号由真实 `account_create`/`account_login_identity` 创建，登录经真实账号界面完成；赛题日期由隔离库真实 `now()`（北京 `2026-12-25` 周五）计算得到。
- **测试页注入**：仅注入 `window.__probe`（阶段观察）与测试夹具选择器，不改变产品逻辑；`get_weekend_cup` 的 live 路径调用真实公开 RPC（使用服务端 `now()`）；状态矩阵（宽限/已结束/不完整/空榜/全缺失）因系统日期固定为周五，由隔离测试桥接调用真实内部函数 `weekend_cup_snapshot(p_at, key)` 传入显式测试时间生成真实服务端数据，再经同一 `get_weekend_cup` 客户端通路返回；查询失败与迟到响应用页面态注入。
- **主流程（4 视口 × 登录/未登录 = 8 组）**：
  1. 面板默认隐藏、`aria-expanded=false`、不自动调用 `get_weekend_cup`，不触发 `claim_entry`；按钮可滚动到达、高度/宽度 ≥44px、可点击；登录态公开影子同意勾选框默认关闭、管理入口可见，未登录隐藏。
  2. 点击「周末三站杯」后与真实服务端返回逐项比对：标题 `周末三站杯 · 2026-12-25 起`、赛事状态「赛事进行中 · 积分暂定」、三站日期与状态（第 1 站进行中，2/3 站尚未开始）、本人逐站成绩 `00:xx.xxx / x 分` 或「本机暂无成绩」、前十 10 行名次/车手短标识/积分/（你）标记、本人摘要（含未登录与登录各玩家名次、积分、完成站数）、空榜文案；短视口玩家位于前十以外（第 11/12 名）仍显示本人名次；面板文本不含原始游客 key 或 `WCUP_` 标识；展开仅新增 1 次 `get_weekend_cup` 调用，无领证/提交/目标写入。
  3. 布局：4 视口面板与对话框无横向溢出；榜单末行可滚动到视口与滚动容器内；横屏 776×402 走 `.dailyActions` 纵向滚动、短视口 360×560 面板底部说明也可滚动到达；滚动后按钮仍可点击关闭，`aria-expanded` 复位；关闭后每日开始/分享/榜单目标/公开影子入口保持可见可用；页面无脚本异常。
  4. 未登录竖屏/PC 额外验证真实「开始挑战」：`claim_entry` 成功、进入比赛、暂停退出返回首页；登录态仅验证公开影子入口可见可点击（完整影子流程本轮未重跑，见边界）。
- **状态矩阵（竖屏/横屏/PC 各 1 次，均未登录）**：分别验证 `grace`（最后一站 600 秒宽限、状态「等待最后一站补交 · 积分暂定」、三站 `complete/complete/grace`）、`finished`、`incomplete`（第 2 站配置异常、第 3 站缺失，异常站成绩不入榜）、`empty`（「本届暂时没有成绩」「本机本届尚无成绩」）、`missing`（三站均「赛题未发布」）、查询失败（提示「赛事暂不可用，请稍后重试。」、清空内容但每日开始/分享仍可用且无脚本异常）、失败后恢复 live、关闭面板后迟到响应不更新隐藏面板（竖屏）、关闭并重新打开每日面板后周末杯恢复默认隐藏且不自动查询。
- **旧功能回归**：旧「分享挑战」仍生成仅含 `sharecode`+`share=<当前挑战 id>.1` 的链接，不带 `target`/`ghost`/令牌；榜单「目标」按钮通过真实 `create_friend_target` 生成 `sharecode`+`share`+`target` 链接并显示已准备；云 SDK 未加载（空脚本）时无云入口，但开始比赛按钮可用且能进入比赛、无页面脚本异常。
- **证据**：`evidence/weekend-cup/browser-verification.json`、`shots/`（17 张主流程/状态截图，PNG 按仓库规则仅本地留存不提交）。首次运行即 99/99，无产品失败运行需要保留。

## 3. 三站聚合查询成本（本机测量，非平台容量承诺）

脚本 `tests/weekend-cup-perf.cjs`，证据 `evidence/weekend-cup/perf-query-cost.json`：隔离 PostgreSQL 17.10，`work_mem=4MB`、`shared_buffers=128MB`、`max_connections=100`、`statement_timeout=0`；三站各 N 名玩家（每站 N 行 `daily_best`，共 3N 行），以真实 `get_weekend_cup` 路径（persistent 连接、role `anon`，2 次预热 + 5 次采样）与等价函数正文 `EXPLAIN (ANALYZE, BUFFERS)` 测量：

| 每站玩家 N | `daily_best` 行数 | 表大小 | RPC 中位数 | EXPLAIN 执行时间 | 响应大小 | 返回前十 |
| --- | --- | --- | --- | --- | --- | --- |
| 100 | 300 | 160 kB | 2.65 ms | 2.23 ms | 2,034 B | 10 |
| 1,000 | 3,000 | 808 kB | 9.62 ms | 20.63 ms | 2,036 B | 10 |
| 10,000 | 30,000 | 7,288 kB | 114.76 ms | 257.92 ms | 2,036 B | 10 |
| 50,000 | 150,000 | 33 MB | 615.25 ms | 2,360.49 ms | 2,038 B | 10 |

- 计划在 50,000 玩家时对三站合计 **150,000 行**做顺序扫描、分站 `WindowAgg` 窗口排序、按玩家 `Aggregate` 汇总及整体排序/`WindowAgg`，最后才 `Limit 10` 输出；**`LIMIT 10` 仅限制返回行数，不限制服务端扫描、窗口排序与聚合成本**，成本随三站参与行数/玩家数增长（实测近似随行数上升，内存/磁盘排序受 `work_mem` 与数据分布影响）。
- 响应始终约 2 KB（10 行 + 本人摘要），但这不代表计算有上限；在更大规模、并发或低配实例下可能出现秒级延迟、排序落盘或超时。当前无服务端结果缓存、预聚合表或限流。
- **未核实平台边界**：线上 PostgreSQL 17.11 实例规格与真实 `statement_timeout`/连接上限、PostgREST/网关请求体与超时上限、数据库容量与资源点计费、平台限流、慢查询观测；赛题仍依赖人工续期，没有自动生成/续期，也未经线上核对；三站杯未做历史届次归档，只读查询会随 `daily_best` 的清理/更正变化，不冻结结果。
- 性能脚本自身首轮夹具用了未来日期而真实 RPC 使用 `now()` 导致空榜、且合成 key 仅 15 字符未通过 16–64 校验导致 `mine=null`，修正夹具后重测得到上表；均为测试夹具问题，非产品缺陷/性能结论变化。

## 4. 未验证项与未授权边界

- **未执行**：云端 011 迁移（含平台单语句网关实测逐步执行）、任何线上数据库写入、构建、提交、推送、部署；未重跑完整历史回归套件；未用真实玩家数据或生产账号。
- **未验证环境/行为**：云端 PostgreSQL 17.11 精确小版本及平台 SQL 网关对 2 个 `DO` 块/回滚两条 DROP 的单语句执行表现；真实云端 SDK/JWT/账号会话与真实服务端时钟；真实线上赛题续期与每日成绩写入链路；实体手机、微信内置浏览器、系统原生分享面板、真实独立 GPU（仅桌面 Chrome 模拟视口 + SwiftShader）；更早历史届次、奖励、防冒用/申诉等首期未包含能力。
- **保留的已知边界**：结果按浏览器游客 `player_key` 汇总、不跨设备合并；每站取 `daily_best`，已有成绩删除/运营更正会改变只读汇总；缺赛题或窗口异常只标 `incomplete`，不伪造赛题或结果；公开 RPC 仅前 10 行与本人摘要，不返回原始 `player_key`，但短标识由 key 派生、不承诺匿名不可关联。
- **证据文件**：`docs/superpowers/evidence/weekend-cup/db-acceptance.{json,log}`、`perf-query-cost.{json,log}`、`browser-verification.{json,log}`、`related-node-regressions.log`、`related-browser-regressions.log`、`shots/`（本地 PNG 不提交）。

## 5. 相关回归

- Node（日志 `evidence/weekend-cup/related-node-regressions.log`）：`weekend-cup-db.cjs`、`weekend-cup-flow.cjs`、`daily-challenge.cjs`、`d9-r2-daily.cjs`、`d9-r2-cloud.cjs`、`friend-target.cjs`、`friend-target-flow.cjs`、`public-ghost-{validation,submit,links,flow,start,db}.cjs`、`a5-rule-isolation.cjs`、`c-chapter-storage.cjs` 全部通过。
- 浏览器（日志 `evidence/weekend-cup/related-browser-regressions.log`）：`daily-page.cjs` 通过；`daily-share.cjs` 84/84；`daily-share-autoopen.cjs` 48/48。
- 本轮未重跑 `friend-target-browser.cjs`、`public-ghost-browser.cjs` 完整历史浏览器套件；对应入口与默认状态已在本轮浏览器主流程覆盖，逻辑专项由 Node 回归覆盖。
