# B Issue 关联读取与治理实施计划

> 使用 brainstorming / writing-plans / executing-plans；延续已确认全量B及自主连续多批授权，当前会话串行执行，不委派。学校SSO排除，只本地提交、不推送部署，不动真实环境。

**Goal:** 交付同仓普通Issue依赖/阻塞关系读取，以及管理员讨论锁定和置顶管理；不以只读或拒绝接口冒称完成依赖写入/F08。

**Architecture:** Gitea唯一真相源，精确原四scope，新功能默认关闭。关系读取限定当前仓库普通Issue，完整有界分页与双读/末次授权，不返回URL、正文/人员。管理快照绑定Issue身份/内容/状态/metadata/锁状态和完整置顶顺序，admin且非归档/Issue单元开启；显式confirm/nonAtomic与双revision预检，不是CAS，单派发/写后核对，派发后失败503未知，不重试/补偿。

**Tech Stack:** TypeScript、Fastify、Gitea28.2.0、Node test、Playwright。

## 原生观察与方案选择

初步新实例1794404204148：依赖新增201、删除实际201（不是schema宣称200），read删除404；自依赖201且须核对持久化，循环/重复500。普通write锁定/解锁403。先继续实测owner和真正锁定后的评论/置顶行为，不按schema猜实现。

三种关系写方案：直接映射原生（自依赖/循环语义不可靠）；门户遍历图再写（无法消除并发成环、不应称DAG保证）；先只读、写入待原子约束修复（本批采用）。不建立第二套关系库或靠本地锁假装覆盖原生客户端。关系写入明确NOT_IMPLEMENTED，不增加拒绝写路由凑完成。

## Batch 1：原生门禁、关系读取

Files: `scripts/verify-issue-governance-gate.ts`、`scripts/verify-collaboration.ts`、`server/issue-governance.ts`、`server/issue-governance-routes.ts`、`server/issue-governance.test.ts`、`shared/issue-governance.ts`、`shared/contracts.ts`、`.env.example`、`server/app.ts`。

1. 新实例实测依赖方向/分页、自己依赖自己是否持久化、循环/重复、删除状态；记录准确NO_GO边界。同时核对admin/write/read锁定、锁后评论及置顶/取消/禁用单元/归档。
2. 先写失败测试再实现GET `/repos/:id/issues/:number/relations`，独立 `WEB_ISSUE_RELATIONS_ENABLED=false`。只读成员可读、归档可读，对应单元必须开启。dependencies表示此Issue依赖谁，blocks表示此Issue阻塞谁。
3. 每方向固定50/页、最多100条加终止空页，不截断；去重ID/编号，拒绝跨仓/PR关系而非静默删掉，投影{id,number,title,state,updatedAt}。两次完整读取一致、末次身份/仓库与Issue复核；不保证原子图快照。专项绿后本地提交。

## Batch 2：管理员锁定/置顶

Files: 同一服务/路由/专项；`scripts/verify-issue-governance-portal.ts`。

1. 新开关 `WEB_ISSUE_GOVERNANCE_ENABLED=false`，不依赖关系读取开关。GET `/issues/:number/governance` 管理快照；POST `/issues/:number/governance/lock`和`/pin`，请求 `{expectedRevision,confirm:true,nonAtomic:true,locked|pinned:boolean}`。
2. 先写默认关闭、admin/read/write/撤权/归档/单元、严格字段/Unicode/预算/CSRF、旧revision/两次预检、写后身份/状态/文本/metadata/其它pins、单派发/未知/审计失败测试。
3. 锁定PUT原生`/lock`，无自由文本原因（空对象）；解锁DELETE无body；pin POST/unpin DELETE均无body。只按原生作用锁普通讨论，不承诺冻结作者编辑/状态/全部写通道。置顶不开放重排，保留其它置顶相对顺序，不覆盖原生容量规则；无变化409。无新UI，ID-only审计。
4. 新真实四scope OAuth owner/admin成员与read/write边界、依赖读取方向、锁后评论/解锁、pin/unpin和refs保持、关闭单元、撤权/退出；不mock、不种业务表、不运行仓库代码。

## Batch 3：完整回归与交付

1. `npm test`、`npm run build`；完整主浏览器后课程/Pages严格串行，先备份276历史文件，另存本次结果再逐字节恢复。
2. 原始失败/成功日志、native/OAuth报告、SHA256、最终源指纹随Git；不复制数据库/配置/凭据。检查测试监听关闭、原文档SHA和mtime/junction/共享依赖不变。
3. 更新契约、全量计划及B台账；分批本地提交，最终clean，集中报告完成和真实NO_GO/待办，不称全B完成。

## 执行结果

- 三个限定任务完成：同仓普通Issue依赖/阻塞读取、管理员锁定/解锁、置顶/取消。独立默认关闭、无scope扩展/新UI；依赖写安全NO_GO保留，未实现写路由或伪造DAG约束。原生实际自依赖持久化/循环500、归档仍能治理/关单元仍能pin的事实均保存。
- 15项新增服务测试，初11项缺路由全红，补四项边界中两项先复现失败再修复；专项80、完整800服务/构建通过。最终原生四组、真四scope OAuth六组/六条ID-only审计及旧移动详情/评论验证通过，无mock/业务表种行。
- 随后206主浏览器后7课程/Pages串行通过，276历史证据原字节恢复；监听关闭、原文档/共享依赖/junction不变。29份原始证据与391份源码指纹、SHA256随Git，回执`docs/evidence/2026-11-11-b-issue-governance.md`。
- 仅本地提交，不推送部署、不动真实环境。非CAS/未知503、依赖写未实现、全B差距与A/C签收继续保留，学校SSO排除。
