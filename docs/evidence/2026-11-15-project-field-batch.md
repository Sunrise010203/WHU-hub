# Projects多卡片字段批量事务验证回执（2026-11-15）

- 基线1f3a63b（前置无列探测不计数），计划9443817，初始源码77c0cea；最终冻结 **a3ec90ed57257e3e59fab6fd8212556ad400ba42**。
- [契约](../backend-project-field-batch.md) / [计划](../plans/2026-11-15-project-field-batch.md) / [摘要](project-field-batch-20261115/summary.json) / [SHA256](project-field-batch-20261115/SHA256SUMS)。
- 55新专项、617相关、2411/2411全服务、1007/1007 Projects与列、tsc/build、工作台4/4。754冻结源码/3253历史证据逐字保全，根browser原报告恢复。
- 初始真实OAuth7组；覆盖审查后扩展手动迭代、自动循环迭代和多选的实际批量赋值并重新冻结，最终新OAuth7组全部通过。扩展只改新验证脚本，全部其它753源码SHA与77c0cea一致；最终重新跑55/617/2411/1007/类型构建/工作台4。7条旧链在77c0cea下串行通过：fields9、membership7、required7、formulas6、saved7、portfolio6、planning8；机器runs保留各自实际testedSourceCommit，不伪称旧链重跑在最终harness版本。

## 实际业务验证

全新私仓22真实Project成员，普通read不能批量，非admin writer真实Issue/PR（含closed讨论）各自patch一次revision仅+1，实时数值公式正确；日期/手动迭代稳定UUID/循环真实index/多选UUID集合均用门户API建立并实际批量赋值，重启保留。20个当前成员一次成功，21个整拒；末项非法日期/非成员/旧revision/必填清空/公式赋值均不改变较早目标或document revision。真实保存查询实时反映后续批量变化，而非缓存第一次结果。

在实际SQL提交后原生Project读取时将writer降为read，返回409 PROJECT_FIELD_WRITE_UNCERTAIN且仅error；read-only逐卡核对证明两项全部已提交。恢复write后旧revision仍409，不自动重放。另一实际提交后将最后目标移出Project，整批响应同样未知不返回较早值；仍授权的首项证明已提交，移出目标404，恢复原生成员后休眠值按原身份恢复。正确CSRF/Origin、无query/未知keys、退出后的旧CSRF403及刷新匿名401；新flag关闭但旧单卡仍能写，重启后字段值/保存定义/refs保持。新整链24851次原生请求（含登录/授权）全部GET，非单接口预算，无新scope/原生产品写或SQL种业务值。

单元另覆盖两个真实SQLite连接CAS与重启、最后patch失败/candidate异常整批ROLLBACK、并发单卡与批量只一胜、required/默认不自动补值、全部活动类型flag guard、合法小请求但完整未筛候选256KiB超限在事务内回滚、实际与独立刷新actor/token/grant提交前后变化拒绝。无列Issue/PR仅单元fixture覆盖，不冒充真实无列构造或管理验收。

## 保留失败与覆盖审查

初始28项8过20失败：缺方法的assert.throws和缺路由的404预期有8个假阳性，不算授权/回滚已证明。实现后27/28：precommit hook误用endsWith('/issues')，把列issues读也计入，计数8而预期2；改为完整目录精确路径并额外断言PROJECT_MEMBERSHIP_CHANGED及SQL revision未变，28全过，不改产品保护。扩展38全过；再扩展43时39过4个Windows清理hook失败（第二app的SQLite仍开着即rm），调整只清理本测试临时目录前的app关闭注册顺序后43全过。最终增加12个独立dispatch/refreshed actor/token/grant用例，55全过。原日志均保留；真实链覆盖审查补三种实际类型后另冻结并全量重跑，不拿初始未覆盖链冒充。

## 计数与未完成

81→82一个限定业务能力，不按类型/批量数量/API/探测拆计。前置[无列三路线探测](../backend-project-unassigned.md)零新增能力，原生无列管理仍缺。没有原生列/成员/排序批量、跨仓事务、可靠事件/自动初始化/自动分配/燃尽/通用自动化；递归规划/资源日历/可靠依赖写及其它F域仍缺。SQLite原子性不消除原生ABA/最终观察窗口/原子撤权，无整体deadline/生产容量承诺，A/C非作者与生产PENDING。学校SSO排除，仅本地提交不push/main/部署/启用，长期全B目标active。
