# 008 迁移前基线备份（生产云端）

- 应用：`wbapp_pq3cvTrWXlXG5n1SZoB8z1`
- 采集时间：2026-12-18 10:52（GMT+8）
- 采集方式：`db_exec_sql` mode=read（只读，未写云端）
- 用途：008 迁移失败或需回滚时的比对基线；回滚脚本见 `008_rollback.sql`

## 数据基线（迁移前计数）

| 项 | 数量 |
|---|---|
| game_account 账号 | 4 |
| game_session 会话（总/活跃） | 2 / 2 |
| auth_attempt 记录 | 3 |
| cloud_save 存档 | 1 |
| admin_audit 审计 | 7 |
| admin_allowlist 管理员 | 1 |
| game_account 最大编号 | 10006 |

## 审计表 CHECK 约束（迁移前原始枚举）

```
admin_audit_action_check : action IN ('LOOKUP','CREATE','SET_USERNAME','RESET_ACCESS')
admin_audit_result_check : result IN ('OK','NOT_FOUND','USERNAME_MISMATCH','INVALID_USERNAME','FORBIDDEN')
```

## 被 008 覆盖的函数（迁移前定义已核对）

`account_create` / `account_login` / `account_set_username` / `recovery_reset`（006 原版）与
`admin_account_create` / `admin_account_set_username`（007 原版）均经 `pg_get_functiondef` 读取，
确认与迁移文件中的 `008_rollback.sql` 还原定义逐字一致。

未改动的基础函数：`new_secret`（43 字符 base64url）、`hash_secret`（sha256 加盐）、
`token_hash`、`resolve_session`、`admin_guard`。

## 迁移前已存在的对象（确认 008 新增对象尚无冲突）

- `new_password` / `account_login_identity` / `admin_account_set_password`：迁移前不存在（008 新建）

## 回滚要点

1. 008 不修改任何数据行，仅替换函数定义与扩展审计枚举；回滚只还原定义，不动数据。
2. 审计枚举扩展（动作 `SET_PASSWORD`、结果 `USERNAME_TAKEN`/`INVALID_PASSWORD`）回滚时**保留**，
   否则会违反运行期已写入的审计行（详见 `008_rollback.sql` 头部说明）。
3. 由 008 生成的 6 位密码在回滚后仍按其 hash 正常登录（回滚只恢复 `account_login` 入口，
   密码 hash 本身不回滚），如需完全回到高熵访问码须逐账号用恢复码重置。
