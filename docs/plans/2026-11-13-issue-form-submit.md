# Issue Form Submission Implementation Plan

**Goal:** 将已交付受限Issue表单校验/预览接到显式创建普通Issue，验证后49→50一个限定能力，不是F08/全B完成。

**Architecture:** 独立WEB_ISSUE_FORM_SUBMIT_ENABLED=false依赖forms/templates，原四scope。POST /repos/:id/issue-forms/submit只接受原preview四字段+confirm:true/nonAtomic:true，限制提交标题200 UTF8字节，正文沿预览32768字节。当前非归档read成员、Issues明确启用、同actor/token/精确grant/会话/仓库/默认分支持续核验，复用preview完整结构revision/规则和答案校验；不自动应用labels/assignees/ref、未知字段拒绝。单次原生POST /issues只title/body，201返回最小issue id/number/title/body/state+nonAtomic。检查返回和两次固定ID read-back、再完整模板结构/当前授权、纯ID审计；首次派发前保留原错误，派发后全部专用未知503，无重试/同名认领/删除补偿。不能承诺事务/无并发变化/持久幂等；相同请求显式重放可能重复创建并触发原生通知，必须文档化。

**Tech Stack:** TypeScript/Fastify/node:test/Gitea28.2.0/Playwright。

用户要求直接开发而非反复方案审批，不委派；学校SSO排除，不改真实.env/业务库/A/C前端/既有服务/共享依赖，不新增scope/真实项目执行，仅全新虚构库验证、默认关闭、本地提交不push/合main/部署。创建属于已有普通Issue创建权限的受限模板入口，不涉及删除/权限变更。

1. 全新原生门禁：普通read成员创建title/body，UTF8/CRLF保真、模板元数据不自动应用/refs保持；显式重复请求会再创建，无原子幂等；归档/单元关闭原生行为记录、撤权拒绝。若必要字段/正文保真不满足停止，不用mock替代。
2. 失败先行：独立开关/严格输入/标题容量、预览与旧路由兼容、revision/元数据/actor/token/grant/默认分支/归档/单元/退出，返回畸形/写后未知/审计失败、零自动补偿→最小实现，专项/类型。
3. 真实四scope双context OAuth：owner/member revision隔离、read成员提交、真实模板变化/归档/单元/撤权/退出、refs/原Issue保持、仅title/body实际POST与ID-only审计。另明确fixture时序阶段首创建成功后真实撤权→503仍存在Issue，无续写/补偿。
4. 冻结源码，顺序全服务/构建/新原生与OAuth、既有工作台4项；历史证据备份/逐SHA恢复，契约/台账/AC/回执、全部失败/源码指纹/凭据模式扫描/SHA与索引字节核对后本地提交。不冒称新UI/全浏览器/非作者/生产。
