# 云存档使用体验优化（2026-12-21）

> 状态：**首轮已上线；线上验证发现"摘要一致误判"缺陷 → 第二轮修复已实现、全量回归通过（42/42 + 全回归）、已部署上线（产物 `c3444193…`）、已提交推送 `c090109`**。用户要求基于现有 WorkBuddy 托管 PostgreSQL + 云 SDK + 静态托管优化云存档体验，不引入常驻服务或定时任务；先梳理现有行为与最小方案，再实现、测试、更新文档。不涉及生产迁移，未引入常驻服务/定时任务。仅改 `overdrive.html`（账号面板 CSS/HTML + 存档逻辑），新增 `tests/cloud-save-ux.cjs`；玩法、账号登录/改密/恢复码、每日挑战、离线游戏、服务端 SQL/RPC 均不变。

## 一、现有行为核对（事实基线）

### 1. 存档快照范围
`collectSave()`（overdrive.html 5785–5797）收集所有 `nightshift-` 前缀键，**白名单排除 4 键**：
- `nightshift-account-session`、`nightshift-account-profile`（登录信息与资料）
- `nightshift-daily-player`（游客榜单身份）、`nightshift-daily-queue-v1`（待提交队列）

实际纳入：`nightshift-career-v1`、`nightshift-difficulty-v1`、`nightshift-garage-v1`、`nightshift-cup-v1-<size>`、`nightshift-record-v1*`、`nightshift-trial-v1*`、`nightshift-maps-v1`、`nightshift-screen-flip-v1`、`nightshift-mix-v1` 等。`applySave()`（5798–5808）镜像同一排除集合，仅写回字符串值。

### 2. 冲突检查
服务端 `save_upload`（迁移 006）用乐观锁：`p_expected_version` 与云端 `version` 不符返回 `STALE_EXPORT`；旧版入 `cloud_save_history` 保留最近 5 版。`save_download` 返回 `status=OK/EMPTY`、`version`、`updated_at`、`payload`。前端 `acUpload` 仅做一次 download 取版本 + 一次 upload，`STALE_EXPORT` 时只提示"关闭后重新打开面板再试"。

### 3. 缺陷清单（对照目标）
| # | 缺陷 | 证据 |
| --- | --- | --- |
| 1 | 无本机/云端进度状态展示，无保存时间、无云端版本 | 面板仅 `accountMeta` 显示登录身份 |
| 2 | 分歧无双向选择、无双方摘要与后果 | `acUpload/acRestore` 仅单行 confirm 文本 |
| 3 | 恢复前无强制备份、无撤销 | 只有手动 `acExport`；`applySave` 直接覆盖 |
| 4 | `STALE_EXPORT` 后不重新展示最新信息 | 5948 仅提示重开面板 |
| 5 | 无离线状态与联网恢复提示 | 仅 daily 模块监听 online（5544） |
| 6 | 恢复提示"刷新后生效"，但游戏内存变量（`records`/`career`/`bookData`）不会更新，确实需刷新 | 5959 + 4422/4556/4432 |
| 7 | `collectSave` 外层 try 吞读取失败；`applySave` 单键 setItem 无 try，存储写满会部分写入 | 5795/5805 |
| 8 | `applySave` 只写快照存在的键，本机独有键保留（非删除语义）——需在 UI 明示 | 5801–5806 |

### 4. 已具备、沿用不改
- 会话/资料/游客身份/待提交队列的排除集合（5791/5803）——这是敏感数据保护的正确基础。
- 服务端乐观锁与 5 版历史——无需新增表/RPC/迁移。
- 离线可玩、每日挑战、账号登录/改密/恢复码——不触碰。

## 二、最小可用方案（逐目标）

**核心原则**：全部在前端 `overdrive.html` 账号 IIFE 内实现；备份存本机 localStorage；不做自动合并、不做静默覆盖、不做自动覆盖（登录/完赛只提示可检查）。

### 目标 1 · 状态展示
登录态账号面板新增 `#acSyncStatus` 区块，两栏展示：
- **本机**：最近保存时间（取参与存档键中最大的 `mtime`，新增轻量元信息键 `nightshift-save-meta-v1` 记录每个存档键写入时刻，仅本次方案引入的非快照键）、生涯摘要（LV / 比赛数 / 胜场 / 积分）、车库摘要（已拥有外观数 / 当前车号）、成绩摘要（记录数 / 计时赛最佳数 / 地图收藏数）。
- **云端**：版本、保存时间（`updated_at`）、同样三项摘要（从 `payload.data` 的存档键解析）。
摘要从各存档键 JSON 解析，失败/缺失键显示"—"并计入"未识别项"，不影响展示。

### 目标 2 · 分歧双向选择
打开账号面板且已登录时拉取 `save_download`，计算本机快照摘要与云端摘要，比对 `p_payload_hash`（本机用 `sha256hex(JSON.stringify(collectSave()))` 口径需与服务端 hash 一致，故统一由服务端 hash 比较不可行——改用**摘要字段逐项比对**判定"可能不同"，并对双方摘要文本做严格相等比较作为一致/分歧依据；不做字节级合并）。三种状态：
- 云端 EMPTY → "云端暂无存档，可上传本机进度"；
- 双方摘要一致 → "本机与云端进度一致"；
- 不一致 → 显示"进度不同"警告 + 两个并列按钮："上传本机进度（覆盖云端）" / "使用云端进度（覆盖本机）"，各自 confirm 展示双方摘要与后果清单。

### 目标 3 · 恢复前备份 + 撤销
新增备份键 `nightshift-save-backup-v1`（前缀 `nightshift-` 会被 collectSave 收集 → 必须加入排除集合，避免备份被再次上传/恢复）。备份内容：`{at, cloud_version, snapshot:collectSave()}`。恢复流程：
1. 写入备份 → **立即读回校验**（`JSON.parse` 且 `snapshot.format` 正确、键数一致）；
2. 校验失败（含 QuotaExceeded）→ 中止，不覆盖，提示"备份失败，本机未改动"；
3. 成功后才 `applySave`；完成后显示"撤销恢复"按钮；
4. 撤销：用备份 `snapshot` 再次 `applySave`，并给出结果提示。备份保留位置：本机 localStorage `nightshift-save-backup-v1`，范围=存档快照范围（不含登录/资料/游客身份/待提交队列）。

### 目标 4 · 上传冲突检查完善
保留服务端乐观锁。`STALE_EXPORT` 时重新 `save_download` 取最新版本/时间/摘要，**重新展示双方摘要**并让玩家选择：覆盖云端 / 改用云端 / 取消（不做自动覆盖）。上传前若本机摘要与云端一致，提示无需重复上传。

### 目标 5 · 离线与联网提示
- 面板打开/操作前检查 `navigator.onLine`：离线时禁用上传/恢复并提示"离线中，可继续游玩；联网后可检查同步"。
- 监听 `online`：若已登录且存在未决分歧或上次因离线失败，提示"网络已恢复，可打开账号面板检查同步状态"，不自动覆盖。
- 登录后、`finish()`（完赛）后调用轻量 `checkSyncHint()`：仅在面板打开时刷新状态；否则记录待提示，不弹窗打断。

### 目标 6 · 恢复后体验
游戏内存变量无法即时同步（`records`/`career`/`bookData`/`mixPrefs`/`seasons` 均为 IIFE 内常量对象）。最小方案：恢复/撤销成功后**明确提示"需刷新页面生效"**并提供 `#acRefresh` 按钮触发 `location.reload()`；不谎称即时生效。测试验证刷新后各摘要与备份/云端一致。

### 目标 7 · 原子性与范围保护
- `collectSave` 改为逐键 try + 记录失败键到 `meta`；有失败键时中止上传并提示，不上传不完整快照。
- `applySave` 改为两阶段：先读回校验所有键值可写（含字符串类型），再写入；写入失败立即回滚本次已写键（用写前快照），抛错让调用方提示"恢复失败且已回滚，本机未改动"。杜绝部分写入被报告为完整恢复。
- 排除集合扩展为 5 键（新增备份键），并抽出常量 `NON_SAVE_KEYS` 供 collect/apply/摘要共用。
- 登录信息、游客榜单身份、待提交队列不得被覆盖——测试逐一断言三键恢复前后不变。

### 目标 8 · 兼容性
账号登录/改密/恢复码、每日挑战、普通离线游戏均不改；现有测试（account-ui、logged-in-ui、daily-share*、game-account-cloud-save*、portrait-zoom/全量回归）须继续通过。

## 三、数据结构与接口

- 新增非快照元信息键 `nightshift-save-meta-v1`：`{"keys":{"<存档键>":"<ISO 写入时刻>"}}`，由 `saveBest()` 写入时同步更新（仅参与存档范围），用于"最近保存时间"。该键本身加入排除集合。
- 备份键 `nightshift-save-backup-v1`：`{"at":"ISO","cloud_version":n,"snapshot":<collectSave 结果>}`。
- 摘要结构 `{lv, races, wins, credits, garage, records, trials, maps, unreadable}`；`garage` 为"已拥有外观数"，`records/trials/maps` 为键/条目计数。
- 不新增 RPC、不改 SQL、不新增表；沿用 `save_download`/`save_upload`。

## 四、不做什么（边界）
- 不做自动合并、不做跨设备自动覆盖、不做余额取最大/相加等语义合并。
- 不引入常驻服务、定时任务、后台轮询。
- 不修改账号/榜单身份/待提交队列的写入路径。
- 不使用真实玩家存档做覆盖测试；测试全部用合成键与内存/隔离环境。
- 未获授权不生成构建产物、不部署、不提交推送。

## 五、验证计划
新增 `tests/cloud-save-ux.cjs`（内存 mock SDK + 合成存档，桌面 Chrome 模拟视口，非实体真机）：
1. 空云档：状态显示"云端暂无存档"，上传走首次上传无覆盖确认。
2. 首次上传：云端版本递增，摘要一致判定生效。
3. 两设备分歧：构造不同摘要 → 显示两按钮 → 双方摘要与后果可见 → 选择覆盖方向。
4. 并发更新：mock `STALE_EXPORT` → 重新 download → 展示最新版本摘要 → 玩家重新选择。
5. 断网：`navigator.onLine=false` → 上传/恢复禁用并提示；`online` 事件 → 提示检查同步。
6. 存储不足：mock setItem 抛 QuotaExceeded → 备份读回失败 → 不覆盖；上传中止。
7. 恢复及撤销：备份成功 → 恢复 → 撤销 → 数据回到恢复前；刷新后摘要一致。
8. 部分写入回滚：中途 setItem 失败 → 回滚 → 提示失败而非"已恢复"。
9. 敏感键保护：session/profile/daily-player/queue 在备份/恢复/撤销前后不变。
10. 布局：竖屏 360×540、402×776、横屏 776×402、PC 1280×800 下状态区与按钮可达、无溢出。
11. 登录态/未登录态：未登录时不显示云存档状态区、不触发 RPC。

另运行全量相关回归：`account-ui`、`logged-in-ui`、`account-login-update`、`daily-share*`、`game-account-cloud-save*`、`portrait-zoom-button`、`nonrace-layout`、`device-verification` 等。

## 六、实现记录（2026-12-21）

全部在 `overdrive.html` 账号 IIFE / 主 IIFE 完成，未新增表/RPC：

1. **状态区**：登录后自动 `save_download`，`#acSyncPair` 并排展示本机/云端摘要（生涯 LV/场次/胜场/积分、车库外观、成绩与计时条数、地图收藏）、本机最近保存时间、云端版本与保存时间。摘要从各存档键 JSON 解析，无法解析显示"—"。`data-diff` 标记分歧。
2. **双向选择**：摘要比对判定一致/不同（不做字节级合并、不自动覆盖）；上传/恢复两个并列按钮，覆盖前 `acConfirm` 展示双方摘要、版本、后果清单。
3. **备份与撤销**：`nightshift-save-backup-v1` 存本机快照；恢复前写备份并读回校验（format + 键数一致），失败中止不覆盖；成功后显示"撤销上次恢复"与"刷新页面"；撤销用备份快照再次 `applySave`。备份范围明文展示。
4. **冲突复核**：`STALE_EXPORT` 时重新 `save_download`，弹窗展示最新云端摘要与本机摘要，明确"未执行覆盖"，让玩家重新选择，不自动覆盖。
5. **离线与联网**：离线判定以 RPC 可用性为准（`navigator.onLine` 在部分 WebView/offline 模拟不可靠，故不预禁用按钮）；RPC 失败时状态区显示离线提示、游戏画布仍可用；`online` 事件提示可检查同步。未登录/登录成功均不自动覆盖。
6. **恢复后**：游戏内存变量无法即时同步，明确提示"需刷新页面生效"并提供 `#acRefresh` 按钮，不谎称即时生效。
7. **原子性**：`collectSave` 逐键 try + 失败键列表，失败键非空则中止上传；`applySave` 预检 + 写前快照 + 失败回滚，杜绝部分写入被报告为完整恢复；排除集合扩为 6 键（新增 `nightshift-save-meta-v1`、`nightshift-save-backup-v1`），抽出 `isNoSave` 共用。
8. **时间戳**：主 IIFE `saveBest()` 成功写入后同步更新 meta 中该键时刻（失败不影响存档本身），供"最近保存时间"展示。
9. **兼容性**：保留 `acUpload/acRestore/acExport/acConfirm` 等既有 ID 与行为；既有测试全量回归通过。

## 七、验证记录

新增 `tests/cloud-save-ux.cjs`，**50/50 通过**（内存 mock SDK + 合成存档，桌面 Chrome 模拟视口，非实体真机/微信内核，未连接真实云端、未用真实玩家存档）：
- 空云档 + 首次上传（竖屏短 360×540、竖屏 402×776、横屏 776×402、PC 1280×800 四视口，16 项）；
- 两设备分歧（LV3 vs LV7）：状态 `data-diff=1`、双方摘要可见、覆盖确认展示版本/摘要/后果、上传后版本递增；
- 并发更新：mock `STALE_EXPORT` → 弹窗展示最新云端摘要、明确未覆盖、玩家重新确认；
- 恢复与撤销：备份写入成功、摘要覆盖、撤销回到恢复前、登录会话/账号资料/游客榜单身份/待提交队列四键恢复前后不变、备份键不被快照收集；
- 存储不足：备份键 setItem 抛 `QuotaExceededError` → 中止恢复、本机未改动；
- 断网：RPC 失败显示离线提示、画布仍在、无脚本错误；
- 部分写入回滚：中途 setItem 失败 → 回滚首键为原值、提示"恢复失败且已回滚"；
- 未登录态：登录面板可见、登录态存档区隐藏、不触发存档 RPC。

全量回归（含 account-ui、logged-in-ui、account-login-update、account-profile-isolation、account-save-ui-logic、game-account-cloud-save*、portrait-zoom-button、nonrace-layout、nonrace-visual-validate、text-selection-guard、wechat-longpress、daily-share*、device-verification）结论见执行记录。

**修复的测试/实现问题**：① 初版把 `acUpload/acRestore` 放进默认 hidden 的 `#acSyncChoice` 导致既有测试点击超时 → 改为始终可见；② 初版用 `navigator.onLine===false` 预禁用按钮，与既有 offline+mock 测试冲突 → 改为以 RPC 可用性判定离线；③ 并发场景测试先等 note 后点确认，但 note 在弹窗关闭后才设置 → 调整为先等弹窗验文案再点确认。

## 八、部署与提交记录

**代码提交（已授权）**：`0952d9e` 已推送 `origin/master`，`HEAD` 与远端一致；当时按用户选择仅提交推送代码，未部署、未生成构建产物。

**重建产物与发布（用户授权）**：用户后续要求"先重建线上产物并核对线上哈希"，随后确认发布。执行 `node tests/build-deploy.cjs` 重建产物：源码 322,299 字节 → 产物 319,642 字节 → gzip 116,782 字节。发布前核对：本地产物 `e256575d…`，线上游戏页仍为旧版 `8431a65f…`（上版微信长按修复），管理页 `e839b318…` 未变；新产物含 `acSyncPair`/`acUndoFoot`/`acRefreshSync`/`nightshift-save-backup-v1`/`nightshift-save-meta-v1` 标识，线上全无，确认差异来自本次优化。

发布到既有静态应用成功，`verified=true`，分享链接不变。发布后核对：线上游戏页 `e256575d…` 与本地产物完全一致、含全部云存档标识；管理页 `e839b318…` 未变。

**未验证边界**：实体真机触摸、微信内核、真实云端跨设备端到端（本轮测试为桌面 Chrome 模拟视口 + 内存 mock）；线上为发布后哈希与静态标识核对，未做真实账户端到端写入验证。

## 九、线上验证与第二轮修复（2026-12-21）

**用户要求**：验证已上线的云存档优化；重点检查"一致/不同"判定——摘要只展示部分字段，其他存档数据不同时不能仅凭摘要相同提示完整存档一致；用隔离测试数据在两套独立浏览器环境验证上传/比较/恢复/撤销/冲突提示，覆盖竖屏/横屏/PC 与登录/未登录态；不覆盖或删除账号 10007 现有云存档。

**发现并修复的缺陷（本地已改，未部署）**：原 `renderSync` 与上传确认弹窗用 `summariesDiffer()` 判定一致，该函数仅比 8 个聚合字段（lv/races/wins/credits/garage/records/trials/maps，其中成绩只是"条数"而非具体值）。因此当两端摘要相同但具体成绩值、难度、杯赛、未展示键不同时，会误报"完整存档一致"。修复：新增 `fullSaveDiff(localSnap,cloudPayload)`，对 `data` 中所有存档键/字符串值逐键比对（排除敏感键与元信息），摘要仅作展示；本机读取失败或云端数据异常返回 `null`（判为"不同"并置 `dataset.unknown=1`，禁止判一致）。`renderSync` 与上传确认弹窗均改用全量比对，并展示差异项数。报告口径从"摘要一致"改为"完整存档一致（逐键比对，含未展示的成绩值/难度/杯赛等）"。

**隔离测试数据方案（满足不碰 10007）**：Node 层共享"内存云"仅存在于测试进程，退出即销毁；虚构测试账号编号 `20000`，不连接任何真实数据库、不读写 10007 或任何真实玩家存档、无线上写入、无需清理线上数据。两套独立 Playwright BrowserContext 各自隔离 localStorage，通过 `page.exposeFunction` 桥接到同一 Node 内存云，模拟"同账号两设备"。测试脚本 `tests/cloud-save-live-verify.cjs` 已核对：除声明性注释外，无任何真实账号/线上端点/发布密钥引用。

**实际验证环境**：Playwright 驱动系统 Chrome（headless），桌面模拟视口——竖屏 402×776、横屏 776×402、PC 1280×800；内存 mock 云 + 合成存档。**非实体真机、非微信内核、非真实云端**。

**验证结果**：新增脚本 `tests/cloud-save-live-verify.cjs` **42/42 通过**，覆盖：
- 摘要相同但完整数据不同→判"不同"（diff=1，未误报一致）/ 完整相同→判"一致"（diff=0）；
- 两设备首次上传、分歧比较、恢复（备份含恢复前 LV7、提示刷新）、撤销恢复（回到 LV7）、敏感键（登录会话/账号资料/游客身份/待提交队列）恢复前后不变；
- 云端版本冲突 `STALE_EXPORT`→提示"已更新至第 N 版、未覆盖、请核对重试"，云端与本机数据均未被改动；
- 三视口 × 登录态/未登录态：登录面板与状态区可见性、未登录不触发存档 RPC、状态区在视口内、无脚本错误；
- RPC 失败→离线提示（不依赖 `navigator.onLine`）。

全量回归 17 个套件全部通过（含 `cloud-save-ux` 50/50、`logged-in-ui` 96、`daily-share-live` 56 只读真实账号、`text-selection-guard` 113、`wechat-longpress` 18 等）。修复后内联脚本语法检查通过。

**修复过程中的测试脚本问题（非产品缺陷）**：① 备份是嵌套 JSON（存档值被二次序列化转义），直接字符串搜索 `"xp":3000` 匹配不到 → 改为解析 `snapshot.data[career]` 取 xp；② 敏感键"前值"读取时机在 `setLocal` 之前导致基准错误 → 移到恢复前读取。

**未验证项**：实体真机触摸与微信内核、真实 PostgreSQL 跨设备端到端（真实网络延迟/并发/权限）、真实账户写入与撤销（本轮为同账号两设备内存 mock）、真实软键盘与硬件旋转、真实浏览器存储配额耗尽。10007 现有云存档未读写、未覆盖、未删除。

**提交与部署（用户授权）**：代码与文档提交 `c090109` 已推送 `origin/master`，`HEAD` 与远端一致。用户确认后重建产物：源码 324,412 字节 → 产物 321,755 字节 → gzip 117,498 字节，产物哈希 `c3444193…`。发布前线上为 `e256575d…`（首轮版本）、新产物含 `fullSaveDiff`(3)/`dataset.unknown`(1) 标识而线上全无，确认差异来自本轮修复。发布成功 `verified=true`、链接不变；发布后线上游戏页 `c3444193…` 与产物一致、含修复标识，管理页 `e839b318…` 未变。10007 现有云存档未读写。

**第二轮未验证项**：实体真机触摸与微信内核、真实 PostgreSQL 跨设备端到端（真实网络/并发/权限）、真实账户写入与撤销、真实软键盘与硬件旋转、真实存储配额耗尽。部署后仅做哈希与静态标识核对，未在真实账户上做端到端写入验证。
