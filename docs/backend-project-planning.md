# 跨项目原生依赖图与计划关键路径

> 本文保留旧direct-only入口契约；新独立[完整递归入口](backend-project-recursive-planning.md)不改变该scope或开关。本文历史“仍未交付”不替代当前R02阶段摘要。

## 范围与开关

`WEB_PROJECTS_PLANNING_ENABLED=false` 独立默认关闭，启用依赖 `WEB_PROJECTS_PORTFOLIO_ENABLED=true` 及其既有依赖。仅 Gitea；不增加 scope、数据库、关系/结果缓存、原生产品写或 UI。学校统一登录排除。

真实原生 Issue `dependencies` / `blocks` 是唯一依赖源；PR 使用 Issue alias ID，不使用 PR 表 ID。不会接受客户端自带边、按列顺序猜依赖或另建门户关系。旧同仓普通 Issue [relations](backend-issue-governance.md) 的形状和支持范围不变；可靠依赖写仍未实现。

## HTTP

`POST /api/portal/v1/projects/planning/preview`。正文与[统一路线图 preview](backend-project-portfolio.md)完全相同：明确 1..5 个不同仓库 Project、各自稳定字段 UUID/查询、公共 UTC 日期窗口与 day/week/month 刻度。正文32KiB，拒绝 URL query、客户端 edges 和所有其它未知键。只读 POST 仍需登录、精确的既有支持授权档及正确 Origin/CSRF；每个所选仓库当前普通 read 即可，归档可读。

成功返回：

```ts
{
  portfolio: ProjectPortfolio,
  graph: {
    scope: 'selected-project-members-and-direct-relations',
    nodes: ProjectPlanningNode[], edges: Array<{from:string,to:string}>,
    boundaryNodes: number
  },
  analysis: ProjectPlanningAnalysis,
  complete: true, nonAtomic: true
}
```

节点 `key` 为 `repositoryId:issueId`，另含 `repositoryId,issueId,number,title,state,kind`。`occurrences` 保留各 Project 的 `projectId,matched,schedule`；schedule 为 `{startDate,endDate}` 或缺失时 null。日期、手动/循环迭代使用真实完整日程，不裁剪到显示窗口。节点不返回正文、人员、URL、OAuth 凭据或任意原生对象。

边方向为 **前置 → 后续**。同一个 Issue 在多个 Project 中只作为一个工作项，但每份计划均保留；只有全部出现的计划完整且一致，才有唯一工期。不能静默挑第一份、最短工期或忽略缺失副本。

## 图覆盖与权限

- 读取所选 Project **完整未筛成员**和这些成员的全部直接 dependencies/blocks，合并反向重复观察；展示过滤/排序不删除图中的节点、依赖或容量。零命中仍能看到完整图与未命中标志，不返回误导的“筛选后关键路径”。
- 端点不属于所选 Project 但属于明确已选仓库时，必须独立当前授权和读取 Issue 明细后显示为 boundary 节点（occurrences 为空）；不递归遍历 boundary 的其它关系。不把所选子图当全站发现或递归闭包。
- 存在 boundary 时不计算完整关键路径。关系指向未明确选择的仓库，整请求 `422 PROJECT_PLANNING_SCOPE_REQUIRED`，不自动扩大范围或跟随原生 URL；原生隐藏占位/畸形行按完整有效响应失败处理，不能丢掉它们后假称 complete。
- 所有目标在首张卡片/关系读取前先授权；所有原生读取前后复核固定与独立刷新 actor/token/grant、仓库身份及 Projects/Issue/PR 单元。先授权不是最终授权，读取中降权/退出/单元关闭同样拒绝，不返回私有部分图。
- 每轮独立取当前端点卡片，并校验所选 Project 成员归属；选中两端的正/反向关系必须一致。两轮完整图观察比较后，最终再读第三轮图；每轮末尾强制重新读所有已观察端点和成员关系，避免后仓读时首仓成员变化被请求内详情缓存掩盖。
- 最后再复核全部原生 Project。所有新增异步检查仍位于 portfolio 最终同步 SQL revision 证明之前；末轮关系检查中修改先前字段会拒绝，不能回放旧规划值。旧 preview 和保存路线图 apply 未传新轮观察钩子，响应形状与行为不变。

## 分析语义

CPM 是 **当前计划网络**，不是实际完成历史或资源平衡预测：UTC 整日、左闭右开、finish-to-start 零 lag；无工作日历、资源约束、其它关系类型或自动排程写入。关闭状态如实保留，不把关闭时间猜成实际完成时间。

对可计算的闭合 DAG：

1. 每项 duration = 完整计划 end-start；planned start 是明确 release 下限。
2. 正向 earliest start = max(planned start, 各前置 earliest finish)，earliest finish = start+duration。
3. 网络 finish = 全部 earliest finish 最大值；从该共同终点反向求 latest start/finish。
4. total float = latest start-earliest start；零时差项为关键项。仅两个关键项且前置 earliest finish 等于后续 earliest start 时，该边才为关键边。

`status:'ready'` 返回 `originDate,finishDate,durationDays,tasks,criticalNodeKeys,criticalEdges,plannedViolations`。每 task 含完整 duration、四个推导日期、totalFloatDays、相对原计划开始的 delayDays 和 critical。origin 是最早计划开始，网络 duration 包含 release 等待；finish 可以超出显示窗口。plannedViolations 标出原计划前置结束晚于后续开始的边。返回全部关键项/边，不指数枚举路径字符串，不忽略等长关键分支。

空图返回 `status:'empty'`。存在 boundary、缺失/冲突计划、真实自环/多节点周期或日期推导超出四位年可表示范围时，返回 `status:'unavailable'`，附 `reasons:{code,nodeKeys}[]` 和真实循环 SCC 的 `cycles`，不伪造 task/关键路径结果。循环之后的普通阻塞节点不误标为循环成员。分析不可用不是隐藏节点或 HTTP 失败；图仍按上述明确 scope 完整返回。

## 容量与失败

- 沿 portfolio 完整100成员关系次数/未筛256KiB门禁；同 Issue 多 Project 出现仍占多个成员关系，不因图去重放大原限额。
- 图最多200个唯一节点（含 boundary）、1000条唯一有向边。每个所选成员每方向20/页、最多100条，并要求真实终止空页；短页不是结束。重复ID/编号、重复分页、正反不一致都拒绝。
- **完整未筛 portfolio + 图 + 分析包装**及最终响应均256KiB，超过 `413 PROJECT_PLANNING_LIMIT`，不截断/丢边。单独 portfolio 合法不代表组合包装合法，零命中不能规避。
- 原生撤权可能先改变仍可读另一仓库的反向列表，正反不一致检查因此先409，而非保证当前在途请求总是404；该响应仅error，不返回图。下一次独立请求在入口授权时404。不是原子撤权或全局快照保证。
- 关系/成员/端点观察变化 `409 PROJECT_PLANNING_CHANGED`；字段同步证明保留 `PROJECT_FIELDS_CHANGED`；其它原链授权、类型、日期、容量错误保留。隐藏或畸形原生行502，不把原生200当可直接透传的授权证明。开关关闭503 `PROJECT_PLANNING_DISABLED`。

三轮关系、详情末段重读、各目标完整视图和频繁授权有显著请求放大；限额是拒绝边界，不是生产并发/延迟承诺。本接口没有整体 deadline 或生产容量签收。

## 仍未交付

这不是原生关系、成员、权限和字段 SQL 的全局事务。三轮观察不能消除 ABA、某资源最后观察之后的变化窗口或原子撤权；同步 SQL 证明不是原生关系 CAS。

全站/递归完整依赖闭包、可靠新增/删除依赖、资源日历/资源平衡/其它 lag 与约束、实际工期预测/自动排程、其它 Projects 和 F01–F27 缺口仍保留。不是完整跨项目规划、F09 或全 B 完成；新 UI、A/C 非作者与生产独立签收仍 PENDING。默认关闭，仅本地提交，不 push/main/部署/启用。
