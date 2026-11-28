# 独立 Discussions 本人订阅与持久站内通知

> 2026-11-16后续：[受保护离线保留/导出/恢复候选](backend-discussions-notification-retention.md)及DISCUSSIONS_DB_PATH的managed-backup覆盖已新增代码，包含隐藏/失权记录的本地运维流程，但不开放在线admin收件箱或自动替换源库。下文“运维导出/恢复/备份整合尚缺”是本页原始验收时点；当前边界以新契约和[回执](evidence/2026-11-16-discussions-notification-retention.md)为准，真实停写采用/ACL/生产和非作者签收仍未完成。

> 2026-11-16后续：[本人显式通知清理扩展](backend-discussions-notification-cleanup.md)新增独立POST，明确选择1–100条本人当前可见通知后事务删除，admin不能代删；无自动保留/运维全量恢复。下文“四入口/无删除”是本页原始90子项验收范围，当前扩展以新契约和[回执](evidence/2026-11-16-discussions-notification-cleanup.md)为准，生产容量门禁仍保留。

F13后端增量，沿[独立讨论](backend-independent-discussions.md)及[治理](backend-discussions-governance.md)。只涉及讨论自己的订阅和仓库级站内收件箱，不是原生Issue/PR通知、全站收件箱、邮件/提及/忽略偏好或完整可靠跨通道投递。学校SSO排除；没有新依赖/scope/UI/外部worker/产品原生写。只在隔离环境验证，不改真实配置/库、不部署或启用。

## 开关、schema4与回退约束

严格布尔`WEB_INDEPENDENT_DISCUSSIONS_NOTIFICATIONS_ENABLED=false`，依赖基础和governance，不依赖tags/search/organization/history-restore。新启用库创建schema4；既有1/2/3必须停止**全部**门户进程与其它写者、一致离线备份原库/配置，然后单进程显式`DISCUSSIONS_SCHEMA_UPGRADE_ENABLED=true`升级；核验后关闭升级许可。schema4在同讨论库增加`discussion_subscriptions`和`discussion_notifications`及两个索引，没有第二个跨库通知源。

v1先补治理结构、v1/v2再补标签结构，与4的两表同一SQL事务；保留旧列值/原文版本/history/回复树/采纳/旧绑定，origin.version变4，迁移不产生space revision或通知。迁移失败回滚；实际COMMIT后ACK丢失只能报schema result unconfirmed，须离线检查及核对备份，不盲重试或冒称回滚。旧已开连接看到4会fail closed；不能让旧二进制重开4，不支持在线降级/滚动混跑。governance关闭时4的全部讨论业务仍fail closed。

**关闭新flag只关闭四个订阅/通知入口，不停止schema4已存在订阅的同事务通知记录。**旧内容修改仍产生约定事件，重开后可读；不清订阅/通知、不降级schema、不补造关闭基础服务期间未发生的操作。已有4即使tags flag关闭，目录/详情/无tags搜索仍理解并返回真实标签，标签管理/筛选继续遵守各自flag。若需停止收通知，应在有权时明确取消本人订阅；不能把关闭入口当作取消全部人的偏好或恢复旧二进制。

## 接口与权限

前缀`/api/portal/v1/repos/:id/discussions`。所有入口原四scope/精确grant、当前真实actor/token及原生仓库ID/created_at/归属/权限绑定，私有no-store、Vary Cookie；POST继续受CSRF/Origin/maintenance及仓库归档只读规则。

| 方法 | 路径 | 输入/结果 |
| --- | --- | --- |
| GET/HEAD | `/topics/:topicId/subscription` | 无query；`{revision,topicId,subscribed}`，仅本人 |
| POST | `/topics/:topicId/subscription` | `{revision,subscribed:boolean}`；`{revision,topicId,subscribed}` |
| GET/HEAD | `/notifications` | 可选`page`及`state=all\|unread`；`{revision,unreadTotal,notifications:{items,total,page,pageSize:20}}` |
| POST | `/notifications/:notificationId/read` | `{revision,read:boolean}`；`{revision,notificationId,read}` |

当前read即可管理本人订阅/已读，不要求write/admin；admin不能查看订阅者清单、代订阅/取消或修改他人通知。没有客户端actor/recipient参数、批量标记、删除或标记全部已读。非当前仓库/本人/当前可见事件ID均404；topic必须当前可见，即使admin也不能借普通入口看到隐藏topic的订阅。锁定/关闭/分类归档的可见topic可改本人偏好，不解锁/重开/改正文；仓库归档时POST409、读取仍可用。

revision为共享space非负安全整数且小于MAX_SAFE_INTEGER，与全部讨论写竞争CAS；每次成功+1。相同订阅/已读状态422 `DISCUSSIONS_NO_CHANGE`，不增revision/audit；旧revision409。UUID严格小写v4；未知/重复query、附加字段、字符串布尔/数字、缺字段全部400，GET/HEAD拒绝正文或传输正文标记。订阅状态无分页，不能带page。关闭新flag四入口503 `DISCUSSIONS_NOTIFICATIONS_DISABLED`，不回成功空列表。

## 订阅与事件语义

必须本人显式订阅；发帖/回复不自动订阅，历史不回填。取消订阅停止将来事件、保留已有收件箱；重订阅只从之后的新活动开始。事务快照内的订阅者获得各自recipient行，排除执行该操作的actor，不给自己发自己的事件；撤权账号的行不会主动出库或投递外部系统，任何读取仍需当前原生授权。

记录成功的：根/二层回复创建、作者topic/reply编辑及旧版恢复、采纳/取消采纳、topic分类移动/标签分配、公开的置顶/锁定/关闭状态变化。**不记录**订阅/已读偏好、隐藏/解除隐藏治理、标签/分类目录元数据变更、原生Issue/PR活动或其它未接入事件。隐藏topic期间的其它治理也不发事件。旧answer写语义保持，不借此改变原有接口的no-op判断。

每条通知仅`{id,topicId,replyId,actorId,action,eventRevision,createdAt,read}`。同业务事件向不同收件人的id可相同，但read状态逐recipient独立。没有复制title/body/历史正文/提交说明、可变login/email/token、隐藏原因或原始URL。A应通过已有当前授权详情读取当前内容，不能把事件当历史正文快照或可靠恢复凭据。

列表按eventRevision倒序及id稳定排序，20/页，total是当前过滤集真实数量，页外空；unreadTotal是当前可见未读完整数，不随`state=all/unread`切换而变。不截取一页冒充完整集。正常入口对admin也过滤隐藏topic、隐藏reply及隐藏父reply的全部子回复；items/total/unreadTotal/已读资格一致。恢复可见后原有普通活动可能重新出现，read状态保留；不产生隐藏操作历史通知。分类/repo归档不会隐藏原可见通知。

## 原子性、容量与未知

订阅和recipient行与原业务共享`BEGIN IMMEDIATE`、space revision更新和COMMIT；消息INSERT或任一SQL失败会连同业务正文/history/回复/所有recipient一起回滚，不能“内容成功、通知尽力而为”。`UNIQUE(space,recipient,revision)`防一个事务对同recipient重复生成事件，复合FK绑定同space topic及同topic reply。两个收件人对同id的已读写不互相影响。

- 每topic最多100个活动订阅，space合计10,000个；取消订阅可释放订阅容量。
- 每space最多100,000条保留recipient行，**已读也计容量**。一次fan-out会超过时413整笔拒绝，不丢弃、截断或偷偷驱逐已读/未读行，原正文/history/revision一起不变。
- 没有通知删除/自动清理/保留策略、运维配额恢复接口或生产容量保证。**满额会阻止需要新增通知的讨论变更；即使新API flag关闭也一样。**C必须完成容量、保留/导出与运维方案后才可生产启用；不提供直接删SQL的产品建议。不需通知的自操作或取消订阅不凭空生成事件。

读取全部元数据/计数/分页使用同一SQLite快照，返回前仍复核当前原生授权/会话和space revision。终检前新事件/标记已读/隐藏等并发变化409丢弃已加载结果，撤权404不返回部分事件/数量。派发前撤权无写；COMMIT后实际ACK丢失、撤权/身份/revision/成功审计失败，503 `DISCUSSIONS_WRITE_UNCERTAIN`且只error，可能业务和通知都已提交。不要自动重试/反向恢复；业务可由另一仍获权会话读取核对，**本人偏好/已读只能由重新获权的本人读取，admin不能冒充本人验签**。

审计仅ID/revision/action/明确subscribed或read，既有业务审计不抄送正文；成功审计不是跨库原子消息源。SQLite原子不能消除原生授权ABA/最终观察后窗口/同源重装相同ID及created_at问题。没有跨原生服务事务、持久HTTP幂等、邮件/worker确认、全局限流/整体deadline或生产负载签收。

## 验证及交接

[实施计划](plans/2026-11-16-discussions-notifications.md)。专项的SQL容量/故障注入与真实双身份OAuth分开记录，不把极限fixture冒充生产负载或实际HTTP创建。A接入四接口和当前内容展示/失败清私有态，C负责真实停机备份升级、ACL、managed-backup自动覆盖、容量/保留恢复和生产签收；UI及非作者验收仍待办。举报、跨仓讨论索引、全站/跨通道可靠通知、Wiki历史正文/安全更名及其它F域缺口不因本功能消失；全B目标保持active。


作者验证：[回执](evidence/2026-11-16-discussions-notifications.md)，65专项/891相关/2901服务、类型构建/工作台4及十一条native/OAuth链全部通过；不替代非作者/运维/生产签收。
