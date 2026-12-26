# 第三阶段：音效优化浏览器验收、失败复盘与音频录制

## 状态与范围

本记录接续[第三阶段音效优化首版与本地验证](2026-12-25-audio-upgrade-stage-three-implementation.md)与[第三阶段计划](../plans/2026-12-25-audio-upgrade-stage-three.md)，完成用户要求的浏览器一次性验收、测试夹具/回归修复、真实浏览器音频录制与客观分析。**未改产品源码/物理/存档格式，未构建部署产物、未提交、未推送、未部署、未写入线上。** 根入口仍为 **426,228 B / SHA-256 `63e722d51c79a6c5ac585e921084c47eb01f5c17559f8fda6f1e0370627e9cad`**，`node tools/assemble-overdrive.cjs --check` 通过；`.deploy-overdrive/index.html` 保持上次发布版 `a2a32d15…`；`idea.md` 保留未跟踪，`AGENTS.md` 未改动。未运行包含部署压缩预检的 `tests/overdrive-assembly.cjs`。

验证环境：macOS 桌面 **Chrome 159.0.8154.113 headless** + Playwright 视口模拟（**非实体手机**）；触控视口 `375×667` / 横屏 `667×375` / PC `1280×800`；Web Audio 为真实浏览器音频图，但带测试专用只读观测注入（仅内存改写页面响应，根入口无探针）。账号回归使用合成会话/内存 SDK/隔离 localStorage；未访问真实云端，未修改测试账号 `10007` 的真实存档、密码或成绩。证据全部保存在本阶段独立目录 `docs/superpowers/evidence/audio-upgrade-stage-three/`，历史验证 JSON 已恢复至 HEAD（`git diff docs/superpowers/evidence` 仅剩本阶段未跟踪目录）。

## 最终验收结果

| 项目 | 结果 | 耗时 | 证据 |
| --- | --- | ---: | --- |
| 混音/生命周期三视口 × 登录/未登录 | **222/222** | 290.0 s | `lifecycle/lifecycle.json`、`lifecycle.log`、`shots/` |
| 八车/操作提示/旧版对照/静音可视 | **88/88** | 89.0 s | `features/vehicles.json`、`vehicles.log`、`shots/` |
| 八张地图环境声 | **59/59** | 48.0 s | `features/environments.json`、`environments.log` |
| 真实浏览器音频录制/客观指标/新旧对照 | **38/38**（28 段 WAV） | 65.0 s | `audio-capture/capture.json`、`*.wav` |
| 上海原有浏览器验收（更新声源断言后） | **193/193** | 183.5 s | `legacy-acceptance-final/acceptance.json` |
| 相关 Node 回归 | **23/23 退出码 0** | — | `regressions/node-regressions.json`、`.log` |
| 车辆内容回归（浏览器） | **40/40** | 67.4 s | `regressions/vehicle-stage-two-content.*` |
| 存档/车号数据回归（浏览器） | **63/63** | 75.3 s | `regressions/vehicle-stage-two-data.*` |
| 地图目录回归（浏览器） | **138/138** | 60.9 s | `regressions/map-catalog-browser.*` |
| 单圈计时入口回归（浏览器） | **279/279** | — | `regressions/a5-trial-entry-browser.*` |
| 组装一致性 / diff 检查 | 通过 | — | `regressions/assembly-check.log`、`git-diff-check.log` |

Node 23 项：`audio-stage-three`、`shanghai-audio`、`vehicle-stage-two`、`vehicle-stage-two-mesh`、`map-catalog`、`shanghai-dawn`、`shanghai-entry`、`shanghai-mesh`、`b2-race`、`b2-entry`、`b2-season-compat`、`a5-trial-entry`、`a5-handling-baseline`、`a5-v2-physics`、`daily-challenge`、`account-save-ui-logic`、`c-chapter-storage`、`c-chapter-progress`、`c-chapter-objectives`、`c-chapter-flow`、`elimination-compat`、`b3-checkpoint-compat`、`b3-pursuit-compat`。

## 验收覆盖与关键结果

### 1. 混音与生命周期（222/222）

- 六组组合（竖屏/横屏/PC × 登录/未登录）均验证：首页与账号态无横向溢出；真实用户手势开启声音后 AudioContext `running`、默认五路增益 `master .576 / music .4 / motor .8 / world .6 / ui .6`、首页 1 个 ambience buffer。
- 声音设置弹窗：五路滑块标签/当前值/百分比/可访问名称/滑块宽度/按钮 ≥44px/弹窗不溢出；逐一将总音量、音乐、引擎、环境、界面调零，只清零对应通道并写入 `nightshift-mix-v1`，恢复默认后通道与设置恢复。
- 自定义五路音量后刷新：未操作前不自动创建声源；刷新后再次手势唤醒按已存音量生效、首页 ambience 恢复；滑块保留自定义值；“恢复默认”重置滑块/通道/设置；混音器静音与 `#sound`/`aria-pressed`/存储同步，取消静音恢复默认五路与 ambience。
- 上海单程：开赛即 5 个持续声源（4 振荡器 + 1 噪声 buffer），滨江江风增益生效；隧道回声提升、江风衰减；桥面跨接缝 145Hz 短音触发、江风/回声关闭；全程保持 5 持续源。
- 暂停/静音/继续/重开/隐藏/恢复/退出/切图：暂停面板“声音设置”入口可点且比赛声源清零；通过暂停面板静音后主增益为 0、声源停止；静音状态继续比赛仍为 race 但无声源且主增益 0；取消静音继续恢复 5 源；连续重开 2 次保持 5 源且峰值不增长；页面隐藏自动暂停并清源、恢复可见保持暂停不自行叠声、手动继续恢复 5 源；退出首页仅留 ambience buffer、无振荡器；切雾岭保持 5 源且无上海江风残留（`riverGain=0`）。
- 全程写类 RPC 0、页面异常 0。

### 2. 八款车、操作音与旧版对照（88/88）

- 车库连续切换八车：怠速三角波分别为 **88/112/98/64/124/76/106/80 Hz**（A01/S02/D03/N04/X05/Z06/L07/V08），每次车库仅 2 个持续源（ambience + idle）且不累积；选用返回首页后仅剩 ambience，无怠速残留。
- 新版每款车比赛：5 持续源；核心振荡器波形/基频与转子波形/比例符合车型表；新增正弦半频振荡器频率≈核心/2、接入同一机身低通（`subToBody=true`），其增益目标≈`0.16+0.08*s+0.08*power`；机身低通截止≈`225+615*s+430*power`。旧版 HEAD 基线每款车均为 4 持续源（3 振荡器+1 buffer），无低频层、无轮胎支路；核心/转子波形比例一致。
- 短音与操作反馈（新/旧 A01 对照，`startedTotal` 增量统计）：界面点击新版 3 源（旧 2）、氮气 `boost` 新版 3 源（旧 2）、碰撞 `impact` 新版 3 源（旧 2）、加速带 `pad` 4 源；持续声源始终 5。
- 漂移：轮胎层复用噪声源、接入环境通道，直道增益 0；进入漂移后频段≈`1750+450*s` Hz、Q≈0.8、增益约 `clamp(angle)*s*0.075*(1-rain*0.3)`（记录值 2071.59 Hz / 增益 0.05164）；文字提示出现。刹车：速度下降时核心/低频层频率与低频增益随速度降低，持续源仍 5。
- 加速带、碰撞计数与提示均触发；退出返回首页清理全部比赛声源。
- 声音关闭（未开启声音、`aria-pressed=false`、无 AudioContext）时：漂移状态距离 27.2m、`#notice` 漂移/出弯文字、氮气按钮变“超频”并加 `ready` 类均正常；`#scene` 截图非空（亮度占比/量化色数阈值通过），确认弯道/游戏反馈可视。
- 无页面异常。

### 3. 地图环境声（59/59）

- 六张旧图（port/bay/ice/mesa/orbit/rift）逐图：地图/deck 正确、5 持续源、路面底噪带通落于对应 deck 频率与 Q 区间且增益>0；直道轮胎支路存在但增益 0。
- 接缝提示：bay（deck1）175Hz；ice（deck2）3300Hz 噪声；mesa（deck3）1300Hz 噪声；port/orbit/rift 无额外接缝提示。bay 默认雨天 highpass 雨声支路>0，晴天图雨声支路=0。port/ice/mesa 实驾漂移验证轮胎频段/gain：deck0 1750+450s、deck2 2300+450s、deck3 1150+450s。
- 雾岭：deck1 底噪；非上海江风/回声为 0；森林接缝 175Hz 触发且无 145Hz；隧道段回声>0.05、江风仍 0；漂移轮胎层频段≈1150+450s；退出后仅 ambience。
- 上海：滨江段 480Hz 带通江风增益 0.0698、回声 0；隧道段回声>0.05、江风衰减为 0；桥面跨接缝 145Hz 短音触发、江风/回声关闭且 5 源不增；桥面漂移轮胎层为 deck0 频段；退出后仅 ambience。无页面异常。

### 4. 音频录制与客观分析（38/38）

- 方法：在 headless Chrome 中通过测试专用 `ScriptProcessorNode` 从 `DynamicsCompressorNode` 输出后取样，录成单声道 16-bit PCM 48 kHz WAV；共 **28 段**（首页 ambience、8 款车引擎、氮气、漂移、碰撞、2.5s 连续漂移+氮气压力、3 次碰撞压力、旧版 A01 引擎/氮气/漂移、六张旧图、雾岭森林/隧道、上海江风/隧道/桥面）。全部峰值<0.999、削波样本 0、文件时长与帧数达标。
- 新旧客观对照：A01 同一速度（33.43）下，半频 37.46Hz 处 Goertzel 幅值新版 **0.00248** vs 旧版 **0.00058**（约 4.3 倍），核心频率幅值 0.01163 vs 0.01118；漂移 RMS 新版 0.0514 vs 旧版 0.0493；氮气峰值 0.2572 vs 0.2526；全部无削波。压力录制：2.5s 漂移+氮气峰值 0.3377/RMS 0.0723/clip 0，前后持续源均 5；3 次碰撞峰值 0.4497/clip 0、碰撞计数 +3。
- **主观听感未验证**：只读检查系统输出为 `output muted:true`、音量 25（`osascript get volume settings`），按要求未解除静音、未改变系统音量；未做可听见的外放，也无人工试听。以上仅证明真实浏览器音频渲染/录制与客观波形指标，不代表“不刺耳/不淹没提示/实际设备低频可听”的听感结论。WAV 已留存 `audio-capture/*.wav` 供人工复听。

## 全部失败与修复记录（原始失败证据均保留）

1. **上海原验收旧断言（首轮 187/188）**：旧版固定 `<=4` 声源断言在新实现（5 持续源）下“重开声源不重复叠加”失败（`liveSources=4, maxSources=5`）。按要求先保留原始结果于 `legacy-acceptance-run1/`；随后改为显式验证 4 振荡器 + 1 噪声 buffer、持续源=5、重开峰值不增长、静音/暂停/退出清理，不简单放宽上限。见 `tests/shanghai-stage-one-acceptance.cjs`。
2. **更新后的上海验收首轮（192/193）**：新增“暂停”断言要求 `channels.master===0` 失败（`liveSources=0, startedTotal=stoppedTotal=52, master=0.576`）。核对产品既有实现：暂停通过 `controls()->synth.sync()` 停止并清空全部声源、重建空通道，主增益并不置零；原历史断言只要求无活动声源。该 0.576 预期是测试新增的过严假设，不是产品回归；调整为保留无活动声源并增加 `startedTotal===stoppedTotal` 后 193/193（`legacy-acceptance-after-update-run1/` 保留失败，最终 `legacy-acceptance-final/` 193/193）。静音路径仍单独断言 `master===0`。
3. **Lifecycle 首轮（12/24）**：测试夹具把默认通道表 `DEFAULTS_CH` 写成对象，却在 `chOk` 按数组下标读取、在第 120 行调用 `.slice()`，六组组合均抛 `TypeError: DEFAULTS_CH.slice is not a function` 并中断；同时首项默认五路断言也因对象/数组错配误报。改为数组并与 `CHANNELS` 同序后复跑（`lifecycle-run1/` 保留）。
4. **Lifecycle 次轮（144/150）**：六组均在比赛中段调用首页“更多工具”的 `toggleSound`，但比赛中首页隐藏、`#moreTools` 不可见，30s 超时中断。按真实用户路径修正测试：暂停 → 暂停面板“声音设置” → 混音器静音 → 关闭混音器 → 静音状态继续比赛（仍 race、主增益 0、无声源）→ 再暂停取消静音 → 继续恢复 5 源（`lifecycle-run2/` 保留）。
5. **Lifecycle 三轮（216/222）**：切到雾岭后 6 组“无上海江风残留”失败（`riverGain≈0.079`）。根因在测试观测夹具：`__AUDIO_SUMMARY__` 从累计连线中取第一条 480Hz 带通滤波器 → 旧上海场景遗留节点，而非当前场景活动连线；并非产品残留声。改为按当前 world/motor 声道的活动连线查找江风/回声、按当前活动引擎主振荡器定位机身滤波/低频层后复跑 222/222（`lifecycle-run3/` 保留）。
6. **车辆特性首轮**：测试夹具探针缺少 `garage` 字段导致车库断言失败/读取异常（`features-run1/`）；补齐后次轮（`features-run2/`）暴露：
   - 夹具 `subGain` 误把转子增益（`gain(body, level2)`）当成低频层增益，8 车期望值不符；修正为“主振荡器（直接接机身低通）之外、正弦、频率≈核心/2、经增益入同一机身低通”定位后正确。
   - 旧版基线把夹具字段误当新功能失败（同因），修复后旧版正确显示 4 源/无低频层。
   - 测试脚本 `__OD_SOLO__` 名称拼写错误（真实函数 `__OD_SOLO`）中断（`features-run3/`）；修正。
   - 漂移文字断言在对手超车事件覆盖 `#notice` 后读取（`features-run4/` 84/88）；改用真实单车路径避免提示互相覆盖，并在漂移结束/奖励后断言漂移提示。
   - 旧版碰撞测试在记录碰撞计数前额外 `H.step(0.05)` 已先撞墙导致后续 cue 被节流（`impact newSources=0`）；改为 seek 后直接碰撞并等待音频时钟超过节流窗。
   - 声音关闭视觉测试未触发 `telemetry()` 导致氮气按钮文字未刷新；夹具暴露只读渲染/遥测触发器后调用，并修正截图分析变量引用错误；最终 88/88（`features/`）。
7. **环境声首轮**：`exitToHome` 条件写反，离开比赛未执行导致切图等待超时（`env-run1/`）。次轮 55/59（`env-run2/`）：`riverGain=null`，因夹具在创建滤波器瞬间把默认频率（350Hz）写入连线记录，而 `filter()` 随后才设为 480Hz，江风匹配失败；改为在 `connect` 时记录实际类型/频率后 59/59。
8. **录制首轮**：脚本同样误写 `__OD_SOLO__` 中断（`capture-run1/`）；修正后 38/38（`audio-capture/`）。

以上修复均为测试/观测夹具或测试路径修正，未发现需再改产品源码的音频缺陷；未删除或放宽原有有效断言，失败结果与首轮日志均保留。

## 未验证与边界

- **听感**：未人工试听、未外放（系统输出静音，未解除）；不判断音色是否悦耳、低频在实体设备上的可听度、关键提示是否被主观掩盖、长时间听觉疲劳。
- **实体设备**：未在实体手机、真实移动 GPU/低端机、微信内置浏览器、真实扬声器/耳机上验证；未验证真实触控/软键盘/硬件旋转（均为桌面 Chrome 视口模拟；横屏/竖屏/PC 结果不等同真机）。
- 未验证真实云端存档读写/跨设备同步、真实账号 `10007` 的线上数据（本轮未访问/写入）；未验证线上部署（本轮未构建/部署/提交/推送）。
- 本轮未运行 `tests/overdrive-assembly.cjs`（含部署压缩预检，无构建授权）；已用 `tools/assemble-overdrive.cjs --check` 核对根入口与源码一致。
- 产品仍在比赛中通过「暂停 → 声音设置」调整声音/静音，没有新增比赛 HUD 独立静音按钮（本轮未改 UI）。
