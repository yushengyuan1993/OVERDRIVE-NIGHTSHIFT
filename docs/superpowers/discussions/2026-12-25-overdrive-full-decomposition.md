# 游戏源码完整拆分 · 执行记录

> 依据：[完整拆分总计划](../plans/2026-12-25-overdrive-full-decomposition-roadmap.md)。连续完成阶段 0–6 与一次性最终验收；本轮为**源码职责整理**，共享全局状态并未解耦，初始化/副作用顺序仍需按原闭包顺序维护。

## 基线与授权边界

- 拆分前基线：`overdrive.html` **416,239 B**，SHA-256 `6246824e6a715a161106c74059b548f98f3a6e339d121185961c505208664d31`（保存于 `/tmp/od-full-decomp-baseline/overdrive.html.orig`）。
- 拆分后根入口哈希与字节完全一致；`node tools/assemble-overdrive.cjs --check` 通过（仓库目录与系统临时目录均只读通过）。
- 按授权边界：**未**重新生成根 HTML、**未**构建部署产物、**未**提交、推送、部署或写入线上数据；`.deploy-overdrive/index.html` 保持已发布版本不变。工作区原有 `docs/superpowers/README.md`、计划文件及其他未提交内容保留。

## 方案与片段映射

采用**原位置、原文本片段拆分**：`src/overdrive/game.js` 只保留外层 IIFE、`'use strict'`、按原顺序排列的 16 个嵌套占位符和闭包结束（`524 B`，SHA-256 `f6344006…`），不含未分类主体逻辑。组装器先在 `game.js` 固定清单处展开 16 个片段，再替换 `template.html` 的 4 个顶层块；所有片段在同一闭包内按原顺序展开一次，不引入 ES module 作用域、不重排语句或依赖注入。

| 顺序 | 文件 | 原 `game.js` 行区间（1 基含端点） | 字节 | SHA-256 前缀 |
| ---: | --- | --- | ---: | --- |
| 1 | `game-bootstrap.js` | 3–22 | 1,283 | `a4384f2da7bdd57a` |
| 2 | `game-audio.js` | 23–317 | 13,144 | `e147bf6e23ecd8d5` |
| 3 | `game-vehicles.js` | 318–527 | 12,121 | `b8a2317867229cfc` |
| 4 | `maps.js`（既有） | 528（占位符） | 4,856 | `3f01c629d09203b0` |
| 5 | `game-track.js` | 529–935 | 20,358 | `38dd025b5fc007cc` |
| 6 | `game-simulation.js` | 936–1476 | 27,840 | `628a9cc9228e99d3` |
| 7 | `race-modes.js` | 1477–1559 | 4,622 | `aeba0744213b2c6a` |
| 8 | `game-render-engine.js` | 1560–2295 | 34,144 | `6613abd1c17396a7` |
| 9 | `game-world.js` | 2296–3048 | 32,323 | `f20deccdfca6c755` |
| 10 | `game-render-scene.js` | 3049–3301 | 13,618 | `0f5614adc2e7545c` |
| 11 | `game-layout-hud.js` | 3302–3854 | 26,722 | `efb173c22575d2e4` |
| 12 | `game-controls.js` | 3855–3917 | 2,842 | `4ba17b2ac7f90431` |
| 13 | `game-records.js` | 3918–4067 | 7,726 | `cf379b3c0608c324` |
| 14 | `game-career-garage.js` | 4068–4397 | 18,520 | `cc2a5ddb352aa802` |
| 15 | `game-race-ui.js` | 4398–4837 | 24,900 | `366e661db1c3be88` |
| 16 | `game-bindings-loop.js` | 4838–5123 | 13,886 | `5f4519f637a5cae6` |

保留骨架：`(()=>{\n'use strict';\n` + 16 个独占行嵌套标记 + `loadCourse(0);resetRace();resize();controls();requestAnimationFrame(loop);\n})();\n`。逐段与原始区间、按清单顺序拼接与基线脚本正文、内存重组与根入口均完成逐字节比对，无遗漏、无重复、无未分类主体代码。

## 组装器与测试改造

- `tools/assemble-overdrive.cjs`（`28a3f4b4…`）：从单嵌套 `maps.js` 扩展为固定的 `FRAGMENTS` 清单（16 项，含 `host='game.js'`）；统一校验每个标记唯一、独占一行、按清单递增；逐片段校验 UTF-8、LF、末尾换行、非空、`</script` 危险闭合和禁止任意占位符（阻断递归/环形/跨宿主）；失败不写真实入口。`NESTED_PLACEHOLDERS` 保留仅含 `maps.js` 的历史导出兼容既有调用方（`tests/build-deploy.cjs` 等）；无自动发现、无任意路径包含。
- `tests/overdrive-assembly.cjs`（`258f6f7b…`）：由 24 项扩展至 **29 项**，新增固定清单、16 片段逐字节映射、多片段缺失/重复/乱序/未知/非独占行、片段缺失/危险闭合/自身递归/跨片段循环/无效 UTF-8/CRLF/无末尾换行、修改后 `check` 失败与夹具写入保护；原有 4 顶层块、maps.js 兼容与 `prepareDeploy` 只读预检断言保留，无删减或放宽。
- 阶段 0 失败证据：`evidence/full-decomposition/phase0/assembly-test-before-assembler.log`（24/29，5 项新测试在单嵌套实现上按预期失败）、`assembly-test-after-assembler.log`（26/29，适配旧断言与骨架尾部常量过程）、`assembly-test-final.log`（**29/29**）。

## 阶段回归（均含 `--check` 与 `overdrive-assembly` 29/29）

| 阶段 | 关联脚本与结果 | 日志 |
| --- | --- | --- |
| 1 赛制核心 | `elimination-core`、`elimination-engine`、`elimination-compat`、`b3-pursuit-{core,engine,compat,continuous}`、`b3-checkpoint-{core,engine,compat,continuous}` 全部通过 | `stages/stage1-race-modes.log` |
| 2 音效与车辆 | `d1-r1-mesh-baseline`、`b2-mesh`、`b2-landmark-geometry`、`a3-browser-verify` **370/370**、`nonrace-layout` 全通过；声音仅验证 AudioContext 触发，不推断真实设备听感 | `stages/stage2-audio-vehicles.log` |
| 3 地图、天气与模拟 | `map-catalog`、`d1-r1-baseline`、`b2-{map,race,open-track,route-boundaries}`、`d10-scenic-events`、`d9-r2-{core,daily}`、`a5-v2-physics`、`light-brake`、`neutral-steering`、`progressive-steering`、`drift-link` 全通过；`b2-mist-descent-browser --part=drive` **48/48** | `stages/stage3-map-weather-simulation.log` |
| 4 图形与场景 | `d3-d4-scene`、`d2-bay-tunnel`、`d5-d6-orbit-rift`、`d7-d8-port-rift`、`d10-scenic-occlusion`、`b2-landmark-geometry`、`b2-mesh` 全通过；`map-catalog-browser` **138/138**（含夜港/海湾/雾岭、file:// 断网闭环） | `stages/stage4-graphics-scene.log` |
| 5 布局、输入与本地进度 | `c-chapter-{storage,progress,objectives,flow}`、`a5-restore-undo`、`account-save-ui-logic` 9/9、`nonrace-layout`、`top-menu-bar` 91/91、`portrait-zoom-button` 63/63、`username-toolbar` 42/42、`a5-restore-undo-browser` **141/141** | `stages/stage5-layout-input-progress.log` |
| 6 页面、赛程与启动 | `daily-challenge`、`cloud-sdk-integration`、`d9-r2-{fallback,play}` 全通过；`b1-elimination-browser` **276/276**、`weekend-cup-browser` **99/99** | `stages/stage6-page-schedule-boot.log` |

### 未通过项（明确不计为通过）

- **隔离 PostgreSQL 环境缺失导致并发测试未通过**：`tests/submit-result-concurrency.cjs` 依赖先前隔离 PG 环境 `/tmp/od-pg-test/node_modules/pg`，本轮该目录/依赖缺失，脚本以 `Error: Cannot find module '/tmp/od-pg-test/node_modules/pg'` 失败。此失败与源码拆分无关，但未修复、未改跑在线替代，**不计为通过**；失败证据原样保留于 `stages/stage6-page-schedule-boot.log`。
- 其他未验证事项见文末「环境、边界与未验证事项」。

### 既有验证报告保护

本轮定向回归运行时，现有测试脚本自动重写了 5 份已入库的历史报告（`a3-perfect-exit/a3-browser-report.json`、`a5-restore-undo/a5-restore-undo-browser-report.json`、`b1-elimination/b1-elimination-browser-report.json`、`map-catalog-refactor/browser-verification.json`、`weekend-cup/browser-verification.json`）。已将其**还原为原有历史版本**，并把本轮结果另存到独立文件 `evidence/full-decomposition/round-results/`，同时把本轮新生成的 `b2-mist-descent-drive__full-decomposition.json` 与 `decomposition-baseline-matrix__full-decomposition.json` 一并归入该目录；未覆盖任何旧报告。`.log` 文件受 `.gitignore` 忽略，仅本地留存。

## 一次性最终验收

- 新增 `tests/full-decomposition-final-acceptance.cjs`：**225/225 通过（25.0s）**，桌面 Chrome 159 headless 视口模拟 375×667、667×375、1280×800 × 登录/未登录 + 离线闭环。覆盖首页六图/选图、车库、生涯、地图册、每日、账号分区、更多赛制四入口与雾岭预览、声音开关与暂停声音面板 5 通道、普通赛与计时/淘汰/追击/续时/雾岭的进入-暂停-重开-退出、键盘 P 与方向键/氮气、触控按钮命中与触控输入、`file://` 直开与 HTTP 下模拟 SDK 故障时的普通赛和雾岭闭环；全程由真实 UI 驱动并从 DOM 观察，**未注入探针、未执行完整驾驶到终点**，无写类 RPC、无页面脚本错误或横向溢出。
- 基线对照 `tests/overdrive-decomposition-browser.cjs`（`OVERDRIVE_BASELINE_HTML=/tmp/od-full-decomp-baseline/overdrive.html`）：**187/187 通过（157.9s）**，原基线与重组入口 3 视口 × 登录/未登录、SDK 迟到/失败、旧分享链接、模拟旧档、file:// 离线快照全部一致。
- 最终验收失败证据：`final/final-acceptance-run1.json`（6/8，脚本预期偏差：账号按钮 `aria-label` 与隐藏色块筛选、账号分区类名）、`final/final-acceptance-run2.log`（10/10 后因 `#sound` 位于更多工具面板内未打开而超时）、`final/decomposition-baseline-matrix-run1.log`（181/187，基线副本误用 `.orig` 扩展名导致 Chrome 以 file:// 打开失败；改为 `.html` 后 187/187）。所有失败均为测试夹具/脚本问题，产品断言未删减或放宽。

## 环境、边界与未验证事项

- 环境：桌面 Chrome + Playwright headless 视口模拟，**非实体手机实测**；受控内存 SDK、合成会话 `10007`，无真实云端或玩家数据读写，无写类 RPC。
- 未验证：实体手机与真实移动 GPU、微信内置浏览器、真实音频设备听感、完整驾驶到终点与线上提交成绩、真实弱网/低端设备、隔离 PG 并发提交测试（环境依赖缺失）。
- 本轮明确证明的是**机械拆分与逐字节等价**：全局共享状态、初始化顺序耦合和云接口调用时序均保持原样，不代表已完成状态解耦。
