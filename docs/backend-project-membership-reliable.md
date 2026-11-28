# 可靠原生 Project 成员、排序及生命周期门户契约

本地 B 后端/API；不是 A 页面、生产启用或整个 B 的签收。原生 Project/列/`project_issue` 是唯一成员事实源，不把门户字段表或操作记录当成员图。对应 [R02.3 清单](plans/2026-11-22-r02-project-membership-closure.md)及[唯一验收摘要](evidence/2026-11-20-r02.md)。

## 开关、依赖与权限

- 独立 `WEB_PROJECTS_NATIVE_MEMBERSHIP_ENABLED=false`，不复用旧成员目录/列/字段开关。学校 SSO 排除；产品仍用既有四 scope。
- 开启须显式持久化、绝对路径的 `SECURITY_DB_PATH`，禁止放在 public/dist/静态根内；`:memory:` 仅测试可用。Demo 不模拟原生写。关闭时不创建表，但既有操作允许只读恢复，同样禁止公开存储路径。
- 必须原生 0031 及以上的 `guarded-v1`、`unit-v1` 双证明；严格消费原始 JSON 字节，不信版本号，不退回旧 REST。
- 所有入口绑定当前 actorID/login/token/grants/origin、仓库身份及当前 read；完整读取要求 Projects/Issue/PR 三单元开启。预览/新写额外要求**当前 Projects 单元 write**，不借 Code push 判断，也不增加 Code/Issue write。归档拒绝写；closed Project 仅可显式删除。原生锁后再次检查当前权限。
- 三轮完整上下文并比较共同 Project、成员、重叠端点与其它 Project 成员。撤权、异常、外仓、缺失或容量问题整包拒绝，不筛掉错误端点返回部分成功。

## HTTP

根路径：`/api/portal/v1/repos/:id/projects/:projectId/membership`。响应 `Cache-Control: no-store, private`；写需既有 Origin/CSRF，JSON 请求体最多 64 KiB；重复键、非法 UTF-8、额外字段/查询参数拒绝。

| 方法/后缀 | 契约 |
|---|---|
| GET/HEAD `/reliable?targetId=N` | 必须一个非负安全整数；0 为 Project 级上下文，正数为原生 Issue/PR 稳定 ID，非讨论 number。返回 `{context,revision,complete:true,nonAtomic:true}`。不是编辑确认 revision。 |
| POST `/preview` | 精确 `{edits:[…]}`；返回规范选择、完整 contexts、各步 `willChange` 和 actor/完整初态/选择绑定的确认 `revision`。不写原生/操作表。 |
| POST `/apply` | 精确 `{operationId,edits,expectedRevision,confirm:true,nonAtomic:true}`；小写 UUIDv4、预览 revision。不接受客户端预测的 after。 |
| GET/HEAD `/operations/:operationId` | 当前原 actor/源 origin/仓库/Project 归属校验后，返回 `{operation,current,nonAtomic:true}`。不要求仍有 write；失去 read 或其它 actor 返回 404，不泄漏逐项选择。关闭新开关仍可读取。 |

`edits` 为 1–20 条完整、明确、有序操作，单项就是长度 1 的批次：

| operation | 其它精确字段 |
|---|---|
| `attach` / `place` | `targetId,position` |
| `detach` | `targetId` |
| `reorder` | `columnId,issueIds`：该列全部实际 Issue/PR ID 的唯一完整排列，最多1000，不是增量或不透明 rank。 |
| `delete-column` | `columnId,position`：全部受影响成员的明确去向。 |
| `delete-project` | 无其它字段，必须最后一项。 |

`position` 精确为 `{unassigned:true,columnId:0}` 或 `{unassigned:false,columnId:正整数}`；不允许用旧 default 零值别名假装真正无列。place 清列不解绑；detach 不删除讨论；删列不默默迁入 default。每批同一 target 最多一条，同一 column 最多一条；其它类型可组合，例如 place 后完整 reorder 或 attach 后最后删除 Project。全部无变化返回422，不认领新意图。

## 派发、预期状态与恢复

只推进本批可确定的差异；attach 仅接受唯一新成员行 ID，原生规定的更新时间变动单独核对，其它 Project/端点内容、完整排序和成员不得被新快照默默吸收。每步派发前、严格原生响应后、审计后及整批结束均完整核对。删除 Project 后还重读原全部端点及其它 Project 成员，不能只凭 Project 已不存在认定保全。

独立 `project_membership_operations` 表仅保存 actor/仓库/Project、origin/确认 digest、稳定操作选择、创建时间及状态，不存 token、正文、成员图或完整上下文。共享安全数据库，但与依赖/结构化关系意图表隔离。

- 原生 POST 前先 durable claim `dispatching`；每项最多一次派发。成功响应不是自动完成，精确回读全部通过才标 `verified`。已确认无变化是 `unchanged`。
- 任何派发后的失败/丢响应统一503 `PROJECT_MEMBERSHIP_OUTCOME_UNKNOWN`，带 `outcome:UNKNOWN` 和 `operationId`；停止后缀，不重试/续跑/回滚/补偿。保留 verified 前缀、unknown 当前项和 not_dispatched 后缀。
- 原 UUID、同确认只读返回既有 operation，不再派发；异确认409，跨 actor/origin/Project404。已启动但中断的 running/dispatching 只读投影为 unknown，不依据当前成员存在/缺失改写归因。
- `completed`/`verified` 仅表示当时已核对，恢复响应的 `current` 是现在事实；后续其它操作可能已改变或删除 Project。`stopped` 不允许继续。

## 边界

仅仓库内原生成员，非组织/个人/跨仓 Project 管理；原生每上下文8 MiB/127列/1000成员有界，20目标不截断，rank 用十进制 int64 字符串/BigInt，不经不安全 JS number。多轮完整观察和逐步终检会产生较高请求量；本地20成员验收不是最大Project/并发容量承诺。尚无整请求 deadline、总响应预算或生产容量签收。

原生单项 DB 事务不等于整批事务；门户库、原生、权限、审计/Git 不构成分布式原子提交。内容 revision 允许 ABA，观察后仍有窗口；仅 SQLite 已作运行时验证，其它数据库不代签。旧通用排序/无列接口的 NO_GO 不因新入口通过而解除；新默认关闭入口是明确的可靠替代。
