# Issue逐项多变更批量计划

> 2026-11-16：新增1限定能力，82→83；最终冻结1c36f60，34新专项/73新旧batch、367相关/2483服务、类型构建/工作台4，原生4/新OAuth9及六条旧链全部通过。[计划](plans/2026-11-16-issue-batch-plan.md) / [回执](evidence/2026-11-16-issue-batch-plan.md)。不是完整F08或全B；仅本地提交，不push/main/部署/启用。

## 配置与授权

`WEB_ISSUE_BATCH_PLAN_ENABLED=false`，精确true/false；true要求已有`WEB_ISSUE_BATCH_ENABLED=true`，不启用其它旧内容/元数据接口。Demo拒绝。原四scope、当前write、非归档、明确Issue单元及固定/独立刷新actor/token/精确grant持续复核；read、作者或无变化项均无例外。

新POST `/api/portal/v1/repos/:id/issues/batch-plan/preview`与`/apply`；规范仓库ID、无query，128KiB整个JSON body，登录/Origin/CSRF/维护与private no-store保持。无GET/HEAD命令，无跨仓、PR、查询隐式选择或后台续跑。

旧`/issues/batch`仍只接受numbers和单一旧change，HTTP和输出形状不变，不接受新edits/content。共享内部观察证明已调整，**部署切换前的旧revision不承诺继续有效**，409后必须重新预览、明确确认；不是将旧确认静默升级到新计划。

## 明确输入

```json
{"edits":[
  {"number":2,"changes":[
    {"kind":"content","title":"Explicit title","body":""},
    {"kind":"state","state":"closed"},
    {"kind":"label","action":"add","id":8}
  ]},
  {"number":1,"changes":[
    {"kind":"content","body":"Explicit Unicode 正文\r\n"},
    {"kind":"milestone","id":4}
  ]}
]}
```

- 同仓1..20个不同正安全整数普通Issue number；每项1..8步骤、合计最多40，均保持输入顺序。
- content至少明确title/body之一。title trim后非空、最多200 Unicode字符且1024 UTF8字节；body最多64KiB UTF8，空字符串代表明确清空，省略则保留。严格UTF8，title单行，body只允许CR/LF/tab控制。128KiB是整个线上的JSON上限，不能据字段上限推断所有字段同时最大仍能提交。
- 其余变更沿旧[单change批量](backend-issue-batch.md)：state open/closed、label及assignee add/remove、milestone ID/null。label仍仅当前仓库普通非归档/非互斥/非作用域标签，assignee add来自完整可分派目录、remove可清理当前绑定，closed里程碑可选。
- 每Issue的content/state/milestone各最多一次；同kind+id标签/分派最多一次，重复或先加后删均400，不替用户归并矛盾计划。不同Issue可指定不同标题、正文和目标。未知keys、null、字符串ID、空步骤/空选择、超过数量整拒、不截断。

apply使用相同edits，另加`expectedRevision`（64位小写hex）、`confirm:true`、`nonAtomic:true`。任何一步、顺序、正文、候选或授权变化均需重新预览确认。

## 预览与实际执行

预览返回`{items,revision,complete:true,nonAtomic:true}`。items沿旧普通Issue摘要增加`changes:[{change,target,willChange}]`；每项`willChange`为任一步会改变。只有含content变更的项附加当前`body`，元数据-only不额外投影正文。change为已规范的明确新值，target为已核实的ID/display或null。作者文本均不可信，A按安全文本展示，不自动加载URL。

整体双轮读取全部选中原生Issue和去重候选，检查所有元数据一致、普通Issue/仓库身份与正文/作者/ref/lock/assets/projects保留证明。先推导每一步的绑定容量和最终完整输出预算（保守预留原生updatedAt最多64字节），任一静态失败在第一写之前拒绝。

按用户Issue顺序、每项步骤顺序执行。每步派发前/后完整观察，只有该步明确字段和合法原生updatedAt可变化。content仅一次PATCH明确title/body，不把未选字段写回；标签/负责人增量写，不替换全集合。无变化步骤不写，全无变化422 `ISSUE_BATCH_NO_CHANGES`。成功`{results:[{number,index,status:'changed'|'unchanged'}],snapshot}`，index是该Issue内0起步骤序号；snapshot已观察的全部步骤willChange应为false。

完整计划及观察、actor/token/grant与仓库上下文进入revision；它不是原生ETag/CAS或可重放令牌。多次观察不解决ABA和最后检查后的并发窗口。

## 未知、容量及运行

进入派发阶段前沿旧400/403/404/409/413/422/502；新开关关闭503 `ISSUE_BATCH_PLAN_DISABLED`。进入首个派发阶段后，即便审计或派发前最后授权失败而实际零写，也统一503 `ISSUE_BATCH_UNCERTAIN`，仅error：可能零/部分/全部已生效，停止后缀，不返回私有部分快照或进度，不自动重试/续跑/回滚/补写/删除补偿。仍授权时只读逐项核对，不能把旧批次重新发送当恢复。原生通知等已触发副作用同样不能承诺撤销。审计仅IDs/number/kind/index与non-atomic，不含标题/正文；审计完成不等于HTTP一定成功。

原生每包1MiB、每源正文64KiB、标签200/负责人50、可分派500、assets100，门户完整JSON256KiB等旧限制保持。设N≤20、S≤40全部步骤、M≤S实际变化、C≤40去重候选GET（同轮assignee-add共用一次catalog）。preview≤2*(N+C)，apply≤(4+S+M)*(N+C)+M固定原生操作，最坏5040GET＋40写，**另有授权/仓库复核**。这不是完整OAuth链/生产并发预算；无整体deadline、队列、持久幂等或容量保证。

无新依赖、库、表或持久计划状态，重启读取原生事实；不能从内存恢复并续跑未知批次。A/C非作者、UI和生产容量PENDING，仅本地提交不push/main/部署/启用。更大/跨仓批量、子任务/重复/可靠依赖、高级治理及其它F域继续保留，学校SSO排除。
