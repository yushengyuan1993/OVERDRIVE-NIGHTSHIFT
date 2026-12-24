# 好友目标首期 · 提交、迁移、部署与线上验证（2026-12-24 21:33–21:47）

依据[隔离库与浏览器验证](2026-12-24-friend-target-verification.md)、[本地实现与交接](2026-12-24-friend-target-implementation.md)与[云端只读能力核对](2026-12-24-friend-target-readonly-capability-check.md)。用户在本轮授权提交、推送、线上数据库迁移与部署，并要求部署后在真实线上环境覆盖好友目标分享/打开、旧赛题分享、每日挑战入口及登录/未登录、竖屏/横屏/PC 验证。

状态：**已提交推送、009 迁移已应用并核对、产物已部署、线上真实环境验证 112/112 通过；临时合成验证数据已精确清理**。未验证项与平台能力边界见末节。

## 一、提交与推送

- 基线 `b42b81f`；提交 `863df93ed335ca6dbef9c0679af3081ec1575d6b`（`feat: add friend target sharing with isolated DB and browser verification`），已推送 `origin/master`。
- 提交前核对：`overdrive.html` SHA-256 `19e86ef32618e03accacb76945fcc9105f46d75684cd14cc782a6f93c92a15d2`，与隔离验证版本一致；`docs/superpowers/database/009_friend_targets.sql` SHA-256 `582499b8fad3d1982c6167e46be304048e67762542c006c5abdfff9821e7cfa6`；回滚脚本 SHA-256 `ea5eeafc169c128fbf5f5a1bd943322522a56529d91e16cb8166789af66ba96b`。
- 首提交纳入产品、测试、迁移/回滚脚本、计划/讨论与 JSON 证据（提交 `863df93`）；本记录与新增线上核查脚本/证据随后单独提交，不提交被 `.gitignore` 忽略的 PNG 截图与 `.log`。`AGENTS.md` 既有未点名改动保持在工作区，未提交或丢弃。
- 修正 `tests/friend-target.cjs` 行尾空白后复跑 `friend-target.cjs`、`friend-target-flow.cjs` 通过；产品代码未再变动。

## 二、线上 PostgreSQL 迁移（PostgreSQL 17.11，平台单语句模式）

迁移前只读核对：`PostgreSQL 17.11 on x86_64-pc-linux-gnu`，当前角色 `cloudbase_postgres_postgres_8ivzd4tg`；`friend_targets` 与两个函数均不存在；`gen_random_uuid()` 可用；旧表行数 `challenges=21 / submissions=14 / daily_best=8 / entries=20`；旧四表 ACL/RLS 与既有 4 个 RPC ACL 已记录基线；当前 `challenge_id=10`、version=1、`map_code=R1-000LFVP`，当时 `daily_best=0 / accepted submissions=0`。

按 `009_friend_targets.sql` 三个 `DO` 块逐条以 `mode=migrate` 执行（未执行回滚脚本）：

1. **建表块**：执行成功。核对 `friend_targets` 列（`target_ref` 主键文本、`source_submission_id uuid NOT NULL UNIQUE`、`challenge_id bigint NOT NULL REFERENCES challenges(id)`、`version/map_code/climate/time_ms/expires_at/created_at`）、约束（PK、UNIQUE、FK、target_ref 32 位十六进制 CHECK、`time_ms>0` CHECK）、索引 `friend_targets_pkey`/`friend_targets_source_submission_id_key`；RLS 开启且策略数 0；表 ACL 仅 owner 与 `service_role`（无 `anon`/`authenticated`/`PUBLIC` 授权）。
2. **`create_friend_target(bigint,bigint)` 块**：执行成功，但随后的定义核对发现首个函数正文中时间窗口条件写作 `c.start_at <= now()`，与脚本原文 `now() >= c.start_at` 字面不一致（语义等价）。已暂停后续操作，随后以脚本原文执行单条 `CREATE OR REPLACE FUNCTION` 修正；复核 `SECURITY DEFINER`、`search_path=pg_catalog, public`、返回 `json`、ACL 仍为 owner + `anon`/`authenticated`/`service_role` EXECUTE，非法参数探测返回 `{"valid":false,"reason":"TARGET_UNAVAILABLE"}`。
3. **`get_friend_target(text)` 块**：执行成功，但核对发现函数正文存在别名笔误（`q.target_ref` 代替 `t.target_ref`），只读探测报 `42P01`。未创建目标数据、未运行回滚，立即以脚本原文执行单条 `CREATE OR REPLACE FUNCTION` 修正；复核无 `q.` 残留、`t.target_ref` 条件、源提交 `status='accepted'`、赛题窗口与 `expires_at` 条件、`STABLE SECURITY DEFINER`、固定 `search_path` 与 ACL 正确；非法/空/不存在引用均返回统一 `TARGET_UNAVAILABLE`。

> 说明：上述两处为首次传输/录入函数块正文时的偏差，不是 `009_friend_targets.sql` 脚本内容问题；已按「发现不一致即停止、不重试、不回滚删数据」处理，并用脚本原文修正后逐项核对。最终线上两函数定义与脚本正文一致（PostgreSQL 仅做等价格式规范化）。

最终核对：`has_table_privilege('anon'/'authenticated', friend_targets, SELECT/INSERT/DELETE)` 均为 `false`，`has_function_privilege('anon'/'authenticated', 两 RPC, EXECUTE)` 均为 `true`，`pg_policies` 对新表 0 条，`relrowsecurity=true`；旧四表行数与 ACL/RLS 与迁移前一致。迁移后至清理前 `friend_targets` 行数 0。未对旧表执行任何结构/权限覆盖。

## 三、构建与部署

- 备份原产物：`/tmp/friend-target-rollback/index.pre-friend-target.html`（R2/D10 线上产物，SHA-256 `b36bb504bd8042a3b06339a022adb8e3d31ebd08bba4b9d02bbebf4082b6164f`）。
- 构建：`node tests/build-deploy.cjs` → `.deploy-overdrive/index.html` SHA-256 `3763ce995f91cd0c52eeefc5c08cc91d50ad5d39946eb06efa74406b05b76f74`，390,103 B / gzip 138,920 B；源码与产物 4 个 `<script>/<style>` 块逐字节一致。
- 部署：复用应用 `wbapp_pq3cvTrWXlXG5n1SZoB8z1`，`verified=true`，`deployedAs=web-page`，分享链接不变：https://overdrive-nightshift-63026.app.workbuddy.host/?sharecode=QRQW5M6N5G 。
- 部署后原始 HTML 通过 `curl` 获取，SHA-256 与本地部署产物逐字节一致（`3763ce99…`）。
- 回退口径：若仅回退页面，将 `/tmp/friend-target-rollback/index.pre-friend-target.html` 复制回 `.deploy-overdrive/index.html` 后重新部署；**数据库迁移未执行回滚**，`009_friend_targets_rollback.sql` 会删除新表与 RPC（包含已生成目标数据），需另行明确授权并先记录/备份目标数据，不在本轮自动执行。

## 四、线上真实环境验证（112/112 通过，49.3s）

脚本 `tests/friend-target-online-check.cjs`；证据 `docs/superpowers/evidence/friend-target-online/online-check.json`。真实线上页面 + 真实云端 SDK/RPC + 真实 PostgreSQL 17.11；桌面 Chrome（Playwright `channel=chrome`）视口/触控模拟，非实体手机。覆盖 3 视口（竖屏 402×776、横屏 776×402、PC 1280×800）× 登录/未登录 = 6 组各 18 项，另有部署产物 1 项 + 测试账号登录/退出 3 项。

### 验证数据与环境边界

- 线上当日活动赛题（id=10）验证前 `daily_best=0`，无法自然产生可分享的已接受成绩。为验证正向「创建目标→分享→打开」链路，临时以管理员单语句写入 1 条合成公开榜单样本（`submissions.id=26` / `submission_id=4e5bc78e-8b10-4a9b-b804-394d9f7cedfe`，`daily_best.id=24`，`player_key=LIVE_FT_PROBE_20261224_9f3a`，`time_ms=61234` 即 `01:01.234`），仅用于驱动真实 `create_friend_target` / `get_friend_target` RPC 与页面流程，不冒充正常 `submit_result` 写入路径；验证后逐条按精确 `WHERE` 删除对应 `friend_targets`、`daily_best`、`submissions` 行，未创建 `entries`，未触碰既有的 21/14/8/20 行数据。清理后计数恢复 `challenges=21 / submissions=14 / daily_best=8 / entries=20 / friend_targets=0`，合成探测残留为 0。
- 登录态使用测试账号 `10007` 通过真实登录/退出 UI 登录一次并在三视口复用会话（仅登录、读取，不修改存档/密码/名称），验证结束已退出登录并撤销会话；未提交成绩、未领取参赛凭证、未调用 `claim_entry`/`submit_result`/存档写入类 RPC。分享使用页面内 `navigator.share`/剪贴板捕获替代系统原生分享面板；页面脚本错误计数 0。

### 结果摘要

- **部署产物**：线上原始 HTML 与部署产物 SHA-256 一致。
- **每日挑战入口**：三视口 × 登录/未登录均可见、可点击 `#dailyButton`，弹出面板后 `#dailyMeta` 加载（当前 `R1-000LFVP` 赛题，晴/单圈计时），`#dailyStart` 与 `#dailyShare` 可用；账号状态为未登录或「已登录 · 编号 10007」。
- **榜单目标创建与分享**：复用当前榜单的临时合成行，每条件均出现「目标」按钮且元素命中测试可点击；点击后调用真实 `create_friend_target`，显示「已准备好」与「分享榜单目标」，点击后捕获文本：`超限环线 · 榜单目标 01:01.234` + 打开链接；六条件均得到同一目标引用 `478f8352523f451ba13064227ff6d20c`（服务端唯一约束幂等）；链接参数仅 `sharecode=QRQW5M6N5G`、`share=10.1`、`target=<32 位十六进制>`，无访问码、令牌、游客 key、成绩时间或 URL 片段；分享成功后手动文本框收起清空（FT-1 修复在线上保持）。
- **有效目标链接打开**：六条件均自动打开每日面板并调用真实 `get_friend_target`，显示冻结目标时间 `01:01.234` 与「有效期至…（北京时间）」，`#dailyStart` 可见且可点击、`#dailyShare` 保留、`#dailyTargetShare` 隐藏；登录态在目标页保持；未触发 `claim_entry`；无脚本错误。
- **旧赛题分享**：`?sharecode=…&share=10.1` 在六条件自动打开，显示当前赛题与开始/旧分享按钮，不显示目标状态；点击「分享挑战」得到仅含 `sharecode` + `share=10.1` 的链接，无 `target` 或敏感参数；无脚本错误。
- **不存在目标**：`target=ffff…` 在六条件均显示「已过期或暂不可用」，隐藏开始与目标分享、保留旧分享入口；无脚本错误。
- **测试账号退出**：验证后退出登录成功，账号状态恢复未登录；会话已撤销。

### 测试脚本修正（非产品缺陷）

首轮线上脚本运行 37/46（9 项失败）后定位为脚本自身问题：① 脚本顶层常量名 `URL` 遮蔽了 Node 的 `URL` 构造器，导致分享文本解析返回 null；② 登录态页面在会话异步校验完成前即读取账号状态。修正脚本为 `LIVE` 常量与等待账号状态后复跑 112/112；产品源码哈希与部署产物未因此变更。首轮失败不计为产品问题，最终结果以 `online-check.json` 为准。

## 五、未验证项与已知平台/产品边界

- **未验证**：实体手机、微信内置浏览器、真实 GPU、真实系统原生分享面板；本轮未重跑完整历史浏览器/Node 回归套件（隔离库与浏览器专项 25/25、102/102 的结果基于相同 `overdrive.html` 哈希；本轮仅复跑受空白修正影响的 `friend-target.cjs`/`friend-target-flow.cjs`、构建一致性检查及线上 112 项专项）。
- **迁移执行环境**：云端已按 PostgreSQL 17.11 与平台单语句 `mode=migrate` 逐块执行并核对；隔离库验证环境为 PostgreSQL 18.4。线上未做 `SET ROLE anon/authenticated` 直连拒绝实测，权限结论来自线上 ACL/RLS/`has_*_privilege` 核对与隔离库 `42501` 实测。
- **平台能力边界**：目标创建不要求登录，依据游客公开榜单无法证明分享者对成绩/账号归属，界面按「分享榜单目标」表述；平台容量上限、速率限制、官方整库备份/时点恢复、网关日志保留期仍未核实；无 `pg_cron`/常驻清理任务，90 天保留为设计值，过期目标仅读取时失效，不会自动删除；`entries`/`submissions` 线上表级 ACL 宽于仓库 `001`（当前由无策略 RLS 兜底）不在 009 本次迁移内，未改动。
- **合成样本边界**：线上正向目标验证使用的榜单样本为临时管理员合成行（非真实玩家成绩，也非完整赛事提交链路出的成绩），已在验证后精确清理；正常成绩提交与开奖资格链路沿用既有未改动路径。
- 本轮未遗留测试进程或临时 PostgreSQL 进程；无真实玩家存档/密码/成绩被修改。
