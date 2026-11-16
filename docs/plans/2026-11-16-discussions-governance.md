# Independent Discussions editing/history/governance Implementation Plan

> 基线115e055、累计84。上一轮是实际进展：独立模型/API、真实OAuth、离线恢复与完整归档。继续用户已授权方案，按brainstorming → writing-plans → executing-plans自审执行，不委派，不再反复请用户审批普通业务；只操作隔离测试库，不push/main/部署/启用或迁移真实库，学校SSO排除。

**Goal:** 在真实独立Discussions上完成作者编辑/版本历史和置顶、锁定、关闭/重开、可逆隐藏治理，跨旧入口也不能绕过。

**Architecture:** 继续专用SQLite及原生实时身份/仓库授权；同space共享revision，编辑及历史追加、隐藏及采纳关系处理是单库事务。schema2显式可选升级，开关关闭不抹掉或暴露治理状态。旧schema1仅基础功能仍可不升级运行。

**Tech Stack:** 既有TypeScript/Fastify/node:sqlite，无新依赖/scope/UI/原生业务写/worker。

## ADR及自审

1. 不把治理藏入正文/分类名，不开另一个无法跨库原子的数据库，也不复制另一套授权路由。扩展既有store/同一个route鉴权封套；新增模块承载治理输入和SQL，避免相邻无关重构。
2. `WEB_INDEPENDENT_DISCUSSIONS_GOVERNANCE_ENABLED=false`依赖基础flag。新空库启治理时建schema2；原schema1启治理必须额外明确`DISCUSSIONS_SCHEMA_UPGRADE_ENABLED=true`。升级只新增列及history表、更新version，单SQL事务，保留原ID/正文/分类/作者/时间/revision与关系。未知版本/外库拒绝。没有隐式在线迁移、降级或自动恢复。
3. C对真实库升级必须先停止**全部旧/新门户连接**并做一致离线备份再显式启升级flag；本轮只对fixture如此操作。新版本关闭治理但打开v2时所有讨论业务503，不回退无治理读取。已打开的本版本v1基础连接每次操作及返回前均重查schema版本，升级后fail closed；**旧115e055二进制的已开连接没有这些守卫，不能滚动混跑**。关闭flag不是数据降级；回旧二进制要停机与核验备份，不能声称无损回滚升级后内容。
4. v2 GET正常catalog/detail剔除隐藏主题和回复；隐藏顶层回复同时压制其全部二层子回复，计数/分页/采纳均按当前可见集合。不向普通作者豁免隐藏内容。admin只有明确`GET /moderation/topics[/:topicId]`才可看隐藏内容/状态；正常入口即使admin也不意外包含隐藏内容。治理关闭v2整体拒绝而非忽略隐藏标记。
5. 当前作者可编辑自己的topic title/body或reply body，admin不能冒充他人改正文。announcement的topic作者编辑仍需write/admin，普通read可改自己的回复。省略topic字段保留，显式空正文仍拒绝，至少一个字段。只修改目标内容/版本，不改author/createdAt/parent/category/其它绑定；更新为相同内容422且零revision/历史增长。
6. 每目标contentVersion从1开始（含v1原文），每次实际编辑+1；history保存被替代的版本原字节、替代者ID/login/时刻及本次space revision。当前版本在detail；history只给目标作者或admin，正常入口隐藏不可读取，admin明确moderation history可核对。历史每目标最多50条、同space历史title/body合计最多32MiB，不自动裁剪；第51次编辑413整拒。GET分页20/真实total，不把版本号当全库revision。无历史恢复写或自动删除。
7. admin可pin/unpin、lock/unlock、hide/unhide；topic作者或admin可close/reopen。locked/closed禁止所有新增回复、正文编辑、采纳/取消（admin也不能通过旧基础入口绕过），仍可读；明确解锁/重开后才可写。闭帖不是锁帖，两个状态独立。pin只改变正常catalog排序（置顶在前，其余插入序），不改正文/引用。最多5个可见置顶主题，取消隐藏可能造成上限时整拒，隐藏不隐式取消pin。
8. topic隐藏保留完整树/采纳关系，恢复后按原状态读；reply隐藏若正被采纳，必须在同事务清空采纳，不悬空展示；恢复reply不自动重新采纳。隐藏父reply导致子回复不可写/不可采纳。隐藏的目标只有admin明确治理操作可恢复，不给作者自我解禁通道。归档分类内容只读；admin仍可对归档分类内容做上述治理，但作者close/reopen须分类未归档。repo归档仍禁止全部写，包括治理。
9. 本批不加分类更名/帖子移动、搜索/订阅/通知、举报队列、UI、历史恢复或完整F13/全B计数。SQL原子仍不与Gitea撤权/跨库审计原子；提交后未知统一503/error-only，不重试/补偿。审计只ID/动作/目标状态/revision，不记正文/历史。

## Task1 先失败测试与严格设计边界

新`server/discussions-governance.test.ts`先缺路由404 RED：作者编辑/精确原文历史、admin置顶/锁闭及旧reply/answer拒绝、隐藏树和采纳清除/恢复、历史授权。fixture完全独立。旧3555证据逐字保护。

## Task2 最小共享实现与schema2

新增`server/discussions-governance.ts`严格输入/版本表迁移和治理SQL；`shared/independent-discussions.ts`仅v2新增可选状态及专用history类型。现store增加显式schema/feature边界、共享事务治理分支和可见读取；现route封套注册专用路由/标记，全部仍走同一鉴权/审计/终检，不新造身份权威。`.env.example`补默认关闭与离线升级警告。

先核心绿，再补store/双连接升级后旧连接fail closed、迁移中故障ROLLBACK、v1行逐字段保留、FK完整、跨仓/跨topic/ID回收、历史50/置顶5/分页、固定及独立身份/token/grant末检、审计后未知；原基础47项不放宽通过。

## Task3 真实OAuth与冻结回归

新`scripts/verify-discussions-governance-portal.ts`复用隔离原生身份/权限fixture，只HTTP创建/编辑本地业务。实际read作者精确CRLF/空字段保留/历史/版本，非作者和非admin拒绝；真实隐藏采纳根回复及二层子回复、明确admin隐藏目录/详情/history；锁闭旧基础write拒绝；真实撤权发生在SQL提交后终GET之前，503未知、owner独立回读已编辑状态及历史不重复。停止→离线备份→显式v1升级→恢复新路径/关闭flagv2拒绝并保留。产品原生API全GET，旧Issue/PR/refs保留。

冻结新/旧全部源码后串行新专项/相关/全服务/tsc/build/工作台4、新真实OAuth、旧基础OAuth及旧batch-plan/Projects字段OAuth链。旧3555证据/根browser恢复，任何失败原样保留；不拿前一冻结绿灯替代。

## Task4 移交与本地提交

新后端契约/回执/日志和manifest SHA及Git索引原字节、秘密模式扫描；更新四处台账、F13矩阵和A/C清单，仅实质闭环新增一个限定能力，不按动作/字段/路由计。必须明确schema2及真实库停机升级/备份运维待签收，新库尚未自动纳入managed-backup。非作者/生产PENDING，只本地提交，全B目标active。


## 执行结果

Task1–4作者验证与本地归档闭环完成：最终冻结 **a759ab2e59ae162c37fbff85f86cd030b136f8f2**；42新专项、562相关、2572全服务、tsc/build/工作台4通过，串行原生4/新真实OAuth10/旧基础8/batch-plan9/fields9/Wiki7均completed=true。774源码/3555旧证据逐字保全，根browser报告恢复；[回执](../evidence/2026-11-16-discussions-governance.md)与[契约](../backend-discussions-governance.md)。

原始3条缺路由404 RED保留。初次真实OAuth10是最终constructor COMMIT确认丢失修正之前的pre-freeze探索，最终冻结后重新跑全链；不复用初次绿灯。显式v1升级中途ALTER失败完整回滚、实际COMMIT后ACK丢失不冒称回滚、本版本旧v1连接升级后fail closed、双连接/HTTP内容CAS、历史50/32MiB和置顶5边界、内容/history与隐藏/采纳原子及真实撤权两次均验。

84→85只新增一个限定业务能力，不按路由/动作计。真实库未升级；旧二进制不能滚动混跑，v2关治理503，managed-backup整合和非作者/生产仍PENDING；分类更名/移动/搜索/通知/举报/历史恢复/UI、Wiki与其它F域仍缺。仅本地提交，无push/main/部署/启用，学校SSO排除，长期全B目标active。
