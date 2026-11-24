# R02.4 原执行者不可用时的显式管理员恢复 Implementation Plan

> 沿已批准总计划执行，writing-plans / executing-plans；单人串行，不另开审批。

**Goal:** 当前仓库管理员在原执行者不可用时显式冻结自动化并恢复到指定当前授权目标；不伪造旧actor取消、确认或换绑，不丢弃UNKNOWN。

**Architecture:** 独立恢复记录，不复用源签名handoff。先原子暂停并冻结两引擎，保存精确原策略/暂停策略/未决收据/未结束旧交接，再逐项处理明确恢复事实、指定目标独立追平与接受。拒绝静默接管、删改旧终态或自动重放。当前已完成暂停持久内核、当前管理员worker/不可变review及逐项处理/旧offer独立恢复关联；caller传入admin不是当前授权证明，不新增公共入口，继续实际目标接受和有效supersession。

**Tech Stack:** 现有TypeScript/node:sqlite/node:test；字段库同事务schema8/9/10升级，不新依赖、不改原生。

## 1. 管理员恢复的暂停与保全内核

- 新共享恢复记录：prepared→cancelled；记录稳定admin/target、明确原因、原生观察revision、字段revision、两份精确before/paused策略、全部applied/unknown及offered交接快照。目标必须不同于至少一份源actor。原子暂停enabled策略（只enabled=false、revision+1），原已暂停策略逐字不改，不移动stream/epoch/after。
- prepared期间两引擎策略、收据和旧handoff禁止新增/修改/删除/REPLACE/作用域移动，已有预编译旧schema7写者同受保护。仅本事务精确before→paused UPDATE可用一次；人工字段写仍允许并需新CAS。原生已在途POST不是SQLite可撤销，快照不冒称原生事务锁。
- 发起者显式取消解除冻结，但不还原enabled、不改旧offered/UNKNOWN、不追认原授权或派发。终态永久保存；同Project单prepared。scope、双方策略revision及fieldRevision CAS。非法/缺失/篡改/部分schema拒绝，不自愈；schema1–7保留升级历史。
- 先可编译行为RED再实现；独立进程prepare/cancel单赢家、事务中退出全回滚、commit后退出持久prepared且不重放；字段/history/旧receipt/旧handoff逐字保全。专项/全服务/类型/build和前序索引保全通过后仅签内部内核。

## 2. 当前管理员授权及恢复事实

- 仅实际当前仓库admin，不用普通writer/site标记或客户端声明代替；当前原四scope身份、会话/权限/关闭归档观察与末段同步CAS。独立默认关闭门禁和私有路径。保存后失权/注销/审计失败明确可能保存，不假回滚。
- UNKNOWN按当下完整原生事实另立管理员恢复核对，不冒充原actor ack；保留intent/proof和原状态及originalAuthorizationCertified:false。旧offered被显式supersede关联，不伪造source取消、不删改终态。尚未实现前不允许接受或启用。

### 任务2当前批具体检查点：当前管理员与不可变核对记录

1. 新`ProjectAutomationRecoveryWorker`只提供prepare/status/cancel/review，不tick、消费feed或派发原生写。独立默认关闭RECOVERY门禁，仅依赖Projects完整读取/字段/成员基础门禁，旧自动效果开关关闭时仍可暂停与核对；review继续校验当前完整字段功能门禁。prepare/review/cancel必须当前仓库admin且精确身份，status只限发起admin（仍为当前admin）或指定目标当前writer。已关闭/归档仍可暂停、观察和取消，不恢复业务写。
2. 新schema9在同安装事务增加不可变恢复review表及精确保护，保留schema8原文。review绑定prepared恢复、精确发起admin/版本、当前字段revision和完整history head、项目级及所有pending原生指派target的完整可靠context与完整当前负责人观察，明确originalAuthorizationCertified:false/repeatsEffect:false。两轮读取原生事实和负责人集合、完整字段投影与最后当前admin/会话、同步恢复/字段/history CAS后才保存；保存后复核不确定返回may-be-saved，不重试。旧UNKNOWN/intent/proof和旧offer逐字不变。
3. 可编译RED后实现，测试writer/站点标记不冒充repo-admin、最终await撤权/注销/凭据变化、已观察的原生事实/负责人变化与字段/恢复/核对竞争、持久旧写者/缺失/篡改/部分安装、完整快照不可删改及独立进程退出。当前事实核对不消费feed，不认证未观察窗口的ABA或原提交授权。全量/类型/build与旧冻结保全后仅签当前授权内部worker，不用单测称三身份真实OAuth。接受/supersede/公共HTTP/CLI仍继续任务3。

## 3. 指定目标当前授权接受及联验

- 精确目标自身完整同epoch历史双轮追平及完整当前投影、功能门禁/可分配性和末段head/权限/字段/恢复CAS；两份原策略语义保留，仍停用、明确skipBacklog，不复用旧凭据或位置。单独启用不重放，旧actor与另一引擎不能绕回。
- 公共HTTP/CLI严格输入/原CSRF/WEB_WRITE/双确认/审计，原接口语义不放宽；全新真实原四scopeOAuth至少当前admin/离职旧actor/目标三身份、真实撤权/UNKNOWN/竞争/重启及全部旧链。只有验证过的部分可签收。

## 范围

不push/合main/部署/替换旧实例/改A UI/开启生产，不重跑Go。学校SSO排除。45目标12 VERIFIED / 1 IN_PROGRESS / 32 TODO；全B active。任务1不是当前授权产品、完整恢复或全actor治理，继续任务2–3和原高级规划。

## 任务1完成检查点

19新增/99专项/最终4031全服务及类型/build通过；初始可编译11失败/1通过行为RED和额外SQL REPLACE换ID真实RED保留。独立进程竞争、三个事务内退出点回滚及commit后退出持久冻结、旧schema7预编译写者和UNKNOWN/旧offered保全已验证。前78索引/7164旧制品、37patch、1096未改旧源及native源码/binary保全。自有夹具错误仅修类型/连接关闭顺序/各自history/真实消费after，旧保护不减。[冻结索引](../evidence/r02-project-automation-recovery-core-20261124-artifacts.csv)、[内部契约](../backend-project-automation-recovery.md)。

直接继续任务2，不重复实现双方当前授权handoff，不将本内核称当前管理员产品接线或完整恢复。

## 任务2当前授权与不可变review检查点完成

41新增（worker31/store10）、163专项含完整history、4072全服务及类型/build通过。可编译worker14失败/7通过与store7失败/1通过RED保留，初版类型/nested BEGIN/漏import失败保留；完整history在既有写事务复验，不减旧重放/hash/预算。独立review INSERT退出77全回滚、commit退出78持久及review/cancel串行竞争通过。新实例三身份原四scopeOAuth6组和全部旧链通过，12次native重启后全停止、端口空闲，恢复worker业务写0/feed读0。前79索引/7222制品、37patch、1095未改源与native源码/binary保全；[本批冻结索引](../evidence/r02-project-automation-recovery-review-20261124-artifacts.csv)。

任务2的当前授权与只读事实review已做；UNKNOWN明确恢复处理/旧offer关联supersede仍待，任务3接受/HTTP/CLI未做。不能用当前观察当原actor ack或pending完成态，不证明无法完整读取的原目标已删除或未观察窗口ABA。直接继续这些剩余步骤及原高级规划，不另开审批、不签全B，业务计数不变。
### 任务2后续检查点：逐项明确处理与旧交接恢复关联

沿批准的显式恢复设计，不修改旧收据或冒名source ack。新schema10独立不可变resolution记录引用prepared恢复和最新review；发起当前admin须明确列出每个pending的engine/key并选择保留当前、不重放，明确列出每个旧offered的engine/id/revision作恢复supersede关联，不能遗漏/重复/新增或替换原intent/proof。记录共享明确原因、完整字段history head和原review引用，originalAuthorizationCertified:false/repeatsEffect:false/remainsPaused:true。一个review最多一个resolution，竞争单赢家；字段/完整history、恢复或latest review变化拒绝旧决策。原offered数据仍原样，关联只在该prepared恢复内有效；取消后只保留历史，不取消旧offer或使UNKNOWN在普通执行路径消失。真正恢复接受后如何解除pending阻塞/使supersede生效留任务3，不能因本批记录就启用。

1. `shared/project-automation-recovery.ts`新增严格resolution类型，`server/project-automation-recovery-resolution-schema.ts`同安装事务升级并验证不可变SQL保护。字段owner提供latest/read/save，保存复验完整journal及所有原策略/快照，16MiB整拒，prepared/field/review CAS及一review单赢家；旧schema9预编译写者冻结仍保持，不改原schema8/9模块。
2. 当前worker新增resolve：复用完整review事实采集（不额外生成review），双轮native/负责人、完整字段投影/feature gates与末段当前权限同步CAS；精确原admin/原review且所有事实一致才保存。status末段核对latest resolution，保存后失权/注销/竞争为UNCERTAIN；不读feed、写原生或source ack。旧review可被新的review取代，不能用旧核对和旧resolution对新事实授权接受。
3. 先编译行为RED；测试逐项pending/old-offer精确覆盖、普通writer/指定目标不能resolve、字段/native/负责人/完整history/撤权与last-await竞争、SQL NULL/重复/REPLACE/作用域移动/取消/旧schema9升级、独立进程INSERT后退出回滚和commit退出持久及双resolve/resolve-cancel单赢家。专项/全服务/类型/build及全部旧冻结保全通过后本地提交；本批不冒称已实现目标接受或公共HTTP/CLI，任务3继续。

## 任务2逐项恢复处理检查点完成

39新增、202专项、4111全服务及类型/build通过；独立INSERT exit81回滚、commit exit82持久、同review单赢家和resolve/cancel串行竞争通过。额外真实RED修复最终同步身份边界、保存后恢复取消/新review竞争和合法空Project虚拟history0；原UNKNOWN/intent/proof和旧offered不改，旧schema8/9模块SQL保持。最终第三新实例三身份原四scopeOAuth11组及全部旧链通过，13次native重启后停止；前两实机失败（混合源码、验证器跨Project快照时点）与全部夹具/类型失败保留。前80索引/7311制品、37patch、1101未改源及native源码/binary保全，[当前冻结索引](../evidence/r02-project-automation-recovery-resolution-20261124-artifacts.csv)。

任务2的当前事实与逐项明确处理/独立旧offer恢复关联已实现；关联尚不改变旧offered或解除UNKNOWN阻塞，取消后只是历史。直接执行任务3的指定目标独立追平/实际暂停接受、精确有效pending排除和旧offer supersede，再公共HTTP/CLI及完整三身份恢复联验。不签完整恢复/全R02.4/全B，业务计数不变，不另开审批。
