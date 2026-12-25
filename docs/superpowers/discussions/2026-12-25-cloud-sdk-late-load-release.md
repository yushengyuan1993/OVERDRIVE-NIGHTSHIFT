# 云 SDK 延迟加载恢复：提交、部署与精简线上验证

时间：2026-12-25 10:54 – 10:59（GMT+8）。
状态：**已提交推送（`6f8535c`）、构建并部署，线上 HTML 与本地构建产物一致；精简线上验证 28/28 通过。** 受控 10 秒延迟未在线人为复现；桌面 Chrome 视口模拟，不是实体手机实测。

依据：[实现记录](2026-12-25-cloud-sdk-late-load-fix.md)、[浏览器验收记录](2026-12-25-cloud-sdk-late-load-verification.md)。

## 0. 核对与提交

- 源码 `overdrive.html` SHA-256 `692ad1a5e5e925aafef283605b19d66a20a03ef802b693a52ccd16fc1a476607`，与浏览器验收版本一致；本轮未再修改产品代码。
- 测试：`tests/cloud-sdk-late-load.cjs` SHA-256 `ae2530f9…`、`tests/cloud-sdk-integration.cjs` SHA-256 `83bf8ad9…`、`tests/cloud-sdk-late-load-browser.cjs` SHA-256 `4bed7195…`。
- 功能提交：`6f8535c` `fix: recover late-loaded cloud SDK and preserve pending sessions`，已推送 `origin/master`。包含产品修复、3 个测试脚本、实现/浏览器验证记录、README 索引与浏览器验收 JSON；未包含无关改动。
- 工作区既有无关的 `AGENTS.md` 修改（Codex/WorkBuddy 分工）保留未提交，哈希仍为 `a473297e874f56a585e0e812f17e6f04097a285d42799c42dcaa1a6b72bfc329`；PNG 截图与 `*.log` 按仓库规则仅留存本地不提交。
- 本批无数据库迁移；仅前端部署与云端既有 RPC 交互。

## 1. 构建与部署

- 构建前线上 HTML：`HTTP 200`，405,456 B，SHA-256 `9a22bbdb069244cec3925710297e8a925a2fb71d6bb8f05a3caf8db465ba755f`（周末三站杯版本）；旧部署副本已备份到 `/tmp/cloud-sdk-rollback/index.pre-cloud-sdk.html`（同哈希）。
- 按既有流程执行 `node tests/build-deploy.cjs`：
  - 源码 409,611 B；
  - 构建产物 `.deploy-overdrive/index.html`：**406,727 B / gzip 143,377 B**，SHA-256 **`5e944b760baf0cef0837d20a4d1ad262581a8c271e7a0e0b9e2cebb9d484a184`**；
  - 源码与产物各 4 个 `<script>/<style>` 块逐块字符串一致；产物包含 `sessionCheckUnavailable`、`sessionCheckSeq`、SDK `load` 监听与「已保存登录 · 待验证」标记。
- 部署：复用已有应用 `wbapp_pq3cvTrWXlXG5n1SZoB8z1`、目录 `.deploy-overdrive`，返回 `verified=true`，访问链接不变：
  https://overdrive-nightshift-63026.app.workbuddy.host/?sharecode=QRQW5M6N5G
- 部署后拉取线上原始 HTML：`HTTP 200`，406,727 B，SHA-256 `5e944b760baf0cef0837d20a4d1ad262581a8c271e7a0e0b9e2cebb9d484a184`，与本地构建产物完全一致。

## 2. 精简线上验证（28/28，29.3 秒）

- 环境：Playwright 1.66.0 + 桌面 Chrome `159.0.8154.113` headless（`ANGLE (Intel, ANGLE Metal Renderer: Intel(R) Iris(TM) Plus Graphics)`）；**桌面 Chrome 视口模拟，非实体手机**。视口：竖屏 `402×776`、横屏 `776×402`（`hasTouch/isMobile` 触控模拟）、PC `1280×800`；每视口分别验证未登录与测试账号 `10007` 登录。
- 真实部署页面 + 真实云端 SDK/RPC/PostgreSQL；验证脚本：`tests/cloud-sdk-late-load-online-check.cjs`。
- 每组检查：
  1. 部署版本：线上页面 `HTTP 200` 且 HTML SHA-256 与构建产物一致。
  2. 页面与云端 SDK 就绪：账号、每日入口可见；首页无横向溢出；6 组从导航到两入口就绪耗时 **1352–1876 ms**，SDK 资源加载耗时 **415–986 ms**；无脚本错误。
  3. 未登录态：账号面板显示「未登录 · 离线游玩不受影响」，无本地会话，面板完整在视口内、无横向溢出、登录按钮可点。
  4. 登录态：界面用测试账号 `10007` / 密码真实登录成功；面板显示「已登录 · 编号 10007」（现有用户名 `bot` 未改动）与「登录成功。」；账号区域在视口内、无横向溢出。验证后界面退出登录，恢复未登录并清除本地会话（面板提示「已退出登录」）。
  5. 每日挑战入口：打开每日面板成功加载当前赛题 `R1-000LFVQ · 2.60 km`、`晴朗 · 单圈计时 · 取今日最快圈`，榜单显示真实空榜文本「今天还没有成绩，抢占榜首。」；开始、分享、关闭按钮均可滚动命中；登录态显示公开影子勾选/管理入口、未登录隐藏；弹窗在视口内且无横向溢出。
  6. 只读边界：全程实际 RPC 仅 `current_challenge`、`my_rank`（未登录）以及 `account_login_identity`、`save_download`、`session_revoke`（登录态）；无 `submit_result`/`submit_result_with_ghost`/`claim_entry`/`save_upload`/`create_friend_target`/`revoke_public_ghost`/`recovery_reset`/改用户名等写入类调用；未点击上传、恢复、开始挑战或分享。
- 失败证据与修正：首轮线上检查 16/28 失败，全部界面与数据实际正常；原因为验证脚本把“无横向溢出”布尔 `docOverflowX` 写反（错误地对 `info.docOverflowX` 取反），非产品问题。保留首轮证据 `online-check-run1-script-boolean-check.json`；仅修正测试脚本布尔判定后复跑 28/28，未修改产品或放宽断言。两轮登录态均通过界面退出并调用 `session_revoke`，共 6 个临时会话 token 哈希记录于证据（仅哈希，未记录原始 token）。
- 未直接查询线上数据库核对会话行或账号行字段；未创建合成成绩、entry、目标或影子，未修改赛题、密码、存档、用户名、成绩。

## 3. 未验证事项与边界

- **在线受控延迟未复现**：未在线上拦截/篡改 SDK 脚本以制造超过 10 秒延迟；本轮实测线上 SDK 资源耗时 415–986 ms，未自然触发迟到加载。超过 10 秒迟到加载、脚本明确失败、会话验证网络失败/异常响应/明确失效/旧请求迟到等已由隔离浏览器验收 107/107 覆盖（见验证记录）。
- **实体环境未验证**：实体手机、微信内置浏览器、真实移动 GPU、原生分享面板未验证；桌面 Chrome 视口模拟不等同于真机实测。
- **未扩大范围**：未重跑全项目回归或周末杯/好友目标/公开影子线上检查；未执行线上开赛、提交、上传/恢复、分享和数据库写入或清理查询；线上账号 `10007` 的现有用户名 `bot` 未修改。
- **既有边界保持**：SDK 脚本明确加载失败后不自动重试、需刷新；已显示超时错误的分享弹窗在 SDK 恢复后不自动刷新、需关闭重开（均已按实现记录由隔离验收核对）。

## 4. 证据

- `docs/superpowers/evidence/cloud-sdk-online/online-check.json`（最终 28/28）。
- `docs/superpowers/evidence/cloud-sdk-online/online-check.log`（本地日志，不入库）。
- `docs/superpowers/evidence/cloud-sdk-online/online-check-run1-script-boolean-check.json`（首轮脚本布尔判定错误失败证据）。
- `docs/superpowers/evidence/cloud-sdk-online/shots/`（12 张本地截图，PNG 不入库）。
- 线上验证脚本：`tests/cloud-sdk-late-load-online-check.cjs`。
