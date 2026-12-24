# D10 修复 · 20 分钟聚焦迭代（未完成，不计通过）

2026-12-24 15:39–15:56（约 17 分钟主动停止）。沿用首轮失败报告与截图；**未运行 27 套全量回归，未重跑 D7/D8，未构建、未提交、未推送、未部署**。完整验收未完成，以下不计为通过。

## 已修改（工作区 `overdrive.html`，SHA-256 `525f1bc5…`）

- 列车运动位移减小为 `travel = 4 + rand()*4`（原 `24 + rand()*4`），`meshDiag` 列车活动范围最小净空由 `46.21 m` 恢复至 ≥50 m（焦点三组通过；横屏/竖屏/PC 代表性 `minClear` 均通过）。
- 浓雾边界：`visible = opacity > 1e-6`，修复 `fog=0.7` 浮点余量导致 `opacity≈0` 却 `visible=true` 的边界不一致；焦点三组雾值曲线与 0.7 隐藏通过。
- 半透明着色：事件颜色按 `0.35 + 0.65*eventOpacity` 衰减并钳制 `vec3(0.84)`，尝试抑制半透明过曝；但焦点实测 PC 车头 `blowout` 仍达 506，未达标。
- 鲸群选址试调为 `offset=68, height=14`（原 `60, 2`），用于左/右与上移避开近路面多边形；本地 `d10-scenic-events`、`d10-scenic-occlusion` 均通过，但浏览器焦点仍有 `roadDiff` 2110（PC 车头）/1654（竖屏车头）等。

## 焦点专项结果（`--part=focus`，3 组 × 两图 × 两视角，共 21 项）

- **10/21 通过，11 失败**：3 项浓雾边界、3 项列车活动范围净空、3 项无写类 RPC 通过；12 个事件视觉用例全部失败。
- 列车：PC 车头 `o10/o40/o75` 仍 `boxDiff=0`（竖屏/横屏同）；`roadDiff` PC 跟车最高 1294、PC 车头 572、竖屏跟车 570、横屏跟车 263。
- 鲸群：`boxDiff>0`（渐变可见），但车头仍与近路面重叠 `roadDiff` 最高 2110（PC）/1654（竖屏）；跟车 `carDiff` 最高 82、`blowout` 最高 181；车头 `blowout` 最高 506（PC `o10`）。
- 初版将鲸群高度抬到 22 的尝试（`focus2.log`）导致横屏 `carDiff` 升至 484、PC `blowout` 506，已回退到 14 高度；当前仍不满足原有 `roadDiff===0 && carDiff===0 && blowout<60` 断言。

## 证据与未完成

- `docs/superpowers/evidence/d10-fix-focus.json`（最终焦点逐阶段数据）、`docs/superpowers/evidence/d10-fix/iteration/focus1.log`、`focus3.log`；原首轮证据未覆盖。
- 未完成：列车渐变早段遮挡/离屏、两车近 90 m 路面与自车像素净空、半透明叠亮全部未达标；未跑矩阵/深度/性能/功能回归/既有回归。修复方向尚未收敛，留待下一轮（需先定位 `roadDiff` 与 `blowout` 的具体屏幕像素来源）。
