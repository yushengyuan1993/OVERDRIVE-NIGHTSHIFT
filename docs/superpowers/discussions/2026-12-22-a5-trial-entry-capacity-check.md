# A5 新旧计时规则阶段 · 云存档容量与配额只读核查

- 日期：2026-12-22
- 范围：发布前条件核查。只读核查 WorkBuddy 云服务官方文档、腾讯云开发 CloudBase 官方文档，以及本应用云表/函数定义；未对真实玩家存档做容量写入测试。核查时未部署；后续用户接受未核实项并授权发布，见文末附注。
- 问题：本轮代表性云存档快照约 106,442 字节 UTF-8（5 个 v1 + 5 个 v2 完整影子，6 组合一致），平台是否给出明确 payload 上限并能容纳该快照？

## 1. 一手依据

### 1.1 WorkBuddy 官方文档：云服务

来源：<https://www.workbuddy.cn/docs/workbuddy/From-Beginner-to-Expert-Guide/Function-Description/App-Publishing/Cloud-Services>（2026-12-22 读取）

原文要点：

- 「可使用的云服务额度由会员版本决定，具体额度及使用规则可查看下方云服务额度与用量。」
- 会员额度表：体验版 10 个应用 / 15,000 资源点，标准版 30 / 75,000，高级版 50 / 150,000，旗舰版与 Buddy One VIP 99 / 450,000。
- 资源点规则原文：「账号共享：资源点按账号计算，账号内所有开启云服务的应用共用同一份额度，数据库、存储、访问共用。」「随会员周期刷新」「不累计」「按量消耗：使用数据库、服务调用、文件存储等云服务能力时，会根据实际用量消耗资源点。」
- 查看入口原文：「进入**套餐与积分** > **资源点明细**可以查看账号资源点的使用情况」；「在对话中打开应用预览、进入云服务面板，也可以查看该应用自身的资源消耗详情。」
- 数据延迟原文：「用量数据不是实时更新，绝大多数操作约 1–3 小时后可见，文件存储类按天统计的指标可能次日更新。」
- 文件存储原文：「上传单个不超过 20 MB 的文件」。
- 资源点用尽原文：「账号内**所有开启云服务的应用会同时暂停访问**」「相关数据进入数据保留期」「数据保留期为 30 天」。
- 资源点计费原文：「云服务资源点按腾讯云官方规则计量和扣减，具体资源点单价及计量单位以[资源点价格文档](https://cloud.tencent.com/document/product/876/127357)（腾讯云云开发 CloudBase 文档）为准。」

**该页没有给出**：数据库单条记录/payload 的字节上限、RPC 请求体上限、本应用当前剩余资源点数值。

### 1.2 腾讯云开发 CloudBase 官方系统限制

来源：<https://intl.cloud.tencent.com/zh/document/product/1266/70294>（页面标注最后更新 2025-12-31）

原文要点：

- 云数据库：「数据库流量单次出包 16M」「单集合索引数量 20个」。
- 云函数：「同步请求事件大小 6MB」「同步请求响应大小 6MB」。
- 云存储：「控制台上传单个对象最大512GB」「SDK 上传单个对象最大48.82TB (50,000GB)」。

**适用性边界**：这些条目分别描述云数据库流量出包、云函数同步请求/响应、云存储对象大小。官方文档未说明它们适用于 WorkBuddy 云服务中云存档使用的 PostgreSQL/PostgREST RPC 请求体，因此不能据此认定本应用 payload 上限为 6 MB、16 MB 或 512 GB。

### 1.3 腾讯云开发 CloudBase 官方低代码 FAQ

来源：<https://docs.cloudbase.net/lowcode/faq>

原文：「数组或对象类型没有上限，但一条文档数据的上限是16MB，考虑到还有过重的网络io和序列化成本，不建议在数组中无限量增加数据」。

**适用性边界**：该条目位于低代码 FAQ、上下文为「数据模型相关问题」的文档型记录。它不是 WorkBuddy PostgreSQL/PostgREST `save_upload` 的接口契约，不能替代本应用上限核实。

### 1.4 腾讯云开发 CloudBase 官方 PostgreSQL RPC 文档

来源：<https://docs.cloudbase.net/database/postgresql/rpc>

原文要点：

- 「PostgREST RPC 通过 **POST** 请求调用，参数作为 JSON Body」。
- 端点形式：`POST https://<envId>.api.tcloudbasegateway.com/v1/rdb/rest/rpc/<函数名>`。
- 函数参数支持 `json/jsonb`：「JSON 对象」。

**该页没有给出**：请求体/参数/payload 的字节上限。

### 1.5 本应用云数据库只读内省

通过平台只读接口查询本应用 `wbapp_pq3cvTrWXlXG5n1SZoB8z1`：

- `cloud_save`：`payload` 为 `jsonb NOT NULL`；另有 `version bigint`、`payload_hash text`、`updated_at timestamptz`。
- `cloud_save_history`：`payload` 为 `jsonb NOT NULL`；主键为 `(uid, version)`。
- `public.save_upload(p_token text, p_expected_version bigint, p_payload_hash text, p_payload jsonb) RETURNS json` 定义中，仅校验 `p_payload IS NULL`、`p_payload_hash IS NULL`、`length(p_payload_hash) <> 64`，随后写入 `cloud_save` 并保留最近 5 个历史版本；**函数体没有 payload 字节上限或长度检查**。

**结论边界**：字段是 `jsonb`、函数无显式长度检查，只说明数据库层没有本应用自定义上限；不能排除平台网关、SDK、HTTP 层或配额策略存在未公开的请求体上限。

## 2. 代表性快照估算（不是容量通过依据）

证据：`docs/superpowers/evidence/a5-trial-entry/a5-trial-entry-browser-report.json` 的 `sizeSamples`。

- 5 个 v1 键 + 5 个 v2 键，均为完整影子。
- 6 个视口/登录组合一致：106,442 字符 = 106,442 字节 UTF-8（约 0.1015 MiB）。
- 这是**合成快照估算**，仅用于衡量本轮代表样本大小；按用户约定，不作为平台容量通过的证据。

## 3. 核查结论

1. **云存档 payload 上限：未核实。** WorkBuddy 云服务官方文档未给出数据库记录或 RPC 请求体字节上限；CloudBase 的 16 MB 单文档、6 MB 云函数请求、16M 数据库出包均有明确适用对象，不能直接套用到本应用 PostgreSQL/PostgREST RPC。
2. **本应用剩余配额：未核实。** 官方文档说明了查看路径（套餐与积分 > 资源点明细、应用云服务面板）与 1–3 小时延迟，但本次未读取当前账号/本应用的实时剩余资源点数值。
3. **应用自定义约束：未发现字节上限。** 只读内省显示 `payload` 为 `jsonb`，`save_upload` 未做长度检查；这不等于平台网关无上限。
4. **发布条件未满足。** 由于平台容量边界仍无法核实，按约定停止构建与部署；仅继续完成核对、回归、提交推送与记录，不把合成快照估算当作容量通过。

## 4. 后续需要核实的项

- WorkBuddy 云服务面板或官方接口是否显示本应用当前剩余资源点、数据库容量与请求体上限。
- `/.cloud/` 网关或 WorkBuddy Cloud SDK 0.1.4 对 `save_upload` RPC 的 HTTP 请求体上限。
- 若平台无法公开该上限，需用受控合成账号在隔离环境做边界写入测试，且不得使用真实玩家存档。

## 5. 后续授权与发布附注（2026-12-22）

用户随后明确表示接受当前 WorkBuddy 云存档 payload 容量上限尚未核实，并授权继续发布 A5 新旧计时规则阶段。已按授权完成构建、部署与线上只读核查，详见[发布记录](2026-12-22-a5-trial-entry-release.md)。

本核查结论不变：**平台实际 payload 上限与真实云端跨设备容量尚未核实**。合成快照 106,442 字节仍仅为样本估算，不表示平台容量已通过；发布与线上只读核查未写入真实玩家存档，也未做真实云端跨设备容量测试。
