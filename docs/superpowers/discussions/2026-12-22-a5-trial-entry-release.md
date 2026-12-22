# A5 新旧计时规则阶段发布记录

- 日期：2026-12-22（GMT+8）
- 结论：**代码、测试、证据与文档已提交推送；用户接受平台容量未核实并授权继续发布后，已构建、部署并完成线上只读核查。**
- **重要保留项：平台实际 payload 上限与真实云端跨设备容量尚未核实。合成快照 106,442 字节只是估算，不表示平台容量已通过。**
- 关联计划：[A5 新旧单圈计时入口与纪录](../plans/2026-12-22-overdrive-a5-trial-entry.md)、[A5 v2 基础操控隔离物理试验](../plans/2026-12-22-overdrive-a5-v2-physics.md)。
- 容量核查：[云存档容量与配额只读核查](2026-12-22-a5-trial-entry-capacity-check.md)。
- 验证记录：[入口全链路浏览器验证](2026-12-22-a5-trial-entry-browser-verification.md)、[v2 物理浏览器验证](2026-12-22-a5-v2-physics-browser-verification.md)、[线上只读核查](../evidence/a5-trial-entry-release/online-check.json)。

## 1. 容量核查与发布决策

只读核查依据与结论已写入 `2026-12-22-a5-trial-entry-capacity-check.md`：

- WorkBuddy 官方云服务文档给出账号级资源点/应用数、资源点查看路径与 1–3 小时延迟、文件存储单文件 20 MB、暂停后 30 天数据保留；**未给出数据库记录或 RPC payload 字节上限，也未给出本应用实时剩余配额**。
- CloudBase 官方系统限制中的「数据库流量单次出包 16M」「云函数同步请求/响应 6MB」、低代码 FAQ 的「一条文档数据上限 16MB」均有明确适用对象；PostgreSQL RPC 官方文档只说明 POST JSON Body，**未给出 payload 上限**。不能把这些通用数字当作本应用 `save_upload` 的容量依据。
- 本应用只读内省：`cloud_save.payload` 与 `cloud_save_history.payload` 为 `jsonb`；`save_upload` 仅校验 `p_payload_hash` 长度为 64，未发现 payload 字节检查。这只说明数据库层无本应用自定义上限，不能排除平台网关/SDK/HTTP 层未公开限制。
- 代表性合成快照为 106,442 字节 UTF-8（5 个 v1 + 5 个 v2 完整影子，6 组合一致）。**该估算不作为平台容量通过依据。**

首次发布准备时按约定停止在构建/部署之前；随后用户明确接受该未核实项并授权继续发布。本记录保留该边界：**平台实际 payload 上限与真实云端跨设备容量尚未核实**，发布不代表容量通过。

## 2. 代码、测试与证据归属核对

逐项核对工作区改动后，33 个文件纳入提交 `1dd2c51`：

- 产品代码：`overdrive.html`。仅包含 A5 入口阶段相关改动：首页普通计时改为 v2、更多工具新增经典 v1 入口、规则在暂停/重开中保持、每日固定 v1、结算与暂停文案区分规则版本。
- 新增测试：`a5-trial-entry.cjs`、`a5-trial-result.cjs`、`a5-trial-entry-browser.cjs`、`a5-v2-physics.cjs`、`a5-v2-physics-browser.cjs`，以及相关浏览器矩阵与本地回归脚本。
- 既有测试迁移：`a0a1-browser-verify.cjs`、`a0a1-supplement.cjs`、`a2/a3/a4/a4-progressive-browser-verify.cjs`、`a5-rule-isolation.cjs`、`a5-rule-isolation-browser.cjs`、`a5-restore-undo-browser.cjs`。仅迁移“普通入口 v1”旧预期到经典入口、补充首页 v2 检查与夹具修正；每日 v1 和其他既有断言保留，未删除或放宽。
- 计划与验证文档：两份 A5 计划、入口浏览器验证、v2 物理浏览器验证、容量核查；同步修正 v2 物理验证文档中“重开/入口回 v1”的滞后描述。
- 证据报告：A0/A1、A2、A3、A4、A4 渐进、A4 对比度、A5 规则隔离、撤销修复、新入口、v2 物理的 JSON 报告。
- 索引与会话记录：`docs/superpowers/README.md`、`.workbuddy/memory/2026-12-22.md`。

`.miora` 文件：`NIGHTSHIFT.miora` 与两份历史截图 `.miora` 均未显示工作区改动；本轮无相关 `.miora` 修改，故未提交。

首轮与复验记录保留：

- `a4-progressive-browser-report-round1-618of634.json` 与 `round2-634of634.json` 均保留。
- `a5-browser-report-round1-rule-isolation.json` 原样保留，主报告更新为迁移后的 210/210。
- 本轮测试夹具/预期问题写入验证文档，未覆盖或删除历史报告。

## 3. 发布前回归

2026-12-22 在 Node `v22.23.4`、系统 Chrome `159.0.8154.113`、Playwright `1.66.0` 下复跑：

- 本地脚本 17 项全部通过：`a5-trial-entry`、`a5-trial-result`、`a5-rule-isolation`、`a5-v2-physics`、`a5-cloud-rule-isolation`、`a5-restore-undo`、`daily-challenge`、`steering`、`drift-link`、`light-brake`、`perfect-exit`、`neutral-steering`、`progressive-steering`、`steering-contrast`、`cloud-save-ux`、`a0a1-supplement`、`a0a1-final-acceptance`。
- 浏览器矩阵：`a5-trial-entry-browser` **279/279**、`a5-rule-isolation-browser` **210/210**、`a5-v2-physics-browser` **168/168**、`a5-restore-undo-browser` **141/141**。
- 历史浏览器回归：`a0a1-browser-verify` 233/233、`a0a1-supplement` 22/22、`a0a1-final-acceptance` 32/32、A2 354/354、A3 370/370、A4 522/522、A4 渐进 644/644、A4 对比度 131/131。
- 语法检查与 `git diff --check` 通过；无失败项。

## 4. 提交与推送

- 代码/测试/证据/容量核查提交：`1dd2c51 feat: add v2 trial entry with classic v1 fallback`。
- 推送：`origin/master` 从 `d9f33e2` 更新到 `1dd2c51`；随后发布记录与索引提交 `2ba195b docs: record A5 trial entry release hold` 已推送。
- 本轮部署后的记录/线上核查脚本更新作为后续文档提交一并推送；最终 HEAD 以仓库为准。
- 工作区在构建部署前干净，未夹带无关改动。

## 5. 构建与部署

发布前线上与本地旧产物均为 A5 规则隔离/撤销修复版本 `807ae38c37c9608f571f0bb5fc0fe3cca766c42768d6b39c33c992af14381508`；已备份至 `/tmp/a5-trial-entry-release-rollback/index.pre-trial-entry.html`。

| 项 | 值 |
| --- | --- |
| 构建脚本 | `node tests/build-deploy.cjs` |
| 源码字节 | 342,598 B |
| 产物字节 | 339,903 B；gzip 123,449 B |
| 产物 sha256 | `d89774176ea2ccb2606a9eb2020571dd2670b929e288c2241204565945d45801` |
| 产物标识 | `legacyTrial`×3、`TRIAL_RULE_V2`×9、`nightshift-trial-v2-`×2、`SUPPORTED_VERSION=1`×1；A4/A3/A2/A1 标识保留 |
| 管理页 | `account-admin.html` 未变，sha256 `e839b3188d71e69b04bb3bff525124cb017f07ae07ec865a3a8865d406c56dbb` |
| 部署结果 | `verified=true`，`deployedAs=web-page` |
| 分享链接 | `https://overdrive-nightshift-63026.app.workbuddy.host/?sharecode=QRQW5M6N5G`（不变） |
| 应用管理 | 设置—数据管理—应用 |

## 6. 部署后线上只读核查

使用新增 `tests/a5-trial-entry-online-check.cjs`：线上原始 HTML + 仅在浏览器端追加的只读探针 + 模拟 SDK + 合成 `localStorage`；未登录、未提交成绩、未领取凭证、未覆盖真实玩家存档。写类 RPC 被路由拦截并计数为 0。

| 检查项 | 结果 |
| --- | --- |
| 线上 HTTP / 字节数 | 200 / 339,903 B |
| 线上原始 HTML sha256 | `d8977417…`，与产物完全一致（`raw===deploy=true`） |
| 首页普通计时 | `#trialWeather` 含“新规则”；规则函数返回 2；影子键 `nightshift-trial-v2-port`；真实点击 `#trial` 进入 v2 并读取 v2 合成影子 180 s |
| 经典规则计时 | `#legacyTrial` 存在、默认折叠；展开后真实点击进入 v1，读取 `nightshift-trial-v1-port` 合成影子 120 s |
| 每日挑战 | 规则函数对日赛上下文返回 1；只读打开面板，未点开始；未写 v2 |
| 旧档兼容 | 合成旧 PB 55,000 ms、圈速 27,000 ms、生涯 31 场、杯赛 `nightshift-cup-v1-3` 均被读取；v1/v2 影子分别有效 |
| 写类 RPC | 0（仅观察到只读 `current_challenge`、`my_rank`） |
| 页面脚本错误 | 0 |
| 汇总 | **11/11 通过** |

线上核查只验证产物与规则/入口/旧档兼容；未读取真实玩家存档，未做真实云端跨设备写入与恢复。

## 7. 未验证事项

- **平台实际 payload 上限与真实云端跨设备容量尚未核实。** 不要把合成快照估算写成平台容量已通过。
- 平台侧：云存档 payload 字节上限、网关/SDK 请求体上限、本应用剩余资源点、数据库容量与费用、版本保留容量。
- 真实环境：真实账号登录、真实云端写入与跨设备恢复、实体手机/微信内核/真实旋转与低帧、多标签并发、真实每日成绩提交与排行榜。
- 本地环境限制：`game-account-cloud-save-verify` 与 `backup-restore-dryrun` 因缺少本地 `pg` 依赖未启动，不是产品断言失败。
- 玩家主观手感、v2 与 v1 的可感知差异、入口文案清晰度。
- 线上环境未实际驾驶完赛、未执行真实恢复或撤销、未读取真实玩家存档。

## 8. 回退方式

1. **快速回退到发布前版本**：将 `/tmp/a5-trial-entry-release-rollback/index.pre-trial-entry.html`（sha256 `807ae38c…`）放回 `.deploy-overdrive/index.html`，用同一目录重新发布，核对线上哈希回到 `807ae38c…`。链接不变。
2. **从 Git 重建**：基于提交 `1dd2c51^`（即 `d9f33e2`）的 `overdrive.html` 运行 `node tests/build-deploy.cjs`，产物哈希应为 `807ae38c…`，再按第 1 步发布。
3. **代码层回退**：仅撤销 `1dd2c51` 中的入口改动（首页 v2、`#legacyTrial`、默认规则与暂停/重开文案），保留 A5 规则隔离/撤销修复和 A4/A3/A2/A1；**不清空存档、不重置仓库、不删除玩家数据**。
4. 回退后重跑 `a5-trial-entry-browser`、`a5-rule-isolation-browser`、`a5-v2-physics-browser`、`a5-restore-undo-browser` 与 A0–A4 浏览器回归，确认旧入口行为。
5. 本轮未修改 `.miora`，回退无需处理；云存档数据无需迁移或清理。

## 9. 发现的问题

未发现产品缺陷。发布流程中线上核查脚本的两次失败均为测试夹具问题：

1. 首次直接在页面上下文读取 IIFE 内函数导致 `ReferenceError`；改为在线上原始 HTML 末尾、主游戏 IIFE 内追加只读探针，产品代码未改。
2. 探针误把 `readRecord()` 的返回值当影子对象；该函数只更新全局 `trialBest`，改为分别读取调用后的状态，断言不变。

测试夹具/预期历史问题及复现方式仍记录在入口浏览器验证文档。
