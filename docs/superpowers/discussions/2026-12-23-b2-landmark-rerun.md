# B2 雾岭下行 · 地标修复复验记录

承接 [首轮浏览器验证与交 Codex 问题清单](2026-12-23-b2-mist-descent-browser-verification.md) 与 [B2 开放路线基础「WorkBuddy 首轮验证与地标修复」](../plans/2026-12-23-overdrive-b2-open-track.md)。本轮**只复验与记录**，未修改产品代码 (`overdrive.html` SHA-256 `0d632dda120d8cb0ae1f39aa4afd4528ffc2a357dd50f8eaa296a284a47afe63`)，首轮报告与截图完整保留在 `evidence/b2-mist-descent/`，本轮全部新证据写入 `evidence/b2-landmark-rerun/`。

## 1. 环境与证据分层

| 项 | 实际值 |
| --- | --- |
| 运行时 | Node.js v22.23.4；Playwright + 系统 Chrome 159.0.8154.113（桌面 Chrome 无头模式，WebGL2/SwiftShader 软件渲染） |
| 视口 | 竖屏 402×776（触控）、横屏 776×402（触控）、PC 1280×800（键盘），3 视口 × 登录/未登录 6 组合 |
| 页面源 | 离线 `https://game.invalid/` 提供本地 `overdrive.html`（SHA-256 `0d632dda…`），`WorkBuddyCloud` 内存桩 SDK，`localStorage` 合成存档 |
| 数据边界 | 虚构账号 10007 / `b2_verify`；不访问线上、不读写真实账号/云存档/成绩/排行榜；写类云覆盖 RPC 计数 0 |
| 证据层次 | 真实页面按钮/键盘（Playwright）、CDP 真实触点 `Input.dispatchTouchEvent`、注入探针（仅读真实函数状态/布置边界与视觉采样）、真实 WebGL 截图与像素亮度/色度统计、网格顶点投影、DOM 几何与命中测试、本地 Node 隔离测试 |
| 明确边界 | 桌面模拟视口≠实体手机实测；模拟 SDK≠真实云端；未验证微信内置浏览器；低渲染负载通过 `scale3D=0.55` 模拟而非真实低帧设备；切后台通过 `document.hidden` 模拟；玩家主观手感/疲劳度未由自动化替代 |

## 2. 复验结果汇总

| 项目 | 结果 | 证据 |
| --- | --- | --- |
| B2 浏览器完整矩阵 | **268/268 通过**（与首轮同一套断言，未删除/放宽/绕过） | `evidence/b2-landmark-rerun/b2-mist-descent-browser-report.json` |
| 相关本地脚本 | **29/29 通过**：8 B2（含新增 `b2-landmark-geometry.cjs`）、4 B1、7 A5、9 操控/每日/存档（含 `cloud-save-ux` 50/50） | `evidence/b2-landmark-rerun/local-suites.json` |
| 地标复验专项矩阵 | **9/9 通过**：3 视口 × 两视角 × 常规/较低负载 × 瀑布/大坝/湖畔小镇，共 36 张截图 + 网格投影可见性 + 瀑布区冷色判据 `b > r*1.1` | `evidence/b2-landmark-rerun/b2-mist-descent-landmark-matrix-report.json`、`landmark-visual.json`、`matrix/*.png` |
| 20 进度点地标画面扫描 | **2/2 通过**，20 张真实 WebGL 截图 | `evidence/b2-landmark-rerun/sweep/sweep.json`、`sweep-*.png` |
| `git diff --check` | 通过 | 本地命令 |

### 2.1 与首轮截图的对照（重点项）

**B2-VIS-01 · 大坝、湖面、湖畔小镇（81%–95%）— 已修复**

- 首轮：`sweep/sweep-81/83/89/91/93.png` 中仅低对比灰块，湖面在路面下 16 m 不可见。
- 本轮：`sweep/sweep-81/83/89/91/93.png`、`matrix/lm-*-大坝.png`、`matrix/lm-*-湖畔小镇.png`。81%（剩余 0.9 km）可见成对的门形大坝塔柱、高于净空的横梁与青色灯带；89%–95% 两侧可见多座暖色坡屋顶 + 黄色窗户房屋；湖面抬高至路面局部高度 −2 m，在道路右侧可见蓝色水面。覆盖竖屏/横屏/PC、跟车/车头视角、常规/较低负载（`landmark-visual.json` 中 `湖畔小镇` 每组合屋顶顶点 26–36 个在屏、湖面 1–6 个顶点在屏）。
- 遮挡检查：大坝横梁从道路上方跨越（净空最低 8.43 m，见下），弯道预告横幅与顶部/底部 HUD 未被遮挡；房屋与湖面均在护栏外。

**B2-VIS-02 · 瀑布（47%–53%）— 已修复，不再与太阳光晕混合**

- 首轮：`sweep/sweep-47/51.png` 中仅右侧边缘亮黄白竖带，与太阳光晕重叠，难辨为瀑布。
- 本轮：`sweep/sweep-47.png`、`matrix/lm-*-瀑布.png`、`check-*-470.png`。瀑布改为 `falls(point(fall,25,26,0),fall.r,46,14)` 横向展开面向来车，配深色崖壁 `block(fall,25,6,4,18,52,4,'#244651')`，单程模式使用蓝色水流高光 `vec3(.24,.7,1.)`。
  - 横屏 47%–47.5%（`check-横屏776x402-470.png`、`matrix/lm-横屏776x402-v0-l1-瀑布.png`）：41–54/54 个瀑布顶点在屏，蓝色流纹与深色崖壁清晰可辨，与右上太阳光晕分离；瀑布区实测均值 `r=123.6, g=180.2, b=192.9`（冷色主导）。
  - 竖屏 47%–47.5%（`sweep/sweep-47.png`、`portrait-fall-475.png`、`matrix/lm-竖屏402x776-v0-l1-瀑布.png`）：15/54 顶点在屏，画面右缘可见蓝色水幕窄条与深色崖壁，`r=114.7, g=171.9, b=185.3`，不再呈首轮的黄白色光晕带。
  - 两种视角、常规/较低负载下道路中心、弯道预告与 HUD 均未被遮挡；瀑布位于护栏外，不侵入净空。
- **观察项（非阻塞）**：竖屏瀑布可辨识窗口仍偏短（约 47%–47.8%，右缘约 30 px 窄条），在 49% 地标锚点帧瀑布已出视野，与首轮 49% 帧相同；横屏与 PC 窗口更宽。记录供后续美术评估，不作为本轮阻塞问题。

**首轮观察项（非阻塞）**：山顶观测站仍在接近约 2% 时于左侧可见（`sweep/sweep-02.png`），锚点 4.5% 处已出视野；本轮未调整。

### 2.2 关键实测数值（与首轮一致或更优）

| 项目 | 实测 |
| --- | --- |
| 真实入口连续驾驶到终点（6 组合一致） | 真实按键 + 产品 `update()/simulate()` 主循环，用时 **57.96 s**、行驶 **4629.40 m**（`L=4629`），`finishCalls=1`，里程单调、无掉出道路，最高连漂 ×2，碰撞 9 次（简易自动驾驶脚本与 AI 混行），名次 6；与预览「4.63 km · 约 1 分钟」一致 |
| 五处距离一致 | 预览 4.63 km / 比赛 `L=4629` / 终点门 `at(L)` / HUD「单程 · 剩余」/ 结算「行驶距离 4.63 km」及 `descentSession.result.distance=4629` |
| 道路净空 | 地标网格 23,154 顶点（首轮 22,698）、松林地貌 3,462 顶点；行车走廊侵入 **0**；桥隧高架最低净空 **8.43 m**；新增 `b2-landmark-geometry.cjs` 校验瀑布方位/横向朝向、湖面高度与护栏外位置、大坝塔柱/横梁、小镇屋顶及同规则净空 0 侵入 |
| 隧道亮度 | 竖屏 103.74→96.30→95.79→106.42→141.62→148.64→142.15；横屏 126.60→98.93→100.01→104.19→146.60→145.48→144.32；PC 128.35→97.84→96.67→104.05→158.97→157.07→157.02；入口/内部/出口平滑，无刺眼尖峰 |
| 终点视野与缓冲 | 终点前 30 m 至冲线后 110 m 镜头帧每步 Δ<45 m，`distToStart>100`，无回跳至起点或落入回程；120 m 视觉道路与缓冲连续 |
| 流程与数据隔离 | 暂停/继续/重开/返回原图/切后台与恢复/输入释放/结算动画跳过/减少动态效果全过；`localStorage` 逐键字节不变；不写旧成绩、生涯、锦标赛、每日；写类云覆盖 RPC=0、页面脚本错误=0 |
| 旧模式回归 | B1 五轮 6→5→4→3→2→1；普通竞速；首页 v2 / 更多工具经典 v1；每日固定 v1 与回调 `R1-0000001`；旧六图、收藏、未完成 3 站锦标赛；3 站 `5→1→3`、6 站 `5→0→1→2→3→4`；R1 长度上限 `false` 不变 |
| 松林两组 S 弯（探针布置边界，与连续驾驶区分） | 第 1 组 ×2 连漂 0 碰撞 2 次结算；第 2 组 ×2 连漂 0 碰撞 2 次结算；连续驾驶另见上条 |

## 3. 测试脚本首轮失败与修正（非产品问题）

新增地标复验专项脚本首轮 6/9，3 项失败：`regionColor` 在未重新 render 的帧缓冲上读像素返回全 0；大坝采样点 `.83` 已越过 `L*.83` 锚点；低负载 `0.55` 下 `drawingBuffer` 按 `scale3D` 缩小而区域坐标未同比缩放。修正探针：先 `camera();render();telemetry()` 再 `readPixels`，坐标按 `drawingBufferWidth/W` 与 `drawingBufferHeight/H` 缩放，大坝采样点改 `.81`；**未放宽 `b > r*1.1` 冷色判据与任何可见性/产品断言**。首轮失败摘录见 `evidence/b2-landmark-rerun/landmark-matrix-round1-fail.json`，重跑 9/9 通过。

## 4. 证据索引

- 主报告：`evidence/b2-landmark-rerun/b2-mist-descent-browser-report.json`（268 项逐项结果）
- 本地 29 套件：`evidence/b2-landmark-rerun/local-suites.json`
- 地标复验专项：`evidence/b2-landmark-rerun/b2-mist-descent-landmark-matrix-report.json`、`landmark-visual.json`、`matrix/`（36 张 PNG）
- 20 进度点扫描：`evidence/b2-landmark-rerun/sweep/sweep.json` + `sweep-*.png`（20 张）
- 入口/结算/地标截图：`evidence/b2-landmark-rerun/*.png`（PNG 按 `.gitignore` 仅本地保留，报告 JSON 入库）
- 新增探针/专项入口：`tests/b2-mist-descent-browser.cjs`（`--out=<evidence子目录>`、`--part=landmark-matrix`、地标投影与像素色度探针）

## 5. 未覆盖项

- 实体手机、手机默认浏览器、微信内置浏览器、真实云端与真实账号/存档/成绩/排行榜、真实跨设备容量、真实低帧设备性能、玩家主观手感与疲劳度均未验证。
- 低渲染负载以 `scale3D=0.55` 模拟，切后台以 `document.hidden` 模拟；桌面模拟视口不描述为实体手机实测。
- 网格顶点净空检查不能证明三角面内部净空；自动断言不替代完整主观美术验收。
