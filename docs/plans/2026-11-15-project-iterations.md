# Projects迭代日程和卡片归属实施计划

**Goal:** 实现真实Project迭代/冲刺字段、日期日程及卡片归属，联通日期窗口查询、排序和实时保存视图，不用标签/里程碑/普通单选冒充迭代。
**Architecture:** 扩展既有字段专用SQLite，新增iteration类型及独立iterations日程结构。Gitea仍是成员/权限唯一权威；只对门户新增日程和值做同文档SQL CAS，复用完整成员、候选预算和写后未知守卫，不写原生关系。保存查询不缓存结果，显式UTC日期窗口避免依赖浏览器时钟/隐含跨午夜结果。
**Tech Stack:** TypeScript/Fastify/Node test、SQLite、隔离Gitea28.2.0真实四scope OAuth；不加依赖/scope/UI，不执行模型/项目代码。

基线d215258、72限定子项非完整包/全B。沿现有授权自主继续、无委派或重复审批，默认关闭/仅本地提交，不push/合main/部署/启用；学校SSO排除，不改实际.env/业务库/旧服务。历史2714份证据先快照。

## 契约与取舍

- WEB_PROJECTS_ITERATIONS_ENABLED=false，依赖CUSTOM_FIELDS（沿原logic/view/read依赖），不强制multi/combined/membership。新增type=iteration，与single_select、多选区分；输入iterations:[{name,startDate,endDate}]，创建分配稳定UUID；更新[{id,name,startDate,endDate,archived}]、新条目id:null生成UUID。最多20期含归档，名称同字段规则且唯一，全部旧ID必须保留；日期是真实YYYY-MM-DD、0001..9999，UTC左闭右开，1..366天。活动日期区间不重叠，首尾相邻允许；归档不占活动时间，可在恢复时拒重叠。
- 卡片值是当前字段iteration UUID，不存名称/日期副本。新赋只能活动期，不禁止过去/未来；历史归档值可读/可筛，不自动抹除。null清空；字段归档恢复保留全部日程/值，不允许换type、借其它字段ID或删除历史期。
- 既有schema API管理完整迭代日程；重命名/改日期/重排不改归属ID，但会真实改变查询/排序。重排输入不代表时间顺序，排序按startDate/endDate/id的时间键；缺失两向最后，卡片同值id升序。
- customWhere和mixed同一AST支持eq/empty及active_on/starts_before/starts_on_or_after。后三者value是明确UTC日期，active_on按[start,end)；包含历史归档归属也按其真实日程匹配。eq仍是UUID。非法日期/type/未知或归档字段全树先验，旧contains/数值比较不能coerce迭代。沿整体4096字节/深度6/50节点和保存query8192预算。
- flag关闭：schema与存量保存定义可读，禁止迭代create/update/restore及新日期迭代语法，允许原archive隐藏；存在活动iteration字段时view/cell/apply503 PROJECT_ITERATIONS_DISABLED，不丢字段。显式日期语法关闭即503，普通view在迭代字段全部归档后可读；重新开启实时读取持久日程/值。不宣称旧二进制可无损读取新文档格式。
- 迭代不是自动生成/周期重复/自动分配/跨Project计划、燃尽图/路线图/自动化；这些保留未完成。真实原生无列状态仍未构造，本批只单测其读取分支，不冒称原生无列写验收。

## 执行与验证

1. 新server/project-iterations.test.ts，失败测试覆盖日程/真实日历/区间上限、邻接与重叠/归档恢复、稳定ID/不可删/跨字段、单卡归属与历史、日期谓词/全树验证、时间排序、SQL CAS/候选预算/完整成员与休眠、默认flag/禁用持久定义、重启及末段授权。运行npx tsx --test server/project-iterations.test.ts保留初始失败。
2. 修改shared/project-custom-fields.ts及既有server/project-custom-fields.ts、project-field-expression.ts、project-field-projection.ts。新增日程校验辅助可独立放server/project-iterations.ts，避免重写旧类型；复用日期验证和UUID规则，不引入日期依赖或eval。
3. 在project-custom-field-routes.ts、project-custom-view.ts、projects-read-routes.ts及saved views传独立flag、存量解析不依赖开关；.env.example默认false。旧五类型、HTTP/CSRF/权限和scope保持。专项、全部Projects/列及tsc通过后复核。
4. 新scripts/verify-project-iterations-portal.ts/协作harness入口：真实普通read/writer、真实Issue/PR成员、空专用库，门户管理日程/赋值。独立日期oracle、日程改期实时影响保存结果、归档历史/重叠恢复拒绝/排序、跨Project隔离/休眠、实际读中关系/日程变更、末段单元/撤权及真实提交后撤权未知409、HEAD/CSRF/注销/重启/flag-off。所有新产品原生GET，fixture写单列，refs保留不承诺关系变更前卡片顺序。
5. 冻结源码后npm test、全Projects/列、tsc/build，新真实OAuth、旧multi/membership/fields/mixed/saved回归及工作台4。保留失败，历史字节恢复、源码SHA、新档案-text/SHA256SUMS/raw Git index/凭据模式/链接核验；只清理本批实例。此后才72→73一个限定业务能力，不把API/日期运算符各自计数。
6. 更新契约/回执/台账/当前矩阵/A-C，不将F09/全B缩为只待A/C。必填/默认/公式、自动循环迭代/路线图/自动化、真实无列状态及管理写、Project/列删除、排序NO_GO/批量/跨仓和其它F域/非作者/生产继续保留，长期目标active。
