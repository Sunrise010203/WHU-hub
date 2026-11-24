# 自动化执行者不可用：管理员恢复的暂停与保全内核

当前仅完成内部持久内核，**没有当前管理员授权worker、公共HTTP/CLI、恢复核对或目标接受入口**。内部方法的`admin`参数不是权限证明，不可直接作为产品接管路径。按[执行计划](plans/2026-11-24-r02-project-automation-recovery.md)继续接线；现有双方当前授权handoff不改。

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
