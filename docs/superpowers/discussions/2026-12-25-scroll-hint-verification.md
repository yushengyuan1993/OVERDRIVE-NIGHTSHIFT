# 非比赛界面滚动提示调整 · 复验与修复

## 范围与环境

复验 Codex 基于既有截图所做的滚动提示调整（`#guideBody` 与 `#careerList` 细滚动条样式），并覆盖驾驶指南正文、生涯章节列表、登录/未登录、键盘与触控滚动、首页入口回归。

- 环境：桌面 Chrome 159（Playwright headless）+ 视口模拟 **375×667、320×568、360×560、667×375、776×402、1280×800** × 登录/未登录共 12 组；触控视口使用 CDP 真实 `touchStart/touchMove/touchEnd` 滑动，PC 使用鼠标滚轮；受控内存 SDK 与合成会话 `10007`，无真实云端/账号/线上写入。**非实体手机实测**。
- 代码基线：Codex 调整后根入口 `482ced38…`（仅 CSS 细滚动条），本轮复验发现并修复后由 `tools/assemble-overdrive.cjs --write` 生成 **418,109 B / SHA-256 `96ddd03db0210625be05e98be4788ea60b25e7fbd70d979c03f4a9a5276efd44`**，`--check` 通过；`tests/overdrive-assembly.cjs` 预期哈希同步更新为当前入口，断言保留，29/29 通过。

## 实际发现的问题与修复

1. **叠加滚动条静止时不可见（真实问题）**：桌面 Chrome 在 macOS 下使用叠加滚动条，`scrollbar-width:thin` / `::-webkit-scrollbar` 计算样式存在，但 `offsetWidth - clientWidth = 0` 且静止截图看不到滚动条；320×568 指南正文、375×667 生涯章节列表仍在半行处截断，无法看出可继续滚动。
2. **纯 CSS `scroll-state` 方案在触控 1px 取整下残留提示**：先添加 `@container scroll-state(scrollable: bottom)` 触发的 `↓ 向下滚动` 底部渐隐提示；在 776×402 生涯列表触控滚动时，`scrollTop` 停在 `max - 1`（62/63），提示仍显示。改用 2px 容差的滚动状态类 `.at-scroll-end`（`src/overdrive/game-bindings-loop.js` 内新增被动 `scroll` 监听，及打开指南/生涯与切换标签后的 `requestAnimationFrame` 同步），CSS 仅在 `:not(.at-scroll-end)` 时显示渐隐提示；同时保留细滚动条样式，兼顾经典滚动条平台。
3. **短屏生涯底部提示文字需额外滚动弹窗才可见（真实问题）**：320×568 下 `#careerHint` 位于视口外，需再滚动 `#career` 弹窗 77px 才可看到。为 `#career[open]` 增加 flex 列布局、`#careerList{flex:0 1 auto;min-height:0}`、`#careerHint{flex-shrink:0}`，弹窗自身不再滚动，底部提示文字与关闭按钮常驻可见；短横屏既有 `display:grid` 双列规则在后覆盖，保持原样。

## 验证结果

- 新增 `tests/scroll-hint-verification.cjs`：**120/120 通过（38.7s）**，12 组视口 × 登录态。覆盖：
  - 溢出时滚动提示 `opacity=1` 且文案为 `↓ 向下滚动`，`scrollbar-width:thin`、`scrollbar-color: rgb(109,168,195) rgb(11,21,38)`；
  - 真实触控/滚轮可滚动到最后，末段文字/末项完整位于滚动容器内，提示消失（`opacity=0`），`#understood`、`#guideMix`、`#careerClose` 命中且 ≥44px，无横向溢出与页面脚本异常；
  - 未溢出场景（375×667 与 PC 指南、生涯档案摘要两列）无滚动提示、布局正常；
  - 键盘 `Escape` 关闭指南/生涯、`#understood` 关闭指南，首页入口全部可见。
- 最终截图 32 张存于 `evidence/scroll-hint-verification/`（`p375/s320/l667/pc` × 登录/未登录 × 指南/生涯 top/bottom；PNG 本地留存不入库）；`verification.json` 与 `verification.log` 同目录。

## 失败证据与保留

- `verification-run1.json`（83/120）与 `run1/` 下 32 张首轮截图：记录叠加滚动条不可见、生涯提示时序、短屏底部文字需滚动弹窗等问题。
- `verification-run2.json`（118/120）：修复底部文字与提示时序后，776×402 生涯列表因触控 1px 取整残差仍留提示；随后以 2px 容差 JS 状态修复并复验 120/120。
- 定向回归：`overdrive-assembly` 29/29、`nonrace-layout`、`top-menu-bar` 91/91、`account-ui`、`daily-page`、`username-toolbar` 42/42、`portrait-zoom-button` 63/63、`nonrace-screenshot-polish` 126/126、`nonrace-interface-optimization` 351/351 通过（详见 `regressions.log` 与 `nonrace-interface-regression.log`）。回归自动改写的 3 份既有报告已还原，本轮结果另存 `evidence/scroll-hint-verification/round-results/`。
- `full-decomposition-final-acceptance.cjs` 224/225：唯一失败为「拆分前基线与当前根入口逐字节一致」断言——本轮对 CSS 与 `game-bindings-loop.js` 做了有意的界面修复，根入口已按授权重新组装，因此与旧分解基线不同；其余 224 项浏览器功能/离线闭环全部通过。该断言未删除或放宽。

## 边界与未执行事项

- 未验证：实体手机、微信内置浏览器、真实移动 GPU/软键盘、真实设备上的系统滚动条外观（本轮结论基于桌面 Chrome 叠加滚动条模拟）。
- 按授权边界：**未**构建部署产物、**未**提交、推送或部署、**未**写入线上数据；`.deploy-overdrive/index.html` 保持已发布版本 `b9086d93…`。
