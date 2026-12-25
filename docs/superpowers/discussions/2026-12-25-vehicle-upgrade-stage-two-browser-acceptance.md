# 赛车升级第二阶段首版：浏览器验收、问题修复与复验

2026-12-25 · WorkBuddy 验收记录。依据 [项目约定](../../../AGENTS.md)、[世界巡回与后续范围](2026-12-25-overdrive-world-tour.md)、[第二阶段计划](../plans/2026-12-25-vehicle-upgrade-stage-two.md) 与 [Codex 实现记录](2026-12-25-vehicle-upgrade-stage-two-implementation.md)。本轮按实现记录末尾的“一次性验收”执行浏览器验收，并修复发现的问题；**仅验收、修复与重新组装根入口，未构建部署产物、未提交、未推送、未部署、未写入线上数据**。第三阶段既有/新增音效优化尚未实施。

## 实际环境与边界

- 浏览器：桌面 Chrome `159.0.8154.113` headless，Playwright `1.66.0`，WebGL2 走 SwiftShader 软件渲染。**均为桌面 Chrome 视口模拟，不是实体手机实测，也不代表真实移动 GPU/弱网设备表现。**
- 视口：竖屏 `375×667`、横屏 `667×375`、PC `1280×800`，登录/未登录全覆盖；地图/离线流程另在 `375×667` 进行。
- 账号与数据：统一使用**合成账号**（内存模拟登录态：`account_no=10007`、昵称 `合成车手`、受控内存 SDK/合成会话）与隔离 `localStorage`；未连接真实云端、未登录真实账号 `10007`、未修改其真实存档/密码/成绩，未调用任何线上写接口。每日挑战只使用内存 `claim_entry` 桩（未提交成绩）。
- 测试探针：仅在 Playwright 内存响应中注入只读状态探针、固定步长 `update/simulate` 推进、主循环暂停开关、WebGL 着色器/`modelRow` uniform 与 Audio 振荡器观测；根入口由组装器重新生成，未包含任何探针。
- 完赛流程：`race`/`cup` 脚本用真实 DOM 点击/键盘完成选车、开赛、暂停、继续、重开与结算，再用测试夹具把英雄车定位到终点线前 8 m 并由游戏自身物理 `update/simulate` 判定冲线（未直接写成绩、名次或结算结果）；`natural` 脚本则用真实键盘事件 + 完整渲染实跑整条上海单程。两套方法在记录中分别标明。

## 发现的问题与修复

1. **雷霆（N04）近景新增件被重型侧舱遮挡（真实产品视觉问题）**：对照 HEAD 旧版车库截图，首版 `N04` 前视与 HEAD 逐像素无差异（差异 0 像素）、侧/后视仅 50/17 像素轻微差异；首版通用近景细节被重型侧舱包覆，未能体现“既有六车模型饱满度/细节优化”的目标。在 `src/overdrive/game-vehicles.js` 的 `near` 分支为 `originalId===3` 补充雷霆专属外侧护板（`pod`）、散热脊、前后端识别条与红色灯条；仅影响 LOD1/LOD2，LOD0 几何不变、碰撞尺寸不变、旧六车性能不变。`node tools/assemble-overdrive.cjs --write` 重新组装后，与 HEAD 基线差异升至前视 866/侧视 1108/后视 426 像素，画面无穿模、喷口与轮廓完整。复验车库套件 **251/251**。
2. **验收脚本自身的预期/时序问题（非产品缺陷，均保留失败证据）**：
   - `gallery` 首轮：账号入口断言误读 `aria-label`（应读 `#accountLabel` 文本）、HEAD 基线页未先点开车库即尝试点 `#resetView`；首轮日志保留为 `gallery-run1.log`（异常前仅有 4 条该断言失败）。第二轮三车对照发现 N04 无差异（`gallery-run2.json/log`，249/251）；修复 N04 后三轮仅余“变化区域”检查的底部 1px 边界告警（`gallery-run3.json/log`，250/251；实为 N04 正面展台底部 10 个倒影像素落在元素最后一行，车体完整），调整断言为允许底部 1px 倒影/抗锯齿、仍保留左/上/右安全边距后最终 **251/251**。
   - `data` 首轮脚本遗漏 `let r` 判题变量（`data-run1.log`）；第二轮仅一处循环起点预期写反（存档初值为 77，应检验 `77→99→01` 而非 `01→77→99`，`data-run2.json/log`，62/63），修正后 **63/63**。
   - `race` 首轮（`race-run1.json/log`，99/107）：部分低帧率帧画面在固定等待 260 ms 内还未完成渲染导致 `modelRows` 采样为空、固定 650 ms 帧统计为 0、PC 首次冷启动渲染切换 5.5 s 触发脚本自设的 2 s 上限；改为等待实际渲染帧/GL uniform 后再采样、取消不适用于 SwiftShader 冷启动的 2 s 上限（保留 `<15 s` 防卡死上限并记录原值），复验 **107/107**。
   - `content`：首轮点击被折叠工具栏隐藏的 `#sound` 超时（`content-run1.log`）；第二轮 `audioProbe` 漏传 `page`（`content-run2.log`）；第三轮 38/40（`content-run3.json/log`）仅因将每日 `dailyRun.id` 当成赛题数字 id，实际为挑战提交 UUID（`mapCode=challenge` 与规则均正确），改为校验非空 id + `mapCode` + `climate` 后 **40/40**。
   - `cup` 首轮（`cup-run1.json/log`，30/34）仅把旧图名预期写成“冰原环道”，实际第二站为“极光冰原”；修正预期后 **34/34**，车号/领奖断言全部保留。
   - `map-catalog-browser` 首轮（`map-catalog-browser-run1.log`，132/138，6 个视口/登录组合均同一项失败）：测试仍断言 7 图目录（止于 `mist-descent`），未包含第一阶段已追加的 `shanghai-dawn`；实际运行状态显示 `catalog` 为八图、`courses` 仍为旧六图且地图魔法值正确。该断言来自上海第一阶段之前的旧测试，更新为新目录 `port,bay,ice,mesa,orbit,rift,mist-descent,shanghai-dawn` 并保留旧六图视图断言后复跑 **138/138**。未放宽产品断言。
   - 所有失败都未删除或放宽产品功能断言；仅修正测试自身的选择器、等待时机、字段预期、过时地图目录预期与软件渲染上限说明。

## 当前源码与根入口

- 根入口由 `node tools/assemble-overdrive.cjs --write` 重新组装：**425,460 B / SHA-256 `a66d2249a8d380a7f82c63654a1c3404a4f120d3f396b33717ff0317c0ff40d4`**（相对 Codex 首版 424,695 B / `6ff9f9f8…` 增加 N04 近/中景几何）；`node tools/assemble-overdrive.cjs --check` 通过。
- `tests/overdrive-assembly.cjs` 未运行、未更新其上海阶段入口哈希常量；该文件包含未经本轮授权的内存压缩预检步骤，其常量也不应被当作本阶段逐字节一致结论。本轮未构建 `.deploy-overdrive/index.html`（仍为上一版 `49921df9…`），未改动 `AGENTS.md`（`a473297e…`）。
- 未提交、未推送、未部署。`git diff --stat` 见源码与测试改动；新增验证脚本均在 `tests/vehicle-stage-two-*.cjs`，证据均在 `docs/superpowers/evidence/vehicle-upgrade-stage-two/`。

## 浏览器验收结果

### 1. 车库八车多角度/颜色/车号与旧版对照——`gallery` 251/251（188.0s，67 张截图）

- 三视口 × 登录/未登录：每组合逐辆选过 `A01/S02/D03/N04/X05/Z06/L07/V08`；核对代码/名称/定位/四项评分（与 `setups` 一致）、8 步当前指示、默认车号与 `decalNumbers` 映射、车漆 8/尾焰 7 色块可见性与解析中不可见项、车库主操作命中与 ≥44px、无横向溢出、返回首页正常、页面异常 0。
- 默认车号：旧六款 `01–06` 对应纹理行 `0–5`；`L07 流岚` 默认 `07` 行 `8`，`V08 远航` 默认 `08` 行 `9`；未购 77/99 时车库编号切换按钮隐藏。WebGL 着色器 14 个、程序 7 个，全部编译/链接成功，`getError()` 全 0、无上下文丢失。
- 多角度截图：`gallery/shots/g-<车>-{front,side,rear,rear-nitro,top}.png`（375 竖屏，含氮气尾焰近景）、`l-*-{front,rear}.png`（667 横屏）、`pc-*-front.png`（1280 PC）、`g-L07/V08-custom-color.png`（自定义涂装/尾焰试色）、`g-V08-zoomout.png`（最小缩放远景）；联系表 `gallery/contact-current-all8.png`、`contact-landscape-pc-front.png`。
- 旧版对照：以 `git show HEAD:overdrive.html` 作为旧六车基线，同条件抓取 `A01–Z06` front/side/rear 截图并做像素差分；旧六车三角度均有可见差异（最终 N04 前/侧/后 866/1108/426 像素），车体均在画面内，未发现穿模、喷口遮挡、结构断裂或明显失真。联系表 `gallery/contact-old6-head-vs-current-front.png`、`...-rear.png`。`L07`（前掠翼+青色识别件）与 `V08`（宽体桥翼+金色饰件）在车库及辐射/赛道画面中轮廓、颜色明显可区分；新车型不属于 AI 阵容，正常比赛远景 LOD0 仅经网格/镜像路径与测试渲染观察，见“未验证/限制”。

### 2. 合成旧档、77/99 权限、保存刷新与恢复——`data` 63/63（131.1s）

- 旧档：`selected:5` 旧六车选中、旧车号 77/99、旧配色 `[1,2]` 保留；未拥有 77/99 时旧车号 6/7 回退为原厂号；无 `owned` 时特殊涂装/日冕金不可见；损坏/短数组/非法类型均安全回退且新车型默认 07/08；已购 77/99 且合法时旧六车与新车的 6/7 同时保留。
- 权限：仅购 77 时车型选项分别为 `[01,77]` / `[77,07]` / `[77,08]`，循环只出现 77 与对应原厂号且渲染行跟随；同时拥有 77/99 时旧车循环 `01/77/99`、流岚 `07/77/99`、远航 `08/77/99`，渲染行分别为 `0/6/7`、`8/6/7`、`9/6/7`，无串号。
- 保存/刷新/合成恢复（登录与未登录 × 两款新车）：车库选车+自定义涂装/尾焰+动态预览 → `#useCar` 写 `nightshift-garage-v1`（`selected`、`custom`、`numbers` 长度 8 且旧六项不变）；刷新后保持；把合成 `nightshift-*` 键快照导入全新隔离上下文后仍恢复且 GL 纹理行正确。

### 3. 三视口开赛/暂停/重开/完赛与地图/离线——`race` 107/107（230.7s，17 张截图）

- 三视口 × 登录/未登录，轮换 `L07`/`V08` 各 3 次：真实车库选车并保存、真实 `#start` 开赛；六车阵容均为 `[所选车型, 1,2,3,4,5]`（无重复、无第七车），英雄属性角色分别为“轻量”/“巡航”，AI 按各自车型属性设置；比赛车号纹理行集合为 `{1,2,3,4,5,8}` 或 `{1,2,3,4,5,9}`，无串号。
- 真实 `Escape` 暂停（面板文案“比赛已暂停”、继续/重开/返回可见）→ `#resume` 恢复计时 → 暂停后 `#again` 重开（计时/里程重置、保持新车与图/天气）→ 冲线结算“冠军/冲线”、总用时、再跑一场保持新车 → 退出返回首页且原地图/天气/选车保持。全程页面异常 0、WebGL 错误 0、着色器 14/程序 7 全成功。
- 切车耗时（375/667/1280 实测含首帧冷启动）：后续切车约 23–550 ms（PC 首帧着色器/缓冲冷启动约 5.5 s，已单独记录说明，非稳态帧耗时）。
- 地图：上海/雾岭预览文案与路径、切图耗时（上海约 183–334 ms、雾岭约 852–1044 ms，随冷/热态波动）、LAPS=1、六车阵容、暂停/重开/退出恢复原图与天气；随机图生成 R1/R2 码并开赛道；`offline`（阻断 CDN）与 `file://`（本地入口）均可选新车、开赛并推进里程；`file://` 下上海与离线远航流程无页面异常。

### 4. 性能、音色、计时/旧影子/每日挑战——`content` 40/40（67.6s）

- 受控直道基准（暂停主循环、真实物理固定步长、清空对手与加速带，m/s）：

| 时间 | A01 基准 | L07 流岚（轻量） | V08 远航（巡航） |
| ---: | ---: | ---: | ---: |
| 0.5 s | 10.50 | 12.71 | 9.40 |
| 1 s | 21.00 | 25.41 | 18.80 |
| 4 s | 74.74 | 75.57 | 73.54 |
| 10 s | 78.00 | 76.95 | 80.52 |

  方向与评分一致：流岚起步加速更快、极速较低；远航加速较缓、极速最高；A01 介于两者。
- Audio 图/振荡器观测（**非实体扬声器实听**）：车库怠速 `A01 88Hz / L07 106Hz / V08 80Hz`（`engines[model][0]*2`）；比赛引擎 `L07 core=triangle rotor=sine 实测比值 2.36`、`V08 core=triangle rotor=sawtooth 1.74`、`A01 2.02`；三个场景活动声源峰值 19–25（未异常叠加），退出首页后引擎振荡器残留 0。
- 单圈计时与旧影子：合成 `nightshift-trial-v2-port` 28.5 s 影子载入后，选中流岚进入计时仍为 `setups[0]`（“均衡”，LAPS=1、单车），与 A01 计时直道 4 s 样本误差 <0.02 m/s；英雄与旧影子均以车型默认号 `07`（行 8）渲染，退出后合成影子记录 28.5 s 未被改写。另验证已购 77 设置到流岚时：英雄显示 `77`（行 6），旧影子仍按车型默认 `07`（行 8），记录并说明影子不复制自选特殊号这一既有设计。
- 每日挑战：合成 `R1-000LFVQ / clear` 预览、领取凭证（内存桩）后，流岚/远航分别以 `经典规则 (v1)`、`setups[0] 均衡`、单车阵容、默认行 8/9 进入；RPC 仅 `current_challenge / my_rank / claim_entry`，无 `submit_result` 或写类调用。

### 5. 杯赛续赛与领奖车号——`cup` 34/34（58.8s，6 张截图）

- 合成 3 站杯赛已完成 2 站（玩家两站第一），从首页徽标“继续赛程”进入 → 显示“第 2 站完成 · 总排名第 1 名”、下一站“星环天际”（第 5 图 orbit）→ 继续第 3 站并保持所选新车 / 六车阵容 / 角色；冲线后保存第 3 站记录（`car`、`number`、`paint`、`flame`），打开冠军领奖“总冠军 / 流岚或远航”，GL 实际渲染车号行与保存车号一致：
  - `L07-07`（默认 07）→ 行 `8`，`V08-08`（默认 08）→ 行 `9`；`L07-77`（已购 77）→ 行 `6`，`V08-99`（已购 99）→ 行 `7`。
  - `L07-07` 退出并刷新后重新打开锦标赛，仍显示冠军展示且领奖车号行 `8` 不变；写类 RPC 0、页面异常 0。联系表 `race/contact-cup-prizes.png`。
  - 说明：杯赛领奖截图由测试夹具定点跳到冲线并跳过动画，HUD 画布可能残留测试跳帧产生的倒计时数字；领奖文字、积分与 GL 车号纹理已通过 DOM/uniform 观测单独核对，不代表正常真人完赛动画画面。

### 6. 两款新车上海单程自然驾驶——`natural` 15/15（161.7s）

真实键盘 `ArrowLeft/Right/Space` + 完整渲染（SwiftShader 软件渲染，非实体手机）：

| 车型/场景 | 游戏内完赛 | 墙钟耗时 | 切图 | 帧间隔（rAF）中位 / P95 / 最大 | 主循环 JS 回调中位 | 碰撞 / 转向操作 / 加速带 |
| --- | ---: | ---: | ---: | --- | ---: | --- |
| L07 竖屏 未登录，中途暂停再继续 | 62.36 s | 76.7 s | 665 ms | 200 / 416.6 / 1183.4 ms（331 帧） | 1.0 ms | 4 / 66 次 / 0（本走线） |
| V08 竖屏 登录，中途暂停后重开 | 55.72 s | 69.7 s | 806 ms | 200 / 300.1 / 850.0 ms（339 帧） | 1.1 ms | 2 / 65 次 / 0（本走线） |

- 两车均完整驶完 4.79 km 上海单程（`完成 · 第 N 名` 结算、里程 4.79 km）；暂停面板/继续、暂停后重开（计时里程重置并保持上海与新车）、结算后 `#again` 再试、退出返回首页并恢复原图/天气/所选车均通过，页面异常 0、WebGL 上下文正常。
- 截图：`race/shots/natural-*.png`；`race/contact-race-shots.png` 汇总比赛/地图/自然/领奖截图。
- **帧耗时说明**：SwiftShader 下 rAF 间隔是实际帧节奏主指标（约 5 fps、中位 200 ms）；主循环 JS 回调仅 1 ms 级，渲染开销主要在软件 GPU 进程。首帧/冷启动/切图出现 0.3–5.6 s 尖峰（着色器/缓冲首次编译上传）。这些数字只描述本机无头软件渲染，不代表实体手机或真实 GPU 性能。

## 回归测试结果

- Node：22 项定向回归全部退出码 0（`regressions/node.log`）：`vehicle-stage-two`、`vehicle-stage-two-mesh`、`map-catalog`、`shanghai-dawn`、`shanghai-entry`、`shanghai-mesh`、`shanghai-audio`、`b2-race`、`b2-entry`、`b2-season-compat`、`a5-trial-entry`、`a5-handling-baseline`、`a5-v2-physics`、`daily-challenge`、`account-save-ui-logic`（9/9）、`c-chapter-storage`、`c-chapter-progress`、`c-chapter-objectives`、`c-chapter-flow`、`elimination-compat`、`b3-checkpoint-compat`、`b3-pursuit-compat`。八款车三档 LOD 顶点数（`vehicle-stage-two-mesh`）：`A01 3036/5688/10536`、`S02 2370/4302/7662`、`D03 3066/4806/7830`、`N04 3876/8292/15684`、`X05 3276/6456/11592`、`Z06 2484/4608/8400`、`L07 3108/5928/10776`、`V08 3138/5046/8070`（均有限有界；N04 仅 LOD1/2 因本轮补丁增加，LOD0 不变）。
- 浏览器回归（全部退出码 0，历史目录已先备份、结果复制到 `regressions/round-results/` 后完整还原，`git diff docs/superpowers/evidence` 为空）：

| 套件 | 结果 | 说明 |
| --- | --- | --- |
| `nonrace-interface-optimization` | 351/351（171.2s） | 非比赛界面与车库/账号/每日布局 |
| `scroll-hint-verification` | 120/120（41.7s） | 指南/生涯滚动提示 |
| `nonrace-screenshot-polish` | 126/126 | 截图细节调整布局 |
| `weekend-cup-browser` | 99/99（138.6s） | 周末三站杯入口/榜单/状态矩阵 |
| `map-catalog-browser` | 138/138（62.1s） | 首轮 132/138（旧七图断言），更新八图目录预期后通过 |
| `b2-mist-descent-browser --part=drive` | 48/48 | 雾岭单程连续驾驶，输出在独立 `regressions/b2-mist-descent/` |
| `a5-trial-entry-browser` | 279/279 | 单圈计时入口与合成云快照 |
| `c-career-browser` | 348/348 | 生涯章节流程（入口哈希 `a66d2249…`） |
| `top-menu-bar` | 91/91 | 顶部工具栏与声音菜单 |
| `username-toolbar` | 42/42 | 用户名/工具栏 |
| `portrait-zoom-button` | 63/63 | 竖屏缩放/返回按钮 |
| `nonrace-layout` | 116/116（4 视口 × 29） | 短/竖/横/PC 入口与弹窗可达 |
| `account-ui` | 通过（退出码 0） | 账号 UI/URL 卫生/离线降级 |
| `daily-page` | 通过（退出码 0） | 每日挑战页面流程 |

- 历史未跑/不适用：`tests/overdrive-assembly.cjs` 按本轮指令未运行（含内存压缩预检，且其常量是上海阶段入口基线而非本阶段）；`tests/submit-result-concurrency.cjs` 仍依赖缺失的隔离 PostgreSQL 环境 `/tmp/od-pg-test/node_modules/pg`，不计为通过；未运行 `deploy-artifact-check`/部署产物检查（未构建部署产物）；`full-decomposition-final-acceptance` 的旧入口逐字节断言不适用于本阶段，未改记为通过。

## 未验证项与限制

- **实体手机、真实移动 GPU/低端机、微信内置浏览器、真实触控与硬件旋转、真实软键盘**未验证；全部浏览器验证均为桌面 Chrome 视口模拟 + SwiftShader 软件渲染。
- **实体扬声器听感**未验证：音色仅通过 Web Audio 图/振荡器类型、频率、峰值声源数和退出残留验证；未做真实音频设备听感或长时间运行耐久验证。
- **真实云端/账号**未验证：合成账号/内存 SDK/隔离存储只证明客户端读写与界面行为，未验证真实 `10007` 云存档、跨设备同步、平台快照容量或旧版客户端写回导致的新车型丢失风险（实现记录中的回退风险仍成立，回退前需保存可恢复完整存档）。
- **真人驾驶手感与赛事平衡**未评估：自然驾驶由脚本按探针转向/氮气完成，性能比较为受控直道/物理步进结果，不等于真人竞技平衡结论。
- **新车型远景 LOD0 画面**：正常流程新车型仅作为英雄/影子使用（英雄常驻 LOD2、影子 LOD1），AI 不采用新车型；LOD0 通过共享网格几何/顶点数检查与软件渲染路径间接确认，未在真实移动设备上抓取 LOD0 新车型画面。
- 未运行全量历史套件；本轮定向范围见上节。未构建、提交、推送、部署或写入线上数据。

## 证据索引

- 基线：`evidence/vehicle-upgrade-stage-two/baseline.json`
- 车库：`gallery/gallery.json`、`gallery.log`、首轮失败 `gallery-run1.log`、`gallery-run2.*`、`gallery-run3.*`、`gallery/shots/`（PNG 本地留存不入库）、`gallery/contact-*.png`
- 数据：`data/data.json`、`data.log`、失败 `data-run1.log`、`data-run2.*`
- 比赛/地图/离线：`race/race.json`、`race.log`、`race-run1.*`、`race/shots/`
- 性能/音色/计时/每日：`race/content.json`、`content.log`、`content-run1/2.log`、`content-run3.*`
- 杯赛：`race/cup.json`、`cup.log`、`cup-run1.*`
- 性能补充：`race/perf.json`、`perf.log`
- 自然驾驶：`race/natural.json`、`natural.log`
- 回归：`regressions/node.log`、`regressions/*.log`（含 `map-catalog-browser-run1.log`）、`regressions/round-results/`、`regressions/b2-mist-descent/`
