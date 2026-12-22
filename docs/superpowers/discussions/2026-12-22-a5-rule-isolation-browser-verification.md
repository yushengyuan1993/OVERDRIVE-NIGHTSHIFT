# A5 计时规则与纪录键隔离：WorkBuddy 浏览器复核

## 结论

A5 独立阶段**规则隔离验证通过**：当前普通计时、每日挑战、天气/地图切换、重开与返回首页均只读 v1；v2 键仅作为预留空间存在，未启用新物理、未写入 v2 成绩、未迁移或改写旧档。`168/168` 浏览器断言通过（28 项 × 3 视口 × 登录/未登录 6 组合），相关 A0–A4 与每日挑战回归全绿。

**已知限制仍存在且未标记为通过**：恢复引入备份中不存在的 v2 键后，“撤销上次恢复”不会删除该新增键；仅能判定为“限制已复现”，不是完整回滚通过。因此仍不能据此启用 v2 写入。

## 实际验证环境

- Node `v22.23.4`；系统 Chrome `Google Chrome 159.0.8154.113`，Playwright `channel=chrome`。
- 桌面 Chrome 模拟视口：竖屏 `402×776`（触控）、横屏 `776×402`（触控）、PC `1280×800`；每组均覆盖登录态与未登录态。
- 离线隔离页 `https://game.invalid/`，内存桩模拟 SDK；合成账号 `10098 / a5_rule_verify`，不接触线上、不调用真实云、不访问或修改真实玩家存档（含 10007）。
- 游戏源码 `overdrive.html` sha256 `965f28ebd10168035b49e84e7cbd7f222cae6e762c3f1335084f5d44ab3c2255`（本轮未修改产品代码）。
- 证据：`docs/superpowers/evidence/a5-rule-isolation/a5-browser-report.json`、`a5-guest-home.png`、`a5-login-home.png`。

## 验证方式与边界

- 新增 `tests/a5-rule-isolation-browser.cjs`：在离线页注入只读探针，用真实 `trialKey / readRecord / start / home / rememberRoute / collectSave / applySave / localSummary / cloudSummary / fullSaveDiff` 执行断言；为访问账号模块 IIFE 内的存档函数，测试时在 HTML 中注入 `window.__saveProbe` 桥接，**产品源码未改**。
- 合成存档同时放入 v1 与 v2 键：夜港晴 `11.1/22.2`、夜港雨 `33.3/44.4`、海湾晴 `55.5/66.6`、随机图 `R1-0000001` 晴 `77.7/88.8`、`R1-0000002` 晴 `99.9/100.1`（左为 v1、右为 v2）；另含 v1 PB、杯赛 `nightshift-cup-v1-3`、生涯、地图册、游客身份与待提交队列。
- 每日挑战通过真实 UI 进入：模拟 SDK 的 `current_challenge` 返回 `version:1`、`map_code:R1-0000001`、`climate:clear`，`claim_entry` 返回模拟凭证；未调用 `submit_result`。
- 代码核对：`trialRuleFor()` 对每日和普通计时均返回 `TRIAL_RULE_V1`；`activeTrialRule` 初始为 v1；`timeTrialResult()` 用 `trialKey(activeTrialRule)` 写结果；客户端 `SUPPORTED_VERSION=1`。未发现 v2 写入路径。

## 逐项结果

| 项目 | 结果 | 证据要点 |
| --- | --- | --- |
| 首页 / 天气 / 地图 / 普通计时进入与重开 / 返回首页 | 通过 | 首页读 v1 夜港晴 `11.1`；切雨读 `33.3`、PB `63000`，不读 v2 `44.4`；海湾读 `55.5` 不读 `66.6`；计时进入、重开、暂停返回首页均保持 `rule=1` 与 v1 键。 |
| 每日挑战进入与退出 | 通过 | 进入后 `daily=true, rule=1, key=nightshift-trial-v1-random-R1-0000001, time=77.7`，不读 v2 `88.8`；退出后仍在每日地图并继续读同一 v1 影子（当前产品行为），未混入 v2。 |
| v1/v2 合成纪录共存 | 通过 | 10 个计时键同时存在，随机图与固定图、雨/晴天气、v1/v2 均按各自键读取；旧杯赛与生涯可读（`cupValid=true, credits=12345`）。 |
| 随机地图淘汰 | 通过 | 目标 `R1-0000001` 的 v1/v2 计时键、v1 纪录键及天气变体被清理；边界键 `...1X`、收藏图 `R1-0000003`、其他图 `R1-0000002` 的 v1/v2 与杯赛全部保留。 |
| 云快照 / 摘要 / 完整差异 / 已有键恢复 | 通过 | 收集 17 个存档键，其中计时 10 条（含 v2）、成绩 4 条；身份、游客身份、待提交队列、元信息与本地备份均排除；本机与云端摘要均为 `trials=10, records=4`；修改 v2 键后 `fullSaveDiff` 报出该键；已有 v1/v2 键恢复成功且会话未被覆盖。 |
| 撤销限制复现 | **限制确认，非完整回滚通过** | 见下节。 |
| 无脚本错误 / 写类 RPC | 通过 | 6 组合页面无 `pageerror`；模拟 SDK 仅见 `current_challenge / claim_entry / my_rank / resolve_session` 等，无 `submit_result`。 |

## 撤销限制复现步骤与证据

1. 在合成本机存档中采集快照 `before`（仅含 v1 键）作为“恢复前备份”。
2. 构造云端快照 `withNew = { ...before.data, 'nightshift-trial-v2-bay-weather-storm': 'new-after-backup' }`，该 v2 键不存在于备份中。
3. 执行恢复 `applySave(withNew)`，键写入成功。
4. 执行“撤销上次恢复” `applySave(before)`。
5. 读取该键仍为 `new-after-backup`；`fullSaveDiff(collectSave(), before).same === false`，差异键即该 v2 键。

六组合结果一致，报告原文：`afterRestore="new-after-backup" afterUndo="new-after-backup" completeRollback=false`。原因：`applySave()` 逐键覆盖快照中存在的键，不删除本机独有键。**不得宣称恢复/撤销完整回滚通过，也不得据此启用 v2。**

另观察到：每日挑战退出后停留在每日地图（不是进入每日前的地图）。这是当前产品行为；本阶段只要求读回正确 v1 影子，不把它记为缺陷或已修复项。

## 回归

- 新增 A5 本地：`a5-rule-isolation`、`a5-cloud-rule-isolation`、`a5-handling-baseline` 均退出码 0；后者为隔离 VM 的手感基线对照，不代表新物理已实现。
- 本地回归：`steering`、`drift-link`、`light-brake`、`perfect-exit`、`neutral-steering`、`progressive-steering`、`steering-contrast`、`daily-challenge`、`daily-page`、`daily-share`、`daily-share-autoopen`、`account-save-ui-logic` 均通过。
- 浏览器回归：`a0a1-supplement` 20/20、`a0a1-browser-verify` 223/223、`a0a1-final-acceptance` 32/32、`a2` 344/344、`a3` 360/360、`a4` 512/512、A4 渐进 634/634、对比度专项 131/131（最低 4.58:1）。
- 首轮 `a0a1-final-acceptance` 为 30/32，失败集中在“跨中线+氮气”双指场景；独立复现为 CDP `touchMove→pointermove` 投递延迟使探针读取过早。仅把固定 30 ms 等待改为等待指针事件日志计数递增，**断言与阈值未改**，复跑 32/32。六份既有浏览器探针的改动仍仅为 `trialKey()` → `trialKey(trialRuleFor(dailyRun))`，未删改断言。
- `git diff --check` 通过；回归产生的临时报告已还原到 HEAD，未带入本次改动。

## 未验证 / 阻塞

- 实体手机、手机默认浏览器、微信内核、真实硬件旋转、真实低帧手感、真实声音与玩家主观手感。
- 真实账号登录与云端写入、真实玩家存档、线上环境、服务端版本扩展（客户端仍为 `SUPPORTED_VERSION=1`）。
- v2 的实际物理、规则切换、v2 成绩写入、恢复后内存缓存刷新、快照体积与跨设备表现均未实施或未验证。
- 撤销语义修复（恢复后新增键的安全回滚）未设计、未实施；数据库集成测试仍因缺少本地 `pg` 依赖未启动。
- PC 固定视口下的触点取消与旋转未执行；本轮 PC 仅覆盖规则隔离与页面流程。
- 本轮**未构建、提交、推送或部署**，未启用 v2，未进入 A5 新物理实施。
