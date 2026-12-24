# D10 最终浏览器验收记录（2026-12-24 17:49–19:07，实际耗时 78 分钟）

当前产品 `overdrive.html` SHA-256 `953a45a76ab1009d3ccee99e14397e569c026b996a3cdbad0104145c24737515`；性能基线 `a2659f5:overdrive.html`。新证据独立保存在 `docs/superpowers/evidence/d10-final/`，未覆盖首轮 `docs/superpowers/evidence/d10/` 与修复阶段 `docs/superpowers/evidence/d10-fix/`。全程未构建、提交、推送、部署；无遗留测试进程。

## 一、验收前检查清单与复用判定

| 检查项 | 预计耗时 | 与已有结果的关系 | 实际处理 |
| --- | --- | --- | --- |
| `matrix` 108 | ~2 min | 覆盖全部 18 组矩阵；`focus` 21 项为其子集 | 重跑（源码不同，不复用） |
| `deep` 84 | ~5 min | 覆盖 6 状态×晴朗/小雨/浓雾×两视角×6 阶段与雾值曲线；与 matrix 重叠视角/天气但覆盖更完整渐变与浓雾隐藏 | 重跑 |
| `laps` 3 | ~0.3 min | 两圈真实连续驾驶复现性，独立要求 | 重跑 |
| `regress` 10 | ~0.2 min | R1/R2/每日/杯赛/存档/写类 RPC 功能回归 | 重跑 |
| `perf` 6 | ~3 min | 基线对比与 WebGL/着色器资源，单独串行 | 单独串行重跑 |
| `focus` 21 / `diag` 2 / `local` 49 | ~2 min | 当前源码上 17:16–17:18 已完成，但每轮产品修改后需随最终源码确认 | 最终源码上重跑 |
| 受影响既有回归 6 套 | ~10–35 min | 场景/着色器/事件网格影响 R1/R2 指纹、护栏顶点、WebGL 资源、city 着色器与夜港驾驶；每套只跑一次，不嵌套在 `--part=existing` 中重复执行 | 并行重跑 |
| 其余 21 套历史回归 | — | 与场景/着色器修改无关；早前结果基于 `505b456e…`，与最终源码不一致 | **本轮未执行，不计通过** |

复用原则：只有源码、测试内容与环境条件一致且证明覆盖相同要求时才复用。上一轮 `matrix/deep/laps/perf/regress` 与 27 套既有回归运行于 `505b456e…`（列车 `[1720,-1,60,48]`），与最终源码不一致，故全部不复用。

## 二、验收中发现并修复的问题（未放宽任何断言）

1. **渐隐尾段过陡（产品问题）**：`deep` 首轮 71/84，12 项 `port/rain` 的 `out15` 因真实驾驶采样超前 1.4 m，`opacity=0.0058` 低于 A/B 像素差阈值而 `boxDiff=0`。产品 `scenicEventPose` 淡出因子改为 `clamp((delta-90)/15)**.6`，使尾段仍平滑可辨且单调递减；未改采样位置或阈值。
2. **PC 近距半透明像素数超过既有比例上限（产品问题）**：尾段修复后 `deep` 81/84，剩余 3 项均为 `PC1280x800-reduced-guest` 的 `out50`（半透明 `total` 4426–5084 > 4000 上限），原因是三节列车在 98 m 处透视投影变大。产品 `buildScenicEvent` 列车网格等比缩放 `0.85`（宽/高/长/间距同步），未放宽 `total` 或 `boxDiff` 断言。
3. 测试工具 `tests/d10-fix-browser.cjs` 增加 `D10_OUT` 环境变量，使本轮新证据写入独立目录，不覆盖旧证据。

## 三、逐项结果（全部在当前源码 `953a45a7…` 上执行）

| 编号 | 项目 | 结果 | 实际条件与覆盖 |
| --- | --- | --- | --- |
| D10-1 | `matrix` | **108/108 通过** | 3 视口 × 登录/未登录 × 正常/减少动态，真实 `#start`/`#next`/`#pause`/`#again`/`#view` 连续驾驶 + 同帧 A/B；净空 ≥50 m、近 90 m 路面/自车/HUD 无侵入、无叠亮、切图/暂停/重开/写类 RPC=0 |
| D10-2 | `deep` | **84/84 通过** | 3 视口 × 正常/减少动态 × 晴朗/小雨/浓雾 × 跟车/车头视角 × 6 阶段；完整渐变、浓雾 0.7 隐藏、雾值曲线单调平滑、无路面/自车/叠亮干扰 |
| D10-3 | `laps` | **3/3 通过** | 夜港/海湾各连续两圈真实驾驶，事件复现与状态一致 |
| D10-4 | `perf` | **6/6 通过** | 单独串行；基线 `a2659f5` 交替 7 轮。竖屏夜港中位数/P95 `0.6/3.3→0.6/3.5 ms`、海湾 `0.2/0.5→0.2/0.4 ms`，切图 12/24 `68.4/61.1→58.6/54.2 ms`；PC 夜港 `0.7/14.5→0.7/14.8 ms`、海湾 `0.3/0.5→0.3/0.5 ms`，切图 `73.5/65→73.7/67.6 ms`；反复切图后 WebGL 活动资源仅常驻 `+1 buffer/+1 VAO`、create/delete 配对、着色器链接 7/7、0 失败、GL 状态恢复 |
| D10-5 | `regress` | **10/10 通过** | R1 六景观指纹与基线一致且仅前两图有事件、R2/R1 地图码、每日挑战、A5、B1/B2/B3、C 生涯、杯赛三/六站、存档快照与无写类 RPC |
| D10-6 | 本地套件 `local` | **49/49 通过** | 含 `d10-scenic-events`、`d10-scenic-occlusion` 及全部既有 Node 回归 |
| 补充 | `focus` / `diag` | **21/21、2/2 通过** | 焦点复验；关闭事件时与 `a2659f5` 逐像素哈希一致 `a8e2fd9`；五路像素来源分解 `roadDiff=0, carDiff=0`，半透明变化均为变暗 |

### 要求 → 结果映射（既有功能回归，不嵌套重复运行）

| 验收要求 | 覆盖结果 |
| --- | --- |
| 顶部菜单入口与布局 | `top-menu-bar` 91/91 |
| R1/R2 海湾灯塔、护栏顶点 79989、WebGL 资源与性能 | `d1-bay-lighthouse-browser` 174/174 |
| D2/E1 真实驾驶与资源 | `d2-e1-browser` 262/262 |
| D3/D4 真实驾驶与资源 | `d3-d4-browser` 293/293 |
| D5/D6 真实驾驶与资源 | `d5-d6-browser` 288/288 |
| D7 夜港（含场景事件）、D8 熔芯、`city` 着色器 uniform 与资源 | `d7-d8-browser` 295/295 |
| R1/R2/每日/杯赛/A/B/C/存档/写类 RPC | `regress` 10/10 + `local` 49/49 |

**受影响既有回归合计：1403/1403 通过**（91+174+262+293+288+295）。D10 主体合计 **283/283 通过**（108+84+3+10+21+6+49+2）。

## 四、失败与未执行项

- **失败项：0**。
- **未执行项（不计通过）**：其余 21 套与场景/着色器修改无直接关联的既有 Playwright 回归（`daily-page`、`device-verification`、`daily-share`、`daily-share-autoopen`、`nonrace-layout`、`logged-in-ui`、`cloud-save-ux`、`a5-restore-undo-browser`、`a5-trial-entry-browser`、`a5-rule-isolation-browser`、`a5-v2-physics-browser`、`portrait-zoom-button`、`text-selection-guard`、`wechat-longpress`、`account-ui`、`username-toolbar`、`b1-elimination-browser`、`b3-checkpoint-browser`、`b3-pursuit-browser`、`b2-mist-descent-browser`、`c-career-browser`）。按源码一致性要求，早前 `505b456e…` 上的通过结果不复用为本轮通过。
- 实体手机、真实 GPU、真实云端账号/成绩与线上部署均不在本轮范围，未验证。

## 五、证据与耗时

- 汇总数据：`docs/superpowers/evidence/d10-final/d10-final-consolidated.json`；分项报告 `d10-fix-{matrix,deep,laps,regress,focus,perf,local,diag}-report.json`；像素与视觉数据 `d10-fix-focus.json`、`d10-fix-visual-deep.json`、`d10-fix-diag.json`；截图 `shots/`；修复前 `deep` 失败证据保留在 `iteration/deep-before-tail.json`、`iteration/deep-before-scale.json`。
- 实际耗时 78 分钟（17:49:08–19:07:16）：D10 主体与两次修复复验约 31 min，受影响既有回归并行约 56 min（重叠执行），汇总约 3 min。30 分钟节点（18:19）已汇报进度与预计剩余时间。
- 结论：**当前 D10 代码通过最终浏览器验收（已执行项全部通过）**；未执行项按上述清单保留，不记为通过。
