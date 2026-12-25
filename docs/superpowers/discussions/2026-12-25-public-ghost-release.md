# 公开影子首期 · 提交、迁移、部署与线上验证（2026-12-25 08:28–09:00）

依据[隔离验收记录](2026-12-24-public-ghost-verification.md)、[本地实现](2026-12-24-public-ghost-implementation.md)、[首期方案](../plans/2026-12-24-public-ghost-preflight.md)与[云端只读核对](2026-12-24-public-ghost-readonly-capability-check.md)。用户在本轮授权：阅读验收记录确认版本、检查工作区；线上 PostgreSQL 17.11 只读核对后按平台单语句逐块执行 `010_public_ghosts.sql`；提交推送本批、构建部署；部署后在真实线上页面和云端服务验证公开影子主流程、旧每日挑战与好友目标，覆盖竖屏/横屏/PC 及登录/未登录；保留无关工作区修改。

状态：**010 迁移已按 7 块上线并逐块核对；提交已推送、产物已构建部署；线上真实环境验证 64/64 通过；全部临时合成数据与会话已精确清理并恢复基线。** 未验证项与平台/产品边界见末节。

## 一、版本与工作区检查

- `overdrive.html` SHA-256 `53e02013c46a2a593e3d090b6cab70420594d4ea8e60eff299b9c3f1dca6e41a`，与隔离验收记录一致。
- `docs/superpowers/database/010_public_ghosts.sql` SHA-256 `fb70050ee6d8a1ae4f589d85d48057c8d46f59cae0d1011c70ec88661bc52b64`；`010_public_ghosts_rollback.sql` SHA-256 `feeb3c0724a4f5202da277656ace69fbb2c403890596f6fea3be7458ba77741f`，均与验收时一致。
- 工作区原有与本批无关的 `AGENTS.md` 修改继续保留在本地，未提交、未丢弃；公开影子产品、测试、迁移/回滚、计划/讨论与证据纳入本批提交。

## 二、提交与推送

- 功能提交：`3dad2b4` `feat: add public ghost sharing with consent, revocation and isolated verification`（22 个文件，+4487 / -15），已推送 `origin/master`。含 `overdrive.html`、`010_public_ghosts.sql`/回滚、公开影子 9 个隔离/本地测试脚本、`tests/public-ghost-acceptance-db.cjs`、`tests/public-ghost-browser.cjs`、计划/讨论与隔离证据 JSON。
- 发布记录提交：本文件、`tests/public-ghost-online-check.cjs` 与线上验证证据 JSON 随后单独提交并推送（提交见交付回复）。被 `.gitignore` 忽略的 `.log` 与 PNG 截图不纳入 git，PNG 保留在本地证据目录。

## 三、线上 PostgreSQL 17.11 迁移

### 迁移前只读核对

- `PostgreSQL 17.11 on x86_64-pc-linux-gnu`，当前角色 `cloudbase_postgres_postgres_8ivzd4tg`，库 `postgres-8ivzd4tg`；`gen_random_uuid()` 可用。
- `public_ghosts` 表不存在；6 个公开影子函数均不存在；既有 `submit_result`、`claim_entry`、`current_challenge`、`my_rank` 规范化正文 MD5 与迁移前记录一致（`18c0be64…`、`095163fa…`、`199e7458…`、`51b4862a…`）。
- 基线数据行数：`challenges=21 / submissions=14 / daily_best=8 / entries=20 / friend_targets=0`；四张旧表 RLS/策略/ACL 已记录基线（`challenges`/`daily_best` 1 条策略，`entries`/`submissions` 0 条策略；`entries`/`submissions` 表 ACL 含 `anon`/`authenticated` 的既有宽权限保持不动）。
- 当前活动赛题：`id=11`、`version=1`、`map_code=R1-000LFVQ`、`climate=clear`，当时该赛题 `daily_best=0 / accepted submissions=0 / entries=0`。

### 分块执行与逐块核对

将 `010_public_ghosts.sql` 按原文拆为 7 个 `DO $migration$` 块，通过平台 `mode=migrate` **每次一条语句**顺序执行（未执行回滚脚本）：

| 块 | 内容 | SHA-256（块原文） | 执行结果 |
| --- | --- | --- | --- |
| 1 | `public_ghosts` 表、RLS、收紧表权限 | `2ee0490d…` | 成功；11 列、PK、`source_submission_id` UNIQUE、3 FK、3 CHECK、2 索引；RLS 开启、策略 0、表 ACL 仅 owner+`service_role`，无 `anon`/`authenticated`/`PUBLIC` |
| 2 | `valid_public_ghost_samples(jsonb,integer)` | `a80956d2…` | 成功；`SECURITY INVOKER`、IMMUTABLE、`search_path=pg_catalog, public`，无客户端 EXECUTE；探针有效 `true`、首点非 0/非整数 `false` |
| 3 | `public_ghost_response(uuid,uuid,text,integer)` | `5bf24362…` | 成功；`SECURITY DEFINER`、STABLE、固定 `search_path`，无客户端 EXECUTE；空结果探针正常 |
| 4 | `get_public_ghost(text)` | `5312dd39…` | 成功；`SECURITY DEFINER`、STABLE、固定 `search_path`，仅 owner/`anon`/`authenticated`/`service_role` 可 EXECUTE；非法/不存在引用返回 `GHOST_UNAVAILABLE` |
| 5 | `revoke_public_ghost(text,text)` | `09a3f9c3…` | 成功；`SECURITY DEFINER`、固定 `search_path`，ACL 仅客户端角色可执行；无会话/无效 token 返回 `AUTH_REQUIRED` |
| 6 | `list_my_public_ghosts(text,integer)` | `e06ca053…` | 成功；`SECURITY DEFINER`、STABLE、固定 `search_path`，ACL 正确；无会话/无效 token 返回 `AUTH_REQUIRED` |
| 7 | `submit_result_with_ghost(10 参数)` | `496b0e45…` | **首次传输尝试遇错→停止核对→按文件原文重发成功**（下详） |

**第 7 块异常与处置（如实记录）**：

- 首次提交第 7 块时平台返回 `DATABASE_42601: syntax error at or near "-"`。原因是我在把块原文转成 `sqlBase64` 传给工具时本地拷贝出现偏差（插入/串改了片段），并非 `010_public_ghosts.sql` 文件内容问题；错误发生在解析阶段。
- 立即停止后续动作并只读核对：`submit_result_with_ghost` 函数数量 0、`public_ghosts` 行数 0、前 5 个函数仍在；确认没有部分对象或数据被提交，未执行回滚脚本，未盲目重试。
- 随后从 `010_public_ghosts.sql` 重新机械编码整块并单次执行成功；核对函数 `SECURITY DEFINER`、`search_path=pg_catalog, public`、返回 `json`、ACL 仅客户端角色可执行，规范化正文（去空白）MD5 为 `1fd1abef5b3e90551611a6c6e90da279`，与脚本文件计算值完全一致（其他 5 个新函数规范化 MD5 亦逐项匹配脚本原文）。

### 迁移后最终核对

- 新表列、约束、索引、RLS/策略/ACL 与预期一致；6 个新函数属性与 ACL 正确，2 个内部辅助函数对客户端不可执行。
- 既有 `submit_result` 规范化正文 MD5 仍为 `18c0be64df7b4cdf763dae3cdd84bbb7`，未被修改；旧四表 RLS/策略/ACL 与迁移前一致。
- 行数仍为 `challenges=21 / submissions=14 / daily_best=8 / entries=20 / friend_targets=0 / public_ghosts=0`，未改动任何旧数据。
- 未执行回滚脚本；`010_public_ghosts_rollback.sql` 会删除公开影子授权记录，如需回滚必须另行授权并在清理/备份影子数据后手动执行。

## 四、构建与部署

- 产物备份：`/tmp/public-ghost-rollback/index.pre-public-ghost.html`（迁移前线上产物，SHA-256 `3763ce995f91cd0c52eeefc5c08cc91d50ad5d39946eb06efa74406b05b76f74`）。
- 构建：`node tests/build-deploy.cjs` → `.deploy-overdrive/index.html` SHA-256 `0de8aa6c6d7e79a9e2e911480ac6fff6870f3ae8c9f0ae073558da5d0aa7d4ba`（400,730 B；gzip 141,751 B）；源码与产物 4 个 `<script>/<style>` 块逐字节一致。
- 部署：应用 `wbapp_pq3cvTrWXlXG5n1SZoB8z1`，`verified=true`，`deployedAs=web-page`；分享链接不变：https://overdrive-nightshift-63026.app.workbuddy.host/?sharecode=QRQW5M6N5G 。
- 部署后用 `curl` 拉取线上原始 HTML，SHA-256 与本地产物逐字节一致（`0de8aa6c…`）。
- 回退口径：仅回退页面时可用备份产物覆盖 `.deploy-overdrive/index.html` 后重新部署；数据库回滚未执行，且会删除公开影子表及授权/撤销记录，不在本轮自动执行。

## 五、线上真实环境验证（64/64 通过，227.5s）

脚本 `tests/public-ghost-online-check.cjs`；最终证据 `docs/superpowers/evidence/public-ghost-online/online-check.json`（22 张截图在 `shots/`）。真实部署页面 + 真实云端 SDK/RPC/PostgreSQL 17.11。

### 环境与替代说明

- Playwright 1.66.0 + 桌面 Chrome `159.0.8154.113` headless（ANGLE Metal，renderer `ANGLE (Intel, ANGLE Metal Renderer: Intel(R) Iris(TM) Plus Graphics, Unspecified Version)`）；视口模拟 **竖屏 402×776、横屏 776×402（触控模拟）、PC 1280×800**，**非实体手机实测**。
- 测试环境经本机代理访问 CDN/云服务；页面以真实 `https://overdrive-nightshift-63026.app.workbuddy.host/?sharecode=QRQW5M6N5G` 加载。
- 隐藏的 `navigator.share` 由测试初始化注入的捕获器替代（仅记录页面传给系统分享的参数，产品代码未改动，类似前次线上验证），用于验证链接白名单；**系统原生分享面板、在线剪贴板复制失败/手动回退未在本轮线上实测**（隔离浏览器验收已覆盖复制失败/手动回退）。

### 覆盖与结果

每个视口 21 项 + PC 额外旧路径 1 项，共 64 项全部通过：

1. **登录与面板**：真实登录界面登录测试账号 `10007`；三视口每日面板加载 `R1-000LFVQ`（2.60 km，晴朗单圈计时）；公开勾选框仅登录态显示且默认关闭；勾选框与「我的公开影子」可滚动到达、命中可点击、无横向溢出（横屏面板内容可纵向滚动）。
2. **逐次同意与真实成绩提交**：三视口均勾选同意 → 点击开始（真实 `claim_entry`）→ 未修改页面、无注入加速，在桌面 Chrome 实时完成整圈（约 37.4 秒赛时，867 个采样点）→ 真实 `submit_result_with_ghost` 返回 accepted 并提示「影子已公开」；返回榜单后下次开赛勾选框复位为未勾选。
   - 云库核对：3 条成绩均 `accepted`、`strict_valid=true`、`time_ms=37418`、`samples` 首点 `[0,0,0,0]`、末点 `[37418,-757,0,13]`；3 个影子 `owner_uid` 均为测试账号 uid、`expires_at=challenges.end_at`。
   - 每个正向上报产生 1 条 submissions / 1 条 daily_best / 1 条 public_ghosts / 1 条已消耗 entries。
3. **影子管理、分享与隐私**：列表行显示影子时间，分享/撤销按钮布局可点击；分享文本 URL 参数仅 `sharecode=QRQW5M6N5G` 与 `ghost=<32 位十六进制>`；不含账号编号、密码、会话 token、游客 key、成绩时间；成功后手动文本框隐藏且清空（FT-1 保持）。
4. **未登录接收者**：三视口未登录打开有效链接均自动显示公开影子与冻结时间，隐藏同意与「我的公开影子」入口，显示开始按钮；点击前无 `claim_entry` 请求；主动点击开始后真实 `claim_entry` 成功并进入发车倒计时（携带影子进入比赛；未额外逐帧检查线上影子渲染像素，隔离验收已验证 `publicGhost`/`sampledGhost` 绘制）；3 个接收者各留下 1 条未消耗 entries。
5. **退出/重新登录/撤销**：退出登录后本机会话清除；重新登录得到新会话；再次打开「我的公开影子」仍列出该影子，点击撤销后列表清空（`当前没有有效的公开影子`）；6 次登录会话经 DB 核对全部 `revoked_at` 非空；3 个影子均保留行且 `revoked_at` 非空。
6. **无效/撤销链接降级**：三视口未登录打开已撤销影子、格式非法 `ghost=bad`、不存在全零引用，均明确提示不可用/失效、隐藏开始、无 `claim_entry`、不自动开赛；页面脚本错误 0。
7. **旧每日挑战**：
   - 旧「分享挑战」三视口均可用：参数仅 `sharecode` + `share=11.1`；旧链接自动打开当前赛题并显示「仍可参与」，不调用 `get_public_ghost`、不自动领证。
   - PC 额外登录态不勾选公开，实时完成整圈：真实旧 `submit_result` 路径 `accepted`（867 点、紧约束通过），提示「提交成功」且不提示影子已公开；云库该成绩无对应 `public_ghosts` 行。
8. **好友目标**：三视口榜单行「目标」均调用真实 `create_friend_target`（同一合成榜首样本幂等得到目标 `1951d5ea595f4e70a60d85374a4bfedb`），分享链接参数仅 `sharecode`+`share`+`target`；目标链接自动打开显示「榜单目标」，不自动领证。

### 数据保护与清理

- 所有测试数据使用明确前缀 `player_key = LIVEPG25_*` 与独立浏览器上下文；仅登录测试账号 `10007`，未访问/写入其存档、密码、名称（`game_account.updated_at` 保持 `2026-12-18T16:15:33.499096+08:00`，`cloud_save.updated_at` 保持空值不变）。
- 验证结束按精确条件清理本轮合成数据：`public_ghosts` 3 行（先确认均已撤销）→ `friend_targets` 1 行 → `daily_best` 4 行 → `submissions` 4 行 → `entries` 7 行 → 本轮 6 个会话的 token_hash（先确认均已撤销）。清理后行数恢复基线：`challenges=21 / submissions=14 / daily_best=8 / entries=20 / friend_targets=0 / public_ghosts=0`；`LIVEPG25_%` 残留计数全部为 0；测试账号会话数回到验证前的 12 条（其中 1 条验证前已存在的活跃会话未触碰）。
- 首轮线上脚本失败运行（59/64）产生的合成数据也已在重跑前按同一精确条件清理，并再次核对恢复基线。

### 失败证据与修正（均为验证脚本问题）

首轮线上运行 59/64（275.6s），失败项保留于 `online-check-before-script-fix.json`：

1. 3 项「旧分享链接…不触发影子读取」误报：检查脚本在同一页面先访问了其他影子链接，累计 `get_public_ghost` 请求计数未取差值；改为比较跳转前后增量。
2. 1 项横屏「我的公开影子列表布局」误报：测量 `elementFromPoint` 前未把列表行滚入可视区；改为先 `scrollIntoViewIfNeeded` 再测量（产品本身可点击，随后真实分享成功）。
3. 1 项 PC 收尾异常+遗留 1 个活跃会话：PC 额外未勾选整圈结束后停在完赛面板，`#accountButton` 不可见导致收尾退出登录失败；脚本修正为返回榜单→关闭面板→回到首页后退出，并清理该轮会话。
4. 顺带修正测试注入：`addInitScript` 原会重置 `nightshift-daily-player`，改为仅在缺失时写入，使 PC 旧路径使用独立测试前缀并单独核对。

修正脚本后复跑 64/64；未修改产品源码，未删除或放宽任何验收断言。

## 六、未验证项、平台与产品边界

- **未验证环境**：实体手机、微信内置浏览器、真实 GPU（本轮为桌面 Chrome headless + Intel 集显 ANGLE Metal，非手机/独立显卡实测）、系统原生分享面板；在线剪贴板复制失败/手动回退、断网队列/响应丢失/账号切换重试仅依据隔离浏览器验收结果，本轮线上未重跑。
- **未执行**：完整历史回归套件（沿用同哈希 `overdrive.html` 的隔离验收：DB 45/45、浏览器 80/80、相关 Node 与每日分享回归；本轮线上专项 64/64）；生产库回滚脚本与恢复演练。
- **平台能力边界未核实**：RPC 请求/响应体字节上限、数据库/应用容量与资源点计费、应用层限流、官方整库备份/时点恢复、网关日志保留期。
- **自动清理未落地**：`public_ghosts` 无 `pg_cron`/常驻 worker；过期或撤销的记录只在读取时失效，不会自动删除，长期会累积，需要后续治理（容量/手动清理策略另行设计）；撤销/过期后已下载到对方设备的轨迹无法收回。
- **线上既有差异**：`entries`/`submissions` 表级 ACL 仍宽于仓库 `001`（依赖无策略 RLS 兜底），不在本次 `010` 范围，未改动；`resolve_session`/`session_revoke` 既有 PUBLIC EXECUTE 未收紧。
- **可见范围**：公开影子性能/绘制与物理隔离沿用隔离浏览器验收结论；本轮线上只核对页面交付、云端 RPC/数据白名单、主动开赛入口与降级，不检查逐帧渲染像素。
