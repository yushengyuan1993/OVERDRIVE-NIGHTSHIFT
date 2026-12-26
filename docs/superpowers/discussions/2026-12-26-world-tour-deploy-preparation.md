# 世界巡回与场景优化 · 部署准备

用户授权部署，目标继续使用现有 WorkBuddy 应用 `wbapp_pq3cvTrWXlXG5n1SZoB8z1`，源码提交为 `f074911`。当前 Codex 环境没有 WorkBuddy 部署工具或命令行程序；尝试检查本机部署界面超时，尚未发布，也未核验线上内容。

## 已完成

- 源码与根入口一致性 `node tools/assemble-overdrive.cjs --check` 通过；根入口 436943 字节，SHA-256 `cd89bfce84586328c6719a54496dfee51a952795016120b55151b9df47a8aba8`。
- 按现有流程运行 `node tests/build-deploy.cjs`，生成 `.deploy-overdrive/index.html`，316940 字节，gzip 115523 字节，SHA-256 `4c21aab058344da92f124e6c3bb057ac9624fb832e836c892e71d1cb49dd40d8`。此前部署产物备份在本机 `/tmp/overdrive-deploy-f074911/index-before.html`，该路径不属于可移植备份。
- 通过 Node 语法检查全部三个内联脚本，并检查上海、阿勒泰和巡回赛入口；桌面 Chrome headless + SwiftShader 离线拦截环境下，375×667、667×375、1280×800 三种视口均通过巡回赛进入、暂停和返回检查，未记录页面脚本异常。使用隔离浏览器状态，未访问云端或验证登录态。

## 待 WorkBuddy 完成

复用原 WorkBuddy 应用部署上述产物，保持应用域名和云端配置；部署后确认实际响应哈希为上述 SHA-256，并进行不写入真实玩家数据的精简线上检查。未核对、未部署前不得声称线上已更新。部署结果及未验证项另行记录并更新索引。

## 用户反馈与线上核验

用户随后反馈 WorkBuddy 已完成部署。本机待发布文件 SHA-256 再次核对仍为 `4c21aab058344da92f124e6c3bb057ac9624fb832e836c892e71d1cb49dd40d8`。Codex 尝试只读获取线上首页：默认网络代理无法连接，绕过本机代理的请求返回 HTTP 403，网页工具也无法访问该地址。因此**线上文件哈希、实际发布内容和线上交互尚未由 Codex 独立验证**；HTTP 403 不能据此判断真实用户访问是否受影响。
