# D1 落日海湾灯塔试点 · 提交部署与线上核查

## 提交与推送

- 功能与验收提交：`2890198` — `feat: add D1 bay lighthouse landmark with browser verification`，已推送 `origin/master`（`0f6f6d4..2890198`）。包含 `overdrive.html` 灯塔静态网格、3 项 D1 本地测试、完整浏览器验收脚本、验收矩阵、验证记录、截图与证据。
- 本发布记录与线上只读核查脚本/证据随后一并提交推送。

## 构建与部署

- 构建命令：`node tests/build-deploy.cjs`。
- 部署产物：`.deploy-overdrive/index.html`，SHA-256 `f6db2b1ebb31e40d0dcd32f2ace3cd71949bb8df8e8f9785adb53d8cb6d6da11`（370,955 B / gzip 133,048 B，`verified=true`）。
- 分享链接不变：https://overdrive-nightshift-63026.app.workbuddy.host/?sharecode=QRQW5M6N5G
- 应用 ID `wbapp_pq3cvTrWXlXG5n1SZoB8z1`，管理页路径不变。

## 线上只读核查

`tests/d1-bay-lighthouse-online-check.cjs` **12/12 通过**（`docs/superpowers/evidence/d1-release/online-check.json`）：

- 线上原始 HTML 与部署产物字节一致（`f6db2b1e…`）；含 `bayLighthouse()` 海湾接入与 C/B3/B2/B1/A5 既有标记。
- 旧成绩/影子键/杯赛/每日 v1 兼容且无章节档；首页原有入口与换图/开赛/生涯/更多赛制入口可见可达。
- 真实点击 `#next`/`#start` 进入固定海湾普通竞速（`L=1998`、护栏顶点 79,800、非计时/杯赛/每日/章节）；[只读探针] 84% 处灯塔 36 顶点灯室全在屏、网格 252 顶点。
- 更多赛制入口（雾岭下行、追击、续时）与生涯「章节」两章六关仍可用；竖屏首页换图与开赛按钮可见可达。
- 写类云请求 0、写类 RPC 拦截 0、页面脚本错误 0。

## 验证汇总（复述）

- 合并浏览器验收 **174/174**（真实连续驾驶 42、探针与减少动态效果 9、性能对比 9、回归 84、本地 30），36 张真实驾驶截图与 4 张探针截图见 `evidence/d1-bay-lighthouse/`。
- 真实连续驾驶 6 组合 × 两视角：0.82–0.86L 约 60–140 m 预判窗口内灯塔可辨，道路重叠 0 px、HUD 在上层可读；横屏/PC 顶部计时与弯道提示条会覆盖塔身中段，但文字完整且灯塔仍可辨认（已记录观察项）。
- 性能：对比基线 `0f6f6d4`，帧时间中位数/P95 与切图耗时相当，24 次反复切图后 WebGL 活动资源完全一致，仅 +252 护栏顶点；SwiftShader 采样不代表真实 GPU。
- 六类 R1 数据与几何基线未变；C 海湾三关、A5、B1–B3、每日挑战、离线与存档隔离全过。首轮脚本问题见 `evidence/d1-bay-lighthouse/round1-script-failures.json`，未改产品代码或放宽既有产品断言。
- 详见 [浏览器验收记录](2026-12-23-d1-bay-lighthouse-browser-verification.md) 与 [测试矩阵](../plans/2026-12-23-overdrive-d1-browser-verification-matrix.md)。

## 回退方式

- 将发布前备份 `/tmp/d1-release-rollback/index.pre-lighthouse.html`（`50e1bd12e3433587b86084e175d6b5ebed6bc7f03e70bbc11976886657295125`，C 双章节版本）复制回 `.deploy-overdrive/index.html` 后重新部署；或基于 `0f6f6d4` 运行 `node tests/build-deploy.cjs` 重建。
- 回退不清空任何玩家存档；仅替换静态页面产物。

## 未验证项

- 本轮仅为 D1 落日海湾灯塔试点，**不包含海底隧道、洞口亮度平滑或整个 D 阶段完成**。
- 实体真机、手机默认/微信内置浏览器、真实 GPU 与真实设备动态画质、真实账号与云端写入、排行榜、真实低帧手感与玩家主观预判体验未验证；桌面模拟不描述为实体手机实测。
- 平台实际 payload 上限与真实云端跨设备容量仍未核实。
