# 地图统一管理与本地 HTML 兼容实施计划

> 执行方：WorkBuddy。按任务逐步编码和验证，保留失败证据；不因本计划自动获得构建、提交、推送、部署或线上写入授权。
>
> **执行状态（2026-12-25 14:05 GMT+8）：第二阶段编码、验证、压缩构建与发布完成。根目录 `overdrive.html` 410,723 B（SHA-256 `af9e5798…`）；雾岭自然驾驶 48/48、既有测试 40/40、离线产物冒烟 20/20、线上检查 52/52 通过；压缩部署产物 298,199 B / gzip 109,789 B（SHA-256 `e5f38382…`），提交 `a2cef9e` 已推送并部署；详见[发布记录](../discussions/2026-12-25-map-catalog-release.md)。**

**目标：** 将六张固定闭环图和雾岭下行纳入统一的可扩展地图目录，保留原有玩法与历史数据，继续通过根目录单 HTML 离线打开游戏。

**架构：** 从 `game.js` 提取地图定义及目录到独立源码，组装时在原位置插回同一个经典脚本作用域；目录按稳定 ID 查询，同时保留原六张固定图的有序视图 `courses`。开放路线仍按原规则处理；R1/R2 生成结果继续沿用原有地图码与数据流，不将其误当作固定赛事图。

**技术：** 现有 HTML、CSS、原生 JavaScript、Node.js、现有组装器与测试，无新增框架或云依赖。

**设计依据：** [地图统一管理与本地 HTML 入口](../discussions/2026-12-25-map-catalog-and-local-html.md)、[第一阶段 HTML 解构计划](2026-12-25-overdrive-html-decomposition.md)、[B2 开放路线](2026-12-23-overdrive-b2-open-track.md)。用户已确认继续按该方向制定计划；执行仍由 WorkBuddy 负责。

## 全局约束

- 仅重构地图定义和访问组织，不新增地图或赛制，不改变首页入口、视觉、赛道坐标、玩法、奖励、随机算法、RPC 或存档格式。保留所有玩家数据。
- 不把雾岭下行加入旧 `courses` 的六图顺序；不改变 `stageIndex()`、固定图索引、赛道 ID、旧地图码或原有支持的模式。开放路线的端点、预览、终点、场景和赛制限制须保留。
- 地图唯一 ID、缺失 ID、重复 ID、固定列表顺序与引用完整性须验证；不要将开放图以索引回退成默认地图。R1/R2 按原码生成，不能在注册目录静态穷举所有种子。
- 直接打开受版本控制的根目录 `overdrive.html`、无需静态服务器即可离线游玩；云功能需网络，不承诺 `file://` 的登录、认证回调或云 SDK 可用。`src/overdrive/template.html` 不是游戏入口。
- 重组游戏脚本仍是单个内联 `<script>`：地图定义插回原位置，保留 `sin`、`TAU` 等定义先后顺序；不引入依赖浏览器跨文件 `fetch`、模块服务器或新的外链。
- 保留用户现有改动，包括 `AGENTS.md`；先检查测试副作用，不通配运行所有测试、不删除或放宽断言。
- 生成根目录 HTML、构建/打包、提交、推送、部署和生产写入按用户分别授权；本计划本身不授予授权。测试可用内存组装和临时合成数据，不能悄悄执行构建。WorkBuddy 在验证中可自行修复并复验。
- 浏览器验收按桌面 Chrome 模拟移动端竖屏、横屏及 PC，登录/未登录均覆盖；使用隔离 SDK 和合成存档，测试账号 10007 / H6FBx8 不得执行破坏性操作。约 30 分钟报告进度，不作硬中断。

## 目标文件和接口

| 文件 | 职责 |
| --- | --- |
| `src/overdrive/maps.js` | 唯一维护现有七张固定/单程地图定义及地图目录；无新运行时依赖 |
| `src/overdrive/game.js` | 原地图定义位置放唯一占位符，其他游戏逻辑继续使用兼容视图 |
| `tools/assemble-overdrive.cjs` | 内存展开地图片段并组装页面；严格校验缺失/重复/未知占位符、顺序、UTF-8、危险闭合与源码同步 |
| `tests/overdrive-assembly.cjs` | 增加嵌套组装和失败路径，不移除已有断言 |
| `tests/map-catalog.cjs` | 使用实际组装结果验证目录、稳定 ID、旧六图顺序及数据引用 |
| `overdrive.html` | 经明确授权生成的单文件入口，与内存组装结果一致 |

约定 `courseCatalog` 为七张静态图的唯一目录；`courses` 为按原顺序从目录派生的六个闭环地图引用；`forestCourse` 从同一目录按 `mist-descent` 取得，不能保留第二份独立定义。提供 `getCourseById(id)`：对现有 ID 返回同一个地图对象，未知 ID 返回 `null`；检查重复 ID 并报错。原六图 ID 顺序为 `port,bay,ice,mesa,orbit,rift`。这些是内部接口，不改变对外存档或接口。添加新地图时，只有明确加入兼容策略才能影响旧杯赛六图视图。

## 任务 1：基线与回归保护

- [x] 检查 `git status --short` 并记录旧源码和入口哈希；清点 `courses`、`forestCourse`、地图 ID、`courseIndex`、`stageIndex`、天气/路面、生涯、生成地图、地图收藏和测试中源码抽取的调用点。
- [x] 以当前代码为基线，记录七张地图定义的实际数据、六图顺序、地图名、控制点、加速带和开放标记；记录各图采样、关键地标及代表性 R1/R2 种子输出，用于后续对比。不要为记录基线写入玩家本地存档。
- [x] 新增 `tests/map-catalog.cjs` 并先运行，确认目录与查询尚不存在时按预期失败。测试须包含：七 ID 唯一；六图顺序与原数据逐项相同；`getCourseById('mist-descent') === forestCourse`；未知 ID 返回 `null`；重复 ID 被拒绝；目录对象没有独立重复定义。
- [x] 用旧杯赛存档样本验证三站从索引 5 为 `5→1→3`、六站为 `5→0→1→2→3→4`，同时验证重开与继续使用相同地图；将此测试作为真实游戏实现的回归，不只验证复制的公式。

## 任务 2：拆分目录与组装

- [x] 将原地图对象逐字节迁移到 `maps.js`，确保原先依赖的常量和函数在插入位置已初始化；由统一目录派生原 `courses` 与 `forestCourse`，让现有所有调用继续使用真实对象而不更改玩法规则。
- [x] 扩展组装器，在 `game.js` 内唯一标记处插入 `maps.js`；标记缺失、重复、未知标记、目录源码包含危险 `</script`、自身标记、无效 UTF-8 或行尾异常时非零失败。内部读取与路径应不依赖工作目录；只读检查不得写任何文件。
- [x] 更新受保护块一致性检查：组装后首个游戏 script 正文与“展开后的 game.js”逐字节一致，其他 CSS、每日和账号块保持现有校验。构建器的内存预检仍拒绝旧根入口与源码不一致；不可直接将未展开的 `game.js` 与首个 script 比较。
- [x] 在临时合成目录运行缺失/重复标记、错误闭合、未知 ID、重复 ID、非仓库工作目录及入口不同步测试；检查错误信息与退出码，验证不一致不会触发构建或覆盖入口。新旧组装测试均通过后才继续。

## 任务 3：兼容与真实页面验收

- [x] 在获得用户对本批根入口生成的明确授权后运行 `node tools/assemble-overdrive.cjs --write`，再运行 `--check`；若无授权，停止生成并报告。不要将写入口与生成 `.deploy-overdrive` 产物混为一谈。
- [x] 运行 `node tests/overdrive-assembly.cjs`、`node tests/map-catalog.cjs` 及检查过无线上或构建副作用的针对性测试：`b2-season-compat.cjs`、`b2-open-track.cjs`、`b2-route-boundaries.cjs`、`b2-map.cjs`、`b2-entry.cjs`、`b2-race.cjs`、`b2-landmark-geometry.cjs`、`d1-r1-baseline.cjs`、`d9-r2-core.cjs`、`d9-r2-fallback.cjs`、`d9-r2-book.cjs`、`d9-r2-daily.cjs`、`c-chapter-storage.cjs`、`c-chapter-flow.cjs`、`daily-challenge.cjs`。具体先读脚本并记录实际执行与失败；若原测试按旧源码位置抽取，迁移到实际组装结果且保持断言及真实函数执行。
- [x] 对比基线与重构后的七图数据、闭环/开放采样、地图预览、R1/R2 固定样本、旧杯赛和旧存档；证明当前六图、随机路线与雾岭下行无变化。构造旧杯赛与收藏等合成数据，不接触真实账号存档。
- [x] 浏览器三视口 × 登录/未登录验证：首页六图切换、雾岭预览→进入→结束/退出、旧杯赛继续、R1/R2 地图码及收藏、每日入口；另测 `file://` 加断网下首页、闭环比赛和雾岭下行可启动、暂停和退出。记录桌面模拟与真实设备边界。
- [x] 记录执行命令、覆盖范围、失败与修复、旧档及地图码对比、未执行事项；更新 `docs/superpowers/README.md`。未授权不构建部署产物、不提交推送或部署；确需构建时等待明确授权。

## 验收标准

1. 七张静态地图通过统一目录管理，雾岭下行只有一个定义；六图旧序列不变，未知或重复 ID 明确处理。
2. 不改变现有赛道数据、地图码、玩家历史进度、旧杯赛站次、可用入口和赛事规则；开放路线不出现回程或错误终点。
3. 根目录 HTML 与源码组装结果一致，直接打开和离线玩闭环及单程地图；不引入运行时额外资源文件。
4. 针对性 Node 和浏览器回归通过，记录实际环境、局限和任何例外；不以测试数量代替关键行为证据。


## 实际执行记录（2026-12-25）

时间：2026-12-25 13:28–13:45（GMT+8）。环境：Node.js 本机；Playwright 1.66.0 + 桌面 Chrome `159.0.8154.113` headless 视口模拟（竖屏 `402×776`、横屏 `776×402` 触控模拟、PC `1280×800`）。**均为桌面 Chrome 模拟，不是实体手机实测。**

### 1. 基线、调用点与产物

- 基线：`git status --short` 为 `M AGENTS.md`、`M docs/superpowers/README.md`、未跟踪本计划与讨论稿；原入口 `overdrive.html` 409,611 B、SHA-256 `692ad1a5…`，`src/overdrive/game.js` `bc6af964…`，`maps.js` 尚不存在。基线副本：`/tmp/map-catalog-baseline/overdrive.pre-refactor.html`。
- 调用点清点（`baseline.json`）：`game.js` 中 `courses` 18、`forestCourse` 3、`courseIndex` 23、`stageIndex` 5、`course.id` 23；`daily.js`/`account.js` 均为 0。`courses` 仅用于六图视图、杯赛/章节/生成主题/天气/生涯等既有索引；`forestCourse` 仅用于雾岭预览/入口/几何/场景，未加入旧杯赛索引。41 个既有测试通过源码字符串 `'const courses='` 抽取（共 70 处），本轮仅将这些抽取标记迁移为 `'const courseCatalog='`（真实执行组装后入口中的实际源码与函数），断言与输入语义未改变。
- 基线数据（`baseline.json`，40 KB）：七图对象逐项元数据与 SHA-256、六图顺序 `port,bay,ice,mesa,orbit,rift`、控制点/加速带/开放标记；各图整条采样与预览/弯道/加速带哈希、雾岭地标/景观网格哈希、`R1` 种子 1/42/20261225 与 `R2` 三风格 seed 42 的完整结果哈希、旧杯赛 3/6 站索引。未写入任何玩家本地存档。

### 2. 拆分与组装实现

| 文件 | 变更 | 大小 / SHA-256 |
| --- | --- | --- |
| `src/overdrive/maps.js` | 新增唯一地图目录 `courseCatalog`（六张原闭环图对象逐字节迁移 + 雾岭下行对象逐字节迁移同一目录）；`buildCourseIndex` 校验空/重复 ID；`getCourseById` 未知返回 `null`；`courses` 按原顺序派生六图引用；`forestCourse` 从目录按 `mist-descent` 取得 | 4,856 B / `3f01c629d09203b0a8a70c28ab43e582a9797c9e6569ce3dfc6a00742ba60bd9` |
| `src/overdrive/game.js` | 原地图块替换为唯一行 `{{OVERDRIVE:maps.js}}`；其他游戏逻辑/作用域/规则不变 | 254,098 B / `3f51b8d6a9c483448f713264971248740a9a90e298235d86b3e38c87babf393a` |
| `tools/assemble-overdrive.cjs` | 先展开 `game.js` 中唯一嵌套 `maps.js` 占位符，再组装 4 个顶层块；校验嵌套缺失/重复/非独占行/未知标记、`maps.js` 缺失/危险 `</script`/保留占位符（含自身标记）/无效 UTF-8/CRLF/无末尾换行；自检首个 script 正文与展开后 game.js 逐字节一致；`--check` 只读、`--write` 原子 | 10,531 B / `31e73e505dfc7b66793ef410363f22b1c2f1efbe897f9d5e64585ef986bcd1c5` |
| `tests/overdrive-assembly.cjs` | 保留原断言并改造 `game.js` 正文核对为展开后内容；新增嵌套缺失/重复/未知/非独占行、`maps.js` 各失败路径、修改 `maps.js` 同步/原子写入检查 | 22,349 B / `74e38a48bd5dc348709e593cc8e7c91692839b90acae20f5a02af05520e654cc` |
| `tests/map-catalog.cjs` | 新增：实际组装入口抽取目录/地图/几何/地标/R1R2 样本并与基线逐项比较；真实 `stageIndex`/`startRound`/重开处理器验证旧三站/六站续赛与当前站重开；重复/缺失 ID 拒绝、未知 ID 返回 `null`、单一定义检查 | 14,333 B / `68af7543c2a737803609add698997927d8d0c4e8f27695d3e604cd838e8d8603` |
| `tests/map-catalog-browser.cjs` | 新增浏览器验收（三视口 × 登录/未登录 + file:// 断网） | 40,630 B / `3b4d6775e353c7141155850383fc8ea02dcafa08cf5b0e13641624eb14db9f2f` |
| `tests/*.cjs`（41 个既有测试） | 仅抽取标记 `'const courses='` → `'const courseCatalog='`（70 处），未删改断言 | — |
| `overdrive.html` | 经本次授权由 `node tools/assemble-overdrive.cjs --write` 生成；`--check` 一致 | 410,723 B / `af9e5798afad1fa8fa7e5bb3d2fdb4c290bb7923f4726a8e711ea37302de3180` |

- 生成前先验证：只读 `--check` 在旧入口上按预期失败（提示需要 `--write`）；执行 `--write` 后 `--check` 通过，在 `/tmp` 工作目录执行亦通过；`overdrive.html` 仍为单 HTML，4 个内联块，无外链样式/静态脚本标签。
- `tests/build-deploy.cjs` 无需再改：其只读 `prepareDeploy` 走新的内存组装/核对并使用展开后的根入口；只读预检输出 407,839 B / gzip 143,858 B / SHA-256 `25076ad1…`（未执行实际构建，未写入部署产物；既有 `.deploy-overdrive/index.html` 保持 `5e944b76…`）。

### 3. 失败证据与修复

1. **实现前预期失败**：`test-run1-before-implementation.log`，`node tests/map-catalog.cjs` 报 `AssertionError: 缺少源码标记: const courseCatalog=`（目录/查询尚未存在，按计划记录）。
2. **maps.js 缺逗号（实现缺陷）**：首次生成后运行 `map-catalog.cjs` 在 vm 中报 `SyntaxError: Unexpected token '{'`（六图最后对象与雾岭下行对象之间少逗号），保留 `map-catalog-test-run1-missing-comma.log`。修正 `maps.js` 添加逗号后重新生成根入口；中间无效产物哈希 `a4daebe8…` 被替换为最终 `af9e5798…`，未保留部署副本。
3. **跨 realm `instanceof Map` 测试误判**：`map-catalog-test-run2-cross-realm-map.log`；实际目录索引含 7 个唯一 ID，仅 vm 的 `Map` 与宿主 `Map` 构造器不同。测试改为检查 `.get` 能力与 `size===7`，未放宽业务断言。
4. **测试元数据含 `undefined` 键**：`map-catalog-test-run3-meta-undefined-keys.log`；`JSON.stringify` 基线省略未定义字段而测试对象保留，统一 JSON 规范化后逐项相等。
5. **跨 realm `deepStrictEqual` 原型差异**：`map-catalog-test-run4-cross-realm-deep-equal.log`；对 vm 快照用 JSON 规范化后严格深比较，断言仍保留。
6. **旧杯赛 vm 桩重声明**：`map-catalog-test-run5-cup-redeclare.log`；测试桩重复声明地图脚本已声明的 `cup/courseIndex/course`，改为赋值既有变量后通过；真实 `stageIndex`/`startRound`/重开处理器执行语义未改。

修复后 `tests/overdrive-assembly.cjs` **24/24** 通过；`tests/map-catalog.cjs` 通过；无任何断言删除或放宽。

### 4. 针对性 Node 回归与基线对比

- 指定 Node 测试全部退出码 0（`node-regression.log`）：`overdrive-assembly`（24/24）、`map-catalog`、`b2-season-compat`、`b2-open-track`、`b2-route-boundaries`、`b2-map`、`b2-entry`、`b2-race`、`b2-landmark-geometry`、`d1-r1-baseline`、`d9-r2-core`、`d9-r2-fallback`、`d9-r2-book`、`d9-r2-daily`、`c-chapter-storage`、`c-chapter-flow`、`daily-challenge`。运行前已检查：除组装临时夹具外无文件写入、无网络/线上访问、无构建调用。
- 基线与重构后对比（`after.json`、`baseline-vs-after.json`）：`mapOrder`、`catalogOrder`、`fixedMapsData`、`forestData`、`fixedSamples`、`forestSample`、`landmarks`、`r1Seeds`、`r2Seeds`、`oldCupSequences` **全部为 true**。具体：六图长度 `2028/1998/2280/2082/2514/2670` 与轨道/预览/弯道/加速带哈希不变；雾岭 `L=4629`、采样 4630 点、`at(L+50)` 夹取终点、起终点不同，地标/景观网格哈希不变；R1（`R1-0000001`、`R1-0000016`、`R1-00C29NT`）与 R2 H/T/M seed42 结果哈希不变；旧 cup 3 站 `5,1,3`、6 站 `5,0,1,2,3,4`；真实 `startRound` 对旧档逐站载入与重开处理器保持同图已由 `map-catalog.cjs` 断言。

### 5. 浏览器验收（138/138，65.1 s）

环境：桌面 Chrome `159.0.8154.113` headless + Playwright 1.66.0；受控内存 SDK/路由桩，合成账号 `10007 / H6FBx8` 与合成旧档（`career`、`maps` 收藏 `R1-0000001`、3/6 站杯赛 `start=5` 完成 1 站）；不访问真实云端/玩家数据。证据：`../evidence/map-catalog-refactor/browser-verification.json`（日志 `.log` 与截图 `shots/` 不入库）。

- **A 主页面（135 项）**：3 视口 × 登录/未登录，逐项通过：
  - 启动：`courseCatalog` 七 ID、`courses` 六 ID 原顺序、`forestCourse===getCourseById('mist-descent')`、未知 ID `null`；首页 `#steps` 6 个、账号态正确、无横向溢出。
  - 六图切换：`#next` 循环 `port→bay→ice→mesa→orbit→rift→port`，名称与 `#stage` 顺序/编号正确，`#prev` 回退正常。
  - 雾岭：`#moreModes` 预览 SVG 路径/起终点不同且里程说明为 `雾岭森林 · 4.63 km · 约 1 分钟`；`#descentStart` 进入 `mist-descent` 单程；经探针调用真实 `finish()` 触发结算面板（`雾岭下行 · 单程穿越`、包含`行驶距离`、`完成 · 第 N 名`），未触发 `claim_entry`/`submit_result`/`save_upload`；`#exit` 回首页并恢复 `port`。**说明：冲线由注入探针设置 `hero.d/finish` 后调用真实 `finish()`，不是完整自然驾驶；连续驾驶物理由既有 Node 测试覆盖。**
  - 每日入口：受控当前赛题 `R1-000LFVQ`/小雨正常加载，开始/分享可见，登录态显示公开影子授权/管理入口、未登录隐藏；无提交调用。
  - 旧杯赛：三站旧档站次显示 `熔芯裂谷→落日海湾→赤岩峡谷`，六站显示 `熔芯裂谷→夜港高架→落日海湾→极光冰原→赤岩峡谷→星环天际`；继续六站载入 `port`（rounds 仍 1），继续三站载入 `bay`；暂停后真实 `#again` 重开仍为同一地图、不增轮次、旧档内容不变。
  - 地图码/收藏：载入 `R1-0000016`、`R2-H-0000016` 后代码/随机身份/名称与基线一致；收藏写入 `nightshift-maps-v1` 并保留旧收藏 `R1-0000001`（3 项）；地图册可再次打开并列出收藏。
  - 账号：登录态合成会话资料正确；未登录执行合成 `10007/H6FBx8` 登录成功并退出；退出清除会话且旧生涯档保持不变；全流程无脚本异常/无横向溢出。
- **B 本地 `file://` + 断网（3 项）**：三视口直接打开未注入探针的实际 `overdrive.html`，中止全部 http/https 并设 `context.setOffline(true)`（`navigator.onLine===false`）：首页/开始按钮可见、无外链样式、账号/每日入口隐藏；闭环普通比赛可启动/暂停/退出；`#moreModes` 雾岭预览可见、可启动为单程、暂停文案含 `雾岭下行` 与 `单程穿越`、退出恢复 `夜港高架`；无脚本异常。
- 截图（`shots/`，未入库）：`root-anon-home.png`、`root-auth-home.png`、`root-anon-mist-preview.png`、`root-anon-cup.png`、`root-anon-mapbook.png`、`root-anon-daily.png`、`root-auth-daily.png`、`root-auth-cup.png`、`root-auth-mist-preview.png`、`root-auth-mapbook.png`、`file-offline-portrait-home.png`。

### 6. 未执行事项与已知限制

- 以下为发布前阶段（13:28–13:45）时的边界，随后已按授权完成压缩构建、提交推送与部署（见第 7 节）：当时未生成 `.deploy-overdrive` 新产物、未运行实际部署构建、未提交/推送/部署、未写入线上数据；全程未修改任何真实账号存档、密码、收藏或杯赛数据。
- 未验证真实云端/真实账号/真实 CDN/真实 GPU、实体手机、微信内置浏览器与原生分享；浏览器均为桌面 Chrome 视口模拟；`file://` 与断网为页面级路由中止 + offline 模拟。
- 发布前阶段未运行全部既有浏览器测试；随后已补跑 `b2-mist-descent-browser.cjs` 完整自然驾驶 48/48（第 7 节）与发布后线上精简检查 52/52（第 7 节）；Node 除 17 项针对性回归外，发布前另执行了全部 40 个迁移抽取标记的既有测试（40/40）。
- `AGENTS.md` 既有改动保留未提交（哈希 `a473297e…`）；本批改动与证据随后已在 `a2cef9e` 提交推送（第 7 节），发布记录另提交。


### 7. 发布与线上验证（2026-12-25 14:05 GMT+8）

- 发布前补跑雾岭下行完整自然驾驶 `tests/b2-mist-descent-browser.cjs --part=drive`：**48/48**（三视口 × 登录/未登录，真实键盘+产品主循环，终点 57.961541s / 4.63 km / 第 6 名 / `finishCalls=1`）。
- 既有测试抽取标记核对：40 个仅迁移标记的测试断言数量未变；首轮命令缺失（exit 127）、第二轮 12 个旧基线抽取标记失败均已保留证据，修正测试抽取回退后 **40/40**。`overdrive-assembly` 24/24、`map-catalog` 通过。
- 部署前压缩：`package.json` 固定 terser 5.51.4 / csso 5.0.5；`tests/build-deploy.cjs` 压缩 HTML 外壳与 CSS/JS 内联块。根入口 410,723 B → 部署产物 **298,199 B（-27.4%）**，gzip 109,789 B，SHA-256 `e5f38382…`；`tests/deploy-artifact-check.cjs` 离线压缩产物冒烟 20/20（首轮动态 SDK 断言问题已留证并修正测试）。
- 提交 `a2cef9e` 推送 `origin/master`；复用应用 `wbapp_pq3cvTrWXlXG5n1SZoB8z1` 部署 `verified=true`，线上 HTML 200 / 298,199 B 与产物哈希一致；线上精简检查 **52/52**（三视口 × 登录/未登录：部署版本、首页六图切换、雾岭预览/启动/暂停/退出、账号、每日入口；写类 RPC 0、测试账号真实登录后均退出撤销会话）。
- 未验证：实体手机/微信内置浏览器/真实移动 GPU/原生分享；未修改真实账号存档/密码/成绩。详细证据与边界见[发布记录](../discussions/2026-12-25-map-catalog-release.md)。
