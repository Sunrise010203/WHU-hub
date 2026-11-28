# Projects类型化自定义字段、卡片值和实时视图

> 2026-11-15后续：[同Project多卡片字段批量事务](backend-project-field-batch.md)已有限交付，一次本地document CAS/事务、全目标当前成员及完整候选校验；55新专项与真实OAuth7/受影响旧链通过。只保证本地字段事务原子，写后失权/成员变化仍可能已提交；不是原生批量/跨仓事务/自动化。[回执](evidence/2026-11-15-project-field-batch.md)，默认关闭，无新UI/表/scope/原生产品写。以下保留原契约及历史事实。

> 2026-11-15后续：[跨Project统一路线图](backend-project-portfolio.md)已接通明确同仓/跨仓多目标及本契约既有实时语义；54专项、真实OAuth6和受影响旧链通过，见[回执](evidence/2026-11-15-project-portfolio.md)。这是默认关闭、无新UI的只读聚合限定能力，不是完整跨项目规划/F09/全B；依赖/关键路径/保存路线图配置、原生最终观察后窗口、非作者与生产容量签收仍缺。以下为原契约及历史时点，不以本批替代。

> 2026-11-15后续：[必填约束与真实缺失状态](backend-project-required.md)接通规则管理、实际patch/初始化强制、完整启用恢复门禁和实时保存查询；不是原生全局强制或自动初始化。学校SSO排除、仅本地提交，以下保留原验收时点。

> 2026-11-15后续：[默认值配置与显式初始化](backend-project-defaults.md)已联通字段schema/实际卡片值/实时公式和保存查询；读/原生加入/移回不隐式初始化，学校SSO排除、仅本地提交。自动化初始化/必填仍缺，以下保持历史验收时点。

> 2026-11-15后续：[实时数值公式](backend-project-formulas.md)已独立默认关闭交付，见[回执](evidence/2026-11-15-project-formulas.md)。formula是只读派生number的有界常量/字段引用/四则AST，完整图/未筛当前成员计算及候选预算，查询/保存apply实时，无计算结果表/脚本执行/新库/scope/UI。下方“公式尚缺”保留历史时点；默认/必填、自动分配/燃尽/通用自动化、新UI/非作者/生产仍缺，非完整公式语言/F09/全B。

> 2026-11-15后续：[自动循环迭代](backend-project-recurring.md)已独立默认关闭交付，见[回执](evidence/2026-11-15-project-recurring.md)。新增recurring_iteration的不可变UTC固定日数规则/0起索引与即时周期查询，接通日期谓词、保存查询和路线图iterationFieldId；手动UUID日程语义不变。没有预复制有限周期、后台worker、原生写/新库/scope/UI。下方“自动循环尚缺”保留历史时点；任意月历/逐期覆盖未支持，自动分配/燃尽/通用自动化、新UI/非作者/生产仍缺。

> 2026-11-15后续：[真实日期/迭代路线图](backend-project-roadmap.md)已独立默认关闭交付，见[回执](evidence/2026-11-15-project-roadmap.md)。沿完整原生成员、当前schema/值及revision与授权终检；筛选前验证完整时间区间及路线图预算，改期/归档/移出移回实时反映，无额外固定GET或原生写。下方“路线图尚缺”保留历史时点，跨Project统一规划/依赖/保存配置、新UI/生产和自动循环/燃尽仍未完成。

> 2026-11-15后续：[迭代日程与卡片归属](backend-project-iterations.md)独立默认关闭交付，见[回执](evidence/2026-11-15-project-iterations.md)。iteration为独立日程结构及稳定UUID归属，不是单选换名；明确UTC日期谓词进入custom/mixed及保存定义，改期实时影响结果。关闭flag定义可读但活动迭代使view/cell/apply503；SQL CAS/预算与旧类型不变。下方“迭代尚缺”是原时点记录，自动循环/燃尽/路线图、必填/默认/公式和新UI仍未完成。

> 2026-11-15后续：[多选字段](backend-project-multi-select.md)已独立默认关闭交付，见[回执](evidence/2026-11-15-project-multi-select.md)。新增multi_select及真实UUID集合、同选项生命周期/SQL CAS/候选预算，旧四类型不变。本页下方“多选尚缺/四类型”保留原时点基础契约；必填/默认/公式/迭代及完整UI仍缺。

> 2026-11-15后续：[完整成员模式](backend-project-membership.md)与[回执](evidence/2026-11-15-project-membership.md)。同时开启membership与fields后，cell GET/POST按完整原生成员授权并验证完整候选投影；无参数view仍placed。真实原生无列状态本批未构造、该分支仅单测；未分配放置写与专门验收仍缺。下方旧placed范围为当时基础行为，不能据此回退新显式完整模式。

> 2026-11-15后续：[统一混合表达式](backend-project-combined-filters.md)已独立默认关闭交付combinedWhere，内建与字段叶可同树任意AND/OR/NOT并保存实时apply；关闭时定义可读/apply明确503。旧条件仍与整树AND，本页下方“混合任意OR尚缺”为此前时点事实，见[新回执](evidence/2026-11-15-project-combined-filters.md)。

F09后端字段数据闭环，不是完整Projects/新表格UI/全B。[计划](plans/2026-11-15-project-custom-fields.md)、[验收回执](evidence/2026-11-15-project-custom-fields.md)；新能力默认关闭，只本地开发与隔离验收，不推送/合main/部署/生产启用。

## 数据权威与开关

Gitea28.2.0隔离探测：已存在Project的`/fields` GET404，PATCH未知`custom_fields`成功但不持久化；**不能靠原生成功状态或普通Issue标签/正文伪装自定义字段**。门户专用SQLite只作为新增字段及值的唯一来源，仓库/原生Project/Issue/PR/placed-card成员和当前权限仍唯一取Gitea。原生探测不是产品验收，产品真实OAuth另验。

`WEB_PROJECTS_CUSTOM_FIELDS_ENABLED=false`；true需`WEB_PROJECTS_VIEW_LOGIC_ENABLED/WEB_PROJECTS_VIEW_ENABLED/WEB_PROJECTS_READ_ENABLED=true`。不开额外scope、原生写、目录或执行能力。关闭不初始化字段Store；未登录401、关闭503、Demo422。原生view关闭字段时旧shape不变且拒custom参数。

`PROJECT_FIELDS_DB_PATH`：测试默认`:memory:`，开发`.runtime/project-fields.sqlite`，生产必须显式绝对私有持久路径。与保存查询定义库分离，origin/schema1校验，WAL、busy_timeout3000ms、参数SQL；不读写真实业务库。只存字段/选项、项目revision和卡片身份＋显式自定义值，不缓存原生标题/正文/metadata或凭据。

scope精确绑定repo id/ownerId/owner/name及Project id。repo更名/转移不自动迁移，不把旧值转给新namespace；origin不能识别同URL Gitea重装ID复用，须隔离旧库。字段数据可能敏感，C需私有文件权限、与Gitea/saved views同恢复点的停机备份DB/WAL和独立恢复验收；本批未修改现有备份脚本/实际.env或完成生产恢复。

## Schema、类型和生命周期

`{revision,fields}`，空项目revision0。字段`{id:UUIDv4,name,type,archived,options?}`；id/type不可变，不按创建者历史权限授权。名称trim、严格UTF8单行，非空<=160字节；同Project全部字段含归档的名称大小写不敏感唯一。最多20字段含归档，完整返回不截断。

| type | 卡片值 | 限制 |
| --- | --- | --- |
| text | string | 非空trim后<=1024 UTF8字节，原值无C0/C1控制/损坏UTF8；纯文本不执行HTML |
| number | number | JS有限双精度，abs<=MAX_SAFE_INTEGER，-0规范0；不是任意精度十进制/货币类型 |
| date | string | 严格有效YYYY-MM-DD，年份0001..9999，无时区或时间部分 |
| single_select | 选项UUID | 只能当前字段中的选项；不能给新卡片赋已归档选项 |

单选字段带`options:[{id,name,archived}]`，最多20含归档，名称规则同字段且选项内唯一。创建时传名称字符串数组，服务端分配UUID；更新时传完整对象数组，所有既有ID必须保留，可显式改名/重排/归档恢复，新选项用`id:null`且明确`archived`，由服务端分配新UUID。禁止省略既有选项当作删除、外来ID或重复ID/名称。已有值可保留/显示/筛选归档选项，排序按当前完整选项顺序，不按名称。

字段仅可逆archive/restore，无硬删除；归档隐藏该字段的视图值但不删除，restore恢复原值。显式筛选/排序归档字段409，未知字段404，不静默忽略。更新归档字段需先restore。无必填、默认值/公式、多选、迭代字段和自动化；这些不能用四种类型冒充完成。

## API

基础路径`/api/portal/v1/repos/:id/projects/:projectId/custom-fields`：

| 方法/路径 | 输入/结果 |
| --- | --- |
| GET/HEAD 基础路径 | `{revision,fields}`含归档定义，无休眠卡片值 |
| POST 基础路径 | `{revision,name,type,options?}`，返回新完整schema |
| POST `/:fieldId/update` | `{revision,name,options?}`，只修改白名单字段 |
| POST `/:fieldId/archive`、`/restore` | `{revision}`，按准确当前状态切换 |
| GET/HEAD `/cards/:number` | 当前完整placed-cards中Issue/PR值：`{revision,card:{id,number,kind},values:{fieldUUID:scalar}}` |
| POST `/cards/:number` | `{revision,values:{fieldUUID:scalar\|null,...}}`，null显式清空；返回新revision及该卡片全部活动字段值 |

所有请求不接受URL query，GET/HEAD不接受body，写body32KiB、1..20明确field值。所有写含Origin/CSRF、当前repo write/非归档；read成员只能读。原生仓库归档可读但不能改字段或值；Project closed可读/改门户字段（不更改原生Project）。任何操作需原生Project当前可见且Projects单元明确开启。

Schema操作前后核对原生Project；值操作依完整有界原生看板验证当前card.id/number/kind，不能拿缓存authorize。移出/未分配卡片404且值不返回；移回同Project同原生身份恢复原值。不同Project不共享值，同id变number/kind拒409；最多1000历史卡片身份（清空/休眠仍计入），每Project文档最多4MiB，超限413拒整次事务。

## 实时view与保存查询

开关启用时，既有GET/HEAD `/.../projects/:projectId/view`额外返回`customFields:{revision,fields:活动字段}`与每行`customValues`。每次仍先完整原生metadata一致性检查，附加所有当前可见自定义值，再按条件筛；**完整未筛投影和最终JSON都<=256KiB**，不能零结果掩盖坏值/坏原生metadata/超容量或未命中Issue/PR单元关闭。原20列100卡/placed-cards覆盖、非原子及高请求放大边界不变；22卡实测仍66固定资源GET，额外当前授权不计入这66次，无总体deadline/生产预算。

- `customWhere=<JSON>`：`{all:[expr,...]}`/`{any:[...]}`/`{not:expr}`；叶`{fieldId,op:'empty'}`或`{fieldId,op:'eq'|'contains'|'gt'|'gte'|'lt'|'lte',value}`。空值指缺失，eq严格同类型（text区分大小写），contains仅text、大小写不敏感字面包含，比较仅number/date。4096 UTF8字节/6层/50节点/每组1..10，重复JSON键含转义等价键拒绝；整棵树先按当前字段类型验完，不短路隐藏无效/归档字段。
- `customSort=<fieldUUID>:asc|desc`：按类型比较，text简单小写字面顺序、单选当前选项顺序；空值两方向均最后，相等native card id升序。存在时优先于旧sort。
- 与旧native where/其它条件AND，customWhere内部支持任意组合；尚无内建字段与自定义字段混合任意OR的统一AST，不以组间AND冒充已完成。

已有保存视图支持规范化customWhere/customSort；新建/更新这些查询需字段flag。已持久化定义在字段flag关闭时仍可读；apply包含自定义条件明确503而非丢条件，普通view旧shape恢复。开启时apply实时返回字段和值，原saved view revision冲突与字段document revision都校验。

## 一致性、未知结果和修复

单Project字段/值共用一个非负safe revision，所有修改携最新revision，BEGIN IMMEDIATE＋SQL CAS覆盖schema与cells，不承诺独立单元格并发；任何其它schema/cell修改使旧revision409。所有更新只投影明确可变字段，不spread整个输入覆盖id/type/归档状态。

值写先取完整当前原生看板，在SQLite事务内按当前schema应用patch并构造候选完整字段投影，**已知256KiB超限在提交前拒绝、revision不前进**；不会提交一个已知不可读的新值。预检用原生基础投影，若因后续schema/原生数据增长造成已有字段投影超限，持有当前schema revision的writer仍可提交减少值的patch修复。字段schema修改不扫描全部卡片，schema可读/可修复，过大的view拒413而不截断。

提交后回读完整实时view、核对card成员/身份/字段版本/当前全部单元/权限；原生变化或审计失败时409 `PROJECT_FIELD_WRITE_UNCERTAIN`，可能已写成功，只读核对原目标和revision，不自动重试/回滚/补偿。SQLite schema/cell CAS不是原生Project/card CAS，也不是权限/审计与存储的分布式事务；最后检查后仍有窗口。

读取中document revision变化409，不混用新schema与旧值或标错版本；原生真实变化仍依既有完整双轮观察拒绝。无持久create幂等key、全库垃圾回收/删除休眠身份、自动迁移/导出、生产容量/限流/恢复/非作者签收；A需要完整新字段/表格UI、安全纯文本和未知结果/归档选项体验。本批仅后端闭环，不把其它F09/F域缺口转称等A/C。
