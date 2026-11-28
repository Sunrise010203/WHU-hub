# 跨项目原生依赖与关键路径 Implementation Plan

> 使用 brainstorming → writing-plans → executing-plans；用户已明确连续自主开发，不重复审批、不委派。上一goal turn是progress：34d0202完成保存统一路线图配置及全部证据，本批基线34d0202，累计80限定子项。

**Goal:** 基于真正的原生Issue依赖与完整Project成员，读取跨Project/跨仓依赖图并分析可证明的关键路径，不另建一套关系或把展示排序当依赖。

**Architecture:** 复用portfolio完整多目标读取及最终字段证明；新独立默认关闭的只读规划入口。原生关系读取需新隔离门禁证明跨仓方向/PR alias/分页/失权行为。唯一Issue身份保存各Project出现与各自计划，不把同一Issue的不同计划静默择一；图不受展示过滤隐藏。缺失/冲突计划、边界依赖或原生成环都明确诊断，不伪造关键路径。可计算的闭合DAG给出UTC整日finish-to-start零lag的持续时间、前后推导、总时差与全部关键边。

**Tech Stack:** TypeScript、Fastify、现有MetadataContext/Gitea/ProjectPortfolio与Node tests、真实隔离Gitea/OAuth。

## 设计自审与取舍

- 不接受客户端自带边作为真实依赖，不增加门户关系库或原生写，不包装旧已知自环/并发成环的危险写路线。使用现有原生依赖/blocks为唯一关系源；原生不足时保留实测结论，不伪称全域图能力。
- 按仓库ID+原生Issue ID建立唯一节点，保留number/kind、Project出现及各自真实日期。PR沿Issue alias；重复Issue计划完全相同可合并工期，缺失或不同不能选择一个有利值。无日期的节点/边仍展示诊断而非失踪。
- 图scope为所选完整Project成员和这些成员的全部直接依赖/blocks，非全站发现或递归闭包；边界端点若在已选仓库，独立当前授权及Issue明细核验后显示最小信息和boundary标志。不在已选授权仓库的关系整请求拒绝，不访问原生URL或泄露隐藏端点。存在边界则不把子图最长链冒充完整关键路径。
- 图和容量在过滤前完整构建，零命中仍校验关系/周期/预算。保留完整portfolio100成员关系/256KiB；规划额外节点/边/字节有界且超限整拒，不能丢边。具体限额在实现前固定。
- CPM限定确定的日工期、finish-to-start零lag，无工作日历/资源平衡/滞后/实际完成预测。原生open/closed如实展示，不把关闭日猜成实际完成日；分析是当前计划网络而非历史事实。使用统一分析起点及原计划开始日期作为release约束，最长终点倒推总时差；完整UTC日期不裁剪到显示窗口。
- 所有目标先授权再读卡片/关系；关系两轮完整列表、正反向一致性和当前endpoint投影，最后再读关系并全目标复核；所有await后同步字段证明，避免新关系检查重开旧SQL窗口。仍非分布式快照，ABA/最终观察后窗口/无整体deadline和生产容量签收明确保留。

## Task 1: 原生跨仓/PR门禁

新增scripts/verify-project-planning-gate.ts，接verify-collaboration.ts的--project-planning-gate。新虚构私仓/普通read/Issue与真实PR；创建fixture原生关系不算产品写。实测方向、limit/page空页、同Issue多Project、PR支持、跨仓失权后的列表及endpoint、归档和Issue/PR单元关闭行为，保存原始最小观察，不保存凭据。无生产或旧实例操作。

## Task 2: 失败测试与确定性图/CPM

shared/project-planning.ts、server/project-planning-analysis.ts及.test.ts。先用真实日期例子验证串行/分叉/汇合、多条等长关键路径、非关键浮时、release约束、窗口外工期、重复一致/冲突/缺失计划、边界、空图、自环/多节点周期、确定排序、闰年及日期溢出。先红再实现。计算不做网络/SQL或用户代码执行。

## Task 3: 真实关系读取/门户

server/project-planning.ts、project-planning-routes.ts、app.ts/.env.example；必要时只给portfolio内部completion增加完整轮观察钩子，不改旧preview/saved apply形状。新HTTP专项先红，验证当前授权、固定/刷新凭据、先全授权、严格输入、分页终止/反向一致、边界不泄露、零命中/容量、后仓改前仓关系/字段、最终撤权与开关独立性。

## Task 4: 串行全回归与交付

新增真实四scopeOAuth链，无mock/业务SQL种值。冻结源码后全服务、全Projects/列、类型构建、工作台4、新链及旧portfolio/saved-roadmaps/roadmap/fields/旧Issue关系链回归串行；OAuth期间不重建dist。历史3176文件以实际枚举为准逐字保全、browser根报告恢复；本批实例关闭、原服务不动。契约/回执/台账与A-C真实交接，全部门禁通过才80→81计一个业务能力，不按图/CPM/API拆数。

## 不变边界

只本地提交，不push/main/部署/启用，不改真实.env/业务库/旧服务，不运行用户或模型代码，不增加scope或外部资源。学校SSO排除；全F01–F27范围保留。可靠依赖写/资源日历/自动化、其它Projects与其它F域仍未完成，A/C非作者与生产PENDING，长期B目标active。
