# R02.4 原生 Project 事实事件（开发检查点）

本项仍在开发，**已有原生feed及内部持久消费检查点，但产品worker、自动化及燃尽尚未验收**。仅本地独立候选，不部署、不替换旧实例；学校 SSO 排除。

## 事务底座的范围

- 事件与实际成员/Project 写入复用同一原生数据库事务，事件写入失败须使业务事务失败；外层回滚同时撤销事件及序号。
- 数据库分配全局提交有序序号；不依赖内存队列、不用载荷 hash 去重真实的移出再加入。无状态变化的重复调用不产生事件。
- 事件仅包含事实的 before/after，不能当第二份成员库；原生表仍是唯一当前事实源。相同 UTC 秒内以序号排序，UTC 时间不冒称提交时刻。
- 内部读取固定上界分页、整页连续性检查和有界输入；不是已授权 HTTP feed。版本 1 的成员快照保留原始列、真实 unassigned、排序及已知 Issue/PR 身份、closed 和原生 estimate。缺失 Issue 明确 unknown，不能伪造归属或完成历史。
- Project 描述仅保存 SHA256 而非全文；描述修改仍可识别，不因事件大小上限阻断既有大描述的编辑/关闭。单事件 before+after 上限 64KiB，内部页上限 100 条。
- 成员行及下述0034 Issue写点共用既有 Project 公共事务锁。成员载荷附带的 Issue 元数据仍只是实际观察；原始成员行没变时不因元数据变化伪造成员事件。新增 Issue 事件是独立事实，不复制为每个 Project 的成员/状态影子库。
- 不补造安装前历史。0035新增显式内部覆盖起点及不可变基线，但尚无启动接线/授权消费；自动化、燃尽必须等后续协议及真实消费验收。

## 基于原生 651fe3e 的写入路径清单

| 范围 | 实际写点及上游 | 当前接线目标 |
| --- | --- | --- |
| 加入/移出成员 | `models/issues/issue_project.go` 私有 assign；旧网页、Issue/PR 创建及新 membership API 共用 | 事务内 insert/delete 事实；保留原评论 |
| 移列/未分配/排序 | `models/project/mutation.go` SetPosition、Reorder；`issue.go` moveIssuesToAnotherColumn | 每条实际变化行，不记录 no-op |
| 列删除迁移 | `column.go` legacy DeleteColumnByID；`mutation.go` DeleteColumnWithDestination 的目标列/未分配两个分支 | 包括 legacy column=0 与显式未分配的差异 |
| Project 删除 | `issue.go` deleteProjectIssuesByProjectID；`project.go` DeleteProjectByID | 成员 tombstone 必须先于 Project 消失 |
| 仓库 Project 批删 | `project.go` DeleteProjectByRepoID 的 SQLite/Postgres/其它 SQL 分支 | 不能只覆盖单 Project API |
| owner transfer | `services/repository/transfer.go` → DeleteAllProjectIssueByIssueIDsAndProjectIDs | 保留原事务/锁；空集合不扩大删除 |
| Issue/PR 删除 | `services/issue/issue.go` deleteIssueLocked 直接 DeleteBeans(ProjectIssue) | 必须在删除 Issue 之前读取成员身份 |
| 仓库删除/孤儿清理 | 同文件 DeleteIssuesByRepoID / DeleteOrphanedIssues → deleteIssue | 覆盖批处理中的同一实际写点，不独立补写 |
| Project 生命周期 | `project.go` NewProject、UpdateProject、changeProjectStatus、两类删除 | 只记录实际创建/定义变更/状态变更/删除 |
| Issue/PR closed/reopen/merge | `issue_update.go` SetIssueAsClosed、setIssueAsReopen；`services/pull/merge.go` MarkAsMerged | 0034已接线；合并事务仅记录最终closed+merged，不泄漏嵌套中间状态 |
| 通用 Issue / PR 更新 | UpdateIssueCols两分支的状态/估算列；PullRequest UpdateCols / UpdateColsIfNotMerged 的完成列 | 0034已接线；文本CAS冲突整回滚，实际PR身份从库读取；无关元数据不额外串行化 |
| 原生估算 | `models/issues/issue.go` ChangeIssueTimeEstimate → UpdateIssueCols | 0034已接线；门户类型字段估算仍是另一个事务源 |
| 负责人添加/删除 | `models/issues/assignees.go` toggleUserAssignee；services/issue/assignee.go 及创建路径 | 0034已接线；在锁内读实际分配行，不由旧内存列表决定增删 |
| 协作者失权清理 | `services/repository/collaboration.go` → DeleteIssueAssignees | 0034已接线；按仓库限制批量清理，失败连同协作者删除回滚 |
| 用户删除清理 | `services/user/delete.go` → DeleteIssueAssignees | 0034已接线；全部相关Issue逐个实际before/after，事件失败保留用户/分配行 |
| 初始创建/导入 | NewIssueWithIndex、NewPullRequest、InsertIssues、InsertPullRequests；uploader共用后两者 | 0034已接线；`issue.created/imported`只声明本次初始观察；覆盖起点/缺口仍待 |
| Issue/PR及仓库清理 | `services/issue/issue.go` deleteIssue → deleteIssueLocked | 0034新增Issue tombstone；先前成员tombstone仍保留，身份和负责人在级联前读取 |
| 列配置/默认列变化 | `column.go` createDefault、MustDefault fallback、新建/编辑/default/reorder/delete | 0035接入独立列事实；默认列解释变化不冒充成员行更新，Project/仓库级联也记录列tombstone |

## 尚待交付

覆盖的显式安装/启动接线、当前授权和删除授权、原四 scope 有界 feed、规则执行身份和权限、默认补缺/迭代归属/负责人自动分配、有类型字段 CAS 与显式清空语义、停用/撤权/积压恢复、原生提交后未知不盲重试，以及实际事件燃尽。底座与基线的进程测试不是原生 HTTP/worker 的重启签收。原资源日历、约束和自动排程等高级规划要求仍在原计划内。

## 0034 Issue事实扩展（2026-11-23，本地开发检查点）

- 独立候选 `2dcc31ca0828beb3515a01af2a6a260a4447cb09`，承接0033，不新增数据库迁移/API/scope/开关/UI。新增 `issue.created/imported/updated/deleted`，`project_id=0`、实际正数Repo/Issue身份；不是“属于Project 0”。后续消费必须依据真实成员事件/覆盖基线及当前授权投影，不能直接公开全局journal。
- 载荷只保存当前身份、closed/closed_unix、原生estimate、排序去重的负责人ID、`pull_known`、merged/merged_unix。负责人读取不依赖用户join，因此用户消失前后的分配清理可核对。无关正文、标题和用户资料不进入事件。
- 同一Issue嵌套写在最外层记录最终变化；没有变化不发事件。实际移除再添加、关闭再重开不能按载荷hash去重。正文CAS和事件落库失败均撤销业务写入及序号。已承接的全局锁会扩大原生写入串行区，未签生产吞吐或其它数据库容量。
- 导入旧closed/merged只记录**导入时刻的初始观察**，不把原closed/merged时间当成journal发生时间，也不重放导入评论为状态历史。旧 `InsertIssues` 允许PR Issue先存在而尚无PR行，保留这一兼容性并明确 `pull_known:false`；不能据其false merged字段推断“可靠未合并”。
- 单事件64KiB限制继续整事务拒绝，不截断负责人列表或写入部分事件。没有覆盖epoch、安装前基线和缺口证书；不能把本批写点测试推成“安装后所有历史完整”，更不能据当前快照倒推燃尽。
- 5个顶层行为RED后，16个新增顶层测试、两种真实并发各20轮通过；16相关Go包527顶层通过/1195通过事件。6个Windows既有失败保留（4个旧repository失败，新增检查范围内2个migration路径失败在独立0033基线均重现）；1个原有外网migration测试跳过。**不称原生全绿**。门户3614、类型/构建、固定版本fmt/范围Linux lint、34补丁精确重放及clean独立构建通过。
- 原始失败和工具链修复留存于本批[制品索引](evidence/r02-project-issue-events-20261123-artifacts.csv)。不部署、不替换旧实例、不push/合main；未运行原四scope真实HTTP，本批不签自动化、燃尽、R02.4或全B。

## 0035 列事实与内部覆盖基线（2026-11-23，本地开发检查点）

- 独立候选 `70ef63005a85120e2c710b36cdeb86d987c5d595`，承接0034；schema-only迁移367（数据库版本368）仅建覆盖头/基线表，**不在迁移、GET或正常启动中创建基线**。尚无HTTP/feed/新scope/开关或门户消费端。
- `column.created/updated/deleted`记录原生ID、Project/仓库、标题、默认标记、排序、颜色和创建者；模板建列、空Project fallback、旧删除及明确去向删除、Project/仓库级联共用事务锁。嵌套调用只记录最终实际列变化；事件失败撤销列、成员和父Project操作。创建先记录Project，删除先记录成员/列，再记录Project tombstone。
- 唯一完整捕获入口为内部 `services/projects.StartEventCoverage`：持有既有Project公共事务锁，捕获全部原生Project/Column/Membership/Issue事实并锚定当前journal head。基线保存当时观察，不随当前状态变化更新；已有有效基线返回同一epoch，不能因损坏而重建。底层storage函数要求调用者已经在该锁内完成捕获，不是用户入口。
- 格式版本1、随机epoch、起始序号、UTC观察秒、行数及全部有序内容共同绑定SHA256。哈希是存储一致性检查，不是签名或备份恢复。缺行、残留行却缺头、额外头、起点/时间/内容变化及head回退均拒绝。既有cursor必须核对epoch；不隐式重新开始。
- 上限10000基线行、编码后16MiB、每行64KiB；超限整体失败，不截断，不留部分头/行。基线前事件不保证完整；基线后内部固定上界分页仍检查每个序号，缺行返回错误。此基线只覆盖已枚举原生事实，不包含门户SQL字段/自动化配置或安装前历史，不能直接公开全实例数据。
- 新增21顶层测试通过；两个实际并发场景各20轮通过。三个独立测试进程核对epoch/基线持久化、续读及删除日志行后的拒绝；不是产品HTTP/worker恢复验收。17相关Go包549顶层/1240通过事件，仍6项既有Windows失败及1原有外网skip。门户3614、类型/构建、固定版本fmt/范围Linux lint、35补丁精确重放/clean独立构建通过。
- [本批制品索引](evidence/r02-project-event-coverage-20261123-artifacts.csv)保留最初列事件RED、metadata完整性RED及独立重现、SQL hash列映射/迁移nil夹具/容量fixture/旧计数断言和lint失败；没有放宽产品边界。全部旧冻结保全，仅本地，不push/合main/部署/替换旧实例/改A UI，不签R02.4或全B。

## 0036 显式安装与当前授权原生事件 feed（2026-11-23，本地检查点）

- 独立原生 `8a103ab55067132f3b568672dcba87b2477a3b3c` / 0036；操作员只能通过 `gitea admin project-events start --confirm` 显式安装，已有有效覆盖保持 epoch；无 reset，不自动 migrate。正常启动、GET 均不建立基线，沿用0035 schema，不新增 OAuth scope。
- 认证 GET `/repos/{owner}/{repo}/projects/events/reliable`，成功必须同时有 `X-Gitea-Project-Events: guarded-v1`、`Cache-Control: no-store, private`。当前 active actor、仓库/owner、Projects 和 Issue/PR 三单元的可读授权逐次重读，末段重新核验；禁止嵌套事务快照充当当前授权。不授权返回404，坏cursor400，未安装/损坏/缺口409，容量413；middleware提前拒绝没有handler成功证明或事件数据，不承诺其错误cache header。
- 只投影本仓 repository Projects；排除个人/组织Project及其它仓库。归属须由不可变安装基线或覆盖后唯一创建事实证明；删除Project/Issue可返回有据tombstone，未知身份/归属整页拒绝，不能按当前行缺失静默丢弃。首次返回本仓完整基线，后续只允许单个cursor参数，不接受body、未知或重复query。
- AES-GCM随机nonce加密认证cursor绑定actor/repository/epoch；opaque稳定事件和基线key使用域分离HMAC，不向用户公开全局序号/head/hash。使用已有长度至少32字节的SECRET_KEY；轮换将使旧cursor失效且key变化，后续consumer必须阻断，不能盲重播或声称恰好一次。
- 每页最多100条原始journal记录，过滤后可能零事件但尚未追平，必须按 `caught_up` 和 `next_cursor` 继续。积压固定上界，只有追平后的下一读扩到新head。基线10000行/16MiB是内部整拒边界，HTTP字符串二次转义可能更大；未签生产容量。权限终检仍存在最后窗口/ABA，非授权原子事务。
- 新增13顶层测试通过；最初授权脚手架6顶层中5行为失败/1通过，源码和RED留存。18相关Go包592顶层/1359通过事件，仍6既有Windows失败/1原外网skip；门户3614/最终类型/构建、fmt/固定v2.14.0范围Linux lint、Swagger生成/检查/校验通过。旧362 paths和全部旧schemas严格相同，仅增1 route/3 schemas；input/go.mod/go.sum不变。36补丁精确重放tree `2eea06cbbb5d24042717cd7060522f9dd1457858`，独立clean binary，不替换旧实例。
- 全新隔离实例真实原四scope非admin只读OAuth6组通过，10/10成功页核验；实际Issue close/reopen/assignee、PR merge、Project/列/成员/级联与Issue删除、隐藏仓变动、cursor篡改/替换actor/仓库、成员/单元撤权恢复及真实native重启续读/稳定key重放。两个自有实例均退出，5050/4850无监听。runner通用report误标COMPLETE_INTEGRATION，实际仅原生feed，不是门户worker或全量集成签收。
- 首OAuth在3组后因verifier误要求middleware404拥有handler cache header失败；仅修验证器的错误预期，成功响应仍严格no-store，错误无feed数据/成功证明。spec比较曾误用CP936读UTF8，最终显式UTF8严格比较，不允许旧描述变化；历史全部保留。[本批制品索引](evidence/r02-project-event-feed-20261123-artifacts.csv)另行冻结；旧882源、35patch、前批98制品及所有更旧冻结/binary保全。

**剩余**：门户typed decoder、当前授权HTTP消费及持久cursor/恢复尚未接线；默认补缺、迭代归属/负责人自动规则、SQL字段CAS/显式清空和真实停用/撤权/失败/积压恢复仍缺。原生与门户非分布式原子，未知提交不自动重试/补偿；SQL历史、真实事件燃尽、其它完整高级规划和原目标联验继续。R02.4 IN_PROGRESS / NOT_DEPLOYED；45目标12 VERIFIED / 1 IN_PROGRESS / 32 TODO，历史102/main74，全B active。仅本地，无push/合main/部署/实例替换/A UI，学校SSO排除。

## 门户内部持久消费检查点（2026-11-23，承接0036）

- 新增严格byte decoder、`consumeProjectEventPage`和独立SQLite inbox；**仅内部显式调用，未接产品HTTP、应用启动、定时worker或自动规则**。不新增flag、OAuth scope、原生patch/迁移/binary或A UI。原生仍clean `8a103ab`，本批未重跑Go，不覆盖上批6项Windows旧失败/1外网skip。
- decoder同时核对成功证明/no-store、actor/repository、epoch/覆盖时间、首次基线与续读、精确字段/种类/transition/身份、完整基线关联、重复key/字段、UTF8/JSON有界完整输入。成员sorting与原生time_estimate直接从JSON原始整数token保留为signed-int64十进制字符串，拒绝溢出、引号伪装、小数/指数及舍入身份，不经JS浮点回转。Issue/PR未知pull_known保留unknown，不编造历史。
- 当前执行身份、实际token/grants/origin、仓库身份/可见性/归档/权限与全部三单元在读取前后和提交前复核；nativefeed还执行自己的当前授权。只发GET，不派发原生写。单次读取一页，空events不会结束积压；以caught_up为准。403/404/坏cursor/未安装/损坏/epoch变化及任意失败均不推进，不回退首次读/重建基线。HTTP沿用既有adapter的**4MiB完整body限制**，decoder另有32MiB上限，并不扩大HTTP容量；未签生产容量。
- 基线、唯一稳定事件key及其精确原始事实、checkpoint在一个 `BEGIN IMMEDIATE` 事务提交。actor/repo/origin隔离的stream及不可变仓库身份绑定，版本CAS保证同页并发只一赢家；已存事件重复必须内容完全相同，冲突整回滚。cursor与事实不能分开前移，首次安装失败连同基线回滚；恢复继续旧epoch/cursor，不记录token。inbox是不可变消费证据，不替代原生当前成员/Issue库，也不是规则写入的恰好一次证明。SQLite文件是可信本地存储，不承诺任意文件篡改检测、保留/清理或生产加密运维。
- decoder8项真实行为RED后通过；初始store4失败保留（前两同时有测试清理hook先于关闭SQLite的Windows EPERM），修正hook顺序后通过。最终18专项及3632服务、最终类型/Vite构建全部通过，0失败/skip。首consumer fixture误期望token前缀而实际adapter使用Bearer，只修夹具。真实实例首次选5060遇Node fetch禁止SIP端口，身份启动失败，bad-port诊断及退出回执保留；改用5070，不改产品。
- 最终全新隔离实例重跑原native6组，10/10成功页通过**产品decoder**，再内部消费4检查：真实只读OAuth抓取/持久化；真实创建/关闭/重开分别保留；成员及Projects/Issue/PR三单元撤权不推进、恢复后继续；真实native重启后另一个Node消费进程从旧SQLite cursor处理新事实。该子进程凭据仅经stdin，不落盘或打印，不伪造native业务行/portal checkpoint。不是已接门户HTTP/后台daemon或自动规则验收。runner通用scope仍过宽，原native专项标签不能单独涵盖追加内部消费；以独立consumer报告分类。
- 三个自有实例及消费子进程已退出，5060/5070/4860无监听；没有停止他人进程。883旧源中882不变，1个native验证器按本批接入产品decoder/消费回调；36patch/全部原生源码和binary、上一批117及所有更旧冻结逐hash保全。[本批索引](evidence/r02-project-event-consumer-20261123-artifacts.csv)另行冻结，raw请求/DB/凭据不进Git。

**直接继续任务3**：配置/执行身份/停用与实际自动默认补缺、迭代归属和负责人规则、原生写入UNKNOWN边界、SQL字段CAS/显式清空及失败积压恢复。必须独立验证规则派发与原生/SQL非原子边界，不能拿只读inbox续读代签。任务4实际SQL历史/燃尽、其它原高级规划与任务5原要求联验及其余32目标继续；45目标12 VERIFIED / 1 IN_PROGRESS / 32 TODO、历史102/main74、全B active，仅本地不push/合main/部署/替换旧实例/改A UI，学校SSO排除。

## 后续消费更新（2026-11-23）

内部inbox已供[默认补缺/迭代规则worker](backend-project-automation.md)消费；按连续本地ordinal/epoch读取，规则位置/字段效果/收据在字段库内原子CAS，不改变原nativefeed协议。不新增公共配置HTTP/A界面，仍未实现负责人条件写、通用自动化、SQL完整字段历史或燃尽。早先“无worker”描述是第五段冻结边界，不代表当前默认字段规则仍缺。
