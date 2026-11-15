# Projects必填约束与真实缺失状态

> 2026-11-15后续：[跨Project统一路线图](backend-project-portfolio.md)已接通明确同仓/跨仓多目标及本契约既有实时语义；54专项、真实OAuth6和受影响旧链通过，见[回执](evidence/2026-11-15-project-portfolio.md)。这是默认关闭、无新UI的只读聚合限定能力，不是完整跨项目规划/F09/全B；依赖/关键路径/保存路线图配置、原生最终观察后窗口、非作者与生产容量签收仍缺。以下为原契约及历史时点，不以本批替代。

2026-11-15，F09限定后端能力。它实际约束门户自定义值写入，但**不等于全局原生Gitea强制**或完整F09/全B。学校SSO排除；仅本地提交，不push/合main/部署/启用。

## 规则API与类型

`POST /api/portal/v1/repos/:id/projects/:projectId/custom-fields/:fieldId/required`

严格正文`{revision:number,required:boolean}`，返回完整`{revision,fields}`；true存`required:true`，false删除属性，缺失表示非必填。未知键/省略/字符串或数字强转均400，旧create/update不接受影子required入口。

- true只能配置活动text/number/date/single_select/multi_select/iteration/recurring_iteration；formula只读，连false也400 `PROJECT_FORMULA_READ_ONLY`。不存在字段404，归档字段启用409。**false允许归档可写字段解除规则**，供恢复门禁失败后的显式恢复流程，不偷偷清规则。
- 必填是“有实际有效值”，不是truthy：number及循环索引0有效；原有历史归档选项/手动期值仍存在且有效，不因必填擅删历史。新赋值仍拒绝归档项。空字符串不是合法值，多选[]/null沿原清空语义；不能用假占位符代替用户值。
- 启用前完整未筛当前原生成员必须全部满足候选全部活动必填；否则409 `PROJECT_REQUIRED_VALUES_MISSING`，SQL及revision不变。仅配置defaultValue不算实际填值，必须明确初始化/手动填写。空Project可启用；原生未分配成员与PR Issue alias也在完整检查范围。

## 值写、归档与原生变化

- 普通值patch和initialize-defaults均在同一SQL候选内要求**目标卡全部活动必填**满足，缺任一则整笔409回滚，包括混合patch的其它值、默认初始化已补项及revision。不能null/[]清空必填，不能在多个缺失规则中只补一个后留下其它缺失；可以一次patch全部目标必填，或先设置所需默认再明确initialize。
- 不自动使用默认值，不读时初始化。规则不擅改原生Issue/PR/成员关系，原生加入/移回可能制造缺失；门户读取如实报告，仍允许逐卡修复，不能因另一成员缺失封死全项目修复。普通改名/默认配置/解除规则不要求全成员先修好；启用和恢复必填字段才施加完整门禁。
- 归档暂停规则并保留required/旧值；恢复required字段重新检查完整当前成员。若新成员缺失导致无法恢复，可先明确对归档字段required:false、再恢复/填写/重新启用，不需删历史或强制成员移出。
- 移出成员不阻止激活、不能继续字段值写，旧值休眠；移回使用原值，有缺失则报告，不擅用新默认覆盖。不同Project/仓库仍按原scope隔离。

## 实时读取和保存查询

只在存在活动必填时新增下列可选字段；没有活动规则的旧响应形状不变。

- view中每卡`requiredMissing:[稳定字段UUID]`，按schema顺序，满足时`[]`；卡片读/写结果也返回此数组。不包括归档字段或公式。
- view的`requiredValidation:{scope:'placed-cards'|'project-members',missingCards,missingValues}`在**筛选前**统计本次完整覆盖范围。q/empty/custom/mixed/saved条件零命中也保留该范围缺失总数；不是matched结果计数。默认placed不冒称含无列成员，明确includeUnassigned才是完整project-members。
- 原schema/值、公式派生与已有empty/布尔/保存查询实时联通。缺失状态及统计只在本次内存计算，不持久化、不缓存，不自动修复，不使GET增长SQL/revision；公式结果仍只读、不持久化。

## 开关、授权及提交边界

- `WEB_PROJECTS_REQUIRED_ENABLED=false`，true依赖CUSTOM_FIELDS+MEMBERSHIP及原logic/view/read依赖。关时schema/保存定义仍读且不丢数据，新规则配置和required恢复禁503；有活动规则使view/cell/值patch/初始化/apply明确503 `PROJECT_REQUIRED_DISABLED`，不能通过关flag降级绕过。既有归档可在其它活动类型/开关依赖允许时暂停规则，不承诺一次归档能解决其它依赖。
- 原四scope不变，配置和值写需登录、Origin/CSRF、当前普通write、非归档仓库和明确Projects/成员Issue/PR单元；会话/凭据/固定及独立刷新身份核验沿原链。多选/手动迭代/循环/公式旧flag继续生效。审计只记操作、Project/field/number/revision，不记用户值。
- 新配置及涉及活动/目标必填的schema写，完整前后读取原生成员，SQL CAS候选先验证字段/公式/缺失投影及256KiB预算；启用/恢复还检查完整成员实际值，返回前再以完整实时读取检查。值写强制目标合规，候选预算覆盖所有未筛成员；错误不提前提交或截断。
- 若SQL已提交后撤权、revision变化、成员变化等终检失败，返回409 `PROJECT_FIELD_WRITE_UNCERTAIN`。特别是启用后又有原生缺失成员加入时，规则可能已保存但不能宣称当前全合规；先只读核对规则/版本/缺失状态，不盲重试/补偿/假称回滚。
- 沿原字段SQLite/WAL、origin/scope、私有绝对持久路径及同恢复点备份，无新数据库/scope/worker/原生产品写/UI，不执行模型/用户脚本。新增JSON属性不保证旧二进制降级；Node26本机测试不代签其它运行时/生产。

## 仍未完成

原生加入/移回可以绕过门户，无法与字段SQL形成原子强制；最终观察后仍有窗口，无原子读取/撤权、ABA解决或整体deadline。启用/恢复是完整观察门禁，不是全局数据库约束。完整22成员基础读有118固定GET另大量权限复核，新规则/schema写还增加完整前后读，C仍需评估并发、请求放大、限流、延迟及恢复，不能当低价单SQL写。

全局原生管理写联动、可靠事件/自动默认初始化/批量、燃尽/自动分配/通用自动化、跨Project统一规划/依赖/路线图配置、真实原生无列状态验收/管理写、其它F域及A新UI/A-C非作者/生产验收保留。此限定交付不缩小F01–F27目标，也不把余下业务转为仅等A/C。

[实施计划](plans/2026-11-15-project-required.md)。验证证据另行归档，不以旧工作台替代新UI或生产签收。

## 本批作者验证

37专项、2188全服务、784 Projects与列、类型/构建及工作台4通过；新真实四scope OAuth7组和旧八链通过。[回执](evidence/2026-11-15-project-required.md)保留初始失败与fixture origin纠正。累计77→78一个限定能力，A/C非作者/新UI/生产PENDING。
