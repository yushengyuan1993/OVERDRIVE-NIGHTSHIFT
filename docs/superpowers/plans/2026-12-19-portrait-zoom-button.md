# 竖屏放大/沉浸入口可见性修复（2026-12-19）

> 状态：**已实现、已部署**。用户反馈"竖屏下放大按钮不见了"，要求修复并排查同类问题，授权修复后直接推送并部署。仅改 `overdrive.html` 的 CSS 两处规则（窄屏容器查询），玩法/账号/云存档/每日挑战/分享逻辑不变。

## 问题定位

用户提供的两张截图为**首页竖屏**与**车库竖屏**。逐一复核：

- 车库的 `#zoomIn`（`aria-label="放大"`）在竖屏短屏/常见竖屏下清晰可见（`docs/superpowers/evidence/_diag/garage-portrait-short.png` 确认），不是本报告所指问题。
- 首页工具栏的 `#immerse`（四角展开/放大图标，点击进入横屏沉浸）在**横屏可见、竖屏消失**。根因是 CSS `@container (max-width:620px)` 中 `#app:not(.active) #immerse{display:none}`——旧设计为给账号入口让出 44px 可点区而隐藏沉浸入口。这就是"竖屏下放大按钮不见了"的确切所指。
- 同类问题：`@container (max-width:395px)` 中 `.tools:has(#accountButton:not([hidden])) #help svg{display:none}` 会在窄屏把驾驶说明按钮变成无图标的空圈。

## 修复内容

在 `overdrive.html` 的容器查询中调整两条规则：

1. 将 `#app:not(.active) #immerse{display:none}` 改为 `#app:not(.active) #immerse{position:absolute;top:calc(100% + 6px);right:0;z-index:3}`：竖屏窄屏下不再隐藏，而是移到工具栏下方右侧单独一行，保持 44px 可点区且与标题/赛道卡片不重叠（标题偏左、按钮在右）。横屏下按钮仍在工具栏原位（媒体查询不命中该规则），PC 因 `mobileInput()` 为 false 仍隐藏（沉浸为移动端功能）。
2. 删除 `#help svg{display:none}` 规则，窄屏下驾驶说明按钮保留图标，不再变空圈。

所有元素 ID、文案、JS 逻辑、点击绑定均未改动。

## 验证

系统 Chrome（channel:chrome）+ 桌面模拟视口 + 触摸，非实体真机。新增 `tests/portrait-zoom-button.cjs`，**58/58 全过**，覆盖 5 视口（竖屏极短 320×540、竖屏短 360×540、竖屏 402×776、横屏 776×402、PC 1280×800）：

- 沉浸/放大入口：移动端（竖屏/横屏）可见且命中，PC 隐藏；点击后 `aria-pressed=true`、再次点击恢复 `false`。
- 工具栏 8 个按钮：无越界、无重叠、全部 `elementFromPoint` 命中。
- 驾驶说明图标在窄屏保留。
- 车库 `zoomIn/zoomOut/resetView` 五视口可见可达且可点击。
- 无页面脚本错误。

截图留档于 `docs/superpowers/evidence/_diag/`（本地诊断证据，未入库）。

**回归全过**：`nonrace-layout` 116/116（四视口各 29/29）、`nonrace-visual-validate` 104/104、`daily-share` 84/84、`daily-share-autoopen` 48/48、`account-ui`、`device-verification` 34/34。

## 部署记录（2026-12-19，用户授权）

用户明确授权"解决完直接推送并部署"。将修复版 `overdrive.html` 同步到 `.deploy-overdrive/index.html` 后发布，`verified=true`，链接不变。

## 未验证/边界

真实设备触摸手感、真机软键盘与硬件旋转、沉浸模式的原生全屏 API 在真机上的行为（本轮仅验证 `aria-pressed` 状态切换与按钮可达）——均未执行。本轮结论仅适用于桌面 Chrome 模拟视口。
