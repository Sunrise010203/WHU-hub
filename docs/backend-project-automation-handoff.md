# 固定自动规则：双当前授权执行身份交接

当前已接固定引擎 worker、公共 HTTP 和外部操作员 CLI；不启动常驻 worker、不托管凭据、不改 A UI，不 push/合main/部署。双方必须仍有当前授权；离职原 actor 无授权时的管理员恢复不由本功能代签。

## 当前授权与默认关闭门禁

`WEB_PROJECTS_AUTOMATION_HANDOFF_ENABLED=false` 严格默认关闭，开启依赖 AUTOMATION；公共入口另需 AUTOMATION_CONFIG、原私有独立字段/事件库，mutation 需 WEB_WRITE 和原同源 CSRF。原四 OAuth scope 不变，普通 status/configure/acknowledge/tick 的 actor/stream 绑定不放宽。

原执行者必须先停用、解决两引擎全部 applied/UNKNOWN，再向原生核实的稳定 ID/精确 login 发 offer。status 仅明确双方当前仓库/Projects writer 可读；cancel 仅原身份，关闭/归档仍可 status/cancel，不消费 feed。没有公开交接列表或 owner/admin 静默接管。

目标必须明确确认接受并另行确认 `skipBacklog:true`。接受重新验证目标当前完整权限、精确身份、defaults/手动迭代/循环迭代及其它完整字段门禁、当前 assignee 可分配性；以自己的 stream 双轮完整追平同 epoch manifest/history，重放结果须与当前完整 Project/成员/Issue 匹配。完整字段投影、最后新 head、原生权限/会话和同步字段/策略/交接 CAS 贯通后才能原子转移；目标仍 disabled，需另行显式 configure 启用，不处理旧积压。

## 公共 HTTP

根路径 `/api/portal/v1/repos/:id/projects/:projectId/automation`：

| 方法 | 后缀 | 严格 JSON |
|---|---|---|
| POST | `/handoffs/offer` | `revision,fieldRevision,actorId,confirm:true,to:{id,login}` |
| GET/HEAD | `/handoffs/:handoffId` | 无 body/query |
| POST | `/handoffs/:handoffId/cancel` | `revision,fieldRevision,actorId,confirm:true` |
| POST | `/handoffs/:handoffId/accept` | `revision,fieldRevision,actorId,confirm:true,skipBacklog:true` |

offer revision 是固定策略版本；cancel/accept revision 是交接版本（offered=1）。32KiB 原始字节上限、严格 UTF-8/JSON、重复键/未知键/凭据拒绝，当前 actorId 必须匹配本人。旧固定 configure/acknowledge 仍为原4KiB上限。返回共享 `ProjectAutomationHandoffStatus`：actorId、handoff、currentFieldRevision、workerManagedExternally:true。

提交后撤权、注销、审计失败或终检冲突返回 `409 PROJECT_AUTOMATION_HANDOFF_UNCERTAIN`，明确可能已保存；双方恢复当前授权后读取交接 ID 核对，不假回滚、自动重试或派发。当前事实/版本或持久冻结冲突为409；默认关闭为503，原认证/权限失败码保留。

## 外部操作员 CLI

复用 `scripts/project-automation-worker.ts` 的原外部原四scope token 与 actor 环境配置；新增 `--handoff-status|--handoff-offer|--handoff-cancel|--handoff-accept`。status stdin 仅 `{handoffId}`；mutation 与 HTTP 同形，cancel/accept 另加 handoffId。严格32KiB字节输入、双确认/当前actor、绝对私有独立路径，拒绝静态根、junction/别名与数据库复用。原 configure/acknowledge 输入格式不改变。

操作完成即退出，不启动 tick。提交后终检失权退出1并明确 may already be saved；读取状态，不重试。stdout/stderr 不打印凭据或原生私有错误。

## schema7 补充双引擎身份一致门禁

schema6 保留不改；字段安装事务增加 schema7 四条精确门禁，保护已经打开的旧 schema6 INSERT/UPDATE。任一引擎发生接受交接后，若两份既存策略 actor 不一致，**两引擎均不能启用**。必须分别明确交接到同一 actor，才可再单独启用其一；不隐式改另一份策略，不放宽原启用/pending互斥。缺失/篡改/部分安装拒绝，不自愈；旧历史/收据及交接终态不变，已升级库不得交旧 binary 回开。

这一检查来自新增行为 RED：此前 schema6 阻止旧 actor 借另一引擎启用，但未阻止新 fixed actor 在另一策略仍绑定旧 actor 时启用，与计划中“双份策略分别明确交接后再启用”不符。现通过 schema7 显式升级修正，而不是修改已冻结 schema6 或删掉原要求。

原生授权、事件库和字段库不是分布式原子事务；最后观察后仍有并发窗口。接收只签当次观察及持久转移，不追认原授权或承诺无限期实时权限。

## 当前公共接线验证

49新增/313专项/最终4012全服务及类型/build通过，最终新实例9组原四scope双身份OAuth及全部旧链通过，11次native重启并停止。保留第一8组中间结果与全部RED/自有夹具失败；前77索引/7045旧制品、37patch、1064未改旧源和native源码/binary保全。[公共接线冻结索引](evidence/r02-project-automation-handoff-http-20261124-artifacts.csv)、[唯一摘要](evidence/2026-11-20-r02.md)。这只签双方当前授权交接，不签无旧身份管理员恢复、全actor治理、全R02.4或全B；仅本地提交。

## 此前内核检查点（下方保留原验收范围）

此批只完成字段库内部交接与旧写者保护；**尚无当前授权 worker/HTTP/CLI 交接入口，未重跑真实 OAuth**。不得直接调用内部方法绕过原 actor 绑定。后续按[执行计划](plans/2026-11-24-r02-project-automation-handoff.md)接线；通用引擎的[既有交接入口](backend-project-rule-handoff.md)不变。

## 内部状态与保留语义

- 固定策略必须先停用，两引擎都无 applied/UNKNOWN，通用引擎不能启用。当前原 actor 向精确 `{id,login}` 发起；单 Project 一个 offered，保存完整 sourcePolicy、字段 revision 和原生观察 revision。
- `offered → cancelled|accepted`。仅精确原身份可取消，仅指定目标可接受；策略/交接/字段 CAS 和 sourcePolicy 原文均须匹配。终态永久保存。人工字段写不冻结，因此接受需最新字段 CAS。
- 接受的 caller 仍须在后续 worker 中证明目标当前授权、自己的完整同 epoch stream 和当前 head；内部不把传入 binding 当作权限证明。原子写入 targetPolicy 与 accepted 审计：revision+1、新 actor/stream/head、**仍 disabled**、明确跳过旧积压、`originalAuthorizationCertified:false`。
- 原样保留 `defaults`、`iterations` 顺序/ID、`assignee`。不捕获当前默认值作为静态动作，不用接受当天替代事件 UTC 日。接受时迭代字段仍须存在、活动且为手动/循环迭代；无效规则整拒，不删除它。执行仍由原 `automaticProjectFieldPatch` 按真正触发日和当时字段定义计算，人工值/显式清空保护不变。
- 原 stream、字段与完整 history/receipt 不变。UNKNOWN 必须先按原路径只读核对，不能通过交接丢弃/重放。普通 configure 仍不能换 actor/stream/epoch。

## schema6 与双引擎边界

字段安装事务升级 schema1–5→6；保留原历史和 schema3–5 保护。新增固定引擎交接表、单 offered 索引及精确 trigger。升级前已打开、预编译的 schema5 写者也不能修改 offered 固定策略、无精确 accepted 前后证明换绑、DELETE/REPLACE/作用域移动绕过绑定或改删/重开终态。接收必须保持 typed defaults、原迭代/负责人、同 epoch 与合法新 stream/head。缺失、篡改或部分安装拒绝启动，不自愈。

通用引擎在固定交接后不能以旧 actor 启用；schema5 反方向保护仍保留。两引擎均有既存策略时，不自动改变另一策略：双方须各自显式交接到相同 actor，之后再单独启用其中之一。身份不一致时保持停用，双引擎启用/pending 互斥不放宽。

## 本批验证与未签收范围

16新增内核测试、98相关持久/旧升级/原交接回归通过；包括独立进程接受/取消单赢家、事务内两退出窗口全回滚、commit 后退出持久且再次接受拒绝。初始可编译8失败/2通过行为 RED 和额外 SQL typed-defaults/stream 真实 RED 保留；测试字面量 widening 的类型失败只修类型标注，不改编译目标。

最终3963全服务及类型/build通过，前76索引/6997旧制品、37patch、1071未改旧源与native clean源码/binary保全；见[唯一摘要](evidence/2026-11-20-r02.md)、[本批内核冻结索引](evidence/r02-project-automation-handoff-core-20261124-artifacts.csv)。这不是公共产品/真实当前授权联验、全身份治理、全 R02.4 或全 B 签收；后续 worker/HTTP/CLI/双身份实机仍待。不 push/合main/部署/替换旧实例/开启生产/改 A UI，不改原生或重跑 Go；学校 SSO 排除，45目标12 VERIFIED / 1 IN_PROGRESS / 32 TODO。
