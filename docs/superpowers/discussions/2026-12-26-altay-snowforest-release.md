# 世界巡回第四阶段 · 阿勒泰雪林交付、部署与线上验证

## 状态与范围

本记录接续[阿勒泰雪林浏览器验收与修复](2026-12-26-altay-snowforest-browser-acceptance.md)与[实施记录](2026-12-26-altay-snowforest-implementation.md)，完成授权后的压缩构建、提交、推送、部署与部署后精简线上验证。交付范围包括地图与场景源码、根入口 HTML、相关测试、验证证据与 `docs/superpowers` 文档；`idea.md` 仍保留在工作区未提交，`AGENTS.md` 未改动，历史证据目录保持 HEAD 状态。

- 分支：`master`；提交 **`9addb71`**（`feat: deliver Altay snowforest stage four`，31 个文件），已推送 `origin/master`（`51d883a..9addb71`）。
- 部署：复用现有 WorkBuddy 应用 `wbapp_pq3cvTrWXlXG5n1SZoB8z1`，`verified=true`，链接不变：https://overdrive-nightshift-63026.app.workbuddy.host/?sharecode=QRQW5M6N5G
- **前往「设置—数据管理—应用」中管理**
- 线上页面 HTTP 200、311,672 B、SHA-256 `9081989a164cbed60e48e8695b2e9d6bd4382f86a77adb6832e68be1e4d7b520`，与 `.deploy-overdrive/index.html` 逐字节一致。
- 部署前产物备份至 `/tmp/overdrive-stage4-release-20261226/rollback/index.pre-release.html`（309,848 B / `5c40757d…`，第三阶段发布版）。

## 源码一致性与压缩部署产物

`node tools/assemble-overdrive.cjs --check` 通过：`overdrive.html` 与 `src/overdrive` 逐字节一致，**428,863 B**，SHA-256 `9c136c0684280d81f12b0b981b074882e5f0ff2817e99a99df5db5268c6312e7`。沿用 `tests/build-deploy.cjs`（`terser@5.51.4` + `csso@5.0.5`）生成单 HTML 部署产物：

| 项目 | 压缩前（根入口） | 压缩后（部署产物） | 减少 |
| --- | ---: | ---: | ---: |
| HTML 总字节 | 428,863 B | **311,672 B** | 117,191 B（**27.3%**） |
| gzip | 150,150 B | **113,938 B** | 36,212 B（24.1%） |
| `<style>` / `game.js` / `daily.js` / `account.js` | 61,562 / 269,167 / 38,847 / 31,949 B | 57,111 / 183,638 / 26,157 / 20,392 B | — |

- 部署产物 SHA-256：**`9081989a164cbed60e48e8695b2e9d6bd4382f86a77adb6832e68be1e4d7b520`**
- 指标与回滚哈希：`docs/superpowers/evidence/altay-snowforest-stage-four/delivery-build-metrics.json`。

## 交付针对性检查

按授权仅运行交付所需针对性检查；同一根入口 `9c136c06…` 上已通过的完整浏览器验收不重复。

- `tests/deploy-artifact-check.cjs`：**20/20**（三视口、`file://` 断网、四块均实际压缩、语法/标签/id 完整、首页六图与雾岭流程正常）；历史 `map-catalog-release/deploy-smoke.json` 先备份后恢复。
- `tests/altay-stage-four-deploy-smoke.cjs`：**5/5**（压缩产物三条单程选项与阿勒泰预览、开赛 5 持续声源含半频低频层、暂停清零、继续恢复 5 源、返回仅剩 ambience、无页面异常）。首轮 4/5 为继续后固定等待短于真实 rAF 参数写入，保留 `deploy-audio-smoke-run1.*`，修正等待后通过；未放宽声源断言。
- 完整浏览器验收（同根入口，见[验收记录](2026-12-26-altay-snowforest-browser-acceptance.md)）：阿勒泰 **126/126**、`file://` 断网 **9/9**、地图目录浏览器 **144/144**（保留前八图并追加第九图）、上海 **193/193**、雾岭驾驶 **48/48**、计时入口 **279/279**、车辆内容 **40/40**、存档数据 **63/63**、非比赛 UI **351/351**、相关 Node **22/24**（两项既有失败见下）。
- `git diff --check` 与 `assemble-overdrive.cjs --check` 通过；未运行含旧上海阶段基线 `2074e49a…` 的 `tests/overdrive-assembly.cjs`，不计为通过。

## 部署后线上精简验证

新增 `tests/altay-stage-four-online-check.cjs`，证据 `docs/superpowers/evidence/altay-snowforest-stage-four/online/online-check.json`（6 张截图在 `online/shots/`）。桌面 Chrome 159.0.8154.113 headless + Playwright 1.66.0 视口模拟（**非实体手机**），覆盖竖屏 375×667、横屏 667×375、PC 1280×800 × 登录/未登录，**91/91 通过（459.6s）**：

- 线上 HTML 与压缩产物逐字节一致（311,672 B / `9081989a…`），HTTP 200。
- 六组组合均验证：首页 SDK 就绪、无横向溢出、声音开关（AudioContext `running`、默认五路增益、首页 ambience 1 buffer）、音量设置五路滑块与总音量调零/持久化、旧六图切换顺序不变。
- 三条单程入口：雾岭/上海/阿勒泰顺序正确；上海 `4.79 km`、雾岭 `4.63 km`、阿勒泰 `4.83 km` 与各自说明/按钮/预览互不串扰；上海与雾岭旧单程均可启动、暂停、返回。
- 阿勒泰启动 **5 持续声源**（4 振荡器 + 1 噪声 buffer，含半频低频层），暂停清零、继续恢复 5 源不累积、返回首页仅剩 ambience。
- 登录态使用测试账号 `10007` 界面登录并界面退出撤销临时会话（仅记录 token SHA-256 前 12 位）；只读 RPC 仅 `account_login_identity`、`save_download`、`session_revoke`，写类 RPC 0、页面异常 0；未修改真实存档/密码/成绩，未提交线上成绩。
- 首轮线上脚本失败保留在 `online-run1/`（28/40）：旧六图预期名称写错、连续切单程时 `#modes` 弹窗未先关闭导致点击被拦截；修正脚本后 91/91，未删除或放宽有效断言。

## 既有失败与未验证项（如实保留，不计为通过）

- `tests/d9-r2-daily.cjs`：DOM 夹具缺 `addEventListener`（`syncScrollHint` 触发），在 HEAD `33cf02a` 根入口复现同一错误，与阿勒泰改动无关；未修改断言、未记为通过（证据 `initial/d9-r2-daily-head.log`）。
- `tests/game-account-cloud-save.cjs`：本机缺少 `/tmp/od-pg-test/node_modules/pg`，未能运行；`submit-result-concurrency` 同样因隔离 PostgreSQL 环境缺失未计入通过。
- `tests/overdrive-assembly.cjs` 的 `EXPECTED_STAGE_ENTRY_SHA256` 仍为上海第一阶段基线 `2074e49a…`，本阶段入口为 `9c136c06…`；本轮未运行该整套，不计为通过；历史逐字节基线 `6246824e…` 不作一致结论。
- **主观听感未验证**：系统输出此前为静音，未解除静音、未改变系统音量，未外放或人工试听；实体手机、真实移动 GPU/低端机、微信内置浏览器、真实触控/软键盘/硬件旋转、实体扬声器/耳机、真实云端存档恢复与跨设备同步均未验证。
- 世界巡回赛事编排及其他新图未实施；固定无输入物理仿真完成 62.04s 全程不构成真人驾驶手感或赛事平衡验收。
