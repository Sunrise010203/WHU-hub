# Project Column Metadata Implementation Plan

**Goal:** 补F09仓库Project列创建及标题/颜色编辑；不含删除、排序、切换默认列、卡片绑定/移动、新UI、数据库或额外scope。用户要求直接连续开发，不重复索取方案确认。

**Architecture:** 原生唯一真相源；独立默认关闭且依赖Projects read。当前非归档write/明确Projects单元/精确grant/actor/token/会话；只管理open仓库Project。管理快照绑定Project原生配置和完整有界列元数据，双观察/最后授权，显式revision/confirm/nonAtomic。单次派发、响应/完整列回读/最终快照核验；任何派发后失败未知503，不重试/删除/反向补偿。原生无CAS时公开并发覆盖、创建容量竞态及无持久幂等限制。

**Tech Stack:** Existing TypeScript/Fastify/node:test, isolated Gitea28.2.0, exact-four-scope OAuth/Playwright. 保持原真实.env/数据库/服务/依赖不变，仅本地提交，不推送部署，不委派。

1. 新增`scripts/verify-project-columns-gate.ts`与harness分支；全新虚构repo验证Swagger实际列字段、read/write非admin创建编辑、空模板首列/已有默认列、颜色清空/规范、同名、closed/归档/单元、错If-Match、跨Project/仓库列ID、降权及真实撤权；保存原生结果和卡片/refs。
2. 新增`server/project-columns.test.ts`，至少覆盖开关依赖、严格HTTP/输入/ID/颜色/控制符/容量、快照绑定、分页空集/重复/跨Project、权限/closed/归档/单元、旧revision/无变化/同名、单次写/未知结果及晚期会话/配置/列变化/审计失败；先运行失败日志再实现。
3. 新增`server/project-columns.ts`与routes，最小导出复用Project列解析/原始JSON/actor和管理快照，不改变原读取/Project写行为；GET/HEAD `/projects/:projectId/columns/manage`，POST `/projects/:projectId/columns`，PATCH `/projects/:projectId/columns/:columnId`。只接受title/color等明确字段，不暴露creator/URL/卡片。最多20列，原生20/页只以空页结束；创建精确同名409/容量413。编辑保持ID/default/sorting及其它列投影/顺序，不发送这些字段。
4. 新增真OAuth验证器：两个真实context，read到write、创建/编辑/清颜色、原生已有卡片绑定与其它列/config/refs保持、归档/closed/禁用/撤权/退出、严格HTTP与ID-only审计、375px旧工作台截图。冻结源码后专项/全服务/build/tsc、全新原生与OAuth；206浏览器后7课程严格串行，新输出保存后恢复709份历史证据并SHA核对。
5. 更新契约/台账/剩余清单与A-C待签收，纠正过期“未交付”条目但不改历史失败事实；源码含ops指纹和原始证据SHA、原文档SHA/mtime/依赖/测试端口核对。仅实际通过才34→35（归一子项，不当完整工作包）；F09/B仍未完成。最后磁盘/index/HEAD核对及本地提交。
