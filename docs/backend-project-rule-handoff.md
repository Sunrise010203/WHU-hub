# 通用规则执行身份：双当前授权交接

沿[通用规则公共入口](backend-project-field-rule-http.md)和[原生条件负责人动作](backend-project-rule-native-actions.md)扩展，不新增 tick/replay、凭据托管或管理员隐式接管。不改 A UI，不启动常驻 worker；本地候选，不 push/合 main/部署/替换旧实例。

## 前提与状态机

独立严格默认关闭 `WEB_PROJECTS_FIELD_RULE_HANDOFF_ENABLED=false`，开启依赖 FIELD_RULES。HTTP 还需 FIELD_RULES_CONFIG、原私有独立字段/事件库；所有 mutation 需要 WEB_WRITE 和原同源 CSRF。使用原四 OAuth scope，不增加管理 scope。

旧执行者必须先显式停用策略，解决新旧引擎全部 applied/UNKNOWN；旧固定引擎不能仍启用。随后以当前写权限及精确目标 `{id,login}`、策略/字段双 CAS 发出 offer。通过原生用户查询核对目标稳定 ID 与精确 login，不传 token。一个 Project 最多一个 offered，期间策略冻结，但人工字段写仍可进行，因此接受仍须新字段 CAS。

`offered → cancelled|accepted`，终态永久保留，不允许删除或重新打开。取消只限精确原身份，策略保持停用。取消及状态读取允许关闭 Project/归档仓库，但仍要求当前仓库与 Projects 写权限。状态仅明确原执行者/目标可读，不提供全员列表，不因 owner/admin 权限放开其它身份。

接受必须由指定目标以自身当前凭据、稳定 ID 和精确 login 显式确认，并另行明确 `skipBacklog:true`。目标要求开放 Project、当前仓库与 Projects 写权限、原完整投影/字段功能门禁。完整规则必须仍有效，不静默丢归档字段或原生动作。目标自己的事件 stream 完整追平两轮，再读最终新 head；native epoch 必须与原策略一致，完整事实重放与当前原生成员/Issue/Project 匹配。最后再验原生可写上下文、当前会话、完整 manifest head 与字段/交接 CAS。

接受同库事务原子记录精确 sourcePolicy/targetPolicy，并更换 actor/stream/after；规则不变、策略 revision+1、**仍 disabled**。新 after 是目标自身已追平的 head，不复用旧 actor ordinal，不自动重放旧积压；如需开始执行，目标另行正常 configure。旧 stream、字段历史及全部执行收据不改，不追认原执行授权，resolution 始终 `originalAuthorizationCertified:false`。

原生授权与两个 SQLite 库之间不是分布式事务。最后观察之后仍有并发窗口，不承诺无限期实时或跨系统原子授权。

## 公共 HTTP

根路径：`/api/portal/v1/repos/:id/projects/:projectId/field-rules`。

| 方法 | 后缀 | 严格 JSON |
|---|---|---|
| POST | `/handoffs/offer` | `revision,fieldRevision,actorId,confirm:true,to:{id,login}` |
| GET/HEAD | `/handoffs/:handoffId` | 无 body/query |
| POST | `/handoffs/:handoffId/cancel` | `revision,fieldRevision,actorId,confirm:true` |
| POST | `/handoffs/:handoffId/accept` | `revision,fieldRevision,actorId,confirm:true,skipBacklog:true` |

offer 的 revision 是策略版本；cancel/accept 的 revision 是交接记录版本（offered 为 1）。全部限制 32KiB 严格 UTF-8 JSON、拒绝重复键、未知键和凭据；actorId 必须等于当前登录者。返回共享 `ProjectRuleHandoffStatus`：`actorId,handoff,currentFieldRevision,workerManagedExternally:true`。GET/HEAD 不消费事件或派发效果。

目标接受走独立指定身份检查；普通规则 status/configure/acknowledge/tick 的 actor/stream 绑定没有放松。接受后旧 actor 仍可在当前有写权限时读相关交接审计，但不能再管理或执行新绑定。

保存后会话变化、撤权、审计失败或终检变化返回 `409 PROJECT_RULE_HANDOFF_UNCERTAIN`，表示**可能已经保存**。请重新读取该交接 ID；不得用重试、删除记录、修改字段库或重建库来模拟回滚。其它源事实/CAS 冲突是 409；开关未开放为 503，原认证与权限错误保留。

## 外部操作员 CLI

复用 `scripts/project-field-rule-worker.ts` 的原私有持久路径、环境指定 actor 和外部原四 scope token，不新建执行程序：

- `--handoff-status`：stdin `{handoffId}`。
- `--handoff-offer`：与 HTTP offer 相同的 JSON。
- `--handoff-cancel` / `--handoff-accept`：相应 HTTP JSON 增加 `handoffId`。

确认中的 actorId 必须等于环境 actor，凭据再核对当前原生身份。单次操作输出同样状态结构后退出；不启动 worker。不打印 token 或内部错误。保存后终检失败退出码 1，并明确提示可能已保存、读取状态且不自动重试。

## schema5 持久门禁与范围

在原字段安装事务升级 schema1–4→5；保留既有字段/history、原 epoch/head/hash、收据及新旧引擎互斥。新增交接表、同 Project 单 offered 索引及精确 SQL 门禁：升级前已打开且预编译的旧 SQL 也不能修改 offered 策略、无 accepted 精确前后策略证明而换 actor/stream/epoch、删除/replace/迁移作用域绕过绑定，或从旧固定引擎恢复旧 actor 执行。交接终态不可改、删、replace；缺失/篡改/部分安装拒绝启动，不自愈。已升级库不得交给旧 binary 回开。

本项仅是**通用规则双方仍有当前授权时的显式交接**。旧固定引擎身份迁移、原执行者离职后的显式管理员恢复仍待，不因本步标记全 actor 治理、全 R02.4 或全 B 完成。学校 SSO 排除，45 业务目标仍为 12 VERIFIED / 1 IN_PROGRESS / 32 TODO。

验收：52新增/193专项/3947最终全服务及类型/build通过；最终第三独立实例7组原四scope双身份OAuth及全部旧链通过，10次native重启后停止。[验收摘要与失败分类](evidence/2026-11-20-r02.md)、[本批冻结索引](evidence/r02-project-rule-handoff-20261123-artifacts.csv)。
