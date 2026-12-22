# A5 新旧单圈计时入口与纪录：WorkBuddy 浏览器验证

## 环境与隔离

- 计划：[A5 新旧单圈计时入口与纪录](../plans/2026-12-22-overdrive-a5-trial-entry.md)。
- 页面：本地 `overdrive.html`，SHA-256 `ec10b20e6822c0b1de24c8eccdb825cd3b0db8ca010d5f231839c84d9559274d`。
- 运行时：Node `v22.23.4`，Playwright `1.66.0`，系统 Google Chrome `159.0.8154.113`（`channel:'chrome'`）。
- 视口：竖屏 `402×776` 触控、横屏 `776×402` 触控、PC `1280×800`；每视口覆盖登录与未登录，未登录用例通过真实登录按钮进入云面板。
- 网络：离线 `game.invalid`；SDK 由内存桩模拟，所有存档为合成数据。未访问线上、未读写真实玩家数据、未触发真实成绩提交或云覆盖写入。
- 时间：2026-12-22。桌面 Chrome 模拟视口，不把它描述为手机真机实测。

## 主结果

新增 [`tests/a5-trial-entry-browser.cjs`](../../tests/a5-trial-entry-browser.cjs)，3 视口 × 登录/未登录 6 组合 **279/279 通过**。详细逐项结果见 [`evidence/a5-trial-entry/a5-trial-entry-browser-report.json`](../evidence/a5-trial-entry/a5-trial-entry-browser-report.json)，截图留档同目录。

1. **入口与纪录键**
   - 首页「单圈计时」显示“新规则 · 天气”，预览读取 `nightshift-trial-v2-<地图>[-weather-<天气>]`；点击后以 v2 进入，不读取 v1 旧影子。
   - 更多工具中的「经典规则计时」在首页可见、可点击、短屏不越界；点击后以 v1 进入并读取 `nightshift-trial-v1-<地图>[-weather-<天气>]`。
   - 两版本均完成“首次计时 → 写入对应键”和“已有纪录 → 覆盖写入”，另一版本键字节不变；结算标题分别含“新规则”“经典规则”。
   - 完整单圈采样、起终点时刻、影子、实时差距、三段时间与结算行均通过；完赛「再跑一圈」保持当前版本。

2. **规则持久与地图/天气隔离**
   - 暂停重开保持当前版本；退出后首页恢复 v2 预览，经典规则退出也回到 v2 预览。
   - 天气从自动切到晴朗、雨天，地图从夜港切到海湾，再通过地图册载入 `R1-0000001`、`R1-0000002`，首页预览与经典入口分别只读对应版本/地图/天气键，未串纪录。
   - 页面状态补充观察：首页预览由 `readRecord(2)` 读取 v2，但 `activeTrialRule` 在返回首页后仍为 1；点击正式入口时 `start()` 会显式设为对应规则。测试因此区分“首页预览键”和“当前生效规则”，避免把两者混为一谈。该行为未造成读写错误。

3. **每日、旧模式与旧存档**
   - 每日挑战经真实按钮进入后固定 v1，成绩回调包含 `mapCode/timeMs/samples`，回调不写入 v2 键；退出后首页恢复 v2 预览。
   - 旧杯赛入口仍可读取合成杯赛档；普通竞速仍使用 `nightshift-record-v1-*`；旧 PB、圈速、生涯与身份键保持可读。

4. **云快照与容量**
   - `collectSave()` 收集 v1+v2 计时键，排除账号会话、用户名、游客身份、待提交队列、备份与本地元信息。
   - 本机/云端摘要均把 v1+v2 计入“计时 N 条”；完整快照差异比较能识别 v2 键变化。
   - 真实按钮完成恢复 → 撤销 → 刷新：恢复写入云端 v1/v2 与新增 v2 键，撤销移除引入键并还原两版本原值，刷新后游戏内缓存读取撤销后的 v2 纪录；身份与游客队列不变。
   - 合成快照估算：5 个 v1 + 5 个 v2 计时键、共 10 条完整影子时，`JSON.stringify` 为 **106,442 字符 / 106,442 字节 UTF-8**（6 组合一致）。**平台容量上限未核实**：未查询 payload 上限、版本保留容量、资源点或真实跨设备同步，不能据此断言配额充足。

5. **短屏布局**
   - 横屏 `776×402` 与竖屏 `402×776` 下，更多工具展开后「经典规则计时」文字可见、按钮完整位于视口内、中心点命中测试通过，并可真实点击进入 v1。PC 同样通过。

## 旧测试预期迁移

“普通单圈入口必须是 v1”的旧预期已按计划变更；以下修改均为**迁移断言与修正夹具，未删除或放宽验收场景**，每日 v1 断言全部保留：

- `tests/a5-rule-isolation-browser.cjs`：首页/天气/地图/随机图的普通预览改为 v2，新增经典入口 v1 检查；退出后首页恢复 v2 预览；每日仍固定 v1。
- `tests/a5-v2-physics-browser.cjs`：首页预览改为 v2；暂停重开保留 v2；新增首页 v2 与经典入口 v1 两个真实按钮断言。另修正合成夹具中 v2 影子误用 v1 时间轴的问题（`time=23.456` 但末帧 `12345`），此前会导致 `validTrial` 失败。
- `tests/a0a1-supplement.cjs`、`tests/a0a1-browser-verify.cjs`、`tests/a2-browser-verify.cjs`、`tests/a3-browser-verify.cjs`、`tests/a4-browser-verify.cjs`、`tests/a4-progressive-browser-verify.cjs`：旧档种子新增有效 v2 影子；原 v1 旧影子断言改由经典入口真实按钮验证；首页新增 v2 预览断言；其余成就/杯赛/身份/旧档未被改写断言保持。
- `tests/a5-restore-undo-browser.cjs`：刷新后读取撤销值改为显式读取 v1 规则，避免把首页 v2 预览误当 v1 缓存。
- 探针新增 `previewKey` / `activeKey` 区分首页预览与当前生效规则；真实按钮、控制器、每日和写类 RPC 断言未改。

发现并修正的问题都属于测试夹具/预期，不是产品缺陷：

| 现象 | 复现 | 原因与处理 |
| --- | --- | --- |
| v2 影子 `trialBest=null` | 单独运行旧版 `a5-v2-physics-browser.cjs --one` | 夹具用 v1 的 12.345 秒时间轴配 v2 的 23.456 秒成绩，`validTrial` 拒绝；改为独立生成 v2 时间轴后通过。 |
| 首页 v2 检查读到 `rule:1` | 读取首页 `activeTrialRule` | 返回首页后该变量是 1，预览实际由 `readRecord(2)` 决定；测试改查 `previewKey` 与 v2 成绩，不修改产品逻辑。 |
| 经典入口点击超时 | 在历史脚本里直接点击 `#moreTools` | 测试场景仍处于比赛态使 `#moreTools` 隐藏；先通过真实首页返回逻辑回首页再点击，断言不变。 |

## 回归

- 新入口：`279/279`。
- A5 规则隔离浏览器（已迁移预期）：`210/210`。
- A5 v2 基础操控浏览器（已修正夹具与预期）：`168/168`。
- 历史浏览器回归（均已迁移普通入口预期并保留每日/旧档断言）：A0/A1 `233/233`、A0/A1 补充 `22/22`、A0/A1 最终验收 `32/32`、A2 `354/354`、A3 `370/370`、A4 中线 `522/522`、A4 渐进 `644/644`、A4 图标对比度 `131/131`、A5 恢复撤销 `141/141`。
- 本地回归：`a5-trial-entry`、`a5-trial-result`、`a5-rule-isolation`、`a5-v2-physics`、`a5-handling-baseline`、`a5-cloud-rule-isolation`、`a5-restore-undo`、`cloud-save-ux`、`account-save-ui-logic`、`daily-challenge`、`steering`、`drift-link`、`light-brake`、`perfect-exit`、`neutral-steering`、`progressive-steering`、`steering-contrast` 全部通过。
- 脚本语法检查通过；证据 JSON 与截图由各脚本写入对应 evidence 目录。

## 未验证

- 实体手机、手机默认浏览器、微信内置浏览器、真实硬件旋转与低帧手感。
- 真实账号、真实云端写入/跨设备恢复、多标签并发、真实每日成绩提交与排行榜。
- WorkBuddy 平台实际存档 payload 上限、版本保留容量、资源点/费用；本次仅估算合成快照体积。
- 玩家主观手感、v2 与 v1 的可感知差异、入口文案是否足够清晰。
- 线上部署产物；本轮只验证本地 `overdrive.html`，**未构建、提交、推送或部署**。
