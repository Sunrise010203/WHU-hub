# Repository Projects Read Implementation Plan

**Goal:** 在现有B职责内读取Gitea原生仓库Projects目录和有界看板，不伪造Projects模型。

**Architecture:** 原生为唯一真相源，独立默认关闭且不扩原四scope；先验证实际API/仓库归属、单元、分页、卡片来源及真实撤权。产品仅固定路径GET/HEAD，拒绝任意URL/跨仓关系，最小投影、两次完整观察与返回前当前授权/会话复核，不提供写入/新UI/DB。

**Tech Stack:** TypeScript, Fastify, node:test, existing isolated Gitea28.2.0 and real OAuth Playwright harness.

用户已要求直接开发，不重复展示方案或索取批准。学校SSO排除，仅本地提交，不推送/合main/部署、不改真实配置/库/旧服务/依赖，不委派子代理。

1. `scripts/verify-projects-read-gate.ts`：新虚构实例核对目录/详情/columns/cards模型、分页/默认列、私库read、其它仓库ID、归档、单元禁用及真正撤权。先保存观察；无法证明的语义不编造实现。
2. `server/projects-read.test.ts`：先缺路由红测；覆盖默认关闭/严格输入、真实模型最小投影、完整有界分页及空集、错误/超限/重复/跨仓/状态/顺序变化、最后权限/凭据/grant/退出。按原生发现收窄具体契约，不将故障当空。
3. `shared/projects.ts`、`server/projects-read.ts`、`server/projects-read-routes.ts`与app/config：最小只读实现及当前原生单元映射；所有返回文本/原始JSON严格校验，不扩普通详情或其它功能行为。测试通过后冻结源码。
4. `scripts/verify-projects-read-portal.ts`：新双context真实四scope OAuth，项目/列/卡片真实创建仅用于夹具；当前编辑/归档/禁用/撤权/退出、只读无refs变化。专项/全服务/构建/类型检查与真实原生/OAuth最终重跑；206主浏览器后7课程严格串行。
5. 备份并恢复617份历史证据，记录新输出/失败与环境核对、含ops的源码指纹，磁盘/index/HEAD核验。只有实际通过才累计32→33（整个目录/看板按一个只读能力），不把F09/全B或A/C非作者/生产签收标为完成。模板表单、Blame资源及其它B业务缺口保留。
