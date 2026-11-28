# Discussions category rename and topic move Implementation Plan

> 基线953491f、累计85。继续用户授权的全B方案，按brainstorming → writing-plans → executing-plans自审，不重复请求方案审批、不委派。仅隔离环境、本地提交，不push/main/部署/启用，不改真实env/库；学校SSO排除。

**Goal:** 完成当前admin分类更名与同仓帖子移动，包括跨kind的显式采纳清除确认，保留独立ID/正文/历史/治理状态并验证真实授权与恢复。

**Architecture:** 复用schema2、单space revision事务及既有原生身份/权限/审计/终检封套。新增organization默认关闭flag，依赖governance和基础；无新schema/依赖/scope/UI。

**Tech Stack:** TypeScript/Fastify/node:sqlite与既有真实OAuth隔离验证。

## ADR与自审

1. 不用删除重建分类/帖子（会破坏引用），也不把跨kind移动一律禁用来替代真正重分类。选择原行UPDATE、原UUID与关系保持。分类kind本批不可直接修改；通过主题移动实现重分类。
2. `WEB_INDEPENDENT_DISCUSSIONS_ORGANIZATION_ENABLED=false`，依赖治理；两新路由仍在统一鉴权封套。schema2不变，无自动升级。关organization只拒绝新重分类路由，现有改名/移动数据及治理状态继续生效；关governance对v2仍全部fail closed，旧二进制停机升级要求不变。
3. POST `/categories/:categoryId/name` `{revision,name}` 仅repo admin。名称沿用创建的trim/1..80 code units/320bytes/非法控制字符规则，大小写不敏感唯一且包括归档分类；只大小写变化允许，精确同名422。保留UUID/kind/archive/顺序和所有帖子绑定。admin可更名归档分类，不隐式恢复。
4. POST `/topics/:topicId/category` `{revision,categoryId,clearAnswer:boolean}` 仅repo admin、同space。可从归档分类移出但目标必须未归档；锁闭/隐藏主题也可由admin组织，所有状态完整保留，不借移动解锁/重开/取消隐藏。repo归档仍拒绝全部写，同分类422。
5. 同kind或移入question保留采纳（存在时必须是question→question）；离开question且有采纳时，必须明确`clearAnswer:true`，在同SQL事务清除采纳；其它情况必须false。错误确认409整拒，不默默丢答案。回复/父子/历史及原文始终保留；移回question不自动重新采纳。新分类的当前kind规则立即生效，例如移入announcement后read作者不可再编辑主题，但仍可改自己的回复。
6. 名称/分类元数据变化不增加contentVersion/正文history；space revision仅+1。审计只动作/ID/revision/clearAnswer，不含分类名/标题/正文/历史。提交后未知503/error-only，不重试或补偿；单库事务不等于原生授权/跨库审计原子。
7. 本批不含分类kind原地转换/跨仓移动/批量移动、搜索/订阅/可靠通知/举报/历史恢复/UI或完整F13；这些仍保留在全B范围，不以一批代替全量。

## Task1：RED与最小实现

- 新 `server/discussions-organization.test.ts` 先写分类更名保留绑定与跨kind移动显式清除采纳的HTTP测试，运行记录缺路由404 RED。
- 新 `server/discussions-organization.ts` 承载两命令及SQL；修改 `server/independent-discussions.ts` 输入/事务分支、`server/independent-discussion-routes.ts` flag/两路由和ID-only审计、`.env.example`。
- 两个初始测试绿后补store双连接CAS、冲突/容量/跨space/回收ID、隐藏锁闭/归档/announcement、中途故障回滚及实际COMMIT ACK丢失。补HTTP匿名/CSRF/Origin/HEAD/unknown query及实时identity/token/grant/审计/终检故障。

## Task2：真实OAuth与冻结回归

- 新 `scripts/verify-discussions-organization-portal.ts`，接入 `scripts/verify-collaboration.ts --discussions-organization-portal`。
- 原四scope真实owner/admin和read非admin经HTTP创建帖子/历史/采纳，改名及移动保留完整树，跨kind确认整拒及事务清除；锁闭隐藏保留、目标公告当前权限规则、真实撤权提交后503及owner独立回读、最终读撤权不泄漏，停止备份新路径恢复和flag-off原数据保持。原Issue/PR/refs保留，产品原生API全GET。
- 冻结全部源码；串行新专项、相关/全服务、tsc/build/工作台4、新OAuth及旧governance/基础/batch-plan/fields/Wiki链。任何失败留日志，修复后重新冻结重跑；旧证据和根browser原字节保全。

## Task3：归档与交接

- 新契约/回执、原始日志/manifest SHA/秘密模式扫描/Git索引原字节核验；核验本批Gitea和4480/4580/4180关闭，不强停旧服务。
- 更新四处台账、F13矩阵和A/C清单，只有最终验证归档闭环后85→86一个限定业务能力，不按动作/路由拆计。全B goal保持active，非作者/生产与managed-backup仍PENDING。


## 执行结果

Task1–3作者验证及本地归档闭环完成：最终冻结 **b068799a4df6786f6eaf1b81165781a8032117fe**，57新专项/619相关/2629全服务、tsc/build/工作台4通过，原生4/新真实OAuth9/旧治理10/基础8/batch-plan9/fields9/Wiki7串行全部completed=true；779源码/3612旧证据逐字保全，根browser原报告恢复。[回执](../evidence/2026-11-16-discussions-organization.md)与[契约](../backend-discussions-organization.md)。

保留两个初始缺路由404 RED、扩展测试56/57的未知HEAD注入非空404 body错误预期，以及修正后56/57的匿名无Origin/CSRF POST先403而非401错误预期；只修测试精确匹配既有守卫，未改产品或放宽业务断言。预提交检查发现新测试尾部多空行已清理，最终冻结前后完整重跑。初次OAuth9只作pre-freeze探索，最终不复用。

九种kind组合、名称/唯一键/版本中途回滚、移动+采纳清除中途故障回滚、实际COMMIT后ACK丢失、双连接CAS、跨space/回收ID、所有角色/token/grant/repo前后变化与审计失败均有测试。真实admin晋升→移动提交后撤权503且owner独立回读、终读取撤权404、离线恢复/关organization保留结果已验证。仅隔离schema2，没有新迁移或真实库/env操作。

85→86一个限定业务闭环；完整F13/全B仍未完成，搜索/可靠通知/举报/历史恢复/UI、Wiki及其它F域、managed-backup整合和非作者/生产PENDING。仅本地提交不push/main/部署/启用，学校SSO排除，长期全B目标active。
