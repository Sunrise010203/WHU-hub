# R02.4 原执行者不可用时的显式管理员恢复 Implementation Plan

> 沿已批准总计划执行，writing-plans / executing-plans；单人串行，不另开审批。

**Goal:** 当前仓库管理员在原执行者不可用时显式冻结自动化并恢复到指定当前授权目标；不伪造旧actor取消、确认或换绑，不丢弃UNKNOWN。

**Architecture:** 独立恢复记录，不复用源签名handoff。先原子暂停并冻结两引擎，保存精确原策略/暂停策略/未决收据/未结束旧交接，再逐项处理明确恢复事实、指定目标独立追平与接受。拒绝静默接管、删改旧终态或自动重放。当前已完成暂停持久内核、当前管理员worker/review、逐项处理、schema11原子接受及指定目标当前授权/完整独立追平worker；caller传入admin/target/head本身不是这些证明，默认关闭公共HTTP/CLI及真实恢复接线已完成，继续其它原高级规划。

**Tech Stack:** 现有TypeScript/node:sqlite/node:test；字段库同事务schema8/9/10/11升级，不新依赖、不改原生。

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

### 任务3当前批：原子接受持久内核

1. 先可编译行为RED，覆盖精确目标/最新review与resolution/完整history/新同epoch位置及两份停用策略语义。独立不可变acceptance引用明确管理员处理，接受仍停用且skipBacklog；caller的目标与head参数不是当前授权或完整追平证明，公共路径仍不可调用。
2. schema11在原安装事务先校验旧原始结构，再安装精确派生的保护定义。只允许完整acceptance对应的prepared→accepted、旧offered→superseded和精确paused→target策略变更；原UNKNOWN/intent/proof永久保留且禁止改写。普通pending查询及双引擎互斥仅排除accepted恢复逐key且原始data完全相同的收据；取消/旧resolution不排除。以后prepare使用相同定义。接管后缺失引擎创建、DELETE/REPLACE/移动不能绕回旧actor，后续合法显式handoff不被历史target永久锁死。
3. 先内核SQL/旧schema10预编译连接/原子升级与篡改拒绝/全事务退出点及accept-cancel单赢家，再专项/全服务/类型/build与旧冻结保全。其后继续目标当前授权worker同epoch双轮独立追平及默认关闭HTTP/CLI、真实三身份恢复；内核通过不冒称这些已完成。

### 任务3后续：指定目标当前授权接受worker

1. 先可编译行为RED。接受只限指定目标自己的当前四scope会话/仓库writer/Projects写权限，明确confirm与skipBacklog；关闭/归档拒绝。默认关闭恢复门禁、显式注入event store，不隐式新建库；管理员review/resolve仍只限原发起当前admin，继续允许关闭/归档只读核对与取消。
2. 目标独立完整同epoch事件history双轮追平与重放语义/当前native匹配，完整字段投影、两轮负责人、现行策略语义/默认值及原生动作门禁、可分配性检查，与精确最新admin review/resolution相同。最后writable/refresh之后同步binding、event head/字段完整history/恢复/决策CAS。接受不发native业务写、不启用或回放旧事件；status只读不消费feed，返回并同步复核不可变acceptance。
3. 保存后失权/注销、事实/字段/审计或策略漂移明确UNCERTAIN，不假回滚或自动重试。补最后await/同步尾部竞争、双接受及启用后无积压/新事件真实效果测试。专项/全服务/类型/build与旧证据保全后，新实例原四scope三身份真实OAuth恢复和重启；再继续默认关闭HTTP/CLI，不以worker测试替代公共入口或全B验收。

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

## 任务3原子接受持久内核检查点完成

31新增/316专项含完整history/4142全服务与类型/build通过。schema11独立不可变acceptance，同事务旧offer精确superseded、恢复accepted和两份原语义停用迁移到指定目标新head；原UNKNOWN/intent/proof逐字保留且永久不可改，执行pending只排除已accepted精确原快照，下次prepare不重新计入这些历史项。已有目标自有另一stream可保留身份并前进，缺失另一引擎不能用旧actor/stream/epoch创建；以后合法显式handoff不受历史target永久锁定。旧SQL定义保留，精确派生guards在验证旧保护后同安装事务替代，schema11重开严格验证。

六个事务窗口exit83回滚、commit exit84停用持久、双accept/accept-cancel单赢家、安装exit85回滚原schema10及旧预编译连接通过。初始8失败/3通过可编译RED、缺失引擎stream/epoch两项与目标已拥有另一引擎额外真实RED保留，自有SQL/夹具失败保留。前81索引/7463制品、37patch、1098未改源及native保全，[冻结索引](../evidence/r02-project-automation-recovery-acceptance-20261124-artifacts.csv)。

只有内部接受事务，不代表传入target/stream/head已通过当前授权与完整追平；本批无新真实OAuth/Go。不新增公共接受入口。直接继续目标当前四scope授权、完整同epoch独立双轮追平、当前native/字段投影/功能门禁与末段CAS、默认关闭HTTP/CLI及完整三身份恢复联验；全R02.4/全B不签，业务计数不变。

## 任务3目标当前授权接受worker检查点完成

50新增/339专项含完整history/4192全服务及类型/build通过。指定目标精确当前四scope授权、双确认、当前writer/Projects写、完整同epoch独立双轮追平/重放、完整native/字段/history/策略语义及末段同步binding贯通；status只读返回acceptance。接受仍停用，不发native业务写或重放；保存后失权/事实/字段/策略/审计漂移明确UNCERTAIN。

首次实机/完整诊断确认原生revision绑定actor，先补可编译RED后仅跨身份比较全部事实而非签名；目标自身签名终检不放宽，acceptance仍引用原admin review签名，不改schema11。短诊断配置冲突、旧feed fixture502、验证器空负责人null断言及全部失败保留。最终全新实例三身份原四scopeOAuth9组/6次登录及全部旧链通过，14次native重启后全停止；真实接受前/提交后撤权、intent/source位置保全、旧offer有效superseded及合法再offer/cancel、显式启用无积压/新事件唯一条件分配、8表审计重启保全通过。恢复worker业务写0/feed读7，唯一业务写1仅新事件效果。

前82索引/7555制品、37patch、1116未改旧源及native保全，[本批冻结索引](../evidence/r02-project-automation-recovery-target-20261124-artifacts.csv)。目标worker已完成，不重复当缺口；公共HTTP/CLI未完成，不签全R02.4/全B，业务计数不变，直接继续。

### 任务3下一批：默认关闭公共恢复HTTP/CLI

1. 先可编译行为RED。独立恢复routes不依赖旧效果/配置开关，严格32KiB字节UTF-8/JSON、重复/未知键/凭据拒绝；仅精确ID status GET/HEAD，拒绝query/body/列表。prepare/review/resolve/cancel/accept均须当前actorId/confirm，accept另需skipBacklog；沿原CSRF、WEB_WRITE、明确私有独立库/真实路径保护，不新增后台worker或凭据托管。
2. 复用完整恢复worker和共享严格输入/返回类型。公共动作审计只记录稳定ID/版本/状态，不记凭据或完整事实；保存后审计失败/注销/撤权/决策漂移明确UNCERTAIN，不自动重试。独立外部CLI沿原token/四scope/身份/私有持久路径约束，不因旧效果关闭阻止显式暂停与核对；没有默认隐式操作或tick。
3. 覆盖全部动作角色、严格字节/版本/CAS/双确认/默认关闭/CSRF/WEB_WRITE、junction/DB路径重用、提交后审计失败及末段权限变化；全量/类型/build与旧证据保全后新实例公共三身份原四scope完整恢复/撤权/竞争/重启及旧链。只签实际通过部分，继续其余高级规划，不新增审批或签全B。

## 任务3公共恢复HTTP/CLI检查点完成

复用完整worker的独立默认关闭HTTP、共享严格输入/状态类型和独立原四scope操作员CLI已实现，不放宽旧接口/身份隔离、不启动tick。24新增（HTTP/输入22、CLI2）/363专项/4216全服务及类型/build通过；初始运行RED但types-red自有header类型失败，明确不称可编译RED。后续类型收窄、OAuth POST断言和生成验证器自导入失败保留，只修自身，不放宽保护。

首个全新实例公共三身份原四scopeOAuth10组/6次登录、8次独立CLI及全部旧链通过，15次native重启后全停止。实际source失权/pending intent保全、目标撤权前拒绝/提交后UNCERTAIN、两个旧offer有效superseded、原积压不重放/新事件唯一效果、8表审计重启及CLI旧效果关闭时完整恢复/另一次取消均通过。全部动作提交后logout/撤权、audit失败/字段漂移、双accept单赢家、原CSRF/WEB_WRITE/字节/双确认/私有路径与junction检查通过。

前83索引/7722制品、37patch、1116未改源及native保全；[契约](../backend-project-automation-recovery.md)、[冻结索引](../evidence/r02-project-automation-recovery-http-cli-20261124-artifacts.csv)。指定目标worker与公共恢复HTTP/CLI均不再当缺口；继续总计划其它约定原生动作、资源日历/高级规划及原要求联验。不是全actor治理/全R02.4/全B，45目标仍12 VERIFIED / 1 IN_PROGRESS / 32 TODO，全B active；学校SSO排除，仅本地不push/合main/部署/替换旧实例/A UI/Go，不另开审批。
