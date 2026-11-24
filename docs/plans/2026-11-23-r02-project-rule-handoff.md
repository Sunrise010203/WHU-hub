# R02.4 通用规则执行身份双确认交接 Implementation Plan

> 按已批准总计划直接执行；使用 writing-plans / executing-plans，单人串行，不另开方案审批。

**Goal:** 让既有通用规则可在明确的旧/新执行者当前授权下安全交接，保留原事实、未知结果和执行审计，不靠改 actor 或重建库绕过绑定。

**Architecture:** 既有字段 SQLite 增加 schema5 交接记录和旧连接门禁。旧策略先停用并解决 pending；原执行者向明确稳定 ID/精确 login 发出 offer，目标以自身权限接受。接受时新 actor 独立追平同 epoch 原生历史，以新 head 开始、策略仍停用；显式确认不重放旧积压，旧策略和交接前后绑定完整留存。新旧身份的 token 不传递、不存库。

**Tech Stack:** 现有 TypeScript/Fastify/node:sqlite/node:test 和独立原四 scope OAuth 验证；不新增依赖/原生 patch/凭据服务。

## 1. 原子持久内核与 schema5 → 行为 RED / 旧写者测试

- 新 `shared/project-rule-handoff.ts`；字段 owner 内最小增加按 ID 读取/offer/cancel/accept。offer 要旧当前 actor、停用、无新旧引擎 pending/启用冲突和字段/策略 CAS。一个项目最多一个 offered；取消只限原 actor，接受只限目标 ID+精确 login。
- 接受前 sourcePolicy 必须逐字不变，无 pending；新 stream、同 epoch/current head 与新身份由 worker 证明，内部只做严格绑定/CAS。targetPolicy 保留规则、revision+1、enabled:false。原 receipt/history 不改；新字段定义无效须拒绝，不静默删动作。
- 新 `server/project-rule-handoff-schema.ts`：同安装事务升级1–4→5，历史不变；冻结 offered 策略、禁止跳过交接改 actor/stream/epoch，永久保留终态交接。已打开旧连接、固定引擎启用、终态更改/删除与缺失/篡改/部分安装均测试。旧固定引擎不能以旧 actor 从交接后 generic 绑定绕回执行。
- 先编译并保存真实 RED，再实现；独立进程竞争及 commit 前后退出证明整个转移事务/记录/策略回滚或全部保留。

## 2. 当前授权 worker → 原身份不可接管 / 新流完整追平

- 在既有 worker 加独立默认关闭 HANDOFF 门禁及 status/offer/cancel/accept。旧 actor 当前写权限、native 精确目标用户、确认/双 CAS；取消和观察允许关闭/归档。
- 新 actor 接受必须当前开放 Project 的仓库/Projects 写权限，目标精确 ID/login，自身 complete history 两轮追平，不复用旧 ordinal、不重置旧 stream。再次 fresh head/native/权限/字段 CAS 后同步接受，接收仍停用；之后正常显式 configure 启用。不追认旧授权、不派发任何旧效果。
- 覆盖失权、目标更名、跨 actor、scope、epoch/head/字段漂移、pending、暂停和来源 actor 旧 worker/旧连接；不启动服务托管 worker。

## 3. 公共契约/CLI → 同源严格输入与提交后不确定

- 沿既有 field-rules 注册域加交接 status/offer/cancel/accept，32KiB 严格 UTF8/重复键拒绝、CSRF/WEB_WRITE、当前 actor/confirm 和显式 skipBacklog。交接状态仅原执行者/指定目标当前写者可读，不提供全员列表或 owner 静默接管。
- CLI 沿现有私有持久路径/外部原四 scope token，加同样四操作；无新执行入口，错误不泄漏凭据。
- 保存后撤权/会话变化/审计失败返回明确可能保存；不得假回滚/自动重复接受或派发。

## 4. 真实原四 scope 双身份联验与冻结

- 实际旧 actor 停用/发起，新 actor OAuth 状态/接受/显式启用并由其独立 Node worker 处理新事件；新旧 stream/history/receipt 保留，旧身份不能执行或改回。取消、竞争、真实撤权/提交后不确定、关闭归档与 native/app 重启一起证明；原完整链回归。
- 全服务/类型/build、全部旧冻结/37patch/native clean/binary 逐 hash 保全，独立证据冻结后本地提交。不 push/合 main/部署/替换现有实例/改 A UI。

## 保留范围

本批是双当前授权交接，不发明 owner/admin 无旧身份强制接管或 token 托管；旧固定引擎的身份迁移、执行者离职的显式管理员恢复治理仍须后续逐项核对，不能因本步而签全 actor 治理。其它原生动作约定、资源日历/高级规划和原目标联验继续，45目标12 VERIFIED / 1 IN_PROGRESS / 32 TODO、全B active，学校SSO排除。

## 2026-11-24 执行结果

任务1–4本批范围已实现并验证：52新增、193专项、3947最终全服务，类型/build通过，0失败/跳过；最终第三独立实例7组真实双身份原四scope OAuth及全部旧链通过，10次native重启且全部自有进程退出。保留全部行为RED、两轮实机验证器失败及Windows清理夹具失败；未放松产品授权或旧断言。

前75索引/6856制品、37patch、1056未改旧源与native clean源码/binary保全，11项必要旧源修改明确登记。见[验收摘要](../evidence/2026-11-20-r02.md)、[冻结制品索引](../evidence/r02-project-rule-handoff-20261123-artifacts.csv)。不重跑Go、不push/合main/部署；仅此双授权通用规则交接签收，其余保留范围继续。
