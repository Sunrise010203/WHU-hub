# 本人公开个人关系计数 Implementation Plan

**Goal:** 补 F11 本人 following/followers 可见公开个人账号完整有界计数；只有真实验收通过后新增1个限定能力，44→45，不称全F11/全B完成。

**Architecture:** 独立 `WEB_SOCIAL_COUNTS_ENABLED=false`，依赖 social read/lists，不启关系写，不扩原四scope。复用已有窗口逐账号当前资料、隐私过滤和三窗口稳定校验，增加仅内部 observation；每方向最多100原生账号、20/页、必须实际空页，跨页ID/login去重。两轮两方向完整观察一致，再对所有计入账号重新核对公开个人身份及投影，最终同actor/token/精确grant/会话复核。只输出两计数、明确visible-public-users覆盖和nonAtomic，不泄露原生/排除总数，不用profile里的原生counter。不加UI/DB/缓存/依赖/原生写；非事务快照，请求放大和生产预算另列。

**Tech Stack:** TypeScript/Fastify/Gitea28.2.0/node:test/Playwright。

用户已要求直接开发、不反复方案审批/不委派。基线`6390abd`保留已读守卫；本批独立分支，仅本地提交，不自动push/合main/部署，不改真实.env/业务库/A/C页面/共享依赖，学校SSO排除。

1. 重跑既有全新原生社交门禁：实际21账号20/1/0、本人隔离、private/limited仍被原生列出；这些原生总数不能当可见公开个人计数。
2. 新失败先行测试：开关/依赖/HTTP、空集合/过滤/100和101（含排除项）、跨页重复/变化、两轮与跨方向晚期隐私变化、token/grant/actor/退出、最终资料绑定/坏上游、旧窗口投影及写开关兼容。最小新增count函数/类型/路由和内部observation，专项/全服务/构建。
3. 新真实四scope双context OAuth：空、21/21与另一actor1/1；private/limited过滤到20、实际取消/恢复关系、匿名/CSRF/HEAD/参数/退出、零产品原生关系写入；冻结源码后全新复验。
4. 既有工作台兼容专项（不冒充新计数UI），历史证据先备份、新输出另存后逐SHA恢复。契约/回执/台账/AC、全部失败、源码指纹/凭据模式扫描/SHA、Git字节验证后提交。主浏览器/课程若未重跑须明示。
