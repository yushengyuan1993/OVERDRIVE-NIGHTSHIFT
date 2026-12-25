# 上海 · 浦江破晓第一阶段 + 赛车升级第二阶段 · 交付、部署与线上验证

- 日期：2026-12-25（GMT+8）
- 范围：交付上海单程图（第一阶段）与赛车升级（第二阶段：六款既有车近景细节、流岚/远航两款新车与对应物理/音色）及既有界面修复；按用户明确授权构建压缩部署产物、提交、推送、部署到现有 WorkBuddy 应用，并做部署后精简线上验证。
- 关联：[上海第一阶段实现](2026-12-25-shanghai-dawn-stage-one-implementation.md)、[上海第一阶段浏览器验收](2026-12-25-shanghai-dawn-stage-one-browser-acceptance.md)、[赛车第二阶段实现](2026-12-25-vehicle-upgrade-stage-two-implementation.md)、[赛车第二阶段浏览器验收](2026-12-25-vehicle-upgrade-stage-two-browser-acceptance.md)、[世界巡回背景](2026-12-25-overdrive-world-tour.md)。

## 1. 工作区、源码与交付范围

- 分支 `master`，交付前 HEAD `e04a6af`（与 `origin/master` 一致）；暂存区为空。
- 纳入交付并提交：`src/overdrive/` 15 个源码/模板/样式改动、根入口 `overdrive.html`、`tests/` 中既有测试更新与上海/赛车两阶段新增测试、`docs/superpowers/` 两份计划、五份讨论记录、两阶段证据 JSON 与本次交付证据。
- 保留不提交：`idea.md`（用户想法草稿，未跟踪，保持原样）；`AGENTS.md` 与 HEAD 一致（SHA-256 `a473297e…`，未改动）；`.deploy-overdrive/` 按 `.gitignore` 为本地部署目录。
- `node tools/assemble-overdrive.cjs --check` 通过：`overdrive.html` 与 `src/overdrive` 逐字节一致，**425,460 B**，SHA-256 `a66d2249a8d380a7f82c63654a1c3404a4f120d3f396b33717ff0317c0ff40d4`。

## 2. 部署产物构建与压缩

沿用既有 `tests/build-deploy.cjs` 流程：`src/overdrive` 内存组装 → 校验根入口逐字节一致 → 去 HTML 注释/折叠标签间空白，CSS 用 `csso@5.0.5`、三段 JS 用 `terser@5.51.4` 压缩 → 写入 `.deploy-overdrive/index.html`。旧产物已备份至 `/tmp/overdrive-release-20261225/rollback/index.pre-release.html`（304,253 B，SHA-256 `49921df9…`）。

| 项目 | 压缩前（根入口 `overdrive.html`） | 压缩后（部署产物 `.deploy-overdrive/index.html`） | 减少 |
| --- | ---: | ---: | ---: |
| HTML 总字节 | 425,460 B | **309,404 B** | 116,056 B（**27.3%**） |
| gzip（Node zlib 默认级别） | 148,906 B | **113,047 B** | 35,859 B（24.1%） |
| `<style>` 块 | 61,562 B | 57,111 B | 4,451 B |
| `game.js` 块（含 16 片段展开） | 265,831 B | 181,437 B | 84,394 B |
| `daily.js` 块 | 38,847 B | 26,157 B | 12,690 B |
| `account.js` 块 | 31,949 B | 20,392 B | 11,557 B |

- 部署产物 SHA-256：**`a2a32d1536d22eb5c6600b57032f702511387385c84f705c057058e20a53eb66`**；指标见 `../evidence/vehicle-upgrade-stage-two/delivery/build-metrics.json`。
- `tests/deploy-artifact-check.cjs` 离线产物冒烟 **20/20**（竖屏 402×776 / 横屏 776×402 / PC 1280×800，`file://` 断网：四块实际压缩、脚本语法可解析、元素 id 与根入口一致、单文件无静态外链、首页六图切换与雾岭下行启动/暂停/退出正常；结果 `../evidence/vehicle-upgrade-stage-two/delivery/deploy-smoke.json`，历史 `map-catalog-release/deploy-smoke.json` 先备份后恢复、未被覆盖）。

## 3. 部署前检查与保留的失败

- 与本批相关的 Node 测试 22 项全部退出码 0：`vehicle-stage-two`、`vehicle-stage-two-mesh`、`map-catalog`、`shanghai-dawn`、`shanghai-entry`、`shanghai-mesh`、`shanghai-audio`、`b2-race`、`b2-entry`、`b2-season-compat`、`a5-trial-entry`、`a5-handling-baseline`、`a5-v2-physics`、`daily-challenge`、`account-save-ui-logic`、`c-chapter-storage`、`c-chapter-progress`、`c-chapter-objectives`、`c-chapter-flow`、`elimination-compat`、`b3-checkpoint-compat`、`b3-pursuit-compat`（`delivery/node-regressions.json`）。
- `tests/overdrive-assembly.cjs` 本轮在构建授权下首次完整运行：**27/29 通过、2 项失败**，均为 `EXPECTED_STAGE_ENTRY_SHA256` 仍为上海第一阶段基线 `2074e49a…` 而产生的“内存重组与当前阶段入口基线逐字节一致”断言失败；当前根入口为本批 `a66d2249…`。按约定**未修改该旧基线常量、未将其记作通过**，历史阶段基线结论保持原样。其余 27 项（含模板/片段展开逐字节一致、`--check` 只读、各类失败路径与 `prepareDeploy` 只读预检）全部通过。
- 浏览器验收结果沿用前序两阶段记录（根入口源码上：上海综合验收 188/188、自然驾驶/画面性能 56/56；赛车 `gallery` 251/251、`data` 63/63、`race` 107/107、`content` 40/40、`cup` 34/34、`perf` 10/10、`natural` 15/15；Node 22 项及浏览器定向回归 `nonrace-interface-optimization` 351/351、`weekend-cup-browser` 99/99、`map-catalog-browser` 138/138、`a5-trial-entry-browser` 279/279、`c-career-browser` 348/348、`scroll-hint-verification` 120/120 等见各验收记录）。历史证据目录已恢复，`git diff docs/superpowers/evidence` 为空。
- 仍未计入通过：`tests/submit-result-concurrency.cjs`（缺少隔离 PostgreSQL 环境 `/tmp/od-pg-test/node_modules/pg`，未运行）。

## 4. 提交、推送与部署

- 交付提交：**`0c061a8`**（`feat: deliver Shanghai dawn stage one and vehicle upgrade stage two`，81 个文件），已推送 `origin/master`（`e04a6af..0c061a8`）；未包含 `idea.md`。
- 部署：`workbuddy_sites_deploy` 复用既有应用 `wbapp_pq3cvTrWXlXG5n1SZoB8z1`，返回 `verified=true`，访问链接不变：https://overdrive-nightshift-63026.app.workbuddy.host/?sharecode=QRQW5M6N5G
- 部署后抓取线上页面：HTTP 200，**309,404 B**，SHA-256 `a2a32d15…`，与 `.deploy-overdrive/index.html` 逐字节一致。
- 本记录与线上验证证据随后续文档提交入库（部署后记录）。

## 5. 部署后精简线上验证

脚本 `tests/vehicle-stage-two-online-check.cjs`，结果 **58/58 通过（75.4s）**；证据 `../evidence/vehicle-upgrade-stage-two/online/online-check.json` 与 45 张本地截图（PNG 未入库）。

- 环境：Playwright 1.66.0 + 桌面 Chrome 159.0.8154.113 headless；**视口模拟，非实体手机**；竖屏 375×667、横屏 667×375（触控视口模拟）与 PC 1280×800，各覆盖未登录/登录，共 6 组；真实线上页面与真实云端 SDK/RPC/PostgreSQL。
- 版本：线上 HTML 与部署产物字节一致（309,404 B / `a2a32d15…`）；首页「夜港高架」六图起点、SDK 就绪、车库/更多赛制/账号入口命中且 ≥44px、无横向溢出、无页面异常。
- 上海/雾岭入口：6 组均核对「单程穿越」路线下拉含 `mist-descent` 与 `shanghai-dawn`；选上海显示「上海 · 浦江破晓 · 4.79 km · 约 1 分钟」、说明「沿江穿过隧道，驶上大桥迎接晨光」、按钮「开始上海 · 浦江破晓」、未闭合预览路径与无障碍标签；切回雾岭显示「雾岭森林 · 4.63 km · 约 1 分钟」、按钮「开始雾岭下行」；面板与控件可达且无横向溢出。每组从真实按钮启动上海单程（只启动、暂停、退出，未冲线），确认比赛界面进入、暂停面板含退出入口、退出回首页恢复夜港高架，全程无异常。
- 八款赛车与新车选用：6 组车库逐辆循环核对 `A01 白昼 → S02 赤焰 → D03 幻影 → N04 雷霆 → X05 极光 → Z06 奇点 → L07 流岚 → V08 远航` 及循环回收、8 格步骤指示、按钮 ≥44px、无横向溢出；分别选中两款新车并点击选用，核对本地 `nightshift-garage-v1.selected` 为 6 / 7、重开车库保持对应车型、返回首页无溢出。仅写入隔离浏览器上下文 localStorage，未上传云端、未改动真实账号存档。
- 登录/未登录：未登录 3 组显示「未登录 · 离线游玩不受影响」、无会话、面板不溢出、登录按钮可达；登录 3 组使用测试账号 `10007 / H6FBx8` 经真实界面登录成功（显示已登录/编号 10007），检查后界面退出清除本地会话并撤销本次 3 个临时会话（仅记录 token SHA-256 前 12 位：`df802cc3681b`、`5d84e40c6009`、`a4f124c92da8`）。
- 只读边界：RPC 汇总仅 `account_login_identity`、`save_download`（登录后读取），写类 RPC 0 次；未点击上传/恢复/保存用户名/改密码/每日开始/分享/提交成绩，未修改真实账号资料、密码、存档或成绩，未在线上冲线或提交成绩；页面脚本异常 0。
- 首轮失败证据保留：`online/online-check-run1.json`（43/49，6 项均为脚本错误：`chooseNew` 在选用流岚并返回首页后未重新打开车库即尝试点击「下一辆」导致超时，非产品缺陷）；修正脚本在选车前重新进入车库后复跑 58/58，未放宽任何产品断言。

## 6. 未验证事项与限制

- **实体手机、真实移动 GPU/低端机、微信内置浏览器、真实触控与硬件旋转、真实软键盘**未验证；本轮线上与离线冒烟均为桌面 Chrome 视口模拟（线上为真实云端，但浏览器环境仍为桌面 Chrome headless）。
- **实体扬声器听感**与真人驾驶手感/赛事平衡未验证；音色与性能结论来自 Web Audio 图/振荡器观测、受控物理步进与 SwiftShader 软件渲染，不等同上线真机体验。
- 压缩部署产物仅经离线冒烟 20/20 与线上 58/58 精简验证，未在压缩产物上重跑全部历史浏览器回归；源码根入口上的既有浏览器验收结论见各阶段记录。
- 真实 `10007` 云端存档内容、跨设备同步、恢复/覆盖流程与旧版客户端兼容未在本轮验证；本轮仅登录并只读拉取摘要，未修改真实存档。
- `tests/overdrive-assembly.cjs` 的 2 项旧阶段逐字节基线失败如实保留，不视为通过；`submit-result-concurrency` 仍因隔离 PostgreSQL 缺失未计入通过。
- 未执行部署回滚；旧部署产物备份于 `/tmp/overdrive-release-20261225/rollback/index.pre-release.html`。
