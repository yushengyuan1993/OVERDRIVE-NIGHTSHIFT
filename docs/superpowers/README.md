# 超限环线 · NIGHTSHIFT 讨论记录

**核心目标是让手机玩家用四个按键完成一场有变化的比赛。** 自动加速，方向键兼顾转向和漂移，氮气键兼顾起步和超频。地图、车辆、赛制和天气带来变化。适配顺序为微信内置浏览器、iPhone Safari、安卓浏览器。

## 讨论索引

按主题归档，日期对应主要讨论阶段。首批记录回顾截至 2026 年 12 月 16 日的讨论，并对照了 [游戏源码](../../overdrive.html)。同一主题有后续变更时，以最新确认的决定为准。

| 日期 | 讨论纪要 | 关键决定 |
| --- | --- | --- |
| 2026-12-17 | [WorkBuddy 托管云服务能力对比](discussions/2026-12-17-workbuddy-capability-comparison.md) | 记录 PG 17.11、当前角色权限、平台工具约束与自管服务器对比；直连导出及部分平台能力待验证。 |
| 2026-12-17 | [每日挑战与排行榜代码审查和优化建议](discussions/2026-12-17-overdrive-server-review.md) | 客户端 #1–#4/#8/#9/#11 已实施并发布，服务端加固 RPC 已部署。13:45 修复 `submit_result` 相同提交并发误报 `TOKEN_CONSUMED` 的窗口：隔离 PostgreSQL 真实并发修复前 4/6、修复后 6/6；13:5x 已部署云端并只读核对（复查分支 2→3、owner/ACL/DEFINER/config 不变）+ 受控回归通过，代码未提交未推送。本地客户端已修复挑战退出、补交提示和入口布局问题，新增赛道预览及离线页面回归，尚未发布此轮页面修改。 |
| 2026-12-17 | [配套服务端与新会话交接](discussions/2026-12-17-overdrive-server.md) | 首期为每日单圈挑战与公开排行榜、离线优先；技术底座定为 WorkBuddy 托管云服务，不再自建服务器。 |
| 2026-12-16 | [赛车展示、驾驶视野和赛道环境](discussions/2026-12-16-overdrive-visuals.md) | 竖屏按车型取景，减轻按键遮挡与冰面高光，六种主题的新增地标同步用于随机赛道。 |
| 2026-12-16 | [横屏、触控、声音和动态画幅](discussions/2026-12-16-overdrive-mobile.md) | 已核对微信和 Chrome 截图。竞速模式已缩短松手余移与反打时间，单圈计时保留原操控。新手感待真机复测。 |
| 2026-12-15 | [比赛时长、车库、生涯和随机赛道](discussions/2026-12-15-overdrive-racing.md) | 标准赛目标 2–3 分钟，保留短局。六种路面轻微影响操控，随机赛道可用地图码复现。 |
| 2026-12-14 | [移动驾驶、漂移和天气](discussions/2026-12-14-overdrive-driving.md) | 保留简单操作，扩充六条固定赛道。竞速允许天气演变，计时按天气保存影子。 |

## 设计与实施

- [每日挑战发布前核对与验收方案](plans/2026-12-17-daily-challenge-release-readiness.md) 交接 WorkBuddy 核对云端版本、资格与并发、离线回归，以及准备发布材料；11:29 完成三列版本核对、三处缺陷修复与隔离/无头回归；11:40 获授权「依次执行」后完成云端 `submit_result` 并发校验部署（回滚脚本 `database/rollback/submit_result_20261217_pre_concurrency.sql`）与客户端重新发布（线上哈希 `9a74c8e5…`）。13:45 在隔离 PostgreSQL 完成真实并发测试（`tests/submit-result-concurrency.cjs`，修复前 4/6、修复后 6/6），13:5x 经授权部署云端锁后幂等复查并只读核对通过（回滚基线 `database/rollback/submit_result_20261217_cloud_baseline_before_lock_recheck.sql`）；14:0x 代码已提交并推送 `origin/master`。14:1x 全局安装 Playwright 完成浏览器真实测试（方案 1 `tests/daily-page.cjs` 通过、方案 2 线上链接无头截图核对），借线上核对发现线上仍是旧版部署副本（源码已到 `799f749` 但未重新压缩），经用户选择重新压缩部署最新源码：线上新哈希 `ea0e76b1…`（回滚基线 `9a74c8e5…`），无头复核标题单行/赛道卡片/榜单/交互全部通过。真机三浏览器仍受阻/未做。见 [审查记录「浏览器真实测试与线上版本错位修复」](discussions/2026-12-17-overdrive-server-review.md)。
- [配套服务端设计](specs/2026-12-17-overdrive-server-design.md) 当前采用路线：每日挑战与排行榜的产品范围不变，技术底座为已启用的 WorkBuddy 托管云服务（PostgreSQL RPC + 云 SDK）。
- [服务端详细设计与迁移开发方案](specs/2026-12-17-overdrive-server-migration.md) 把现状完整迁往自建云服务器的自包含手册：现状数据模型/RPC/客户端契约、REST 映射、适配层替换、导出导入、部署与验收；迁移目标未实施。
- [每日挑战服务端实施计划](plans/2026-12-17-overdrive-server.md) 云服务路线的 RPC、离线接入、客户端适配和验证工作。
- 更早的自建 Fastify/PostgreSQL 路线仅在设计的方案比较中留作可迁移参照，不再单独成文。
- [移动端沉浸模式与声音设计](specs/2026-12-16-overdrive-immersive-design.md) 记录截图推算、方案选择、交互细节和验收场景。
- [沉浸模式实施计划与复核记录](plans/2026-12-16-overdrive-immersive.md) 记录触控、驾驶视野和声音的实施结果。
- 上述两份文档形成后，又确认了超宽屏渐变留黑。阈值、取舍和测试结果见 [移动端讨论纪要](discussions/2026-12-16-overdrive-mobile.md)。

## 后续如何记录

1. 讨论纪要放在 `discussions/YYYY-MM-DD-overdrive-主题.md`。同日同主题追加，跨日出现重要变化时新建记录并链接上一次决定。把新条目放到索引顶部。
2. 每次简要写明玩家遇到的问题、比较过的方案、决定及理由、当前进度和待验证项。尚未采纳的想法标为「待讨论」，有改动时再补实现和验证结果。
3. 需要详细设计或实施计划时，分别存入 `specs/` 和 `plans/`，在纪要中用相对路径关联。保留原方案的历史背景，避免把临时文件路径当作长期资料。
