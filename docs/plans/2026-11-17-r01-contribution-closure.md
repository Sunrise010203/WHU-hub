# R01 Fork/PR 核心贡献闭环实施清单（2026-11-17）

> 当前检查点：`3d58644`个人间接Fork创建/状态/PR创建与共享父链局部冻结通过，3212服务、304相关、新生命周期真实OAuth8/长历史9及全部旧相邻/完整链30 passed；21源一致、66新制品，8a6ca28/76旧制品及真实失败保留。R01.1/.5恢复VERIFIED，45目标5 VERIFIED/3 IN_PROGRESS/37 TODO；历史98/main74不加数，R01.6不结项。下一批只读Diff/审核消费延用当前父链，不开放审核写入、不push/合并/部署/启用。

> 执行方式：按 writing-plans / executing-plans 串行执行；用户已授权按重排计划继续，不再请求方案选择，不使用子代理。R00 本地验收已结束，当前主要工作包为 R01。

**Goal:** 补齐真实 Fork 上游同步到独立审核、反馈/修改、保护合并的贡献闭环；分项以 R01.1–R01.6 验收，不把原生探测或快进子能力计作完整 R01。

**Architecture:** 原生双仓库当前权限、精确身份/grant与incarnation仍为权威。旧 compare 对象导入与审核复用草稿路线保持 NO_GO；先验证只向本人 Fork 推送的隔离 GitHTTP 替代，完整预计head lease，不用owner凭据代办。实际导入历史必须明确确认持久副本/撤权边界；无新依赖/scope/生产启用。

**Tech Stack:** 现有 TypeScript、GiteaAdapter、隔离bare GitHTTP、Fastify、Node测试/真实OAuth；完整日志放`.runtime/`，Git仅简短结论与索引。

**后续检查点：** R01.3已启动，`47c23db`专用回复/锚点原生5组观察完成，类型/94相关及`1327565`旧评论原生5/OAuth7兼容通过，19份新索引与排序真实失败留唯一摘要。局部回复隔离为正面前提，原生集合仍不能证明root/parent/多行范围；完整目标未完成。当前45目标5 VERIFIED/2 IN_PROGRESS/38 TODO，历史98/main74；未改产品、无新计数/推送/合并/部署。

**当前检查点：** `f9a9612`的R01.1发布确认/清理后终授权加固与R01.5明确冲突解决已本地冻结验收，3191服务、新OAuth10与全部旧链通过，历史97→98、main74；45目标5 VERIFIED/1 IN_PROGRESS/39 TODO。16受测源SHA/字节未变，69制品索引与失败见唯一R01摘要。下一步按本页R01.3步骤核验专用回复隔离和可信锚点；不计探测为交付，不解除R01.2 NO_GO，不push/合main/部署/启用。下段为前一检查点记录。

**执行记录：** Task1快进/lease原生前提已通过，另补安全分叉合并/冲突门禁。Task2产品源码`2a99a41`已实现，具体接口以[同步写入契约](../backend-fork-sync-write.md)为准，以下候选为开工时的规划，不再表示接口尚未实现。冻结`4b377df`新实例10组真实OAuth及旧ancestry/content/Git lease/完整协作链均通过，12受测源码SHA未变；目标转移/实际降权前两轮Windows目录占用失败保留。R01.1本地VERIFIED，历史限定子项97、main仍74；R01.2–.6未完成，不签收完整R01。

## Task 1：同步写入的原生安全前提（非产品交付）

**文件：**新增`scripts/verify-fork-sync-write-gate.ts`；仅在`scripts/verify-collaboration.ts`添加专用入口/准确scope。

1. 新虚构私有上游与个人直接Fork；普通贡献者只有上游read，本人Forkwrite。明确按ID/分支/完整SHA核对，filtered fetch仅从受信两端到隔离临时库。
2. 上游新增后证明目标旧head是其祖先；只对Fork ref作一次精确旧head lease，核对原生Fork目标head、上游未改、无PR/额外ref。
3. 原生Fork并发提交后旧lease拒绝且不覆盖；分叉时双向祖先检查失败，不直接force/reset。快进成功不能称分叉合并/冲突处理已交付。
4. 验证Fork私有独有提交没有因本路径在上游变得可读；实际撤去上游read阻止新fetch，观察本人Fork保留副本的可读性，不能承诺撤权自动擦除已转移内容。
5. `npx tsc --noEmit`、`npx tsx scripts/verify-collaboration.ts --fork-sync-write-gate`；失败保留，不放宽旧NO_GO，不计新增业务。

## Task 2：R01.1 产品接口与完整写入验收

**拟新增文件：**`server/fork-sync-write.ts`、`server/fork-sync-write.test.ts`、`shared/fork-sync-write.ts`及真实OAuth验证脚本；路由接现有Fork边界，独立默认关闭。Task1通过才写具体契约与RED测试，不能把下面候选当现有API。

- 候选只读计划：固定上游/Fork ID、双分支/完整SHA，返回严格绑定actor/token/grant/两端incarnation/权限/head和传输意图的revision；不得借旧预览proof冒充新的写授权。
- 候选显式同步POST：所选双SHA/expectedRevision/confirm/nonAtomic/明确历史副本保留确认；无URL、作者、正文、任意ref或owner凭据输入。成功给最终head/原预期head/实际方式；不返回仓库文件原文。
- R01.1须明确快进、分叉、冲突三种真实行为。快进使用已证明祖先和单次lease；分叉合并须另验不执行用户merge driver/钩子的有界替代及正常父链；冲突不得静默改正文或强制回退，交R01.5实际显式解决。
- 两端最终授权、原生保护拒绝、真实并发/源撤权/目标降权/推送后未知，ID/hash-only审计；派发后未知503不重试/回滚/重建目标。作者本机不是A/C或生产批准。
- 先补失败测试，再最小实现，运行受影响Fork/refs/Git/auth专项、全服务/类型/构建和旧Fork预览/创建/PR/内容链。真实写入OAuth通过前保持IN_PROGRESS，不先计业务完成。

## Task 3：其余贡献闭环，不借同步结项

- R01.2：独立review草稿ID隔离及提交head证明；原集合POST会发布旧草稿，未验证替代前继续拒绝，不删除他人/已有草稿。
- R01.3/R01.5：行/多行线程、过期锚点、解决、suggestion与来源分支冲突实际写回，以完整版本/lease防覆盖；先验证原生或最小可靠替代。
- R01.4：真实草稿/正式转换及可信状态证明；忽略draft字段、标题约定不冒充独立状态。
- R01.6：间接Fork、长历史/重写/来源删除及双端终检；超预算明确拒绝不是完整能力。所有分项完成后再做非管理员Fork→PR→反馈→修改→独立审核→保护合并联验。

每个当前业务只保留一份最终验收摘要，细日志/原始失败另留`.runtime/`。R01未完成不转R02刷小切片；main同步仍需候选评审，保留main独有A前端，不随本清单push/merge/deploy。

## R01.2 当前实施步骤：显式审核ID原生门禁

1. 新增单独原生门禁及harness入口，使用全新私有上游/个人Fork、非PR作者审核者、两个PR。保留同actor已有含隐藏行评论的PENDING；再创建无评论PENDING，核对是否取得真正独立ID/正文/head，旧草稿必须逐字段不变。重复/并发创建不能靠查询或进程锁取得隔离。
2. 对全新干净PR的显式`POST reviews/:id`验证准确head、错PR/错actor与重复提交；对头移动验证旧草稿是否被改写、请求的commit是否被忽略。已有草稿场景即使显式ID提交成功，也不能由此声称创建阶段隔离。
3. 门禁通过才设计产品写API、RED测试、默认关闭实现与真实OAuth/撤权/保护回归。任一步显示隐藏内容会被复用/发布，保留NO_GO及真实证据，先调查最小可靠替代，不删除旧草稿、不冒充已完成、不默认owner代办。

验证：`npx tsc --noEmit`与`npx tsx scripts/verify-collaboration.ts --fork-review-isolation-gate`。原生PAT夹具不是产品OAuth验收；本步骤不增加业务完成数。

执行结论：`05afd39`新原生7组观察执行完成，显式ID路线仍NO_GO，具体复用/后加入隐藏行/审核head自动改写见[审核边界](../backend-fork-reviews.md#7-r012显式id替代仍不满足写入门禁)。R01.2保持IN_PROGRESS，未实现/开放产品写入；最小可靠替代需要原生隔离创建并永久固定head，或原子内容revision提交。缺少原生扩展的源码/变更批准不擅自替换二进制；后续先在R01内推进独立目标，不转R02刷小切片，不重复同一探测计完成。

## R01.5 当前实施步骤：明确冲突选择写回来源Fork

**假设与取舍：** 复用R01.1双端授权/小图预算，跨库仍本人直接Fork；同时覆盖同仓库的不同base/source分支（当前write非owner亦可），否则不能只用Fork场景签收R01.5。间接Fork与长历史仍属R01.6，不缩减其目标。冲突解决不依赖尚缺的原生审核写入。采用隔离bare树对象与逐路径明确决策，禁止checkout/执行项目代码；复用原同步发布器的双父提交、最终授权、精确旧head lease和未知结果处理，不扩展通用Git写入口，不改普通同步的跨库限定/冲突拒绝。

1. 新增`server/fork-conflict-git.ts`及真实Git RED测试：只接收原算法判定的完整冲突集合；展示三阶段对象，支持精确选择base/fork/upstream、明确删除、普通/可执行文件的明确base64新内容。binary/symlink/gitlink仅作惰性对象选择，不执行；目录/文件冲突的最终树必须完整合法。遗漏/额外/重复路径、畸形对象/超预算均拒绝，自动合并的非冲突文件必须保全。
2. 新增`server/fork-conflict-resolution.ts`、shared契约与服务/HTTP RED测试；独立默认关闭`WEB_FORK_CONFLICT_RESOLUTION_ENABLED`。GET读取固定双head冲突，POST计划只计算明确选择的候选树，POST解决重复同选择与候选revision及明确确认；revision再绑定完整决策，不借旧只读冲突或同步preview作为发布凭据。复用同步发布器，审计另用`fork.conflict.*`仅ID/hash。真实PR联验发现内部ref/对象发布后，两个写入口均补`confirmPullPublication:true`；临时库清理后再终检授权，禁止释放已撤权的冲突字节。
3. 新隔离原生/真实原四scope OAuth，证明实际PR来源分支收到正常双父child、双方非冲突修改与选择字节正确、旧lease/保护拒绝、真实撤权及已应用后未知不重试回滚。跑受影响Git/Fork专项、全服务/类型/构建及相邻同步/内容/完整协作链；通过前R01.5保持IN_PROGRESS，不计完成。

命令：`npx tsx --test server/fork-conflict-git.test.ts server/fork-conflict-resolution.test.ts`、`npx tsc --noEmit`、`npm test`、`npm run build`；新专用门禁入口只在验证脚本中增加，完整原有夹具不缩小。源码/RED/实际失败留`.runtime/b-completion/r01-5-20261117/`，最终只更新R01唯一摘要及独立制品索引；不push/合main/部署/启用。

## R01.3 下一实施步骤：回复隔离与可信锚点前提

**假设与取舍：** 旧平面行评论/单ID解决不能代表完整线程，多行范围不能从position或相同路径猜测。旧审核集合POST仍NO_GO；本次只探索尚未实际验证的专用回复路径，不重复审核隔离探测来增加完成数。suggestion代码块不是已应用状态，也不是可直接执行的补丁。

1. 在R01.5完整冻结链结束后，新建独立原生门禁：虚构私有同库PR、当前write非作者、read成员、已提交根评论与调用者已有隐藏行PENDING。专用reply请求必须记录实际review归属/原草稿前后差异；再验证回复的回复、错PR、read成员权限，不能因201就声称独立线程或草稿安全。
2. 核对schema及真实集合是否暴露持久root/parent、多行起止/side和历史锚点；精确root解决后观察全部相关review，来源推进后记录实际旧锚点，不把聚合后的平面位置当线程。完整结果放`.runtime/`，唯一R01摘要只记结论/限制/索引。缺少可信关系则保持完整线程未交付，不用门户自建“官方线程”补造原生事实。
3. 只有锚点与隔离前提可验证后，才实现产品回复/多行与suggestion应用。实际应用必须绑定明确正文/范围、原review/comment及完整来源head，精确旧head lease、当前授权/保护和未知处理，不直接执行Markdown/项目代码，不自动套用过期范围。若需原生扩展，记录具体最小能力和变更批准依赖，不升级现有二进制或写原生数据库。

验证入口拟为`--pr-thread-reply-gate`；原生PAT观察不是产品OAuth验收。验证脚本/观察组数不计新增业务；R01.3最终仍须完整线程/多行/过期/解决/suggestion并发闭环，不能以局部探测结项。

执行结果：入口已由`47c23db`实现，两个同锚点独立根的新实例5组观察完成，专用reply不动调用者隐藏PENDING；但实际无root/parent、多行范围，单ID解决不传播、旧commit/position未自动映射新head。后续不重复同一探测计完成；继续研究固定版本下的明确范围与精确lease写回，若完整线程需原生扩展，先取得对应源版本/变更批准，不用客户端分组或本地“官方线程”补造事实。兼容首失败是完整集合顺序翻转，`1327565`仅按ID排序后比较全部字段/数量，原生5/OAuth7新实例通过，原始失败保留。

## R01.6 当前实施步骤：完整有界历史与真实Fork网络

**假设与取舍：** 保留原四scope、当前身份授权、8MiB/4096对象/单blob64KiB预算；“长历史”不等于无限仓库容量，但不应让固定depth128或独立256提交上限拒绝仍在完整对象预算内的合法历史。选择完整分支filtered fetch＋完整父图校验，而非继续加深shallow后猜测祖先；不执行项目代码。此阶段不宣称解决传输pack/临时磁盘总配额或生产容量。间接Fork关系须先观察真实原生parent与PR来源，不能从共享commit推断同网络或仅删除parent守卫。

1. 在新原生夹具核对原始仓库→个人Fork→另一用户的间接Fork：实际parent ID、目标为Fork的PR、目标为原始仓库的PR、来源分支删除后的权威状态。仅原生观察不计产品交付；不重跑旧审核/草稿路线凑结果。
2. 先写真实Git RED：1000提交完整历史的快进/分叉/冲突、4096对象边界与历史缺失/旧shallow拒绝；服务RED禁止depth截断。只去掉固定深度/256提交限制，保留完整联合图、对象个数/字节和无lazy-fetch检查。通过后再按原生关系证据最小扩展对应产品授权，不允许任意无关仓库写入。
3. 全新真实原四scope OAuth验证超过128/256的实际同步与冲突写回、完整父链及双方refs/PR发布事实，旧lease/保护/真实撤权未知回归；受影响服务、全服务、类型/构建和相邻旧链均通过前不签当前变更。来源删除/重写、非直接Fork与内容编辑可靠并发缺口仍须逐项补齐，不能仅用长历史一项勾掉R01.6。

完整日志与RED放`.runtime/b-completion/r01-6-20261117/`；源码另冻，唯一R01摘要和独立制品索引记录，不修改旧冻结清单，不push/合main/部署/启用。

### 下一批：Fork创建、状态与PR创建的真实父链

前一冻结兼容批次结束并核对指纹后才修改受测产品。范围只扩展当前本人个人Fork创建/状态/PR创建，不把Diff、审核、标题正文编辑或保护合并自动放开；它们继续按各自门禁拒绝未支持场景。目标仓库可以是Fork，但来源必须沿真实parent链到达所选目标，不能凭相同commit或owner名字证明网络关系。

1. 复用同步已有的至多16中间仓库遍历，提取最小共同父链读取函数给同步及Fork生命周期两个真实调用者；保留各调用者错误/授权语义。先补RED：间接来源、Fork作为目标、缺失/循环/过长父链、来源删除/重写与中间仓库撤权。每个当前read、准确actor/token/grant与仓库incarnation都需复核，不为测试删掉旧拒绝断言。
2. 创建仍只派发一次原生POST，确认准确个人owner/名称/直接parent与可见性，不自动采用同名仓库；状态和PR创建逐ID证明完整到目标的父链，原生head路由必须返回准确所选repo/分支/双SHA。写前变更拒绝，派发后变更或失权仍503未知，不重试/改名/删除补偿；门户进程内防重入不冒称全局唯一性。
3. 全新虚构私有网络与原四scope真实OAuth：产品创建间接Fork→按ID查询ready→向原始/中间目标创建真实PR；真实中间撤权、来源删除、实际head改写、派发后失权及最终PR身份核对。运行相关服务/类型/构建与相邻同步/冲突/旧完整链；全部通过前保持R01.6 IN_PROGRESS、历史98，不把局部生命周期扩展计作完整贡献链。

新增日志/源快照另放`.runtime/b-completion/r01-6-lifecycle-20261117/`，不覆盖本节前一冻结或旧证据；无新scope、依赖、生产开关或二进制变更。

执行检查点：先保留生命周期RED（间接来源/目标Fork、凭据/grant与incarnation未绑定、审计started后撤权仍派发）；提取`server/fork-lineage.ts`给同步和生命周期两个实际调用者，保留同步原错误code/v3绑定序列与预算。生命周期增加准确ownerType/createdAt、actor/token/精确grant、父链身份/权限与最终审计后授权复核。首绿80/81中仅旧foreign404因提前元数据验证变422失败，改为先隐藏不属于本人的来源，再校验完整元数据，未改旧断言。`1794916110925`首真实原四scope OAuth8通过；新增精确16/17层及审计终检后85相关/类型通过。此为首候选检查点；最终`3d58644`全服务3212/相关304、冻结OAuth8/长历史9与全部旧相邻/完整链30 passed，21源不变、66制品，R01.1/.5恢复VERIFIED；R01.6不结项，历史98不变。
