# A5 v2 基础操控隔离物理浏览器验证

2026-12-22（GMT+8）。记录 A5 v2 基础物理的离线浏览器验证。**v2 仅通过测试注入运行，玩家入口仍为 v1，未开放 v2 切换、未写 v2 纪录、未连接真实云端。** 计划见[实施记录](../plans/2026-12-22-overdrive-a5-v2-physics.md)。

## 结论

新增 `tests/a5-v2-physics-browser.cjs`，在离线隔离页 + 模拟 SDK + 合成存档下 **162/162 通过**（27 项断言 × 竖屏/横屏/PC × 登录/未登录 6 组合），未发现产品代码问题。v1 旧影子、PB、杯赛、生涯、身份与待提交队列在全部 v2 试验前后字节一致；未观察到 `nightshift-record-v2` 键或写类 RPC。

## 1. 验证环境

- Node v22.23.4；系统 Chrome `Google Chrome 159.0.8154.113`（Playwright `channel=chrome`）。
- 桌面模拟视口：竖屏 402×776（触控）、横屏 776×402（触控）、PC 1280×800；登录态与未登录态。
- 离线 `game.invalid` 页面 + 内存桩模拟 SDK；合成 v1/v2 影子、PB、杯赛、生涯、游客标识与待提交队列。未访问线上、未读写真实玩家存档。
- 被测页面源码 sha256 `1a5740465b08f9beb757766e2c75ad1cd3018db85df1596b98e2579dd70f8ffb`。

## 2. 操控与路面响应

同一基准车、专业难度、晴朗夜港条件下，通过测试注入 `resetRace(true, 1|2)` 与 `resetRace(false)` 对照：

| 场景 | v2 与普通竞速 | v1 对照 |
| --- | --- | --- |
| 短按起手后松手 | 横向位置 `1.8566074406021595` 完全一致 | `2.8487519024196626`，保留旧物理 |
| 短按起手后反打 | `-1.2534505119938701` 完全一致 | `0.6162809622544658` |
| 120 km/h 高速反打 | `-1.2916355739085588` 完全一致 | — |
| 偏线 +7 / -7 | `5.509856501195671` / `-8.158657380610663` 完全一致 | — |
| 晴朗冰湖路面响应 | `0.94` 与普通竞速一致 | 固定图 v1 仍为 `1` |

以上为固定物理步的位置/侧滑/转向对照，不含完整碰撞判定，不能当作碰撞距离结论。

## 3. 完整单圈、影子与差距

注入 `resetRace(true, 1|2)` 后在页面内跑完固定步单圈；为避免写入 v2 纪录，未调用 `finish()`/`timeTrialResult()`，只在内存中生成轨迹与影子数据。六组合结果一致：

| 规则 | 完赛时间 | 采样点 | 三段时间（ms） | 影子/实时差距 |
| --- | ---: | ---: | --- | --- |
| v1 | 28.484764487215845 s | 677（=L/3+1） | 10,294 / 8,879 / 9,312 | 可读，delta `-0.6776` |
| v2 | 28.52657610428294 s | 677 | 10,327 / 8,878 / 9,322 | 可读，delta `-0.6197` |

起终点 `trace[0][0]=0`、末点 `=round(time*1000)`；`validTrial()` 通过，三段和等于末点。影子/差距由内存中 150 s 的合规影子计算，仅用于验证读取路径，未保存为纪录。30/60/120 Hz 固定步一致性由本地 `a5-v2-physics` 覆盖。

## 4. 暂停、重开与入口隔离

- v2 注入赛点击 `#pause` 后 `phase=paused`、`rule=2` 且 `elapsed`/`hero.d` 冻结；点击 `#resume` 继续后仍为 `rule=2`。
- 在暂停面板点击 `#again` 重开后保持 `rule=2`、`trialKey=nightshift-trial-v2-port`；v2 注入赛的当前规则在重开时不回退。
- 回首页后真实点击 `#trial` 以 `rule=2` 进入并读取 v2 影子；更多工具中的 `#legacyTrial` 以 `rule=1` 进入并读取 v1 影子 `00:12.345`。这是 A5 新旧计时入口阶段的当前行为；该专项只验证规则隔离，不开放其他 v2 入口。
- 显式调用 `start(true, {climate:'clear', version:2})` 以及在该日赛上下文中 `resetRace(true,2)`，两次均强制 `rule=1`、`trialKey=nightshift-trial-v1-port`。
- v2 特性检查：`link/brake/exit/neutral` 四个 A1–A4 开关均为 `false`；基准车「均衡」、专业难度、能量 0、超频 0；基础漂移仍可触发（本次采样 `dir=1`、`total=52.83 m`、`angle=0.994`）；`resetRace(true,3)` 抛出未知规则错误。

## 5. 数据保护与回归

- 每组合在 v2 试验前后比较 10 个关键存档键，结果 `same=true`；`nightshift-record-v2` 键数 0。
- 模拟 SDK 未见 `submit_result`/`claim_entry`/`save_upload`；未登录组合不写 session；登录组合 session/profile 未变。
- 本地：`a5-v2-physics` 通过；`a5-rule-isolation`、`a5-cloud-rule-isolation`、`a5-handling-baseline`、`a5-restore-undo`、`steering`、`drift-link`、`light-brake`、`perfect-exit`、`neutral-steering`、`progressive-steering`、`steering-contrast`、`daily-challenge`、`account-save-ui-logic` 退出码 0；`cloud-save-ux` 50/50、`cloud-save-live-verify` 42/42。
- 浏览器回归：`a0a1-supplement` 20/20、`a0a1-browser-verify` 223/223、`a0a1-final-acceptance` 32/32、`a2` 344/344、`a3` 360/360、`a4` 512/512、渐进 634/634、对比度专项 131/131、A5 规则隔离 168/168、撤销 141/141；每日页面、分享与自动打开均通过。所有既有断言未删改、未放宽。
- `game-account-cloud-save-verify` 与 `backup-restore-dryrun` 因本地缺少 `/tmp/od-pg-test/node_modules/pg` 未能启动（与 A5 基础对照阶段同一环境限制），不是产品断言失败；真实数据库集成仍列为未验证。

## 6. 未验证项

- v2 真实玩家手感、实体手机、手机默认 Chrome、微信内核、真实硬件旋转、真实低帧。
- 玩家主观手感与公开规则说明文案；v2 成绩写入/展示与云快照链路已由 `2026-12-22-a5-trial-entry-browser-verification.md` 覆盖，服务端版本 2 仍未实现。
- 线上环境、真实账号登录/云端写入、真实玩家存档与成绩提交。
- 真实色觉/可访问性、主观操作体验；PC 固定视口下触点取消与旋转未执行。
- 完整碰撞与护栏距离结论（本轮仅固定步响应对照）。

## 7. 边界

本轮未构建、提交、推送或部署；未启用 v2 玩家入口，未写 v2 纪录，未进入下一阶段。回退仅需禁用 v2 分支、继续走 v1，不清除任何历史或未来版本数据。证据报告与截图见 `docs/superpowers/evidence/a5-v2-physics/`（PNG 按 `.gitignore` 仅本地留证）。
