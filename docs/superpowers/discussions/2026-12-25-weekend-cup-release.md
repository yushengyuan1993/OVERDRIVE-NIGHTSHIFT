# 周末三站杯首期：提交、迁移、部署与线上验证

时间：2026-12-25 09:44 – 09:57（GMT+8）。
状态：**已提交推送、线上 PostgreSQL 17.11 逐块应用 011、构建部署，线上真实环境验证 89/89 通过；合成数据与测试会话已精确清理并恢复基线**。隔离验收 49/49 数据库 + 99/99 浏览器见[验收记录](2026-12-25-weekend-cup-verification.md)。

依据：[首期方案](../plans/2026-12-25-weekend-cup.md)、[本地实现与交接](2026-12-25-weekend-cup-implementation.md)、[隔离验收记录](2026-12-25-weekend-cup-verification.md)。

## 0. 版本与工作区核对

- 执行前核对与验收版本一致：`overdrive.html` SHA-256 `8605390c05e802e8380dbd807c93d1e58e3e72245fdb4afc7ba4bf219e2033f6`，`011_weekend_cup.sql` SHA-256 `50fcf7e3e358d198dbd1a555d90430d1c017f10ee859dae7880fe962eef0c25f`，`011_weekend_cup_rollback.sql` SHA-256 `c452d4fe89eb25af856c17a18a6541193d898f5665fc9db88c86ace1575b7c82`。
- 本批功能提交：`6995e5c` `feat: add weekend cup read-only aggregation with isolated verification`，已推送 `origin/master`；包含产品、011 迁移/回滚、测试、计划/讨论与 JSON 证据。工作区既有的无关 `AGENTS.md` 修改（Codex/WorkBuddy 分工）保留未提交；PNG 截图与 `.log` 按仓库规则留存本地不提交。本次未修改产品代码或迁移文件。
- 线上迁移、部署前 `011_weekend_cup.sql` 未做任何改动。

## 1. 线上数据库迁移（PostgreSQL 17.11）

### 1.1 迁移前只读核对

- 版本：`PostgreSQL 17.11 on x86_64-pc-linux-gnu`，`now()` 为 `2026-12-25 09:44:27+08`；仅 `plpgsql:1.0` 扩展。
- 现有函数 32 个，`weekend_cup_snapshot`/`get_weekend_cup` 均不存在；旧 `submit_result` 规范化 MD5 `18c0be64df7b4cdf763dae3cdd84bbb7`。
- 基线行数 `challenges=21 / submissions=14 / daily_best=8 / entries=20 / friend_targets=0 / public_ghosts=0`；表内容 MD5：challenges `0fdc1b7fbf519b40b80068b8e78e9e91`、submissions `c41f71eaa29e4fb552416de4e9f83701`、daily_best `40462b0f326aac636d313d019c99664d`、entries `e17cee24ae860250907f4904f3bd9075`；表 ACL/RLS 汇总 MD5 `d9f1aa496d93019ef8bdeda5747171a6`（既有 `entries/submissions` 表级 ACL 偏宽情况未改动）。
- 赛题配置：当前周 3 个 v1 赛题均存在且起止严格等于北京时间日界——id 11 `2026-12-25` `R1-000LFVQ`、id 12 `2026-12-26` `R1-000LFVR`、id 13 `2026-12-27` `R1-000LFVS`，当前三站 `daily_best` 均为 0 行。赛题已预置到 2027-01-06（id 23）。

### 1.2 逐块执行与核对

`011_weekend_cup.sql` 拆为 2 个 `DO $migration$` 块，按平台单语句方式分别执行并逐块核对；未执行回滚脚本。

1. **第 1 块首次执行失败（本地传输偏差）**：以本地生成的 base64 传输 `weekend_cup_snapshot` 块时，平台返回 `DATABASE_42601`（`syntax error at or near "CE"`），系手工拼接 base64 时字符偏差导致解析失败。按约定立即停止，只读核对确认未创建任何对象（`cup_fns=0`、函数总数仍 32、六表行数 21/14/8/20/0/0 未变）；未重试同一错误载荷，未执行回滚。
2. **第 1 块重新执行**：改用文件原文直接传递完整 `DO` 块，一次成功。核对 `weekend_cup_snapshot(p_at timestamptz,p_player_key text)`：owner 为数据库角色、`prosecdef=false`、`STABLE`、`search_path=pg_catalog, public`、规范化正文 MD5 `d6c69939b6d07781747f4f4ee9022828` 与脚本原文一致；ACL 仅 owner 与 `service_role`，`anon`/`authenticated`/PUBLIC 无执行权；公开函数尚不存在。
3. **第 2 块执行**：执行 `get_weekend_cup(p_player_key text DEFAULT NULL)` 一次成功。核对：owner 同前、`prosecdef=true`、`STABLE`、`search_path=pg_catalog, public`、规范化正文 MD5 `d5cc2131ec8be604548391c5429f113b` 与脚本原文一致；ACL 为 owner/`anon`/`authenticated`/`service_role`，无 PUBLIC 默认执行；不存在带 `timestamptz` 的额外重载（`to_regprocedure(...timestamptz,text)=null`）。
4. **公开调用核对**：`get_weekend_cup()` / `get_weekend_cup('LIVECHECK_20261225_0001')` / 非法 key `get_weekend_cup('x')` 均成功返回、`mine=null`；当前返回 `week_start=2026-12-25`、`status=in_progress`、三站 id 11/12/13（`ongoing/scheduled/scheduled`）、`leaderboard=[]`、`mine=null`；内部函数对 `anon`/`authenticated` 可执行权限为 `false`。
5. **旧对象不变**：迁移后六表行数仍为 `21/14/8/20/0/0`，旧四表内容 MD5 与迁移前完全一致，表 ACL/RLS 汇总 MD5 不变，旧 `submit_result` 规范化 MD5 不变；函数总数 32→34（仅新增两个函数）；未执行回滚。

## 2. 构建与部署

- 构建产物 `.deploy-overdrive/index.html`：405,456 B / gzip 142,945 B，SHA-256 `9a22bbdb069244cec3925710297e8a925a2fb71d6bb8f05a3caf8db465ba755f`；源码 408,340 B；源码与产物的 4 个 script/style 块逐块哈希完全一致。
- 旧产物备份：`/tmp/weekend-cup-rollback/index.pre-weekend-cup.html`（原公开影子版本 SHA-256 `0de8aa6c6d7e79a9e2e911480ac6fff6870f3ae8c9f0ae073558da5d0aa7d4ba`）。
- 部署返回 `verified=true`，访问链接不变：https://overdrive-nightshift-63026.app.workbuddy.host/?sharecode=QRQW5M6N5G 。部署后拉取线上原始 HTML，SHA-256 与构建产物一致。

## 3. 线上真实环境验证（89/89，56.6 秒）

- 环境：Playwright 1.66.0 + 桌面 Chrome `159.0.8154.113` headless（ANGLE/GPU，`ANGLE (Intel, ANGLE Metal Renderer: Intel(R) Iris(TM) Plus Graphics)`）；**非实体手机**。视口：竖屏 `402×776`、横屏 `776×402`（`hasTouch/isMobile` 触控模拟）、PC `1280×800`，每视口覆盖未登录与测试账号 `10007` 登录（真实账号界面登录/退出）。
- 数据：真实部署页面 + 真实云端 SDK/RPC/PostgreSQL 17.11；当前周真实数据为三站 v1 已发布、赛事进行中、三站榜单均 0 行、`mine=null`。**未创建或修改任何线上赛题或玩家成绩**，未造大量数据或做压力测试。
- 每组（6 组）覆盖：
  1. 每日面板加载当前赛题 `R1-000LFVQ`、每日开始/分享入口可见；周末杯按钮默认隐藏面板、`aria-expanded=false`、打开前不调用 `get_weekend_cup`。
  2. 真实空榜显示「今天还没有成绩，抢占榜首。」，无榜单行与目标按钮；登录态显示公开影子勾选（默认关闭）与管理入口，未登录隐藏这两项。
  3. 周末杯按钮可滚动到达、尺寸 ≥44px、弹窗内可点击；展开后真实调用 1 次 `get_weekend_cup`（HTTP 200），无任何领证/提交/目标/影子写入类 RPC；网络返回与界面逐项一致：标题 `周末三站杯 · 2026-12-25 起`、状态「赛事进行中 · 积分暂定」、三站日期/状态/「本机暂无成绩」、空榜「本届暂时没有成绩。」、本人摘要「本机本届尚无成绩。」、说明「积分基于本设备游客成绩…仅供娱乐比较」；不泄露原始游客 key；无横向溢出。
  4. 说明文字可滚动到达并在弹窗内；滚动后按钮仍可到达并点击；再次点击折叠、`aria-expanded=false`，每日开始/分享仍可用，无页面脚本错误。
  5. 登录态点击「我的公开影子」调用真实 `list_my_public_ghosts`，返回 `valid=true, items=[]`，显示「当前没有有效的公开影子。」，无撤销/提交/领证调用；未登录不显示入口、不调用相关 RPC。
  6. 旧每日分享入口可用：通过页面注入的 `navigator.share` 捕获器取得分享内容，链接仅含 `sharecode=QRQW5M6N5G` 与 `share=11.1`，不含 `target`/`ghost`/身份/令牌。
  7. 好友目标入口：当前日榜为空，按产品设计不显示目标按钮，也未调用目标 RPC；未伪造榜单成绩以触发该入口（见边界）。
  8. 代表视口（竖屏未登录、PC 登录）真实点击每日「开始挑战」：`claim_entry` 成功并进入比赛（生成带 `LIVEWCUP25_` 前缀的合成凭证），暂停并返回首页正常。
- 首两轮失败与处理（保留证据，未改产品断言）：
  - 第 1 轮 74/75：竖屏未登录组等待 `waitReady` 60 秒超时（`evidence/weekend-cup-online/online-check-run1-boot-timeout.{json,log}`）。
  - 第 2 轮 75/76：PC 未登录组同样 `waitReady` 超时（`online-check-run2-boot-timeout.{json,log}`）。
  - 定位：另作探测多次加载，偶发出现 `window.OD` 与每日按钮已就绪、SDK 脚本最终 HTTP 200 加载成功，但 `accountButton` 仍隐藏；原因为外部 CDN 冷加载偶发超过产品账号模块 `waitForSdk` 的 10 秒放弃窗口，账号模块按设计降级禁用且后续不重试，属既有账号云初始化行为，与周末杯代码无关。非网络失败、非周末杯断言失败。
  - 验证脚本修正：`waitReady` 先等待核心与每日入口，再等待账号按钮；仅当账号按钮未出现时记录现场状态并重载页面一次（SDK 已进入缓存），仍要求核心与账号入口全部真实就绪后才执行同组断言。未放宽任何产品断言。第 3 轮 89/89 通过，`bootRetries=[]`（本轮未触发重载）。
- 清理与数据完整性：两轮失败运行与最终运行共创建的合成 entries（`LIVEWCUP25_*`，id 46–50）与测试账号临时会话（按捕获 token 的 SHA-256 精确删除，共 9 个）均已清理；基线恢复 `challenges=21 / submissions=14 / daily_best=8 / entries=20 / friend_targets=0 / public_ghosts=0`，六表内容/ACL MD5 与迁移前及迁移后一致；测试账号 `game_account.updated_at` 保持 `2026-12-18T16:15:33.499096+08:00`，会话数恢复为 12（其中 1 条既有活跃会话），`cloud_save` 行数 0 未变；`submit_result`、`get_weekend_cup`、`weekend_cup_snapshot` 定义与 ACL 未变；无合成残留。
- 证据：`docs/superpowers/evidence/weekend-cup-online/online-check.json`（最终 89/89）、`online-check.log`、`online-check-run1-boot-timeout.{json,log}`、`online-check-run2-boot-timeout.{json,log}`、`shots/`（23 张截图，PNG 本地留存不提交）。

## 4. 赛题续期、容量与未验证边界

- **赛题续期**：线上赛题已人工预置 `2026-12-17` 至 `2027-01-06` 的 v1 记录；当前周 3 站完整有效，体育窗口正常。系统**没有自动生成/续期机制**，需继续人工维护；未来未配置日期将按设计显示「赛题未发布」并使该届 `incomplete`，但本次线上未遇到缺失赛题，也未为验证修改赛题。
- **本轮线上未触发的状态**：当前为周五进行中，`grace`（末站 600 秒补交）、`finished`、`incomplete`、`missing`、已有积分的非空榜、前十之外本人名次、单站异常配置等由隔离 PostgreSQL 测试覆盖（49/49），**未在线上伪造数据触发**；线上仅确认 `in_progress` + 空榜 + `mine=null`。
- **好友目标入口**：因当前日榜为空，线上未出现榜单行与「目标」按钮，未在线生成/打开好友目标；`create_friend_target` 等既有函数与数据未被修改，入口逻辑由同哈希源码的隔离验证和相关回归覆盖。每日成绩提交（`submit_result`/影子提交）本轮也未在线执行。
- **聚合成本与平台边界**：本轮未在线上造数或压力测试；隔离 PG17.10 成本测量（每站 50k 玩家/三站 150k 行时 RPC 中位数约 615ms、EXPLAIN 约 2.36s，响应始终约 2KB）仅作参考，说明 `LIMIT 10` 不限制服务端扫描、窗口排序与聚合成本。线上实例规格、`statement_timeout`/连接上限、PostgREST/网关请求体与超时上限、数据库容量与资源点计费、限流、慢查询观测仍未核实；当前无结果缓存、预聚合表或自动清理，结果随 `daily_best` 变化不冻结。
- **未验证环境**：实体手机、微信内置浏览器、移动 SoC GPU、系统原生分享面板未验证（桌面 Chrome ANGLE/GPU 模拟通过）；未重跑完整历史浏览器回归套件；未执行生产回滚。
- **既有边界**：线上 `entries`/`submissions` 表级 ACL 仍宽于仓库 001（`anon=r`/`authenticated=arwdDxtm`，依赖无策略 RLS 兜底），本次未改动；外部 CDN SDK 冷加载超过 10 秒时账号模块首屏不启用且需刷新，为既有产品行为，本次未修改。
