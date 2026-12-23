# B2 雾岭下行 · 地标修复复验后提交、推送与发布记录

2026-12-23 · 承接 [地标修复复验](2026-12-23-b2-landmark-rerun.md)（B2 浏览器矩阵 268/268、29 项本地脚本、地标复验专项 9/9 全过），本轮完成提交、推送、构建、部署与线上只读核查。**平台实际 payload 上限与真实云端跨设备容量仍未核实**；实体真机、真实云端写入与玩家实际手感未验证。

## 1. 提交范围核对

工作区逐项核对，全部归属 B2 阶段，无无关用户改动、无 `.miora` 改动：

- 产品代码：`overdrive.html`（开放路线、单程比赛/结算/预览/缓冲、松林/瀑布/隧道/大坝/湖畔地标与首轮视觉修复）。
- 测试：`tests/b2-*.cjs`（8 项 B2 本地、新增 `b2-landmark-geometry.cjs`、`b2-mist-descent-browser.cjs`、`b2-landmark-online-check.cjs` 为本轮发布后新增），`tests/a5-trial-entry.cjs`、`tests/elimination-entry.cjs`（隔离夹具补充 `descentReturn` 状态变量，既有断言保留）。
- 记录：B2 实施计划、完整测试矩阵、首轮浏览器验证与交 Codex 问题清单、地标修复复验记录、`docs/superpowers/README.md` 索引。
- 证据：`docs/superpowers/evidence/b2-mist-descent/`（首轮）与 `docs/superpowers/evidence/b2-landmark-rerun/`（复验）下报告 JSON；PNG 按 `.gitignore` 仅本地保留，不提交。

提交前 `overdrive.html` SHA-256 `0d632dda120d8cb0ae1f39aa4afd4528ffc2a357dd50f8eaa296a284a47afe63`，与复验报告一致；`git diff --check` 通过。

## 2. 提交与推送

- 功能提交：`055e9dc feat: add B2 mist-descent open track with landmark fixes`（32 文件，6,915 行新增 / 42 行删除）。
- 推送：`origin/master` `5985988..055e9dc`，成功。
- 发布文档提交：见本文件同批提交（记录与 `tests/b2-landmark-online-check.cjs`、`evidence/b2-landmark-release/online-check.json`）。

## 3. 构建与部署

- 发布前基线：`HEAD=055e9dc`，工作区干净；线上旧产物 `1649f704…`（B1 版本），与 `.deploy-overdrive/index.html` 一致。
- 旧产物回退备份：`/tmp/b2-release-rollback/index.pre-b2.html`，sha256 `1649f7049a778064907a93fad1a9867514c3e2847ce44585438cbf3a9364ce63`。
- 构建脚本：`node tests/build-deploy.cjs`（保守压缩，完整保留 `<script>/<style>` 内部文本）。
- 新产物：源码 355,708 B / 产物 352,956 B / gzip 127,832 B；sha256 `158f004fb04b43fd2b76e1a078c7c8b6742f534da6d4e0eac744e94114e47252`。
- 管理页未变：`e839b3188d71e69b04bb3bff525124cb017f07ae07ec865a3a8865d406c56dbb`。
- 产物含 B2 标记 `descentStart`、`forestPreview`、`forestLandmarks`、`forestLandscape`、`openRoute==1`、`vec3(.24,.7,1.)`、`#244651`、`#38758b`、`#c46642`、`#d8c395`，并保留 `eliminationStart`、`legacyTrial`、`nightshift-trial-v2-`、`SUPPORTED_VERSION=1`。
- 部署结果：`verified=true`，`deployedAs=web-page`，分享链接不变：https://overdrive-nightshift-63026.app.workbuddy.host/?sharecode=QRQW5M6N5G

## 4. 线上只读核查

新增 `tests/b2-landmark-online-check.cjs`：真实线上 HTML（`curl` 抓取至 `/tmp/b2-online-after.html`）+ 注入只读探针 + 模拟 SDK + 合成 localStorage；**未登录、未提交成绩、未领取凭证、未覆盖真实玩家存档、未写真实云端**，写类 RPC 被拦截并计数。**11/11 通过**：

1. 线上原始 HTML 与部署产物字节一致：`raw===deploy=true`，sha256 均为 `158f004f…`。
2. 产物含 B2 地标修复与 B1/A5 既有标记（瀑布冷色水流、深色崖壁、湖面、坡屋顶、大坝塔柱均在内）。
3. 合成旧成绩（PB 55,000 ms / 圈速 27,000 ms）、生涯 31 场、杯赛 `nightshift-cup-v1-3` 正常读取；首页 v2 规则、每日 v1 规则与 v1/v2 影子键保持兼容。
4. 首页原有入口与「更多赛制」入口可见、在视口内、命中可达。
5. 赛制面板标题单行、关闭按钮 44×44 位于右上角且与标题不重叠；预览文案「雾岭森林 · 4.63 km · 约 1 分钟 / 从观测站驶向湖畔终点 / 单程穿越 / 结束后可以重试」完整，路线预览为开放式（非 `Z` 闭合）、起终点不同，开始按钮可达。
6. 真实点击「开始雾岭下行」进入单程模式：六车发车、开放路线、`mist-descent`、`L=4629`、`LAPS=1`、非计时/每日/杯赛。
7. 竖屏 402×776 面板关闭与雾岭下行开始按钮可见可达。
8. 写类 RPC 拦截计数 0，模拟 SDK 未见写类请求，页面脚本错误 0。

逐项证据：[online-check.json](../evidence/b2-landmark-release/online-check.json)。

## 5. 回退方式

- 快速回退：将 `/tmp/b2-release-rollback/index.pre-b2.html`（`1649f704…`，B1 版本）复制回 `.deploy-overdrive/index.html`，用同一目录重新发布，链接不变。
- 从 Git 重建：基于提交 `5985988`（B2 前 HEAD）的 `overdrive.html` 运行 `node tests/build-deploy.cjs`，预期产物哈希 `1649f704…`，再按第 3 步发布。
- 回退不清空存档、不重置仓库、不删除玩家数据。

## 6. 未验证事项与观察项

- **平台实际 payload 上限与真实云端跨设备容量尚未核实**，与 A5 容量核查结论一致；合成快照估算不作为平台容量通过依据。
- 实体手机、手机默认浏览器、微信内置浏览器、真实硬件旋转与低帧手感；桌面 CDP 触点与键盘不能替代真机输入。
- 真实账号、真实云端写入与跨设备恢复、真实每日成绩提交与排行榜；线上核查未登录、未写真实云端。
- 真实声音设备可听性、玩家主观手感、赛制可理解性；完整单场未用真实时钟等待。
- 竖屏瀑布可辨识窗口仍偏短（约 47%–47.8%，右缘约 30 px 蓝色窄条，49% 锚点帧已出视野）；非阻塞观察项，详见复验记录 §2.1。
- 山顶观测站在约 2% 时左侧可见、4.5% 锚点已出视野（首轮观察项，本轮未调整）。
