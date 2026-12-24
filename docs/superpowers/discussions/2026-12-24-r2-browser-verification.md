# R2 随机赛道首批 · 合并浏览器验收记录

2026-12-24。依据 [交接书 §7](../plans/2026-12-21-overdrive-gameplay-handoff.md)、[实施记录](../plans/2026-12-24-overdrive-r2-routes.md) 与[验收矩阵](../plans/2026-12-24-overdrive-r2-browser-verification-matrix.md)。验收阶段**只完成验收与记录，不构建、不提交、不推送、不部署**；发布前最后处理与授权发布见第 7 节及[发布记录](2026-12-24-r2-release.md)。

## 1. 环境与边界

- 桌面 Chrome 159 + Playwright `channel=chrome`，WebGL2/SwiftShader；视口 `402×776`、`776×402`（触摸模拟）、`1280×800`，各覆盖登录与未登录。
- 离线 `https://game.invalid/?sharecode=QRQW5M6N5G` + 内存模拟 SDK + 合成存档与合成账号 `10007`；写类 RPC 拦截计数 0，无真实账号/云存档/成绩写入。
- **桌面模拟不描述为实体手机实测**；自动化记录的是状态、几何、像素与键盘/CDP 触摸动作，不代表真实 GPU 帧率或玩家手感。
- 产品源码 SHA-256 `b89817f8a8017c4a0372d66fba184d1154b2d69d886f191faa913768fd63f281`；基线 `fd58bbe` SHA-256 `0e40bceeb3d34e762eb4e69510c71a7e7d709938c8c0a4105db8d77dc5bea620`。

## 2. 通过项（216/216）

完整机器报告：`docs/superpowers/evidence/d9-r2/d9-r2-browser-report.json`；截图目录：`docs/superpowers/evidence/d9-r2/shots/`（24 张）。

| 分组 | 项数 | 关键结果 |
| --- | --- | --- |
| 三视口 × 登录/未登录布局 | 18 | 地图册入口、R2 三风格按钮、输入表单、书内预览与路线预览均可达；生成后 `bookPath=route`、道路/护栏/GL 正常 |
| 三风格可辨性与几何 | 11 | 码解析接受 R1/R2-H/T/M 并拒绝 `R2-X-*` 与越界种子；H 急弯 0–2（1/20 受检回退）、T 急弯 3–5（1/20 受检回退）、M 高差 33.9–40.7 m（0 回退）；典型图 `R2-H-000003F`、`R2-T-0000007`、`R2-M-000000B` 同码复现网格一致、三风格网格互异、起终点闭合 1.001 m（1 m 采样步）、路面横向 ≤10.3 m、像素可读、无 NaN/GL 错误 |
| 真实浏览器单圈 | 4 | 真实表单载入 → `#trial` 单圈 → 真实键盘完成 4 圈：高速 `R2-H-000003F` 32.425 s/3 撞、技术 `R2-T-0000007` 28.442 s/1 撞、山地 `R2-M-000000B` 26.750 s/2 撞（PC 与竖屏各一圈）；每圈 5 个路程点截图确认道路、护栏、弯道提示、HUD 与车辆无遮挡/穿模；最近记录写入正确 |
| 地图册操作与 R1/R2 兼容 | 60 | 混合收藏/最近显示与载入、复制地图码、输入载入 R1/R2、非法码拒绝、R2「换一张」保持风格、收藏/取消收藏、定向清理仅删过期随机图成绩键且保留收藏与固定成绩；无云覆盖写入 |
| 混合地图册云快照/恢复/撤销 | 16 | 合成账号 10007 下 `collectSave()` 含 R1/R2 完整地图册；真实恢复 R1 云档生成备份；真实撤销逐字节还原混合地图册与身份/游客键 |
| 每日挑战 R1 隔离与旧功能回归 | 48 | `OD.previewChallenge`/`startChallenge` 拒绝 R2 并接受 R1；真实每日入口预览与开赛一致、退出文案「新规则 · 晴朗」；分享文本保留 R1 赛题与 `sharecode=QRQW5M6N5G`；R1 六景观网格哈希与基线逐字节一致；A5 新旧单圈、C 章节、B1/B2/B3、杯赛顺序与离线存档隔离全部保持 |
| 性能对比 | 8 | 见第 3 节 |
| 回退保护 | 4 | 见第 5 节 |
| 本地 Node 套件 | 47 | `d9-r2-core/fallback/play/book/cloud/daily` 及 D1–D8、E1、C、A5、B1–B3、每日、物理全部通过 |

### 既有 Playwright 回归（17 套）

- 通过 15 套：`daily-share` 84/84、`daily-share-autoopen` 48/48、`top-menu-bar` 91/91、`nonrace-layout` 全过、`logged-in-ui` 96/96、`cloud-save-ux` 50/50、`a5-restore-undo-browser` 141/141、`a5-trial-entry-browser` 279/279、`a5-rule-isolation-browser` 210/210、`a5-v2-physics-browser` 168/168、`portrait-zoom-button` 63/63、`text-selection-guard` 113/113、`wechat-longpress` 18/18、`account-ui` 全过、`username-toolbar` 42/42（首次与并发套件争用超时，单独复跑通过）。
- 失败 2 套（**测试脚本过期，非 R2 产品问题**）：`daily-page` 与 `device-verification` 的 E2 断言仍期望退出每日后 `#trialWeather` 为「晴朗」，而 A5 起文案为「新规则 · 晴朗」。用基线 `fd58bbe` 复跑得到完全相同的失败（基线 `daily-page` 报 `退出仍沿用挑战天气`，`device-verification` 32/34，两条 E2 失败）。验收阶段未修改或放宽这两套脚本；R2 自有回归已按实际文案「新规则 · 晴朗」严格核对。证据：`evidence/d9-r2-existing-regressions.json`。授权发布前仅修正这两处过期文案断言，见第 7 节。

## 3. 性能对比（基线 `fd58bbe`）

方法：桌面 Chrome 159 / SwiftShader，离线隔离页，固定 `reducedMotion=reduce`、`scale3D=1`、关闭动态画质自适应；竖屏 `402×776` 与 PC `1280×800` 各 7 轮交替（基线/当前互换顺序）；每场景 120 帧预热 + 240 帧 `render()+telemetry()` 墙钟耗时，取 7 轮中位数与 P95；12/24 次 `loadCourse(0/5)` 切图；当前另测三风格 R2 码 24 次生成切图；WebGL2 原型 create/delete 计数跟踪活动 buffer/VAO/texture/FBO/program/shader；着色器链接失败 0。

| 视口 | 夜港中位数 / P95（基线→当前，ms） | 熔芯中位数 / P95（基线→当前，ms） | 12/24 次切图中位数（基线→当前，ms） | R2 24 次切图中位数 / P95（ms） |
| --- | --- | --- | --- | --- |
| 竖屏 402×776 | 0.6 / 1.5 → 0.6 / 1.1 | 0.4 / 1.0 → 0.5 / 0.9 | 67.2 / 56.8 → 69.0 / 56.1 | 67.0 / 110.7 |
| PC 1280×800 | 0.6 / 2.7 → 0.6 / 1.7 | 0.5 / 3.2 → 0.5 / 3.6 | 72.7 / 62.3 → 87.5 / 66.7 | 68.2 / 114.0 |

- 固定图 24 次切图后 WebGL 活动对象与基线逐项一致（竖屏 buffer/VAO 14、PC 13，texture 7、FBO 4、program 7）。
- 首次 R2 渲染触发 `bodies[model][lod] ??= makeRacer(...)` 车辆 LOD 按需缓存，一次性新增 ≤2 buffer/VAO（竖屏、PC 均 14→15）；预热后 24 次 R2 切换的活动对象前后完全相同，创建/删除逐次配对，无累积泄漏。原始逐轮样本见 `evidence/d9-r2/performance.json`。
- SwiftShader 为 CPU 光栅化，不代表真实 GPU；P95 受系统调度抖动影响，故以 7 轮交替中位数对齐后比较。

## 4. 区分测试脚本问题与产品问题

以下均为**测试脚本口径问题**，已修正并重跑，未修改产品代码、未删除或放宽产品安全断言：

1. 地图册 `#bookPath` 由打开弹窗时的 `renderBook()` 刷新，脚本改为按真实打开时机读取。
2. 上传数组口径：`barriers()` 内部已 `upload(true)`，重复上传导致空数组；路线闭合按 1 m 采样步应为 `<1.05 m`；起点朝向为 +z；起终点场景像素须从 WebGL `gl.readPixels` 读取而非 2D HUD 画布；同码哈希仅取确定性道路/护栏/地貌上传数组。
3. `barriers()` 含跨路龙门架与起终点门，横向净空断言改为对 `makeRoad()` 路面边缘顶点计算真实横向距离（≤10.3 m）。
4. `rememberRoute()` 只淘汰超过 8 条的**非收藏**最近记录；合成数据按真实语义调整，未放宽清理安全断言。
5. 无头 Chrome 自带 `navigator.share` 会挂起，隔离页禁用原生分享以走复制回退；`navigator.clipboard` 读取分享文本；访问地址带平台 `sharecode` 参数。
6. 替换 rAF 主循环后截图前显式调用 `render()`，避免黑屏截图；`state()` 区分当前生效圈数 `activeLAPS` 与随机图标准赛圈数 `configuredLAPS`。
7. 云恢复测试模拟 SDK 需返回 `{status:'OK',version,updated_at,payload}`；云存档函数在第三段脚本，通过第二段注入只读句柄访问。

**产品问题：0 项。** 未发现方向错误、不可辨、穿模、着色器错误、明显性能退化、收藏/云快照损坏或每日挑战 R2 混入。

## 5. 回退旧客户端与混合地图册

隔离页实测（旧客户端为 `fd58bbe`）：

- 旧客户端只读加载混合 `nightshift-maps-v1` 时**不改写**本地存档，但内存 `validCode` 仅接受 R1（过滤 R2 收藏与最近记录）。
- 旧客户端一旦发生任何地图册写入（如 `rememberRoute('R1-0000006')`），即按旧 `validCode` 过滤并覆盖 `nightshift-maps-v1`，**R2 条目永久丢失**。
- 回退保护方案：发布前保存完整可恢复存档快照（`collectSave()` 产物，含 `nightshift-maps-v1` 与全部存档键，实测 `failed=[]`）；回退时先阻止旧客户端写入，或在恢复旧客户端后、任何写入前执行整档恢复；随后切回新客户端可逐字节读回混合地图册并生成 R2 路线。

**限制**：旧客户端本身没有 R2 兼容过滤保护；只读检查或 CSV 导出**不是整库备份**，不能作为回退恢复依据。真实云端整库备份与跨设备回滚未被本轮验证。

## 6. 未验证项

- 实体手机真机、微信内置浏览器、真实软键盘与双指手感、真实 GPU 帧率与渲染。
- 真实云端账号、跨设备同步、真实玩家存档容量与云端整库备份/恢复。
- 当前线上地址的 R2 行为（本轮未构建、未提交、未推送、未部署）。
- `daily-page` 与 `device-verification` 两套既有脚本的过期文案断言在验收阶段未调整；授权发布前已单独修正并重跑，见第 7 节。

## 7. 发布前最后处理（授权后）

- 仅修改两处过期断言为严格相等 `'新规则 · 晴朗'`：`tests/daily-page.cjs` 第 70 行、`tests/device-verification.cjs` 第 140 行（E2）。其余断言、天气污染检查与产品代码均未改动或放宽。
- 串行重跑 `d9-r2-browser`（216/216）、6 套 R2 本地 Node 套件（47/47）、`daily-page`（通过）、`device-verification`（34/34）及 15 套既有 Playwright 回归，**24/24 套全部通过**，0 失败；机器记录 `evidence/d9-r2/final-regressions.json`。产品问题 0 项，未保留失败证据（无新失败）。
- 回退方案独立成文：[R2 发布前回退方案与混合地图册保护](../plans/2026-12-24-r2-rollback-plan.md)。要求发布前用 `collectSave()` 留存独立完整可恢复玩家存档快照（`failed=[]` 且含 `nightshift-maps-v1`），旧客户端使用期间阻断写入且不覆盖该快照，返回 R2 客户端后用 `applySave()` 逐字节恢复并验证；只读检查或 CSV 导出不是整库备份。
