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

### 第二检查点的执行与验收

1. `server/project-field-rule-events.ts`完整重放已认证history，按ordinal捕获触发时成员，核对before链、最终Project/成员/Issue；只从真实updated的closed/reopened/known PR merged转换导出触发，同次closed+merged同时求值并检查动作冲突。baseline/imported已closed不算转换；后来才加入、旧成员行被替换、后续状态ABA均不能套用旧事件。
2. `server/project-field-rule-worker.ts`及独立CLI复用原授权session和完整未筛投影；独立默认关闭RULES开关，不由旧CLI启动。首次启用完整追平两轮，必须完整history；禁止回填。tick消费并完整追平，计算后新上界终检+原生成员当前写权限+SQL CAS；写后再当前核对，失败留UNKNOWN，不重派。
3. 多触发改动仅扩展现有pure/core trigger参数为单个或严格数组，旧单触发契约保留，补真实RED/回归；不改旧字段动作引擎语义。pending确认在关闭/归档/暂停下仍为当前授权只读核对，不要求重新启用后才能恢复。
4. 新worker/CLI专项先RED再绿；独立原四scope实例通过真实加入/关闭/重开/merged、暂停积压/stale/人工clear/条件转换、撤权/UNKNOWN、native重启和独立Node进程。旧燃尽/负责人/固定规则/历史/消费链在同新实例回归。全服务、类型/build和旧63/更早冻结/37patch/native逐hash保全后本地提交；不push/合main/部署/改A UI。

- 新当前授权worker/CLI：首次启用追平不回填；事件时完整history证明原成员行，移出重加/积压状态失效拒绝，PR merged须真实证明；SQL CAS/完整投影预算及特性门禁。撤权、暂停、UNKNOWN恢复、真实四scope触发和独立进程验收。
- 公共配置消费、原生动作规则和执行身份迁移治理逐项完成；不借字段规则删去这些原范围。燃尽和旧固定默认/迭代/负责人链全回归。
- 原R02.4高级规划/资源日历及原45业务目标联验仍继续；45目标保持12 VERIFIED / 1 IN_PROGRESS / 32 TODO，学校SSO排除。仅本地，不push/合main/部署/替换旧实例/改A UI。

## 第二检查点执行结果

事件时完整成员重放、独立当前授权worker/CLI和多触发同前状态冲突检查已接线。30新增、282专项、3832全服务及类型/build通过；初始事件9/worker14/多触发1及暂停关闭边界1行为RED保留。最终第二全新原四scope实例6组通用规则通过，真实关闭/重开/PR合并、旧成员/积压、人工值/clear、撤权/UNKNOWN/独立进程恢复、关闭/归档暂停和只读ack均核对；各原链回归和7次native重启通过，全部停止。完整限制见[worker契约](../backend-project-field-rule-worker.md)，不代签公共通用规则配置、原生动作、actor治理、资源日历或全R02.4。
