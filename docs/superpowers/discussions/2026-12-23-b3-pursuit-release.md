# B3 追击赛 · 提交、部署与线上只读核查记录

## 验证与门禁

- 完整验证见 [B3 浏览器验证记录](2026-12-23-b3-pursuit-browser-verification.md) 与 [测试矩阵](../plans/2026-12-23-overdrive-b3-verification-matrix.md)：B3 浏览器矩阵 **235/235**、动画跳过专项 **54/54**、本地 **35/35**，无产品代码问题。`git diff --check` 通过。
- 工作区归属核对：仅提交 B3 产品代码 `overdrive.html`、6 项 B3 本地测试 + B3 浏览器测试、3 项旧入口测试夹具同步、实施/矩阵/验证记录、应入库 JSON 证据与 README 索引；无无关用户改动。

## 提交、推送与部署

- 功能与验证提交 `ff6b048`（`feat: add B3 pursuit race with browser verification`），已推送 `origin/master`（`ca0a1e3..ff6b048`）。
- 构建产物：`f6369f896be8270b8a9cfcbbfa40fae64ef1c881db5ba8579189720d5fec1c32`（355,967 B / gzip 128,683 B，`verified=true`）。
- 部署分享链接不变：https://overdrive-nightshift-63026.app.workbuddy.host/?sharecode=QRQW5M6N5G
- 回退方式：将 `/tmp/b3-release-rollback/index.pre-b3.html`（`158f004f…`，B2 地标修复版本）复制回 `.deploy-overdrive/index.html` 后重新部署；或基于 `ca0a1e3` 运行 `node tests/build-deploy.cjs` 重建。**不清空任何存档或数据库。**

## 线上只读核查（12/12）

`tests/b3-pursuit-online-check.cjs` 与 `evidence/b3-pursuit-release/online-check.json`：

- 线上原始 HTML 与部署产物 SHA-256 一致；含 B3 追击入口/判定/结算与 B2/B1/A5 既有标记。
- 旧成绩、影子键 `nightshift-trial-v1-port` / `nightshift-trial-v2-port`、杯赛与首页 v2 / 每日 v1 兼容。
- 首页原有入口与「更多赛制」可见可达；面板标题单行、关闭按钮 44×44 不重叠；追击赛文案含夜港高架、约 20–35 秒、对手领先 80 米、先到终点获胜、失败或平局后可重试，开始按钮可达（PC 与竖屏）。
- 真实点击「开始追击赛」进入 `count`，双车 0 m / 80 m、`L=2028`、`LAPS=1`、`cars=2`；倒计时后双车同时起步，HUD 显示真实距离差。
- 未登录、未提交成绩、未覆盖真实存档；写类 RPC 与网络拦截计数均为 0，页面脚本错误 0。

## 未验证项

- 平台实际 payload 上限与真实云端跨设备容量仍未核实（沿用 A5 结论）。
- 实体手机、手机默认/微信内置浏览器、真实账号与云端写入、排行榜、真实低帧手感与玩家主观体验未验证。
- 检查点续时按实施记录留待下一小阶段。
