# 云 SDK 延迟加载恢复 · 浏览器验证

时间：2026-12-25 10:09 – 10:24（GMT+8）。
状态：**桌面 Chrome 视口模拟验收 107/107 通过；未发现需修改产品代码的问题，本轮未修改 `overdrive.html`；定向相关回归通过。** 当时未执行真实云端验证、构建、提交、推送、部署或线上数据写入；后续已提交 `6f8535c`、构建部署并完成精简线上验证 28/28，见[发布记录](2026-12-25-cloud-sdk-late-load-release.md)。

依据：[云 SDK 延迟加载恢复实现记录](2026-12-25-cloud-sdk-late-load-fix.md)。

## 0. 版本与实际环境

- 源码：`overdrive.html` SHA-256 `692ad1a5e5e925aafef283605b19d66a20a03ef802b693a52ccd16fc1a476607`（验证前后未变，为当前工作区修复版本）。
- 测试：
  - `tests/cloud-sdk-late-load-browser.cjs` SHA-256 `4bed7195fca044162728e052b442080bda6a7f76bd03654519eb19188ebce2fa`（本轮新增浏览器验收，107 项）。
  - `tests/cloud-sdk-late-load.cjs` SHA-256 `ae2530f9c7f61dabe21f27ad00cc5f011df2ac4a9e803bd17fe2bc49694e4d5e`。
  - `tests/cloud-sdk-integration.cjs` SHA-256 `83bf8ad90fb71f4e02b33a52058bb0d6fbc2c8d0d5f9ed5625c7db7591fc35ed`。
- 环境：Playwright 1.66.0 + 桌面 Chrome `159.0.8154.113`（`channel=chrome`, headless）；视口覆盖竖屏 `402×776`、横屏 `776×402`（`hasTouch/isMobile` 触控模拟）、PC `1280×800`，每种视口分别覆盖登录与未登录。**桌面 Chrome 视口模拟，不是实体手机实测。**
- 隔离方式：页面 URL 为 `https://game.invalid/?sharecode=QRQW5M6N5G`，路由返回本地当前 `overdrive.html`；`cdn.jsdelivr.net` 请求由受控内存 SDK 脚本响应（可设置延迟 12 秒或直接失败）；页面内所有 `rpc`/REST 均在内存模拟，**未连接真实云端、真实 CDN、真实数据库或生产页面**。
- 测试账号：`10007` / `H6FBx8` 仅由受控 SDK 校验（模拟登录返回合成 token）；未访问、登录或修改真实账号 10007，也未修改任何真实存档、密码或其他数据。其余会话场景使用页面注入的合成会话/资料与本机合成存档键。
- 视口布局判定：检查文档/弹窗横向溢出、弹窗在视口内、关键按钮滚动后在视口内且 `elementFromPoint` 可命中，并按视口使用点击或触控 `tap` 触发交互。

## 1. 浏览器验收结果（107/107）

| 分段 | 覆盖内容 | 结果 |
| --- | --- | --- |
| A 正常加载 · 三视口 × 登录/未登录 | 账号/每日入口、两模块各初始化一次、重复 load 不重复初始化、账号面板未登录/合成 10007 登录、每日面板与当前赛题、旧分享入口、分享内容白名单、首页与弹窗布局/溢出/可点性、无脚本错误 | 39/39 |
| B SDK 超过 10 秒后加载恢复 | 三视口 × 登录/未登录 共 6 组：10.6 秒时未初始化且入口隐藏；12 秒后两入口恢复、各初始化一次、重复 load 不再初始化、原会话保留、账号与每日面板可用 | 30/30 |
| C SDK 明确加载失败 · 离线游玩与刷新重试 | 三视口：脚本失败后无自动重试、入口隐藏、离线开始比赛可进入；路由改为成功后刷新页面，入口恢复、脚本请求共 2 次、账号/每日可用 | 15/15 |
| D 分享弹窗超时边界 | 分享链接 + SDK 延迟：约 8.4 秒自动打开并显示超时无法确认错误；12 秒 SDK 恢复后入口恢复但已打开弹窗不自动刷新；关闭重新打开后核对为仍可参与并恢复开始/分享 | 3/3 |
| E 会话验证 · 网络失败与恢复 | 三视口：`resolve_session` 网络错误时保留本地会话/资料/存档并显示待验证、面板提示与布局正常；`online` 恢复后重新验证成功 | 9/9 |
| F 会话验证 · 异常响应与恢复 | 两种异常形状（`{error:null}` 空响应、`{data:{unexpected:true}}`）均保留会话并标记待验证，恢复有效后回到已登录 | 4/4 |
| G 会话验证 · 服务端明确失效 | `resolve_session` 明确返回 `null` 时清除本地会话/资料，回到未登录并提示登录已过期 | 2/2 |
| H 会话验证 · 旧请求返回不影响新会话 | 旧 token 校验挂起时显示待验证；退出后合成 10007 登录为新 token；旧请求迟到返回 `null` 不影响新会话/资料/已登录状态 | 5/5 |
| **合计** | | **107/107（75.6 秒）** |

关键实测细节：

- **B 迟到加载**：6 组在 10.6 秒检查时两入口均隐藏、`createWorkBuddyCloud` 调用 0 次、SDK 全局对象不存在、离线首页 `#start` 可见，脚本请求仅 1 次；脚本执行时间相对 `DOMContentLoaded` 的实际差值为 **12013.5–12225.2 ms**，均超过 10 秒轮询窗口。加载成功后 `createWorkBuddyCloud` 共 2 次（每日模块、账号模块各一次），两入口显示并可打开；额外派发两次 `load` 事件后仍为 2 次，无重复初始化。
- **C 明确失败**：脚本请求被拒绝后等待 10.6 秒，两入口仍隐藏、初始化 0 次、仅 1 次脚本请求（无自动重发）；离线点击 `#start` 可进入比赛且无页面错误；刷新后恢复正常，总脚本请求为 2 次（失败一次 + 刷新成功一次）。
- **D 分享超时边界**：约 8.37 秒时自动展示面板，`#dailyShareState` 为 `isError`，文本包含「暂时无法确认好友分享的每日挑战 #11：云服务未加载完成…」，开始/分享按钮隐藏；SDK 12 秒到达后账号/每日入口恢复且两模块各初始化一次（2 次），但已打开弹窗仍保持超时错误且未发起 `current_challenge` 请求；关闭后重新点击每日入口，核对为「好友分享的每日挑战 #11 仍可参与」，开始/分享按钮恢复，初始化次数保持 2 次。
- **E/F 会话验证失败**：保留 `nightshift-account-session`、`nightshift-account-profile` 及合成存档 `nightshift-career-v1`，账号标签/面板显示「待验证」「已保存登录 · 待验证 · 编号 10007」，面板提示「暂时无法验证登录状态，请联网后重试。」；派发 `online` 且会话有效后重新调用 `resolve_session` 成功，显示「已登录」并提示「登录状态已验证。」，存档未变。
- **G 明确失效**：`resolve_session` 返回 `null` 后本地会话/资料均移除，入口回到未登录；打开账号面板提示「登录已过期，请重新登录。」并显示登录表单。
- **H 旧请求隔离**：旧 token 请求挂起期间打开账号面板显示待验证；退出登录后本地清空；通过界面用合成 `10007` / `H6FBx8` 登录得到新会话；释放旧请求返回 `{data:null,error:null}` 后，本地仍为新 token、资料仍为 10007、界面仍为已登录；`resolve_session` 仅对旧 token 调用 1 次，登录调用 1 次。
- **A 旧分享入口**：分享文本生成链接仅含 `sharecode=QRQW5M6N5G` 与 `share=11.1`，正文含赛题 `#11` 与 `R1-000LFVQ`，不包含 token、玩家 key、账号、`target` 或 `ghost`；三视口登录/未登录均无横向溢出或无法命中的关键按钮。

## 2. 定向回归

保存于 [`evidence/cloud-sdk-late-load/related-node-and-browser-regressions.log`](../evidence/cloud-sdk-late-load/related-node-and-browser-regressions.log) 与 [`daily-share.log`](../evidence/cloud-sdk-late-load/daily-share.log)：

- `node tests/cloud-sdk-late-load.cjs`：通过（快速/正常/超时后加载、离线保护、无效会话、幂等初始化）。
- `node tests/cloud-sdk-integration.cjs`：通过（共享迟到 SDK、离线失败、存档保护）。
- `node tests/daily-challenge.cjs`：全部客户端隔离测试通过。
- `NODE_PATH="$(npm root -g)" node tests/daily-share-autoopen.cjs`：48/48 通过（分享自动打开、云失败/慢加载等）。
- `NODE_PATH="$(npm root -g)" node tests/account-ui.cjs`：通过（账号 UI 流程、URL 卫生、离线降级）。
- `NODE_PATH="$(npm root -g)" node tests/daily-share.cjs`：84/84 通过（分享文本/回退/链接/布局）。

未扩大为全项目历史回归套件，未执行构建、部署或线上验证。

## 3. 失败证据、修复与复验

- 当前浏览器验收首轮即 **107/107** 通过；完成测试脚本中一处未使用代码片段清理（不改变断言与行为）后复跑，仍 **107/107** 通过。
- 本轮未发现产品缺陷，未修改 `overdrive.html`、测试断言或既有修复；未删除或放宽任何断言。无失败运行需要保留的失败 JSON/截图。
- 工作区原有的 `AGENTS.md` 修改保持未提交；本轮新增浏览器测试、验证记录与证据文件，未执行提交/推送/构建/部署/线上写入。

## 4. 未验证项与边界

- **真实云端未验证**：本轮按当前未部署源码在隔离环境验证，未构建或部署；未使用真实 SDK/CDN、真实云端 RPC 或真实数据库，未在线上页面验证 12 秒以上真实 CDN 延迟、真实网络错误与真实会话失效。
- **真实账号未操作**：未登录真实账号 10007，未修改其密码、存档或任何数据；登录仅由受控内存 SDK 校验合成凭据并返回合成 token。
- **服务端逻辑未验证**：`resolve_session` 的真实过期/撤销/异常响应由模拟响应替代；真实会话清理与过期由既有服务端逻辑负责。
- **设备未验证**：实体手机、微信内置浏览器、移动 SoC/真实 GPU、原生系统分享面板未验证；桌面 Chrome 触控视口模拟不等同于真机实测。
- **既有边界保持**：按实现记录，脚本明确加载失败不自动重新请求，需要刷新页面重试；已因超时打开并显示错误的分享弹窗在 SDK 恢复后不自动刷新，需关闭重新打开（本轮已核对这两条边界）。

## 5. 证据文件

- `docs/superpowers/evidence/cloud-sdk-late-load/browser-verification.json`（107 项明细与摘要）。
- `docs/superpowers/evidence/cloud-sdk-late-load/browser-verification.log`。
- `docs/superpowers/evidence/cloud-sdk-late-load/related-node-and-browser-regressions.log`、`daily-share.log`。
- `docs/superpowers/evidence/cloud-sdk-late-load/shots/`（19 张本地截图，PNG 按仓库规则不提交）。
- 验证脚本：`tests/cloud-sdk-late-load-browser.cjs`。
