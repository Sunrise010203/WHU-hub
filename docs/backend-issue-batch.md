# 显式普通 Issue 批量编辑后端契约

> 2026-11-16后续：[逐项多变更计划](backend-issue-batch-plan.md)另设独立默认关闭的preview/apply，明确各普通Issue标题/正文及多种元数据；累计83子项，[回执](evidence/2026-11-16-issue-batch-plan.md)。本旧路由仍只接受单change且形状不变；共享观察内部证明已调整，切换前旧revision不保证有效，必须重新预览确认，不静默升级旧确认。下方单change/未支持多change等描述保留旧切片历史事实；CRLF最新行为另见[源证明语义修复](backend-template-crlf.md)。

2026-11-14；[计划](plans/2026-11-14-issue-batch.md)、[验收回执](evidence/2026-11-14-issue-batch.md)。新增 **1 个限定能力，63→64**，不是八个能力、完整 F08 或全 B 完成。无新 UI；仅本地提交，不推送、合并、部署或启用生产。

## 开关、权限和范围

- `WEB_ISSUE_BATCH_ENABLED=false`，只接受精确 `true`/`false`，缺省关闭；独立于旧 metadata/content/templates 开关，不顺带启用它们。Demo 不模拟真实批量写。
- 不扩展 OAuth scope；真实联调使用原 `write:user write:repository write:issue read:organization`。沿用精确受支持 grant profile 校验，不接受任意更宽授权；actor、token、精确 scope 集合均绑定 revision。
- preview 与 apply 都要求当前 write、明确非归档、Issue 单元明确 true；作者或 read 成员无例外，无变化条目也不能绕过授权。
- 同一仓库、明确指定 1..20 个不同的正安全整数 **普通 Issue number**，保留请求顺序。不能混入 PR、跨仓资源或按查询隐式选择。
- 一个请求只有一个 change；不会批量改 title/body，不创建/删除 Issue、标签、账号或里程碑资源。remove 只解除绑定。

## HTTP

两条 POST：

```text
/api/portal/v1/repos/:id/issues/batch/preview
/api/portal/v1/repos/:id/issues/batch/apply
```

继承登录、维护模式、Origin/CSRF 和私有 no-store 策略。无 GET/HEAD 命令；拒绝任意 query 和未知 JSON 字段，body 上限 16KiB。

preview 示例：

```json
{"numbers":[2,1],"change":{"kind":"state","state":"closed"}}
```

八种变更值：

```json
{"kind":"state","state":"open"}
{"kind":"state","state":"closed"}
{"kind":"label","action":"add","id":10}
{"kind":"label","action":"remove","id":10}
{"kind":"assignee","action":"add","id":3}
{"kind":"assignee","action":"remove","id":3}
{"kind":"milestone","id":5}
{"kind":"milestone","id":null}
```

apply 使用同一 numbers/change，额外要求：

```json
{"expectedRevision":"<preview返回的64位小写hex>","confirm":true,"nonAtomic":true}
```

以上为新增字段示意，须与原 numbers/change 合成一个对象。确认不是事务承诺或可重放令牌。

preview 返回：

```ts
{
  change,
  target: { id, display } | null,
  items: [{
    id, number, title, state, updatedAt,
    labels: [{ id, name }], assignees: [{ id, login }],
    milestone: { id, title, state } | null,
    willChange
  }],
  revision, complete: true, nonAtomic: true
}
```

不投影正文、用户 email、原生 URL、附件或 Project 对象；内部仍参与保留核验。title/name/display 是不可信用户文本，前端必须转义，不自动打开其中 URL；不能声称这些自由文本不可能包含 URL/email。

apply 成功返回：

```ts
{
  results: [{ number, status: 'changed' | 'unchanged' }],
  snapshot: /* 同 preview 形状的当前已观察结果 */
}
```

无变化项按顺序跳过，不发原生写；全部无变化返回 422 `ISSUE_BATCH_NO_CHANGES`、零写。成功 snapshot 的 willChange 均 false。负责人最后一次移除后，target 可能保留本次操作原先观察的 ID/login，仅为操作上下文，不是刚刚重新授权的公开个人资料。

## 元数据来源与原生写

- 标签：当前仓库固定 `/labels/:id`，仅普通、非归档、非互斥且名称无 `/` 或 `::` 的标签；已有绑定和来源同 ID 内容须一致。不替换整个标签集合。
- 分派：add 使用完整原生不分页 `/assignees`（≤500）；remove 可用选中 Issue 当前已有 ID/login，允许清理已不再可分派者。不替换整个负责人集合。
- 里程碑：当前仓库固定 `/milestones/:id`，允许 closed；清除使用原生 `milestone:0`。动态 open/closed 计数不当稳定候选字段，因为批量状态变更可能合法改变它们。
- 状态/里程碑各一次 PATCH（201）；标签 add POST（200）/remove DELETE（204 空字节）；负责人 add POST（201）/remove DELETE（200）。每个需变更条目最多一次调用，无失败重试。

## 观察、确认与失败语义

preview/apply 预检均双轮完整选择及候选观察。每个固定 GET 前后核验当前权限、固定派发身份与独立刷新身份；revision 绑定 actor/token/精确 grant、仓库 ID/root/owner ID/名称/可见性/归档/单元、顺序、change、全部行及候选。

普通 Issue 必须有明确 `pull_request:null`、一致仓库身份、合法原生时间/状态和唯一 Issue ID。title、body、author ID/login、createdAt/ref/lock/assets/projects、未操作绑定和其它状态参与保留核验；原始作者内嵌账户资料不是 Issue 内容快照。逐项派发前完整观察、派发后完整观察及末尾两轮完整观察；实际派发前在审计回调后再次授权。

审计记录 batch started/completed、item started/completed，仅 ID/number/kind 与 non-atomic 标记。审计不是事务提交或最终 HTTP 成功凭据：已写审计后末段授权/封装仍可能失败。审计/授权/回包/写后验证失败一旦进入派发阶段，统一 503 `ISSUE_BATCH_UNCERTAIN`：可能零项、部分或全部已生效；停止后缀，不返回旧私有快照或进度，不自动重试、续跑、回滚、补偿或重新认领。

尚未派发时，旧确认/源变化通常 409，当前无写权限 403、不可见/PR 404、单元关闭 422，格式 400、原生坏回包 502；具体沿用 metadata/session 错误。容量超限整请求拒绝、不截断，可能是 413；选择数量非法按输入 400。关闭时 503 `ISSUE_BATCH_DISABLED`。不能把未知 503 当作“全部失败”后重发。

**A/C 必须显式展示非原子确认，不后台轮询或自动重试。** 未知后仅在仍获授权时逐项只读核对；这不是重放旧批次的授权。真实联调证明第 1 次成功后撤权保留 closed/open，第 2 次后撤权保留 closed/closed。

## 容量与未交付保证

- 每原生回包 ≤1MiB，每 Issue body ≤64KiB，标签 ≤200、负责人 ≤50、可分派 ≤500、assets ≤100；整个门户 JSON ≤256KiB，不靠截断伪造 complete。
- 设 N 选中数、M 实际变更数、C 为每轮额外候选 GET（0 或 1）。preview ≤`2*(N+C)`；apply ≤`(4+N+M)*(N+C)+M` 固定资源操作，最坏 **924 GET＋20 写＝944**，另有频繁身份/仓库核验。无整体 deadline、并发/容量预算或生产签收。
- 多次观察仍非原子，最后检查后/ABA/并发窗口存在。原生错误 If-Match 仍能写，不宣称 CAS、事务、持久幂等、可靠任务队列或原生通知撤销。
- 未交付更大或跨仓批量、多 change/title-body 批量、子任务/重复/可靠依赖 DAG、高级治理、完整模板规则/管理、CRLF frontmatter 语义、新 UI、非作者验收及生产。学校 SSO 排除；其它 F 域及全 B 目标保留。
