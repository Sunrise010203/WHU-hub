# 完整递归依赖规划（R02.4 任务2）

## 独立入口

`WEB_PROJECTS_RECURSIVE_PLANNING_ENABLED=false` 默认关闭；启用须 `WEB_PROJECTS_PORTFOLIO_ENABLED=true` 及其原有依赖。仅Gitea，学校SSO排除；不增加OAuth scope、原生产品写、数据库、结果缓存或A前端。旧 `WEB_PROJECTS_PLANNING_ENABLED` 与 direct-only preview 不变，也不是新开关的依赖。

`POST /api/portal/v1/projects/planning/recursive-preview`，请求与[portfolio](backend-project-portfolio.md)相同：明确1–5个不同Project及稳定日期/手动或循环迭代字段、公共UTC窗口、展示查询。严格32KiB JSON，拒绝重复键、非法UTF8、URL query、客户端edges和未知键；既有登录、Origin、CSRF、no-store/private门禁适用，不提供GET/HEAD别名。flag-off为503 `PROJECT_RECURSIVE_PLANNING_DISABLED`。

响应复用[原规划](backend-project-planning.md)的portfolio、节点/边、CPM分析、`complete:true, nonAtomic:true`，但图的scope明确为 **`selected-project-members-and-recursive-relations`**。共享类型为 `ProjectRecursivePlanning`，不改旧响应scope。

## 完整性与当前授权

- 先授权所有明确仓库和Project，再读取任何卡片/关系。普通read足够；Projects、Issue、PR单元均须明确开启。当前actor/token/grants/origin、仓库ID/所有者/路径/创建时间/可见性/归档/权限全程绑定；不借Code push代替Projects权限，不扩大仓库范围。
- 从所选Project的**所有未筛成员**同时出发，递归遍历全部前置及后续关系，包括boundary的其它关系，直到闭包。零展示命中、无列成员和PR Issue alias不减少图。每条边须两端相互印证；稳定Issue ID、仓库路径和编号冲突整拒。
- 每个节点只读原生可靠 `dependencies/reliable?dependency_id=<自身Issue ID>` 的原始字节，使用既有严格decoder验证能力、身份、完整关系和缓存头。隐藏端点整包拒绝；缺少可靠能力422，不回退会静默隐藏关系的普通dependencies/blocks列表。
- 每个所选Project额外读取可靠 `membership/reliable?target_id=0`；要求guarded-v1和unit-v1证明。核对完整成员ID、原生Project及Issue/PR身份/标题/状态。**仅重读已发现节点不足以发现末段加入的无边新成员**，因此每轮闭包之前/之后均重新验证完整原生成员上下文。
- 节点可靠关系与当前Issue详情、全部Project归属相互核对；不属于所选Project但在明确仓库集合内的节点为boundary，occurrences为空，不编造工期。每个Project的计划副本均保留，冲突或缺少任一副本不静默择一。
- portfolio的两轮完整观察各执行全闭包及全部节点终检，最终授权再执行第三轮；三份完整关系/成员/详情证明必须一致。全部Project末检后再读所有关系/详情和完整成员，再复核各仓库权限。最后仍执行portfolio所有目标的同步SQL revision证明；内部证明不返回给客户端。

## 分析、容量与明确限制

CPM沿用原UTC整日、左闭右开、finish-to-start零lag规则。真实状态变化反映在图中，不把closed状态倒推为实际完成时间。boundary、缺失/冲突日程或循环返回真实诊断，不伪造关键路径。循环由内核保留并交SCC诊断；原生写拒绝新增循环不代表历史坏数据可被忽略。

- 原portfolio限额不变：最多100个完整成员关系；一个Issue在多个Project出现仍分别计数。
- 完整递归图最多200节点、1000条唯一有向边，超出整请求413，不截断。可靠上下文decoder各自容量门禁不放宽。
- **完整未筛portfolio+图+分析包装**及最终公开响应各限256KiB。展示过滤不能绕过完整预算。请求体32KiB。
- 关系/成员/计划/身份观察冲突409 `PROJECT_PLANNING_CHANGED`；SQL末检保留 `PROJECT_FIELDS_CHANGED` 等原错误。显式scope外关系422 `PROJECT_PLANNING_SCOPE_REQUIRED`；当前私有撤权404；单元关闭422；非法原生上下文502或原decoder错误。错误只返回error，不返回私有部分图。

多轮观察显著放大读取次数，拒绝界限不是生产吞吐/延迟承诺；未提供整体deadline。**不是原生关系、成员、权限与门户SQL的全局事务**：仍有ABA、某资源最后观察后的窗口及非原子撤权，`nonAtomic`不得移除。SQL证明不是原生CAS。

本步骤只交付当前状态的完整递归规划消费；不是自动初始化/负责人分配、事务事件、实际燃尽、资源日历/平衡或自动排程。R02.4原范围及其余B任务继续，不按新增入口或测试数增加业务完成数；仅本地、默认关闭、未部署，不代签A/C或生产。
