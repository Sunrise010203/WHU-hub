# 通用事件字段规则：内部持久内核

此检查点**没有接线worker、CLI、HTTP、A界面或新开关**，不代表已自动响应真实原生事件。旧默认/迭代/负责人规则及公共燃尽入口保留。执行计划见[分批计划](plans/2026-11-23-r02-project-field-rules.md)。

## 规则语义

共享类型位于 `shared/project-field-rules.ts`，严格解码和纯补丁计算位于 `server/project-field-rules.ts`。

- 规则包含稳定UUID、名称、触发 `member-added|closed|reopened|merged`、对象 `any|issue|pull` 和动作。拒绝Issue专属merged规则；any merged也只匹配PR。最多20规则、总共20动作，每规则内字段不重复；未知/缺失键、无效值整体拒绝。
- `fill-missing`只填实际未赋值字段。已有0、人工选择、明确清空、没有clear provenance的legacy缺值均保留；不把默认值当已写入值。
- `transition`只在**当前值仍等于明确from**时写to；它不是“从未被人编辑”的保证，人工恰好选择from也会匹配。无值不匹配；不提供无条件覆盖或清空动作。
- 所有动作基于同一前状态，不按数组顺序串接。相同字段结果相同可合并，结果不同整包拒绝；匹配的same-value动作也参与冲突检查，最终无差异不制造字段revision。
- 复用原typed canonicalization、归档选项/迭代、公式只读、required校验；from可比较真实归档选项，to不能指向归档选项。多选canonical排序后比较。返回匹配ruleIds用于审计，不代表每条都产生变化。

## schema 3和新旧引擎互斥

字段库首次打开在原BEGIN IMMEDIATE内安装schema 3；schema1先按原方法安装history2，再装规则表及trigger。schema2迁移保留全部原history epoch、head、hash、字段revision及值，不重建基线、不补造过去。

新增 `project_field_rule_policies` 和 `project_field_rule_receipts`，与旧固定规则分开。两方向INSERT/UPDATE SQLite trigger保证同scope/project：一边enabled或有applied/unknown时，另一边不能enabled。已在迁移前打开且预编译旧SQL的连接也受保护，不只靠新TypeScript代码。不同Project不互锁。

schema3缺新表、缺/篡改互斥trigger或缺旧规则表均拒绝，不自愈。schema2出现部分新结构也拒绝并回滚安装。旧schema2程序**新开库会拒绝schema3**；将来采用须协调版本和备份，不能用旧binary回开已升级库。当前只在独立测试库迁移，没有触碰旧运行实例。

策略双CAS绑定字段/规则revision和actor/stream/epoch；已有after不能被配置重置。暂停保持after及pending；即使字段已归档也允许原样停用，不允许借停用改掉待核对规则。pending存在时不允许重新启用或换规则。

## 字段效果与收据

`ProjectCustomFields.applyFieldRuleEvent`是**内部原语，不自行证明权限或原生事实**。调用者须先证明当前写授权、完整成员及事件发生时原成员行、当前状态、field features和完整投影预算；不能直接将客户端指定的trigger/card传入冒称已验证自动化。

- 校验完整expected策略、字段CAS、连续ordinal、事件key/native revision。字段效果、history、收据和策略after同事务；任何类型/冲突/required/投影/容量/history/document CAS错误全部回滚。
- 真正字段变化记为独立 `automation.rules`，source含actor、ruleRevision、native事件key/ordinal/revision和匹配ruleIds；不混淆旧 `automation.values`。未变化/ignored/stale只提交收据及after，不造字段历史。
- 提交后先留下applied并阻止下一事件。调用者当前授权复核通过且字段/策略未漂移才可verified；复核失败可unknown。applied/unknown均不得重派原事件。
- 显式只读ack记录当下field revision/native revision/actor、priorStatus及 `originalAuthorizationCertified:false`，不写字段、不重放、不追认原提交授权。core不提供用户确认/授权入口，这由后续调用方完成。

## 验证和边界

33新增测试；252专项、3802全服务、最终类型检查和Vite构建通过，0失败/跳过。13纯逻辑行为RED、14持久行为RED及额外2边界RED留存。额外RED发现“same-value动作被过早跳过”和“字段归档无法暂停”，均补最小修复。实际独立进程测试涵盖双写者单CAS赢家、receipt建立后/历史和文档已写但未commit时退出回滚，以及commit后立即退出保留pending并拒绝重播。

未重跑真实OAuth或Go，没有原生patch/binary、运行部署或公共产品接线。前89及全部旧冻结/37patch/native clean源码和binary逐hash保全。见[本批最终索引](evidence/r02-project-field-rules-core-final-20261123-artifacts.csv)；包含初次57制品和仅文档计数6→5的末审更正，不修改原冻结。

下一步是当前授权worker/CLI、完整history证明触发时成员行、积压stale/撤权/恢复及真实四scope验证；再公共配置、原生动作、actor治理和其它高级规划。45业务目标仍12 VERIFIED / 1 IN_PROGRESS / 32 TODO，本检查点不签全R02.4或全B。
