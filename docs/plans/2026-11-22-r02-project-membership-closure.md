# R02.3 Project生命周期、卡片顺序及真实无列成员执行清单

**Goal:** 完成原目标的Project/列删除、卡片排序、真实无列成员放置/解绑和原生成员批量，不用204、默认列或本地影子表冒充成功。

**Architecture:** 沿已批准的独立原生扩展路线，从clean `c4d340b`创建新候选，Gitea原生Project/列/成员是唯一权威。旧REST无sorting回读、无成员CAS且不能表达真正无列；仅增加门户观察或重试不能解决。新共同模型协调点及可靠完整上下文/API，再接门户默认关闭入口和durable UNKNOWN；不另建门户关系真相源。

**Tech Stack:** 现有Go/XORM/SQLite、Fastify/TypeScript及原四scope；仅本地，不push/合main/部署/替换旧源码/binary/实例/生产启用/A UI，不派subagent，学校SSO排除。

## 已核对事实与假设

- 原生 `project_issue` 的 `sorting` 是int64，列内按sorting/成员行ID排序；当前 `GetColumnIssueNextSorting` 直接max+1，需先验证最大值溢出不能静默把新卡片排到前面。
- 现有columnID=0是legacy默认列别名，`GetColumnIssueIDs`及Issue映射会将它计入默认列。它不是真正无列，不能改名后签收；`MustDefaultColumn`还会选取/创建默认列，可靠只读不能调用这个有写副作用的方法。
- 旧列删除拒绝默认列，非默认列删除会将成员移入默认列；Project删除会删除自己的列/成员而非讨论。先验证这些实际写、副作用、归档/closed/单元/当前权限，不能先假设删除只改一条记录。
- 新显式无列状态在原生成员中表达，与旧零值别名分离；候选方向是在既有成员加明确Unassigned标志（默认false保留旧语义），不是另建影子成员表。所有旧读/移动/默认列入口必须同时核对，不能只让新API看见一种与旧入口不一致的事实。
- 仓库Project是当前目标，组织/个人Project及跨项目高级规划不能被此目标代签；跨仓/其它Project成员不能被静默过滤或覆盖。排序提交完整明确顺序，不接受不透明rank猜测；读取int64 rank不能经JS不安全整数丢精度。

## 1. 权威现状与行为RED

文件：新独立 `.runtime/native-gitea-source/r02-project-membership/`；本地证据 `.runtime/r02-project-membership-20261122/`。

1. 新baseline保存当前主仓提交、45旧索引/3518旧制品、36旧binary、当前所有门户源、29patch、原生父clean及刚完成的179制品freeze。仅新目录写，不重跑旧finalizer。
2. 阅读 `models/project/{issue,column,column_list,project}.go`、`models/issues/issue_project.go`、所有Web/API/服务成员与删除入口，列出真实写表及共同协调缺口。
3. 先针对当前追加rank最大值写可编译行为失败测试；新无列/精确顺序/删除并发测试同样先失败。编译错误不算RED；失败源码/测试/原输出保留。
4. 当前candidate上的旧无列/卡片顺序原生门禁与真实授权探测复验，不SQL种业务行假装真实无列能力。旧NO_GO保持，直到可靠替代的真实全路径通过。

## 2. 原生共同模型与迁移

文件：新候选 `models/project/issue.go`、新协调/成员模型与测试、必要旧入口；`models/issues/issue_project.go`及必要删除入口；`modelmigration/v29`新迁移与清单。

1. 迁移保留原始成员、零值legacy默认列语义及所有rank；新明确无列字段不能把既有成员偷偷迁移为无列。协调记录只用于DB锁，不是授权版本或另一份成员图。
2. 将成员添加/移动/排序/解绑、列变化/默认列与Project/Issue/仓库删除纳入共同数据库事务协调；统一重入/锁顺序，先锁再重载对象，不能仅锁新端点或用门户Map。检查外层事务回滚不留下行/评论/计数变化。
3. 明确区分未绑定、绑定但无列、legacy默认列别名和真实指定列；放置/清空列位置不等于解绑，解绑不删讨论；其它Project成员不变。旧移动进入真实列时清除显式无列标记。
4. 排序以完整列成员稳定ID排列，拒绝重复/遗漏/外来ID及陈旧集合；原子重排成有界唯一顺序，原rank极值不溢出。列删除对受影响成员的去向必须显式确认，禁止默认迁移冒充成员删除或丢卡；Project删除只清本Project，不动讨论/其它Project。
5. 定向、完整Project/Issue/删除/迁移回归及真实独立事务竞争，覆盖添加对删除、移列对排序、重复绑定、默认列变化与失败回滚；SQLite以外数据库不冒称运行时验证。

## 3. 原生可靠服务/API

在模型通过后，按当前原生真实授权固定接口级清单并先写失败用例，再实现新独立能力。完整有界上下文包含Project/列/原生成员、明确nullable位置与无损rank/稳定ID；read不创建默认列，隐藏/异常/容量拒绝而非部分返回。写的内容revision绑定actor，锁在当前授权/确认之前，单事务变更/精确回读；旧Web/API同样受模型约束。

创建独立新patch及binary，顺序重放、Swagger/fmt/lint/完整Go相关包/clean构建后才真实门禁。必须覆盖真正无列成员（由受控原生写形成）、Issue/PR、当前撤权/归档/单元、陈旧顺序与实际竞争、删除保全；未通过不得解除旧排序/无列NO_GO。内容revision不宣称授权原子或ABA版本。

## 4. 门户单项、成员批量与UNKNOWN

新默认关闭能力，严格decoder/当前授权/preview与精确确认；单项复用有序批量，批量必须表达原生成员事实而非只写本地字段。只推进本批确定变化，所有当前端点/单元与其它Project成员保全。独立durable派发记录，不存图/凭据；部分或未知即停、重复UUID不重派、开关关闭只读恢复，不续跑/补偿或从当前缺失推断删除属于该操作。

真实原四scope OAuth验证无列放置/无列解绑、Issue/PR/排序/列及Project删除/原生成员批量，实际丢响应、进程中断/重启、撤权与内容/其它Project/refs保全；复验旧Project读/管理/列/放置/解绑/成员/字段/规划及贡献链。完整原目标逐项核对、旧制品逐hash保全并新冻结，才将R02.3 VERIFIED。

当前仅启动R02.3，未交付上述新模型/API/门户能力，旧NO_GO保持。45目标11 VERIFIED/1 IN_PROGRESS/33 TODO，历史102/main74不按探测/测试/端点加数；R02.4及其余B、A/C和生产不删减。当前结果只认[R02唯一摘要](../evidence/2026-11-20-r02.md)。

## 2026-11-22 共同模型/迁移检查点

- 第1步行为RED和第2步核心模型已执行：新独立候选clean `174d302`；明确Unassigned、DB事务协调及旧写入口、精确列成员排序、显式删列去向、赋值/评论/计数与外层回滚、migration365→DB366已实现并测。
- 七个相关包393顶层/950通过事件，仓库包4项Windows路径/符号链接失败未修饰；其它六包通过。独立竞争20轮、fmt/配置Linux七包lint通过；仅SQLite运行时验证，不宣称其它DB、原子授权或ABA版本。
- 新检查回执/22源快照在未冻结的`.runtime/r02-project-membership-20261122/`；3518是45索引的记录数，去重路径3516，两种口径分开记录并均逐hash保全。
- 下一批严格从第3步开始：可靠完整有界context、锁后当前身份/授权与内容revision、精确回读及API测试；之后才独立0030/新binary与真实原四scope，再接第4步门户单项/批量/UNKNOWN。仍需完整原目标审计，不能将此模型检查点签成R02.3或全B完成。

## 2026-11-22 可靠原生API及门户decoder检查点

- 第3步原生服务/GET/POST已实现并验证：clean `96154a6`；0001–0030独立index顺序重放精确tree，独立新binary，无旧源码/binary/实例替换。完整上下文、内容revision与当前权限、明确无列/完整排序/显式删列去向/删Project精确回读见[契约](../backend-native-project-membership.md)。
- 十二相关Go包432顶层/1033通过事件，仍4项旧Windows失败，零测试跳过；可靠写事务竞争20轮、fmt/Linux lint/Swagger/OpenAPI通过，旧361路径不变。原生最终真实四scope OAuth10组通过，含真实并发、原生重启、撤权/归档/三个单元和删除保全；只验证SQLite，不宣称跨DB、授权原子化或ABA版本。
- 第4步仅严格响应decoder先行：9测试（RED保留1通过/8失败）、3524全服务、类型构建通过；最终实例全部50/50成功上下文（含并发赢家）消费原始字节严格校验。尚无门户业务HTTP入口、当前授权整合、默认关闭写能力、单项/20成员批量、durable UNKNOWN或门户真实中断验收。
- 当前候选旧成员目录7/guard-aware规划8组OAuth通过；旧无列探针3组及稳定tie-break适配后的排序探针4组仍证明旧接口NO_GO。原历史排序探针的旧非稳定顺序预期失败保留，不改旧源码/结果冒称通过。
- 9新实例及重启进程退出，4990–4998/4790–4798空闲；45旧索引3518条记录/3516唯一路径、36binary、852源、29旧patch和此前freeze保全。新34原生/4门户源、原输出/失败及检查回执位于本批未冻结目录；禁止重跑旧finalizer。
- **下一步直接执行第4步剩余范围**：当前actor/token/grants/origin和完整仓库/单元授权，预览/精确确认与明确本批变化推进，独立durable dispatch/UNKNOWN和单项/20条原生成员批量，真实丢响应/强停/重启/flag-off只读恢复；之后全部旧Project/贡献链及原要求审计再新freeze。R02.3仍IN_PROGRESS/NOT_DEPLOYED，45目标11 VERIFIED/1 IN_PROGRESS/33 TODO，历史102/main74不加数，其余B和A/C/生产不删减。
- 门户接线前必须核对权限证明：仓库DTO的`permissions.write`不能未经核实当作原生Projects单元write（可能实际是Code push）。当前原生POST已在锁后检查Projects write，不另要求Issue/Code write；门户不得以扩大scope/额外Code权限或试写探测代替当前Project写资格。现GET上下文不包含显式write资格，先补足可靠证明或明确读取预览边界，再接写入口；不能由read成功推断write。

## 2026-11-22 原生单元证明与门户当前授权检查点

- 已先核实Code push与Projects write不是同一权限：原生Team基础authorize会与单元mode取max，测试需使用真正custom units（authorize none），不能只降低team_unit行冒充独立权限。修正夹具后在未改产品的父96154a6取得字段缺失的真实RED；HTTP缺header也真实RED。
- 新独立access候选clean61775e3/0031增加projects_write及unit-v1成功header，并绑定进actor revision；不改原生授权政策，不加scope，不借试写探测。31补丁顺序重放精确tree，独立新binary；旧961源码/0030/binary及284旧检查点制品保全。
- 第4步的当前授权session已完成：原始字节严格消费、三轮完整上下文、跨选择共同Project/重叠端点一致、actor/token/grants/origin/仓库/三单元绑定；可写再观察，不用Code push代替Projects write。旧只读project-membership.ts不改，尚无新业务HTTP入口或写派发。
- 21定向/3536服务/类型构建通过；12相关Go包433顶层/1036通过事件，仍4项旧Windows失败；fmt/变更三包Linux lint/Swagger/OpenAPI通过。最终原生10组OAuth50/50解码、独立单元授权/撤权/保全4组通过，均真实原四scope；owner管理夹具单独使用write:organization。两新实例及重启进程停止，4796/4996空闲。仅SQLite，不宣称其它DB、原子授权或ABA版本。
- 接续第4步剩余完整原目标：preview/精确确认及本批预期状态推进、默认关闭HTTP与单项/20条原生成员批量、独立durable dispatch/UNKNOWN、真实丢响应/强停/重启/flag-off只读恢复；再完整旧Project/贡献链与原要求逐项审计及新freeze。不能将当前权限检查点签成R02.3或全B完成；R02.4及其余B/AC/生产不删减。45目标11 VERIFIED/1 IN_PROGRESS/33 TODO、历史102/main74保持，仅本地。

## 2026-11-22 第4步与完整原目标最终验收

原第1–4步已完成，R02.3本地B后端/API **VERIFIED / NOT_DEPLOYED**，最终结论以[R02唯一摘要](../evidence/2026-11-20-r02.md)及[新冻结索引](../evidence/r02-project-membership-portal-20261122-artifacts.csv)为准，前文各检查点保留历史含义。

- 独立默认关闭HTTP、完整当前授权/preview/精确确认与预期推进、单项/1–20有序原生成员批量、独立durable dispatch和UNKNOWN已落地；不是字段库批量或本地影子成员。Project删除后重读原全部端点与其它Project成员。
- 90成员专项/3560服务、类型与构建通过；原生12包434顶层/1037通过事件，4项既有Windows失败、0跳过；fmt/变更包Linux lint通过。新独立0032修复旧关闭/重开响应对象，32补丁精确tree重放，新binary保留旧源码/实例不替换。
- 当前候选原四scope原生OAuth10组全部50/50成功上下文解码、独立单元授权4组、门户13组（真正20成员、实际第二步竞争、丢弃实际native200、提交后撤权）通过。真实派发前和实际提交后强停共6worker，原生/门户重启及flag-off恢复均保持UNKNOWN且不重派。
- 25条旧Project专项（含规划、portfolio、保存路线图）及原完整贡献链30项通过；继承规划夹具和runner均以严格GB18030→UTF8新副本修复编码，与权威原脚本逐段对照未放宽断言。旧失败和原字节保留；既有OSV/模型/验证器模拟仍不是实际CI或模型运行。
- 逐项原要求见[最终审计矩阵](2026-11-22-r02-project-membership-final-audit.md)。45旧索引3518记录/3516唯一路径、36binary、31旧patch、409前检查点制品与859baseline源核对；仅3处有意修改，其余856旧源不变。三次无正常finally回执的尝试不计通过，保留暂停记录并独立检查命令行/端口退出，不伪造完成回执。

只签收一个原目标：45目标 **12 VERIFIED / 0 IN_PROGRESS / 33 TODO**，历史102/main74不加数。接续R02.4自动初始化/分配、燃尽、递归依赖及跨项目高级规划；其它B、A/C与生产不删减。新入口是默认关闭可靠替代，旧通用排序/无列NO_GO保持；仅SQLite运行时，非整批/跨库/授权原子化，ABA/最终观察窗口和生产容量边界不变。仅本地提交，不push/合main/部署/生产启用/A UI修改，学校SSO排除。
