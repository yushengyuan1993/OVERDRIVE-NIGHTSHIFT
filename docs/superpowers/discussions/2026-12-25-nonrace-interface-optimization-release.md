# 非比赛界面优化与截图细节调整 · 交付、压缩部署与线上验证

- 日期：2026-12-25（GMT+8）
- 范围：交付非比赛界面布局/操作体验优化及后续两处截图细节调整；按用户授权使用既有压缩流程构建、提交、推送并部署，随后精简线上验证。
- 关联：[实现与验证](2026-12-25-nonrace-interface-optimization.md)、[截图细节调整复验](2026-12-25-nonrace-screenshot-polish.md)、[计划](../plans/2026-12-25-nonrace-interface-optimization.md)。

## 1. 构建与版本核对

- 源码目录 `src/overdrive`，`node tools/assemble-overdrive.cjs --check` 通过：根入口 `overdrive.html` 与源码逐字节一致，416,239 B，SHA-256 `6246824e6a715a161106c74059b548f98f3a6e339d121185961c505208664d31`。
- 继续使用 `tests/build-deploy.cjs`（固定 `terser@5.51.4`、`csso@5.0.5`）：内存组装 → 校验根入口同步 → 去注释/空白、压缩 CSS 与 3 段 JS → 写 `.deploy-overdrive/index.html`；根入口仍为未压缩可直接 `file://` 打开的单文件。
- 压缩前后大小（gzip 为 Node zlib 默认级别）：

| 项目 | 压缩前（根入口） | 压缩后（部署产物） | 减少 |
| --- | ---: | ---: | ---: |
| HTML 总字节 | 416,239 B | **303,035 B** | 113,204 B（**27.2%**） |
| gzip | 145,542 B | **110,691 B** | 34,851 B（23.9%） |
| `<style>` 块 | 57,780 B | 55,456 B | 2,324 B |
| `game.js` 块 | 258,933 B | 176,986 B | 81,947 B |
| `daily.js` 块 | 38,847 B | 26,157 B | 12,690 B |
| `account.js` 块 | 31,949 B | 20,392 B | 11,557 B |

- 部署产物 `.deploy-overdrive/index.html`：303,035 B，SHA-256 `b9086d93f96c325b65c60283b2127f35926bee8b5190cc0149bfaaa7764a03f6`。
- `tests/deploy-artifact-check.cjs` 离线产物冒烟 **20/20** 通过（四类内联块均实际压缩、全部元素 id 保留、脚本语法可解析、file:// 断网首页六图/雾岭下行可启动暂停退出、无静态外链）；证据 `../evidence/nonrace-screenshot-polish/deploy-artifact-check.json` 与 `.log`。
- 旧部署产物备份于 `/tmp/nonrace-release-rollback/index.pre-nonrace.html`（298,199 B，`e5f38382…`）。

## 2. 提交、推送与部署

- 功能/测试/证据/文档提交：**`e716eaf`**（`feat: optimize non-race interfaces and polish screenshot details`），已推送 `origin/master`（`5a5d826..e716eaf`）。
- `AGENTS.md` 既有未提交改动保留、未纳入提交（SHA-256 `a473297e…`）。
- 部署：`workbuddy_sites_deploy` 复用既有应用 `wbapp_pq3cvTrWXlXG5n1SZoB8z1`，返回 `verified=true`；线上链接不变：https://overdrive-nightshift-63026.app.workbuddy.host/?sharecode=QRQW5M6N5G
- 部署后抓取线上页面 HTTP 200、303,035 B，SHA-256 `b9086d93…`，与压缩产物逐字节一致。

## 3. 精简线上验证

- 脚本：`tests/nonrace-online-check.cjs`；结果 **52/52 通过（57.9s）**。
- 环境：Playwright 1.66.0 + 桌面 Chrome `159.0.8154.113` headless 视口模拟（**非实体手机实测**），竖屏 `375×667`、横屏 `667×375`（触控视口模拟）与 PC `1280×800`，各覆盖登录/未登录，真实线上页面与真实云端 SDK/RPC/PostgreSQL。
- 部署版本：线上 HTML 与压缩产物字节一致、SDK 就绪、首页无横向溢出、账号/每日入口可见。
- 首页：六图起点「夜港高架」、`01 / 06` 步数，点击 `#next` 切换至「落日海湾」正常。
- 车库：可见车漆/尾焰色块均 ≥44×44px、车型名可见、`#leaveGarage` 返回可达，无裁切/小目标/按钮重叠/横向溢出；未点击涂装、选用或更改车辆。
- 更多赛制：`.modeCard` 四卡分组、雾岭预览路径与 `4.63 km` 说明可见、开始雾岭下行与关闭按钮可达、无溢出裁切；未启动比赛。
- 每日挑战：6 组均显示 `R1-000LFVQ · 2.60 km` 单行、预览 SVG 64×64（竖屏/PC）与 45×45（横屏）、开始/分享/关闭按钮 ≥44px 且命中；登录后额外确认公开影子授权区显示、24px 自绘勾选框与「我的公开影子」入口可见；未点击开始、分享或提交。
- 账号：未登录 3 组三标签切换与登录/创建/恢复码按钮可达；登录 3 组使用测试账号 `10007` 界面登录，检查 `#acNewName` 与 `#acSetName` 布局（保存按钮 ≤110px、两者 ≥44px、无重叠溢出）、长用户名可查看、底部同步/退出可达；未编辑或保存用户名、未改密码/存档/成绩。验证后界面退出并撤销本次 3 个临时会话（仅在报告中记录 token SHA-256 前 12 位，不保存明文）；只读复查确认本轮会话均已撤销（`revoked_at` 非空）。
- RPC 边界：只读汇总仅 `current_challenge`、`my_rank`、`account_login_identity`、`save_download`，写类 RPC 0 次，无页面脚本错误。
- 证据：`../evidence/nonrace-interface-optimization/online/online-check.json`、`online-check.log` 与 18 张本地截图（PNG 未入库）。

## 4. 失败证据与清理

保留两轮线上验证失败记录，未删除或放宽产品断言：
- `online-check-run1.log`（34/46）：12 项均为脚本预期偏差——车库测量把 `hidden` 的锁定色块按钮算作 0px、登录前首页按钮标签与每日公开影子授权区按未登录态检查。修正脚本后复验。
- `online-check-run2.log`（49/52）：全部产品项通过，但 3 项清理步骤因脚本在账号弹窗已关闭状态下直接点击 `#acLogout` 超时，导致 3 个临时会话未由脚本撤销；已按精确 `token_hash` 将这 3 个会话标记为 `revoked_at=now()`（仅会话撤销，未改动账号资料/密码/存档/成绩），并修复脚本在退出前重新打开账号弹窗，最终 52/52 通过且 3 个新会话均由界面退出撤销。

## 5. 未验证事项与边界

- 实体手机、微信内置浏览器、真实移动 GPU、原生系统分享、真实软键盘与硬件旋转未验证；全部浏览器结果来自桌面 Chrome 视口模拟。
- 未修改真实账号资料、密码、存档、成绩或每日赛题；未在线上提交成绩、上传/恢复云存档或启动/完成比赛。
- 部署产物仅运行离线冒烟 20/20 与线上精简验证 52/52；未用压缩产物重跑全部历史浏览器回归，相关路径在根入口源码上已通过综合 351/351 与定向回归覆盖。
- 未验证真实低端设备/弱网下的压缩产物运行差异、真实云端边缘缓存或首屏交互性能。
- 未执行部署回滚；旧产物备份保留在 `/tmp/nonrace-release-rollback/`。
