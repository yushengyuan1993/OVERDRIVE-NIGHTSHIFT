# 本轮浏览器回归结果另存（收尾核对，2026-12-25）

运行阶段回归时，以下公开测试会改写仓库中已有的历史验证 JSON。本轮先将其本轮输出复制到本目录，再对四个历史文件执行 `git checkout --` 恢复至本轮运行前（HEAD）版本，未丢弃本轮结果：

- `full-decomposition-final-acceptance.json`：本轮结果 **224/225**；唯一失败为「基线 拆分前基线与当前根入口逐字节一致」，因本阶段（上海图与界面修复）有意改动源码并重组入口，历史旧基线断言不再适用；**未改记为全部通过，未修改或放宽该断言**。
- `nonrace-interface-optimization.json`：本轮最终结果 **351/351**（短竖屏/短横屏「更多赛制」布局修复后）。失败过程见上一级 `../regressions.log`：首轮 **347/351**，4 项失败为「横屏667x375/未登录」「横屏667x375/登录」「横屏844x390/未登录」「横屏844x390/登录 · 更多赛制：四组卡片名称/说明/按钮就近分组，入口均可达」，原因是新增选图下拉后 `#modes` 出现纵向溢出（`sh=350~427 > ch=347~361`）；收紧短横屏样式后次轮 **349/351**，仍余 3px（667×375，`sh=350/ch=347`）；再次收紧后 **351/351**。由于中间轮次的详细 JSON 被后续轮次覆盖，保留的是上述日志行、失败项名称与 `verification` 最终报告，未补造中间 JSON。
- `nonrace-screenshot-polish.json`：本轮 **126/126**。
- `scroll-hint-verification.json`：本轮 **120/120**。
- `b2-mist-descent-drive__stage-one.json`：`b2-mist-descent-browser --part=drive` 本轮 **48/48**（报告原生成于 `docs/superpowers/evidence/b2-mist-descent/`，已移至本目录，不污染旧证据路径）。

被恢复的四个历史文件与本轮运行前（HEAD）一致：

- `docs/superpowers/evidence/full-decomposition/final/final-acceptance.json`（历史拆分前 224/225 仍保留在原处）
- `docs/superpowers/evidence/nonrace-interface-optimization/verification.json`
- `docs/superpowers/evidence/nonrace-screenshot-polish/verification.json`
- `docs/superpowers/evidence/scroll-hint-verification/verification.json`

原始日志位于 `../regressions.log`；首轮失败证据未被删除。
