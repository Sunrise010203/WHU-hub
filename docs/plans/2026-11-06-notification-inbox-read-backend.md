# Notification Inbox Read Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** 用户已回复“是”批准的本人通知只读切片，先验证最小新增scope，再实现默认关闭的单一列表入口；不含写通知/生产变更。

**Architecture:** Gitea继续为通知和Issue/PR的唯一来源，读取一页后逐项及最终授权复核。OAuth期望scope绑定登录state并精确核验，旧grant不获得新能力。原生门禁失败则不新增产品接口，保留NO_GO。

**Tech Stack:** TypeScript、Fastify、node:test、Gitea28.2.0、实际OAuth、Playwright。

## 边界和验证假设

- 本次批准只覆盖[具体设计](../superpowers/specs/2026-11-06-notification-inbox-read-design.md)的read:notification；不含write:notification/all/admin、通知写入、邮件和新UI。
- 不改实际.env、旧凭据/数据库或生产，不提交/推送；共享未提交工作原样保留。测试输出使用新的外部目录，旧JSON/PNG不可覆盖。
- 原生subject若仅提供URL，只允许核对已配置origin及精确本仓库路径，提取规范编号后自行构建固定原生路径；不跟随或透传URL。若无法可靠映射则NO_GO。
- 用户已要求本会话连续批量执行，使用executing-plans，不创建新聊天或子代理。

## Task 1：快照与原生门禁（COMPLETED）

Files: `scripts/verify-notification-capabilities.ts`、`scripts/verify-collaboration.ts`。

1. 保存本轮源码/文档/历史JSON/PNG指纹和快照；运行`node node_modules/tsx/dist/cli.mjs --test server/*.test.ts`记录基线。
2. 新增`--notifications-gate`，只在其独立全新实例中生成“原四scope＋read:notification”的虚构用户令牌。普通完整联调仍维持旧scope路径。
3. 验证既有scope403/新增readscope200、真实OAuth精确grant、两个用户本人隔离和非本人线程拒绝；不获取写通知权限。
4. 生成21项Issue/PR通知，核对unread/all分页20/1/0、重复读取不改变未读/固定状态、稳定repo/subject映射、归档与撤权/删除历史行为。把schema/声明和实际行为分开记录。
5. 命令`node node_modules/tsx/dist/cli.mjs scripts/verify-collaboration.ts --notifications-gate`；任何关键安全/授权/语义门禁不满足，写明NO_GO，不做产品路由，转交替代设计。

## Task 2：授权兼容（COMPLETED，门禁GO后实施）

Files: `server/gitea.ts`、`server/domain.ts`、`server/app.ts`、新的`server/notifications.test.ts`。

1. 先写失败测试：关闭时原4scope、开启时精确5scope、callback按state保存的期望验证；错误/额外/重复/缺失scope和introspection失败拒绝。
2. 最小扩展exchange的期望参数和Identity中经核验grant；不改变旧默认常量/调用方的原语义。
3. 旧会话原业务继续可用，新能力缺grant只返回重新授权错误；不客户端声明或自动升级会话。

## Task 3：单列表接口（COMPLETED，门禁GO后实施）

Files: `server/notifications.ts`、`server/notification-routes.ts`、`shared/contracts.ts`、`.env.example`、`server/app.ts`及专项测试。

1. 写失败测试覆盖view/page、未知/重复query、GET/HEAD正文、开关/demo、grant、本人/仓库/subject授权、撤权/改名/身份/会话变化、畸形/超限/重复记录、零原生写入与零URL跟随。
2. 实现`GET /api/portal/v1/notifications`，limit20，无总数，只投影经核验字段；坏项/失权整页拒绝，无部分结果。开关默认false。
3. `node node_modules/tsx/dist/cli.mjs --test server/notifications.test.ts`从失败到通过；再全服务/辅助/类型/独立构建。

## Task 4：实际OAuth、回归和交付（COMPLETED：限本切片作者交付，非作者/UI/生产仍待签收）

Files: 通知门户验证器、`docs/backend-notifications.md`、`docs/API.md`、合成示例/本批证据、B台账和A/C交接。

1. 原有四scope完整28组及1006文件Diff不缩减。通知额外验证使用明确开启模块的实际五scope登录；无真实模型/OSV/Verifier/Runner执行。
2. 浏览器输出新目录；如共享任务新增红项，保留并单列，不删用例/放宽断言消红，不替A修改界面。
3. 核对历史指纹和受测源码，文档标明默认关闭、scope授权、旧会话/重新授权、原生限制、错误恢复、A/C待签收；不把本切片当F10/B全部完成。

## 执行记录（2026-11-07）

- 本批基线432/432；首轮专项因模块尚未存在失败，随后新增针对归档PR、repository:null/私有字段检查顺序的失败测试，再最小修复。专项现28/28，全服务460/460，辅助33/33（新增5项纯命名空间验证），类型/独立构建通过。
- 原生探测最初错误假设跨视图/异步worker排序相同及subject总是API路径；按原设计的集合/规范命名空间要求修正探测，失败保留，不弱化产品安全断言。
- 实际归档PR `/pulls`404，补充原生门禁证实当前Issue入口明确提供PR merged布尔数据；统一当前Issue读取，原归档200断言不变。撤权后repository:null先404，不解析已隐藏私有字段；不把502也算成功。
- 早期全新实例`.runtime/phase2-isolated-1793982213083`原生6组及实际门户OAuth6组通过；补充验证后最终新实例`.runtime/phase2-isolated-1793983453999`原生6组、实际门户OAuth8组通过，增加同一原生OAuth client先五scope、关闭后精确四scope、重开后精确五scope的缓存grant兼容。仅门户组验收产品接口，原生计数不替代门户。通知POST不存在，零原生通知写入，无真实模型/Runner执行。
- 独立共享界面初次与最终浏览器各75/75通过，均为demo/mock，不代表通知UI存在；其它任务的Agent新增UI和测试不计为B实现，历史3项失败证据不改写。
- 保留32份既有contract/evidence JSON和额外记录的271张历史PNG；175份选定源文件/配置及完整对应副本用于最后回归。外部资料：`E:/WHU-hub/review-20261106-b-notifications-1159a19b`。
- 原四scope普通完整28顶层组已在`.runtime/phase2-isolated-1793982281056`通过，未缩减1006文件Diff；通知独立6/8子组不叠加进28。完整28组快照后12份源文件变化：B只追加通知兼容验证器，其余11份为共享Agent相关文件；不能宣称全工作区冻结或新增Agent路径已真实联调。补跑当前全服务469/469及独立类型/构建通过，专项28/28；追加9项服务用例来自共享任务，不记作B新增。
- 最终成功/失败日志、源指纹、保全核对及界面结果见[本批证据](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/backend-notifications-20261107.json)。产品仍默认关闭；A/C非作者、UI/生产签收PENDING，逐项复核的请求放大/整页预算需C另行验收。剩余F10/B职责不缩减。
- 最后一次共享界面demo/mock追加回归76/76通过，新增1项属于其它任务；不作为通知UI或最新Agent真实OAuth验收，也不覆盖早期75项报告。
