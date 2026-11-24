# R02.4 固定自动规则双确认执行身份交接 Implementation Plan

> 沿已批准总计划直接执行；writing-plans / executing-plans，单人串行，不另开审批。

**Goal:** 在双方均有当前授权时原样交接旧固定引擎，不将动态 defaults/迭代归属/负责人转换为静态通用规则。

**Architecture:** 独立 schema6 交接记录保留旧固定策略与精确接收策略，沿既有源发起/目标接受模式。双方引擎必须停用、无未解 pending；新 actor 以自身完整同 epoch stream 的 head 开始，明确跳过积压、仍停用。两个引擎的既有策略分别交接，禁止借另一个引擎绕回旧 actor；不会隐式迁移另一份策略。

**Tech Stack:** 现有 TypeScript、node:sqlite/node:test、原四scope OAuth；不新增依赖或原生补丁，不存凭据。

## 1. 原样交接的持久内核与旧写者保护

- 新共享 `ProjectAutomationHandoff`，字段 owner 增加 read/offer/cancel/accept；单 Project 单 offered、精确 source/target、策略/字段 CAS，保存完整前后策略。source-only cancel；target-only accept；终态不可更改，事务原子更新身份/stream/after。
- schema6 安装独立表/索引/trigger；旧 schema5 已打开且预编译的固定策略 UPDATE/UPSERT/DELETE/REPLACE/作用域移动均不能绕过 offered 冻结或身份交接，不能伪造/重开/删除终态。缺/篡改/部分安装拒绝，不自愈。旧 schema1–5 同事务升级保留全部字段/history/receipt。
- defaults/iterations/assignee 原样不变；接受时迭代字段仍需存在、活动且类型正确。人工字段修改要求新 CAS，不冻结默认值，后续按真实触发日和当时默认值执行。源/目标不能以普通 configure 换绑。
- generic enable 在固定交接后必须与当前固定 actor 一致，沿用 schema5 的反向保护；如两引擎均有策略，须各自明确交接使身份一致后再启用其一，不悄悄更新另一策略或放宽互斥。
- 先可编译行为 RED，再实现；独立进程 accept/cancel 单赢家，事务内退出全回滚、commit后退出持久且不重放。专项和旧 schema/交接保护回归通过后只签内核，不签产品接线。

## 2. 当前授权 worker 与配置入口

- 在固定引擎沿既有 session 增加独立默认关闭 handoff gate 和四操作。旧身份当前写权限发起/取消，目标精确 ID/login、当前完整功能门禁与独立双轮追平历史/当前投影、末段权限/head/字段复核后接受。原普通 actor 绑定不变，不启动常驻 worker。
- 原公共 automation 域与操作员 CLI 提供同样严格确认/32KiB字节JSON/CSRF/WEB_WRITE/CAS；状态仅双方当前写者。保存后失权/注销/审计失败明确可能保存，不重试或假回滚。

## 3. 真实双身份联验、原链回归与冻结

- 全新原四scope OAuth 实际双方交接、取消/竞态/撤权/UNKNOWN拒绝、积压跳过和仍暂停、显式启用后新成员动态 defaults/事件日迭代与原生负责人保持原行为。证明两引擎不能绕回旧身份；旧stream/history/receipt保留，native/app重启重新OAuth与独立进程恢复。
- 类型/build、全服务及全部旧链；前76索引/所有旧制品、37patch/native clean源码/binary逐hash保全，本批独立证据冻结、本地提交。未做的阶段不冒称已完成。

## 范围不变

不 push/合main/部署/替换旧实例/开启生产/改A UI、不重跑Go。此批仍是双方当前授权交接，不代签离职旧actor无授权时的显式管理员恢复、其它原生动作、资源日历/高级规划或全R02.4。45目标12 VERIFIED / 1 IN_PROGRESS / 32 TODO，全B active，学校SSO排除。

## 2026-11-24 任务1内核检查点

任务1已实现16个新增持久测试与98个相关回归，最终3963全服务、类型/build通过；初始可编译8失败/2通过RED、额外SQL typed-defaults/stream RED和自有测试类型失败均保留。固定策略语义原样交接，保留真实verified收据/完整历史、动态默认值/手动和循环事件日迭代，双方引擎无pending后才交接，仍停用接受；schema6旧预编译写者/终态/部分安装保护与独立进程竞争及commit前后退出均已验证。前76索引/6997旧制品、37patch、1071未改旧源与native clean源码/binary保全。[内核契约与未接线边界](../backend-project-automation-handoff.md)。

**直接继续任务2**：独立默认关闭当前授权worker和公共HTTP/CLI，目标自身完整同epoch历史/当前投影和末段权限/head/字段证明；再任务3全新原四scope双身份真实联验和旧链。不要把内核caller断言当作当前授权证明；普通actor绑定、原生动作和互斥不放宽。全B仍active，业务计数不变。

## 任务2–3完成：当前授权接线、原要求复核与真实联验

当前已接默认关闭固定handoff worker及HTTP/CLI，通用规则复用的完整事实对照提取为同一个纯比较函数，原字段/成员/Issue比较没有减少。新增原要求行为RED发现schema6仅阻止旧actor经另一引擎启用，不能阻止新fixed actor在另一份策略仍旧绑定时启用；新增schema7四条精确SQL门禁、旧schema6预编译写者与缺失/篡改/部分安装测试修复，保留已冻结schema6及失败历史。不得以“旧actor已挡住”代替计划要求的“两份策略分别明确交接一致后才启用”。

任务2–3已验证：49新增/313专项/最终4012全服务及类型/build通过，0失败/跳过。两轮全新原四scope双身份OAuth分别8/9组，最终9组包含真实独立进程commit后POST前退出及未解applied拒绝交接；动态默认5→9、事件日迭代、原生负责人、双引擎各自交接、真实撤权/uncertain和重启恢复通过。每轮全部旧链同轮通过，各11次native重启并全部退出；5190/4990–4996空闲。失败原件保留，前77索引/7045制品、37patch、1064未改旧源与native源码/binary保全。[冻结索引](../evidence/r02-project-automation-handoff-http-20261124-artifacts.csv)、[公共入口与范围](../backend-project-automation-handoff.md)。

下一批直接继续原执行者无当前授权时的明确管理员恢复，不用双方当前授权交接代签离职恢复；其余原生动作/资源日历/高级规划和原目标联验继续，全B active、业务计数不变，仅本地提交。
