# R02.4 通用触发下的原生条件负责人动作

按已批准总计划继续，executing-plans，单人串行。目标是把既有原生空集合条件分配接入通用规则，而不是再造字段接口或拿单测代签自动执行。学校 SSO 排除；仅本地，不 push/合 main/部署/替换旧实例/改 A UI。

1. 规则增加显式 `assignee:{id,login}` 原生动作，支持原 member-added/closed/reopened/known merged 触发，可单独使用或与字段动作同一规则。最多20规则/20总动作；同次多规则/多触发的不同负责人冲突整拒，相同意图去重，不按顺序覆盖。保留人工负责人，只复用0037空集合条件端点，不宣称通用任意原生写已完成。
2. 字段/策略/receipt/精确原生 intent 同 SQLite 事务；原生单派发在 commit 后，只允许本次新收据调用。native-only 也须 durable applied，UNKNOWN/applied/重启/暂停不能自动再派发。完整前后 feed，只有本次条件分配对应的精确 assignee 事实变化可通过；其它并发事件留下 UNKNOWN。
3. schema4 保护旧已打开连接：原 schema3规则/历史/位置不变，新增原生 receipt INSERT/UPDATE 门禁；旧 worker 不能无 proof 确认 verified，也不能不观察负责人就 ack。缺表/trigger 拒绝，不自愈；已有历史 epoch/head/hash 保全。
4. 独立默认关闭 `WEB_PROJECTS_FIELD_RULE_NATIVE_ACTIONS_ENABLED`，依赖 FIELD_RULES；公共配置和 CLI 沿原入口消费。flag-off 不静默忽略已有原生动作；暂停和当前只读确认不要求重新启用动作。PR 用实际 Issue/Pull 类型核对，确认保留原 intent/proof 和原授权未认证标记。
5. 先保存可编译行为 RED，再纯逻辑/持久化/worker及旧 schema 回归；双独立进程竞争/commit前后退出、丢响应/撤权/暂停意图、人工竞争和当前只读确认。真实四 scope 新实例经 HTTP 配置和独立 worker 执行实际 Issue/PR 触发，原链回归；全服务/类型/build、旧冻结/37patch/native/binary 逐 hash 保全后本地提交。

执行身份迁移治理、其它原生动作约定、资源日历/高级规划和最终原目标联验继续保留。45目标仍12 VERIFIED / 1 IN_PROGRESS / 32 TODO，不能用此检查点签全 R02.4/全 B。

## 本批执行回执

1–5 已在本地候选接线和验证；不等于全 R02.4 或 B。44新增（纯规则5/持久12/worker19/history5/HTTP3），158专项、最终3895全服务及类型/build通过；保存全部RED及中间失败原件。第二全量与实机链并行时旧表单子进程门禁1失败，独立16和第三全量3895通过，未改旧源或放宽限制。

全新原四scope OAuth `.runtime/phase2-isolated-1795430871390/` 9组通过，原完整链同轮回归；9次native重启并退出，6端口空闲。精确范围由专项报告和分类回执限定，主wrapper旧COMPLETE_INTEGRATION不是全B。原生源码/37patch/binary及全部旧冻结保全、无Go重跑；下一项仍为actor迁移治理/其它原生动作与高级规划，45业务计数不变。
