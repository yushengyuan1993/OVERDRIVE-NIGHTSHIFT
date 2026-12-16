# 超限环线沉浸模式 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** 移动端一键横屏，浏览器保留工具栏时仍有清晰驾驶视野，声音能辅助驾驶。
**Architecture:** 在现有单文件里复用游戏容器、镜头、触控映射和合成器。全屏状态单独处理，布局以游戏尺寸为准，声音只读比赛状态。
**Tech Stack:** WebGL 2、Canvas 2D、Pointer Events、Web Audio、Node、Playwright。
**Spec:** [设计稿](../specs/2026-12-16-overdrive-immersive-design.md)

## Global Constraints

- 微信内置浏览器优先，其次 iPhone Safari、安卓浏览器。保留单文件运行、全部赛制和存档。
- 不增加驾驶按键，不修改计时和车辆物理，不引入外部资源。
- 运行文件仅改 `overdrive.html`。沿用本地临时测试目录，按项目约定不生成构建产物，不提交或推送。

## Review Focus

- 拒绝、无响应或迟到的全屏结果均不可卡住操作或重新进入。
- 高度 355 到 360 变化时按钮不跳，双指转向和氮气持续。
- 竖屏内旋转后换向、车库、地图码、原生对话框可用。
- 计时赛与普通赛提示在低矮窗口不挤占前方赛道。
- 音频首次解锁、暂停和重赛不会丢失偏好、重复叠播或后台发声。

---

### Task 1: 一键沉浸、触控与首页

**Files:** `overdrive.html` 的样式、首页工具、暂停面板、resize、controls 和输入。测试 `immersive.cjs`。
**Interfaces:** `toggleImmersion()` 切换用户意愿，`gamePoint(x,y)` 和 `gameBox(element)` 输出游戏局部坐标，`resize()` 更新宽高和安全区。

- [x] 在两张图的推算尺寸和竖屏锁定下写入全屏回退、延迟返回、多指与布局测试，运行 `node "$T/immersive.cjs"`，确认初始缺失入口。
- [x] 加入首页和暂停开关、全屏和方向锁的生命周期、可翻转的内部横屏。统一容器与对话框、视口变化与触控坐标。
- [x] 复测上述脚本，检查所有入口可达、同向变高不清空指针、转轴暂停、取消不会重新进入。

### Task 2: 驾驶视野

**Files:** `overdrive.html` 的 camera、telemetry 与 controls。测试 `wideHud.cjs`。
**Interfaces:** 读取任务 1 的游戏宽高、按钮矩形，`camera()` 调整构图，`telemetry()` 按可用宽高绘制。

- [x] 运行 `node "$T/wideHud.cjs"`，先确认 874 × 358、744 × 340 和 844 × 290 的时间和车速仍占用中线。
- [x] 镜头按 2.1 至 2.8 连续适配，仪表移至两侧，转弯与漂移各自可读。
- [x] 复跑仪表测试并查看真实绘制帧，计时、急弯、漂移、车头视角不重叠。

### Task 3: 场景声音与混音

**Files:** `overdrive.html` 的 synth、指南和暂停、比赛与菜单事件。测试 `soundscape.cjs`。
**Interfaces:** 复用 `synth.enable(on)`、`synth.cue(name)`、`synth.update(...)`，用 `synth.sync()` 处理场景切换和可见性。

- [x] 运行 `node "$T/soundscape.cjs"`，确认原版无分项音量和首页持续声。
- [x] 接入主音量与四路混音、首页与车库声景、路面与对手、漂移和结算反馈，单一节拍调度，恢复偏好。
- [x] 复测静音、场景切换、重赛和后台，运行布局、比赛、计时与随机图回归和 `git diff --check`。

## 复核记录

- 桌面 Chrome 触屏模拟覆盖微信与 Chrome 截图对应的可用尺寸、两个翻转方向、工具栏收放、地图册滚动、滑块拖动和车库双指缩放。全屏被拒后可继续游戏，成功进入和锁定方向通过模拟接口验证。
- Web Audio 分路检测覆盖六辆车、六类路面、静音、暂停、切后台及偏好恢复。存储被禁用时本页设置仍有效。
- 26 组常规窗口布局、48 组比赛组合、100 张随机赛道、三站及六站锦标赛通过。与本次修改前的文件相比，18 组固定输入计时的完赛时间和影子采样完全相同。
- 未覆盖微信、Safari 和安卓浏览器真机的系统栏、方向锁、帧率与外放及耳机听感。无头 Chrome 使用软件渲染，同场景读回测试不能代表手机性能。
