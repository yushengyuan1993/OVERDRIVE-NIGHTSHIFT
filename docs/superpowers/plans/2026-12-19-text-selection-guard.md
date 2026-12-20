# 微信长按“搜一搜/翻译”气泡防护（2026-12-19）

> 状态：**首次修复真机无效 → 二次修复已实现、已验证、已部署、已提交推送、真机验证通过（闭环）**。用户反馈手机实际游玩时操作屏幕会弹出“搜一搜/翻译”按钮（附截图），要求修复后推送并发布。首次仅 CSS + `selectstart/contextmenu` 的修复部署后用户反馈“问题依然存在”，据此做二次根因分析与修复。玩法、账号、云存档、每日挑战、分享逻辑不变。2026-12-20 用户用实体手机微信内置浏览器复测确认长按方向键不再弹菜单，任务闭环。

## 二次修复（2026-12-19 21:4x）：首次为何无效

用户复测反馈首次修复（线上哈希 `65fa6a35…`）真机仍弹菜单。重新查证与截图复核后确认：**微信内核（iOS WKWebView / 安卓 X5）基本无视 `-webkit-touch-callout` 与 `user-select`**，CSS 层只能降低概率，不能根治；唯一可靠路径是在 **`touchstart` 阶段 `preventDefault()`** 阻止系统长按手势。首次恰好只拦了 `selectstart`/`contextmenu`，没触及 `touchstart`，故真机无效。截图旋转后确认气泡紧贴方向键，是长按方向键漂移（>500ms）触发的微信原生文字选择手势。

**二次修复内容**（`overdrive.html`）：
1. `app` 上新增 `touchstart` 监听（passive:false）：驾驶键 `#touch` 区与比赛中 `#app` 画布空白区（`!button,dialog,input,textarea`）拦截；输入控件、地图码、普通 UI 按钮放行。不能全局拦截——否则依赖 `click` 的工具栏按钮会失效。
2. CSS 加固：`*` 与 `html/body/main` 的 `-webkit-touch-callout:none` 置于声明首位并补全 `-moz/-ms/-webkit-user-select` 全前缀。

**为何拦截 `touchstart` 不破坏操控**：驾驶键用 `pointerdown`（早于 `touchstart` 派发）+ `setPointerCapture`；真实触摸事件（CDP）实测拦截 `touchstart` 后 `pointerdown` 仍触发、滑动换向与抬手释放均正常。

**二次验证**：新增 `tests/wechat-longpress.cjs`，用 CDP 真实触摸事件长按方向键 650ms，**18/18 全过**（竖屏 402×776、横屏 776×402）：touchstart 被拦截、pointerdown 仍触发、方向键保持 lit、无文本选区、滑动换向生效、抬手释放正常、工具栏 click 可用、无脚本错误。首次的 `text-selection-guard.cjs` 113/113 仍通过。全量回归（portrait-zoom 58、nonrace-layout、nonrace-visual、logged-in-ui 96、daily-share 84、autoopen 48、device-verification 34、account-ui）全过。

**二次部署与提交（用户授权）**：重建产物发布，`verified=true`，链接不变。线上游戏页哈希 `8431a65f…` 与产物一致、含 `touchstart` 拦截标识；管理页 `e839b318…` 未变。提交 `da046a2` 已推送 `origin/master`。

## 真机验证通过（2026-12-20 13:4x）

用户用实体手机微信内置浏览器复测二次修复（线上哈希 `8431a65f…`），反馈“菜单不再弹出来了”。二次修复在真实微信内核长按方向键场景生效，任务闭环。**结论修正**：此前"微信内核真机未验证"的边界已就该场景闭环——`touchstart` 阶段 `preventDefault()` 是微信内核长按菜单的有效路径得到真机确认。其余边界（系统分享/剪贴板权限、软键盘、硬件旋转、其他微信版本/机型）仍未逐一验证。

> 以下为首次修复（CSS + selectstart/contextmenu）的记录，保留历史。其真机结论已被上段二次修复取代。

## 问题定位

用户截图为**横屏驾驶中**，左上角系统气泡显示“搜一搜 | 翻译”，覆盖方向键区域。这是微信内置浏览器（iOS WKWebView / Android X5）**长按文字触发的系统选择菜单**，不是游戏内元素。

根因是既有防护不完整：

1. `user-select:none` 与 `-webkit-touch-callout:none` 只设在 `main` 上。Chrome/部分 WebKit 对 `-webkit-touch-callout` 不继承，按钮及后代元素未真正禁用。
2. 只拦截 `contextmenu`，**未拦截 `selectstart`**——微信文字选择气泡主要由 `selectstart` 路径触发。
3. `contextmenu` 仅绑定在 `app` 上，且白名单只有 `#routeInput,#bookCode`，未覆盖账号输入框、分享文本框、地图码展示的完整集合。

## 修复内容

均在 `overdrive.html`：

1. **全局选择禁用**：`*` 选择器统一设 `user-select:none;-webkit-user-select:none;-webkit-touch-callout:none;-webkit-tap-highlight-color:transparent`，显式作用于所有元素，规避不继承问题。
2. **输入控件白名单**：`input,textarea,#bookCode,#routeCard em` 恢复 `-webkit-user-select:text;user-select:text;-webkit-touch-callout:default`，保留账号密码、地图码、分享文本框的正常选择与复制。
3. **事件拦截**：新增常量 `maySelectText`，`gesturestart/gesturechange/dblclick` 白名单与 `selectstart/contextmenu` 统一；后两者提升到 `document` 级监听，非白名单区域一律 `preventDefault()`。

未改任何元素 ID、文案、玩法或云逻辑。

## 验证

系统 Chrome（channel:chrome）+ 桌面模拟视口 + 触摸，**非实体真机、非微信内置浏览器**。新增 `tests/text-selection-guard.cjs`，**113/113 全过**，覆盖五视口（竖屏极短 320×540、竖屏短 360×540、竖屏 402×776、横屏 776×402、PC 1280×800）：

- `html/body/#app/品牌/方向键/刹车/氮气/开始按钮/生涯弹窗` 计算样式 `user-select=none`。
- `-webkit-touch-callout:none` 源码声明存在（Chrome CSSOM 会丢弃该未知属性，故用源码静态断言）。
- 驾驶按钮、品牌区、弹窗标题的 `selectstart/contextmenu` 被拦截；地图码输入框、地图码展示、账号密码输入框、分享文本框保留选择/复制。
- 比赛中长按方向键不产生文本选区、方向键可见、真实 pointer 按下无脚本错误。

**回归全过**：`portrait-zoom-button` 58/58、`nonrace-layout` 116/116、`nonrace-visual-validate` 104/104、`logged-in-ui` 96/96、`daily-share` 84/84、`daily-share-autoopen` 48/48、`daily-share-live` 56/56（真实账号 10007 只读登录）、`device-verification` 34/34、`account-ui` 全过。`daily-share-live` 初次运行失败于 `#daily` 弹窗拦截点击，系先前已上线的分享自动打开与脚本假设冲突；修正 `openDaily` 在面板已开时跳过点击后 56/56 通过，与本次游戏页改动无关。

## 部署与提交记录（2026-12-19，用户授权）

用户明确授权“解决完后推送并发布”。重建 `tests/build-deploy.cjs` 产物后发布，`verified=true`，链接不变。线上游戏页哈希 `65fa6a35…` 与本地产物一致，含 `maySelectText`/`selectstart`/`touch-callout` 修复标识；管理页哈希 `e839b318…` 未变。

## 未验证/边界

- **长按菜单场景已真机闭环（2026-12-20）**：用户实体手机微信内置浏览器复测确认不再弹菜单；以下为仍存边界。
- 系统分享/剪贴板权限、软键盘、硬件旋转，以及其他机型/微信版本仍未逐一验证。
- 助手环境无实体设备，自动化结论仍基于桌面 Chrome 模拟视口 + CSS/事件层断言；真机结论来自用户本人复测反馈。
