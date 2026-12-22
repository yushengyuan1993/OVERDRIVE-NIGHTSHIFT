# B1 末位淘汰赛 · 提交、推送与发布记录

2026-12-22 · 承接 [布局修复复验](2026-12-22-b1-elimination-browser-rerun.md) 276/276 全通过，本轮完成提交、推送、构建与部署。**平台实际 payload 上限与真实云端跨设备容量尚未核实**；实体真机、真实云端写入与玩家实际手感未验证。

## 1. 提交范围核对

提交前工作区逐项核对，全部归属 B1 阶段，无无关文件、无 `.miora` 改动：

- 产品代码：`overdrive.html`（B1 淘汰赛实现 + `#modesClose` 44px 布局修复 + `#modes` 短屏滚动）。
- 测试：`tests/elimination-{core,engine,entry,compat}.cjs`、`tests/b1-elimination-browser.cjs`、`tests/a5-trial-entry.cjs`（隔离环境补充 `elimination` 状态变量，既有断言保留）。
- 记录：B1 实施记录、首轮浏览器验证、布局修复复验、`docs/superpowers/README.md` 索引。
- 证据：`docs/superpowers/evidence/b1-elimination/` 下 6 份报告 JSON（首轮 246/252、夹具失败、阈值校准失败、复验 276/276）。
- 截图 PNG 按项目既有 `.gitignore`（`docs/superpowers/evidence/**/*.png`）仅作本地证据，不提交；report.json 跟踪，符合既有流程。

提交前文件哈希与复验时一致：`overdrive.html` `c04211e9…`、复验报告 `5eb351ff…`，无需补充验证。截图与证据目录未再变化。

## 2. 提交与推送

- 功能提交：`a35149c feat: add B1 elimination race with classic modes preserved`（16 文件，4,862 行新增 / 30 行删除）。
- 推送：`origin/master` `bfb0662..a35149c`，成功。
- HEAD/origin：`a35149c`。

## 3. 发布前回归

复验有效并作为发布依据：

- B1 浏览器复验矩阵：3 视口（竖屏 402×776、横屏 776×402、PC 1280×800）× 登录/未登录 6 组合 × 46 项 = **276/276 全通过**。
- 相关 31 项脚本全部通过：B1 本地 4 项、A5 本地 7 项、操控/每日/云 12 项、浏览器 8 项（A5 入口 279/279、规则 210/210、v2 物理 168/168、撤销 141/141；A0/A1 233/233、A2 354/354、A3 370/370、A4 522/522、A4 渐进 644/644、对比度 131/131，最低 4.58:1）。
- `node --check` 与 `git diff --check` 通过；回归脚本重写的既有证据报告时间戳已恢复为已提交版本。

## 4. 构建与部署

- 发布前基线：`HEAD=a35149c`，工作区干净（提交后）；线上旧产物 `d8977417…`，与 `.deploy-overdrive/index.html` 一致。
- 旧产物回退备份：`/tmp/b1-release-rollback/index.pre-b1.html`，sha256 `d89774176ea2ccb2606a9eb2020571dd2670b929e288c2241204565945d45801`。
- 新产物：源码 348,000 B / 产物 345,268 B / gzip 125,235 B；sha256 `1649f7049a778064907a93fad1a9867514c3e2847ce44585438cbf3a9364ce63`。
- 管理页未变：`e839b318…`。
- 产物含 B1 入口标记：`moreModes`、`modesClose`、`eliminationStart`、`createElimination`，并保留 `legacyTrial`、`nightshift-trial-v2-`、`SUPPORTED_VERSION=1`。
- 部署结果：`verified=true`，`deployedAs=web-page`，分享链接不变：https://overdrive-nightshift-63026.app.workbuddy.host/?sharecode=QRQW5M6N5G

## 5. 线上只读核对

新增 `tests/b1-elimination-online-check.cjs`：真实线上 HTML + 注入只读探针 + 模拟 SDK + 合成 localStorage；**未登录、未提交成绩、未领取凭证、未覆盖真实玩家存档、未写真实云端**，写类 RPC 被拦截并计数。**11/11 通过**：

1. 线上原始 HTML 与部署产物字节一致：`raw===deploy=true`，sha256 均为 `1649f704…`。
2. 产物含 B1 与既有入口标记；`#modesClose` 44px 修复已生效。
3. 合成旧成绩（PB 55,000 ms / 圈速 27,000 ms）、生涯 31 场、杯赛 `nightshift-cup-v1-3` 正常读取；首页 v2 规则、每日 v1 规则与 v1/v2 影子键保持兼容。
4. 首页原有入口与「更多赛制」入口可见、在视口内、命中可达。
5. 赛制面板标题单行、关闭按钮 44×44 位于右上角且与标题不重叠；预览文案（夜港高架、约 2–3 分钟、胜利条件、失败可重试）完整，开始按钮可达。
6. 真实点击「开始淘汰赛」进入淘汰赛：六车发车、存活 6、第 1/5 轮、固定夜港、非计时/每日/杯赛。
7. 写类 RPC 拦截计数 0，模拟 SDK 未见写类请求，页面脚本错误 0。

逐项证据：[online-check.json](../evidence/b1-elimination-release/online-check.json)。

## 6. 回退方式

- 将 `/tmp/b1-release-rollback/index.pre-b1.html`（`d8977417…`）复制回 `.deploy-overdrive/index.html`，用同一目录重新发布，链接不变。
- 或基于 `bfb0662` 源码重建，预期产物哈希 `d8977417…`（A5 上一版）。
- 回退不清空存档、不重置仓库、不删除玩家数据。

## 7. 未验证事项

- 平台实际 payload 上限与真实云端跨设备容量**尚未核实**，与 A5 容量核查结论一致；合成快照估算不作为平台容量通过依据。
- 实体手机、手机默认浏览器、微信内置浏览器、真实硬件旋转与低帧手感；桌面 CDP 触点与键盘不能替代真机输入。
- 真实账号、真实云端写入与跨设备恢复、真实每日成绩提交与排行榜；本次线上核查未登录、未写真实云端。
- 真实声音设备可听性、玩家主观手感、赛制可理解性、2–3 分钟真实游玩时长；完整单场未用真实时钟等待。
- 暂不进入下一阶段。
