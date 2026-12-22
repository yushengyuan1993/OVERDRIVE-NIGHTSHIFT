# A4 渐进转向独立阶段发布记录

2026-12-22（GMT+8）。记录 A4 渐进转向作为独立阶段的提交、推送、部署与线上只读核对。**按用户要求一并提交本次修改的 `NIGHTSHIFT.miora`，其他文件逐项核对归属、未带入无关改动；未进入 A5。** 实现见[实施与本地修复记录](../plans/2026-12-22-overdrive-a4-progressive-steering.md)，首轮 618/634 见[首轮验证记录](2026-12-22-a4-progressive-steering-browser-verification.md)，修复复验 634/634 与 131/131 见[复验记录](2026-12-22-a4-progressive-steering-contrast-rerun.md)。

## 1. 提交与推送

| 项 | 值 |
| --- | --- |
| 功能提交 | `f2bf35a` — `feat: add A4 progressive steering with contrast fix and browser verification` |
| 推送 | `origin/master` `0054820..f2bf35a`，推送后 `HEAD == origin/master` |
| 分支 | `master` |
| 提交文件数 | 17（逐项 `git add` 路径限定 + `git commit --only`，未用 `git add .`，未重置仓库） |

提交文件清单：

- 产品代码：`overdrive.html`（`steeringStrength()`、渐进舵量、43%/55% 图标切换与方向按钮禁用过渡，36+/7-）。
- 按用户要求一并提交：`NIGHTSHIFT.miora`（本次工作区修改版 5,226 B，覆盖 A4 中线停舵发布时的 4,387 B）。
- 测试：`tests/progressive-steering.cjs`、`tests/steering-contrast.cjs`、`tests/a4-progressive-browser-verify.cjs`、`tests/a4-steering-contrast-browser.cjs`（新增）；`tests/a0a1-final-acceptance.cjs`、`tests/a4-browser-verify.cjs`（仅 CDP `touchMove → pointermove` 同步等待，断言未改）。
- 文档：A4 渐进转向计划、首轮与复验记录、`docs/superpowers/README.md`、`.workbuddy/memory/2026-12-22.md`。
- 证据报告：`docs/superpowers/evidence/a4-progressive-steering/` 下四份 JSON（首轮 618/634、复验 634/634、主报告、专项对比度 131/131）；截图 PNG 按 `.gitignore` 仅本地留证、未入库。

归属核对：本轮工作区差异全部属于 A4 渐进转向及其验证/记录，暂存区发布前为空；未带入其他无关文件。发布前回归重跑改写的 `a0a1-final-acceptance-report.json`、`a2-browser-report.json`、`a3-browser-report.json`、`a4-browser-report.json` 已恢复为提交版本，未混入本次提交。

## 2. 发布前核对与回归

Node v22.23.4；浏览器脚本为 Playwright + 系统 Chrome 159.0.8154.113（`channel=chrome`，桌面模拟视口），离线隔离页 + 内存桩模拟 SDK，不访问线上成绩或真实玩家数据。

| 测试 | 结果 |
| --- | --- |
| `steering-contrast` / `progressive-steering` / `neutral-steering` / `steering` / `drift-link` / `light-brake` / `perfect-exit` / `daily-challenge` / `daily-page` | 全部退出码 0；`steering-contrast` 报告 0～100% 最低 4.581:1（42.90%） |
| `a0a1-supplement` | 20/20 |
| `a0a1-browser-verify` | 223/223 |
| `a0a1-final-acceptance` | 32/32 |
| `a2-browser-verify` | 344/344 |
| `a3-browser-verify` | 360/360 |
| `a4-browser-verify` | 512/512 |
| `a4-progressive-browser-verify` | 634/634 |
| `a4-steering-contrast-browser` | 131/131，实渲染最低 4.58:1 |

回归中首次出现 `a0a1-final-acceptance` 28/32、`a4-browser-verify` 27 项失败，逐项定位为 CDP `touchMove → pointermove` 投递延迟导致探针读取过早（与复验阶段同类竞态），并非产品缺陷；仅在这两个脚本的触摸输入辅助函数加入 30 ms 同步等待后全绿，原有断言和阈值未删改。无阻止发布的产品问题。

## 3. 构建与部署

| 项 | 值 |
| --- | --- |
| 构建脚本 | `node tests/build-deploy.cjs`（保守压缩，完整保留 `<script>/<style>` 内部文本） |
| 源码字节 | 336,972 B |
| 产物字节 | 334,286 B；gzip 121,779 B |
| 产物 sha256 | `0086fb778c56913eee4e8aaa39ee145cb8ac1098795c68e850bf080e2bc3e5d4` |
| 产物标识 | `steeringStrength`×3、`--steer-ink`×2、`--steer-level`×2、`transition:none`×1、`steeringPointers`×8；`exitReady`×2、`brakeEnabled`×6、`linkEnabled`×3、`morePanel`×11 |
| 管理页 | `account-admin.html` 未变，sha256 `e839b318…` |
| 部署结果 | `verified=true`；分享链接不变：`https://overdrive-nightshift-63026.app.workbuddy.host/?sharecode=QRQW5M6N5G` |
| 应用管理 | 设置—数据管理—应用 |

发布前线上为 A4 中线停舵版本（产物 `94bc2c71…`）；已备份至 `/tmp/a4-progressive-rollback/index.pre-a4-progressive.html`（sha256 `94bc2c71…`）作为回退材料。

## 4. 部署后线上核对

只读验证，使用完整分享码链接；拦截写类 RPC（`submit_result`/`claim_entry`/`save_upload`/`save_download`/`recovery_reset`/`account_set_password`），`blocked-write-rpc=0`，只观察到只读 `current_challenge`、`my_rank`；未提交成绩、未覆盖存档、未领取凭证、未读写账号 10007，页面脚本错误 0。

| 检查项 | 结果 |
| --- | --- |
| 线上 HTTP | 200 |
| 线上原始 HTML 字节数 | 334,286 B |
| 线上原始 HTML sha256 | `0086fb77…`，与产物 **完全一致**（`raw===deploy=true`） |
| A4 渐进/A4 停舵/A3/A2/A1 标识 | `steeringStrength`/`--steer-ink`/`--steer-level`/`transition:none`、`steeringPointers`、`exitReady`/`brakeEnabled`/`linkEnabled`/`morePanel` 均在线上源码中 |
| 首页入口（竖屏 402×776） | 按元素 ID 只读核对：`#start`、`#trial`、`#dailyButton`、`#cupButton`、`#accountButton`、`#careerButton`、`#garageButton`、`#moreTools`、`#difficulty` 均可见；难度显示「难度 · 专业」 |
| 每日挑战面板 | 只读打开，显示「晴朗 · 单圈计时 · 取今日最快圈」；未点开始、未提交 |
| 比赛态触控键 | 点击「开始比赛」后 `#touch` 与左/右/刹车/氮气四键均可见，刹车键显示「刹车」；未实际驾驶、完赛或提交 |

字节级一致是版本一致性主证据；入口与面板是只读页面检查，**未**在线上实际驾驶、滑回中线、完赛或提交成绩。渐进行为证据来自离线隔离页 634/634 与专项 131/131 验证。

## 5. 未验证项

与[复验记录](2026-12-22-a4-progressive-steering-contrast-rerun.md)一致，桌面 Chrome 模拟的结论不描述为实体设备实测：

- 实体手机、手机默认 Chrome、微信内置浏览器、真实硬件旋转、真实设备低帧手感。
- 玩家主观手感、渐进幅度是否顺手、25%/40%/43%/50% 高亮主观辨识度与舒适度。
- 真实色觉障碍用户可读性、真实声音可听性。
- 真实账号登录、真实云端跨设备端到端与真实成绩提交；线上核对未覆盖真实登录态完赛。
- PC 固定视口（1280×800）下触点取消、渐进与旋转未执行（PC 无触控输入）。

## 6. 回退方式

1. **快速回退到发布前版本**：将备份 `/tmp/a4-progressive-rollback/index.pre-a4-progressive.html`（sha256 `94bc2c71…`，即 A4 中线停舵版本）放回 `.deploy-overdrive/index.html`，用同一目录重新发布（覆盖式，链接不变），核对线上哈希回到 `94bc2c71…`。长期回退应从 Git 重建：基于提交 `f2bf35a^`（`0054820`）的 `overdrive.html` 运行 `node tests/build-deploy.cjs`，产物哈希应为 `94bc2c71…`。
2. **代码层回退**：A4 渐进转向改动集中在 `overdrive.html` 的 `steeringStrength()`、指针 `analog`/`strength` 状态、`human()` 物理舵量，`pointermove` 高亮与 `update()` 中 `--steer-level`/`--steer-ink` 同步及 `#touch #steering button` 的 `transition:none`。仅撤销本次渐进改动，保留 A1/A2/A3/A4 中线停舵规则；**不清空存档、不重置仓库、不删除玩家数据**。
3. 回退后重跑 `steering-contrast`、`progressive-steering`、`neutral-steering`、`steering`、`light-brake`、`perfect-exit`、`drift-link`、`daily-challenge` 确认旧规则通过。
4. 本次提交 `f2bf35a` 及其父提交均在 `origin/master`；其中 `NIGHTSHIFT.miora` 为按用户要求一并提交，回退时按需处理，不对玩家数据做任何破坏性操作。

## 7. 边界

- 未进入 A5；未操作生产数据库、未执行迁移、未修改账号或云存档数据、未读写测试账号 10007。
- 未提交真实成绩、未领取真实线上参赛凭证、未覆盖任何玩家存档。
