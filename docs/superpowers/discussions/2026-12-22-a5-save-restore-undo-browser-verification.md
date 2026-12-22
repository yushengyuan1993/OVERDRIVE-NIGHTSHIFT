# A5 云存档恢复撤销修复 · 真实页面按钮复验

## 结论

`141/141` 浏览器断言通过（23/24 项 × 3 视口 × 登录/未登录 6 组合），未发现产品代码问题。新增恢复撤销路径已由真实按钮驱动验证：**恢复引入本机备份没有的 v2 键后立即撤销，该键被移除，备份中的原有键恢复**；旧备份、失败提示、身份保护与刷新后缓存读取均符合修复方案。首轮 A5 规则隔离的 168/168 历史报告原样归档为 `a5-browser-report-round1-rule-isolation.json`，其中直接调用两次 `applySave` 的“撤销限制”用例仍作为修复前底层行为记录；本轮未删除或放宽任何既有断言。

## 环境

- Node v22.23.4；系统 Chrome 159.0.8154.113（Playwright `channel=chrome`），**桌面模拟视口**：竖屏 402×776 触控、横屏 776×402 触控、PC 1280×800。
- 离线隔离页 `game.invalid` + 内存桩模拟 SDK + 合成存档；合成账号编号 10098 / token `SYNTH-A5-UNDO`。未登录组合从真实登录按钮进入账号面板。
- 真实页面按钮：`#accountButton`、`#acLogin`、`#acRestore`、`#acConfirmOk`、`#acUndo`、`#acRefresh`。失败注入在 `Storage.prototype` 上按 op/key 计数触发，只作用于本页。
- 未访问线上、未读写真实玩家存档（含 10007）、未构建、未提交、未推送、未部署、未启用 v2 计时物理。

## 验证矩阵与证据

证据：`docs/superpowers/evidence/a5-restore-undo/a5-restore-undo-browser-report.json`（141 条）与竖屏登录/未登录截图。

### 1. 引入键撤销与备份恢复

竖屏登录态示例：恢复后 `nightshift-trial-v2-bay-weather-storm = v2-cloud-value`，`nightshift-trial-v1-port` 与 `nightshift-career-v1` 被云端值覆盖；点击撤销并确认后，页面提示 `已撤销恢复（覆盖 2 项，移除 1 项）。需刷新页面生效。`，v2 键为 `null`，v1 影子回到 `12.3`、生涯 `credits=1111`。六组合一致。

点击 `#acRefresh` 真实刷新后，游戏内缓存读取（`trialBest=12.3`、`validTrial=true`、`career=1111`）与撤销后的 localStorage 一致。

### 2. 恢复后新增进度的保留与提示

恢复后把引入键改为 `played-after-restore`，并新增 `nightshift-trial-v2-ice = played-later`；撤销后两值均保留，提示为 `已撤销恢复（覆盖 2 项，移除 0 项）。已保留 1 项恢复后修改的新增进度。需刷新页面生效。`。提示只计入“引入键清单中当前值已改变”的 1 项，不误报为完整还原；备份外新增键同样不被删除。

### 3. 旧备份与撤销限制

旧备份（无 `introduced` 字段）：撤销后备份外键 `legacy-keep` 保留，提示 `旧备份没有新增键清单，备份外的键已保留。`，不声称完整识别。成功撤销后再次点击撤销提示 `没有可用的本机恢复备份。`；新恢复替换备份后，旧备份副本调用 `undoSave` 报 `备份已变化，请重新打开撤销`，最近一次恢复的引入键被移除、前一次引入键保留。

### 4. 失败路径提示

| 场景 | 结果 |
| --- | --- |
| 恢复前写备份失败 | `备份失败（本地存储不可用或空间不足），本机未改动，未执行恢复。`；v2 键未写入，v1 原值不变 |
| 恢复写键失败、可回滚 | `恢复失败且已回滚，本机未改动…`；v1 回到备份值，v2 键不存在 |
| 恢复回滚再次失败 | `恢复失败且回滚未完全成功，请检查本机存档…` |
| 撤销删键失败、可回滚 | `撤销失败，请检查本机存档…`；引入键与 v1 值保持撤销前状态 |
| 撤销回滚再次失败 | `撤销失败，请检查本机存档：撤销失败且回滚未完全成功，请检查本机存档` |

### 5. 身份、游客与待提交队列

六组合中登录态 session/profile 均为合成值（token `SYNTH-A5-UNDO`、编号 10098），未登录组合先验证面板无恢复入口，再经真实登录按钮进入；`nightshift-daily-player=A5-UNDO-TOURIST` 与待提交队列（含 `created_at`，避免被 `pruneQueue` 清理）在恢复、撤销、刷新后保持不变。模拟 SDK 未见 `submit_result` / `save_upload` / `claim_entry`。

## 回归

- 本地：`a5-restore-undo`、`a5-rule-isolation`、`a5-cloud-rule-isolation`、`a5-handling-baseline` 与 `steering`、`drift-link`、`light-brake`、`perfect-exit`、`neutral-steering`、`progressive-steering`、`steering-contrast`、`daily-challenge`、`account-save-ui-logic` 通过。
- 浏览器：A5 规则隔离原脚本 **168/168**（断言未改，历史报告已归档）；`cloud-save-ux` **50/50**；`cloud-save-live-verify` **42/42**（两套独立上下文、内存云、虚构账号 20000）。
- 本轮探针修正：`a5-restore-undo-browser.cjs` 的影子样本数按夜港 `L=2028` 改为 677，合成队列补 `created_at`，未登录组合改用实际可见性判断与合成身份断言；`cloud-save-ux.cjs` 的部分写入故障改为一次性（原持续故障使回滚也失败，与“失败且回滚”断言语义冲突），断言内容未改。产品代码未由本轮修改。

## 未验证项

实体手机、手机默认 Chrome、微信内核、真实硬件旋转、真实低帧手感、真实设备存储配额、多标签并发、值比较边界（恢复后改回相同值）、真实账号登录与云端写入、线上环境、v2 计时物理与写入、玩家主观操作。依赖本地 PostgreSQL 的隔离库套件未在本轮运行（环境缺少本地 `pg` 依赖）。
