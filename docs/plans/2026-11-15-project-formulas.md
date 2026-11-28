# Projects实时数值公式字段实施计划

**Goal:** 补齐真正从当前卡片数值实时派生的公式字段，联通查询和保存视图，不以静态数字或可执行脚本冒充公式。
**Architecture:** 新增formula字段及有界结构化AST，只支持数值常量、同Project number/formula引用和加减乘除。既有字段SQLite只存定义及原数值，不持久化计算结果；完整依赖图先验、当前完整成员投影及候选预算、CAS/授权终检复用原机制。
**Tech Stack:** TypeScript/Fastify、既有SQLite、Node test、隔离Gitea/真实四scope OAuth。

基线5f779cb，累计75限定子项，上一轮是源码/证据/本地提交均完成的有效进展。用户已授权连续自主开发，不再重复方案审批，不委派；学校SSO排除。本批不push/合main/部署/启用，不动实际.env、业务库或旧服务，不执行模型/用户脚本。

## 设计与取舍

- formula为独立字段类型，formula属性是JSON AST：number，或`{fieldId:UUID}`，或`{op:add|subtract|multiply|divide,left:AST,right:AST}`。每字段最多4096字节/50节点/深度6；禁文本公式、eval/Function/VM、外部请求/正文/日期/用户信息及任意代码。常量/结果沿现有number有限值和MAX_SAFE_INTEGER绝对值边界，IEEE754，不承诺十进制财务精度。
- 引用只能同schema活动number/formula，稳定UUID不靠名称；完整活动图无环，20字段上限不变。创建/更新/恢复均验证整个图，无任务/零命中/短路不能隐藏坏引用或循环。依赖源不能在活动公式仍引用时归档，先归档依赖者；归档公式历史定义保留，恢复重验。
- 每个当前原生成员的公式按依赖图和本次内存memo即时计算，不写结果。缺任一操作数则结果缺失（不猜0），0有效；两操作数都有时除零、非有限/越界结果409 PROJECT_FORMULA_VALUE_INVALID，不静默截断/Infinity/null。所有未筛卡片先算，不靠q/类型/短路隐藏坏算术；单次最多20×50×100级有界运算，不递归指数展开。
- 公式只读，卡片patch连null也拒400 PROJECT_FORMULA_READ_ONLY；eq/gt/gte/lt/lte及numeric排序和empty可用，text/date/set谓词不强转。已有customWhere/combinedWhere/saved apply实时联通，旧排序优先级和两向缺失最后不变。
- WEB_PROJECTS_FORMULAS_ENABLED=false，true依赖fields+membership（及其原依赖），不新增库/scope。关闭schema/保存定义可读、可归档，创建/更新/恢复禁503，活动公式使view/cell/apply503，不丢定义/数据；恢复开关重启后实时计算。
- 开启时涉及活动公式的schema写先读完整原生未筛成员，在SQL候选内完整投影计算及预算后才提交；返回前再次实时读取/revision/授权终检。坏算术/超限不提交，允许改坏规则或清空/修正源值修复；写后终检失败仍409未知，不盲重试。flag-off归档不借机返回计算结果，仍验证依赖图完整性。
- 字段名/公式可CAS编辑，不存日程/原生任务真相副本；原始源值移出成员休眠、移回恢复。无图表/UI、新依赖、执行能力、默认/必填、自动分配/燃尽/通用自动化/跨Project公式或任意字符串/日期函数；这些边界不缩小全B目标。

## 步骤与成功标准

1. server/project-formulas.test.ts先失败：真实计算/嵌套引用、缺失与0、四则/边界、坏AST预算、未知/非数值/归档/跨Project引用、自/互环、只读patch及全树/零命中。
2. shared/project-custom-fields.ts、server/project-formulas.ts实现类型/解析/图/纯解释器；core字段库在所有schema候选重验图、拒直接值赋；projection在筛选之前实时派生值，query数值类型支持formula。
3. custom-field routes增加独立flag/依赖、活动guard、涉及公式的schema候选与写后完整读取；custom-view增加最后默认false参数，旧调用不改。专项转绿并补CAS/预算/原生成员/末段身份/关闭恢复/重启/保存查询测试。
4. 新真实OAuth harness：read/writer、空字段库、真实Issue及PR Issue alias、独立算术oracle、重命名/规则变更/源值/只读拒绝/SQL无结果、未知写/实际撤权和schema变化、关闭/归档/重启；无mock、不种SQL业务值。冻结源码后串行全服务/全Projects与列/tsc-build/旧工作台4，新OAuth及旧recurring/roadmap/iteration/membership/fields/mixed/saved/multi链；运行OAuth时不重建dist。
5. 归档全部失败/通过、原字节保全历史证据、SHA/-text/raw index/凭据模式/链接检查、只清理本批隔离实例；契约/回执/当前矩阵/全量台账/A-C更新。全部通过才75→76计一个限定能力，非完整公式语言/F09/全B，长期目标保持active。
