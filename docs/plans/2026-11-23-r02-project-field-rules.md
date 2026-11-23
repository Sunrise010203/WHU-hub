# R02.4 通用事件字段规则执行计划

> 使用 writing-plans / executing-plans，按已批准总计划单人串行直接开发，不另开审批。

**Goal:** 以独立规则策略实现原生事件触发的有类型字段补缺和条件转换，不覆盖人工值、不让旧worker静默跳过新规则。

**Architecture:** 同一字段SQLite内持久独立策略/位置/收据；schema 3及双向互斥trigger保护已打开的旧连接。字段、历史、收据及消费位置同事务。原生事实只读，当前授权和完整历史证明由后续worker承担，不把内部内核冒称产品。

**Tech Stack:** 现有TypeScript、node:sqlite、node:test；不新增依赖。

## 第一检查点：规则和原子持久内核

1. 新增 `shared/project-field-rules.ts`、`server/project-field-rules.ts` 与测试。规则ID稳定UUID、名称、member-added/closed/reopened/merged触发、any/issue/pull类型；最多20规则且总动作最多20。只允许明确有类型的fill-missing和from→to转换，无脚本/SQL/任意覆盖。先保留可编译空实现及行为RED，再实现。
2. 多规则读取同一前状态；相同结果去重，冲突整拒而非顺序连锁。已有值（含0）、明确清空和legacy未知缺值均保留；类型/归档/公式/required复用原门禁。测试完整输入、所有字段类型、冲突及身份变化。
3. 新增 `server/project-field-rules-schema.ts`；字段库1→原history2→3和2→3均同事务。已有history epoch/head不变；schema3缺表/trigger拒绝，不自愈。独立规则策略与旧策略enabled或applied/unknown互斥，即使旧连接已打开。停用不抹pending；pending只读确认前不得切换引擎。
4. `server/project-custom-fields.ts`最小接线：配置/字段双CAS，actor/stream/epoch绑定，连续ordinal，字段效果/独立收据/位置/`automation.rules`历史同事务。提交后applied阻止下一事件，verified或unknown/人工只读ack明确分离。旧策略配置、旧操作和旧历史语义保留。
5. 证明实际回滚、重启、两个独立进程CAS、进程中断；专项、全服务、类型/build通过。独立冻结和本地commit，旧89及更早全部制品/37patch/native逐hash保全。仅内核检查点，不跑真实OAuth或Go，不新增公共入口/worker/UI/开关、不部署。

## 后续检查点（第一检查点不能代签）

- 新当前授权worker/CLI：首次启用追平不回填；事件时完整history证明原成员行，移出重加/积压状态失效拒绝，PR merged须真实证明；SQL CAS/完整投影预算及特性门禁。撤权、暂停、UNKNOWN恢复、真实四scope触发和独立进程验收。
- 公共配置消费、原生动作规则和执行身份迁移治理逐项完成；不借字段规则删去这些原范围。燃尽和旧固定默认/迭代/负责人链全回归。
- 原R02.4高级规划/资源日历及原45业务目标联验仍继续；45目标保持12 VERIFIED / 1 IN_PROGRESS / 32 TODO，学校SSO排除。仅本地，不push/合main/部署/替换旧实例/改A UI。
