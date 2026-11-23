# R02.4 原生 Project 事实事件（开发检查点）

本项仍在开发，**不是可供门户消费的完整事件协议，也不是自动化或燃尽验收**。仅本地独立候选，不部署、不替换旧实例；学校 SSO 排除。

## 事务底座的范围

- 事件与实际成员/Project 写入复用同一原生数据库事务，事件写入失败须使业务事务失败；外层回滚同时撤销事件及序号。
- 数据库分配全局提交有序序号；不依赖内存队列、不用载荷 hash 去重真实的移出再加入。无状态变化的重复调用不产生事件。
- 事件仅包含事实的 before/after，不能当第二份成员库；原生表仍是唯一当前事实源。相同 UTC 秒内以序号排序，UTC 时间不冒称提交时刻。
- 内部读取固定上界分页、整页连续性检查和有界输入；不是已授权 HTTP feed。版本 1 的成员快照保留原始列、真实 unassigned、排序及已知 Issue/PR 身份、closed 和原生 estimate。缺失 Issue 明确 unknown，不能伪造归属或完成历史。
- Project 描述仅保存 SHA256 而非全文；描述修改仍可识别，不因事件大小上限阻断既有大描述的编辑/关闭。单事件 before+after 上限 64KiB，内部页上限 100 条。
- 成员行及下述0034 Issue写点共用既有 Project 公共事务锁。成员载荷附带的 Issue 元数据仍只是实际观察；原始成员行没变时不因元数据变化伪造成员事件。新增 Issue 事件是独立事实，不复制为每个 Project 的成员/状态影子库。
- 不补造安装前历史。目前尚未证明全写点覆盖，也没有历史覆盖起点/完整性证书；自动化、燃尽必须等后续覆盖协议及真实消费验收。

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
| 列配置/默认列变化 | `column.go` createDefault、MustDefault fallback、新建/编辑/default/reorder/delete | **尚非独立列配置事件**；本批只记录实际成员行变化，不把 legacy 默认列解释变化冒称行更新 |

## 尚待交付

覆盖起点/缺口、列配置等剩余写点及删除授权、原四 scope 当前授权 feed、规则执行身份和权限、默认补缺/迭代归属/负责人自动分配、有类型字段 CAS 与显式清空语义、停用/撤权/积压恢复、原生提交后未知不盲重试，以及实际事件燃尽。底座已用两个独立测试进程验证持久化/外层回滚后重启续号，但不是原生 HTTP/worker 的重启签收。原资源日历、约束和自动排程等高级规划要求仍在原计划内。

## 0034 Issue事实扩展（2026-11-23，本地开发检查点）

- 独立候选 `2dcc31ca0828beb3515a01af2a6a260a4447cb09`，承接0033，不新增数据库迁移/API/scope/开关/UI。新增 `issue.created/imported/updated/deleted`，`project_id=0`、实际正数Repo/Issue身份；不是“属于Project 0”。后续消费必须依据真实成员事件/覆盖基线及当前授权投影，不能直接公开全局journal。
- 载荷只保存当前身份、closed/closed_unix、原生estimate、排序去重的负责人ID、`pull_known`、merged/merged_unix。负责人读取不依赖用户join，因此用户消失前后的分配清理可核对。无关正文、标题和用户资料不进入事件。
- 同一Issue嵌套写在最外层记录最终变化；没有变化不发事件。实际移除再添加、关闭再重开不能按载荷hash去重。正文CAS和事件落库失败均撤销业务写入及序号。已承接的全局锁会扩大原生写入串行区，未签生产吞吐或其它数据库容量。
- 导入旧closed/merged只记录**导入时刻的初始观察**，不把原closed/merged时间当成journal发生时间，也不重放导入评论为状态历史。旧 `InsertIssues` 允许PR Issue先存在而尚无PR行，保留这一兼容性并明确 `pull_known:false`；不能据其false merged字段推断“可靠未合并”。
- 单事件64KiB限制继续整事务拒绝，不截断负责人列表或写入部分事件。没有覆盖epoch、安装前基线和缺口证书；不能把本批写点测试推成“安装后所有历史完整”，更不能据当前快照倒推燃尽。
- 5个顶层行为RED后，16个新增顶层测试、两种真实并发各20轮通过；16相关Go包527顶层通过/1195通过事件。6个Windows既有失败保留（4个旧repository失败，新增检查范围内2个migration路径失败在独立0033基线均重现）；1个原有外网migration测试跳过。**不称原生全绿**。门户3614、类型/构建、固定版本fmt/范围Linux lint、34补丁精确重放及clean独立构建通过。
- 原始失败和工具链修复留存于本批[制品索引](evidence/r02-project-issue-events-20261123-artifacts.csv)。不部署、不替换旧实例、不push/合main；未运行原四scope真实HTTP，本批不签自动化、燃尽、R02.4或全B。
