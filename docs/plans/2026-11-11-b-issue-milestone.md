# B Issue/PR 正文与里程碑生命周期实施计划

> 使用 writing-plans / executing-plans，延续用户多批后集中报告授权；串行执行，不委派。

**Goal:** 补齐里程碑编辑/删除和Issue/同仓PR标题正文编辑后端，并完成原生、真实OAuth与回归验证；不以此替代完整F06/F08结项。

**Architecture:** Gitea仍为唯一真相源；两项新增写能力独立默认关闭。沿用MetadataContext身份/仓库复核，内容编辑允许原生支持的作者或write成员，里程碑管理要求write。双次revision预检不是CAS，要求confirm/nonAtomic，单派发、写后核对，派发后任何失败均503未知，不自动重试/回滚。旧状态/创建/绑定接口保持不变。

**Tech Stack:** TypeScript、Fastify、Gitea28.2.0、Node test、Playwright。

## 设计和边界

- 沿用当前worktree，新codex分支；学校SSO除外，不动真实.env/业务库/旧服务/共享依赖/他人文件，仅本地提交，不推送部署。备份历史证据后测试，串行build/browser/campus。
- 不扩展旧里程碑PATCH(state)白名单，以新增 `/milestones/:milestoneId/management` GET/PATCH及POST `/milestones/:milestoneId/delete` 隔离新默认关闭WEB_MILESTONE_LIFECYCLE_ENABLED（依赖WEB_ISSUE_MILESTONES_ENABLED）。编辑title/description/dueOn，不能改state/counters；删除定义将解除所有Issue/PR绑定，要求confirmDetach，不删除Issue/PR。
- 初始拟用精确UTC时间戳，但原生首轮实际将12:00Z规范为服务端当日23:59:59+08:00，精确时刻写入NO_GO。因此实施改为dueDate（YYYY-MM-DD或null），原生due_on原值仍随快照保存/绑定revision，明确按原生日历日截止而非承诺具体UTC时刻。清空语义继续实测，不猜测null。快照包含状态/计数/日期；不声称枚举或锁住所有绑定。
- 新 `/issues/:number/content` 与 `/pulls/:number/content` GET/PATCH，独立WEB_DISCUSSION_CONTENT_ENABLED。只编辑title/body，不更改state、metadata或Git refs；允许可读的作者或write成员，不将普通read成员视为编辑者。同仓未合并PR与普通Issue（含关闭）为本批支持范围，跨Fork/已合并PR继续明确拒绝，不借此绕过审核NO_GO。内容可能触发原生提及通知，不能承诺无通知副作用。
- 最小复用现有Context，refresh返回已有当前授权结果供作者权限判断；不建设新的持久副本，不重构旧协作服务。新API无UI，交A联调，不冒称整业务UI完成。
- 原生探测追加发现关闭Issue单元后读取404但PATCH仍201；门户因此在快照与写入前独立复核对应单元显式开启，缺失状态不猜测。先保存复现失败测试，再补保护与真实OAuth禁用单元测试。

## Batch 1：原生门禁及里程碑后端

Files: scripts/verify-issue-content-gate.ts、scripts/verify-collaboration.ts、server/milestone-lifecycle.ts、server/milestone-lifecycle.test.ts、server/issue-metadata-routes.ts、server/gitea.ts、shared/contracts.ts、.env.example。

1. 新虚构实例实测write/read、外库ID、If-Match、dueOn设置清空、删除绑定副作用；保存观察及真实状态，不凭schema推断。
2. 先写失败测试：默认关闭/依赖、严格输入/日期/UTF8、revision、权限/归档、两次预检/撤权、删除精确404、未知单派发/审计与CSRF/维护。
3. 最小实现，编辑只传title/description/due_on；删除需204+原生精确404且最终仍授权，403不能作缺失证据。专项及原有metadata回归通过，本地独立提交。

## Batch 2：Issue/PR 标题正文编辑

Files: server/discussion-content.ts、server/discussion-content-routes.ts、server/discussion-content.test.ts、server/issue-metadata.ts、server/app.ts、shared/contracts.ts、.env.example。

1. 原生门禁实测普通writer、readonly作者、readonly非作者，Issue PATCH与PR PATCH状态，标签/负责人/里程碑/PR SHA和refs保持；错误If-Match不能称CAS。
2. 失败测试：作者/write授权、repo/PR身份、strict字段/Unicode/字节限制、旧revision/新head、关闭Issue、跨Fork/merged拒绝、撤权/身份/归档、未知单派发和ID-only审计。
3. 接口只传title/body，双快照预检与写后核对，返回private no-store；旧PATCH(state)不接受新字段，Demo不假装真实持久写入。专项及全服务/build通过，独立本地提交。

## Batch 3：真OAuth与完整回归

Files: scripts/verify-issue-content-portal.ts、scripts/verify-collaboration.ts、docs/backend-issue-milestone-lifecycle.md、B总台账、新证据目录。

1. 新实例精确原四scope双角色真实OAuth；write/readonly作者/非作者边界、里程碑日期/删除Issue及PR绑定、内容正文及原生refs和其它metadata核对。
2. 真页面只验证已有详情渲染和撤权清空；新管理API无UI，必须标记API-only。保存审计、截图和原始报告，不用page.route或业务种行。
3. 全服务/build、206主浏览器后7campus严格串行；新原始报告随Git、206之外新增历史证据动态备份/逐字节恢复，SHA256核验、测试监听关闭，更新台账集中报告。

## 执行结果

- 三个限定批次完成：里程碑管理/编辑/删除和Issue/同仓未合并PR标题正文编辑API，独立默认关闭，无新UI；新增22项服务测试，先失败与原生观察修正均保留。精确时刻因原生归一化改为日历日期，禁用Issue仍可原生PATCH的行为由门户额外守卫拦截。
- 最终原生四组、真实四scope OAuth七组/十条持久审计通过，既有桌面/移动详情显示新内容、撤权清私有数据；不是新管理UI验收。早期六组OAuth报告不冒称最终版本。
- 最终785服务、TypeScript/Vite、206主浏览器后7课程/Pages串行通过，237份历史证据恢复；测试监听关闭，原两文档/共享安装不变。一次清理验证器时间精度误报已修正并保留失败报告，没有修改原环境。
- 原始37文件、385份源码/测试/示例配置指纹及SHA256随Git；回执`docs/evidence/2026-11-11-b-issue-milestone.md`。仅本地提交，不推送部署；非CAS/删除解绑副作用、审核NO_GO及全B剩余差距继续保留。
