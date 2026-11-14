# Issue Template Metadata Application Plan

**Goal:** 补F08模板元数据显式预览/确认创建业务，覆盖原有form/Markdown，原生一次POST创建含标签/负责人/分支；不把原生提示当授权或隐式自动应用。

**Assumptions:** 延续用户自主执行授权、Gitea唯一数据源和原四scope。原有title/body-only API完全保留，不新增scope、不修改真实服务或A/C页面。新的元数据创建至少要求当前仓库write、非归档和Issue单元明确开启，独立默认关闭；普通read成员仍用旧接口，不获得管理元数据的能力。

**Architecture:** 先全新虚构实例验证原生一次POST labels IDs/assignees logins/ref落库及权限行为、无CAS/重复/撤权。通过后新独立默认false能力及preview/submit路径，复用旧表单/Markdown显式内容校验；选定模板的原生标签名/负责人名/ref全部验证并解析到当前仓库完整候选/现存分支，两次完整有界观察与精确actor/token/grant、用户明确确认绑定。未知/不存在/重复/歧义/不可分派/非分支ref整单拒绝，不部分应用/创建后补写，不支持隐式默认答案。用户必须看到最终正文和完整metadata计划；提交再观察，单POST、两次固定Issue回读及最终授权，不确定503不自动重试/认领/补偿。

**Tech Stack:** TypeScript/Fastify/node:test/Gitea/Playwright。

1. 原生门禁并记录成功及失败原始JSON：真实可用元数据/read与write、同请求重复、错误If-Match、归档/Issue关闭/撤权、原Issue和refs保留；native不满足则保留缺口而非改旧接口隐藏降级。
2. 按实际原生结果细化契约/边界与预算，写红测试证明新路由/开关/完整proof及安全边界，再最小实现，不把拒绝测试当作业务交付。
3. 服务/类型/构建及新真四scope双context OAuth覆盖两种格式、原生元数据确实应用、真实候选/模板变化和派发后撤权、旧title/body-only兼容；浏览器回归与历史证据保全，冻结源码/回执/台账/AC和SHA/index核验后本地提交。

无新UI/生产/非作者签收、持久幂等/事务/CAS/原子撤权/全量模板规则/管理；CRLF frontmatter旧缺口不顺带绕过。学校SSO排除、不委派、不push/合main/部署，不开启不可逆删除或真实外部执行。52计数只在实际能力验证交付后再加，不按探测/接口/测试数计。
