# 通用事件规则：原生空集合条件负责人动作

接续[字段 worker](backend-project-field-rule-worker.md)和[公共配置](backend-project-field-rule-http.md)，仅扩展现有规则动作，不新建 tick/replay 接口、不启动后台 worker、不改 A UI。学校 SSO 排除；本地候选，不 push/合 main/部署/替换旧实例。

## 配置与门禁

规则可增加显式 `assignee:{id,login}`，严格要求正整数稳定 ID 和精确登录名，不接受 token、脚本或其它键。`actions:[]` 只在同时声明负责人时合法。原 `member-added|closed|reopened|merged` 及 `any|issue|pull` 语义保留；merged 必须是真实已知 PR 转换。

最多 20 规则/20 总动作，负责人算一个动作。同次多规则/closed+merged 同前状态计算：相同负责人意图合并一次，不同 ID 或精确 login 冲突整包拒绝，包括混合字段效果。不按数组顺序覆盖。

独立严格默认关闭 `WEB_PROJECTS_FIELD_RULE_NATIVE_ACTIONS_ENABLED=false`，开启依赖 FIELD_RULES。启用原生规则或执行其事件时必须开放；关闭不能静默跳过尚未匹配的原生规则。暂停和当前只读确认不要求重新开放动作，即使 Project 关闭/仓库归档，也不能要求先恢复执行。

公共 HTTP 和独立 CLI 沿原配置/status/acknowledge 入口，不更换 actor 或凭据。HTTP 配置只持久保存策略，实际触发由外部串行 worker 消费，GET 不消费事件或写业务。旧固定规则引擎的同项目互斥保留。

## 持久意图与单派发

匹配后先读取当前可分配用户，按完整 ID/login 核对；目标 Issue/PR 实际身份、原始成员行、完整事实链、字段/策略双 CAS 和最终当前写权限均按原 worker 契约证明。目标专属 guarded membership 产生精确七字段 intent：`expected_revision,member_id,target_id,assignee_id,assignee_login,number,kind`。

意图、字段效果、字段原因历史、applied 收据和规则 after 在同 SQLite 事务提交。native-only 不制造字段 revision/history，但仍必须写 durable applied。只有本次新收据允许在 commit 后派发一次；派发前再次核对 feed、成员、权限、完整原策略/字段 revision 和待处理收据。

仅复用[0037 原生条件端点](backend-project-assignee-conditional.md)：负责人集合为空才填指定用户，人工已有单人或多人都不覆盖。原生与门户不是分布式事务。超时、丢响应、撤权、暂停、进程退出或其它变化保留 applied/UNKNOWN；重启、恢复权限或重新开启开关均不得自动重派。

严格响应 capability/header/字节 JSON/身份与原生上下文解码后保留 assignmentResult；再次读取实际 Issue（含真实 PR 标识）和完整负责人集合，核对成员仍在。完整 feed 原历史前缀必须不变：applied=true 只能新增一个本次目标的 issue.updated，且只能从空集合变为响应证明的负责人集合；其它字段、其它实体、额外事件、ABA、缺少事件均 UNKNOWN。applied=false 必须原 head 无变动且原当前集合等于响应证明。未合并 PR 的原生 merged_unix 零时间转换沿既有约定排除比较，已合并时间不得忽略。

最后当前成员/权限及同步 history head 和 SQL 策略/字段核对通过才 verified。UNKNOWN 保留已取得的原生 proof，不能用它追认提交时绝对权限。最后观察后仍有并发窗口，不宣称分布式授权原子性。

## schema4 与显式只读确认

在字段库原安装事务内从 schema1/2/3 升级到 4，保留既有字段与全部 history epoch/head/hash。新增精确 INSERT/UPDATE 原生收据门禁保护升级前已打开、已预编译的旧 schema3 SQL：不能丢 intent、丢已保存 proof、无原生结果就 verified，或不观察负责人就 acknowledged。缺失/篡改门禁拒绝启动，不自愈；部分安装回滚，不重建历史。旧程序新开库应拒绝 schema4，不能用旧 binary 回开已升级库。

当前只读确认必须重新读取原 intent 指向的实际 Issue/PR 和完整负责人集合，记录排序后的 `assigneeIds` 与原成员行的 `memberPresent`。成员已离开也可核对，空集合合法，不把当前位置当原执行结果。保留原 intent/proof，resolution 记录当前 actor、字段/native revision、priorStatus 及 `originalAuthorizationCertified:false`；不写原生、不改字段/历史、不重放。

## 范围

本项只有通用触发下的**空集合条件负责人**，不是所有原生动作。actor 迁移/治理、其它约定原生动作、资源日历/高级规划及原 R02.4 联验仍待；45 业务目标保持 12 VERIFIED / 1 IN_PROGRESS / 32 TODO，不能按测试数或接口数增加业务完成数。

## 本批验证

44新增、158专项及最终3895全服务测试通过，最终0失败/跳过；类型/build通过。全新原四scopeOAuth9组验证实际Issue/PR、公共配置和独立Node worker、人工指派竞争、丢响应、真实撤权、commit后POST前进程退出、flag-off关闭归档成员离开后的只读确认及native/app重启，全部旧链同轮回归。公共HTTP原生业务写0。9次native重启并全部退出，不改原生源码/binary或重跑Go；详见[阶段证据及中间失败说明](evidence/2026-11-20-r02.md)和[冻结索引](evidence/r02-project-rule-native-actions-20261123-artifacts.csv)。
