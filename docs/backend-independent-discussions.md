# 独立 Discussions 基础后端契约（2026-11-16）

本批是F13的**独立分类/帖子/回复/问答基础闭环**，不是旧Issue/PR `Discussion` DTO、完整论坛/完整F13或全B。没有新增UI、依赖、scope、原生Issue/PR/ref写入或可靠消息投递。学校统一登录排除。

## 权威与开启

- 安装的28.2.0隔离原生门禁同时核对完整API schema、Repository字段、四条受测独立讨论路径及真实仓库授权。该二进制未提供可用的独立Discussions契约，不能推广为所有Gitea版本都不支持。
- 原生Gitea是当前身份与仓库权限权威；本地专用SQLite是新增独立讨论领域的真相源，不拿普通Issue充当帖子。Issue/PR单元关闭不阻止本领域授权。
- `WEB_INDEPENDENT_DISCUSSIONS_ENABLED=false` 默认关闭。打开全局开关也不会自动开启任何仓库；当前repo admin须显式调用settings。关闭全局开关不打开讨论数据库、不回退旧Issue接口；登录后503。Demo明确422，不伪造独立后台数据。
- `DISCUSSIONS_DB_PATH`：非test必须显式绝对持久路径；test可`:memory:`。必须独立于其它数据库，不可放在dist/public/自定义静态目录内，校验真实路径及已存在祖先的链接解析。与其它显式`*_DB_PATH`别名冲突拒绝启动；已有外库表/错误origin/schema版本拒绝，不自动迁移或导入。磁盘ACL由C限制，非自动公开目录或备份配置。

## 仓库、身份与权限

- 数据库元信息绑定精确配置Gitea URL；space绑定repo ID及严格有效原生`created_at`（RFC3339秒或1..3位毫秒、Z/显式offset，归一UTC）。不会用缺失时间、当前时间或单数字ID回退。
- 绑定可区分通常的数字ID回收/重建；同URL重装且ID/创建时刻恰好相同仍不能辨认，不是原生instance UUID。C恢复/切换实例须核验来源；无自动scope搬迁、跨源恢复或数据删除。原生repo正常更名/转移后，新请求沿相同repo ID/创建时间找到原数据，单次请求中变更则整拒。
- 开始/提交前/返回前校验原生会话和repo；记录不可变actor ID/login/token/精确grant摘要、identity引用及repo ownerID/name、name、visibility、createdAt、archive、read/write/admin。repo await后再检查current identity，不比较可变对象与其自身。沿用app CSRF、Origin、private no-store/Vary Cookie、维护和退出规则。
- 当前read可读开启空间、普通发帖/回复；announcement发帖需write或admin。settings及分类创建/归档/恢复需admin。只有question作者或当前admin可采纳/取消采纳顶层答案。允许作者自己的顶层回答被采纳，非问题作者的普通reader无此权利。
- 归档repo所有写（包括settings）拒绝，仍可读；归档分类仅可读，禁止新帖、回复、采纳/取消采纳，admin可恢复。关闭仓库讨论只返回空catalog及当前revision/enabled，detail与业务写409，不删除已存内容。

## HTTP

前缀 `/api/portal/v1/repos/:id/discussions`，所有接口须登录；GET支持自动HEAD，无正文/未知query。JSON原文，不渲染或信任HTML。

| 方法/后缀 | 输入 | 返回 |
|---|---|---|
| GET （空后缀） | `?page=1`，仅page可选 | `{revision,enabled,categories,topics:{items,total,page,pageSize:20}}` |
| GET `/topics/:topicId` | 同上 | `{revision,topic,category,replies:{items,total,page,pageSize:20},acceptedAnswer}` |
| POST `/settings` | `{revision,enabled:boolean}` | `{revision,enabled}` |
| POST `/categories` | `{revision,name,kind}` | `{revision,categoryId}` |
| POST `/categories/:categoryId/archive`、`/restore` | `{revision}` | `{revision,categoryId}` |
| POST `/topics` | `{revision,categoryId,title,body}` | `{revision,topicId}` |
| POST `/topics/:topicId/replies` | `{revision,body,parentId:UUID或null}` | `{revision,topicId,replyId}` |
| POST `/topics/:topicId/answer` | `{revision,replyId:UUID或null}` | `{revision,topicId}` |

`kind`只能是`conversation|question|announcement`，分类kind本批不可修改。分类/主题/回复均服务端生成小写v4 UUID，路径无数字Issue别名。所有写拒绝未知keys、隐式字符串/布尔转换、null或缺失必填（显式parentId/replyId null除外）。设置、归档或采纳同值也算一次明确成功操作，revision+1，不能按无变化推断可重放。

- topic摘要只有`id/categoryId/title/author:{id,login}/createdAt/replyCount/answerId`，没有正文；详情topic额外有body。reply包含`id/parentId/body/author/createdAt`。作者login是发帖时展示值，不是最新个人资料；授权使用不可变ID，不缓存原生权限。
- categories保留归档项。topic/replies每页20，稳定本地插入序、真实total，page为1..10000，页外为空；不标全库complete或假装全量集合。每次响应为同步SQL读取快照并在终授权后核对revision；不同分页请求不是跨请求快照，需要客户端比对revision重新读取。
- `acceptedAnswer`独立包含完整顶层reply或null，即使其不在当前回复页也不会展示悬空采纳指针。parent只能是同仓同topic顶层reply，最多两层；采纳只能指向本question的顶层reply。业务事务检查和SQL复合外键共同保留关系。

## 容量与事务

- 同space最多20分类（含归档）、1000主题，每主题100回复。page不支持动态pageSize；无无界/全量附件、bulk创建或永久删除。
- 分类trim后1..80 UTF-16 code units且≤320UTF8 bytes；标题trim后1..200 code units且≤800bytes。正文非空/非全空白、≤32768UTF8 bytes，精确保留空格/CRLF/tab；非法UTF8、NUL、其它控制字符拒绝。无Markdown解析或正文预览执行。
- HTTP请求64KiB（JSON转义也计入），完整响应2MiB；合法正文容量不能越过HTTP包装上限。最大正常回复页的转义预算有测试；不默默截断正文或数据。容量/关系/权限错误在事务提交前整拒。
- 每space共享单调整数revision。所有写必须提供读取的当前revision，`BEGIN IMMEDIATE`内检查/修改/加1/COMMIT；双连接及并发HTTP只有一个相同revision能提交。不同space独立。新space初值revision0、disabled；只读不创建行。
- 本地关系修改是单库原子事务，**不与原生权限撤销或独立审计库形成原子事务**。原生检查后窗口与ABA仍存在，不是原生CAS/全局快照；没有整体deadline、全局配额、自动重试或生产并发容量保证。
- 提交前400/403/404/409/413/502按错误整拒；原生失效可能401/404。SQL进入COMMIT后无法确认、提交后审计失败、终授权失效或版本被替换都503 `DISCUSSIONS_WRITE_UNCERTAIN`，只`{error}`，可能已生效；只读核对后再由用户决策，不能盲目重试或补偿。无create幂等键。
- 审计仅`discussions.<action>`、repo/actor数字、category/topic/reply UUID、revision/enabled/action；不记录分类名、标题、正文、token或email。没有可靠通知/outbox保证，审计失败仍可能SQL已生效。

## C：持久化、备份/恢复及发布边界

schema1包括`discussion_origin/spaces/categories/topics/replies/answers`，WAL及外键开启，不复制原生Issue/PR内容。不与既有安全/校园/Projects库混用。新库**尚未自动加入现有managed-backup等运行手册/工具的完整覆盖**，生产启用前需C单独接入、签收容量与保密策略。

可用离线流程：正常关闭全部连接到此讨论库的门户实例→确认没有其它写者、完成WAL checkpoint→将专用主库及仍存在的WAL按一致性方式一起备份（若WAL已checkpoint并移除，单主库即可）→限制备份ACL/校验SHA→在隔离同源目标用备份恢复到新专用路径→检查schema/origin/foreign_key_check及实际业务链，再由C确认切换。不可从正在写的库直接只复制主文件，不可覆盖未核验的真实库。本批隔离实例真实走了停止→副本→恢复新路径→OAuth回读，不是只重启进程。

作者验证及失败记录见[回执](evidence/2026-11-16-independent-discussions.md)。这不是非作者或生产签收；默认关闭，当前仅本地提交，无push/main/部署/启用。

## 下一批/仍缺

作者编辑与内容历史、置顶/锁定/关闭/可逆隐藏、分类更名和帖子移动、搜索/排序/标签、举报/审计治理、订阅及可靠通知、UI与A/C验收均未包含。Wiki还存在历史正文/恢复、独立更名安全写等既有缺口；不能以本批替代完整F13或其它F01–F27。长期B目标保持active。
