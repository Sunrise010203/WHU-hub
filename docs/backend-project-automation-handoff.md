# 固定自动规则身份交接：持久内核检查点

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
