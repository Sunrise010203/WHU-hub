# Project Card Placement Implementation Plan

**Goal:** 补F09同仓Issue/PR到指定列的绑定及同Project跨列移动；不含解绑、跨仓/跨Project搬移、排序、批量、新UI/DB或额外scope。沿用户直接连续开发指令，不重复索取方案确认。

**Architecture:** Gitea唯一真相源。独立默认关闭且依赖Projects read；当前非归档write、open仓库Project、明确Projects及候选讨论单元、actor/token/精确grant/会话复核。按仓库内number读取真实Issue alias取得全局ID，不接收客户端全局Issue ID。复用原生完整有界看板双观察，前后Project配置/候选alias核对；revision绑定原Project/config/完整列卡片与候选正文指纹及Project成员ID集合。单次列成员POST，完整回读/最终授权/ID-only审计，派发后任意失败未知503，不重试/解绑/反向移动补偿。无CAS，不承诺预防并发覆盖。

**Tech Stack:** Existing TypeScript/Fastify/node:test, Gitea28.2.0 isolated disposable fixtures, exact-four-scope real OAuth/Playwright. 真实.env/库/旧服务/共享依赖不动，仅本地提交，不推送部署，不委派。

1. `scripts/verify-project-card-placement-gate.ts`及harness分支：真实read/write、绑定/移动/重复/错If-Match、其它Project成员保留、PR全局alias、closed讨论、外仓/列、closed Project/归档/三个单元、降权及真正撤权，refs不变；保存实测结论，不从Swagger推断成功。已发现原生null是无Project成员、绑定/移动更新Issue.updated_at、禁用Issue/PR单元仍201，门户必须守卫。
2. `server/project-card-placement.test.ts`先红：开关依赖、最小快照/不暴露正文或其它成员、严格HTTP/输入/ID、候选归属/普通Issue与PR、单元/closed/归档/权限、真实空/100容量、旧revision/noop/action不符、不可枚举成员拒绝、单次派发各类未知结果、保留其它列/卡片/成员/config/正文、晚期撤权/token/grant/退出及审计。
3. 新增服务和路由，最小导出复用`parseProjectCard`，不改旧读取行为；GET/HEAD `/projects/:projectId/cards/:number/manage`返回候选摘要、当前列或null、列id/title、Project、revision/nonAtomic；POST `/projects/:projectId/cards/:number/placement`只接受expectedRevision/confirm/nonAtomic/action(attach|move)/columnId。候选已属当前Project但未出现在有界列清单时422，不把未知列成员当未绑定；无绑定原生null明确支持。最多20列/100卡片、候选正文256KiB/成员100。绑定满100拒绝，已有卡片移动不增加数量。
4. 两独立真实OAuth context：read→非admin write、Issue绑定/移动、PR绑定/移动、closed讨论、当前单元/归档/closed Project/外来列/真实撤权/退出，真实其它Project卡片/refs及内容保持，ID-only审计和375px旧工作台兼容。冻结源码后专项/全服务/build/tsc、新实例原生/OAuth，206浏览器后7课程严格串行，新输出保留后恢复745份历史证据。
5. 契约/台账/当前矩阵/全量计划/A-C待签收、失败成功原始证据、含ops受测源码与磁盘/index/HEAD摘要，环境只读核对。实际通过才35→36（一个限定绑定/移动子项），非完整工作包；卡片解绑/排序/跨仓/全成员账本、F09/B及非作者/生产仍未完成。
