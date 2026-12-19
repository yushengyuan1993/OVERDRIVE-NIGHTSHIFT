# 微信长按“搜一搜/翻译”气泡防护（2026-12-19）

> 状态：**已实现、已验证、已部署、已提交推送**。用户反馈手机实际游玩时操作屏幕会弹出“搜一搜/翻译”按钮（附截图），要求修复后推送并发布。仅改 `overdrive.html` 的 CSS 三处 + JS 事件拦截一处 + 输入控件白名单一处；玩法、账号、云存档、每日挑战、分享逻辑不变。另修正 `tests/daily-share-live.cjs` 的 `openDaily` 以适配先前已上线的分享自动打开（真机浏览器回归脚本，非游戏逻辑）。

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

- **微信内置浏览器真机未验证**：助手环境无实体设备，无法复现微信 X5/WKWebView 的真实长按菜单。本轮结论基于桌面 Chrome 模拟视口 + CSS/事件层静态与运行时断言。
- 真实设备触摸手感、系统分享/剪贴板权限、软键盘、硬件旋转仍未执行。
- 若真机仍有气泡，需按设备与微信版本补充具体复现信息再迭代。
