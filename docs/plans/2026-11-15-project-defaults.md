# Projects字段默认值配置与显式初始化实施计划

**Goal:** 配置有类型的字段默认值，并由当前writer显式给真实Project成员补齐缺失值，实际持久化而非读时fallback。
**Architecture:** 沿既有字段SQLite/CAS保存可选defaultValue，专用字段default写接口设置/清除；卡片initialize-defaults显式事务只写缺失项。完整当前原生成员读取、候选公式计算/投影预算、提交后实时权限及revision终检复用原链。
**Tech Stack:** TypeScript/Fastify、Node SQLite/test、隔离Gitea/真实四scope OAuth。

基线be939e8，累计76限定子项。用户已授权连续自主开发、不再询问方案审批；不委派。学校SSO排除；仅本地提交，不push/合main/部署/启用，不改真实.env、业务库、旧服务，不运行模型/用户代码。

## 设计与取舍

- 不采用读时fallback：它不是实际初始化、会让清空含糊并误导筛选。也不采用后台worker/原生成员hook：当前没有获验收可靠事件和原生事务，不假装自动覆盖新成员。本批选择显式一次一卡全部活动默认值，自动加入/原生新增/批量初始化及必填独立后续，不缩小全B范围。
- POST custom-fields/:fieldId/default接受且仅接受{revision,defaultValue}。null删除配置；不可省略。text/number/date/single_select/multi_select/iteration/recurring_iteration复用原赋值校验，选择及迭代用已存在稳定UUID（所以不借create名字猜ID），公式不允许默认值。多选空数组非法，清除用null。0有效。
- 原create/update不增加defaultValue入口，防止影子路径绕过新开关。schema原样显示配置；普通更新省略不删除默认值。任何候选提交都重验活动字段默认值，禁止把所引用选项/迭代归档，须先更换/清除默认值；归档字段保留定义，恢复重验。配置变更不追溯覆盖已初始化值。
- POST custom-fields/cards/:number/initialize-defaults只收{revision}；先以原生完整成员确认卡片（包括PR Issue alias），只向该卡片缺失键写当前活动字段默认值，已有0/字符串/数组保留，归档字段跳过；移出拒404，移回保留休眠值。不初始化公式结果。
- 沿既有写语义，每个成功显式请求（即便没有缺失项）递增revision一次；不是幂等重放。null/[]清空后读取仍为空，只有下一次明确初始化才重新补值。GET/view/saved apply绝不写库。
- 新WEB_PROJECTS_DEFAULTS_ENABLED=false，true依赖fields+membership及其原依赖；只有两个新写入口受新flag约束，关闭仍读配置/实际值、普通写和归档不丢数据。多选/迭代/循环/公式的原flag仍控制各自能力，新接口不得绕过。无新库/scope/原生写/UI。
- 新配置写和初始化都读完整未筛原生成员，在SQL候选中做全部字段/公式和256KiB投影预算，错误回滚且revision不增长；提交后实时完整读取/授权/revision核对，失败409 PROJECT_FIELD_WRITE_UNCERTAIN，不重试、不假称回滚。权限/原生/SQL非分布式事务，不提供原子读取/撤权或整体deadline。

## 执行与验证

1. 新server/project-defaults.test.ts先失败：严格flag/依赖、七可写类型及非法值、null清配置/公式拒绝/未知键、缺失vs0/现有值、不隐式初始化、新卡片/PR alias/休眠、候选生命周期/回滚、CAS/关闭恢复/持久化/撤权/预算。
2. 修改shared/project-custom-fields.ts与server/project-custom-fields.ts，最小新增默认值校验、default和initialize方法；所有候选重验活动配置。routes仅加入两个写action及依赖，复用cell/完整投影/写后终检，不重构旧路径。
3. 新scripts/verify-project-defaults-portal.ts接verify-collaboration：全新空SQL/真实OAuth read与writer、真实Issue/PR，持久化/读不写、公式/保存查询、配置生命周期/撤权未知、关闭重启。保留所有失败，不能把fixture计数当真实无列验收。
4. 冻结源码，串行跑专项/全服务/全Projects与列/tsc/build/旧工作台4，新真实OAuth及受影响旧formulas/fields/multi/iterations/recurring/membership/saved链；OAuth期间不重建dist。
5. 原字节保全历史证据，归档失败/成功日志和报告，SHA/-text/raw index/凭据模式/链接核验，关闭仅本批隔离实例。本批全通过才计新增1限定能力77（不是完整默认值自动化/必填/F09/全B）。更新契约/回执/台账/A-C并本地提交，长期目标保持active。
