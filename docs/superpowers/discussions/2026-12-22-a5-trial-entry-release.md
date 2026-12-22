# A5 新旧计时规则阶段发布记录（容量核查后停止部署）

- 日期：2026-12-22（GMT+8）
- 结论：**代码、测试、证据与文档已提交并推送；因平台容量边界未核实，按约定停止构建与部署，暂不进入下一阶段。**
- 关联计划：[A5 新旧单圈计时入口与纪录](../plans/2026-12-22-overdrive-a5-trial-entry.md)、[A5 v2 基础操控隔离物理试验](../plans/2026-12-22-overdrive-a5-v2-physics.md)。
- 容量核查：[云存档容量与配额只读核查](2026-12-22-a5-trial-entry-capacity-check.md)。
- 验证记录：[入口全链路浏览器验证](2026-12-22-a5-trial-entry-browser-verification.md)、[v2 物理浏览器验证](2026-12-22-a5-v2-physics-browser-verification.md)。

## 1. 容量核查与发布条件

只读核查依据与结论已写入 `2026-12-22-a5-trial-entry-capacity-check.md`：

- WorkBuddy 官方云服务文档给出账号级资源点/应用数、资源点查看路径与 1–3 小时延迟、文件存储单文件 20 MB、暂停后 30 天数据保留；**未给出数据库记录或 RPC payload 字节上限，也未给出本应用实时剩余配额**。
- CloudBase 官方系统限制中的「数据库流量单次出包 16M」「云函数同步请求/响应 6MB」、低代码 FAQ 的「一条文档数据上限 16MB」均有明确适用对象；PostgreSQL RPC 官方文档只说明 POST JSON Body，**未给出 payload 上限**。不能把这些通用数字当作本应用 `save_upload` 的容量依据。
- 本应用只读内省：`cloud_save.payload` 与 `cloud_save_history.payload` 为 `jsonb`；`save_upload` 仅校验 `p_payload_hash` 长度为 64，未发现 payload 字节检查。这只说明数据库层无本应用自定义上限，不能排除平台网关/SDK/HTTP 层未公开限制。
- 代表性合成快照为 106,442 字节 UTF-8（5 个 v1 + 5 个 v2 完整影子，6 组合一致）。**该估算不作为平台容量通过依据。**

因此第 4 步（构建、部署、线上只读核对）**未执行**；第 5 步条件成立。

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
- 已推送：`origin/master` 从 `d9f33e2` 更新到 `1dd2c51`。
- 本发布记录与索引更新作为后续文档提交一并推送；最终 HEAD 以仓库为准。
- **未构建、未部署、未做线上产物核对**；线上仍是先前发布的 A5 规则隔离/撤销修复版本，本次未产生新产物。

## 5. 未验证事项

- 平台侧：云存档 payload 字节上限、网关/SDK 请求体上限、本应用剩余资源点、数据库容量与费用、版本保留容量。
- 真实环境：真实账号登录、真实云端写入与跨设备恢复、实体手机/微信内核/真实旋转与低帧、多标签并发、真实每日成绩提交与排行榜。
- 本地环境限制：`game-account-cloud-save-verify` 与 `backup-restore-dryrun` 因缺少本地 `pg` 依赖未启动，不是产品断言失败。
- 玩家主观手感、v2 与 v1 的可感知差异、入口文案清晰度。
- 线上产物：本轮未构建、未部署、未做线上只读核对。

## 6. 发现的问题

未发现产品缺陷。测试夹具/预期问题及复现方式已记录在入口浏览器验证文档：

1. v2 影子夹具误用 v1 时间轴导致 `validTrial` 失败；复现：单独运行旧版 `a5-v2-physics-browser.cjs --one`；处理：为 v2 生成独立时间轴。
2. 首页预览由 `readRecord(2)` 决定而 `activeTrialRule` 仍为 1；复现：首页读取当前规则变量；处理：探针区分 `previewKey` 与当前生效规则。
3. 历史脚本在比赛态直接点 `#moreTools` 导致按钮隐藏；复现：未回首页直接点击；处理：先通过真实首页返回逻辑再点击，断言不变。
