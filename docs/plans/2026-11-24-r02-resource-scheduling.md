# R02.4 资源日历与约束排程实施清单

> 2026-11-24 P0 本地收口：已真实复现并最小修复其它 SQLite WAL/SHM 消失/重建造成的归档提交后 ENOENT→UNCERTAIN；原历史失败缺内部 trace，不宣称唯一根因。最后候选配置79/相关281/标准全量4403全部通过、类型/build通过，真实原四scope双身份配置10组+旧预览11组及native/portal重启通过。原失败与首修失败保留；详见[P0最终证据]( ../evidence/2026-11-24-p0-scheduling-path-race.md )。用户已授权阶段验收后同步GitHub main，目前待集成验证；不含生产部署/开关。R02.4仍IN_PROGRESS，12 VERIFIED/1 IN_PROGRESS/32 TODO，全B goal active；下方旧时点结论和禁止push描述保留为历史，不替代新授权及当前状态。


按已批准高级 Projects 计划直接执行，单代理，不另开审批。

**Goal:** 补齐资源日历、明确约束与跨 Project 资源平衡排程；本批先验证纯内核，不以内部计算代签产品/API或全 R02.4。

**Architecture:** 使用已有当前授权递归图作为事实源，显式工作量而非猜测旧 elapsed 工期；任务及所有需求资源的日历取交集。相同 Issue key 只占用一次资源，不受显示过滤影响。固定字典序拓扑串行生成可行建议，容量不足的工作日不能被当作假期跳过。保留旧 CPM 和所有原生/门户事实，不写回。

**Tech Stack:** TypeScript、node:test；不新增依赖，不改 Go、HTTP、A UI、实例或数据库。

## 1. 纯内核与行为 RED

- 新增 `shared/project-resource-scheduling.ts`、`server/project-resource-scheduling.ts` 和对应测试。
- 显式 UTC 左闭右开 horizon（最多3660日），周日0至周六6工作周、逐日例外、正整数容量与需求。任务明确工作日量、日历、可选 not-before/start-on/finish-by；原计划开始仍是下限。
- 所有节点必须逐项配置，未知/重复/缺失引用拒绝；闭包 boundary、缺失/冲突副本计划、SCC 仍明确 unavailable。
- 日历交集非工作日可暂停，容量冲突不可拆分任务；FS 零lag，结束为最后工作日次日，不伪造工时、实际历史或最优解。
- 可编译空实现先跑行为测试并保留真实失败；覆盖假期/补班/闰日、共享/多资源、固定开始与deadline、跨Project副本、确定性/不修改输入及边界/预算。

## 2. 实现与验证

- 以有限日历数组及容量阻塞前缀和检查候选，避免候选×工期的平方扫描。200节点/1000边、50日历/100资源、每任务20种需求、累计10000工作日分配上限；超限整体拒绝，无部分建议。
- 验证每项工作日期、全部边、容量及约束，包含随机独立校验；专项、全服务、类型、Vite build。
- 新基线逐hash检查所有旧源、84旧索引及其唯一制品、37patch和native clean commit/binary；旧冻结目录不写。
- 新独立证据目录冻结、本地提交；业务计数不加数。

## 3a. 公共当前授权只读预览（接续实施）

- 新独立默认关闭 `WEB_PROJECTS_RESOURCE_SCHEDULING_ENABLED`，依赖既有递归入口；`POST /api/portal/v1/projects/planning/resource-preview` 正文仅 `{planning,scheduling}`，planning复用旧完整portfolio输入，scheduling为明确临时工作量/日历/容量/约束，不提供边、native身份或权限。
- 32KiB原始字节、严格UTF8/重复JSON键/未知键、Origin/CSRF和原四scope沿旧机制；不需要开启业务写。新源码仅preview服务/routes/tests和真实验证器，共享响应类型；旧递归仅加可选同步observer预算钩子，不改旧响应。
- 完整未筛portfolio、递归图及schedule一起256KiB。完整观察轮内计算并检查预算，最后返回前同步重算；所有新增计算都不引入字段最终同步证明之后的异步权限空窗。不返回部分结果。
- 先可编译HTTP行为RED，再实现；验证零展示命中/多Project同Issue、当前普通reader/归档可读、两轮和末轮实际权限/关系/成员/SQL变化、字节门禁与旧递归保留，真实原四scope双身份OAuth及独立native重启。
- 新批单独基线/日志/冻结，旧冻结不写；专项/全服务/类型/build、逐hash旧85索引及其制品和37patch/native。失败原件保留，不以原先容量夹具在旧门禁失败冒称新组合预算已验证。

## 3b. 预览之后的完整产品接线（仍必须完成）

2026-11-24接续：已完成持久事务内核及[默认关闭公共当前授权接线](2026-11-24-r02-scheduling-config-api.md)，26新增/267相关/4389全服务、类型/build、原四scope双身份新10+旧11组及重启验证通过。配置版本/绑定/当前Projects writer/私有路径/前后完整核对与UNCERTAIN不再列缺失；下一步直接显式版本绑定/CAS日期应用、UNKNOWN与跨Project写回一致性，再其余原目标。以下完整3b原要求仍保留，不因配置API提前签全排程产品。

- 持久配置作为一个明确多Project场景统一保存日历/资源/工作量，不是每Project各复制一份；同Issue仍唯一，不在独立场景之间虚称全局资源预订。
- 独立私有 `PROJECT_SCHEDULING_DB_PATH`，schema1元信息绑定精确Gitea origin，配置不可变revision与head指针同事务CAS。旧schema/字段库/视图库不改；actor和完整目标稳定绑定，无凭据/私有图/结果缓存。最多每anchor100配置、每配置100不可变版本（含归档）。
- 客户端先明确UUID，按该IDcreate/update/archive/restore/get/preview，无隐式覆盖/幂等重播；create提交未知也能按原ID核对，不能因丢响应盲重建。双写单赢家、事务中断/进程重启保全、不可变历史、源/数据库误用拒绝先行为RED。
- 公共独立默认关闭，写需WEB_WRITE、当前actor双确认及全部旧/新目标可靠Projects单元writer；读取需全部目标当前read和三单元。冻结repo stable identity与原scope；字段/目标变化不静默换绑。保存前完整当前预览，保存后再次当前核对/审计，已保存后失败明确UNCERTAIN，不假回滚。GET可修复陈旧任务配置，preview仅当前完整图重算；不缓存结果。
- 明确工作量/资源和日历配置的持久版本、跨Project一致性，以及保存后当前授权重算，不缓存私有结果。
- 独立显式、版本绑定/CAS 的自动排程应用与提交未知治理，真实多身份/OAuth、字段变化和竞争联验；资源日历不是对真实用户可用性/请假的自动推断。
- 原任务3其它约定动作及任务5原目标完整矩阵/联验不省略。45目标12 VERIFIED / 1 IN_PROGRESS / 32 TODO；学校SSO排除，全B active。
