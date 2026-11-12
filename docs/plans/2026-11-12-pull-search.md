# Cross-repository PR Search Implementation Plan

**Goal:** 在既有F12职责内补当前用户跨可读仓库PR关键词搜索，不把普通Issue列表改名；Wiki历史正文原生ref被忽略的NO_GO单列，不计完成。

**Architecture:** Gitea唯一真相源；独立`WEB_PULL_SEARCH_ENABLED=false`，GET/HEAD `/api/portal/v1/search/pulls`，仅q/state/page，固定20。复用普通Issue搜索的三窗口/双当前讨论/最终授权算法，显式区分原生type=pulls、当前PR单元和PR alias/merged元数据；原Issue API形状、开关与类型不变。最小摘要不返回分支/源仓/作者/正文/URL/total，无新UI/DB/scope或写操作。原生搜索索引非原子，无完整索引/精确总数/SLA承诺。

**Tech Stack:** 既有Fastify/TypeScript/node:test、新虚构Gitea28.2.0实例、原精确四scope双context真实OAuth。

沿用户要求直接连续实施；不委派，不改真实.env/库/旧服务/共享安装。基线`214d8aa`包括A最新UI，不回退A更新。此批本地保存，后续阶段发布另行记录，不把前次main已发布事实冒作本批发布。

1. 新原生门禁：两可读私库21 open PR的20/1/0，closed/merged、同词Issue与隐藏库排除、PR全局Issue alias身份、归档、独立单元和真实撤权/refs；成功才实现。
2. 新失败先行`server/pull-search.test.ts`：开关独立严格、原Issue兼容、输入/HTTP/HEAD、摘要/merged、分页、畸形/重复/超限/混入普通Issue、当前PR单元/归档/授权、内容/状态/索引变化、晚期身份/token/grant/退出、403/404不当省略。
3. 最小共享算法扩展`server/issue-search.ts`，新pull路由/类型和.env.example默认关闭；不修改A源/旧Issue响应，不读取PR源仓分支或提交审核。未合并closed与merged必须区分，merged仅closed。
4. 专项/全部服务/构建/类型，冻结受测源码后新实例原生及真OAuth，主浏览器再课程/Pages严格串行；保全旧证据，新输出另存。A新增回归基线/失败如实保留，不删除测试凑绿。
5. 契约/台账/全域矩阵/AC待签收及原始证据/源码/Git摘要。实际验收后新增1个限定PR搜索能力36→37，不是F12/全B完成；Wiki历史正文仍NO_GO，学校SSO排除。
