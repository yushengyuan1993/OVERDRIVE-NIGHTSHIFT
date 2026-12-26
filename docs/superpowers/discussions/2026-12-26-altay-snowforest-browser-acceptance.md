# 世界巡回第四阶段 ·「阿勒泰 · 雪林穿越」浏览器验收与修复

## 状态与范围

本记录接续[第四阶段实施记录](2026-12-26-altay-snowforest-implementation.md)与[实施计划](../plans/2026-12-26-altay-snowforest-stage-four.md)，完成桌面 Chrome 视口模拟验收、发现问题的修复与复验。**本次仅授权验收、必要修复及相应验证：已重新组装根入口 `overdrive.html`，未构建部署产物、未提交、未推送、未部署、未写线上。** 线上仍为第三阶段产物 `5c40757d…`；`idea.md` 保持未跟踪，`AGENTS.md` 未改动。

- 环境：macOS 桌面 **Chrome 159.0.8154.113 headless + Playwright 1.66.0 + SwiftShader WebGL2（软件渲染）**；视口模拟竖屏 `375×667`、横屏 `667×375`、PC `1280×800`（**非实体手机**）。登录/未登录使用受控内存 SDK 与合成账号 `10007 / H6FBx8`、隔离 localStorage；未访问真实云端，未修改真实存档、密码或成绩。
- 根入口修复后：**428,863 B / SHA-256 `9c136c0684280d81f12b0b981b074882e5f0ff2817e99a99df5db5268c6312e7`**，`node tools/assemble-overdrive.cjs --check` 通过；`git diff --check` 通过。修复前实现基线为 `428,823 B / e1bf65af…`。
- 证据全部存入独立目录 `docs/superpowers/evidence/altay-snowforest-stage-four/`；历史证据目录已恢复至 HEAD（无改动）。

## 最终验收结果

| 项目 | 结果 | 耗时 | 证据 |
| --- | --- | ---: | --- |
| 阿勒泰三视口 × 登录/未登录浏览器验收 | **126/126** | 389.7s | `browser/altay-browser.json`、`browser/*.png` |
| 阿勒泰 `file://` 断网入口冒烟 | **9/9** | 30.4s | `browser/offline.json` |
| 雪松/木屋落地几何校验 | **通过**（间隙 0） | — | `node/grounding.json`、`initial/grounding-run1.log` |
| 阿勒泰物理与网格隔离测试 | **通过**（12 弯 / 4830 m / 净空 30.75 m） | — | `node/node-regressions.json` |
| 相关 Node 回归 | **22/24 退出码 0**（2 项既有失败见下） | — | `node/node-regressions.json`、`.log` |
| 地图目录浏览器回归（保留前八图 + 追加第九图） | **144/144** | 61.8s | `regressions/map-catalog-browser.json` |
| 上海原验收 / 雾岭连续驾驶 / 计时入口 / 车辆内容 / 存档数据 / 非比赛 UI | **193/193、48/48、279/279、40/40、63/63、351/351** | — | `regressions/browser-regressions.log` |

## 验收覆盖与关键结论

1. **入口、选图与切换**（六组组合全覆盖）：「更多赛制」三条单程按 `雾岭下行 → 上海 · 浦江破晓 → 阿勒泰 · 雪林穿越` 顺序排列；阿勒泰显示 `4.83 km`、说明「穿越雪林连续弯道，留意分段冰面，驶向山间终点」、按钮「开始阿勒泰 · 雪林穿越」、非闭合预览路径与专属 `aria-label`；与上海/雾岭来回切换后里程、说明、按钮、预览互不串扰，弹窗与控件可达、无横向溢出。
2. **生命周期**：开始后 `course=altay-snowforest`、`weather=snow`、`deck=2`、6 车、12 处左右连续弯、`L=4830 m`、5 持续声源（4 振荡器+1 噪声 buffer）；暂停声源清零，继续恢复 5 源不累积，`#again` 重开回起点、6 车与 5 源不倍增，`#exit` 返回夜港高架且天气与声源无残留；终点重试恢复起点与 6 车阵型。
3. **完整驾驶**：六组组合均以固定无输入物理仿真完整驾驶至终点（**非真人手感验收**），**均为 62.04 s**、第 5 名、最大横向偏移 ≤8.28 m，`phase=finish`，`#again`/`#exit` 与「完成」提示可见；无穿出赛道或页面异常。
4. **画面、冰面与场景**：在 `d=60/620/1450/2250/3000/4300 m` 六处真实渲染截图（画布非空、亮度/色彩阈值、WebGL 错误 0、上下文丢失 0），逐张目视核对连续 S 弯、雪松林、远山、冰面分段（deck2 冰面裂纹质感与 `2300+450*s` Hz 轮胎带通分支，实测 2632.64 Hz）、黄黑警示护栏、终点附近木屋与 HUD 可读性（PC/横屏/竖屏均无遮挡、无横向溢出）。`file://` 断网三视口均可打开、进入/暂停/退出阿勒泰。
5. **性能**（SwiftShader 软件渲染，非真实 GPU）：rAF 间隔中位数竖屏 150–283 ms、横屏 200–250 ms、PC 50–2383 ms（首次着色器编译帧偏高）；P95 竖屏 450–983 ms、横屏 250–700 ms、PC 1150–2483 ms。场景网格顶点数道路 5058 / 护栏 152976 / 雪林 15180，规模受控；木屋距中心线最小水平距离 30.75 m。
6. **只读边界**：六组合写类 RPC 0、页面异常 0；仅合成 `account_login_identity`、`save_download`、`session_revoke` 出现在登录组合中。

## 发现的问题、修复与首轮证据

1. **产品视觉缺陷：雪松与木屋悬空 3 米**（真实修复）。`altayLandscape()` 的路侧雪面位于局部 `y=-3`，但树干底部与木屋墙底位于 `y=0`，截图中可见树干/木屋底部悬在雪面上方。新增 `tests/altay-stage-four-grounding.cjs` 对雪松树干与木屋墙底做局部高度断言，首轮失败 `trunkGap=3 / cabinGap=3`（保留 `initial/grounding-run1.log` 与 `initial/vis-before/` 前后截图）。修复 `src/overdrive/game-world.js`：雪树干与树冠整体下移 3、木屋墙/屋顶/窗整体下移 3，并重新组装根入口；复验 `trunkGap=0 / cabinGap=0`、网格净空 30.75 m，`initial/vis-after/` 目视确认落地。
2. **地图目录浏览器测试旧八图断言**：`tests/map-catalog-browser.cjs` 首轮 6 组组合因目录精确等于八图而失败（保留 `regressions/map-catalog-browser-run1.json/.log`）。按约定**保留前八图顺序与身份断言**，追加第九张图独立断言（`catalog.length===9 && catalog[8]==='altay-snowforest'`），复验 **144/144**。同步将 `tests/vehicle-stage-two-online-check.cjs` 的单程选项断言由保留前两项并追加第三项 `altay-snowforest`（该在线检查未在本轮线上运行，不计为通过）。
3. **阿勒泰浏览器验收脚本修正**（首轮证据 `browser-run1/`、`browser-run2/`，未删除/放宽产品断言）：
   - 首轮未开启声音导致 5 持续声源断言失败（live=0），补入真实手势 `#sound` 开启与默认五路通道校验；
   - 合成 SDK 原 `account_login_identity` 返回缺少 `status:'OK'`/`token` 导致 UI 登录超时，测试夹具为合成 SDK 增加合规响应（`sdkHeader` 选项），不触碰真实云端；
   - 真实 rAF 性能采样推进了比赛计时，导致完整驾驶计时偏离；改为终点前通过 `#again` 重开，六组稳定 62.04 s；
   - `FORBIDDEN` 误将合成登录/退出临时会话 RPC 列为写类（3 项失败），修正为只禁止真实数据写入 RPC，并显式断言 RPC 集合仅为 `account_login_identity`、`save_download`、`session_revoke`。
   - 复验 **126/126**。

## 本地记录中的两项既有失败核实（如实报告，不计为通过）

- `tests/d9-r2-daily.cjs`：`TypeError: el.addEventListener is not a function`（DOM 桩节点缺 `addEventListener`，来自 `syncScrollHint` 滚动提示逻辑）。将根入口临时换回 HEAD `33cf02a` 后复现同一错误（证据 `initial/d9-r2-daily-head.log`），确认与阿勒泰改动无关；未修改断言、未记为通过。
- `tests/game-account-cloud-save.cjs`：因本机缺少 `/tmp/od-pg-test/node_modules/pg` 无法运行（证据 `node/node-regressions.log`）；真实云存档读写与跨设备同步未验证，不计为通过。
- 未运行 `tests/overdrive-assembly.cjs`（含部署压缩预检且当前 `EXPECTED_STAGE_ENTRY_SHA256` 仍为上海第一阶段基线 `2074e49a…`，无构建授权）；已用 `tools/assemble-overdrive.cjs --check` 核对根入口与源码一致。

## 未验证项

- 实体手机、真实移动 GPU/低端机、微信内置浏览器、真实触控/软键盘/硬件旋转、真实扬声器/耳机听感；SwiftShader 帧耗时不等同真实设备性能。
- 真人驾驶手感、赛事平衡与冰雪路面主观难度；固定无输入物理仿真仅证明全线可通关。
- 真实账号 `10007` 云端存档、密码与成绩链路；世界巡回赛事编排及其他新图未实施；未构建部署产物、未提交、未推送、未部署。
