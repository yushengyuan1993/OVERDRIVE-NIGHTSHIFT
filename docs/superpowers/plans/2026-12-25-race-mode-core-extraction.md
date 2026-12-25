# 赛制判定核心拆分计划

> **后续更新：** 用户要求覆盖全部后续拆分；执行时以[完整拆分总计划](2026-12-25-overdrive-full-decomposition-roadmap.md)为准，本文保留单批历史方案。

> 执行方：WorkBuddy。此计划只授权规划，不自动授权生成文件、构建、提交、推送或部署；按用户对本批的明确授权执行。

**目标：** 从 `src/overdrive/game.js` 拆出淘汰赛、追击赛和检查点续时的核心判定代码，使其更易维护，同时使组装后的游戏入口与当前版本逐字节一致。

**架构：** 将原连续代码段原样移动到 `src/overdrive/race-modes.js`；在原位置设置单独的嵌套占位符，组装器按原先的顺序将其插回同一个经典脚本作用域。现有 `maps.js` 嵌套组装与根目录单 HTML 入口继续使用，无运行时外链、模块加载器或新框架。

**技术：** 原生 JavaScript、Node.js、现有 HTML 组装器、桌面 Chrome/Playwright。

**背景：** 第一阶段已拆分页面和三段脚本，第二阶段已统一地图目录；本阶段保留现有游戏规则，作为后续拆分的低风险小批次。相关资料见 [HTML 解构计划](2026-12-25-overdrive-html-decomposition.md) 与 [地图目录计划](2026-12-25-map-catalog-refactor.md)。

## 范围与约束

- 仅拆出 `// B1 淘汰核心` 开始至 `// B3 CHECKPOINT END` 结束的连续代码，包含原注释与 6 个现有函数：`createElimination`、`advanceElimination`、`createPursuit`、`advancePursuit`、`createCheckpointRace`、`advanceCheckpointRace`。保留函数名、源码、相对位置和既有标记；不改赛制规则、奖励、物理、存档、UI 或云接口。
- 组装后 `overdrive.html` 必须与变更前逐字节一致，保持现有 `file://` 单文件离线游玩、每日挑战、账号及旧存档行为。不要通过加新 `<script>` 或 `type=module` 改变加载顺序/作用域。
- 扩展组装器时保留现有 `maps.js` 嵌套接口、顶层四块、`--check` 只读、`--write` 原子性和构建器兼容。两个嵌套占位符在 `game.js` 中各出现且只出现一次、独占一行并保持原顺序；未知、缺失、重复、错序、空文件、危险闭合、保留标记、非 UTF-8 或不符合现有换行约定时明确失败，不写入口或部署产物。避免破坏其他调用者使用的组装器输出结构。
- 保留所有用户改动，不改 `AGENTS.md`；勿删除或放宽现有测试断言。对直接抽取已组装 `overdrive.html` 中函数或结束标记的测试保持兼容。
- 根入口原本就应与组装结果字节相同，不必生成或改写它；若不一致，先定位并报告，不以更新哈希掩盖差异。任何生成入口、构建/打包、提交、推送、部署或线上写入均需本批明确授权。
- 使用合成存档与模拟 SDK；浏览器模拟覆盖移动端竖屏、横屏及 PC、登录和未登录。避免真实账号和线上写入；验证人员可使用测试账号 10007 / H6FBx8，但不得更改其资料、密码、存档或成绩。30 分钟报告进度，不视作强制中断。

## 文件与接口

| 文件 | 操作 |
| --- | --- |
| `src/overdrive/race-modes.js` | 新增，上述完整连续源码段，末尾遵守现有 LF 约定 |
| `src/overdrive/game.js` | 将原代码段替换为独占一行的 `{{OVERDRIVE:race-modes.js}}` |
| `tools/assemble-overdrive.cjs` | 扩展嵌套展开为支持 `maps.js` 与 `race-modes.js`，原序列不变 |
| `tests/overdrive-assembly.cjs` | 添加两个嵌套片段的成功及失败路径，保留既有断言 |
| `overdrive.html` | 期望无改动；仅只读比较，不重新生成 |

## 任务 1：基线和失败测试

- [ ] 记录 `git status --short`、`overdrive.html` SHA-256、组装器 `--check` 结果；以不修改源码的方式保留原连续代码段的哈希、字节数及起止位置。核对六函数的调用、现有测试的提取标记和上下文依赖。
- [ ] 先在 `tests/overdrive-assembly.cjs` 添加测试：内存重组与基线 HTML 逐字节一致、两个嵌套标记各唯一且顺序固定、从非项目工作目录执行 `--check` 可通过；临时合成夹具分别测试 race-modes 标记缺失/重复/不独占行/颠倒次序、未知标记、文件缺失、无效编码、无末尾 LF、危险 `</script` 及嵌套标记，均应报错且不覆盖入口。保留现有 maps.js 的失败路径和断言。
- [ ] 先确认新增测试在当前尚未实施的状态下按预期失败，保留失败证据；避免旧测试加载构建脚本触发文件写入。

## 任务 2：机械拆分与组装

- [ ] 原样移动连续源码段并在原位置放置占位符，保留标记与所有换行；六函数仍由现有游戏闭包使用，不增加依赖注入、导出或状态副本。
- [ ] 扩展组装器按固定顺序展开 `maps.js` 和 `race-modes.js`；每个占位符、源码内容和执行顺序均检查，完成后顶层游戏脚本与展开结果逐字节一致；其他样式和两段云脚本不变。
- [ ] 运行 `node tools/assemble-overdrive.cjs --check` 和 `node tests/overdrive-assembly.cjs`，并与任务 1 的整页哈希和赛制代码段逐字节对照。根 HTML 有变化时立即停止排查；不放宽或更新基线断言以掩盖偏差。

## 任务 3：针对性验证和记录

- [ ] 阅读后运行无线上写入/构建副作用的 `tests/elimination-core.cjs`、`tests/elimination-engine.cjs`、`tests/elimination-compat.cjs`、`tests/b3-pursuit-core.cjs`、`tests/b3-pursuit-engine.cjs`、`tests/b3-pursuit-compat.cjs`、`tests/b3-checkpoint-core.cjs`、`tests/b3-checkpoint-engine.cjs`、`tests/b3-checkpoint-compat.cjs`、`tests/map-catalog.cjs`、`tests/daily-challenge.cjs` 和 `tests/overdrive-assembly.cjs`。先检查实际文件和副作用；若脚本不存在则记录并寻找相应现有测试，不虚报通过。
- [ ] 在桌面 Chrome 模拟竖屏、横屏与 PC，覆盖登录/未登录：更多赛制入口、三种赛制的开赛/暂停/重开/退出；确认 `file://` 断网普通比赛与雾岭可启动，账号与每日离线降级正常。若某功能无法真实驾驶完成，按实际执行范围说明，不用探针冒充完整驾驶。
- [ ] 运行或只读检查压缩构建的预检与不一致拒绝路径，不写 `.deploy-overdrive`；没有构建授权不得执行实际构建。原 HTML 与线上已发布入口是否一致不能仅凭源码哈希推断，须区分压缩产物。
- [ ] 在 `docs/superpowers/` 记录源码迁移、哈希对照、实际命令和结果、失败证据及未执行项，更新索引；不提交、推送或部署，除非另获授权。

## 完成标准

1. 六函数从独立源码维护，组装回原来的位置和作用域；原函数内容、测试提取标记与入口字节不变。
2. 两种嵌套片段和错误路径都被验证，`--check` 保持只读；没有改动既有游戏、地图或云端行为。
3. 针对性测试与三视口浏览器验证结果如实记录；本地离线入口、登录/未登录和未验证范围清楚可查。
