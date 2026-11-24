# R02.4 原执行者不可用时的显式管理员恢复 Implementation Plan

> 沿已批准总计划执行，writing-plans / executing-plans；单人串行，不另开审批。

**Goal:** 当前仓库管理员在原执行者不可用时显式冻结自动化并恢复到指定当前授权目标；不伪造旧actor取消、确认或换绑，不丢弃UNKNOWN。

**Architecture:** 独立恢复记录，不复用源签名handoff。先原子暂停并冻结两引擎，保存精确原策略/暂停策略/未决收据/未结束旧交接，再逐项处理明确恢复事实、指定目标独立追平与接受。拒绝静默接管、删改旧终态或自动重放。当前批只做第一步持久内核，caller传入admin不是当前授权证明，不新增公共入口。

**Tech Stack:** 现有TypeScript/node:sqlite/node:test；字段库同事务schema8升级，不新依赖、不改原生。

## 1. 管理员恢复的暂停与保全内核

- 新共享恢复记录：prepared→cancelled；记录稳定admin/target、明确原因、原生观察revision、字段revision、两份精确before/paused策略、全部applied/unknown及offered交接快照。目标必须不同于至少一份源actor。原子暂停enabled策略（只enabled=false、revision+1），原已暂停策略逐字不改，不移动stream/epoch/after。
- prepared期间两引擎策略、收据和旧handoff禁止新增/修改/删除/REPLACE/作用域移动，已有预编译旧schema7写者同受保护。仅本事务精确before→paused UPDATE可用一次；人工字段写仍允许并需新CAS。原生已在途POST不是SQLite可撤销，快照不冒称原生事务锁。
- 发起者显式取消解除冻结，但不还原enabled、不改旧offered/UNKNOWN、不追认原授权或派发。终态永久保存；同Project单prepared。scope、双方策略revision及fieldRevision CAS。非法/缺失/篡改/部分schema拒绝，不自愈；schema1–7保留升级历史。
- 先可编译行为RED再实现；独立进程prepare/cancel单赢家、事务中退出全回滚、commit后退出持久prepared且不重放；字段/history/旧receipt/旧handoff逐字保全。专项/全服务/类型/build和前序索引保全通过后仅签内部内核。

## 2. 当前管理员授权及恢复事实

- 仅实际当前仓库admin，不用普通writer/site标记或客户端声明代替；当前原四scope身份、会话/权限/关闭归档观察与末段同步CAS。独立默认关闭门禁和私有路径。保存后失权/注销/审计失败明确可能保存，不假回滚。
- UNKNOWN按当下完整原生事实另立管理员恢复核对，不冒充原actor ack；保留intent/proof和原状态及originalAuthorizationCertified:false。旧offered被显式supersede关联，不伪造source取消、不删改终态。尚未实现前不允许接受或启用。

## 3. 指定目标当前授权接受及联验

- 精确目标自身完整同epoch历史双轮追平及完整当前投影、功能门禁/可分配性和末段head/权限/字段/恢复CAS；两份原策略语义保留，仍停用、明确skipBacklog，不复用旧凭据或位置。单独启用不重放，旧actor与另一引擎不能绕回。
- 公共HTTP/CLI严格输入/原CSRF/WEB_WRITE/双确认/审计，原接口语义不放宽；全新真实原四scopeOAuth至少当前admin/离职旧actor/目标三身份、真实撤权/UNKNOWN/竞争/重启及全部旧链。只有验证过的部分可签收。

## 范围

不push/合main/部署/替换旧实例/改A UI/开启生产，不重跑Go。学校SSO排除。45目标12 VERIFIED / 1 IN_PROGRESS / 32 TODO；全B active。任务1不是当前授权产品、完整恢复或全actor治理，继续任务2–3和原高级规划。

## 任务1完成检查点

19新增/99专项/最终4031全服务及类型/build通过；初始可编译11失败/1通过行为RED和额外SQL REPLACE换ID真实RED保留。独立进程竞争、三个事务内退出点回滚及commit后退出持久冻结、旧schema7预编译写者和UNKNOWN/旧offered保全已验证。前78索引/7164旧制品、37patch、1096未改旧源及native源码/binary保全。自有夹具错误仅修类型/连接关闭顺序/各自history/真实消费after，旧保护不减。[冻结索引](../evidence/r02-project-automation-recovery-core-20261124-artifacts.csv)、[内部契约](../backend-project-automation-recovery.md)。

直接继续任务2，不重复实现双方当前授权handoff，不将本内核称当前管理员产品接线或完整恢复。
