# 对手近距离横切控制 · 提交、部署与线上验证

## 状态与范围

本记录接续[对手近距离横切控制](2026-12-26-rival-lane-safety-implementation.md)，完成授权后的提交、推送、部署与部署后线上验证。实现仅新增 `avoidPlayerCutIn` 并在 `pilot` 中调用，保留既有速度、玩家转向和碰撞判定；`idea.md` 未提交，`AGENTS.md` 未改动。

- 分支：`master`；功能提交 **`1a3cca6`**（`feat: prevent rival cut-in near player`，24 个文件），已推送 `origin/master`（`f074911..1a3cca6`）。
- 部署：复用现有 WorkBuddy 应用 `wbapp_pq3cvTrWXlXG5n1SZoB8z1`，`verified=true`，链接不变：https://overdrive-nightshift-63026.app.workbuddy.host/?sharecode=QRQW5M6N5G
- **前往「设置—数据管理—应用」中管理**
- 线上页面 HTTP 200、317,139 B、SHA-256 `91e952bc4d0c67674db5919750d912cc7ce31b03248c8cc6f7078f9c16a95549`，与 `.deploy-overdrive/index.html` 逐字节一致。

## 源码与压缩产物

`node tools/assemble-overdrive.cjs --check` 通过：根入口 `overdrive.html` **437,408 B / SHA-256 `60b6f27172f7083431f03a686f2a51fdfe9508aa981e38c6c3f3204ee6b72f8a`** 与 `src/overdrive` 逐字节一致。沿用 `tests/build-deploy.cjs`（terser + csso）生成的部署产物为 **317,139 B / gzip 114,353 B / SHA-256 `91e952bc4d0c67674db5919750d912cc7ce31b03248c8cc6f7078f9c16a95549`**。

- 提交前复验：`git diff --check` 与 `node tests/rival-lane-safety.cjs` 通过；既有 `docs/superpowers/evidence/rival-lane-safety/deploy/deploy-smoke.json` **20/20**（压缩四块、语法/id 完整、三视口 `file://` 断网入口与雾岭启停返回），其中记录的源码/产物哈希与本轮一致，未重新构建。
- 对照实验与验收结论见[实现记录](2026-12-26-rival-lane-safety-implementation.md)：114 组固定步进对照合计玩家撞车 429→369，但阿勒泰撞墙 59→75、部分场景变差，不作全场景改善宣称。

## 部署后线上验证

新增 `tests/rival-lane-safety-online-check.cjs`，证据 `docs/superpowers/evidence/rival-lane-safety/online/online-check.json`（6 张截图在 `online/shots/`）。桌面 Chrome `159.0.8154.113` headless + Playwright `1.66.0` 视口模拟（**非实体手机**），覆盖竖屏 375×667、横屏 667×375、PC 1280×800 × 登录/未登录，**92/92 通过（431.1s）**：

- 线上 HTML 与压缩产物逐字节一致；压缩后脚本仍包含近距离横切保护及环线车流条件，且源码与冒烟哈希互相对应。
- 六组组合均验证：首页 SDK 就绪与无横向溢出、声音开关（AudioContext `running`、五路默认增益、首页 1 buffer）、音量设置五路滑块与总音量调零/持久化、旧六图切换顺序、三条单程选项顺序与上海/雾岭/阿勒泰预览说明。
- 阿勒泰启动 **5 持续声源**（4 振荡器 + 1 噪声 buffer，含半频低频层），暂停清零、继续恢复 5 源不累积、返回首页仅剩 ambience；上海/雾岭旧单程可启动、暂停、返回。
- 登录态使用测试账号 `10007` 界面登录并界面退出撤销本次临时会话（仅记录 3 个 token SHA-256 前 12 位）；写类 RPC 0、页面异常 0；未修改真实存档/密码/成绩，未提交线上成绩。

## 局限与未验证项

- 上述线上验证为桌面 Chrome 软件渲染视口模拟，不代表实体手机、真实移动 GPU、微信内置浏览器或真实触控手感；真人驾驶手感与赛事平衡未验证。
- 主观听感未验证（未解除系统静音、未外放或人工试听）；真实云端存档恢复与跨设备同步未验证。
- 浏览器仅启动、暂停、继续、退出，未在线上完整跑完比赛或提交成绩；避让效果的量化依据为离线固定步进对照与单测，存在前文所述的局部回归。
