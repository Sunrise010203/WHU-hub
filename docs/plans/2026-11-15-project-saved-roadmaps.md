# 保存统一路线图配置 Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use executing-plans to implement this plan task-by-task. 用户已明确连续自主开发、不再重复方案审批；不委派。

**Goal:** 持久保存并管理用户明确选择的同仓/跨仓路线图配置，应用时实时核验所有目标并读取真正统一路线图，不保存旧结果或把定义当授权。
**Architecture:** 归属一个原生仓库Project的个人/共享配置，沿PROJECT_VIEWS_DB_PATH和现有origin/version绑定，独立加性表不改旧saved-view数据形状；新默认关闭功能。复用portfolio严格输入、保存查询规范化、完整两轮读取和最终SQL证明，加一个内部完成门禁使归属Project的最后授权以及定义revision也在最终字段证明保护范围内。
**Tech Stack:** TypeScript/Fastify、Node SQLite、现有Gitea adapter/MetadataContext/OAuth、Node tests及新隔离实例。

基线e7a2708，累计79限定子项，前一turn已完成代码/真实验证/归档/本地提交，是有效进展。完整F01–F27目标不缩减，学校SSO排除；只本地提交，不push/main/部署/启用，不改真实.env/业务库/旧服务，不运行用户或模型代码。

## 设计与取舍（已自行复核）

- 不采用localStorage/旧卡片快照：无跨设备和服务端共享/撤权核验。也不把路线图JSON塞进旧单Project query：旧schema含义不能改变。使用同配置库的独立加性表，复用最小数据库初始化函数，旧schemaVersion1和saved_views表/响应原字节不改；无新scope/库/原生产品写/UI。
- 新WEB_PROJECTS_SAVED_ROADMAPS_ENABLED=false，依赖SAVED_VIEWS及其原依赖，不隐式启PORTFOLIO。定义get/list/修复/归档在portfolio或字段类型开关关时仍按完整已知语法可管理；apply明确要求portfolio/customView及全部旧门禁，不忽略条件。
- 路径 /api/portal/v1/repos/:id/projects/:projectId/saved-roadmaps；GET列表(page1..10000/archived true|false，20条/hasMore)、POST创建；GET /:roadmapId；POST /update /archive /restore；GET /apply。正文32KiB；非列表无query；读取无body；POST沿Origin/CSRF。
- 创建严格{name,visibility:'personal'|'shared',definition:ProjectPortfolioRequest}；更新严格{revision,name,definition}完整替换；归档/恢复{revision}。UUIDv4、160字节名称、规范definition<=24KiB；visibility/creator/归属不允许修改。日期窗口固定保存，非自动滚动范围。
- definition复用1..5唯一目标、公共UTC1..366天/scale、各自source UUID与原有字符串查询；规范保存默认scale、查询规范集合/AST和强制includeUnassigned。只存定义，不提前扫描卡片或假称字段/日期值可执行；live apply再验活动字段/类型/日期/公式/必填/完整容量。读取定义不限当前字段类型flag，关flag不丢条件。
- 配置归属anchor仓库Project；个人仅creator(id,login)，共享当前anchor read可读、write可管理。每次get/list/restore及新定义写前后，都核验所有目标当前read/Projects单元/原生Project归属，固定/独立刷新actor-token-grant；记录每目标repo id/ownerId/owner/name安全绑定，改名/转移需明确更新重新绑定，不自动漂移到新scope。list对完整21条候选授权，任一失权整页拒绝，不泄露目标/条件/hasMore或静默丢项；当前失败不代表空清单。
- 失权/删除目标不阻止显式修复完整新定义或归档：update只授权新目标；archive只授权anchor并返回{id,revision,archived}，绝不回放旧定义。restore仍需当前全部目标。anchor归档禁止任何配置写；归档的目标仓库可作为只读来源。get可读归档定义；apply拒绝归档配置。
- 每anchor个人各100/共享合计100（含归档）；BEGIN IMMEDIATE容量检查、SQL revision+状态CAS；无永久删除/所有权转移/同名唯一/创建幂等。列表/最终响应256KiB拒绝边界，不截断。底层portfolio完整未筛256KiB/100关系仍先验，最终包装也不能越界。
- 定义CRUD前后原生授权与SQL审计不构成分布式事务，提交后审计/授权/版本确认失败409 SAVED_ROADMAP_WRITE_UNCERTAIN，可能已写入、不盲重试。定义本身含敏感标题/条件，失权get/list不回放；archive元数据回执是显式例外，只返回无业务内容的ID/版本/状态。
- apply先读取可见定义和版本，调用真实portfolio；新增第6个可选内部completion对象{authorize():Promise<void>,assertCurrent():void}。portfolio最后全目标原生检查后await归属/定义目标绑定授权，再await最终actor检查，最后同步执行全目标字段revision和定义revision证明；此后不await。防止最终anchor检查修改先前字段或配置的窗口；无global atomic/ABA/最终观察后窗口保证。

## Task 1: 失败测试与存储（先红后绿）

Files: shared/project-saved-roadmaps.ts、server/project-saved-roadmaps.ts、server/project-saved-roadmaps.test.ts；server/project-view-database.ts和project-saved-views.ts仅提取原数据库初始化；已有portfolio test-fixture用于真实多目标语义。

1. 新HTTP专项先测关闭/依赖、严格输入/规范化、个人/共享与跨目标权限、失权不回放/修复归档恢复、CAS/分页100上限、schema/origin/加性旧库兼容、重启及关portfolio/类型flag、只存定义/无卡片缓存。
2. 跑 npx tsx --test server/project-saved-roadmaps.test.ts，保存实际红数。
3. 实现最小表与严格输入，SQL原子容量/CAS；复用旧savedViewQuery规范化，不做通用配置框架。旧store初始化行为保持一致，专项转绿。

## Task 2: 路由、实时应用与最终证明

Files: server/project-saved-roadmap-routes.ts、server/project-portfolio.ts、server/app.ts、.env.example。

1. 注册默认关闭路径并将原权限/审计上下文接入；读取和写后终检全部目标，失权/变更整请求拒绝。
2. apply复用portfolio并加入最后anchor授权/定义证明；加测试后目标/最终anchor读中改首目标字段、改定义/归档、撤权/三单元、固定及刷新token/grant/actor、审计/提交后失败未知，以及零命中不能藏错误或预算。
3. 跑新专项、旧saved/views/portfolio专项、tsc；审查并本地提交冻结源码。

## Task 3: 新真实链及回归（串行）

Files: scripts/verify-project-saved-roadmaps-portal.ts、scripts/verify-collaboration.ts。

1. 新隔离Gitea、真实四scope OAuth/reader与writer、多私仓/同仓多Project/真实Issue及PR alias；所有定义/字段值通过API设置，不种业务SQL、不mock上游。
2. 实测个人/共享CRUD、存储无结果、live改值/成员、定义版本冲突、失权get/list拒绝与修复/归档回执、最后anchor检查时改字段和定义、提交后真实降权未知、开关关闭与重启/原数据保留。
3. 冻结源码后 npx tsc --noEmit、npm test、全Projects与列、npm run build、工作台4；新真实链及旧portfolio/roadmap/saved/fields/membership/mixed/formulas/defaults/required受影响链全部串行。OAuth期间不重建dist，等待原句柄不中断重跑。
4. 历史原字节保全、SHA/-text/raw index/凭据/新链接校验，恢复根browser-tests报告，仅关闭本批隔离实例与测试监听。

## Task 4: 交付与计数

全部完成才79→80计一个限定配置生命周期+live apply能力，不按CRUD/目标/测试拆计。更新契约/回执/全范围矩阵/台账/A-C并本地提交；跨项目依赖/关键路径、燃尽/自动分配/可靠事件/通用自动化、其它F域及全B未完成，非作者/生产/容量PENDING。无整体deadline或原子撤权承诺，目标保持active。

## 本批执行结果

- Task 1–2完成：23项先红后绿，扩至50新专项；相关157专项通过。冻结源码4132d1b，数据库仅提取共用初始化并新增独立表，不改旧行。
- Task 3完成：服务2292、Projects与列888、类型构建、工作台4；新真实OAuth8与10旧链全部串行通过。真实末段字段/定义变化及提交后降权均实际发生且按契约拒绝/返回未知，无业务SQL种值或mock。739源码、3109历史证据逐字不变，根browser报告恢复；11本批实例及测试端口关闭，旧服务不动。
- Task 4：契约、回执、全范围入口/台账和A-C同步更新，79→80仅一个限定能力；证据SHA/原字节索引/凭据模式/新链接核验随归档执行。仅本地提交，未push/合main/部署/启用；全B目标继续active。
