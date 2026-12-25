# 非比赛界面滚动提示修复 · 交付与线上验证

> 依据：[复验与修复记录](2026-12-25-scroll-hint-verification.md)、[截图全量复查](2026-12-25-nonrace-screenshot-full-review.md)。本批经用户明确授权构建、提交、推送并部署；线上仅做只读/界面登录验证，不修改真实账号资料、密码、存档或成绩。

## 构建与版本核对

沿用既有 `terser@5.51.4` / `csso@5.0.5` 压缩流程（`node tests/build-deploy.cjs`）；构建前 `tools/assemble-overdrive.cjs --check` 通过，根入口与 `src/overdrive` 源码逐字节一致。

| 项目 | 压缩前（根入口） | 压缩后（部署产物） | 减少 |
| --- | ---: | ---: | ---: |
| HTML 总字节 | 418,109 B | **304,253 B** | 113,856 B（**27.2%**） |
| gzip | 146,240 B | **111,030 B** | 35,210 B（24.1%） |
| `<style>` / `game.js` / `daily.js` / `account.js` | 60,731 / 259,588 / 38,847 / 31,949 B | 56,307 / 177,353 / 26,157 / 20,392 B | — |

- 根入口 `overdrive.html`：SHA-256 `96ddd03db0210625be05e98be4788ea60b25e7fbd70d979c03f4a9a5276efd44`。
- 部署产物 `.deploy-overdrive/index.html`：SHA-256 `49921df958e67525931e69ba0751579cdb52f07431c6f20fd9b05e979e24b125`。
- `tests/deploy-artifact-check.cjs` 离线产物冒烟 **20/20**（块压缩、id 完整、脚本语法、file:// 断网首页/雾岭闭环）；旧产物备份于 `/tmp/scroll-hint-release-rollback/index.pre-scroll-hint.html`。本批报告存于 `evidence/scroll-hint-verification/deploy-smoke.json` 与 `deploy-artifact-check.log`，未覆盖旧证据。

## 提交与部署

- 功能/复验提交 **`c6c445d`**（`fix: make non-race scroll hints discernible and reachable`），15 个文件，已推送 `origin/master`。包含 `src/overdrive/game.css`、`src/overdrive/game-bindings-loop.js`、`overdrive.html`、`tests/scroll-hint-verification.cjs`、`tests/overdrive-assembly.cjs` 及 `docs/superpowers` 记录与证据；未纳入无关未跟踪文件（`idea.md`），`AGENTS.md` 保持未变（`a473297e…`）。
- 部署复用既有应用 `verified=true`，链接不变：https://overdrive-nightshift-63026.app.workbuddy.host/?sharecode=QRQW5M6N5G
- 线上抓取 HTTP 200、304,253 B、SHA-256 `49921df9…`，与压缩产物逐字节一致。

**前往「设置—数据管理—应用」中管理**

## 部署后精简线上验证（81/81，50.7s）

新增 `tests/scroll-hint-online-check.cjs`，桌面 Chrome 159 headless 视口模拟 **375×667、320×568、667×375、1280×800 × 登录/未登录** 共 8 组，真实线上页面与云端 SDK/RPC（**非实体手机实测**）：

- 首页：SDK 就绪、六图起点「夜港高架」、`01 / 06`、地图切换正常、入口命中且 ≥44px、无横向溢出。
- 驾驶指南：溢出时 `↓ 向下滚动` 渐隐提示（`opacity=1`）与细滚动条样式可辨；CDP 真实触控/PC 滚轮滚到底后末段文字完整、提示消失、`#understood` 与 `#guideMix` 命中且 ≥44px；未溢出视口无提示。
- 生涯章节：溢出时滚动提示可辨，滚到底后末项、常驻 `#careerHint` 底部文字与 `#careerClose` 可见且不被遮挡；档案摘要未溢出时无提示、布局正常。
- 键盘 `Escape` 关闭指南、首页入口回归；无写类 RPC（仅 `account_login_identity` 4 次、`save_download` 只读 4 次）、无页面脚本异常。
- 登录态仅用测试账号 `10007` 界面登录核对，未编辑/保存用户名、改密码、存档或成绩；4 个临时会话均由界面退出撤销，只读复查 `game_session` 确认 4 行 `revoked_at` 非空。仅记录 token SHA-256 前 12 位。
- 证据：`evidence/scroll-hint-verification/online/online-check.json`、`online-check.log` 与 32 张截图（PNG 本地留存不入库）。

## 源码拆分验收的 224/225 实际结果（不得改记为全部通过）

`tests/full-decomposition-final-acceptance.cjs` 在本批修复后复跑结果仍为 **224/225 通过，1 项失败**，未删除或放宽断言：

- 失败项：`基线 拆分前基线与当前根入口逐字节一致`。原因是本批为修复滚动提示**有意改动了 `src/overdrive/game.css` 与 `src/overdrive/game-bindings-loop.js` 并重新组装根入口**，因此当前 `overdrive.html`（`96ddd03d…`）与源码完整拆分前的旧基线（`6246824e…`）不再逐字节一致；该断言只适用于拆分验收当时的基线，不代表浏览器功能回归。
- 其余 224 项（3 视口 × 登录/未登录的全部界面与离线闭环）全部通过，结果保存在 `evidence/scroll-hint-verification/round-results/full-decomposition-final-acceptance.json`，原已入库的拆分验收报告保持原样未被覆盖。

## 失败证据与未验证事项

- 复验失败证据保留：`evidence/scroll-hint-verification/verification-run1.json`（83/120，叠加滚动条静止不可见、短屏底部文字需额外滚动弹窗等）、`verification-run2.json`（118/120，触控 1px 取整残留提示）、`run1/` 32 张首轮截图；修复后 `verification.json` 120/120、`nonrace-interface-optimization` 351/351、`nonrace-screenshot-polish` 126/126 等定向回归通过。
- 未验证：实体手机、微信内置浏览器、真实移动 GPU/软键盘、真实设备系统滚动条外观、真实弱网/低端设备表现；未在线上启动比赛、提交成绩或上传/恢复存档。
