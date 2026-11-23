# R02.4 原生 Project 事实事件（开发检查点）

本项仍在开发，**不是可供门户消费的完整事件协议，也不是自动化或燃尽验收**。仅本地独立候选，不部署、不替换旧实例；学校 SSO 排除。

## 事务底座的范围

- 事件与实际成员/Project 写入复用同一原生数据库事务，事件写入失败须使业务事务失败；外层回滚同时撤销事件及序号。
- 数据库分配全局提交有序序号；不依赖内存队列、不用载荷 hash 去重真实的移出再加入。无状态变化的重复调用不产生事件。
- 事件仅包含事实的 before/after，不能当第二份成员库；原生表仍是唯一当前事实源。相同 UTC 秒内以序号排序，UTC 时间不冒称提交时刻。
- 内部读取固定上界分页、整页连续性检查和有界输入；不是已授权 HTTP feed。版本 1 的成员快照保留原始列、真实 unassigned、排序及已知 Issue/PR 身份、closed 和原生 estimate。缺失 Issue 明确 unknown，不能伪造归属或完成历史。
- Project 描述仅保存 SHA256 而非全文；描述修改仍可识别，不因事件大小上限阻断既有大描述的编辑/关闭。单事件 before+after 上限 64KiB，内部页上限 100 条。
- 成员行变化受既有 Project 公共锁保护，但 Issue 状态/估算写点尚未加入这一事件协议。附带 Issue 元数据是事务中的实际观察，不冒称已具备全局状态变更序列；原始成员行没变时不因附带元数据变化伪造成员事件。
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
| Issue/PR closed/reopen | `issue_update.go` SetIssueAsClosed、setIssueAsReopen；`services/pull/merge.go` 直接调用前者 | **后续接线**；不能只挂 CloseIssue 路由 |
| 通用 Issue 更新 | `issue_update.go` UpdateIssueCols 两个分支；明确 columns；导入/迁移直接写也需审计 | **后续接线/覆盖界限**；不能声称只走状态服务 |
| 原生估算 | `models/issues/issue.go` ChangeIssueTimeEstimate → UpdateIssueCols | **后续接线**，门户类型字段估算另属门户事务 |
| 负责人添加/删除 | `models/issues/assignees.go` toggleUserAssignee；services/issue/assignee.go 及创建路径 | **后续接线**；必须按实际数据库而非旧内存列表 |
| 协作者失权清理 | `services/repository/collaboration.go` 直接 bulk Delete(IssueAssignees) | **后续接线**，绕过普通 toggle |
| 用户删除清理 | `services/user/delete.go` 直接 DeleteByBean(IssueAssignees) | **后续接线**，不能漏记系统级移除 |
| 初始导入/迁移 | `services/migrations/gitea_uploader.go` 直接导入初始 closed Issue/PR；模型 NewIssueWithIndex、pull.go | **后续定义覆盖起点/缺口**，不能伪造成历史关闭事件 |
| 列配置/默认列变化 | `column.go` createDefault、MustDefault fallback、新建/编辑/default/reorder/delete | **尚非独立列配置事件**；本批只记录实际成员行变化，不把 legacy 默认列解释变化冒称行更新 |

## 尚待交付

Issue/PR 状态/负责人/估算事件及所有旁路、覆盖起点/缺口与删除授权、原四 scope 当前授权 feed、规则执行身份和权限、默认补缺/迭代归属/负责人自动分配、有类型字段 CAS 与显式清空语义、停用/撤权/积压恢复、原生提交后未知不盲重试，以及实际事件燃尽。底座已用两个独立测试进程验证持久化/外层回滚后重启续号，但不是原生 HTTP/worker 的重启签收。原资源日历、约束和自动排程等高级规划要求仍在原计划内。
