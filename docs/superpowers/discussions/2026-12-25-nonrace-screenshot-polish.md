# 非比赛界面截图细节调整 · 复验记录

## 依据与改动

根据 `nonrace-interface-optimization/after/` 中已生成的截图：

- `l667-out__10-daily.png` 的横屏每日挑战预览中，地图码与里程的 `km` 换到下一行。缩小短横屏的路线预览图，给文字增加空间；未修改内容与赛题逻辑。
- `p375-in__11-account.png` 的登录态账号面板中，保存用户名按钮占据较多横向空间，用户名输入框较窄。缩小该按钮的字体及水平内边距，把更多空间留给输入框；保留原按钮和功能。

两处 CSS 修改同步到源码和根入口；没有改写 WorkBuddy 的现有界面优化与截图证据。

对应 CSS 位置：
- `src/overdrive/game.css` 短横屏容器查询 `@container (max-height:540px) and (min-width:540px)` 中 `#dailyPreview svg{width:clamp(40px,12cqh,56px);height:clamp(40px,12cqh,56px)}`。
- `src/overdrive/game.css` `#accountLoggedIn .acRow button{width:auto;padding-inline:10px;font-size:14px}`。

复验时根入口 `overdrive.html` 为 416,239 B、SHA-256 `6246824e6a715a161106c74059b548f98f3a6e339d121185961c505208664d31`，`node tools/assemble-overdrive.cjs --check` 通过。

## WorkBuddy 复验结果

新增 `tests/nonrace-screenshot-polish.cjs`，使用桌面 Chrome 159.0.8154.113 headless + Playwright 视口模拟（**非实体手机实测**）、离线隔离页、合成账号 `10007 / LongDriverName16` 与内存 SDK；不访问真实云端或真实账号，未发出写类 RPC。

视口矩阵：横屏 667×375、844×390；竖屏 375×667、390×844；短屏 360×560；窄屏 320×568；PC 1280×800，各覆盖登录与未登录共 14 组。截图与机器结果保存在 `docs/superpowers/evidence/nonrace-screenshot-polish/`（PNG 本地留存不入库，报告 `verification.json` 与日志 `verification.log` 留档）。

最终 **126/126 通过**：
1. 横屏每日挑战（667×375、844×390，登录/未登录）：`#dailyCode` 实测 `R1-000LFVQ · 2.60 km` 单行显示；预览 SVG 45×45（667×375）与 47×47（844×390），路线轮廓清晰且保留 `drop-shadow`；地图名/地图码/天气说明无重叠、无文字裁切、无横向溢出；开始挑战、分享挑战、周末三站杯、关闭及登录态公开影子管理均命中且 ≥44px，分享与勾选功能正常。
2. 登录态账号面板（375×667、390×844、360×560、320×568、667×375、844×390、PC）：保存用户名按钮实测 97×44px、14px 字号、水平内边距 10px；375×667 输入框 206×44px，`LongDriverName16` 完整显示；360×560 输入框 191px、320×568 输入框 154px（尾部仅 2px 可横向滚动）、横屏 667×375 输入框 127px（左列内，完整用户名在身份卡中显示且输入框可滚动到末尾）；输入框与按钮无遮挡、均在弹窗内、无横向溢出；长用户名可编辑、光标移至末尾可滚动查看尾部，保存按钮可点击且前端校验生效；底部同步/退出操作与关闭入口可达。
3. 回归未登录态（账号三标签切换、登录/创建/恢复码按钮与关闭可达）与竖屏每日挑战（375×667/390×844/360×560 地图码与里程同行、320×568 自然换行但无裁切或遮挡，预览 SVG 64×64，按钮 ≥44px 且可用）；全部 14 组均无文字裁切、小目标、按钮重叠或横向溢出，无写类 RPC、无页面异常。

定向与综合回归（本批改动后复跑）：
- `tools/assemble-overdrive.cjs --check` 一致；
- `tests/overdrive-assembly.cjs` 24/24；
- `tests/map-catalog.cjs`、`tests/nonrace-layout.cjs`、`tests/top-menu-bar.cjs` 91/91、`tests/account-ui.cjs`、`tests/daily-page.cjs`、`tests/username-toolbar.cjs`、`tests/portrait-zoom-button.cjs` 通过；
- `tests/nonrace-interface-optimization.cjs` 351/351（177.5s，详见 `evidence/nonrace-screenshot-polish/regression-nonrace-interface.log`）；定向回归输出见 `evidence/nonrace-screenshot-polish/regression-targeted.log`。

## 失败证据与脚本修正

复验过程保留了两轮失败记录，未删除或放宽产品断言：
- `verification-run1.log`：105/126。21 项均为测试脚本预期偏差：未登录首页按钮标签实际为「账号」（脚本误写「登录」）；桌面 Chrome 剪贴板写入成功时 `#dailyShareText` 保持隐藏，应检查 `#dailyShareState` 提示。
- `verification-run2.log`：112/126。14 项仍因无头 Chrome 的 `navigator.share` 返回永不 settle 的 Promise，分享流程挂起；脚本改为模拟普通桌面浏览器无系统分享后走复制/手动路径。
- 修正上述测试脚本预期后最终 126/126；两处产品 CSS 未再改动。

## 限制与边界

- 未构建部署产物、未提交、未推送、未部署、未写入线上数据；`AGENTS.md` 既有改动保留。
- 未验证真实云端/真实账号、实体手机、微信内置浏览器、真实软键盘与硬件旋转；桌面 Chrome 视口模拟不等同真机实测。
- 窄屏 320×568 与短横屏 667×375 下 16 位长用户名在其输入框内受列宽限制需要横向滚动查看尾部，完整用户名同时显示在身份卡与弹窗标题中；这是当前空间约束下的可编辑/可查看状态，未改变输入框功能。
