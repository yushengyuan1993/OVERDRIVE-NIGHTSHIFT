# 首页顶部菜单栏优化

用户要求优化首页顶部菜单栏，保持现有功能与游戏内操作不变：顶部保留每日挑战、账号、生涯、难度、车库和“更多”入口；难度名称需让玩家看出是难度入口（如“难度 · 专业”）；“更多”展开紧凑面板，放入声音、驾驶说明及可用时的全屏/沉浸入口，每项带图标和文字，不遮挡；点击外部、选择菜单项或 Esc 关闭；保留键盘与无障碍名称；优化竖屏/横屏/PC 排列，窄屏主要入口可见可点且触控区不小于 44px；覆盖登录态/未登录态、声音开关、全屏能力支持与不支持、旋转、菜单展开/关闭布局。

## 实现（仅改 `overdrive.html`）

- 一级工具栏保持六项：`#dailyButton`、`#accountButton`、`#careerButton`、`#difficulty`、`#garageButton`、`#moreTools`。难度文案由 `updateLevel()` 统一写为 `难度 · <levels[difficulty]>`，HTML 初始文案同步；`dataset.level`、存档键 `nightshift-difficulty-v1` 与切换结果不变。
- 将 `#sound`、`#help`、`#flipScreen`、`#immerse` 包进 `#morePanel`。首页 `.morePanel` 默认 `display:none`；展开后为绝对定位的紧凑网格面板（右上角下方、圆角/描边/阴影），每项 `min-height:44px`、左图标右文字，文字标签只在面板内显示。比赛中 `.morePanel{display:contents}`，按钮回到工具栏原位，声音/暂停逻辑不变。
- 关闭逻辑：除 `#moreTools` 自身（由 `onclick` 切换）外，任何点击（面板项、工具栏其他按钮、页面空白）都关闭菜单；Esc 关闭并把焦点还给 `#moreTools`。保留 `aria-expanded`、`aria-label`、`aria-pressed`、`aria-controls` 与 `role="group"`。
- 移除旧规则：窄屏把 `#immerse` 单独下移一行（现收进面板）、首页用 `position:absolute` 把 `#sound`/`#help` 散放在工具栏下方。
- 未改玩法、账号、云存档、每日挑战、服务端 SQL/RPC。不涉及生产迁移。

## 验证

**全量回归 20 套件全部通过**：`top-menu-bar` 91/91、`username-toolbar` 42/42、`portrait-zoom-button` 63/63、`nonrace-layout` 29/29、`nonrace-visual-validate` 四视口全过、`logged-in-ui` 96/96、`account-ui`、`account-login-update` 41/41、`account-profile-isolation` 20/20、`account-save-ui-logic` 9/9、`cloud-save-ux` 50/50、`cloud-save-live-verify` 42/42、`game-account-cloud-save`、`game-account-cloud-save-verify` 31/31、`text-selection-guard` 113/113、`wechat-longpress` 18/18、`daily-share` 84/84、`daily-share-autoopen` 48/48、`daily-share-live` 56/56（10007 只读）、`device-verification` 34/34。内联脚本语法检查通过。

**新增 `tests/top-menu-bar.cjs` 91/91 通过**：六入口可见与 44px 触控区、难度文案/切换/存档兼容、面板图标文字与 44px、面板不遮挡一级工具栏且展开前后位置不变、点击外部/菜单项/Esc 关闭与焦点、登录/未登录态、声音开关、全屏 API 支持/不支持下的沉浸切换、旋转、比赛态声音/暂停原位可用。

**测试脚本适配**：因沉浸入口按新设计收进“更多”，`tests/portrait-zoom-button.cjs` 的首项目断言改为“首页默认收起 + 展开更多面板后可见可达”，其余检查不变。

**环境**：Playwright 驱动系统 Chrome，桌面模拟视口 360×540、402×776、776×402、1280×800 + 内存 mock SDK。非实体真机、非微信内核、非真实 PostgreSQL。

## 状态与未验证项

状态：**已实现、已测试、已提交推送、已部署上线**。

用户先要求“不要直接部署”，完成实现与测试后另授权“先推送一次，再部署上线”。提交 `ac0d11a`（功能+测试+文档）已推送 `origin/master`；重建产物 `2c04f94a…`（src 326,828 B / deploy 324,142 B / gzip 118,303 B），发布前线上 `fefdccd2…` 无 `morePanel`/`难度 · ` 标识、新产物含 `morePanel`×11/`难度 · `×2；发布成功 `verified=true`、链接不变，发布后线上 `2c04f94a…` 与产物一致、含新标识，管理页 `e839b318…` 未变。

未验证：实体真机触摸与微信内核、真实屏幕旋转与原生全屏权限、真实账号写入。部署后仅做哈希与静态标识核对，未做实体设备端到端验证；桌面模拟不描述为真机实测。10007 未读写。
