# 独立 Discussions 标签与组合筛选

限定F13后端能力，非完整知识协作/UI/全B完成；学校SSO排除。仅隔离验证和本地提交，无push/main/部署/启用/真实env或库操作。无新依赖/scope/原生产品业务写/UI/通知worker；**独立讨论库升级schema3**，不借用原生Issue标签或第二个跨库metadata源。

## 开关与升级

`WEB_INDEPENDENT_DISCUSSIONS_TAGS_ENABLED=false`独立默认关闭，依赖基础与governance，不依赖organization/search/历史恢复。精确true/false；演示环境不模拟。fresh且tags=true创建schema3；既有v1/v2仅开启flag而不显式升级会启动失败，不能自动在线加表。

部署升级必须：停止**全部旧/新门户进程和其它讨论库写者**→一致离线备份库及运行配置→单进程显式`DISCUSSIONS_SCHEMA_UPGRADE_ENABLED=true`升级→核对schema与保全证据→后续关闭升级许可再启动。不要将单连接checkpoint或部分停机当部署备份证明。v1先按[治理升级](backend-discussions-governance.md)补默认治理列/history，再与两张标签表一起在同一事务升级3；v2除origin.version外旧表各行原值不变，v1旧列原值保留并增加治理默认列。无新增原文版本/space revision/audit。

迁移失败回滚；COMMIT确认丢失仅能报“schema result unconfirmed”，先离线核对origin/version与备份，不声称已回滚、不盲重试。升级后的DB不能交给旧v1/v2二进制重开；升级前已开v2连接遇3会fail closed（当前新二进制报503 `DISCUSSIONS_SCHEMA_CHANGED`），不是自动适配。**不提供滚动混跑、在线降级或生产升级签收**。

本版本始终理解已存在schema3。只关tags flag：四个标签POST和含tags的搜索503 `DISCUSSIONS_TAGS_DISABLED`；既有目录/详情/无tags搜索仍返回真实标签元数据，旧内容/回复/采纳/分类移动/历史恢复等业务保留绑定。关开关不是隐藏既有标签、清空绑定或回滚schema；关governance时v2/v3讨论业务仍全部fail closed。

## 管理与分配API

前缀`/api/portal/v1/repos/:id/discussions`，沿用真实原生actor、原四OAuth scope、精确grant及repo ID/created_at/归属/权限绑定；CSRF/Origin/maintenance/private no-store/Vary Cookie规则不变。

| POST | 完整JSON | 权限 |
| --- | --- | --- |
| `/tags` | `{revision,name,color}` | 当前repo admin |
| `/tags/:tagId/content` | `{revision,name,color}` | 当前repo admin |
| `/tags/:tagId/state` | `{revision,archived:boolean}` | 当前repo admin |
| `/topics/:topicId/tags` | `{revision,tagIds:UUID[]}` | 当前topic作者或repo admin |

revision为当前共享space非负安全整数且小于MAX_SAFE_INTEGER。name trim后非空，≤50 UTF16单位且≤200UTF8字节，无非法Unicode或控制字符；按JS toLowerCase全仓唯一（含归档），可仅改变大小写，不声称Unicode完整casefold/归一化。color必须**小写六位hex**，不含`#`；无猜测默认颜色。ID为小写v4 UUID。未知字段/query/重复query、缺字段、字符串revision、重复tagIds、非法color/ID全部拒绝。只接受明确JSON，不提供管理GET/HEAD或隐式创建。

创建/编辑/归档/恢复成功返回`{revision,tagId}`；帖子分配返回`{revision,topicId}`。每次成功共享space revision仅+1，沿用CAS，与全部既有讨论修改互相冲突。精确同名同色、相同归档状态或相同绑定集合（即使输入顺序不同）422 `DISCUSSIONS_NO_CHANGE`，无revision/audit增长。

每space最多100标签，**归档也计容量**，第101个413 `DISCUSSIONS_LIMIT`；本批不物理删除标签。每帖子最多10个标签，tagIds明确0..10个不重复UUID；0代表清空全部。完整验证所有ID都属于当前space后替换集合，未知/跨space404，任一失败整回滚，不能只写可用子集。归档标签可以保留已有绑定或移除，但不能新绑定到帖子；须先明确恢复标签，否则409 `DISCUSSION_TAG_ARCHIVED`。归档/更名/改色不会自动解绑原帖子。

帖子作者分类不需要write，但announcement作者须当前write/admin；非作者write不等于可代作者分类，admin可以明确管理分类而非编辑作者原文。隐藏topic404，锁定/关闭topic、归档category/repo拒绝分配，包括admin；必须先显式解除限制。不通过标签操作解锁/重开/恢复可见。不改变正文/title/contentVersion/history、ID/作者/创建时间/category、回复树/采纳和置顶等治理状态。

## 完整读取投影

schema3沿旧目录增加`tags:DiscussionTag[]`完整仓库级目录；旧详情/目录topic摘要/搜索topic摘要增加`tags:DiscussionTag[]`，每项为`{id,name,color,archived}`，包括已归档但仍绑定的标签。无新tag list接口，目录≤100完整返回，无使用量/隐藏主题计数或history内容。未开启space返回空标签目录，不新建space行；v1/v2 DTO形状不增加tags。

标签名称是**仓库级read可见资料**，不因只绑定隐藏topic而变为私有正文；admin不能将敏感举报/历史内容塞入标签名并期望隐藏。正常admin目录/搜索仍不能通过标签看到隐藏topic；明确moderation读取才可含隐藏，标签本身不改变任何访问控制。元数据与帖子投影均在同一SQLite读快照中，按`name_key,id`稳定排序；前后原生授权和最终space revision核对。终检期间更名/归档/重分配导致409只error，撤权404，不返回已加载标签名称/绑定/正文/total。

## 多标签搜索

须独立search与tags两个flag均开启。沿[搜索契约](backend-discussions-search.md)增加单字符串`tags=id,id`：1..10个严格小写v4 UUID，无重复、空项、空白或重复query key。全部AND，顺序不改变集合语义；可与q/category/kind/topic作者/采纳/治理/分类归档和三种排序组合。未知或其它space标签过滤均为空，不区分存在性；归档标签仍可查已有绑定。

标签条件先于完整候选当前正文32MiB预算，命中/total/分页/排序/预算仍同一个可见集合；不把标签名称加入标题/正文匹配，不搜索私有history。20/页真实total、页外空，不以一页替代全部。无tags query的旧搜索语义不变，schema3即使tag flag关闭也在摘要中带回当前标签；任何tags query在tag flag关闭时503，不能悄悄忽略过滤后返回更大集合。

## 原子性、审计与交接

`discussion_tags`和`discussion_topic_tags`存原专用库，space/topic/tag复合FK防跨仓绑定；全部管理/分配和共享revision同一个`BEGIN IMMEDIATE`事务。标签元数据更新即时供旧绑定读取，无正文history版本增长。不提供客户端序位、批量改多帖、跨仓转移或幂等重试。

审计仅ID/revision/action、明确tagIds或archived，不含标签name/color、title/body、token/email。提交前撤权/身份变化不写；实际COMMIT ACK丢失、提交后撤权/身份/revision变化/审计失败503 `DISCUSSIONS_WRITE_UNCERTAIN`，只error且不补偿/重试。需另一个仍有权会话只读核对。SQLite原子不等于原生授权和审计跨库原子，原生ABA/最终观察后窗口/同源重装相同ID和created_at识别限制保留；没有全局限流/deadline或生产容量签收。

[计划](plans/2026-11-16-discussions-tags.md)。A负责UI和非作者体验验收，C负责实际停机迁移/ACL/备份自动覆盖/负载与生产签收；手工离线备份恢复不冒充managed-backup整合。订阅/可靠通知/举报/跨仓索引/高级组织、Wiki历史/安全更名和其它F域仍缺，全B目标保持active。


作者验证：[回执](evidence/2026-11-16-discussions-tags.md)，100专项/826相关/2836服务、类型构建/工作台4及十条native/OAuth链全部通过；不替代非作者/生产签收。
