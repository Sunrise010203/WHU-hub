# Projects个人与仓库共享保存视图

> 2026-11-15后续：[同Project多卡片字段批量事务](backend-project-field-batch.md)已有限交付，一次本地document CAS/事务、全目标当前成员及完整候选校验；55新专项与真实OAuth7/受影响旧链通过。只保证本地字段事务原子，写后失权/成员变化仍可能已提交；不是原生批量/跨仓事务/自动化。[回执](evidence/2026-11-15-project-field-batch.md)，默认关闭，无新UI/表/scope/原生产品写。以下保留原契约及历史事实。

> 2026-11-15后续：[保存统一路线图配置](backend-project-saved-roadmaps.md)已接通个人/共享定义、显式修复/最小归档及真实live apply，独立默认关闭；50专项/真实OAuth8及相关旧链通过，见[回执](evidence/2026-11-15-project-saved-roadmaps.md)。无新UI/原生写/结果缓存，不是完整跨项目规划/F09/全B，依赖关键路径、全局原子/最终观察后窗口及非作者/生产容量签收仍缺。以下保留原契约及历史时点。

> 2026-11-15后续：[跨Project统一路线图](backend-project-portfolio.md)已接通明确同仓/跨仓多目标及本契约既有实时语义；54专项、真实OAuth6和受影响旧链通过，见[回执](evidence/2026-11-15-project-portfolio.md)。这是默认关闭、无新UI的只读聚合限定能力，不是完整跨项目规划/F09/全B；依赖/关键路径/保存路线图配置、原生最终观察后窗口、非作者与生产容量签收仍缺。以下为原契约及历史时点，不以本批替代。

> 2026-11-15后续：[必填约束与真实缺失状态](backend-project-required.md)接通规则管理、实际patch/初始化强制、完整启用恢复门禁和实时保存查询；不是原生全局强制或自动初始化。学校SSO排除、仅本地提交，以下保留原验收时点。

> 2026-11-15后续：[默认值配置与显式初始化](backend-project-defaults.md)已联通字段schema/实际卡片值/实时公式和保存查询；读/原生加入/移回不隐式初始化，学校SSO排除、仅本地提交。自动化初始化/必填仍缺，以下保持历史验收时点。

> 2026-11-15后续：[实时数值公式](backend-project-formulas.md)已独立默认关闭交付，见[回执](evidence/2026-11-15-project-formulas.md)。formula是只读派生number的有界常量/字段引用/四则AST，完整图/未筛当前成员计算及候选预算，查询/保存apply实时，无计算结果表/脚本执行/新库/scope/UI。下方“公式尚缺”保留历史时点；默认/必填、自动分配/燃尽/通用自动化、新UI/非作者/生产仍缺，非完整公式语言/F09/全B。

> 2026-11-15后续：[迭代日程与卡片归属](backend-project-iterations.md)独立默认关闭交付，见[回执](evidence/2026-11-15-project-iterations.md)。iteration为独立日程结构及稳定UUID归属，不是单选换名；明确UTC日期谓词进入custom/mixed及保存定义，改期实时影响结果。关闭flag定义可读但活动迭代使view/cell/apply503；SQL CAS/预算与旧类型不变。下方“迭代尚缺”是原时点记录，自动循环/燃尽/路线图、必填/默认/公式和新UI仍未完成。

> 2026-11-15后续：[多选字段](backend-project-multi-select.md)已独立默认关闭交付，见[回执](evidence/2026-11-15-project-multi-select.md)。集合eq/has_any/has_all进入custom/mixed定义，存量解析不依赖flag，apply实时核验；关闭multi时定义可读而涉及活动多选的view/apply503。本页下方“多选尚缺/四类型”保留原时点基础契约；必填/默认/公式/迭代及完整UI仍缺。

> 2026-11-15后续：[完整成员模式](backend-project-membership.md)与[回执](evidence/2026-11-15-project-membership.md)。保存定义可持久化includeUnassigned/placement；membership关闭定义仍可读，apply503 PROJECT_MEMBERSHIP_DISABLED，不丢范围。真实原生无列状态本批未构造、该分支仅单测；未分配放置写与专门验收仍缺。下方旧placed范围为当时基础行为，不能据此回退新显式完整模式。

> 2026-11-15后续：[统一混合表达式](backend-project-combined-filters.md)已独立默认关闭交付combinedWhere，内建与字段叶可同树任意AND/OR/NOT并保存实时apply；关闭时定义可读/apply明确503。旧条件仍与整树AND，本页下方“混合任意OR尚缺”为此前时点事实，见[新回执](evidence/2026-11-15-project-combined-filters.md)。

> 2026-11-15后续：[自定义字段与卡片值](backend-project-custom-fields.md)已联通保存查询：字段开关启用时规范存储customWhere/customSort并实时apply；关闭时已有定义仍可读，含自定义条件的apply明确503，不忽略条件。此后续不改本页历史保存视图验收事实，见[新回执](evidence/2026-11-15-project-custom-fields.md)。

默认关闭的后端查询定义管理；不新增UI，不缓存卡片，不是完整F09。实现与验收范围见[实施计划](plans/2026-11-15-project-saved-views.md)及[交付回执](evidence/2026-11-15-project-saved-views.md)。

## 开启与数据边界

- `WEB_PROJECTS_SAVED_VIEWS_ENABLED=false`。开启必须已有`WEB_PROJECTS_VIEW_LOGIC_ENABLED=true`，后者依赖VIEW/READ。原四scope不变；不自动开启原生Projects写、目录或其它功能。Demo明确422，未登录401，关闭503；关闭不打开/创建配置库。
- 配置库`PROJECT_VIEWS_DB_PATH`，测试默认`:memory:`、开发`.runtime/project-views.sqlite`。生产必须显式绝对持久路径；只是必要前提，不是生产启用/容量/恢复签收。
- 专用Node SQLite，WAL与busy timeout3000ms；参数SQL、建库origin/schemaVersion绑定、SQL revision CAS。只存查询定义与创建者id/login、scope和版本/时间，不存OAuth/会话/卡片/Issue正文。设置私有目录及访问控制：查询标题/ID同样可能敏感。
- 绑定精确Gitea URL与仓库`id/ownerId/owner/name`、Project id。仓库更名/转移不自动迁移，原定义不可见；用户更名后个人定义亦不自动继承。**同源重装Gitea可能复用ID，origin不能识别实例世代，必须隔离旧库，不能直接重新挂载。**无跨实例导入/自动迁移接口。

## HTTP契约

基础路径`/api/portal/v1/repos/:id/projects/:projectId/saved-views`：

| 方法/路径 | 输入与语义 |
| --- | --- |
| GET/HEAD 基础路径 | 可选`page`1..10000、`archived=true\|false`（默认false）；本人个人＋当前仓共享，20条页、`items/page/hasMore`，不宣称全库完整 |
| POST 基础路径 | `{name,visibility:'personal'\|'shared',query}`，完整定义，revision=1 |
| GET/HEAD `/:viewId` | 读取可见定义，含归档 |
| POST `/:viewId/update` | `{revision,name,query}`完整替换名称/查询；不接受增量patch/共享切换/创建者/目标修改 |
| POST `/:viewId/archive` | `{revision}`，只作用于未归档定义 |
| POST `/:viewId/restore` | `{revision}`，只作用于归档定义 |
| GET/HEAD `/:viewId/apply` | 未归档定义，返回`{savedView,view}`；每次实时复用[完整Project view](backend-project-view.md)及[Boolean条件](backend-project-logic.md)，无旧卡片回放 |

所有读取不接受正文，非列表不接受query；写请求同样不接受URL query。共享写需Origin/CSRF及当前仓库write；个人仅创建者id和login匹配者可管理。任何读写仍需当前仓库read、Projects单元、原生同仓Project；未知/他人的个人定义404，不暴露定义。仓库归档可读/apply，任何配置写409；Project closed可读。其它库/Project的UUID不能复用。

`query`是原view的字符串值对象，允许kind/state/q/columnId/sort、labelIds/labelMode、assigneeIds/assigneeMode、milestoneIds及where JSON字符串；严格解析并保存规范形（集合排序、默认枚举显式，空默认q省略），同时返回`filters`规范对象。未知/重复HTTP键及损坏where均拒绝；where重复JSON键沿用严格检测。只验证查询语法，不把未知label变成授权；未知column保存后apply依view返回404，不忽略条件扩大结果。

定义返回`schemaVersion:1,id,repoId,projectId,creator:{id,login},visibility,name,query,filters,revision,archived,createdAt,updatedAt`。UUIDv4；name trim后非空≤160UTF8字节、原始值无控制字符；请求16KiB、规范query≤8192字节，原where4096字节/深度6/50节点不变。名称/条件/创建者登录名皆不可信纯文本，A不能执行HTML。

每个Project的每个个人域最多100条，共享域总计100条，**含归档**。列表有界分页、不自动删最早记录；达到上限429，归档不释放槽位。不提供永久删除、自动清理、分享给指定人、所有权转移、置顶默认视图或UI，标题不唯一。

## 一致性、失败与恢复

- 所有输入先验证；固定实际派发identity与独立刷新identity的actor/token/精确grant，MetadataContext核验仓库安全上下文，前后原生Project读取和授权。共享权限永远取当前原生结果，不取数据库的creator或历史权限。
- 配置更新/归档/恢复必须准确revision与状态，SQL `WHERE revision=? AND archived=?` CAS，不丢失并发修改；创建容量在BEGIN IMMEDIATE内检查。冲突409 `SAVED_VIEW_CHANGED`，刷新后再决策。应用原生读取期间定义revision变化也409，不能把旧筛选结果标成新定义。
- apply先验全部卡片元数据、双轮观察、全部观察类型单元的最终检查；条件不匹配也不能隐藏坏元数据/撤权/单元关闭。保留view的20列100卡/完整投影及内层view最终256KiB、非原子和请求放大边界。外层保存定义额外占响应空间；不宣称整个包装响应仍256KiB。配置CRUD不扫描卡片，故可在卡片坏数据时修复查询定义。
- SQLite写后审计或授权失败409 `SAVED_VIEW_WRITE_UNCERTAIN`，**可能已经写成功**；恢复原身份后读取原ID/revision核对，禁止自动重试。原生权限与配置SQLite/审计不在分布式事务中，不能承诺原子撤权。
- 创建无持久幂等键，若响应丢失，先列表按创建者/名称/查询/时间核对；同名可多条，不能仅按标题推断同一个操作。不把本地CAS宣传为原生Project/card CAS。
- 无整体deadline/限流/生产规模签收，多进程写最多等SQLite锁3秒，忙/磁盘故障不保证成功。每次原生Project可见性核验仍非原子；响应发出之后的原生变化不在本次保证内。

## C运维与A接入

本批仅隔离测试，不修改真实.env/业务库/旧服务。C需把专用库列入正式备份方案，停门户写入、保留DB/WAL及与Gitea相同恢复点；不得只拷贝正在写的主sqlite文件。先备份再恢复到独立路径校验origin/schema、私有/共享隔离、撤权和重新登录；origin一致不等于数据世代一致。本批未改变现有自动备份脚本，也未替C执行真实生产恢复。

A可按revision显示冲突与未知结果，查询数据只当定义，不当卡片权限缓存；无永久删除，归档与恢复须区分，个人/共享创建显式选择且不可改共享属性。非作者与生产签收、完整UI仍待完成。
