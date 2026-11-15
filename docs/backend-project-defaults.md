# Projects有类型默认值与显式初始化

> 2026-11-15后续：[必填约束与真实缺失状态](backend-project-required.md)接通规则管理、实际patch/初始化强制、完整启用恢复门禁和实时保存查询；不是原生全局强制或自动初始化。学校SSO排除、仅本地提交，以下保留原验收时点。

2026-11-15，F09限定后端能力。不是新成员自动化、完整默认策略、必填、批量初始化或全B完成。学校SSO排除；仅本地提交，不push/合main/部署/启用。

## API与值语义

前缀：`/api/portal/v1/repos/:id/projects/:projectId/custom-fields`。

| 方法/路径 | 严格请求正文 | 返回 |
| --- | --- | --- |
| POST `/:fieldId/default` | `{revision:number,defaultValue:value或null}` | `{revision,fields}`完整schema |
| POST `/cards/:number/initialize-defaults` | `{revision:number}` | `{revision,card:{id,number,kind},values}`当前活动值及实时公式 |

- 配置只允许活动可写字段。text/number/date/single_select/multi_select/iteration/recurring_iteration沿既有类型/容量规则；number的0及recurring索引0有效，text会trim。选项和手动迭代用当前已存在稳定UUID，多选1..20唯一UUID规范排序；不能用名称/序号猜测ID，空数组不是合法默认配置，`null`才删除配置。
- formula只读，默认配置连null也400 `PROJECT_FORMULA_READ_ONLY`。未传defaultValue或未知键、旧create/update影子defaultValue均400；不自动将非法数据转换或忽略。schema的`defaultValue`缺失表示未配置，null不存储。
- 配置变更不覆盖卡片已存值。初始化只给**指定的一个当前真实成员**补齐活动已配置字段的缺失键，既有0/文本/数组保留，归档字段跳过，不持久化公式结果。PR使用其Issue alias ID，不是原生PullRequest.id。
- 原生加入/移回、普通值patch、GET/view/保存查询apply均**不会自动初始化**。显式null（多选亦可[]）清空后读取仍缺失；只有再次明确initialize-defaults才补入当时配置。无配置或无缺失项的成功初始化仍沿既有显式写语义使revision加1，不承诺幂等重放。
- 移出成员不能初始化（404）；休眠值保留，移回使用原值，不随新默认值重写。不同Project/仓库沿原scope隔离。

## 生命周期、事务与授权

- 既有schema会回显defaultValue，view只投影活动字段。改名/选项排序不变稳定引用，普通更新省略默认值不会删除。每次候选事务都重验**全部活动默认配置**，所引用选项/手动期不能先归档，需先更换/清除默认配置；归档字段保留配置，恢复重新校验，不删除历史值。
- 开关`WEB_PROJECTS_DEFAULTS_ENABLED=false`，true依赖CUSTOM_FIELDS及MEMBERSHIP（以及原logic/view/read依赖）。两个新写入口关时503 `PROJECT_DEFAULTS_DISABLED`，已有配置/实际值仍可读，普通值写、归档照原能力，不清配置。多选/手动迭代/循环/公式的旧flag依然生效，不借新入口绕过。
- 需登录、合法Origin/CSRF、当前普通仓库write、非归档且Projects及成员涉及的Issue/PR单元可用；原四scope `write:user write:repository write:issue read:organization`不变。维护/会话退出及独立刷新身份/grant沿原链。
- 两入口先完整读取**未筛**原生成员，在同一字段文档SQL CAS事务内验证候选、全部当前成员字段/公式及256KiB完整view投影预算，再提交。类型/生命周期/算术/超限/版本失败不提交，revision不增长，不能靠零命中隐藏问题。原20字段、100当前成员、1000历史卡片、4MiB文档等限制不放宽。
- 提交后重新完整实时读取及revision/当前身份/仓库/所有类型单元终检。SQL已提交后失败返回409 `PROJECT_FIELD_WRITE_UNCERTAIN`，可能已生效；**先只读核对版本/配置/实际值，不盲重试**。审计记录操作、project/number/field/revision，不记录默认内容或整张值。
- 没有新增产品原生写、数据库、OAuth scope、worker、执行脚本能力或UI。fixture独立原生写只限新虚构实例。沿字段库原origin/scope绑定、绝对私有持久路径、WAL/备份和恢复约束；新增JSON属性不保证旧二进制降级兼容。

## 容量与剩余范围

完整模式22成员基线仍有118固定GET另授权；本批新配置和初始化均有完整前后读取，不能当廉价单SQL写。原生读取、权限、字段SQL、审计不是分布式事务，无原子撤权/ABA解决、整体deadline或生产容量承诺；C仍需评估请求放大、并发、限流、延迟及恢复。

自动新成员初始化/可靠事件、批量、必填约束、动态默认函数/条件默认、燃尽/自动分配/通用自动化、跨Project统一规划/依赖/路线图配置、真实原生无列状态验收及管理写、其它F域、新UI与A/C非作者/生产验收仍缺。不把显式填充冒称所有默认值自动化完成，也不缩小F01–F27目标。

[实施计划](plans/2026-11-15-project-defaults.md)。本批验证记录另行归档，不用历史工作台替代新UI或生产验收。

## 本批作者验证

37专项、2151全服务、747 Projects与列、类型/构建及旧工作台4通过；新真实四scope OAuth7组、旧七链通过。[回执](evidence/2026-11-15-project-defaults.md)保留全部失败和原始记录。累计仅76→77一个限定能力。A/C非作者、新UI及生产仍PENDING。
