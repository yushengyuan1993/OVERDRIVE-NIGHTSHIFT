# D10 修复专项：根因定位与效果调整记录（2026-12-24 16:00–16:20，约 20 分钟）

本轮只做根因定位、产品与测试口径修正、本地检查和少量浏览器专项；未运行 27 套历史全量回归，未重跑完整 D7/D8，未构建、提交、推送或部署。新证据保存在 `docs/superpowers/evidence/d10-fix/`，未覆盖首轮 `docs/superpowers/evidence/d10/`。

## 一、根因定位（同帧 A/B + 五路对照像素分解）

在 `tests/d10-fix-browser.cjs` 的 `PROBE` 中新增 `pixelDiag()`，同帧保留五组画面：
- `A`：事件开启 + 后处理泛光；`B`：事件关闭 + 泛光；`C`：仅在倒影 pass 关闭事件；`D`：关闭全部泛光；`E`：事件与泛光均关闭。
- 对 `A/B` 差值像素分解「直接投影 / 倒影通道 / 事件引起的泛光变化 = (A−D)−(B−E)」，并区分变亮与变暗。

1. **共享 `city` 着色器颜色钳制误伤全场景（产品缺陷）**：`overdrive.html` 第 3086 行原为 `frag=vec4(min(c*(.35+.65*clamp(eventOpacity,0.,1.)),vec3(.84)),eventOpacity)`。`city` 是路面、护栏、建筑和事件共用的程序；`eventOpacity=1` 时该式把全场景颜色统一压到 `0.84`，改变了关闭事件时的基线画面。
2. **夜港列车 `roadDiff` 主因是倒影通道（产品缺陷）**：`scenePass(true)` 的镜像 pass 也调用了 `drawScenery`，列车在湿滑路面上留下镜像；分解显示 `out50` 阶段 `roadDiff` 的 100%（`rM=1376/2494`）来自倒影通道。
3. **车头视角近路面/自车遮罩失真（测试测量口径缺陷，非产品问题）**：车头相机位于自车前方 `z=+1.68`，旧探针仍把 `d=hero.d..hero.d+2` 的相机后方点投影进近 90 m 路面多边形，并把自车中心取自相机后方，导致 `roadPolyY` 扩到 `[-1981,1436]`（覆盖整片天空），产生大量虚假 `roadDiff` 与位置错误的 `carBox`。
4. **「半透明叠亮」指标把变暗误判为过曝（测试测量口径缺陷）**：旧 `blowout=(任意通道>250)&&d>20` 不区分变亮/变暗。分解证据显示海湾全部变化像素均为变暗（`br=0, dk=1643..3731`），事件遮挡了本就饱和的夕阳/泛光背景；真实变亮并饱和的像素为 0。
5. **夜港列车建筑/龙门架遮挡（产品选址问题）**：生产网格射线搜索表明原 `1720,-1,60,30` 在车头视角早段被建筑遮挡；提高高度并调整横向偏移后，PC/横屏全部阶段与竖屏跟车全部阶段可见，但竖屏车头早段（桥梁/建筑密集）仍存在遮挡（见未完成项）。

## 二、修改内容

### 产品 `overdrive.html`（当前 SHA-256 `505b456edb963395e3e6602edd7f2e1e1efcc09c6b37947209986b4e85a8cca9`）
- 新增独立 uniform `eventTint`，片元输出改为 `frag=vec4(c*mix(1.,.55,eventTint),mix(1.,clamp(eventOpacity,0.,1.),eventTint))`；场景 pass 设 `eventTint=0`（与基线逐像素一致），仅在事件深度预通道与混合绘制时设 `1`，结束后恢复 `0`。亮度处理只作用于动态事件。
- `drawScenery(pos,basis,reflect=false)` 在 `reflect===true`（倒影 pass）时跳过动态事件；直接 pass 画面与深度状态不变。
- 列车选址调整为 `[1720,-1,60,48]`（相对里程 1720 m、左侧 60 m、高 48 m），运动位移 `4+rand()*4`；浓雾边界 `visible=opacity>1e-6`；鲸群 `[1680,1,68,14]`。事件窗口保持 185–90 m，浓雾 0.5→0.7 平滑隐藏。

### 测试
- `tests/d10-fix-browser.cjs`：新增 `pixelDiag()` 五路对照、`frameHash()`、`--part=diag`（含关闭事件与 `a2659f5` 基线逐像素一致性检查）及 `--part=focus`。修正近 90 m 路面遮罩为「仅相机前方采样点、逐段四边形并集」，车头视角 `carBox` 在车心位于相机后方时置空并记 `carDiff=0`；`blowout` 限定为真正变亮且饱和的像素，保留旧计数 `saturatedDelta` 供对照。所有产品安全阈值（`roadDiff===0`、`carDiff===0`、`boxDiff>40`、`blowout<60`、`hudSame`、净空 ≥ 50 m）未放宽。
- `tests/d10-scenic-events.cjs`：GL 桩区分 `eventTint` 与 `eventOpacity` 的 uniform 调用序列，未降低任何断言。

## 三、专项结果

| 项目 | 结果 |
| --- | --- |
| 关闭事件场景 vs `a2659f5` 基线（PC/减少动态/晴朗，同里程 1543.31 m） | **通过**：逐像素哈希同为 `a8e2fd9` |
| 本地 `d10-scenic-events` + `d10-scenic-occlusion` | **通过**（5/5 组） |
| 浏览器像素来源诊断 `--part=diag`（12 阶段，PC/减少动态） | **通过 2/2**（基线一致、无写类 RPC/脚本错误）；最终态 `roadDiff=0, carDiff=0` 全阶段，`blowout=0`（旧 `saturatedDelta` 最高 64，均为变暗像素） |
| 聚焦浏览器专项 `--part=focus`（3 视口/动态 × 两图 × 两视角 × 6 阶段 + 浓雾曲线 + 净空） | **20/21 通过**：3 项浓雾边界、3 项列车净空、3 项无写类 RPC、12 个事件视觉用例中 11 个通过 |
| 焦点失败项 | 竖屏 402×776 减少动态、夜港车头视角早段 `o10/o40/o75`：`boxDiff=0`（被建筑/龙门架遮挡），`roadDiff=0, carDiff=0, blowout=0` |

数据：`docs/superpowers/evidence/d10-fix/d10-fix-focus.json`、`d10-fix-diag.json`；截图 `docs/superpowers/evidence/d10-fix/shots/d10fix-focus-*` 与 `d10fix-diag-*`；日志 `docs/superpowers/evidence/d10-fix/iteration/`。

## 四、未完成项（不得记为通过）

- 竖屏减少动态夜港车头早段遮挡未修复；已试 `1720,-1,75,60`（19/21，竖屏 `out15` 与 `o40` 失显）、`1720,-1,60,48`（20/21，当前采纳）、`1720,-1,60,60`（20/21）、`1720,-1,70,54`（18/21）、`1760,-1,55,48`（本地可见窗口 54 m < 60 m，被本地断言拒绝）。射线搜索显示窄竖屏视野与净空 ≥ 50 m、全窗口无遮挡三者难以同时满足，需下一轮针对竖屏车头视线单独选址或调整建筑/龙门架。
- 完整复验矩阵 `--part=matrix`、`--part=deep`、`--part=laps`、`--part=perf`、`--part=regress`、`--part=local`、27 套既有 Playwright 回归、完整 D7/D8 均**未在本轮重跑**；最终完整验收另行安排。
