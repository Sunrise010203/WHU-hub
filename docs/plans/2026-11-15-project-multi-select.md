# Projects多选字段实施计划

**Goal:** 补齐F09真正多选字段：稳定选项、集合值、生命周期、集合筛选/排序及实时保存查询，而非把逗号文本或单选当多选。
**Architecture:** 在现有专用字段SQLite中增加multi_select类型，不建新库/复制原生数据。复用同Project schema/cell SQL CAS、当前原生成员授权/双轮观察/候选完整投影预算/写后未知409；多选语法进入旧customWhere与combinedWhere的同一有界AST。Gitea没有原生自定义字段能力的门禁已实证，产品继续仅原生GET，无需重复探索原生字段写。
**Tech Stack:** TypeScript/Fastify/Node test、SQLite、隔离Gitea28.2.0及真实四scope OAuth；不新增依赖/UI/scope/模型或项目执行。

基线f1899fa、71限定能力不是71完整包。当前已有授权自主继续、不委派/反复审批；仅本地提交、不push/合main/部署/启用。学校SSO排除，不改实际.env/业务库/旧服务。先快照全部历史证据，冻结源码后完整回归。

## 业务语义与选择

- 新独立默认关闭WEB_PROJECTS_MULTI_SELECT_ENABLED，依赖CUSTOM_FIELDS（其原logic/view/read依赖不变）。不用文本拆分、原生labels或另一影子字段系统；共享既有存储/选项生命周期最简单且保持真实类型。
- 类型multi_select、选项规则与single_select相同，最多20且稳定UUID，不允许删除已有ID/改类型。值是无序集合，1..20唯一当前字段option UUID；按UUID字典序规范保存/返回，输入顺序不产生业务含义。[]与null都清空为缺失；重复/未知/外来/非UUID/嵌套/混类型拒绝且revision不前进。显式赋值只接受活动选项；历史归档选项仍可读取/筛选，清空或重选需移除归档项，和旧单选一致。
- eq是精确集合相等，不按数组引用/输入顺序；has_any/has_all带非空唯一UUID数组，支持empty和NOT；旧contains仅text，范围比较仅number/date。所有分支先按完整schema验完，无效分支不能被OR/零命中隐藏。整体4096字节/深度6/50节点不扩容。
- 排序按当前完整选项顺序映射为升序rank向量、字典序比较，前缀短者先；desc反向，空值两向始终最后，同值card id升序。重排选项实时改变排序，不改值的UUID集合/字段revision约束。
- flag关闭时schema及存量保存定义可读；禁止创建/更新/恢复多选和所有多选语法新查询，允许原有archive隐藏多选。存在活动multi字段的cell/view/apply明确503 PROJECT_MULTI_SELECT_DISABLED，不能静默丢字段。归档后普通view可读，显式引用归档字段仍409。恢复flag实时重读，不缓存结果；新保存查询需flag，GET/list解析不依赖开关。
- 无新原生关系写或放宽membership/placement/detachment；完整成员模式含null列，真实无列状态仍只是上一批单测覆盖，不冒称本批真实原生验收。

## 执行与可验证目标

1. 新server/project-multi-select.test.ts覆盖创建/集合规范/空值、选项改名重排归档恢复/字段归档、非法请求/跨字段ID/全树验证/精确集合/any/all/排序、默认flag/依赖、持久重启/关闭存量可读但拒apply、CAS/完整预算与写后撤权。先npx tsx --test server/project-multi-select.test.ts记录真实失败。
2. 修改shared/project-custom-fields.ts、server/project-custom-fields.ts、project-field-expression.ts、project-field-projection.ts；最小扩展类型和值/AST/排序，不重构无关代码。
3. 修改project-custom-view.ts、project-custom-field-routes.ts、projects-read-routes.ts、project-saved-views.ts及saved-view-routes.ts传flag与存量无关解析；.env.example默认false，旧四类型行为/HTTP/授权保持。专项及npx tsc --noEmit通过后复核。
4. 新scripts/verify-project-multi-select-portal.ts及verify-collaboration入口，用真实OAuth/read/writer、真实Issue/PR成员与专用空SQLite，经门户写多选。独立集合oracle/生命周期/实时保存查询、两Project隔离/休眠、末段单元/撤权及真实提交后撤权未知、HEAD/CSRF/注销/重启/关闭再开。全部新产品原生请求GET，fixture变更独立记录，refs保持但关系变化不承诺原生顺序。
5. 冻结源码后npm test、全Projects/列专项、tsc/build，新OAuth、旧membership/fields/mixed/saved必要兼容及工作台4；保留所有失败/修复，不拿旧green当新验收。历史字节恢复、源码SHA、新档案-text/SHA256SUMS/raw Git index/凭据模式/链接核验，清理仅本批实例。
6. 只在全部实证后71→72一个限定能力，更新当前矩阵/台账/A-C/回执。必填/默认/公式/迭代/路线图/自动化、真实无列状态/放置写、其它F域与非作者/生产仍缺，全B目标active。
