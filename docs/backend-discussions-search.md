# 独立 Discussions 搜索、筛选与排序契约（2026-11-16）

在[独立讨论基础](backend-independent-discussions.md)、[作者历史/治理](backend-discussions-governance.md)与[分类组织](backend-discussions-organization.md)上提供当前仓库讨论搜索，不包装原生Issue搜索。没有新schema/索引表/依赖/scope/UI/worker或产品原生业务写。学校SSO排除。

## 开启与接口

`WEB_INDEPENDENT_DISCUSSIONS_SEARCH_ENABLED=false`，依赖基础及治理开启，不依赖organization。配置值必须是严格布尔字符串；依赖不完整拒绝启动。复用schema2，无新迁移；v1开启治理仍沿用全停机/离线备份/显式升级要求，不能旧二进制滚动混跑。治理关闭的v2仍全部讨论业务503，不是降级。

前缀 `/api/portal/v1/repos/:id/discussions`：

- **GET `/search`**：当前read。正常入口即使admin也不包含隐藏内容。
- **GET `/moderation/search`**：仅当前repo admin，明确包含隐藏topic/reply及被隐藏父项压制的子reply。
- 两入口均支持正常HEAD，正文为空；private no-store/Vary Cookie，必须登录。GET body、未知/重复query、非法输入拒绝。旧catalog/detail仍只接受原page，不因新搜索放宽query或改变JSON形状。
- 关闭search时两新入口503 `DISCUSSIONS_SEARCH_DISABLED`，原catalog/detail/history及存储内容保留；重开直接读取当前真相。归档repo/分类允许read；关闭整个space时搜索409 `REPOSITORY_DISCUSSIONS_DISABLED`，不假装空论坛或创建行。

## Query

所有筛选为AND，省略表示不限；合法矛盾返回真实空集合。无q可仅按元数据浏览，不要求为了排序伪造关键词。

| 字段 | 格式/语义 |
|---|---|
| q | 可选；提供则trim后非空，1..128 UTF16 code units且≤512 UTF8 bytes，无控制字符/非法Unicode |
| categoryId | 小写v4 UUID；未知/其它space分类过滤同样为空，不暴露分类是否存在 |
| kind | conversation、question、announcement |
| author | topic作者正整数ID的canonical字符串；无前导0/指数/隐式数值转换，不是reply作者或login |
| answered | yes或no；**都只匹配question**，no不是所有未采纳的普通讨论/公告 |
| locked / closed / pinned | 精确字符串true或false，按当前topic治理位筛选 |
| archived | 精确字符串true或false，按当前分类归档状态；省略含归档和未归档 |
| sort | newest（默认）、oldest、most-replies |
| page | 1..10000的canonical正整数字符串，默认1，固定20/页 |

q是双方JavaScript `toLowerCase()` 后的连续字面子串，匹配**当前标题/正文/任意当前可见reply（含二层）**；多处/多个回复命中只返回该topic一次。`%`、`_`、反斜杠、引号不是SQL通配符、正则或表达式。支持中文/emoji/Unicode大小写，但不是完整Unicode casefold、归一化、分词、AND词法、语义搜索或相关度排名。

newest/oldest按created降/升序，同时间按本地rowid同方向稳定；most-replies按**当前可见**回复数降序，再newest。搜索不让置顶覆盖用户选择的排序，pin可以单独筛。不同分页请求不是持久快照，客户端应比较revision后重新读取。

## 返回与可见性

返回 `IndependentDiscussionSearch`：`{revision,topics:{items,total,page,pageSize:20}}`。items沿用topic摘要（id/categoryId/title/author/createdAt/replyCount/answerId/contentVersion/moderation），没有正文、snippet、命中reply ID或历史内容；从稳定topic ID进入既有详情。页外items空但total不变。

普通入口的匹配、total、replyCount、answerId、answered、排序和容量门禁都排除hidden topic、hidden reply及hidden父reply的二层子树；admin也不自动豁免。明确moderation入口才纳入隐藏当前内容。**两个入口都不搜索任何旧history原文**，即使请求者有权单独读取该历史。搜索可见当前正文不代表得到作者历史权限。

编辑/隐藏/恢复/采纳/分类归档或移动后直接查询现有单库真相，无异步索引或旧缓存回退。分类name不是q的搜索字段，更名保留categoryId过滤语义；移动后kind/归档/类别过滤立即按新分类生效。隐藏采纳的正常可见答案规则与现有治理保持一致。

## 容量、快照和授权

- 有q时先对**全部元数据候选的可见title/body/reply正文UTF8字节**求和，最多32MiB（含边界）；超过413 `DISCUSSIONS_SEARCH_LIMIT`，要求先缩小分类/作者等筛选。即使最终可能零命中也整拒，不只扫前20/前N条后伪报完整total。无q不对完整候选正文做文本匹配/预算扫描；内部沿用topic单页查询，响应仍仅摘要。关闭/隐藏内容按对应入口的可见集合决定预算。
- 门禁针对合法最大空间约3GiB正文同步lower/includes的风险；当前仍受最多1000topic、每topic100reply限制。SQLite元数据扫描、数据库页面读取及同期其它请求仍有成本，**这不是整体deadline、全局限流或生产容量/延迟签收**，不声称支持无界全文索引。
- 预算、匹配total和摘要分页在同一个SQLite读快照；只读不创建space、不写审计/revision/索引或持久查询记录。UDF仅连接内deterministic函数，不创建表。查询词不写本批业务审计，部署方仍需单独保护反向代理/访问日志。
- 沿用原生origin/repo ID+created_at、actor/token/grant和初始/读前/返回前授权封套，返回前复核space revision。期间其它连接/请求编辑、隐藏、移动、更名等使revision改变，返回409 `DISCUSSIONS_CHANGED`，只有error，不返回已加载摘要或total；撤权404、身份/权限绑定变化403/409同样不泄漏已加载结果。
- 单库快照不与原生授权/审计跨库原子；终检后窗口/ABA、同源重装相同ID/创建时间识别限制仍在。没有用空集合冒充上游错误或撤权，没有新原生CAS保证。

## A/C 与验收边界

- **A：** 使用专用搜索响应及真实total；固定20/页，不把一页当全量。对413提示缩小元数据筛选，不悄悄裁剪；对409重新读取，不展示旧snapshot。普通管理员查询不得自动转moderation端点，隐藏内容必须明确治理场景。摘要不含snippet，正文/历史分别走对应授权端点；当前只交付后端，UI/非作者验收PENDING。
- **C：** 复用既有专用schema2库、WAL及一致离线备份规则。关闭search不删数据、不回滚编辑/治理；旧升级停机限制不变。本批隔离停机备份→新路径恢复后真实搜索验证，不代表生产备份整合。managed-backup覆盖、ACL/多实例/容量、日志隐私与生产签收仍PENDING。
- [实施计划](plans/2026-11-16-discussions-search.md) / [验证回执](evidence/2026-11-16-discussions-search.md)。默认关闭，仅本地提交，不push/main/部署/启用或操作真实库/env。
- 标签、订阅/可靠通知、举报、历史恢复、跨仓搜索/全站索引、UI/运维，以及Wiki和其它F域仍未完成；不是完整F13或全B。
