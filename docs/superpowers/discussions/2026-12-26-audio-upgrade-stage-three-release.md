# 第三阶段：音效优化交付、压缩构建与线上验证

## 状态与范围

本记录接续[第三阶段音效优化浏览器验收](2026-12-26-audio-upgrade-stage-three-browser-acceptance.md)与[第三阶段实现记录](2026-12-25-audio-upgrade-stage-three-implementation.md)，完成用户授权后的构建、提交、推送、部署与部署后精简线上验证。交付内容仅包括第三阶段音效优化相关源码、测试、文档与应入库证据；`idea.md` 仍保留在工作区未提交，`AGENTS.md` 未改动，历史证据目录保持 HEAD 状态。

- 分支：`master`；提交 **`4ece089`**（`feat: deliver audio upgrade stage three`，40 个文件），已推送 `origin/master`（`33cf02a..4ece089`）。
- 部署：复用现有 WorkBuddy 应用 `wbapp_pq3cvTrWXlXG5n1SZoB8z1`，`verified=true`，链接不变：https://overdrive-nightshift-63026.app.workbuddy.host/?sharecode=QRQW5M6N5G
- **前往「设置—数据管理—应用」中管理**
- 线上页面 HTTP 200、309,848 B、SHA-256 `5c40757d08b3d174713dd9874cc6b04f57afed9dd47694637c992e3330e1816b`，与 `.deploy-overdrive/index.html` 逐字节一致。
- 部署前产物备份至 `/tmp/overdrive-stage3-release-20261226/rollback/index.pre-release.html`（309,404 B / `a2a32d15…`，即第一、二阶段发布版）。

## 源码一致性与压缩部署产物

`node tools/assemble-overdrive.cjs --check` 通过：`overdrive.html` 与 `src/overdrive` 逐字节一致，**426,228 B**，SHA-256 `63e722d51c79a6c5ac585e921084c47eb01f5c17559f8fda6f1e0370627e9cad`。以该源码为基准，沿用 `tests/build-deploy.cjs`（`terser@5.51.4` + `csso@5.0.5`）生成 `.deploy-overdrive/index.html`：

| 项目 | 压缩前（根入口） | 压缩后（部署产物） | 减少 |
| --- | ---: | ---: | ---: |
| HTML 总字节 | 426,228 B | **309,848 B** | 116,380 B（**27.3%**） |
| gzip | 149,176 B | **113,218 B** | 35,958 B（24.1%） |
| `<style>` / `game.js` / `daily.js` / `account.js` | 61,562 / 266,599 / 38,847 / 31,949 B | 57,111 / 181,881 / 26,157 / 20,392 B | — |

- 部署产物 SHA-256：**`5c40757d08b3d174713dd9874cc6b04f57afed9dd47694637c992e3330e1816b`**
- 压缩前后指标、分块大小与回滚哈希：`docs/superpowers/evidence/audio-upgrade-stage-three/delivery-build-metrics.json`
- 依据仓库既有约定，仅 JSON 机器结果入库；截图 PNG、录制 WAV 与日志为本地证据（`.gitignore` 增补 `docs/superpowers/evidence/**/*.wav`，与 PNG 规则一致），28 段 WAV 仍保存在 `docs/superpowers/evidence/audio-upgrade-stage-three/audio-capture/` 供人工复听。

## 必要检查与回归

- **部署产物离线冒烟** `tests/deploy-artifact-check.cjs`：**20/20**（三视口、`file://` 断网、四块均实际压缩、语法/标签/id 完整、首页六图与雾岭下行流程正常）；历史 `map-catalog-release/deploy-smoke.json` 先备份后恢复，本轮结果另存 `delivery/deploy-smoke.json`。
- **压缩产物音频冒烟** `tests/audio-stage-three-deploy-smoke.cjs`：**7/7**（首页默认五路增益与 ambience 1 buffer；上海滨江 5 持续源含半频低频层与江风；暂停清零；继续恢复 5 源不累积；雾岭 5 源且无江风/回声残留；退出仅剩 ambience；无页面异常）。证据：`delivery/deploy-audio-smoke.json`。
- **Node 回归**：23 项音效/上海/车辆/地图/存档/计时相关测试全部退出码 0（见 `delivery/node-regressions.json`）。
- **完整组装测试** `tests/overdrive-assembly.cjs`：本次获得构建授权后完整运行 **27/29 通过、2 项失败**。失败项均为 `EXPECTED_STAGE_ENTRY_SHA256` 仍为上海第一阶段入口基线 `2074e49a…` 的旧逐字节断言；本阶段实际入口为 `63e722d5…`，拆分前历史基线为 `6246824e…`。按约定未修改常量、未将旧基线改记为通过；其余 27 项含 `build-deploy.prepareDeploy` 只读预检（与本次产物 `309848 B / 113218 B / 5c40757d…` 一致）均通过。
- **本阶段浏览器验收**（与当前根入口 `63e722d5…` 逐字节一致，详见[浏览器验收记录](2026-12-26-audio-upgrade-stage-three-browser-acceptance.md)）：混音/生命周期 **222/222**、八车/操作/旧版对照 **88/88**、八图环境声 **59/59**、真实浏览器音频录制 **38/38**（28 段 WAV）、上海原验收更新断言后 **193/193**；浏览器回归车辆内容 **40/40**、存档数据 **63/63**、地图目录 **138/138**、单圈计时入口 **279/279**；`tests/overdrive-assembly.cjs` 之外的 `assemble-overdrive.cjs --check` 与 `git diff --check` 通过。
- 历史失败证据（旧 `<=4` 断言 187/188、lifecycle 12/24、144/150、216/222、vehicles 84/88、environments 55/59、capture 首轮等）保留在 `docs/superpowers/evidence/audio-upgrade-stage-three/`，未删除或放宽有效断言。

## 部署后线上精简验证

新增 `tests/audio-stage-three-online-check.cjs`，证据 `docs/superpowers/evidence/audio-upgrade-stage-three/online/online-check.json`（24 张截图在 `online/shots/`）。环境为桌面 Chrome 159.0.8154.113 headless + Playwright 1.66.0 视口模拟（**非实体手机**），覆盖竖屏 375×667、横屏 667×375、PC 1280×800 × 登录/未登录，**91/91 通过（536.3s）**：

- 线上 HTML 与压缩产物逐字节一致（309,848 B / `5c40757d…`），HTTP 200。
- 六组组合均验证：首页 SDK 就绪、无横向溢出、声音入口可达；真实手势开启声音后 AudioContext `running`、默认五路增益 `master .576 / music .4 / motor .8 / world .6 / ui .6`、首页 1 个 ambience buffer。
- 音量设置弹窗：五路滑块标签/值/百分比/可访问名称、按钮 ≥44px、不溢出；总音量调零仅清零 master 并写入 `nightshift-mix-v1`，恢复默认后通道与设置恢复。
- 普通开赛、暂停、继续：开赛 5 持续声源（4 振荡器 + 1 噪声 buffer，含半频低频层与机身低通）；暂停声源清零且 `startedTotal===stoppedTotal`；继续恢复 5 源且不累积；退出返回首页仅剩 ambience。
- 上海入口：5 持续声源、滨江江风生效、暂停清零；雾岭入口：5 持续声源、无上海江风/回声残留；退出仅剩 ambience。
- 登录态使用测试账号 `10007` 界面登录并界面退出撤销临时会话（仅记录 token SHA-256 前 12 位）；只读 RPC 仅 `account_login_identity`、`save_download`、`session_revoke`（退出临时会话），写类 RPC 0、页面异常 0；未修改真实存档/密码/成绩，未提交线上成绩。

首轮与次轮线上脚本失败证据保留于 `online-run1/`（69/74）和 `online-run2/`（89/91）：首轮为登录态初始标签预期误写（UI 登录前本应显示“账号”）与 PC 软件渲染倒计时帧慢导致 20s 超时；次轮为 PC 继续后 450ms 固定等待短于一帧 `synth.update` 参数写入。修正为等待真实 rAF 参数生效（不删/放宽声源断言）后 91/91。

## 未验证项

- **主观听感未验证**：系统输出此前只读核对为静音（`output muted:true`、音量 25），本轮未解除静音、未改变系统音量，未外放或人工试听。浏览器真实录制与客观指标（无削波、半频低频能量提升等）不等于听感通过；28 段 48 kHz WAV 留存供人工复听。
- 实体手机、真实移动 GPU/低端机、微信内置浏览器、真实触控/软键盘/硬件旋转、实体扬声器/耳机、真实云端存档恢复与跨设备同步均未验证。
- `submit-result-concurrency` 因隔离 PostgreSQL 环境缺失仍不计为通过；`tests/overdrive-assembly.cjs` 两项旧上海阶段基线断言失败如上，不计为通过。
