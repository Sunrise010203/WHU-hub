# 原生可靠 Project 成员与生命周期（本地候选）

状态：R02.3 进行中。当前为原生共同模型、迁移、可靠 API、明确Projects写权限证明及门户严格decoder/当前授权session；这些已做真实 OAuth 验证，但**门户写、批量、durable UNKNOWN 尚未实现/验收**。旧卡片顺序/无列 NO_GO 不因此解除，不部署或启用生产。

## 原生权威与能力

仓库 Project 的 `project_issue` 是唯一成员真相源。新增 `unassigned` 默认 false，保留既有 `project_board_id=0` 的默认列别名；只有显式 true 才表示绑定但真正无列。解绑删除本 Project 成员，不删除 Issue/PR，也不移除其它 Project 成员。migration365 后数据库版本366，只在新隔离 SQLite 验证，不应用于旧实例。

`GET /api/v1/repos/{owner}/{repo}/projects/{id}/membership/reliable?target_id={id}`

- `target_id` 必须唯一、canonical 非负 int64；0 为项目级操作，正数为原生稳定 Issue/PR ID，**不是讨论编号或 Pull ID**。拒绝其它 query、body 和 chunked body。
- 成功能力为 `project-membership-guarded-v1`，header `X-Gitea-Project-Membership: guarded-v1`；响应 `Cache-Control: no-store, private`。不能仅由版本号或旧204推断支持。
- 完整当前仓库身份/归档、Project 可变定义、所有列、全部当前原生成员行、全部涉及的 Issue/PR 身份与内容 digest、这些端点在其它同仓仓库 Project 的成员行。成员同时提供稳定行 ID、原始存储列、显式 unassigned、有效 nullable `column_id` 和**无损十进制字符串** `sorting`。
- 内容 digest 绑定 title、正文、ContentVersion 和 ref；revision 还绑定当前 actor ID、目标选择、完整上下文及 updated 时间。不能跨 actor/目标复用。
- 硬界：当前成员1000、涉及成员总行10000、涉及 Project100、每 Project127列、每端点正文256KiB；超限拒绝，不分页截断后宣称完整。隐藏、悬空、重复、外来列、多个默认列、其它组织/个人/跨仓 Project 成员均拒绝，不静默过滤。
- 直接只读，不调用可能创建/选择默认列的 `MustDefaultColumn`，也不更新锁表。两次完整观察 revision 一致才返回；不是数据库快照或永久事实。
- 获授权的缺失 Project 返回 `exists:false, project:null` 与空列/当前成员。**当前缺失不是某次删除的因果证明**，UNKNOWN 不得据此自动改判成功。

## 一次明确确认

`POST` 同一路径，严格 JSON、64KiB；拒绝未知字段、重复键（含转义同名）、非法 UTF-8、尾随文档及 query。请求必须有 `operation`、64位小写十六进制 `expected_revision`，按操作携带：

| operation | 其它字段 | 含义 |
| --- | --- | --- |
| attach | target_id、position | 新增一个原生成员，不能替代已有绑定 |
| place | target_id、position | 改变已有成员位置，不等于解绑 |
| detach | target_id | 仅移除本 Project 成员 |
| reorder | column_id、issue_ids | 完整列成员稳定 ID 的精确顺序，含 legacy 默认别名，不含无列 |
| delete-column | column_id、position | 删除列，明确全部受影响成员去向 |
| delete-project | 无 | 删除本 Project、列及本 Project 成员，保全讨论和其它成员 |

`position` 必须显式为 `{unassigned:true,column_id:0}` 或 `{unassigned:false,column_id:正ID}`。不接受隐式默认列、外来列或删除列作为自己的去向；只给无列不是解绑。reorder 拒绝重复/缺失/外来集合，原子写 dense rank；追加耗尽 int64 rank 拒绝并整笔回滚，不静默溢出或自动重排。

共同 Project DB 事务锁在重载当前对象/授权/确认之前取得。原生旧模型入口同样参与协调，Issue 删除锁顺序为 Project→dependency graph；重入不二次取锁。独立预测精确 after，再执行原生写、回读并对比 actor-bound revision；另逐个检查原端点及其它 Project 成员，避免删除后不再出现在当前集合而漏验。原生成员评论允许相应端点 updated 时间变化，不允许改正文/state/ref；失败回滚本笔成员、列、Project、评论和计数。

## 当前权限与失败

每次从 DB 重载有效、可登录的非组织 actor，重查当前仓库权限和 Projects 配置。读要求 Projects/Issue/Pull 三单元当前可读；写另要求 Projects write，沿原生仓库 Project 管理权限，不另加 Issue write。禁用任一讨论单元不视为空集合。归档仓库禁写；closed Project 只允许显式 delete-project（沿原生删除政策），其它写拒绝。

错误为400非法输入、404上下文或当前授权不可用、409陈旧/冲突、413完整容量超限、422排序不可表达、500其它内部失败。路由 middleware 可以更早返回原生403/423。成功能力 header 只在精确成功响应出现；调用方不能把普通错误、204或缺失header当确认。

没有幂等键、自动重试或补偿。派发后连接/进程/响应不确定必须 UNKNOWN，只读核对当前原生事实，不重发、不因当前未见成员/Project就归因未应用/已删除。内容 revision 允许 ABA，不是授权事件版本或跨数据库原子授权承诺；SQLite之外数据库未运行时验证。

## 门户响应消费边界（不是写入口）

`server/project-membership-contract.ts` 仅消费原始 UTF-8 字节，8MiB上限；先核对200/精确能力header/cache/JSON媒体，再拒绝重复键、尾随文档、未知/缺失字段。独立仓库路径/Project ID/target ID选择须一致；Issue/PR端点必须恰好覆盖当前成员与显式目标，无隐藏/多余端点或重复讨论编号。

成员 ID、原生行 ID、其它 Project 成员对及原生稳定排列逐项核对；实际列、legacy默认别名和显式 null 无列分别验证。rank保留canonical十进制字符串，使用BigInt检查int64界，不转Number；其它原生ID须为JS安全整数，否则整包拒绝。遵守1000当前成员/10000总行/100 Project/127列边界，不截断。缺失Project及closed/archive仍只是当前授权观察，不推导某次操作的因果成功。

最终独立实例10组原四scope OAuth的全部 **50/50** 成功上下文（包括并发POST赢家与原生重启后的GET）严格解码。没有新增门户业务HTTP入口、能力开关或原生成员派发/持久意图；不能把此decoder当可靠门户写闭环。

接续完整[执行清单](plans/2026-11-22-r02-project-membership-closure.md)与[R02唯一摘要](evidence/2026-11-20-r02.md)。本契约不代签门户、A/C、生产或全B。

## 当前 Projects 单元写权限证明（0031，本地检查点）

独立原生 `61775e3f88950c0f0a667b0c13e47c9f91981a51` 继承0030，新增 `projects_write:boolean`，来自当前actor的 `permission.CanWrite(unit.TypeProjects)`，参与actor内容revision；成功GET/POST另返回 `X-Gitea-Project-Membership-Access: unit-v1`。错误不发此证明。保留原guarded-v1；旧0030没有新证明，当前门户整包拒绝，不回退旧写。`projects_write`不是万能can_mutate：archive、closed、exists仍独立检查。

仓库DTO的 `permissions.write` 映射原生Code push，不能代替Projects write。新 `server/project-membership-reliable.ts` 独立于旧只读成员目录：绑定当前actor ID/login/token/既有明确grants/origin、仓库稳定ID/owner/type/路径/创建时间/可见性/权限及Projects/Issue/Pull三单元；不另要求Code/Issue write。1–20不重复稳定目标选择在await前复制；三轮完整原始字节上下文一致、跨目标共同Project/列/成员和重叠Issue内容/其它Project成员一致。可写校验再作三轮当前观察，和此前完整上下文精确对比，再独立检查Projects write/归档/存在/closed政策。不是授权事务或ABA版本，也不添加业务HTTP入口、默认关闭flag、派发或持久意图。

21定向（10 decoder/11 session）、3536全服务、类型/Vite构建通过。十二相关Go包433顶层/1036通过事件，仍4项旧Windows失败、零测试跳过；fmt/变更三包Linux lint/Swagger validate/check/OpenAPI check通过。两份spec仅可靠GET说明和ProjectMembershipContext的projects_write变化，361个其它路径/其余schema不变。31补丁顺序重放精确tree `2bdb4ccff1176fa13deaae95718aebf234236ef8`；新独立binary SHA256 `f36f982cd920e781ff4797fd9f985766296d9bac3ef42a16768332f3a7815a74`，旧源码/binary不替换。

最终原生10组真实四scope OAuth仍全部50/50成功上下文解码；另4组真实组织自定义team/门户session证明：Code/Issue/Pull只读且Projects写允许Issue及PR原生成员，Code写但Projects只读拒绝，实际单元降权改变revision并拒绝旧确认，成员/正文/state/ref/refs保全。仅owner夹具治理使用write:organization管理profile，产品及两个实际登录者仍原四scope。不是门户HTTP写或UNKNOWN验收；其余完整原目标继续。证据在未冻结`.runtime/r02-project-membership-access-20261122/`，旧目录284制品不改写、不重跑finalizer。

## 旧 Project 状态响应兼容（0032）

旧管理回归发现关闭/重开已提交原生状态，但调用者对象仍持有旧状态，导致响应与数据库不一致。独立服务行为失败测试后，0032仅在模型成功更新后将 `IsClosed` / `ClosedDateUnix` 同步回调用者；不改变迁移、成员协议、权限或两份生成spec。新候选 `651fe3e758b8bba85700e68208fb88caa879e30c`，32补丁顺序重放精确tree `7cc4d12b9223db5f130c8d9cbc56809c1807319d`；独立binary SHA256 `f37b71846b73cd0b34ad06378471796a84186360d251723fbf4e7c1434a3b4f6`，不替换旧源码、binary或实例。

当前门户可靠单项/有序批量与未知结果恢复另见[门户契约](backend-project-membership-reliable.md)；0030/0031段落的“尚无门户”保留其历史检查点含义。最终验收仅认[R02摘要](evidence/2026-11-20-r02.md)，仍仅SQLite本地验证，不代签A/C、生产或全B。
