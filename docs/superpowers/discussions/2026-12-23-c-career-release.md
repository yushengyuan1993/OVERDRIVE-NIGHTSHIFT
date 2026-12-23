# C 阶段双章节生涯样例 · 提交部署与线上核查

## 提交与推送

- 功能与验证提交：`a13a7c6` — `feat: add C dual-chapter career stages with browser verification`，已推送 `origin/master`（`b7d0faf..a13a7c6`）。包含 `overdrive.html`、6 项章节本地测试与 `tests/c-career-browser.cjs`、5 项既有入口夹具补充、验收矩阵、验证记录、应入库证据与索引。
- 本发布记录、线上只读核查脚本与证据随后一并提交推送。

## 构建与部署

- 构建命令：`node tests/build-deploy.cjs`。
- 部署产物：`.deploy-overdrive/index.html`，SHA-256 `50e1bd12e3433587b86084e175d6b5ebed6bc7f03e70bbc11976886657295125`（370,525 B / gzip 132,821 B，`verified=true`）。
- 分享链接不变：https://overdrive-nightshift-63026.app.workbuddy.host/?sharecode=QRQW5M6N5G
- 应用 ID `wbapp_pq3cvTrWXlXG5n1SZoB8z1`，管理页路径不变。

## 线上只读核查

`tests/c-career-online-check.cjs` **14/14 通过**（`docs/superpowers/evidence/c-career-release/online-check.json`）：

- 线上原始 HTML 与部署产物字节一致（`50e1bd12…`）；含 C 章节入口、独立存档键、进度校验/提交/结算核心、B3 续时与追击、B2 下行、B1 淘汰、A5 新旧计时标记。
- 旧成绩 / 影子键 / 杯赛 / 首页 v2 与每日 v1 兼容；无章节档时 `nightshift-chapters-v1` 为 `null`，六关稳定 ID 齐全。
- 首页原有入口与生涯、更多赛制入口可见可达；生涯「章节」标签可见可达。
- 章节页两章标题、六关目标/二星/三星/称号文案、首关与第二章首关顺序解锁正确；PC 与 402×776 竖屏下六关按钮与关闭按钮均可见可达。
- 真实点击首关「开始」：进入 `port-podium` 单圈竞速，`chapterRun={id:'port-podium',linkDone:false}`，倒计时后开跑且 HUD 正常，退出返回信息记录原难度与天气键；未来版本章节档不覆盖且提示无法读取。
- 写类云请求 0、写类 RPC 拦截 0、页面脚本错误 0。

首轮核查 3 项脚本期望与实际产品结构不符（源码中 `chapterRun` 与其他状态同声明、章节页第二章首关同样解锁、`chapterRun` 不含 `mode` 字段），已按真实结构修正脚本并重跑全过，未改动产品代码或放宽产品断言。

## 验证汇总（复述）

- 浏览器矩阵 **384/384**（含 6 视口/登录组合 × 6 关共 36 场真实按键连续驾驶全部一次通过）、本地 **47/47** 纯 Node 套件、UI **7/8**（`device-verification.cjs` 按设计提示真机不可自动化）。
- 两章六关入口、顺序解锁、目标文案、星级称号与布局滚动正常；一星至三星、重跑不降星且不重复发奖、暂停/继续/重开/退出与地图天气难度恢复通过。
- 指定 S 弯连漂、雨天无碰撞、海湾续时与追击烈风均按本局实际事件判定；普通追击 80 m 与其他自由赛制设置不变。
- 旧档、损坏/未来版本章节档、存储失败、离线游玩、模拟云收集/恢复/撤销及旧生涯/成绩/每日/锦标赛数据隔离通过；A5–B3 回归全过。
- 详见 [浏览器验收记录](2026-12-23-c-career-chapters-browser-verification.md) 与 [测试矩阵](../plans/2026-12-23-overdrive-c-career-verification-matrix.md)。

## 回退方式

- 将发布前备份 `/tmp/c-career-release-rollback/index.pre-chapters.html`（`d44f0958f26d30e18cd780b45e9052c33b289e37e21de1d1ee2c0b972c646990`，B3 检查点续时赛版本）复制回 `.deploy-overdrive/index.html` 后重新部署；或基于 `b7d0faf` 运行 `node tests/build-deploy.cjs` 重建。
- 回退不清空任何玩家存档；仅替换静态页面产物。

## 未验证项

- 平台实际 payload 上限与真实云端跨设备容量仍未核实；合成快照估算不作为平台容量通过依据。
- 实体真机、手机默认/微信内置浏览器、真实账号与云端写入、排行榜、真实低帧手感与玩家主观难度体验未验证；桌面模拟不描述为实体手机实测。
- `tests/device-verification.cjs` 声明的真机项目未执行。
