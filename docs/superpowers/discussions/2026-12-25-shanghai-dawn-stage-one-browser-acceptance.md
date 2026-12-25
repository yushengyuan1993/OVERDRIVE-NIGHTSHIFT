# 上海 · 浦江破晓第一阶段：浏览器验收、修复与复验

2026-12-25 · 实施与验证记录。依据 [世界巡回讨论与后续范围](2026-12-25-overdrive-world-tour.md)、[第一阶段计划](../plans/2026-12-25-shanghai-dawn-stage-one.md) 与 [Codex 实现记录](2026-12-25-shanghai-dawn-stage-one-implementation.md)。**本轮只验收第一阶段并做必要修复；第二阶段的既有/新增赛车优化与第三阶段的既有/新增音效优化尚未实施。** 未构建部署产物、未提交、推送、部署或写入线上数据。

## 实际环境与边界

- 浏览器：桌面 Chrome `159.0.8154.113` headless，Playwright `1.66.0`，WebGL2 软件渲染（SwiftShader，renderer 上报 `WebKit WebGL`）。**均为桌面 Chrome 视口模拟，不是实体手机实测。**
- 视口：竖屏 `375×667`、短屏 `320×568`、横屏 `667×375`、PC `1280×800`；登录/未登录均覆盖（另有 `667×375` 与 `1280×800` 性能采样）。
- 账号与数据：合成账号 `10007 / SHTestDriver` + 受控内存 SDK；测试账号 `10007 / H6FBx8` 未用于真实云端登录，未修改真实存档、密码或成绩，写类 RPC 0 次、无线上写入。
- 测试探针：仅在 Playwright 内存替换的 HTML 响应中注入只读状态探针、固定步长推进/主循环暂停开关与音频/帧/WebGL 观测；仓库根入口通过组装器生成，未包含探针。
- **走线对比测量范围**：桌面 Chrome（SwiftShader 软件 GL）视口模拟，非实体手机、非真人驾驶。暂停 rAF 主循环并跳过 WebGL 绘制，全程使用真实键盘事件（`ArrowLeft/ArrowRight/Space`）驱动游戏自身 `update/simulate` 以 0.05 s 固定步长显式推进，对手 AI 保留，车辆/天气/起终点/氮气输入相同。该结果证明游戏物理与输入路径下的相对关系，不代表完整渲染帧率、真人手感或实体设备表现。
- 完整自然完赛、画面与帧耗时另用完整渲染（真实 rAF 循环 + 真实键盘事件）实跑采集。
- 页面脚本异常 0；WebGL `getError()` 全为 0、`isContextLost()` 全为 false。

## 发现的问题与修复

1. **短竖屏「更多赛制」开始按钮挤出首屏（真实产品问题）**：新增 `descentSelect` 下拉后，`320×568` 下 `#descentStart` 位于弹窗滚动区下方，首屏不可见。修复 `src/overdrive/game.css`：新增 `@container (max-height:600px) and (max-aspect-ratio:1/1)` 紧凑卡片规则（间距、字号、预览图高度收紧，保留 44px 触控尺寸）。复验后 `320×568` 上海开始按钮首屏可见、可点、无横向溢出。
1. **短横屏「更多赛制」两列网格纵向溢出（真实产品问题）**：新增选图下拉使 `667×375`、`844×390` 下 `#modes` 出现 80 px 纵向滚动，与既有「更多赛制无垂直溢出」断言冲突（首次回归 347/351，收紧后 349/351，仍余 3 px）。修复 `src/overdrive/game.css` 短横屏规则（隐藏可见标签但为 `#descentSelect` 补 `aria-label="选择单程路线"`、四行单程卡显式网格定位、收紧内边距与预览图高度），最终 `nonrace-interface-optimization` **351/351** 通过。
2. **上海持续单一走线占优（真实平衡问题）**：首版仅在外弯 2,410 m 放加速带，浏览器实驾中内线在弯后、桥塔附近与终点耗时均领先，外线虽有更高瞬时出口速度（2,500 m 处约 +0.7–0.9 m/s），但到 3,400 m 与终点又落后约 0.1–0.3 s，未能把带速带到桥顶。仅在上海 `src/overdrive/maps.js` 的 `pads` 增加外线带 `[2950,-5]`（未改全局物理、未直接改成绩、未改其他地图）。复测后两档速度在弯后均呈「内线更早到达 / 外线出口速度更高」的取舍，桥塔附近与终点外线略快；外线命中带更多、转向操作更频繁。
3. **走线对比主循环并发导致结果抖动（测试夹具问题）**：早期 `lineComparison` 在真实页面中既运行 rAF 主循环又调用显式步进，键盘事件在浏览器与 Node 往返期间主循环仍推进物理，导致运行间步数/相位不同。曾观察到 55 m/s 出现「外线先到 2,500 m、内线出口速度更高」，而 80 m/s 为「内线先到、外线出口速度更高」；该次运行未保留为 JSON（见 `evidence/shanghai-stage-one/drive-variance-note.json`）。修正夹具：在测试内存 HTML 的 `loop()` 增加 `__OD_LOOP_PAUSED__` 开关（不改产品源码），走线对比时暂停 rAF 主循环，仅以真实键盘事件 + 游戏自身固定步长推进；此后两次独立复跑逐字段一致（`drive-repeat1.json` / `drive-repeat2.json`）。
4. **验收脚本预期偏差（非产品缺陷，保留失败证据）**：早期轮次中将天气切换时机、随机图判定、PC 触控层可见性、固定图册码、计时/杯赛弹窗 ID（`series` 非 `cup`）、音频图滤波器标签缓存时机、自然完赛视口与超时、走线测量步数等脚本预期修正；未删除或放宽任何有效产品断言。首轮至第四轮失败日志见 `evidence/shanghai-stage-one/acceptance-run1.log` ～ `run4.log`、`drive-run1.log`、`drive-run2.log`。

根入口由 `node tools/assemble-overdrive.cjs --write` 重新组装，最终 **422,554 B / SHA-256 `2074e49aae13d3bbb056ce6be890765b328379acd56366c5ae4fb94eb83192ae`**；`--check` 通过，`tests/overdrive-assembly.cjs` 29/29。已将常量由易误解的 `EXPECTED_BASELINE_SHA256` 重命名为 `EXPECTED_STAGE_ENTRY_SHA256` 并注明：它代表**本阶段（上海 · 浦江破晓第一阶段）授权内容批次的新入口基线**，不是源码完整拆分前的 `6246824e…` 历史基线；旧「拆分前逐字节一致」验收记录仍保留在历史证据中，不随之改写。`.deploy-overdrive/index.html` 仍为上一版 `49921df9…`；`AGENTS.md` 既有改动未动。

## 综合浏览器验收（188/188，191.9s）

`tests/shanghai-stage-one-acceptance.cjs`，证据 `evidence/shanghai-stage-one/acceptance.json`、日志与 24 张截图：

- 三视口 + `320×568` × 登录/未登录：首页、六图顺序与天气、更多赛制雾岭↔上海切换（预览路径、4.79 km / 4.63 km 文案、开始按钮、无障碍标签、44px 命中）、固定图与随机图进入上海/雾岭后的暂停、重开、返回，均保持原地图与天气；键盘 `ArrowRight` / `Escape` / `P` 与触控按钮命中回归通过。
- `file://` 直开与 HTTP 断网：上海与雾岭开赛、暂停、重开、返回均正常，无页面异常。
- 音频图观测（仅程序化 Web Audio 图状态，**非实体扬声器实听**）：上海滨江江风增益 >0，隧道回声增益 0.25 且江风归零，桥面接缝 145 Hz 短音触发，静音/暂停后活动声源 0，重开不叠加（活动声源 ≤4、峰值 4），退出返回首页清理比赛声源，切换雾岭后无江风残留与新增桥面接缝。
- 合成旧数据回归：旧六图顺序、地图册固定 `STAGE 01` 与随机 `R1/R2` 地图码、车库色块与已购状态、生涯面板、经典规则单圈计时、杯赛面板、每日挑战 `R1-000LFVQ` 与公开影子授权、云存档界面与合成账号均正常；写类 RPC 0、页面异常 0。

## 自然驾驶、画面与性能

`tests/shanghai-stage-one-drive.cjs` 完整渲染实跑 **56/56（310.8s）**；收尾走线夹具修正后两次 `--lines-only` 复跑各 **56/56**（27.8s / 26.6s，`drive-repeat1/2.json` 一致）。证据 `evidence/shanghai-stage-one/drive.json`、`drive.log`、`drive-lines-r1/r2.log` 与 17 张分段截图：

- 自然完整单程（真实键盘事件驱动完整渲染）：上海 **61.55 s**（6 车、3 次加速带、0 次碰撞、97 次转向操作、最大横向 4.31 m），雾岭 **55.55 s**（11 次碰撞、6 次加速带、337 次转向操作）；两者均到达终点，结算、再试、返回与路线/天气一致。
- 切图耗时：上海 87–187 ms，雾岭 121 ms。
- 帧耗时（SwiftShader 软件渲染，不代表实体手机 GPU）：375×667 上海自然跑中位 200.0 ms / P95 316.6 ms；667×375 定点中位 416.8 ms / P95 566.7 ms；1280×800 定点中位 683.2 ms / P95 716.7 ms；375×667 雾岭对照中位 216.7 ms / P95 633.3 ms。未见上海相对雾岭的严重退化；PC 高分辨率下软件渲染较慢，属测试设备限制。
- 分段画面：滨江城市轮廓与水面、隧道入口与内部、隧道出口右弯与黄黑弯道提示、桥塔与拉索、终点及终点后延伸段（不回绕）、车头视角与镜面反射目标均无路面遮挡、穿模、WebGL 错误或上下文丢失。

## 内外线实驾比较（同车、晴天、同 2200 m 起点与 3400 m/终点、同一次氮气输入）

车辆为初始均衡车型，晴天，入弯前 `d=2200 m / x=0`，能量置满并在入弯瞬间按一次 `Space`，分别以横向 `x=+5 m`（内线）与 `x=-5 m`（外线）通过弯道。下表为**收尾修正后**（暂停 rAF 主循环、真实键盘事件 + 0.05 s 固定步长、跳过渲染）的确定性复跑结果；`drive-repeat1.json` 与 `drive-repeat2.json` 两次独立复跑逐字段一致（秒、m/s）：

| 入弯速度 | 走线 | 2,500 m 耗时 / 出口速度 | 3,400 m 桥塔耗时 / 速度 | 全程耗时 | 加速带命中（总/本段） | 碰撞 | 转向切换次数 |
| --- | --- | --- | --- | --- | ---: | ---: | ---: |
| 55 | 内线 | 2.700 / 131.37 | 11.450 / 78.02 | 29.873 | 1 / 0 | 0 | 6 |
| 55 | 外线 | 2.800 / 132.15 | 11.350 / 78.09 | 29.751 | 3 / 2 | 0 | 12 |
| 80 | 内线 | 2.500 / 131.81 | 11.100 / 78.04 | 29.540 | 1 / 0 | 0 | 6 |
| 80 | 外线 | 2.600 / 132.82 | 11.050 / 78.10 | 29.469 | 3 / 2 | 0 | 12 |

**订正说明**：当前 `drive.json`（最终版本 `drive-repeat2.json`，与 `repeat1` 一致）中，**55 m/s 与 80 m/s 两档均为内线更早到达 2,500 m（各快 0.10 s）、外线出口速度更高（分别 +0.78、+1.01 m/s）**；并非 55 m/s 外线先到。早前一次非确定性运行（主循环与步进并发）曾在 55 m/s 出现外线先到/内线出口更快，该记录保存在 `drive-variance-note.json` 并已通过修正夹具消除。上表步长 0.05 s，0.05–0.10 s 的差异仅 1–2 个物理步，不能据此声称高精度平衡。

**设计目标评估**：修正后的数据支持「内线缩短路线、外线靠加速带带速上桥」的基本取舍——内线两档都更早到弯后测量点；外线在本段额外命中 2 次加速带，出口速度更高，并在 3,400 m 桥塔（快 0.05–0.10 s，速度 78.09/78.10 vs 78.02/78.04）与终点（快 0.07–0.12 s）反超。但差异幅度小（桥塔 1–2 个物理步），外线总时间略优且转向操作约为内线两倍（12 vs 6），尚无真人手感与实体设备验证；因此结论为**在本次确定性测试条件下基本达到，优势有限，不作绝对平衡宣称**。未再调整上海地图，也未修改断言掩盖差异。

## 定向回归与未验证项

- Node 定向回归全部通过：`shanghai-dawn`、`shanghai-entry`、`shanghai-mesh`（道路 5,058 / 护栏及地标 157,908 / 地貌 1,866 顶点，均有限）、`shanghai-audio`、`map-catalog`、`b2-open-track`、`b2-route-boundaries`、`b2-race`、`b2-entry`、`b2-mesh`、`b2-landmark-geometry`、`b2-season-compat`、`daily-challenge`、`account-save-ui-logic` 9/9、`a5-trial-entry`、`overdrive-assembly` 29/29（详见 `node-regressions.log`）。
- 浏览器定向回归：`nonrace-layout` 全通过、`top-menu-bar` 91/91、`account-ui`、`daily-page`、`username-toolbar` 42/42、`portrait-zoom-button` 63/63、`scroll-hint-verification` 120/120、`nonrace-screenshot-polish` 126/126、`b2-mist-descent-browser --part=drive` 48/48；短横屏布局修复后 `nonrace-interface-optimization` **351/351**（首轮 347/351 与次轮 349/351 失败证据见 `regressions.log` 与 `round-results/`）。`full-decomposition-final-acceptance` **224/225**：唯一失败为「拆分前基线与当前根入口逐字节一致」，因本批有意新增上海图与布局修复，旧基线断言不再适用，**未改记为全部通过、未放宽断言**，其余 224 项浏览器功能/离线闭环通过。回归改写的 4 份既有历史 JSON 已还原，本轮结果另存 `browser-regressions/round-results/`。
- **未验证**：实体手机与真实移动 GPU、微信内置浏览器、真实扬声器听感（江风/隧道回声/桥面接缝仅做 Web Audio 图状态验证）、真实软键盘与硬件旋转、真实弱网与低端设备、线上真实账号/存档与线上成绩提交、第二阶段赛车与第三阶段音效优化（本轮明确不实施）。
- **历史未通过项保持原状**：`tests/submit-result-concurrency.cjs` 因隔离 PostgreSQL 环境 `/tmp/od-pg-test/node_modules/pg` 缺失报 `MODULE_NOT_FOUND`，与本轮无关，仍不计为通过；源码拆分验收 `full-decomposition-final-acceptance` 的旧基线哈希断言因本批有意改动源码并重组入口而不适用，不将其改记为全部通过。

## 收尾核对（2026-12-25）

- **历史验证文件处理**：本轮回归改写过的 4 份已入库历史 JSON（`docs/superpowers/evidence/full-decomposition/final/final-acceptance.json`、`nonrace-interface-optimization/verification.json`、`nonrace-screenshot-polish/verification.json`、`scroll-hint-verification/verification.json`）已先将本轮结果另存到 `evidence/shanghai-stage-one/browser-regressions/round-results/`（含 `README.md` 说明与本轮 351/351、224/225、126/126、120/120、48/48 结果），再以 `git checkout --` 恢复到本轮运行前（HEAD）版本，`git diff` 确认四份文件均为 HEAD 状态；首轮 347/351、349/351 失败日志仍保留在 `browser-regressions/regressions.log`。
- **组装基线命名**：`tests/overdrive-assembly.cjs` 的常量已改名为 `EXPECTED_STAGE_ENTRY_SHA256` 并加注释，说明它是本阶段授权内容批次的新入口基线（`2074e49a…`），与历史“拆分前 `6246824e…` 逐字节一致”验收不是同一基线；断言数量与校验力度未变，仍为 29/29。
- **未完成/未验证边界重申**：江风、隧道回声、桥面接缝仅验证 Web Audio 节点/增益与切换生命周期，**未经过实体扬声器实听**；全部浏览器验证为桌面 Chrome 视口模拟（软件 GL），**不是实体手机或真实移动 GPU 实测**；走线对比为真实键盘事件 + 固定步长 + 跳过渲染，**不是真人完整渲染实跑或物理模型推算**。
