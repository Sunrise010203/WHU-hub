# 自动化执行者不可用：管理员恢复与当前事实核对

当前已完成暂停保全、当前管理员worker/review、逐项明确处理、原子停用接受内核，以及指定目标当前授权接受worker/完整同epoch双轮独立追平；**默认关闭公共恢复HTTP/独立CLI已接线并真实联验**。内部持久方法的`admin`/`target`/stream/head参数本身不是当前授权与完整追平证明，不能绕过worker直接公开。按[执行计划](plans/2026-11-24-r02-project-automation-recovery.md)继续其它原高级规划；现有双方当前授权handoff不改。下文先前检查点的未实现边界保留为当时记录。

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

## 逐项处理与旧offer恢复关联（schema10）

`resolve(id,revision,fieldRevision,reviewId,pending,handoffs,reason,confirm)`只限原恢复发起者且仍为真实当前repo-admin。必须明确列出每一条原pending的`engine/key/action:"preserve-current-no-replay"`，以及每一个旧offered的`engine/id/revision/action:"supersede-for-recovery"`。不能遗漏、重复、换引擎、换ID/版本或增加其它动作；共享明确原因最多500 UTF-8字节。不因存在旧review自动确认任何一项。

- 先按原完整review算法重新读取所有当前事实，但不另生成review；当前完整contexts、两轮负责人观察、完整field history head、字段投影及feature gates必须与精确最新review一致。最后authority await之后同步binding和恢复/字段/完整journal/latest-review CAS。原review或事实变化必须重新核对和明确处理，不能继续用旧决策接受。
- 独立不可变resolution引用原prepared恢复、最新review、发起admin和完整字段journal head，明确`remainsPaused:true/originalAuthorizationCertified:false/repeatsEffect:false`。同安装事务schema1–9→10；不改schema8/9模块SQL或已有记录。一个review最多一个resolution，SQL INSERT精确完整覆盖与唯一性保护、UPDATE/DELETE/REPLACE/作用域移动拒绝；缺失/篡改/部分安装拒绝，不重建。最大16MiB整拒。
- 保存复验完整journal，不仅末head。合法无自定义字段Project使用真实虚拟revision0/head，不为通过恢复而制造字段基线/事件/值；必须确实无document/baseline/events。已存在baseline时必须匹配其精确revision/hash；完整owner history校验保持。
- `supersede-for-recovery`是**该prepared恢复内的独立明确关联**，不冒名source取消或改写旧offer；后续实际接受才可使其成为有效supersession并解除旧offer阻塞。取消恢复后该resolution仍作为历史保存，旧offered仍原样，不影响旧source以后明确处理。原applied/UNKNOWN、intent/proof、两策略和普通执行路径的pending阻塞全部不改；没有隐式重放、feed消费、native业务写或启用。
- status只向原发起当前admin/指定目标当前writer返回最新resolution及原review引用；它可能已成为历史，不是授权票据。保存后恢复被取消、字段/最新resolution变化、resolution所引review不再最新，或当前授权/身份失效，明确UNCERTAIN、可能已保存，不假回滚/重试。当前观察不能认证原授权、未观察窗口ABA或保证在途native请求绝不会晚到。

本批39新增/202专项/4111全服务及类型/build通过。独立进程INSERT后exit81全回滚、commit后exit82持久、同review并发单赢家及resolve/cancel串行竞争通过。最终第三新实例原四scope三身份OAuth11组和全部旧链通过、13次native重启后三实例均停止，5220及5020–5028空闲；恢复worker业务写0/feed读0。前80索引/7311制品、37patch、1101未改源及native源码/binary逐hash保全。[本批冻结索引](evidence/r02-project-automation-recovery-resolution-20261124-artifacts.csv)。

保留全部行为RED与失败：初始可编译11失败/10通过；抽取观察后的最终同步身份检查、保存后恢复取消/最新review漂移、合法空Project虚拟history0均有额外真实RED并修复。第一实机运行中改schema导致旧parent/新child精确SQL不一致，正确拒绝，不能用于验收；第二10组时验证器在新增第二Project前抓全表快照，重启后多出合法review导致比较失败，仅修为先验证原Project再抓完整全表pre-restart快照，最终第三完整通过。旧journal拒绝的不可能revision0 document夹具不算产品RED；初始GBK脚本/自身DROP顺序失败保留，不弱化保护。

下一步直接执行目标独立同epoch追平、实际原子暂停接受与有效pending排除/旧offer supersede，再默认关闭HTTP/CLI及完整恢复联验。当前只有明确处理和恢复关联，不能签实际接受、全actor治理、全R02.4或全B。45目标仍12 VERIFIED / 1 IN_PROGRESS / 32 TODO，全B active；仅本地，不push/合main/部署/改A UI，学校SSO排除。

## 原子停用接受持久内核（schema11）

`acceptAutomationRecovery(scope,input)`是内部同库事务原语，不是已授权的产品接受入口。精确绑定指定目标、prepared恢复版本、最新review及逐项resolution、当前字段revision与完整journal head、原review项目native revision、目标stream/epoch/head和明确`skipBacklog:true`。caller必须另行证明该目标的当前四scope身份、当前权限、完整事实和独立追平；目前这些接受接线尚未实现。

- 独立不可变acceptance审计→每个原offered精确`superseded`→恢复`accepted`→所有原paused策略精确迁到目标新head，同一BEGIN IMMEDIATE事务。保留默认值/迭代/指派/通用rules语义；两引擎均disabled，缺失引擎不制造。已有另一策略本来就属于目标时允许它继续使用自己的确定性stream，但仍移到新head；不同actor不能重用源stream，所有已有策略须同epoch。
- superseded是独立恢复终态和精确review/resolution/admin/target/acceptance关联，不伪造source取消。原offered完整快照仍在恢复记录，原accepted/cancelled终态不变；释放原offered唯一索引后可继续合法双方交接，不被历史恢复target永久锁死。
- 原applied/UNKNOWN、intent/proof原始行永久保留并禁止UPDATE/DELETE/REPLACE/移动。普通pending查询、双引擎互斥及下次prepare仅排除已accepted恢复中相同scope/project/engine/key且原始data完全相同的行。prepared/cancelled/仅有旧resolution不排除；新key和其它Project仍阻塞。不是source ack、追认原授权或重放。
- 旧schema3/5/6/8原SQL定义不改，只导出原定义并支持精确派生的schema11预期校验。升级前校验所有旧原始对象，在原owner安装事务安装新审计和精确替代guards；重开只接受完整预期结构，缺失/篡改/部分安装不自愈。旧预编译写者同受新保护；原schema4/7/9/10模块不改。接受后缺失引擎新建绑定当前另一策略的actor/stream/epoch，不允许旧actor或旧stream/epoch借另一引擎绕回。

31新增/316专项（含完整history）/4142全服务及类型/build通过。独立进程在六个事务内窗口exit83全部回滚、commit后exit84持久停用、双accept及accept/cancel单赢家；schema安装替代guards后exit85全部回滚到原schema10。可编译初始8失败/3通过RED、缺失引擎错误stream/epoch两项真实RED与“目标已拥有另一停用引擎”真实RED保留。初版SQL派生WHEN换行/自身缺括号、自有新事件缺intent和旧降级夹具未还原新guards/版本断言失败均保留，只修自身，未放宽旧保护。

前81索引/7463制品、37patch、1098未改旧源和native源码/binary保全；[当前冻结索引](evidence/r02-project-automation-recovery-acceptance-20261124-artifacts.csv)。本批无新的真实OAuth或native联验，不把单测冒称当前目标授权、追平证明或完整恢复。直接继续接受worker/默认关闭HTTP与CLI/全新三身份完整恢复；原生与portal非分布式事务，旧授权、未观察ABA和在途POST不可撤销边界保持。45目标仍12 VERIFIED / 1 IN_PROGRESS / 32 TODO，全B active；不push/合main/部署/替换旧实例/A UI/Go，学校SSO排除。

## 指定目标当前授权接受worker

`accept(id,revision,fieldRevision,reviewId,resolutionId,confirm,skipBacklog)`只限指定目标的精确稳定ID/login、当前原四scope凭据/会话、仓库及Projects writer；关闭/归档拒绝。恢复门禁默认关闭，必须显式注入可靠事件库，双确认缺一不可。接受时须满足原defaults/迭代/通用rules及原生动作门禁和当前可分配性；暂停/review/resolve/取消不依赖旧效果开关，不丢弃原策略动作。

- 目标使用自己的确定性stream完整同epoch双轮追平，校验完整manifest/hash/history重放与当前原生投影；所有原策略epoch一致。完整字段投影/journal、两轮负责人及全部pending目标可靠contexts，须匹配最新管理员review/resolution。末轮新head及全部当前原生权限await后，同步复验完整event/field history、最新决策和原会话binding，才调用schema11接受；原source stream/head不变。
- 原生membership revision包含观察者actor，相同事实在admin与target下签名不同。**仅跨身份核对**比较除该revision外的全部精确事实和完整review字段；目标自身所有轮次及保存后复核仍精确比较revision。acceptance的`nativeRevision`继续引用原不可变admin review签名，遵循schema11原契约，不冒充目标的原生POST签名，不改旧schema或审计。
- 接受不派发原生业务写、不启用、不重放。原applied/UNKNOWN、intent/proof字节不变；仅已accepted精确原快照排除执行阻塞，旧offered转独立恢复superseded，原策略语义迁到目标新head且仍disabled。status只读返回latestAcceptance、不消费feed。保存后失权/注销、完整事实/字段/事件history、最新决策或目标策略漂移明确UNCERTAIN，不假回滚或自动重试。

50新增/339专项含完整history/4192全服务及类型/build通过，0失败/跳过。最终全新实例三身份原四scope真实OAuth9组、6次登录和全部前序链通过，14次native重启后全停止，5220及5020–5029空闲。真实source独立exit79在intent提交后/POST前退出；非owner目标接受前实际撤权拒绝，提交后撤权明确UNCERTAIN；原字段journal/收据/source位置保持，两个旧offer有效superseded且可再合法offer/cancel。显式启用旧积压idle，新真实Issue成员才补默认值并仅一次条件分配；重启重新OAuth后8张审计表完整保全。恢复worker业务写0/feed读7，场景唯一业务写1来自明确启用后的新事件，不把fixture写算worker写。

首次实机暴露跨actor签名错误拒绝，完整诊断确认只有revision不同；先补可编译RED再修，完整事实漂移/目标末轮仅revision漂移仍拒绝。短诊断配置冲突、旧feed fixture上游502、接受成功后的验证器空负责人null/[]断言、类型/自身事件夹具失败均保留，不弱化原生decoder、timeout或保护。前82索引/7555旧制品、37patch、1116未改旧源及native clean源码/binary逐hash保全；[本批冻结索引](evidence/r02-project-automation-recovery-target-20261124-artifacts.csv)。

继续默认关闭公共恢复HTTP/CLI及其真实三身份联验，再其余高级规划；不是公共入口、全actor治理/全R02.4/全B签收。原生与portal非分布式事务，不认证原授权、未观察ABA或可撤销在途旧POST。45目标仍12 VERIFIED / 1 IN_PROGRESS / 32 TODO，全B active；仅本地不push/合main/部署/替换旧实例/A UI/Go，学校SSO排除。

## 默认关闭公共HTTP与独立CLI

公共根路径：`/api/portal/v1/repos/:id/projects/:projectId/automation/recoveries`。沿恢复独立开关，开启须基础READ/VIEW/VIEW_LOGIC/CUSTOM_FIELDS/MEMBERSHIP及明确私有独立绝对event/field DB路径，解析真实路径/junction和static根；不依赖旧AUTOMATION/CONFIG，不启动后台worker或托管凭据。所有mutation沿原WEB_WRITE和同源CSRF。

| 方法 | 后缀 | 严格JSON |
|---|---|---|
| POST | /prepare | actorId,confirm:true,fieldRevision,fixedRevision,genericRevision,target:{id,login},reason |
| GET/HEAD | /:recoveryId | 无body/query，不提供列表 |
| POST | /:recoveryId/review 或 /cancel | actorId,confirm:true,fieldRevision,revision |
| POST | /:recoveryId/resolve | 上述确认及reviewId,pending,handoffs,reason |
| POST | /:recoveryId/accept | 上述确认及reviewId,resolutionId,skipBacklog:true |

revision是恢复记录版本（prepared=1），不是源策略版本；prepare另传两策略版本，缺失引擎为0。32KiB原始字节UTF-8/JSON上限，重复/未知键及凭据字段拒绝；reason最多500 UTF-8字节。pending/handoffs须精确覆盖原快照、正确engine/key或ID/revision及唯一明确动作，不冒名source ack。返回共享`ProjectAutomationRecoveryStatus`：actorId/recovery/currentFieldRevision/latestReview/latestResolution/latestAcceptance/workerManagedExternally:true。原四scope、源actor隔离及旧配置4KiB语义不改。

公共控制复用完整worker，不直接调用持久内核。审计`projects.automation.recovery.<action>`只保存Project/恢复ID、版本、状态和originalAuthorizationCertified:false，不记凭据或完整事实。提交后审计失败、当前权限/会话或字段/最新决策漂移返回409 PROJECT_AUTOMATION_RECOVERY_UNCERTAIN；恢复当前授权后按ID核对，不假回滚、盲重试、启用或重复派发。status只读不消费feed；其它admin不能列举/冒充原发起者。

外部操作员：`npx tsx scripts/project-automation-recovery.ts --prepare|--status|--review|--resolve|--cancel|--accept`，必须选择一个动作，没有默认tick。复用原PROJECT_AUTOMATION_REPOSITORY_ID/PROJECT_ID/ACTOR_ID/TOKEN/SCOPES和GITEA_URL，SCOPES须原四scope原串；不落盘凭据。stdin与HTTP同形，除prepare外另加recoveryId；status只含recoveryId。严格32KiB字节、重复/未知键和私有路径保护相同；CLI不依赖浏览器WEB_WRITE/CSRF或旧自动效果开关，但每次独立核实当前OAuth身份/原生权限。内核不可变恢复记录作为CLI持久审计；错误不泄露凭据，UNCERTAIN明确可能已保存。

本批24新增（HTTP/输入22、独立CLI2）/363专项含完整history/4216全服务及类型/build通过，0失败/跳过；覆盖全部动作提交后logout/撤权、真实审计失败及提交后字段漂移、双accept单赢家、原效果关闭、原CSRF/WEB_WRITE、字节预算/双确认及junction/static/DB别名。初始运行RED保留，但types-red因自有header推断错误未通过，**不称初始为可编译RED**；自身联合类型/返回类型、OAuth POST被错误计作业务写的断言和验证器自导入问题修正，保护不放宽。

首个全新实例真实公共原四scope三身份OAuth10组/6次登录、8次独立CLI调用及全部前序链通过，15次native重启后停止，5220与5020–5030空闲。真实撤权前拒绝/提交后UNCERTAIN、原intent/source位置保全、旧offer有效superseded、显式启用旧积压idle/新事件一次条件分配、8表审计重启完整保全通过；CLI在原效果开关关闭时完成prepare/review/resolve/accept/status及另一恢复prepare/cancel/status。恢复worker业务写0/feed读7，唯一业务写1仅明确启用后的新事件效果。前83索引/7722制品、37patch、1116未改旧源及native源码/binary保全，[本批冻结索引](evidence/r02-project-automation-recovery-http-cli-20261124-artifacts.csv)。

恢复公共接线不再列为缺失；继续其它约定原生动作、资源日历/高级规划和原目标联验，不签全actor治理/全R02.4/全B。45目标12 VERIFIED / 1 IN_PROGRESS / 32 TODO，全B active；仅本地不push/合main/部署/替换旧实例/A UI/Go，学校SSO排除。原生与portal非分布式事务，不认证原授权、未观察ABA或可撤销在途旧POST。
