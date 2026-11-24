# 自动化执行者不可用：管理员恢复与当前事实核对

当前已完成暂停保全内核，以及独立默认关闭的当前管理员worker和不可变当前事实review；**没有公共HTTP/CLI、旧offer supersede、未决处理完成态或目标接受入口**。内部持久方法的`admin`参数仍不是权限证明，必须经当前授权worker，不能直接接作公共接管路径。按[执行计划](plans/2026-11-24-r02-project-automation-recovery.md)继续完整恢复；现有双方当前授权handoff不改。

## 当前内核

- 字段库同安装事务升级schema1–7→8。独立恢复记录`prepared→cancelled`，保存明确admin/target/原因、字段/原生观察revision、两个引擎完整before/paused策略、全部applied/UNKNOWN及offered旧交接快照。仅精确双方策略revision与fieldRevision CAS可创建，每Project最多一个prepared。
- 创建与暂停同SQLite事务。仅enabled策略改为disabled、revision+1；原已暂停策略逐字不改。动态defaults、迭代、负责人、通用规则、stream/epoch/after和原字段/history都不改变。只有一引擎时不制造另一份策略，但仍冻结其新增。
- prepared期间两引擎策略、全部收据及旧交接记录的新增/修改/删除/REPLACE/作用域移动被SQL保护，旧schema7已打开且预编译的写者同受约束。仅该事务精确before→paused UPDATE可用一次；旧actor不能继续推进或确认UNKNOWN，旧offered不能被冒名取消/接受。新记录终态不可删改或重开；缺失/篡改/部分安装拒绝，不自愈。
- 人工字段写仍可进行，不冻结正常人工业务；取消需要新的fieldRevision CAS。只有发起admin可取消（后续worker仍须证明其当下admin权限），解除冻结但**不重新启用**、换绑、移动位置、清除UNKNOWN或修改旧offer。再次恢复使用新ID，保留全部终态。

原生POST可能已在途；SQLite冻结不能撤销另一服务已受理的请求，不能据此认证旧授权、证明原生事实永不变化或声称分布式事务。后续必须以当前完整原生事实明确核对UNKNOWN，另立管理员恢复审计，不伪造source ack。尚未实现这些步骤前，没有接受、supersede或启用恢复入口。

## 验证与边界

内部测试覆盖真实旧schema7预编译写者、两引擎UNKNOWN/原生intent和已捕获proof、两份旧offered、单引擎/缺失策略、人工字段CAS、不可变终态、SQL REPLACE换ID绕过及独立Node进程竞争/退出。REPLACE额外真实RED暴露SQLite默认非递归删除触发器不能单靠DELETE guard保护部分唯一索引，现INSERT明确拒绝已有prepared记录，不能用新ID逐出旧审计。

19新增/99专项/最终4031全服务及类型/build通过，0失败/跳过。前78索引/7164旧制品、37patch、1096未改旧源与native源码/binary保全；[冻结索引](evidence/r02-project-automation-recovery-core-20261124-artifacts.csv)、[唯一摘要](evidence/2026-11-20-r02.md)。schema8已升级库不得交旧binary回开；升级保护不会自动恢复缺失结构。

这不是原四scope真实管理员联验、完整恢复、全actor治理或全R02.4/全B。仅本地提交，不push/合main/部署/替换旧实例/改A UI，不改原生或重跑Go；学校SSO排除。45目标12 VERIFIED / 1 IN_PROGRESS / 32 TODO，全B active。

## 当前管理员worker与不可变review（schema9）

- `WEB_PROJECTS_AUTOMATION_RECOVERY_ENABLED=false`默认关闭；开启要求READ/VIEW/VIEW_LOGIC/CUSTOM_FIELDS/MEMBERSHIP。不依赖旧效果开关，不启动tick或门户worker；原动作开关关闭仍可暂停、只读核对和取消。
- `prepare/status/cancel/review`绑定精确原四scope身份、会话、凭据、origin、仓库和Projects单元。prepare/review/cancel要求真实当前`repo.permissions.admin`，普通writer或站点标记不能替代。status仅发起者且仍为当前admin，或指定目标当前writer。目标原生ID/login须精确；关闭/归档允许暂停、核对和取消，不恢复业务写。
- review保存独立不可变记录：prepared恢复ID/版本、发起admin、当前fieldRevision和完整journal head、Project级及每个pending原生指派target完整可靠context、完整负责人集合与原成员是否仍存在。两轮负责人读取、重复完整native观察、未筛字段投影/feature gates及末段当前权限await后同步身份/恢复/字段/history CAS；保存与完整历史验证同一SQLite事务，最大16MiB整拒。schema9同安装事务升级，旧schema8模块不改；缺失/篡改/部分安装拒绝，不自愈，SQL禁止修改/删除/REPLACE旧review。
- review**不消费feed、不派发原生业务写、不确认旧actor、不修改applied/UNKNOWN、intent/proof、旧offer或恢复状态**。`originalAuthorizationCertified:false/repeatsEffect:false`；只证明当下观察，不认证原提交授权或未观察窗口ABA。原成员离开可以显式观察；无法完整读取或不存在的原目标当前fail closed，不冒称删除证明。取消后不能新增review，旧核对保留为历史，不是新鲜授权票据。
- 保存后失权、注销、字段/恢复/最新review漂移明确409 `PROJECT_AUTOMATION_RECOVERY_UNCERTAIN`，操作可能已保存，恢复当前授权后读取状态核对；不假回滚、自动重试或继续接受。

41新测试（worker31/store10）、163专项（含完整history回归）、4072全服务及类型/build通过。独立进程INSERT后exit77全回滚、commit后exit78持久、review/cancel串行竞争；全新实例三身份原四scopeOAuth6组通过（撤权前/保存后、真实pending intent、关闭归档、重启），worker业务写0/feed读0，12次native重启及旧链通过并全部停止。真实OAuth验证的是当前worker/review，不是完整恢复接受。前79索引/7222制品、37patch、1095未改旧源及native源码/binary保全；失败记录和[当前冻结索引](evidence/r02-project-automation-recovery-review-20261124-artifacts.csv)保留，不重跑Go或改变旧冻结。

下一步：显式不可变UNKNOWN恢复处理、旧offered关联supersede、指定目标完整同epoch独立追平并暂停接受、公共HTTP/CLI和完整三身份恢复联验。45目标仍12 VERIFIED / 1 IN_PROGRESS / 32 TODO，全B active；仅本地，不push/合main/部署/改A UI，学校SSO排除。
