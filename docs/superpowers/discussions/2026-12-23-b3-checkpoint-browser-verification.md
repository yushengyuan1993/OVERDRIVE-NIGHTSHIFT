# B3 检查点续时赛 · WorkBuddy 浏览器验证记录

依据 [验证矩阵](../plans/2026-12-23-overdrive-b3-checkpoint-verification-matrix.md)、[玩法交接文档 §5](2026-12-21-overdrive-gameplay-handoff.md) 与 [B3 检查点续时实施记录](../plans/2026-12-23-overdrive-b3-checkpoint.md)。本轮仅验证与记录，未修改产品代码，未构建/提交/推送/部署；无产品代码问题需交 Codex。

## 1. 环境与隔离

- Node.js v22.23.4；桌面 Chrome 159.0.8154.113（WebGL2/SwiftShader）模拟移动竖屏 402×776（触控）、移动横屏 776×402（触控）、PC 1280×800；每视口覆盖登录 / 未登录，共 6 组合。
- 离线 `game.invalid` 主页面 + `cdn.jsdelivr.net` 内存桩 SDK 与合成存档（合成账号 10007）；不访问线上，不读写真实账号、云存档、成绩或排行榜。
- 真实页面入口、按钮、真实键盘与 CDP `Input.dispatchTouchEvent` 负责交互与连续驾驶；注入探针只读取内部状态或布置插值边界，**连续驾驶期间不注入位置**。
- 桌面模拟不描述为实体手机实测；未验证微信内置浏览器、实体真机、真实云端与玩家主观手感。

## 2. 自动验证结果

- 浏览器矩阵：`tests/b3-checkpoint-browser.cjs` **265/265 通过**（`docs/superpowers/evidence/b3-checkpoint/b3-checkpoint-browser-report.json`）。
- 结算动画跳过专项：`--part=skip`（`reducedMotion=no-preference`）**54/54 通过**（`b3-checkpoint-skip-report.json`）。
- 本地脚本：**41/41 套件通过**（`local-suites.json`）：6 项续时、6 项追击、9 项 B2、4 项 B1、7 项 A5、9 项操控/每日/存档；含补测 `b3-pursuit-engine.cjs` 同一步对手先到玩家稍后跨线不伪造玩家过线。
- `git diff --check` 通过；产品 HTML SHA-256 `afa3f25c248dfc17fe9edf6ac9441640720b3baf0174dac9a5abe0f1cd609c54`。

## 3. 逐项验收

### 3.1 入口、预览、布局与可达性（M1/M2）
- 「更多赛制」新增「检查点续时」：夜港高架 · 约 25–35 秒；初始 9 秒，每过一个检查点增加 7 秒，在时间耗尽前到达终点；失败后可以重试。6 组合均验证标题单行、关闭按钮 44×44 不重叠、面板可滚动且 `#checkpointStart` 可见可达，短横屏触控命中通过。
- 真实入口开赛：单车、`LAPS=1`、夜港高架、`checkpointRun` 初始 9 秒 / 奖励 7 秒 / 检查点 `[507, 1014, 1521]`（25%/50%/75%）、`next=0`、`result=null`；HUD 显示「剩余 9.0 秒」与「检查点 1/3 · N m」；倒计时结束后物理开跑并消耗赛时。

### 3.2 连续真实驾驶与检查点标记（M3/M4）
- 6 组合均从真实入口以真实键盘 + 产品主循环连续驾驶到终点，无中途位置注入：实际用时 **25.492 s**（预估 25–35 s 内）、2028 m、`reason=finished`、`won=true`、结算 1 次、剩余 4.51 s、里程单调、0 碰撞、无掉出道路；HUD 剩余时间与下一目标在全部采样点与真实状态一致。
- 三个检查点各续 7 秒（采样间隔 0.133 s 下净增 6.467 s ×3），赛道前方投影青色「检查点」线框与文字在 11 个采样点可见，均未遮挡 HUD 区。
- 竖屏未登录组不操作连续驾驶：9.000 s 自然超时，实际到达 **492.75 m**、下一目标「检查点 · 15 m」（507 m）、`hero.finish=0`、未伪装冲线。

### 3.3 插值边界与伪影防护（M5/M6，探针布置）
- 过点恰好超时优先过点并续时；稍早超时按插值时刻停在 24.9 m、下一目标 25 m、不领取检查点。
- 同一步跨两个检查点按距离顺序领取、重复推进不重复加时；到终点恰好超时优先完赛（10.5 s / 100 m），终点前稍早超时按插值距离结算且下一目标为终点。
- 真实物理 `simulate()+update()` 同刻过点优先续时并弹出「检查点 +7 秒」提示；稍早超时显示「时间耗尽」及「下一目标」。
- 先超时、同一步稍后跨终点：`reason=timeout`、距离 2027.91 m < 2028 m、`nextTarget=2028`、`lapTimes=[]`、无 `lap` 事件、`hero.finish=0`、结算一次。
- **补测追击赛**：对手先到、玩家同一步稍后跨线（玩家 2028.37 m ≥ 2028 m）时 `reason=lost`、`lapTimes=[]`、无 `lap` 事件、`hero.finish=0`、结算一次，不伪造玩家过线。

### 3.4 流程、隔离与回归（M7/M8/M10）
- 暂停不扣赛时、面板显示「检查点续时」与剩余时间；继续恢复；重开重置 9 秒与 `next=0`、清空结果；切后台释放输入并冻结赛时；返回恢复赛前地图与天气；减少动态效果与常规动画跳过两条路径均只结算一次。
- 结算明确「本局不计生涯奖励」，不写普通纪录、生涯奖励与里程、锦标赛积分或每日成绩；奖励函数 0 调用、本地存档字节不变、写类云覆盖 RPC=0、脚本错误=0。
- 旧赛制回归全过：B3 追击赛入口与双车 80 m、B1 五轮 6→5→4→3→2→1、B2 雾岭下行 4.63 km 开放路线、普通竞速多圈、首页 v2 / 经典 v1 / 每日 v1、旧 3 站 `5,1,3` / 6 站 `5,0,1,2,3,4` / R1 上限、收藏与未完成杯赛。

## 4. 证据与截图

目录 `docs/superpowers/evidence/b3-checkpoint/`：
- 报告：`b3-checkpoint-browser-report.json`、`b3-checkpoint-skip-report.json`、`local-suites.json`、`round1-script-failures.json`
- 截图：`b3cp-guest-portrait-modes.png`、`b3cp-guest-landscape-modes.png`、`b3cp-guest-portrait-gate.png`、`b3cp-guest-portrait-finish.png`、`b3cp-guest-portrait-timeout.png`

## 5. 首轮脚本问题与处理

首轮浏览器脚本出现 5 项测试环境/探针问题（`mini` 局部变量、HUD 采样字段、msg 返回、Node 侧 `L` 引用、纯核心夹具 bonus 与断言不一致），逐项修正并重跑全绿；详见 `round1-script-failures.json`。**未删除、放宽或绕过任何产品断言**；产品代码未改动。

## 6. 未覆盖项与体验观察

- 未验证：实体真机、手机默认/微信内置浏览器、真实账号与云端写入、排行榜、真实云端跨设备容量（平台实际 payload 上限仍未核实）、真实低帧手感与玩家主观难度体验。
- 操作体验观察：以简单方向控制 + 氮气连续跑完全程 25.49 s、3 个检查点均顺利续时、最终剩余 4.51 s；不操作 9.00 s 停在首点前 14.25 m。建议在真实设备上进一步校准触控容错与新手提示。
