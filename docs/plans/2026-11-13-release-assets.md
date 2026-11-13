# Release Assets Read Implementation Plan

**Goal:** 补F18真实Release附件目录和受授权二进制下载，不用原生URL冒充下载交付。

**Architecture:** Gitea唯一来源，独立默认关闭read开关依赖Releases；原四scope、当前仓库read/Release单元、草稿write隐藏、归档可读。先原生门禁验证固定路径/绑定及私有字节下载；不能安全取得时不实现伪接口或计完成。若通过，限定完整目录最多100附件、下载最多1MiB，严格元数据/字节长度和摘要，双观察及最终身份/仓库/Release/附件复核；无上传删除/UI/新DB。

**Tech Stack:** Fastify/TypeScript/node:test，现有Gitea28.2.0隔离器及真实四scope OAuth。基线d02ef7c；不委派、不改真实.env/业务库/旧服务/外部依赖。沿用户明确直接开发授权执行，不再请求方案审批。

1. `scripts/verify-release-assets-gate.ts`：新私库/已发布与草稿Release、真实multipart二进制附件、外来Release/仓库ID、read/draft/归档/关闭单元/匿名及实际撤权；记录字节SHA及refs，无产品验收冒称。
2. 门禁GO后写`server/release-assets.test.ts`先红：默认/依赖/输入/HEAD、目录/下载、草稿隐藏、绑定/变化/严格UTF8/元数据/容量、外部URL/跳转/部分响应/字节不符、晚期撤权/身份/token/grant/会话。新产品仅固定GET，禁客户端URL与任意路径。
3. 最小`server/release-assets.ts`及既有Release注册入口；共享最小类型/.env.example。失败不发私有部分结果、不自动重试，不承诺原子授权/整体deadline/生产容量。
4. 专项及全服务/类型/构建，冻结后全新原生与双context真OAuth，既有Release浏览器专项；保全历史证据。上一批main全套252/12和课程6/1已严格对照，若不重跑全套明确记录，不能宣称全绿或改A断言。
5. 契约/台账/AC交接与原始SHA证据。本地提交默认关闭，不自动push/部署。只在真实产品下载验证后新增1能力37→38，非完整F18/全B；学校SSO排除。
