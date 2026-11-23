# 通用事件字段规则：当前授权worker与CLI

本批接续[内部原子内核](backend-project-field-rules-core.md)。它只执行门户有类型字段动作，不派发原生业务POST，不新增公共HTTP配置或A界面；旧默认/迭代/负责人引擎保留，不能同时启用。

## 执行与事件时证明

- 独立 `WEB_PROJECTS_FIELD_RULES_ENABLED=false`，开启需READ/VIEW/VIEW_LOGIC/CUSTOM_FIELDS/MEMBERSHIP。复用旧同一授权session：原凭据/actor/grants/origin、仓库稳定身份、三单元及当前Projects/仓库写权限。
- 首次启用完整追平旧feed上界并再次打开当前上界，使用manifest认证history；以追平位置作为起点，不回填安装/启用前成员或已closed快照。暂停保留旧位置，恢复有意处理积压；配置和字段revision双CAS。已有未知结果不能靠启用或换引擎重放。
- 每tick重新完整追平、重放baseline和连续事件的真实before/after，捕获该ordinal时成员行。Issue/PR在触发后才加入不能追认旧事件，移出重加原行失效。后续closed/reopened/merged状态变化（包括ABA）使旧状态触发stale；无关估算/负责人变化不伪装成状态触发。成员加入规则不强制卡片仍保持加入时的open/closed。
- 只从真实updated导出closed/reopened及已知PR未merged→merged；baseline、imported/created已closed和首次获知导入PR已merged不算转换。一次原生更新可同时closed+merged，两种规则在同一前状态求值并进行跨触发冲突检查。原生未合并PR自动更新的merged_unix不当合并时间比较，原始事实不丢。
- 完整最终Project定义、成员行/排序/存储列、Issue稳定身份及closed与guarded membership对照。全部未筛投影及当前字段feature gates、公式/required和完整预算不能由动作目标或筛选绕过。计算后再读新feed上界；head变动拒绝，最后当前写核对后同步history版本和字段CAS，才进入同库事务。
- 写后继续当前head/成员/权限及字段/策略核对，通过才verified；失败留UNKNOWN。没有分布式或授权原子保证，最后观察窗口仍存在，不能认证提交瞬间绝对授权或生产容量。

## 独立操作员CLI

命令 `node --import tsx scripts/project-field-rule-worker.ts`，无参数运行非重叠串行轮询。失权/写前失败只报告failed，不改变规则位置；applied/unknown停止派发，必须显式核对。SIGINT/SIGTERM停止下一轮。它不由GET、门户启动或旧CLI隐式启动。

环境明确指定 `GITEA_URL`、`PROJECT_FIELD_RULE_REPOSITORY_ID`、`PROJECT_FIELD_RULE_PROJECT_ID`、`PROJECT_FIELD_RULE_ACTOR_ID`、外部注入的 `PROJECT_FIELD_RULE_TOKEN` 和原四scope字符串 `PROJECT_FIELD_RULE_SCOPES`。当前user必须与actor相同；身份或凭据不能随刷新替换。token不保存到策略/收据/输出，错误输出为通用消息。

`PROJECT_EVENT_DB_PATH` / `PROJECT_FIELDS_DB_PATH`需明确绝对、持久、不同的私有路径；实际symlink/junction和已有祖先解析后拒绝public/dist及其它已配置DB路径别名。操作员仍负责不把任意其它私有目录交给额外静态服务。

- `--configure`：stdin严格JSON（最多32KiB），仅 `revision,fieldRevision,rules,enabled,confirm:true`。所有typed规则复用内核校验；返回revision/enabled。
- `--status`：当前授权读取policy/pending/currentFieldRevision，不推进feed、不写字段。
- `--acknowledge`：stdin仅 `eventKey,fieldRevision,ruleRevision,confirm:true`。当前完整只读核对后记录ack，不重派原效果、不追认原授权。允许已暂停、关闭Project或归档仓库的现写者核对，不需要先重新启用规则。仅恢复规则/收据，不写原生业务事实。

学校SSO不在范围；公共配置、原生动作规则、actor迁移治理和其它高级规划尚须后续验收。本文件的规则语义不代签全R02.4或全B。

## 本批验证范围

30新增测试覆盖事件时成员、before连续链、close/reopen ABA、真实merged语义和同次多触发冲突，worker覆盖当前权限/凭据、完整投影feature gates、最终head及字段CAS、撤权/UNKNOWN/暂停/只读确认、CLI拒绝与私有路径。可编译行为RED为事件9、worker14、多触发1，末审追加暂停关闭/归档1；原始日志和失败实现保留。

两个独立原四scope新实例各6组通用字段规则通过；第一实例为暂停边界修复前中间结果，最终第二实例还真实验证关闭/归档后的停用及只读ack，instrumented进程内worker原生业务写为0。两实例均回归原公共燃尽6、内核燃尽5、字段history3、原配置HTTP7、负责人10、固定字段6、consumer4和原生feed10成功页全部严格解码，各7次native重启，全部进程/嵌套app退出。原生事实由实际API/浏览器/Git夹具生成，没有直接写库造业务或消费位置；字段定义通过原store API建立。

282专项、3832全服务、类型/build通过，0失败/skip；本批[冻结索引](evidence/r02-project-field-rules-worker-20261123-artifacts.csv)记录最终结果。旧63及前89/全部更早冻结、37patch/native源码/binary逐hash保全；不重跑Go，不修改旧Windows失败历史。本批仅本地开发/验收，不push/合main/部署/替换旧实例/A UI，45业务目标保持12 VERIFIED / 1 IN_PROGRESS / 32 TODO。
