# Projects多选字段、集合查询和实时保存视图

> 2026-11-15后续：[迭代日程与卡片归属](backend-project-iterations.md)独立默认关闭交付，见[回执](evidence/2026-11-15-project-iterations.md)。iteration为独立日程结构及稳定UUID归属，不是单选换名；明确UTC日期谓词进入custom/mixed及保存定义，改期实时影响结果。关闭flag定义可读但活动迭代使view/cell/apply503；SQL CAS/预算与旧类型不变。下方“迭代尚缺”是原时点记录，自动循环/燃尽/路线图、必填/默认/公式和新UI仍未完成。

F09真正多选字段后端闭环，非完整字段系统/Projects/新UI/全B。[计划](plans/2026-11-15-project-multi-select.md)、[交付回执](evidence/2026-11-15-project-multi-select.md)。学校SSO排除，仅本地提交，不push/合main/部署/启用。原生自定义字段不存在的既有门禁仍适用，不重复计作新原生产品。

## 数据权威与开关

`WEB_PROJECTS_MULTI_SELECT_ENABLED=false`；true依赖CUSTOM_FIELDS=true及其原logic/view/read依赖，非法布尔/缺依赖启动拒绝。不要求membership或combined；后两者按各自开关可选联通。不开新scope/原生写、新库/依赖/执行能力，沿专用字段SQLite存真实新增业务值、Gitea唯一维护Project/成员/列和当前权限。

既有`custom-fields` API新增`type:'multi_select'`，创建输入options名称数组，返回同单选的稳定UUID/名称/归档标志，最多20选项含归档。更新完整选项数组需保留全部旧ID，可以改名/重排/归档恢复、新选项id:null生成UUID；不允许删除旧ID、外来ID或重复ID/大小写重复名。字段id/type不可变，字段归档/恢复保留值，无硬删除。

字段及值scope/权限/SQL revision CAS、HTTP方法/Origin/CSRF/无query/HEAD/no-store不变。同一Issue跨Project的字段值绝不共享；membership关闭仍按旧placed范围，有该flag才按完整原生成员校验cell。原生关系/标题/正文等不存入字段库。

## 值是集合，不是文本或有序数组

- `values:{fieldUUID:[optionUUID,...]}`；1..20个唯一、当前字段的选项ID，严格小写UUIDv4；服务端按UUID字典序规范保存/返回。输入顺序没有业务含义，schema选项重排不重写已存集合。
- `[]`和null都清空为缺失，不存空数组/哨兵选项。未知/跨字段/重复/非UUID/嵌套/混类型/超过20个整次拒400、revision不变；多字段patch有一项非法则整次回滚。
- 新赋值只允许活动选项，与旧单选相同。历史归档选项仍完整读取/筛选；显式全量重选若带归档项会拒绝，即使该项原先在该卡片中，用户需移除归档项或先恢复。不是静默删除历史值。
- 字段归档隐藏定义和全部值、恢复还原；SQL同文档CAS覆盖选项变更与cell，旧revision409。最多20字段/1000历史卡片身份/4MiB文档边界不变。

## 查询与排序

在旧customWhere或combinedWhere的fieldId叶中使用：

| op | value | 语义 |
| --- | --- | --- |
| empty | 不可提供 | 缺失值，含已清空；可NOT取非空 |
| eq | 非空唯一UUID数组 | 精确集合相等，与输入顺序无关 |
| has_any | 非空唯一UUID数组 | 至少含一个指定选项 |
| has_all | 非空唯一UUID数组 | 包含全部指定选项，可另含其它选项 |

三个带值操作的数组规范排序，[]查询拒绝，使用empty而非真空all语义；每个ID必须属于当前字段，历史归档选项可查。text的contains仍仅text，范围比较仅number/date，单选/其它标量不能使用has_any/has_all，多选eq不接标量。嵌套all/any/not和内建混合树均先校验全部schema/type/选项，不因OR/NOT/原生零匹配忽略非法分支。共享原4096 UTF8字节/深度6/50节点/组1..10预算，不给选项各加独立预算。

`customSort=fieldUUID:asc|desc`：按当前完整选项顺序（含归档）映射成升序数字rank向量，字典序比较，第一个不同rank决定大小；前缀短者先，desc反向。不是按选项名/UUID/JSON串排序，rank10不会排到rank2之前。缺失两方向始终最后，同集合card id升序；改变选项顺序即时改变排序，集合ID不变。customSort沿旧优先级覆盖native sort。

## 开关关闭与保存定义

保存查询规范持久化集合语法/排序、实时apply，不存结果。新建/更新多选语法需flag，query总体8192字节不变；存量GET/list解析不受flag影响，可以读取旧定义。

关闭multi时schema可读（含多选），不删字段/值；禁止创建、更新、恢复多选，允许旧archive隐藏字段。存在活动多选字段的cell GET/POST、view及apply明确503 `PROJECT_MULTI_SELECT_DISABLED`，不忽略该字段假装返回完整旧数据，即使查询只使用native或零结果。显式集合语法也503，包括字段已归档的存量多选查询；普通view在全部多选归档后可读。flag开启时显式引用归档字段依原语义409，不误报空结果。恢复开启/重启即读真实持久集合与当前原生成员。

## 一致性与运行边界

完整未筛及最终view256KiB包括选项schema/全部当前集合/filters，不能因为零匹配掩盖超限。cell SQL事务内构造完整候选投影预验，已知超限提交前413且revision不前进；减少/清空值可修复已有超限。schema操作沿旧策略不扫描全部卡片，可用schema归档管理修复，不将字段更新称原子跨原生快照。

两轮原生完整观察、固定实际dispatch及独立刷新actor-token-精确grant、必要单元及字段/保存revision终检不变。写后失败409 PROJECT_FIELD_WRITE_UNCERTAIN可能已提交，不重试/回滚/补偿。Gitea/SQLite/权限/审计非分布式事务，非原子撤权，最后检查后仍有窗口；原生CAS/持久create幂等/整体deadline/生产容量保证均未提供。

原placed22卡仍66、完整成员22卡/23仓库行仍118固定资源GET，另频繁授权，未新增类型导致的固定原生GET。完整模式上界752、旧placed448另授权；A/C须独立预算与非作者/生产签收，不能按固定上界当吞吐承诺。字段库沿原私有持久路径/同恢复点备份DB/WAL、origin同源重装与repo更名/转移隔离约束；本批不修改真实.env/业务库/旧服务/备份脚本，不执行模型/项目。

新版本关闭flag不等于旧二进制兼容：本批未变SQLite表结构/数据库version1，但持久文档新增multi_select与数组值，旧四类型二进制不能作为受支持的降级读取器。C若回滚需保留支持新格式的二进制并关闭flag，或按同恢复点恢复启用前备份；不得直接用旧程序打开已有多选数据并宣称无损回滚。本批未完成旧二进制降级迁移/恢复验收。

## 未完成

A仍需真正多选控件、归档历史选项和全量重选说明、null列与范围展示、409未知/503体验及安全纯文本渲染。旧工作台通过不替代新UI签收。本批无原生attach/放置/解绑写；真实原生无列状态仍未构造，单元fixture分支不冒称真实OAuth无列验收。必填/默认值/公式/迭代、路线图/自动化、Project/列删除、卡片排序NO_GO/批量/跨仓及其它F域、完整B仍缺。
