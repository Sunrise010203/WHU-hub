# 独立 Discussions 作者历史与可逆治理契约（2026-11-16）

在[独立分类/帖子/回复/问答基础](backend-independent-discussions.md)之上增加一个限定业务闭环：作者编辑、历史读取、置顶、锁定、关闭/重开和可逆隐藏。不是完整论坛、完整F13或全B；没有新UI、scope、依赖、worker或产品原生业务写。学校SSO排除。

## 开关与 schema2：C 必须先看

- 基础开关 `WEB_INDEPENDENT_DISCUSSIONS_ENABLED=false` 不变；新增 `WEB_INDEPENDENT_DISCUSSIONS_GOVERNANCE_ENABLED=false`，依赖基础开启。
- `DISCUSSIONS_SCHEMA_UPGRADE_ENABLED=false`，开启必须同时启用治理。新空库启治理直接创建schema2；已有schema1不隐式升级，必须明确允许升级。已有v1只启基础仍保持原v1 JSON形状。
- schema2保留原六表并给topic增加 `pinned/locked/closed/hidden/content_version`、reply增加 `hidden/content_version`，新增规范化 `discussion_history`。升级在一个 `BEGIN IMMEDIATE` 事务中执行，原UUID、正文、作者、创建时间、分类/父子/采纳关系和space revision不变；初始contentVersion=1、四种治理状态false、无历史。
- **不能滚动混跑旧二进制。** 旧基线115e055已打开的v1连接没有新schema守卫。真实库必须先停止全部旧/新门户连接，核验一致离线备份、来源与ACL，再显式升级。本版本已开的v1连接会在后续操作/返回前重查版本，发现v2则拒绝；这不是对旧二进制的保护。
- 本版本治理关闭时可初始化既有v2库，但**所有讨论业务都503** `DISCUSSIONS_GOVERNANCE_DISABLED`，包括基础catalog/detail/settings。不会忽略hidden状态或退回无治理读取。关闭开关不是降级；要回旧二进制必须停机并核验旧备份，不能声称无损保留升级后的编辑。
- 迁移提交前失败整事务回滚。COMMIT已经尝试但确认丢失（也包括提交后初始化失败）报 `Discussions schema result unconfirmed; inspect origin/version and offline backup before retry`；可能已经升级，必须离线检查实际origin/version及备份，**不要假定已回滚或盲目重试**。
- 本批只迁移/恢复隔离fixture，没有迁移真实库、改真实env或启用生产。专用库尚未自动接入managed-backup；生产备份整合、多实例停机、容量、ACL和非作者签收仍待C完成。

## HTTP 与类型

前缀 `/api/portal/v1/repos/:id/discussions`，全部登录；沿用基础UUID、严格输入、CSRF/Origin、private no-store、64KiB请求/2MiB响应和每页20条、page=1..10000。未知query/key及隐式类型转换拒绝。所有变更必须携带当前space `revision`。

| 方法/后缀 | JSON输入 | 权限与作用 |
|---|---|---|
| POST `/topics/:topicId/content` | `{revision,title?,body?}`，至少一个内容字段 | 仅当前作者，改自己的标题/正文 |
| POST `/topics/:topicId/replies/:replyId/content` | `{revision,body}` | 仅该reply作者 |
| POST `/topics/:topicId/moderation` | `{revision,field,value:boolean}` | field为 `pinned/locked/closed/hidden`；closed允许主题作者或admin，其它仅admin |
| POST `/topics/:topicId/replies/:replyId/moderation` | `{revision,hidden:boolean}` | 仅admin |
| GET `/topics/:topicId/history` | 可选page | 该topic作者或admin，普通入口不含隐藏目标 |
| GET `/topics/:topicId/replies/:replyId/history` | 可选page | 该reply作者或admin，普通入口不含隐藏目标/隐藏父树 |
| GET `/moderation/topics` | 可选page | 仅当前repo admin，明确包含隐藏topic的目录 |
| GET `/moderation/topics/:topicId` | 可选page | 仅admin，明确包含隐藏topic/replies的详情 |
| GET `/moderation/topics/:topicId/history` | 可选page | 仅admin，明确读取隐藏topic历史 |
| GET `/moderation/topics/:topicId/replies/:replyId/history` | 可选page | 仅admin，明确读取隐藏reply/父树历史 |

治理成功仍返回基础 `DiscussionWriteResult`：revision+1和topicId，可有replyId；不会回传正文/历史。v2 topic摘要/详情新增 `contentVersion` 与 `moderation:{pinned,locked,closed,hidden}`，reply新增 `contentVersion/hidden/parentHidden`；v1不增加这些字段。管理目录包含可见和隐藏内容，并非只列隐藏项。

历史响应为 `{revision,topicId,replyId:null或UUID,currentVersion,versions:{items,total,page,pageSize:20}}`。每个历史项含 `version/title/body/replacedAt/replacedBy:{id,login}/supersededAtRevision`；reply历史title为null，版本倒序。当前内容仍在详情中，不重复列入历史；contentVersion不是全库revision。

## 内容与历史

- admin不能冒充其它作者编辑正文。announcement主题作者即使原来有write，降至read后也不能编辑主题；自己的回复只需当前read。授权始终用当前原生身份及仓库权限，不信任存储的login或前端按钮。
- topic字段省略则保留；显式空白正文仍拒绝。标题trim，正文精确保留Unicode/空格/tab/CRLF，沿用原字节容量约束。不改作者、createdAt、category、parent、其它回复或采纳绑定。
- 每次实际编辑把被替代版本原文加入history，当前contentVersion+1，记录替代者ID/login、时间及该次space revision。内容与历史在同一SQL事务内提交；无变化422 `DISCUSSIONS_NO_CHANGE`，不增加revision/历史。
- 每目标最多50条历史、每space历史title/body合计最多32MiB；超过413整拒，不裁剪、不默默丢旧版本。历史分页真实total，不把一页当全部。
- 目标作者或当前admin可读自己的目标历史，非作者reader不行。隐藏目标连作者也不能从普通history读取；admin也必须走明确moderation入口。没有历史恢复写、永久删除或批量导出。

## 治理与旧入口的一致性

- 置顶仅改变catalog排序：置顶在前，同组按原插入序。最多5个**可见**置顶主题；隐藏不取消pin，恢复隐藏置顶若超过上限则整拒。锁定/关闭各自独立，不自动联动。
- locked或closed任一为true，都拒绝全部回复、正文编辑、采纳/取消采纳，**admin也不可绕过旧基础入口**；必须明确解锁/重开后才可写。锁闭仍允许读取及授权治理操作。
- 普通catalog/detail/history（即使请求者是admin）不返回隐藏topic。隐藏topic保留完整树和采纳关系；恢复后仍按原治理状态读取。普通作者不能自行解除隐藏。
- 隐藏顶层reply同时从普通读取/计数/分页/history中压制二层子reply，并阻止向该父项新增或编辑子项。明确admin详情保留两者，通过parentHidden标出父项状态。
- 隐藏被采纳reply会在**同事务**清除采纳，不能留下可见悬空答案；恢复reply不自动重新采纳，需主题作者/admin明确选择。
- 分类归档后普通内容只读，主题作者不能close/reopen；admin仍可治理。repo归档则禁止所有写，包括admin治理。关闭整个讨论空间仍保留数据：catalog返回空集合及当前revision/enabled，detail/history与业务写409，admin仍可显式重新开启空间。
- 治理同值422且无revision增长；基础settings/分类归档/采纳的既有同值行为不变。

## 授权、事务与未知结果

继续基础origin/repo ID+created_at、不可变actor/token/grant和初始/提交前/返回前实时原生授权封套。schema守卫与最终revision检查也覆盖新history/明确admin读取；读取完成后撤权不返回已加载正文。

单库SQL事务保证编辑+history、隐藏reply+清除采纳、治理状态+revision的原子性；双连接/同revision HTTP并发只有一个能提交。它**不与原生撤权或独立审计库形成跨库原子**，终检之后的窗口/ABA和同源重装相同ID/创建时间的来源识别限制仍在。

业务COMMIT确认丢失、提交后审计失败或最终授权失效统一503 `DISCUSSIONS_WRITE_UNCERTAIN`，只有error；可能已经生效，先只读核对，不自动重试/补偿。审计仅动作、repo/actor/目标ID、revision与目标治理状态，不含标题、正文或历史。没有可靠审计投递、全局限流、整体deadline或可靠通知保证。

## 验证与剩余范围

[实施计划](plans/2026-11-16-discussions-governance.md)规定冻结后全服务、类型/构建、旧工作台、新真实OAuth和旧链回归，最终状态以[回执](evidence/2026-11-16-discussions-governance.md)为准。作者自验不等于A/C非作者、UI或生产签收。

仍缺分类更名/帖子移动、搜索/标签/其它排序、订阅与可靠通知、举报流程、历史恢复、UI及运维整合；Wiki其它缺口和F01–F27剩余范围不因此消失。默认关闭，仅本地提交，不push/main/部署/启用。
