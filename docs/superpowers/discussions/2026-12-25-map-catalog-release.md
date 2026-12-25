# 地图统一管理第二阶段 · 发布前验证、压缩构建、部署与线上检查

- 日期：2026-12-25（GMT+8）
- 范围：地图统一目录第二阶段发布交付；另按用户明确授权补齐部署前压缩（terser/csso）与精简线上检查。
- 关联：[第二阶段计划与执行记录](../plans/2026-12-25-map-catalog-refactor.md)、[讨论记录](2026-12-25-map-catalog-and-local-html.md)。
- 源码目录确认：任务第 5 条写的 `src/override` 经用户确认是笔误，实际继续使用 `src/overdrive`，未更改目录或部署路径。

## 1. 发布前验证结果

### 1.1 雾岭下行完整自然驾驶（任务 1）

- 命令：`NODE_PATH="$(npm root -g)" node tests/b2-mist-descent-browser.cjs --part=drive --out=map-catalog-mist-natural-drive`
- 结果：**48/48 通过**（3 视口 × 登录/未登录，共 6 组，每组 8 项）。
- 环境：Playwright 1.66.0 + 桌面 Chrome `159.0.8154.113` headless；竖屏 `402×776`（触控模拟）、横屏 `776×402`（触控模拟）、PC `1280×800`；`game.invalid` 隔离路由 + 内存模拟 SDK + 合成存档；**桌面视口模拟，不是实体手机实测**；未访问真实云端/玩家数据。
- 实测（6 组一致）：从真实入口按钮开始，真实键盘输入 + 产品 `update()` 主循环连续驾驶，不注入 `hero.d`/`hero.v`/`hero.finish`；终点用时 `57.961541s`，`d=4629.402m`（路线 `L=4629m`），`finishCalls=1`，里程单调不回退、无偏离道路（`|x|≤8.45`），37 个采样点；结算位置第 6 名，HUD/结算/预览里程均为 `4.63 km`（`本局用时 00:57.962`），说明「本局不计生涯奖励」，`descent.result.distance=4629` 且 `time` 与 `hero.finish` 一致；未触发旧成绩/生涯/杯赛/每日或写类 RPC。
- 证据：`../evidence/map-catalog-mist-natural-drive/b2-mist-descent-drive-report.json`（含结果/环境/入口 HTML 哈希）与日志；截图 `b2-login-portrait-finish.png`、`b2-guest-portrait-finish.png`（本地未入库），目视确认结算面板显示「雾岭下行 · 单程穿越 / 完成 · 第 6 名 / 00:57.962 / 4.63 km / 本局不计生涯奖励」。

### 1.2 既有测试抽取标记调整核对（任务 2）

- 40 个仅迁移 `'const courses='` → `'const courseCatalog='` 的既有测试逐个检查：改动仅限源码抽取标记；断言数量与 HEAD 一致，未删除或放宽任何既有断言；均从实际 `overdrive.html` 抽取并放入 `vm` 执行真实游戏逻辑（静态/隔离断言，无网络/写入副作用）。
- 全量执行这 40 个测试：
  - 首轮脚本因 macOS 无 `timeout` 命令全部 `exit=127`（命令未执行）；证据 `marker-only-tests-run1-timeout-missing.log`。
  - 第二轮 **28/40 通过、12 失败**：根因是全局替换把“读取旧 git 基线源码（仍为 `const courses=`）”的辅助抽取分支也改成了 `courseCatalog`，旧基线对比因此找不到标记。12 个失败依次为 `a5-v2-physics`、`b3-checkpoint-compat`、`b3-pursuit-compat`、`d10-scenic-events`、`d2-bay-tunnel`、`d3-d4-scene`、`d5-d6-orbit-rift`、`d7-d8-port-rift`、`drift-link`、`elimination-compat`、`light-brake`、`perfect-exit`；证据 `marker-only-tests-run2-baseline-marker-failures.log`。
  - 修复：仅在这 12 个测试的通用抽取函数中加入兼容回退——当源文本不含 `const courseCatalog=` 时使用旧标记 `const courses=`（旧 git 基线真实源码仍被读取并执行原对比）；`a5-v2-physics` 的 `oldPart` 恢复旧标记。未改动产品或降低断言。
  - 复跑 **40/40 通过**（`marker-only-tests.log`；汇总 `../evidence/map-catalog-release/marker-only-tests.json`）。
- 额外：`tests/overdrive-assembly.cjs` **24/24**、`tests/map-catalog.cjs` 通过（目录/顺序/身份/旧杯赛/重开/样本基线）。

### 1.3 组装一致性与文档状态（任务 3）

- `node tools/assemble-overdrive.cjs --check`：`overdrive.html` 与 `src/overdrive` 一致，410,723 B，SHA-256 `af9e5798afad1fa8fa7e5bb3d2fdb4c290bb7923f4726a8e711ea37302de3180`；四项内联块、无静态外链样式/脚本，仍可直接 `file://` 打开。
- 已修正过期状态：讨论稿标题由“初步建议（待用户确认）”改为“实施方向（已实施并验证）”，状态与 `docs/superpowers/README.md` 索引不再显示“待确认、未实施”。

## 2. 部署前压缩实现与检查（任务 5）

- 构建期依赖（仅开发/构建，不引入运行时资源）：`package.json` / `package-lock.json` 固定 `terser@5.51.4`、`csso@5.0.5`；首次构建需在仓库根目录 `npm install`（`node_modules` 已被 `.gitignore` 忽略，不入库）。
- `tests/build-deploy.cjs`：
  - 仍先由 `src/overdrive` 内存组装、校验根入口 `overdrive.html` 逐字节一致，拒绝不同步；
  - HTML 外壳按原规则去注释与标签间空白；4 个内联块分别压缩：CSS 用 `csso`（`restructure:false`），三段 JS 用 `terser --compress --mangle --format comments=false`（顶层不破坏，脚本仍为单个内联块）；拒绝压缩后含危险 `</script`/`</style>`；
  - `prepareDeploy()` 仍只读不写文件，CLI 才写 `.deploy-overdrive/index.html`。
- 文件大小（压缩前后）：

| 项目 | 根入口源码 / 压缩前 | 部署产物 / 压缩后 | 减少 |
| --- | ---: | ---: | ---: |
| HTML 总字节 | 410,723 B | **298,199 B** | 112,524 B（**27.4%**） |
| gzip（Node zlib 默认级别） | —（前一版只读预检 143,858 B） | **109,789 B** | 34,069 B（23.7%，对比 143,858 B） |
| `<style>` 块 | 52,806 B | 50,774 B | 2,032 B |
| `game.js` 块 | 242,585 B | 172,038 B | 70,547 B |
| `daily.js` 块 | 33,982 B | 23,478 B | 10,504 B |
| `account.js` 块 | 26,358 B | 17,071 B | 9,287 B |

- 部署产物：`.deploy-overdrive/index.html`，298,199 B，SHA-256 `e5f38382bbbb637b513eacc0e854c73f488a60cefc384a176423bcc176a331d8`；旧产物备份 `/tmp/map-catalog-rollback/index.pre-map-catalog.html`（406,727 B，SHA-256 `5e944b76…`）。
- 完整性与离线冒烟：新增 `tests/deploy-artifact-check.cjs`，最终 **20/20 通过**：
  - 静态：4 块保留且均小于源码块；3 段压缩脚本可被 `vm.Script` 解析；部署 HTML 全部元素 `id` 与根入口完全一致；单 HTML 无静态外链样式/脚本、无 HTML 注释、`<!doctype html>` 完整。
  - 浏览器（桌面 Chrome 视口模拟三视口，`file://` 断网、零真实云端）：首页正常，动态云 SDK 请求仅指向 `cdn.jsdelivr.net` 且离线时隐藏账号/每日入口；首页六图切换顺序 `夜港高架→落日海湾→极光冰原→赤岩峡谷→星环天际→熔芯裂谷→夜港高架` 正常；雾岭预览单程路径/`4.63 km` 正常，离线启动、暂停、退出回首页恢复「夜港高架」正常；无脚本错误、无横向溢出。
  - 首轮 17/20：验证脚本把动态注入的云 SDK `script[src]` 误当静态外链资源（非产品缺陷）；保留 `../evidence/map-catalog-release/deploy-smoke-run1-dynamic-sdk-script.json`，仅将检查改为“无外链样式且动态脚本仅允许云 SDK”，复跑 20/20。
- 构建脚本预检测试 `tests/overdrive-assembly.cjs` 已同步更新为：四块标签/id 保留、每块实际压缩且小于源码、脚本语法可解析、无外链资源；仍验证预检不写产物、失败不创建产物目录。

## 3. 提交、推送与部署（任务 4）

- 功能与验证/文档提交：**`a2cef9e`**（`feat: unify map catalog with minified deployment build`），已推送 `origin/master`（`c7e00b3..a2cef9e`）。
- 保留 `AGENTS.md` 既有未提交改动，未纳入提交；哈希仍为 `a473297e…`。
- 部署：`workbuddy_sites_deploy` 复用既有应用 `wbapp_pq3cvTrWXlXG5n1SZoB8z1`，返回 `verified=true`；部署后抓取线上页面 HTTP 200、298,199 B，SHA-256 `e5f38382…` 与 `.deploy-overdrive/index.html` **字节一致**。
- 线上链接不变：https://overdrive-nightshift-63026.app.workbuddy.host/?sharecode=QRQW5M6N5G

## 4. 精简线上检查（任务 6）

- 脚本：`tests/map-catalog-online-check.cjs`；结果 **52/52 通过**（55.9s）。
- 环境：Playwright 1.66.0 + 桌面 Chrome `159.0.8154.113` headless；ANGLE Metal（Intel Iris Plus Graphics）；竖屏 `402×776`（触控视口模拟）、横屏 `776×402`（触控视口模拟）、PC `1280×800`，每视口覆盖未登录/登录。**桌面视口模拟，非实体手机。** 真实线上页面与真实云端 SDK/RPC/PostgreSQL。
- 部署与入口：首次就绪耗时 1,433–2,306 ms；线上 HTML 哈希/字节与压缩产物一致；三视口 × 两登录态首页无横向溢出；账号与每日入口可见、可点。
- 首页六图切换：6 组均实际点击 `#next` 六次，名称顺序 `夜港高架→落日海湾→极光冰原→赤岩峡谷→星环天际→熔芯裂谷→夜港高架`，第 6 次回到 `01 / 06`。
- 雾岭入口：6 组均打开「更多赛制」，确认 `#forestPreview` 为非闭合路径、起终点分离、`雾岭森林 · 4.63 km · 约 1 分钟`、`#descentStart` 可点；真实点击开始进入单程比赛界面，点击暂停打开面板，点击返回首页恢复「夜港高架」，全程无横向溢出。该流程为本地离线单程模式，不触发成绩提交。
- 账号入口：未登录 3 组显示「未登录 · 离线游玩不受影响」且无会话、面板布局正常、`#acLogin` 可点；登录 3 组使用测试账号 `10007 / H6FBx8` 真实界面登录成功并显示已登录/编号 `10007`，检查后全部界面退出清除本地会话，共产生 3 个临时会话并均通过 `session_revoke` 撤销（仅记录 SHA-256 前 3 个不同 token 哈希，不保存明文）。
- 每日挑战入口：6 组均打开面板，当前赛题 `R1-000LFVQ` / `晴朗 · 单圈计时 · 取今日最快圈` / `2.60 km`，开始/分享/关闭按钮可点、无横向溢出；公开影子授权/管理入口按登录态正确显示/隐藏。
- 只读边界：未点击每日开始/分享/领证/提交/上传/恢复，未修改账号用户名/密码/存档/成绩或赛题；RPC 汇总仅 `current_challenge`、`my_rank`（未登录）与增加 `account_login_identity`、`save_download`、`session_revoke`（登录后退出）；禁用写类 RPC 0 次；无页面脚本错误。
- 证据：`../evidence/map-catalog-release/online/online-check.json`、`online-check.log` 与 24 张本地截图（PNG 未入库）；JSON 含环境、部署哈希、各视口结果与 RPC 列表。

## 5. 未验证事项与边界

- 实体手机、微信内置浏览器、真实移动 GPU、原生分享面板未验证；全部浏览器结果来自桌面 Chrome 视口模拟。
- 未对线上真实账号存档、密码、用户名或成绩执行任何修改或上传/提交；未在线上进行新的完整自然驾驶或提交成绩（雾岭自然驾驶与隔离回归在本地离线/受控环境完成）。
- 压缩构建只在部署产物上执行离线冒烟（20/20）与线上精简检查（52/52）；未用压缩产物重跑全部 45 套历史浏览器回归或全部 Node 历史测试（未获要求），相关路径在根入口源码上已有专项与回归覆盖。
- 未验证真实低端设备/弱网下的 terser 压缩产物运行差异、页面首屏交互性能或真实云端边缘缓存行为。
- 新构建流程需要本地 `npm install` 安装 terser/csso（已锁定在 `package.json`/`package-lock.json`，`node_modules` 未入库）。
- 未做线上数据库写入或赛题变更；未执行部署回滚（旧产物已备份于 `/tmp/map-catalog-rollback/index.pre-map-catalog.html` 备用）。
- 失败证据保留：自然驾驶无失败；既有测试首轮 `timeout` 命令缺失、第二轮 12 个旧基线抽取失败、部署冒烟首轮 3 个动态 SDK 断言失败均已保留对应日志/JSON，并经修复后复验通过，未删除或放宽断言。

## 6. 提交记录

- `a2cef9e` `feat: unify map catalog with minified deployment build`（功能/测试/压缩构建/证据/发布前文档，已推送 `origin/master`）。
- 发布记录与索引更新提交：见本轮文档提交（`docs: record map catalog release and online verification`）。
