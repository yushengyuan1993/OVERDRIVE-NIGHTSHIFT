# B3 检查点续时赛 · 提交部署与线上核查

## 提交与推送

- 功能与验证提交：`aaa8b10` — `feat: add B3 checkpoint time-extension race with browser verification`，已推送 `origin/master`（`ceec179..aaa8b10`）。包含 `overdrive.html`、6 项检查点测试 + 浏览器验证脚本、既有入口夹具补充、验证矩阵、验证记录、应入库证据与索引。
- 本发布记录与线上核查脚本/证据随后一并提交推送。

## 构建与部署

- 构建命令：`node tests/build-deploy.cjs`。
- 部署产物：`.deploy-overdrive/index.html`，SHA-256 `d44f0958f26d30e18cd780b45e9052c33b289e37e21de1d1ee2c0b972c646990`（361,199 B / gzip 130,049 B，`verified=true`）。
- 分享链接不变：https://overdrive-nightshift-63026.app.workbuddy.host/?sharecode=QRQW5M6N5G
- 应用 ID `wbapp_pq3cvTrWXlXG5n1SZoB8z1`，管理页路径不变。

## 线上只读核查

`tests/b3-checkpoint-online-check.cjs` **12/12 通过**（`docs/superpowers/evidence/b3-checkpoint-release/online-check.json`）：

- 线上原始 HTML 与部署产物字节一致（`d44f0958…`）；含续时赛入口与判定核心、检查点门框、追击/B2/B1/A5 既有标记。
- 旧成绩 / 影子键 / 杯赛 / 首页 v2 与每日 v1 兼容；首页原有入口与更多赛制入口可见可达。
- 赛制面板标题单行、关闭按钮 44px 位于右上角；续时赛预览（夜港高架 · 约 25–35 秒、初始 9 秒、每点 +7 秒、失败可重试）与开始按钮可达，追击赛入口仍可见。
- 真实点击开赛：单车 9 秒起步、三点 `[507,1014,1521]`、各续 7 秒；倒计时后开跑且 HUD 显示剩余时间与下一目标。
- 竖屏赛制面板关闭与续时赛开始按钮可见可达；写类云请求 0、写类 RPC 拦截 0、页面脚本错误 0。

## 验证汇总（复述）

- 浏览器矩阵 **265/265**、动画跳过专项 **54/54**、本地 **41/41**；真实连续驾驶 25.492 s / 2028 m 完赛，三检查点各续 7 s；不操作 9.00 s 超时于 492.75 m；插值边界、超时与追击同一步跨线伪影防护、流程与数据隔离及旧赛制回归全过。
- 首轮 5 项测试脚本/探针问题见 `evidence/b3-checkpoint/round1-script-failures.json`，已修正重跑，未放宽产品断言；无产品代码缺陷。
- 详见 [浏览器验证记录](2026-12-23-b3-checkpoint-browser-verification.md) 与 [测试矩阵](../plans/2026-12-23-overdrive-b3-checkpoint-verification-matrix.md)。

## 回退方式

- 将发布前备份 `/tmp/b3cp-release-rollback/index.pre-checkpoint.html`（`f6369f896be8270b8a9cfcbbfa40fae64ef1c881db5ba8579189720d5fec1c32`，B3 追击赛版本）复制回 `.deploy-overdrive/index.html` 后重新部署；或基于 `ceec179` 运行 `node tests/build-deploy.cjs` 重建。
- 回退不清空任何玩家存档；仅替换静态页面产物。

## 未验证项

- 平台实际 payload 上限与真实云端跨设备容量仍未核实；合成快照估算不作为平台容量通过依据。
- 实体真机、手机默认/微信内置浏览器、真实账号与云端写入、排行榜、真实低帧手感与玩家主观难度体验未验证；桌面模拟不描述为实体手机实测。
