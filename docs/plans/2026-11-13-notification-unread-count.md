# Notification Unread Count Implementation Plan

**Goal:** 补F10当前可见Issue/PR的完整有界未读统计，仅真实验收通过后计43→44一个后端子项，不声称全部通知类型或全F10完成。

**Architecture:** 独立`WEB_NOTIFICATION_COUNT_ENABLED=false`依赖既有通知read，沿已批准read:notification（写profile兼容但不请求新scope）。复用逐线程/当前subject/仓库的既有window核验，只在服务内部补窗口ID、指纹和仓库快照，不改变旧HTTP响应。每轮固定20条、最多6窗口/100原生线程（含失权/未支持条目），必须读到实际空窗口；两轮完整结果与原生指纹一致，再全量最终仓库/当前单元及同actor/token/grant/会话复核。只返回`{unreadCount,coverage:{scope:'visible-issue-pr',complete:true},nonAtomic:true}`；repository:null及已支持但未展示的Commit/Repository不计数且不泄露排除数量；坏/未知类型、超限/变化整次失败，无原生/new总数、缓存、索引或写入。不是跨HTTP事务快照/实时强一致，成本和生产预算明确单列，不在UI自动轮询。

**Tech Stack:** TypeScript / Fastify / Gitea28.2.0 / node:test / Playwright。

用户要求直接开发，不重复方案审批、不委派。基线`757f3a3`保留Wiki更名NO_GO；本批不自动push/合main/部署，不改真实.env/业务库/旧服务/A/C页面/共享依赖，学校SSO排除。

1. 新原生探测器/harness分支，用全新虚构私库21个Issue/PR线程核验精确五scope只读、20/1/0、归属/归档/降级撤权/null、原生counter与读取无状态写入，不能拿不经授权过滤的原生counter直接交付。
2. 新`notification-count.test.ts`先红：严格开关/依赖/HTTP、完整分页和100边界、空/排除语义、全原生ID去重、两轮变化/后页变化、晚期前仓撤权/单元/actor/token/grant/退出、坏上游和只读无副作用。最小扩展notifications内部观察、独立count实现、routes/app/shared/.env.example，旧通知契约完全不变；专项/类型/全服/构建。
3. 新真实五scope双context OAuth：21线程、本人隔离/空、read-only/归档、撤权过滤、HTTP/HEAD/CSRF/退出与精确grant；保持原通知写开关关闭、全程零产品通知写。冻结源码后全新原生/OAuth复验。
4. 无新UI，仅既有通知/工作台专项兼容；先备份历史报告与截图，新输出另存后逐SHA恢复。不重跑主浏览器/课程则保留上阶段274/7，不冒称新计数UI验收。契约/回执/台账/AC、原始成功失败/SHA、源码指纹与环境/凭据清理、Git字节核验后本地提交。
