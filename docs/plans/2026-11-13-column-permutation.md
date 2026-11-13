# Project Column Permutation Implementation Plan

**Goal:** 补0..20现有列的显式完整顺序调整；成功验证后计47→48一个限定能力，不是完整Projects或原子批量事务。

**Architecture:** WEB_PROJECT_COLUMN_PERMUTATION_ENABLED=false独立依赖Projects read，原四scope、不启单列/标题颜色/其它写。GET/HEAD /projects/:projectId/columns/permutation/manage；POST /columns/permutation仅expectedRevision/confirm:true/nonAtomic:true/columnIds完整无重复正整数数组。复用完整列管理快照及单列sort写入安全核验；排序值规范化为请求下标0..n-1，已相同sorting跳过，ID顺序已相同409无写。逐列重新比revision、同actor/token/grant/当前非归档write/open Project/Projects单元，保持标题/颜色/default/Project config及其它列元数据。新增内部派发通知只标记确实即将调用原生PATCH的边界；此前失败保持原错误，任何一次派发后再失败均专用503，停止剩余、不重试不补偿。成功再完整快照确认期望ID顺序/sorting/最终revision，ID-only整体审计；已有逐列审计可保留已完成前缀，不充当持久操作回执。

**Tech Stack:** TypeScript/Fastify/Gitea28.2.0/node:test/Playwright。

用户要求直接开发不反复方案审批、不委派；这是可逆排序业务而非删除/扩scope/真实项目执行。非原子并发覆盖、部分完成/ABA/无持久幂等必须明确，不能拿预检或最终读回称原子。原生不满足明确顺序或不允许只sort时不实现。学校SSO排除，不改真实.env/业务库/A/C前端/共享依赖/既有服务，仅本地提交，不自动push/合main/部署。

1. 全新原生门禁：普通writer完整置换/显式恢复，错误If-Match、故意失败前缀未回滚；Issue/PR/控制Project卡片、元数据与refs保留、权限/生命周期边界。
2. 失败先行：开关/HTTP/完整集合/0与1列no-op/20列、revision/actor/grant/权限/单元及config变化，首次派发前与派发后错误区分，明确部分完成停派/无补偿/审计，旧单列契约不变→最小复用实现；专项/类型。
3. 双context真四scope OAuth：真实非admin置换与恢复/卡片和refs保全；真实降级/撤权/生命周期；额外受控传输故障夹具（若使用须与无mock正常OAuth结果区分）。冻结源码后新实例顺序复验、全服务/构建。
4. 旧工作台4项兼容，历史证据备份/逐SHA恢复；契约/台账/AC/回执、全部失败、source指纹/凭据模式扫描/SHA及索引原始字节检查后本地提交。不冒称新UI/全浏览器/课程/非作者或生产已验收。
