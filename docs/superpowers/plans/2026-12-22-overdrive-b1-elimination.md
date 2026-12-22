# B1 末位淘汰赛实施记录

依据 [游戏玩法交接文档 §5](2026-12-21-overdrive-gameplay-handoff.md)，本阶段只实现夜港高架离线原型，不扩展其他新赛制或地图。

## 已实现

- 首页赛制区增加「更多赛制」二级面板，说明固定地图、预计时长、胜利条件和失败可重试；原有便捷入口保留。
- 六车、五轮决胜：每轮以存活车手第 N−1 名过线为淘汰时刻；同一物理步按插值得到的过线时间排序，同刻按车手 ID 排序；保留提前跨越后续圈线的记录。
- 出局车辆保留原数组与 ID，但退出物理、AI、碰撞、尾流、超车判定、名次、小地图、音效和绘制。显示存活数、危险提示，玩家出局立即结算。
- 本局内存记录模式、地图、规则、参赛者和赛程，以及胜负、名次、结束时间、实际距离；重开重置状态。原型结算不写普通纪录、生涯奖励与里程、锦标赛积分或旧成就，不触发每日挑战回调。

## 本地验证

使用 Node.js v22.22.0，以下 20 项脚本均通过：

- `tests/elimination-{core,engine,entry,compat}.cjs`：覆盖五轮、首轮出局、冠亚军、同刻排序、插值、提前过线、出局隔离、重开和独立结算；另用真实物理连续运行一场直至结束。五轮冠亚军边界测试通过布置过线位置触发，不能当成完整操作体验验证。普通竞速、计时、每日及锦标赛按固定输入与 A5 发布源码比较，物理输出一致。
- `tests/a5-{trial-entry,trial-result,v2-physics,rule-isolation,restore-undo,cloud-rule-isolation,handling-baseline}.cjs`。
- `tests/{steering,drift-link,light-brake,perfect-exit,neutral-steering,progressive-steering,steering-contrast,daily-challenge,account-save-ui-logic}.cjs`。

默认 Node.js v14.16.1 无法运行已有测试使用的 `Array.prototype.at`，改用本机 Node.js 22 重跑；没有修改或放宽该测试断言。`tests/a5-trial-entry.cjs` 的隔离环境补充新引入的比赛状态变量，既有断言保留。

## WorkBuddy 浏览器验证

已完成，见 [B1 浏览器验证记录](../discussions/2026-12-22-b1-elimination-browser-verification.md)。桌面 Chrome 模拟竖屏、横屏及 PC，覆盖登录/未登录，使用隔离合成存档与模拟 SDK；6 组合 246/252 通过。6 项失败为同一产品布局问题：`#modesClose` 被拉成整行、标题“更多赛制”折成两行，已交 Codex。入口、五轮、名次、出局隔离、暂停/继续、重开、返回、切后台、输入释放以及既有玩法与数据隔离均通过。模拟结果不作为实体手机实测；预计时长和玩家实际操作体验仍需玩家体验核验。

此阶段未构建、提交、推送或部署。平台云存档实际容量上限仍未核实，延续此前用户接受的边界。

## 浏览器验证后的布局修复

WorkBuddy 首轮验证 246/252，六项失败均为赛制面板关闭按钮继承通用按钮宽度、挤压标题。已仅为该按钮设置固定 44 px 的尺寸和 flex 基准，清除通用上边距；并将 `#modes` 加入短屏可滚动 dialog 列表。不影响其他弹窗。原始结果和几何证据见[首轮浏览器验证记录](../discussions/2026-12-22-b1-elimination-browser-verification.md)。

**修复后复验已完成**：见[布局修复复验记录](../discussions/2026-12-22-b1-elimination-browser-rerun.md)。三种视口 × 登录/未登录 6 组合、276/276 全部通过；标题单行、关闭按钮 44×44 位于右上角，移动端 CDP 真实触点命中关闭与开始按钮。首轮报告与失败截图独立保留，未改写为通过。

**发布已完成**：见[发布记录](../discussions/2026-12-22-b1-elimination-release.md)。提交 `a35149c` 并推送，产物 `1649f704…` 部署，线上只读核查 11/11 通过。平台实际 payload 上限与真实云端跨设备容量、实体真机与玩家手感仍未验证。
