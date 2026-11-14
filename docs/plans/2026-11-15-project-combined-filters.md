# Projects内建/自定义字段统一布尔查询实施计划

**Goal:** 完成F09内建字段与自定义字段混合任意AND/OR/NOT及保存视图实时应用，不用两组独立AND冒充统一查询。
**Architecture:** 新可选`combinedWhere`，叶复用已交付native `{field,...}`及custom `{fieldId,...}`语义，组为all/any/not。独立默认关闭开关依赖custom fields（后者依赖logic/view/read）；既有where/customWhere及其它条件与统一树AND。所有叶/当前schema先完整验证，再匹配全部已授权原生卡片和本地实时字段快照，不向原生委托表达式。
**Tech Stack:** 现有TypeScript/Fastify/Node test/SQLite保存定义、隔离Gitea及真实四scope OAuth；不加依赖/数据库/scope/UI/原生写。

基线`d4db595`，已有69限定能力/修复子项非全B。用户要求自主继续，不再次方案审批、不委派。仅本地提交，不push/合main/部署、改真实.env/业务库/旧服务或执行模型/项目。学校SSO排除。历史2562份证据先快照并逐字恢复。

## 契约与取舍

- `WEB_PROJECTS_COMBINED_FILTERS_ENABLED=false`；true需`WEB_PROJECTS_CUSTOM_FIELDS_ENABLED=true`及其全部依赖。不开新REST/native资源，只扩展既有view及saved query。不开关时直接combinedWhere拒绝未知参数；保存定义GET/list仍可读，apply明确503，绝不丢弃条件。
- `combinedWhere`严格JSON字符串，4096 UTF8字节、深度6、节点50（混合整棵树共享预算）、每组1..10。拒重复键/额外键/多种叶同时出现，严格复用原生和自定义叶限制及规范化。不eval/regex/访问任意对象路径。
- 两种叶同层混合，任意all/any/not；旧where/customWhere、基础kind/state/q/column/metadata条件与整树AND。旧排序和customSort优先级不变。没有表达式则旧shape不新增键。空值语义与旧customWhere一致。
- 未知/归档字段或不兼容类型在整树预验证时拒绝，即使其它OR叶总真/短路。完整原生metadata和完整未筛字段投影都先验，不因零匹配、NOT或OR隐藏坏行/容量/未命中类型单元与撤权。完整与最终JSON256KiB包含AST。
- 不增加固定native GET，沿用同一原生view、绑定实际dispatch与独立刷新actor-token-grant、全部类型单元终检，字段revision变化409；不把非原子读取宣称原子快照。
- 保存定义规范持久化combinedWhere；新建/改查询必须开新flag。存量定义解析与flag独立，flag关闭只读定义可用；apply在关闭combined或custom时明确503。沿用定义SQL revision CAS和未知写409，不改schema。
- 对比“扩展旧where叶”与“继续分组AND”：新参数避免放宽旧契约、禁用后解释存量条件仍明确；分组AND无法表达混合OR，不选。只新增必要联合解析/验证/匹配小模块，不重构原生与字段两种成熟解析器。

## 执行步骤与成功证据

1. 新`server/project-combined-filters.test.ts`先写路由红测：混合OR/嵌套NOT、四类型/旧条件AND、隐藏非法分支、严格预算、保存查询/flag-off、原生坏数据与权限/版本/容量；`npx tsx --test server/project-combined-filters.test.ts`保留原始失败。
2. 新`shared/project-combined-expression.ts`与`server/project-combined-expression.ts`；局部修改shared/view类型、字段projection、custom reader/query、read及saved routes/store、env example。统一树一次有界parse，叶复用已交付parse/validate/match；不能把每个叶当一棵新树绕开全局预算。
3. 新`server/project-combined-expression.test.ts`纯函数覆盖各叶/组/边界；专项字段95/logic62/saved56及新测试通过、`npx tsc --noEmit`通过。真实OAuth新增脚本与协作harness入口，使用原native view fixture和实际字段/保存查询，独立原生期望、不mock/种行；保存后原生及自定义值改变实时可见、末段未命中单元关闭/撤权、字段版本变化及flag-off重启。
4. 冻结源码本地提交、指纹；全服务、Projects/列专项、类型构建；沿用字段native3（原生基线不是新产品验收）、新OAuth、旧fields9/saved7/logic7及工作台4。保留初始失败，不重写历史证据；只清理本批实例。
5. 契约/范围矩阵/台账/路线/A-C交接/全计划指针/回执同步；新档案`-text`、SHA256SUMS、原始index字节/源码/历史指纹/链接/凭据模式核验。完整本批验证后仅新增1计69→70，不按新参数/接口/测试计数；未分配成员/迭代/路线图/自动化、其它F域、非作者/生产及全B仍未完成，长期目标保持active。
