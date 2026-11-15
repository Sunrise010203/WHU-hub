# Projects自定义字段实施计划

**Goal:** 继续完整B/F09，交付自定义字段定义、真实同仓Project卡片值、实时视图筛选排序及已交付保存视图联通，不只加配置接口。
**Architecture:** 先验证Gitea28.2.0的字段REST能力。若原生无真实持久能力，以门户专用SQLite作为新增自定义字段/值的唯一来源，Gitea仍是仓库、Project、卡片及当前权限的唯一来源；不向Issue正文/标签私塞字段。单Project文档revision SQL CAS原子更新字段/值，原生与配置不是分布式事务。独立默认关闭，不修改真实库。
**Tech Stack:** 现有TypeScript/Fastify/node:sqlite/Node test、隔离Gitea及真实OAuth，无新增依赖/scope/UI/执行。

基线ff6e8b0，累计68限定能力不是全B。自主继续、不反复审批、不委派；只本地提交，不push/合main/部署/真实.env/旧业务库/旧服务改动。学校SSO排除，硬删除/额外资源/真实模型或项目执行不隐含放行。历史2507份证据先快照。

## 契约和完整数据闭环

- WEB_PROJECTS_CUSTOM_FIELDS_ENABLED=false，依赖VIEW_LOGIC/VIEW/READ。禁用不打开或创建字段库。PROJECT_FIELDS_DB_PATH测试:memory:、开发.runtime/project-fields.sqlite；生产必须显式绝对持久私有路径。独立origin/schema1绑定，与saved views库分离，不迁移旧schema。
- 当前repo read可读字段/投影，当前repo write且非归档可改字段/值，不按创建者历史权限授权。固定实际dispatch与独立刷新actor/token/精确grant；原生仓库scope(id/ownerId/owner/name)、Project与相关Issue/PR单元均核对。
- 字段类型text/number/date/single_select。类型/UUID不可变；name<=160UTF8字节，Project内大小写不敏感唯一；最多20字段含归档。文本非空trim<=1024字节严格UTF8单行；number有限且abs<=MAX_SAFE_INTEGER；日期严格YYYY-MM-DD有效日历(0001..9999)。单选最多20稳定UUID选项含归档，选项名称<=160字节且唯一，支持显式新增、改名、重排、归档恢复，不隐式删引用。
- 无硬删除；字段archive/restore可逆、保留值。归档字段在视图不投影，显式筛选/排序该字段409；归档选项保留旧卡片值可显示/筛选，但不能新赋值。未知字段/选项不降级放行。
- 每Project文档初始revision0，全部修改携当前非负safe revision；SQL CAS同时覆盖schema和values，字段创建/更新/归档恢复及单卡多值patch原子。值只绑定native卡片id+number+kind，必须当前完整Project placed-cards中存在；Issue/PR同等支持。null显式清空，最多20字段一次patch；每Project最多1000历史卡片身份、文档最多4MiB，超限拒绝不截断。移出原生Project的值休眠，不返回；同id/number/kind重新加入恢复原值，不跨Project共享，不自动重绑不同身份。
- GET/HEAD /repos/:id/projects/:projectId/custom-fields 返回{revision,fields}含归档但不含休眠值。POST同路径创建{revision,name,type,options?}；POST /:fieldId/update {revision,name,options?}；POST /:fieldId/archive|restore {revision}。
- GET/HEAD /custom-fields/cards/:number读取当前placed卡片全部活动字段值、revision；POST同路径{revision,values:{fieldId:scalar|null}}按当前全看板预检后SQL CAS，再实时全看板终检成员/权限/全部单元，写后失败409 PROJECT_FIELD_WRITE_UNCERTAIN，不重试/补偿。schema操作前后只查原生Project，不缓存正文。
- 当custom flag开启，既有GET/HEAD /view增加customFields:{revision,fields:活动字段}和每卡customValues。关闭原shape不变。不增加固定卡片GET，先完整原生/全部字段投影预算后再筛；最终及全未筛JSON256KiB保留，越限413。每次读取中字段revision变化409，不把旧值标新版本。
- 可选customWhere为严格JSON AND/OR/NOT树(4096UTF8/深度6/节点50/每组1..10)，叶{fieldId,op:'empty'}或{fieldId,op:'eq'|'contains'|'gt'|'gte'|'lt'|'lte',value}。预先验证整棵树与当前字段类型，不能短路隐藏未知或归档字段/非法操作。empty按值缺失，eq严格同类型，contains仅文本大小写不敏感，比较仅number/date。与既有原生条件AND；跨原生/自定义字段任意OR融合尚不假称已完成。
- customSort=<UUID>:asc|desc按类型排序，单选按稳定选项顺序、文本按小写字面顺序、空值两方向最后、相等card id稳定。存在时优先于既有sort。
- 保存视图支持规范化customWhere/customSort，创建/改查询需custom flag；已保存定义在关闭字段功能时仍可读，但apply含custom条件明确503，不静默忽略。开启时apply同/view实时字段投影/查询语义和revision终检。
- 原生与本地存储非原子，权限最后复核后仍有窗口；字段/值库不识别同源Gitea重装，repo更名/转移不自动迁移。必须隔离旧库、C停机并与Gitea/saved views同恢复点备份DB/WAL；不声称现有自动备份脚本已覆盖或生产已签收。

## 可验证步骤

1. 新native gate记录字段GET/未知PATCH实际持久行为及撤权/refs，无虚构原生支持。失败测试覆盖四类型/选项生命周期/字段archive-restore、CAS/重启/绑定/容量、只读/撤权/注销/单元/CSRF/默认关闭、输入严格性；共享属性覆盖的教训要求每次只投影可改字段，禁止spread不可信补丁。
2. 最小新shared字段类型、strict JSON helper（复用旧logic重复键检测）、字段store/表达式/投影与route；局部接入projectView、read与saved view、app/env example，不重构其它业务。
3. 字段值写、原生读投影、自定义筛选/排序与保存视图端到端真OAuth：普通read只能读、writer改值、Issue/PR、真实原生移出与未命中单元撤权、配置读中改版冲突、写后未知与重启恢复。无产品原生写或新目录/新scope。
4. 类型/专项通过后冻结源码，本地commit；全服务/Projects与字段专项/类型构建、独立native/新OAuth/旧saved-view及logic/view必要回归、工作台4。保留初始失败，源指纹/2507历史SHA保全，-text+SHA256SUMS+原始index/链接/凭据模式检查，只清理本轮隔离实例。
5. 契约/矩阵/台账/路线/全计划指针/A-C交接/回执同步。实现并实证完整本批才68→69一个限定能力，不按类型/接口/测试计数。迭代/路线图/自动化/未分配成员/混合任意OR/其它F域、新UI/非作者/生产仍缺，目标保持active。
