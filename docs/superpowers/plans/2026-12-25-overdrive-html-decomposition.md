# 游戏 HTML 解构第一阶段实施计划

> 执行方：WorkBuddy。按项目约定分步实施与验证；本计划不授予构建、提交、推送、部署或线上写入权限。
>
> **执行状态（2026-12-25）：第一阶段编码与验证已完成，根入口 `overdrive.html` 已按用户明确授权由源码生成，与拆分前逐字节一致（SHA-256 `692ad1a5…`）；实际构建部署、提交、推送、线上写入未执行。实际记录见文末「实际执行记录」。**

**目标：** 将游戏页面的样式和现有三段脚本拆成独立源码，同时保留直接打开 `overdrive.html` 与现有单 HTML 静态部署体验。

**架构：** 将 HTML 外壳作为模板，CSS 和游戏、每日挑战、账号三段脚本分文件维护；使用无依赖的确定性组装器在内存中还原完整 HTML。根目录 `overdrive.html` 是由这些源码生成并纳入版本管理的兼容入口；每日开发先修改拆分源码，再经用户授权生成并核对该入口。原脚本顺序、经典脚本作用域和标签内容均保持不变，不引入 ES modules 或新运行时。

**技术：** 现有 HTML、CSS、原生 JavaScript、Node.js，桌面 Chrome 模拟移动端。

**依据：** 本轮用户要求先制定方案，由 WorkBuddy 负责编码和验证；参考 [项目约定](../../../AGENTS.md) 和 [玩法交接书](2026-12-21-overdrive-gameplay-handoff.md)。

## 约束和交付边界

- 只做第一阶段的机械拆分，不拆游戏主体内部、不改玩法、样式、数据格式、RPC、认证或平台能力；`account-admin.html` 不在本次范围。
- 入口 `overdrive.html` 保持可直接以 `file://` 打开并离线游玩。云功能仍依赖原有网络和平台；不能把离线游玩误写成离线云服务。
- 独立源码为唯一编辑源；根 HTML 为受版本控制的生成入口，不允许两边手工双改。开发说明写明编辑、内存校验、授权生成、部署的顺序；CI 或手动校验发现不一致必须失败。
- 生成根 HTML 或任何构建、打包产物前须取得用户明确授权；内存组装比较、测试、lint 不生成产物时可执行。无授权时完成可执行的组装器和测试后停在生成入口之前，明确报告阻塞。提交、推送、部署和线上写入各按用户授权执行。
- 保留既有改动，包括 `AGENTS.md`；不得删除或放宽原测试断言掩盖问题。检查测试脚本副作用，不使用通配运行整个测试目录。
- 原构建器保护的内联脚本/样式必须与源文件内容逐字节一致；保持 script/style 标签属性、DOM 顺序、全局作用域、初始化先后与 SDK 异步行为。保留文件编码、换行和末尾换行，并校验 `</script`、`</style` 等特殊片段，不能简单替换后破坏 HTML。
- 浏览器验证覆盖桌面 Chrome 模拟手机竖屏和横屏及 PC，登录/未登录均覆盖；测试账号 10007 / H6FBx8 仅用于不破坏数据的验证，优先模拟账号与云服务，不覆盖真实账号存档、密码或资料。30 分钟报告进度，不作为强制中断时间。

## 目标文件及接口

| 文件 | 职责 |
| --- | --- |
| `src/overdrive/template.html` | 页面外壳；为现有 1 段样式和 3 段脚本各留唯一、顺序固定的占位符 |
| `src/overdrive/game.css` | 原唯一 style 标签的正文 |
| `src/overdrive/game.js` | 原第 1 段游戏脚本正文 |
| `src/overdrive/daily.js` | 原第 2 段每日挑战脚本正文 |
| `src/overdrive/account.js` | 原第 3 段账号脚本正文 |
| `tools/assemble-overdrive.cjs` | 导出 `assembleOverdrive(): string`；提供 `--check` 只读比较和经授权执行的 `--write` 根入口生成 |
| `overdrive.html` | 受版本控制的单 HTML 兼容入口，由组装器生成 |
| `tests/overdrive-assembly.cjs` | 校验完整重组、缺失/重复占位符、顺序与源码同步 |
| `tests/build-deploy.cjs` | 先内存组装、核对根入口一致，再沿用原压缩规则生成部署 HTML |

源码和标签边界以当前文件逐项核对；若实际不符，先记录差异再处理。组装器须从脚本所在路径定位仓库，不依赖调用时当前目录；读文件失败、占位符缺失/重复、标签终止内容不安全及 `--check` 不一致均非零退出，错误信息包含文件或占位符名称，不能输出敏感信息。`--write` 写临时文件再替换，失败保留旧入口；同步检查不得偷偷调用写入或构建。

## 审查重点

1. 根入口与源码不同步：`--check`、构建器拒绝不一致，禁止悄悄部署旧页面。
2. 标签闭合、换行和 Unicode：内存重组与原页面逐字节对照，异常占位符和危险闭合输入须失败。
3. 直接打开与断网：从磁盘打开根入口，阻断网络后仍能进入普通比赛；不引入外部 CSS/JS 文件加载。
4. 脚本时序：模拟 SDK 正常、延迟超过 10 秒及明确失败，确认每日和账号模块原有行为。
5. 测试失效：逐项清点直接读取 HTML、正则抽取脚本、打开本地路径及读取部署产物的测试；保留断言，证明测试确实执行到真实游戏逻辑。

## 任务 1：建立原样基线和失败测试

- [x] 记录 `git status --short`、原入口 SHA-256、四个块的顺序、标签属性与内容哈希；浏览器/Node 验证前检查脚本是否写文件或访问线上。
- [x] 编写 `tests/overdrive-assembly.cjs`：验证内存重组与拆分前基线字节完全一致；还验证缺失、重复占位符、源码变化但根入口未更新、危险闭合片段、非项目工作目录运行等反例。用临时合成输入验证失败路径，不修改真实源码。
- [x] 在组装器不存在或特意构造的不一致状态下先运行测试并保留预期失败证据；不得改弱断言。

## 任务 2：提取、组装和一致性保障

- [x] 原样提取 HTML 外壳、CSS、三段脚本；占位符仅替换对应标签正文，保持标签本身和相对顺序。源码中保留 `window.OD` 等现有接口与作用域。
- [x] 实现上表组装器和只读 `--check`；运行测试证明内存生成结果与原入口逐字节一致，包括 4 个内容块和其余页面。
- [x] 在获得生成授权后，运行 `--write` 生成根入口，并立刻 `--check`、核对与拆分前基线 SHA-256 相同；无授权则不执行写入，记录状态。
- [x] 修改部署构建器，使其先在内存组装并检查根入口一致；继续沿用既有压缩策略。用不写文件的单元测试验证构建前一致性检查，未获构建授权不运行实际部署构建。

## 任务 3：测试兼容与浏览器验收

- [x] 清点所有引用 `overdrive.html` 的测试，记录分类与运行范围。保留根入口后优先沿用原测试；需要改路径的测试必须保持原有断言、输入和执行语义。增加故意不同步自检，证明检查会失败。
- [x] 运行与受影响范围直接相关的 Node 回归：`steering.cjs`、`daily-challenge.cjs`、`cloud-sdk-late-load.cjs`、`cloud-sdk-integration.cjs`、`weekend-cup-flow.cjs`、`friend-target-flow.cjs`、`public-ghost-flow.cjs`、`account-save-ui-logic.cjs`、`c-chapter-storage.cjs`，以及新组装测试；先确认脚本无构建或线上副作用。失败保留证据并修复。
- [x] 使用原基线和重组入口比较：三视口 × 登录/未登录覆盖首页、菜单、普通开赛/退出、计时入口、每日及账号面板；另验证本地 `file://`、断网普通赛、SDK 延迟与失败、旧分享链接和模拟旧档。记录哪些为模拟、哪些实际联网；不能以桌面模拟称实体手机。
- [ ] 若获得构建授权，执行部署构建并核对部署文件四个受保护块与拆分源码内容一致，对部署产物做代表性冒烟；未获授权明确标记未执行。不得擅自提交、推送或部署。（本轮未获授权：仅完成只读 `prepareDeploy` 预检，实际构建/部署未执行。）
- [x] 更新本计划的实际执行记录和 `docs/superpowers/README.md`，列出修改文件、实际命令与结果、失败与修复、未执行事项及已知限制，提供给用户复核。

## 后续阶段，不在本批实施

待第一阶段交付后，再依据依赖关系拆游戏脚本内部：先列模块调用图与全局状态，再选取一块独立职责逐批迁移和回归；不预设一次拆完或引入新框架。


## 实际执行记录（2026-12-25）

时间：2026-12-25 13:05–13:17（GMT+8）。环境：macOS 本机 Node.js、桌面 Chrome `159.0.8154.113`（Playwright 1.66.0 headless）视口模拟；所有浏览器场景使用受控内存 SDK 与路由桩，未访问真实云端、账号数据或线上页面。

### 修改与新增文件

| 文件 | 说明 | SHA-256 |
| --- | --- | --- |
| `src/overdrive/template.html` | HTML 外壳；4 个独占行占位符按 style/script×3 固定顺序保留原标签 | `6549c66b440e49494cbb2679fdae3b068342269ec765a43a6c850a60bc30dbb9` |
| `src/overdrive/game.css` | 原唯一 `<style>` 正文（54,219 B） | `46d5219348721fabc44bf2d692a1c3ab90ae192a3e948bb70dcd01c8cc3df708` |
| `src/overdrive/game.js` | 原第 1 段游戏脚本正文（257,820 B） | `bc6af964f8681dc95a663167beeec51b9563b10c09671f6531abdbbf0cf062d6` |
| `src/overdrive/daily.js` | 原第 2 段每日挑战脚本正文（38,846 B） | `0c33d928e3544be6e007fefea8c4871dfd44844a4186b19f0c6a0ddc67584688` |
| `src/overdrive/account.js` | 原第 3 段账号脚本正文（31,948 B） | `fc15092d6c33923f325fb850765beae176cd2e1098f2eee578e70936a6c7f39d` |
| `tools/assemble-overdrive.cjs` | 无依赖组装器：`assembleOverdrive()`、`--check` 只读、`--write` 临时文件原子替换；错误指明文件/占位符 | `e4532931e8a84329adfd7fad6af2fd4247cbf604773264be020dca2ccbf10306` |
| `tests/overdrive-assembly.cjs` | 一致性/失败路径测试 21 项（缺失/重复/乱序/未知占位符、危险闭合、缺失源码、换行/编码、不同步、写入保护、构建预检） | `4f9536abca6f7b108f4a431bbaeeb843a5777a31c556014408654fbff42b21ec` |
| `tests/build-deploy.cjs` | 改为先内存组装并核对根入口逐字节一致，再沿用原压缩规则；`require` 不写文件，仅 CLI 主入口写产物 | `09a4090334cfec21d6bea13615e0d1289a802d6d6b3f6ec505ef88f53c38afb3` |
| `tests/overdrive-decomposition-browser.cjs` | 原基线 vs 重组入口浏览器验收（三视口/登录态/离线/SDK 延迟与失败/旧分享/模拟旧档） | `2cd143c376ef46007487a1a554d1223040382126341f742ecb1464f60bb3ac5f` |
| `overdrive.html` | 由 `--write` 从源码重新生成的兼容入口（409,611 B，与拆分前逐字节相同） | `692ad1a5e5e925aafef283605b19d66a20a03ef802b693a52ccd16fc1a476607` |

工作区保留：`AGENTS.md` 既有修改未提交、未改写（哈希仍为 `a473297e…`）；提交/推送/部署未执行。

### 1. 基线与一致性（任务 1、2）

- 拆分前基线：`git status --short` 为 `M AGENTS.md`、`M docs/superpowers/README.md`、未跟踪本计划；`overdrive.html` 409,611 B、7,510 行 + 末尾换行、LF、SHA-256 `692ad1a5…`；块顺序 `style, script, script, script`，标签均无属性（`<style>`、`<script>`×3）；正文 SHA-256 依次为 `dcbddc86…`、`571101d7…`、`4ccf8420…`、`a7787dc4…`；基线副本存于 `/tmp/overdrive-decomposition-baseline/overdrive.html`。证据：`../evidence/overdrive-html-decomposition/baseline.json`。
- 先写测试再实现：组装器不存在时运行 `node tests/overdrive-assembly.cjs` 得到 **2/21 通过、19 失败**（预期失败），保存 `test-run1-before-assembler.log`。
- 提取规则：源码文件为标签正文去掉首个前导换行、保留末尾换行；模板在每个标签内放置独占一行的 `{{OVERDRIVE:game.css}}`、`{{OVERDRIVE:game.js}}`、`{{OVERDRIVE:daily.js}}`、`{{OVERDRIVE:account.js}}`。组装时按固定顺序切片替换（不重扫插入内容，避免 `$`/占位符递归），并自检 4 个标签正文与源码逐字节一致；拒绝 `</style`/`</script`（大小写不敏感）、CRLF、无末尾换行、非法 UTF-8 与保留占位符。
- 实现后运行 `node tests/overdrive-assembly.cjs`：**21/21 通过**（`test-run2-after-implementation.log`）；覆盖缺失/重复/乱序/未知占位符、非独占行、4 组危险闭合（含 `</SCRIPT >`）、缺失源码、无换行/非 UTF-8、故意改源码不同步被 `checkOverdrive` 拒绝并指明 `overdrive.html`、`writeOverdrive` 原子替换后通过且无临时文件残留、写入失败保留旧入口、`--check` 在仓库目录与 `/tmp` 均 exit 0 且文件哈希/mtime 未变、非法参数非零退出。
- 按本次授权运行 `node tools/assemble-overdrive.cjs --write`：输出 409,611 B、SHA-256 `692ad1a5…`；`cmp` 与基线副本一致；`--check`（仓库目录及 `/tmp` 工作目录）均通过；根入口无外链样式/脚本标签，4 个内联块保留。

### 2. 构建器（未执行实际构建/部署）

- `tests/build-deploy.cjs` 现通过 `require('../tools/assemble-overdrive.cjs')` 内存组装，并比对根入口字节一致后才压缩；压缩规则保持原样（剥离注释与标签间空白、保护块原文还原、doctype 规范化）。`require` 与 `prepareDeploy()` 均不写文件。
- 只读单测结果：部署 HTML 406,727 B、gzip 143,377 B、SHA-256 `5e944b760baf0cef0837d20a4d1ad262581a8c271e7a0e0b9e2cebb9d484a184`，与上一版已部署产物哈希一致；4 个受保护块与源码逐字节一致；临时夹具中源码改动而根入口未同步时 `prepareDeploy` 抛错拒绝且不创建产物；`.deploy-overdrive/index.html` 哈希与 mtime 在预检前后未变。
- **过程说明（如实记录）**：首次运行预期失败测试时，测试脚本加载了尚未改造的旧 `tests/build-deploy.cjs` 顶层逻辑，导致其重写了本地 `.deploy-overdrive/index.html`。核对该文件字节 SHA-256 仍为 `5e944b76…`（与最近一次部署产物一致，406,727 B），未产生新版本、未提交、未部署；随后立即将构建器改为 `require` 不执行写入并验证只读，后续测试均断言产物未被触碰。
- 未运行 `node tests/build-deploy.cjs` 主流程，未生成新部署产物。

### 3. 测试清点与 Node 回归（任务 3）

- 清点引用 `overdrive.html` 的测试：共 124 个（45 个 Playwright 浏览器测试、75 个 Node 静态/抽取/隔离逻辑测试、4 个线上检查脚本未纳入本轮），另有 `tests/build-deploy.cjs`；分类明细见 `../evidence/overdrive-html-decomposition/test-inventory.json`。由于根入口保留且逐字节未变，全部原测试沿用原路径与原断言，未修改任何既有测试脚本路径或断言；新增组装与浏览器验收脚本各 1 个。线上检查脚本（online-check）未执行。
- 指定 Node 回归全部通过（退出码 0，日志 `node-regression.log`）：`steering`、`daily-challenge`、`cloud-sdk-late-load`、`cloud-sdk-integration`、`weekend-cup-flow`、`friend-target-flow`、`public-ghost-flow`、`account-save-ui-logic`（9/9）、`c-chapter-storage`、`overdrive-assembly`（21/21）。运行前已确认这些脚本仅本地读取/VM 隔离，不构建、不写线上。

### 4. 浏览器验收（187/187，134.3 s）

- 环境：Playwright 1.66.0 + 桌面 Chrome `159.0.8154.113` headless；视口模拟竖屏 `402×776`、横屏 `776×402`（触控模拟）、PC `1280×800`。**均为桌面 Chrome 视口模拟，不是实体手机实测。** 网络、SDK、当前赛题/榜单均为本机受控桩；`10007 / H6FBx8` 仅由模拟 SDK 校验，未访问真实账号或云端。
- 原基线副本与重组入口 409,611 B / SHA-256 均为 `692ad1a5…`，先比对逐字节一致，再分别注入同一探针运行并比较行为快照。
- **A 主矩阵（132/132）**：3 视口 × 初始登录/未登录 × 原基线/重组入口，覆盖：
  - 启动：账号/每日入口可见，两模块各初始化一次（`creates=2`），首页无横向溢出、入口可命中；初始登录态经 `resolve_session` 恢复「已登录」，未登录态显示「账号」且无会话。
  - 菜单/车库：`#moreTools` 展开/收起（`aria-expanded` 与 `more-open`）、更多工具项、车库进入与返回首页。
  - 每日挑战面板：受控赛题 `R1-000LFVQ` 加载为小雨；开始/分享按钮可命中；仅调用 `current_challenge`/`my_rank`/`daily_best` 等读取，无 `claim_entry`/`submit_result`/`save_upload`；未登录隐藏公开影子授权与管理，登录后显示；无横向溢出，可关闭。
  - 账号面板：未登录显示登录表单；合成 `10007 / H6FBx8` 登录调用 `account_login_identity` 一次、会话/资料写入本地、显示编号/用户名；登录态面板资料正确；退出登录调用 `session_revoke` 并清除本地会话回到未登录。
  - 普通开赛/暂停/返回首页：`#start` 进入 `count/race`、暂停打开 `#panel`（继续比赛/返回首页可点）、`#exit` 回到首页；单圈计时 `#trial` 以 `trial=true` 进入并可暂停退出。各阶段无脚本异常。
  - 原基线与重组入口在每个视口/登录态下的行为快照逐字段一致。
- **B HTTP 断网普通赛（9/9）**：页面就绪后 `context.setOffline(true)`，`navigator.onLine=false` 下三视口 × 两入口仍可开赛、暂停、返回首页；两入口快照一致。
- **C `file://` 本地离线（9/9）**：直接打开本地 `file://` 入口，中止全部 http/https 请求；三视口 × 两入口均可见首页、无外链样式/静态脚本标签、可开赛/暂停/退出，SDK 入口隐藏，无脚本异常，两入口快照一致。
- **D SDK 超过 10 秒延迟加载（9/9）**：三视口 × 两入口并发 12 秒延迟；10.6 秒时两入口隐藏、`creates=0`、未注入 SDK、首页可用；脚本实际执行相对 DCL 超过 10 秒，恢复后两入口出现且 `creates=2`；额外派发 `load` 事件不重复初始化；每日面板正常加载；两入口快照一致。
- **E SDK 明确加载失败与刷新恢复（9/9）**：脚本请求中止后 10.6 秒入口保持隐藏、无自动重试（请求数 1）、离线普通赛可用；恢复路由并刷新后两入口恢复、`creates=2`、总请求数 2，每日面板可用；两入口快照一致。
- **F 旧分享链接（9/9）**：带 `?sharecode=QW…&share=11.1` 打开，三视口 × 两入口均自动展示每日面板并核对为「仍可参与」，未调用 `claim_entry`/`submit_result`，可关闭并回首页开赛；两入口快照一致。
- **G 模拟旧档（9/9）**：预置旧版生涯存档字段 `nightshift-career-v1 {xp,credits,races,wins,owned}`，三视口 × 两入口启动后存档串保持原样、等级标识存在、可开赛/暂停/退出，操作后存档仍未被改写；两入口快照一致。
- 截图（未入库 PNG）：`shots/matrix-portrait-anon-home.png`、`matrix-portrait-anon-daily.png`、`matrix-landscape-auth-daily.png`、`matrix-landscape-auth-account.png`、`matrix-pc-auth-daily.png`、`matrix-pc-auth-account.png`。
- 证据：`../evidence/overdrive-html-decomposition/browser-verification.json`（含环境、187 项结果与耗时）。

### 5. 失败证据与修复

1. 组装器实现前预期失败：`test-run1-before-assembler.log`（2/21，19 项因缺少源码/模板/组装器失败）；未放宽断言，按计划实现后 21/21。
2. 浏览器首轮 **185/187**：仅 `原基线/重组入口 × 横屏 776×402 × 未登录` 的合成账号登录项失败，详情显示登录本身成功（meta/资料/会话/RPC 均正确），仅 `hit:false`。原因为测试在填写输入框后未将 `#acLogin` 滚入视口就测量 `elementFromPoint`，横屏短高度下按钮位于对话框滚动区下方；真实点击（带滚动）已成功且该轮其余登录/退出断言均通过。保留首轮证据 `browser-verification-run1-hit-without-scroll.json/.log`；仅修正测试 `hitInfo` 先滚动到元素再测量（未改产品代码、未放宽断言），复跑 **187/187**。
3. 过程说明（初测误触旧构建器顶层写入）见上文第 2 节；已保留并披露，产物字节哈希未变化。

### 6. 未执行事项与已知限制

- 未生成新的 `.deploy-overdrive` 部署产物、未运行实际构建/部署、未提交、未推送、未写入线上数据库或真实云端；未修改线上赛题/账号/成绩。
- 未验证真实云端延迟/失败、真实账号登录、真实 CDN、真实 GPU、实体手机、微信内置浏览器或原生分享面板；浏览器矩阵与特殊场景均为桌面 Chrome 视口模拟 + 受控内存桩；`file://` 与断网为页面级网络中止/离线模拟。
- 未运行 45 个既有浏览器测试或全项目历史回归（未获范围要求）；保留的原测试因根入口字节未变而无需改路径，仅执行指定 Node 回归与新增浏览器验收。线上检查类脚本未执行。
- `src/overdrive` 与 `tools/`、`tests/` 新文件及证据目录当前留在工作区未提交；`overdrive.html` 内容与提交前一致（git 不显示改动），实际生成已按授权执行。`AGENTS.md` 原改动保留未提交。
