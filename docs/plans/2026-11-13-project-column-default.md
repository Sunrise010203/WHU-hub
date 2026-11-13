# Project Column Default Implementation Plan

**Goal:** 补F09显式设置当前Project默认列，单次原生调用、保留卡片绑定和其它列元数据；仅真实成功后计42→43一个后端子项。

**Architecture:** 原四scope，独立默认false依赖Projects read，不启其它Project/列/卡片写；当前非归档write/open仓库Project、Projects单元及同actor/token/grant/本地会话。复用完整有界列metadata快照，仅允许0或1个默认列；GET/HEAD管理后POST目标列，expectedRevision/confirm/nonAtomic显式确认。双预检、单次原生设置默认列、严格确认与全量回读，只允许default标记转换，排序/标题/颜色/config保留；末次授权及ID-only审计。无CAS/持久幂等/并发原子隔离，派发后失败未知503不重试/反向切回/补偿。不自建DB、分两次清旧设新或修改卡片。

**Tech Stack:** TypeScript / Fastify / Gitea28.2.0 / node:test / Playwright。

用户已要求直接开发而不再方案审批，不委派。学校SSO排除，不改真实.env/业务库/旧服务/A/C页面/共享依赖，不自动push/合main/部署。

1. `scripts/verify-project-column-default-gate.ts`在全新隔离原生实例核对Swagger与真实单次设置接口、返回状态/重复/If-Match、多列唯一default、空Project首列/跨Project仓库、read/nonadmin write、closed/archive/单元、实际降级撤权；Issue/PR及控制Project成员/内容/refs保留。不可可靠限定则NO_GO不做伪接口。
2. `server/project-column-default.test.ts`先红：严格开关/依赖/HTTP/ID/confirm/revision、空/20列/多默认非法/旧revision/no-op/外来列、只写默认字段/一次调用、晚期身份/授权变化、每类写后不确定与保留。最小扩展project-columns及routes/shared/.env.example，旧标题颜色/排序接口不能接收default。
3. 专项/类型后新增原四scope双context真实OAuth脚本与harness，冻结源提交；冻结后新实例原生/OAuth、全服务/类型/Vite及既有工作台/管理12浏览器，备份历史证据并逐SHA恢复。未重跑全浏览器/课程则保留旧main252/12及课程6/1，不称全绿。
4. 契约/回执/台账/AC/总计划、含ops源码指纹、全部失败/原始报告/SHA、凭据扫描、端口/他人文档/依赖清理与index/HEAD逐字节核验，证据本地提交。非作者/生产与其它F09/全B继续保留。
