# Projects必填约束与真实缺失状态实施计划

**Goal:** 对七类可写字段实施可持久化必填规则、完整当前成员启用/恢复门禁和门户值写约束，并准确报告原生新增/移回导致的缺失，不以局部规则冒充原生全局事务。
**Architecture:** 既有字段SQLite保存可选required:true；独立配置接口沿SQL CAS。完整当前原生成员投影在筛选前生成各卡缺失UUID及覆盖范围内总缺失数；启用/恢复检查全部当前成员，值patch/默认初始化检查目标卡全部活动必填。纯字段presence判定，不读时初始化、不新增事件worker/原生写。
**Tech Stack:** TypeScript/Fastify、既有SQLite、Node test、隔离Gitea/真实四scope OAuth。

基线b8fc17a，累计77限定子项。上一turn已实现/验收/本地提交，是有效进展。用户授权连续自主开发、不重复方案审批、不委派；学校SSO排除，不push/合main/部署/启用，不动真实.env、业务库、旧服务，不执行模型/用户代码。

## 设计与取舍

- 不采用“required只是UI提示”：它不能阻止清空/遗漏。也不宣称全局原生强制：独立Gitea新增/移回不能与自定义SQL原子拦截，没有可靠事件系统不能偷添worker。选择实际门户写约束+启用/恢复完整门禁+真实缺失投影；全局原生写联动/可靠自动化仍保留为缺口。
- POST custom-fields/:fieldId/required严格{revision,required:boolean}；true写required:true，false删除属性，旧create/update不接受影子入口。true仅活动text/number/date/single_select/multi_select/iteration/recurring_iteration，false亦允许归档可写字段解除规则以避免恢复缺失时无法修复，formula只读不允许连false配置。已有0、循环索引0、合法历史归档选项/迭代值算已填，不靠truthy；未赋值才缺失。非法空字符串/空集合沿原赋值语义，不构造假占位值。
- 启用前以完整未筛当前成员候选验证全部活动必填，任何缺失409 PROJECT_REQUIRED_VALUES_MISSING且不提交；定义默认值不算实际赋值，空Project可启用。归档字段暂停规则但保留required，恢复必填字段重验全部当前成员。不删除休眠值，移出不阻止启用，移回若缺失真实报告而不是擅填。
- 普通值patch/initialize-defaults在同SQL候选内要求**目标卡**全部活动必填有值，null/[]清空必填或漏填其它必填整请求回滚，不自动用默认补齐；显式initialize可补有配置项，但仍缺的必填必须一并显式手动修复。其它成员新缺失不阻止逐卡修复、改默认、改名/关闭规则；启用/恢复才全成员门禁。无变化初始化仍沿旧语义revision+1。
- 当有活动必填时，每张view/card增加requiredMissing:[稳定字段UUID]（满足时[]）；view增加requiredValidation:{scope,missingCards,missingValues}，**筛选前**按本次完整覆盖范围统计，q零命中不能藏总缺失；placed模式明确只覆盖placed-cards，includeUnassigned才project-members。schema/原值/查询不隐式写SQL，不存验证结果；已有empty/mixed/saved查询可实时定位缺失。无活动必填保持旧响应形状。
- WEB_PROJECTS_REQUIRED_ENABLED=false，true依赖fields+membership及原依赖；关闭schema/保存定义可读且数据不丢，活动必填使view/cell/apply/值写503，不能降级绕过规则；配置入口禁用，恢复required字段禁用，允许既有归档在其它依赖允许时暂停规则。旧多选/迭代/循环/公式flag不可被新入口绕过。
- 新配置及涉及活动/目标必填的schema写完整前后原生读取，候选先做全部字段/公式/缺失投影与256KiB预算；启用/恢复还全成员检查。提交后重新完整实时读取、revision/授权终检，启用/恢复再次检查全成员；若此时原生新成员缺失，返回409 PROJECT_FIELD_WRITE_UNCERTAIN而不是谎称回滚/全局合规。两类值写保持目标成员身份/值/授权终检。无跨存储事务/原子撤权/ABA解决/整体deadline或生产容量保证。

## 步骤与验收

1. 新server/project-required.test.ts先失败：flag/严格body、七类型/0/历史值、空/未分配成员启用门禁、公式/未知UUID/归档、patch/初始化原子回滚、默认不是实际值、完整缺失统计与q零命中、原生新增/移回/逐卡修复、归档恢复、CAS/重启/关闭/保存查询、容量与提交后身份/原生成员变化。
2. 新server/project-required.ts纯函数；shared字段/卡片/view增加可选属性；core强制目标写约束并加required配置方法；projection筛选前计算缺失，custom-view加最后默认false参数与guard；routes加独立flag/action/完整候选及写后核验，旧无必填响应不变。专项转绿后冻结源码。
3. scripts/verify-project-required-portal.ts及verify-collaboration新入口：空SQL、真实read/writer、Issue/PR alias/原生新增成员、拒清空/未初始化启用、缺失统计/保存查询/逐卡修复、真实SQL已提交后撤权和加入缺失成员未知回执、关闭重启/只读SQL检查；不mock、不种业务SQL，保留失败。
4. 串行跑专项/全服务/Projects与列/tsc-build/旧工作台4；新真实OAuth及受影响旧defaults/formulas/fields/multi/iterations/recurring/membership/saved链，OAuth期间不重建dist。原字节保全历史证据，SHA/-text/raw index/凭据模式/链接核验，关仅本批实例。
5. 全通过才77→78计一个限定能力，非完整F09/全局原生强制/全B；更新契约/回执/全量矩阵/台账/A-C并本地提交。自动初始化/可靠事件/燃尽/自动分配/跨Project规划/依赖、其它F域及非作者/生产仍未完成，长期goal保持active。
