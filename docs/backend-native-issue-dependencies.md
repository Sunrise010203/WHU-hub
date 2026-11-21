# 原生可靠依赖上下文（本地候选）

R02.2 任务2a；不是门户单项/批量接入或完整关系签收。独立原生 `8aa20ae3f6706210814cd15be744a163fbc0ee4c` / 0027，继承0026共同DAG守卫；未部署，不替换任何旧实例。旧依赖写 NO_GO 保持。

## 接口

认证路径 `/api/v1/repos/{owner}/{repo}/issues/{index}/dependencies/reliable`，支持普通Issue与PR，沿用原四scope。

- GET：仅 `?dependency_id=<canonical正整数原生IssueID>`，不接收body。
- POST：不接收query，`application/json`，最多4KiB；拒绝未知/重复字段、多文档和trailing内容。

```json
{"dependency_id":123,"operation":"add","expected_revision":"64位小写十六进制"}
```

`operation` 为 `add` 或 `remove`。成功200，header `X-Gitea-Issue-Dependencies: guarded-v1`；响应 `Cache-Control: no-store, private`。

上下文包含 `capability: issue-dependencies-guarded-v1`、`issue`、`dependency`、源端完整直接 `dependencies` / `blocks`、`repository_archived`、`dependencies_enabled`、`cross_repository_enabled`、`revision`、`complete:true`。节点字段为 `id, repository_id, owner, repository, number, kind, title, state`；kind为issue/pull，state为open/closed，不从URL推断对象。原始直接边合计最多500条，隐藏、无权、丢失或dangling端点整包拒绝，不返回占位、部分列表、数量或私有详情。

## 授权与写入

GET执行两次独立完整观察，revision不一致拒绝。POST在共同数据库图锁后重载actor、源端、候选、每个返回端点、当前仓库和权限；源必须当前write，全部端点必须当前read，并检查Issue/PR单元。禁登录/不活跃/组织actor拒绝。源归档不可写，依赖功能关闭不可写；新增跨仓边需当前全局政策允许，已有跨仓边在政策关闭后仍可移除。

校验预期revision后调用既有模型增删，两系统评论、图边、协调值与写后完整回读同一事务成败；嵌套模型锁不重复增加协调值。写后上下文必须精确等于预期唯一边变化，否则回滚。500边可完整读取，第501边新增的写后容量失败会回滚边、评论与锁值。

revision是调用者ID绑定的上下文内容SHA256，**不是授权事件版本或协调计数**。add/remove恢复原上下文可以恢复原revision；没有ABA保证，不宣称其它数据库上的权限/状态写与本事务原子。HTTP响应丢失及提交后状态变化仍须由后续门户记为unknown，只读核对；没有自动业务重试、补偿、续跑或幂等保证。

## 错误

400非法选择或载荷；404不可用/无权端点；409过期上下文、归档、重复/不存在或循环；413完整验证容量；422功能/跨仓政策。错误不返回无权对象详情；旧REST/Web路径与旧错误映射不变，不回退旧REST写。

## 验证边界

当前SQLite、真实原四scope OAuth（非admin writer/reader）、原生Web与旧REST跨进程竞争单独验证；其它数据库未运行时验证。500/501容量、dangling边和故障回滚由原生测试夹具验证，不冒称真实创建了501个业务对象。门户单项/批量、durable unknown/重启恢复及其它关系仍在后续任务。[R02唯一摘要](evidence/2026-11-20-r02.md)与[执行清单](plans/2026-11-21-r02-issue-relations-closure.md)记录最终证据。
