# B1 末位淘汰赛 · 布局修复复验记录（第二轮）

2026-12-22 · **本轮只验证与记录，未构建、提交、推送或部署，未修改产品代码。**

首轮 246/252 的产品布局问题 B1-UI-01 已由 Codex 修复。本轮针对该修复做完整复验，并保留首轮与失败证据，不覆盖历史结果。

## 1. 修复内容核对

Codex 对 `overdrive.html` 的相关改动（工作区未提交 diff）：

- `#modes` 加入短屏可滚动 dialog 列表：`#account,#daily,#acConfirm,#career,#series,#routes,#mixer,#modes{overflow-y:auto;overscroll-behavior:contain}`。
- 新增图标按钮尺寸重置：`#modes #modesClose{flex:0 0 44px;width:44px;height:44px;min-height:44px;margin:0;font-size:23px}`，覆盖通用 `dialog button{width:100%}`。
- 复验被测源码 sha256 `c04211e99ba90d78d5a24d4ebea6eceb1f4012c065e175b7cd381c4462d263c8`；与首轮 `f547e2c…` 不同，差异即上述样式修复。

## 2. 环境（与首轮一致）

- 浏览器：Google Chrome 159.0.8154.113（桌面 Chrome）；Node v22.23.4；Playwright。
- 视口：竖屏 402×776 触控、横屏 776×402 触控、PC 1280×800；每种各测登录态与未登录态，共 **6 组合**。
- 隔离：离线 `game.invalid` + 内存桩模拟 SDK + 合成 localStorage；登录态使用**合成账号 10007**，未登录态无会话。未登录真实账号、未读写真实云端或成绩、未发送真实写入请求。
- 证据分层：Playwright 真实点击；移动端关闭/开始按钮另用 **CDP 真实触点**（`Input.dispatchTouchEvent`）；PC 用真实鼠标；注入探针布置过线边界并读取真实函数状态。**桌面模拟视口不是实体手机实测**，未验证微信内置浏览器。

## 3. 历史证据保留（未覆盖）

- 首轮完整矩阵 246/252（含 6 项布局失败）：`b1-elimination-browser-report-round1-layout.json`（sha256 `4e51f872…`）。
- 首轮失败截图：`b1-guest-portrait-modes-round1.png`、`b1-login-portrait-modes-round1.png`。
- 更早夹具失败：`b1-elimination-browser-report-round1.json`、`b1-elimination-browser-report-round1-full.json`。
- 本轮阈值校准前失败（44/46，见 §5）：`b1-elimination-browser-report-round2-threshold.json`（sha256 `9ffcfbe4…`）。

## 4. 复验结果

专用脚本 `tests/b1-elimination-browser.cjs` 重跑 6 组合 × 46 项 = **276/276 全部通过，0 失败**。

逐项报告：[b1-elimination-browser-report.json](../evidence/b1-elimination/b1-elimination-browser-report.json)（sha256 `5eb351ff…`）。
复验截图：[竖屏赛制面板](../evidence/b1-elimination/b1-guest-portrait-modes.png)、[横屏结算](../evidence/b1-elimination/b1-guest-landscape-finish.png)。

### 4.1 布局修复专项（本轮重点）

| 视口 | 标题 x/y/w/h | 关闭按钮 x/y/w/h | 标题 | 结果 |
| --- | --- | --- | --- | --- |
| 竖屏 402×776 | 43.06 / 277.13 / 92 / 34.5 | 314.92 / 272.38 / 44 / 44 | 单行 | 通过 |
| 横屏 776×402 | 209.5 / 94.63 / 68 / 25.5 | 522.5 / 85.38 / 44 / 44 | 单行 | 通过 |
| PC 1280×800 | 461.5 / 289.13 / 92 / 34.5 | 774.5 / 284.38 / 44 / 44 | 单行 | 通过 |

（登录/未登录几何一致。）对比首轮：标题高度 69→34.5（竖屏/PC）、51→25.5（横屏），宽度 71→92；关闭按钮 244–300 px→44 px 且移到标题右侧。目视竖屏截图确认标题单行、右上角独立圆形 × 图标、预览文案与开始按钮清晰。

### 4.2 触控命中与操作（本轮重点）

- 移动端（竖屏/横屏 × 登录/未登录）：CDP 真实触点命中 `#modesClose` 后面板关闭；命中 `#eliminationStart` 后进入淘汰赛（`phase=count`、`mode=elimination`、`alive=6`、`round=1`）。触点坐标写入报告 detail。
- PC（登录/未登录）：真实鼠标点击同样完成关闭与开赛。
- 面板可滚动、滚动后开始按钮仍可达；Escape 关闭；首页原有入口与更多赛制入口均可见可达；预览仍说明夜港高架、约 2–3 分钟、胜利条件与失败可重试。

### 4.3 其余功能与数据隔离（延续首轮，复验再次全过）

- 真实入口开赛六车发车、存活 6、第 1/5 轮、HUD“存活 6 · 淘汰轮”；末位危险提示可读。
- 五轮存活 6→5→4→3→2→1；夺冠第 1、决赛出局第 2、首轮出局第 6；同帧过线按插值与稳定 ID 排序，重复推进不重复淘汰。
- 出局车不参与名次、碰撞、尾流、超车反馈、音效参数、比赛绘制与小地图。
- 暂停/继续、过线前暂停重开、返回首页、切后台、窗口失焦、视口方向变化与输入释放均通过；无粘键、无重复结算。
- 每组合开赛前后 localStorage 全量快照字节一致；无写类或每日成绩 RPC；页面脚本错误 0。淘汰赛不写普通成绩、生涯奖励/里程、锦标赛积分或旧成就，不触发每日回调。

## 5. 验证脚本自身问题与修复

- 首轮夹具失败（相机未初始化等）已记于首轮文档，证据保留。
- 本轮新增两项布局断言时，初版阈值沿用首轮的 `标题高 ≤34` 与新增 `≤30`。修复后标题单行实测高 **34.5 px**（23px 字体的单行行高），触发 2 项失败（仅竖屏未登录单组合 44/46）。这是**阈值过紧的夹具问题，不是产品缺陷**：修复后标题已由两行 69 px 变为单行 34.5 px。保留证据 `b1-elimination-browser-report-round2-threshold.json` 后，将两项阈值统一校准为 `≤40`（仍能严格区分单行 34.5 与缺陷态 69），未删除或放宽任何其他断言，产品代码未改。校准后单组合 46/46、完整矩阵 276/276。

## 6. 本地与既有回归

相关 **31 项脚本全部通过**，`node --check` 与 `git diff --check` 通过：

- B1 本地 4 项：`elimination-core`、`elimination-engine`、`elimination-entry`、`elimination-compat`。
- A5 本地 7 项与操控/每日/云 12 项：a5-trial-entry/result/rule-isolation/v2-physics/cloud-rule-isolation/restore-undo/handling-baseline，steering、drift-link、light-brake、perfect-exit、neutral-steering、progressive-steering、steering-contrast、daily-challenge、account-save-ui-logic、cloud-save-ux、a0a1-supplement、a0a1-final-acceptance。
- 浏览器 8 项：B1 新矩阵 276/276；A5 入口 279/279、规则 210/210、v2 物理 168/168、撤销 141/141；A0/A1 233/233；A2 354/354、A3 370/370、A4 522/522、A4 渐进 644/644、对比度专项 131/131（最低 4.58:1）。
- 回归脚本重写的既有证据报告时间戳已恢复为已提交版本，未混入无关改动。

## 7. 未验证与限制

- 实体手机、手机默认浏览器、微信内置浏览器、真实硬件旋转与低帧手感；桌面 CDP 触点与键盘不能替代真机输入。
- 真实账号、真实云端跨设备恢复、真实每日成绩提交与排行榜；平台实际 payload 上限与真实云端跨设备容量仍**未核实**（与 A5 容量核查结论一致）。
- 真实声音设备可听性（仅比较模拟 SDK 下的音频参数调用）；玩家主观手感、赛制可理解性、2–3 分钟真实游玩时长。
- 完整单场未用真实时钟等待 2–3 分钟；五轮边界由探针布置真实物理过线，冠/亚/首轮出局为状态级验证。
- 本轮未构建、未提交、未推送、未部署，线上产物未变化；不进入下一阶段。
