# Independent Discussions tags Implementation Plan

> 基线73f571f，累计88限定子项。上一goal turn为已验证实质进展。本批按brainstorming → writing-plans → executing-plans与security-auditor自审执行；沿用户授权直接开发，不委派/重复审批，只本地提交，不push/main/部署/启用/真实env或库操作，学校SSO排除。

**Goal:** 独立讨论仓库级标签生命周期、作者/admin帖子分类和多标签AND搜索，完整保全旧正文/历史/关系与可见性。

**Architecture:** 独立schema3在原讨论库加两表，与既有space revision同事务；不用原生Issue标签/另一个跨库metadata源。原生actor/token/grant/repo授权封套不变；无新scope/依赖/UI/通知worker。新模块`server/discussions-tags.ts`，改现store/routes/search/shared及`.env.example`；新增三类专项与真实OAuth脚本。

## 设计、自审与边界

1. 独立默认false `WEB_INDEPENDENT_DISCUSSIONS_TAGS_ENABLED`依赖基础＋governance，不依赖organization/search/restore。fresh启用标签建schema3；既有v1/v2须停止**全部**门户进程→一致离线备份→显式`DISCUSSIONS_SCHEMA_UPGRADE_ENABLED=true`单进程升级。v1→2→3一事务，旧行除origin.version外原样，升级失败回滚；COMMIT ACK丢失只能未知并离线核对，不能冒称回滚。
2. 拒绝在线隐式加表或独立标签库：前者不能保全旧二进制语义，后者不能与space revision单事务。v3新二进制tags关闭仍理解并在目录/详情/搜索摘要返回完整现有标签元数据，旧业务写原样保留绑定；禁止标签管理和tags query。**flag关闭不是降级/回滚schema**。governance关闭仍全部业务fail closed；v2已开连接遇升级3必须fail closed，旧二进制不支持重开3，不宣称滚动升级安全。
3. 两表`discussion_tags`（space/UUID/name/name_key/color/archived）和`discussion_topic_tags`（space/topic/tag复合FK，PK topic/tag）。每space最多100标签含归档，每topic最多10，整请求拒绝不截断；默认颜色不猜测，name trim后1..50 UTF16且≤200UTF8，无非法Unicode/控制字符；精确小写六位hex。name JS toLowerCase唯一含归档，可case-only更名，非完整Unicode casefold/归一化。
4. POST `/tags` `{revision,name,color}`；POST `/tags/:tagId/content` 同形；POST `/tags/:tagId/state` `{revision,archived:boolean}`，仅当前repo admin。不物理删除标签或默认解绑历史帖子，归档保留元数据及旧绑定；元数据不含使用数量，标签名称是仓库级read可见资料，不因只被隐藏主题使用而变成私有内容。
5. POST `/topics/:topicId/tags` `{revision,tagIds:UUID[]}`明确0..10个无重复集合替换。当前作者或admin可分类，announcement作者还需当前write/admin；非作者write不能冒充作者。复用当前可写规则，hidden topic404，locked/closed/archived分类/repo拒写，admin也不能绕过。完整验证所有tag当前space，未知/跨space404；归档tag只允许保留已有绑定或移除，不能新绑定；同集合（即使排序不同）422不增revision/audit。成功仅改绑定和space revision，不改contentVersion/history/作者/类别/创建时间/采纳/回复树/治理。
6. v3目录增加完整`tags`，topic详情/目录/搜索摘要增加完整`tags`，含当前归档状态；v1/v2旧DTO形状不变。排序`name_key,id`，无隐藏topic/用量/历史泄漏。单读快照内投影，标签更名/归档/重分配期间返回前revision变化409丢弃旧结果，撤权无泄漏。
7. 独立search开启时可加`tags=id,id`（1..10严格UUID且不重复，单字符串；无空白/空项/重复query），全部AND并可与q/category/kind/author/治理/回答筛选组合；未知/其它space标签过滤为空不区分存在性。标签条件先于完整候选32MiB文本预算，count/page/排序/匹配同可见集；不把标签名加入正文搜索，不搜旧history。无tags时旧搜索不变；schema3标签flag关闭仍返回当前标签，但任何tags query503。
8. 审计只ID/revision/action/显式tagIds/archived，不记录标签名称/color或正文/token/email。提交前变化不写，提交后撤权/审计失败503未知，不重试/补偿。SQLite事务不与原生授权/审计跨库原子，无全局限流/deadline/生产容量签收。

## Task1 RED、实现、扩展（逐项测试→最小实现→验证）

1. 新`server/discussions-tags.test.ts`先标签创建与分配缺路由404；新模块migration/commands/projection，改`server/independent-discussions.ts`严格解析、schemaGuard及完整投影/事务分派，现routes旗标/四POST/审计，shared可选加性DTO，search参数化AND子查询及`.env.example`。
2. HTTP覆盖完整生命周期/归档保留/作者admin边界/当前状态/输入/CSRF/Origin/maintenance/真实适配器撤权/搜索总数分页；store覆盖100/10边界、唯一性/跨scope/两连接CAS/事务失败/ACK未知/old reads与历史保全，v1/v2迁移/拒绝隐式/两连接旧schema拒读写/flag关闭、旧表逐行保全和失败回滚。
3. auth专项覆盖create/edit/state/assign前后actor/token/grant/identity/repo/admin及终native await变化/审计失败，读投影最终revision变化/权限撤销丢弃结果。

## Task2 真OAuth与冻结回归

新`scripts/verify-discussions-tags-portal.ts`接`--discussions-tags-portal`（先确认接线成功再运行，不重复上一批PowerShell忽略退出码误派）。真实双身份四scope，在**已有v2业务库**停止备份/显式升级3/旧行逐项保全，目录/标签CRUD/作者分配/多标签搜索与真实分页，admin/作者/公告/锁闭/隐藏/归档限制及终检前HTTP标签变化和真实撤权前后提交，关flag/重开/离线恢复且原Issue/PR/refs保持，产品原生API全GET。极限容量/注入故障由专项夹具，不冒称OAuth。

核心源码提交后冻结；串行新增专项/相关/全服务/tsc/build/工作台4、原生4/新标签OAuth及旧restore/search/organization/governance/基础/batch-plan/fields/Wiki，共十条native/OAuth链；任意源修正重新冻结完整重跑。旧证据和根browser逐字保全。

## Task3 归档与交接

原始RED/失败及修正/最终日志和JSON、source/history manifest、SHA/文本秘密扫描/索引原字节/文档链接核验，自有实例进程清理，契约/四台账/F13矩阵/A-C清单同步。全部闭环才88→89一个限定能力，非完整标签产品/UI或完整F13/全B。订阅/可靠通知/举报/跨仓索引/高级组织/UI/managed-backup整合、Wiki和其它F域，非作者/生产仍PENDING；不缩减长期全B目标。


## 执行结果

Task1–3作者本地闭环完成：冻结`c6d7caaa074f5d9fe4742f405b47a8ab127eb9af`，100专项/826相关/2836服务、类型构建/工作台4、原生4/新OAuth9及旧restore8/search8/organization9/governance10/基础8/batch-plan9/fields9/Wiki7十链全部通过。793源码/3790旧证据原字节保全；[回执](../evidence/2026-11-16-discussions-tags.md)与[契约](../backend-discussions-tags.md)。真实v2 HTTP业务完整停机备份/显式3升级及旧行保全，21条实际分页、终检前真实HTTP更名409、四次真实撤权/提交后未知、新路径恢复/关闭flag后旧编辑恢复移动全部实测；极限容量/DDL失败/ACK/替换身份另属专项fixture。原始RED、清理顺序EPERM、unknown-schema99错误分类及首冻结CSS preload失败/源码manifest保留；c6d7caa修正测试浏览器先收束再停app、login等networkidle，重新冻结从头重跑全部验证，没有放宽旧断言或复用探索/首轮绿灯作为最终证明。新增schema3不支持旧二进制滚动混跑，tags关闭仅本版本理解3不降级，governance关闭仍全部fail closed。累计88→89一个限定闭环，非完整F13/全B，学校SSO排除；仅本地提交不push/main/部署/真实库操作，非作者/生产及其它F域仍PENDING。
