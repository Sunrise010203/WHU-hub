# Projects真实日期与迭代路线图

> 2026-11-15后续：[跨项目原生依赖与计划关键路径](backend-project-planning.md)已接通完整所选成员/直接边界关系与闭合一致计划DAG分析；64专项、新真实OAuth8及受影响旧链通过，见[回执](evidence/2026-11-15-project-planning.md)。独立默认关闭，无新关系库/原生产品写/UI；不是全站递归闭包/可靠依赖写/资源日历或完整F09/全B，原子性及非作者/生产容量仍缺。以下保留原契约和历史时点。

> 2026-11-15后续：[保存统一路线图配置](backend-project-saved-roadmaps.md)已接通个人/共享定义、显式修复/最小归档及真实live apply，独立默认关闭；50专项/真实OAuth8及相关旧链通过，见[回执](evidence/2026-11-15-project-saved-roadmaps.md)。无新UI/原生写/结果缓存，不是完整跨项目规划/F09/全B，依赖关键路径、全局原子/最终观察后窗口及非作者/生产容量签收仍缺。以下保留原契约及历史时点。

> 2026-11-15后续：[跨Project统一路线图](backend-project-portfolio.md)已接通明确同仓/跨仓多目标及本契约既有实时语义；54专项、真实OAuth6和受影响旧链通过，见[回执](evidence/2026-11-15-project-portfolio.md)。这是默认关闭、无新UI的只读聚合限定能力，不是完整跨项目规划/F09/全B；依赖/关键路径/保存路线图配置、原生最终观察后窗口、非作者与生产容量签收仍缺。以下为原契约及历史时点，不以本批替代。

> 2026-11-15后续：[自动循环迭代](backend-project-recurring.md)已独立默认关闭交付，见[回执](evidence/2026-11-15-project-recurring.md)。新增recurring_iteration的不可变UTC固定日数规则/0起索引与即时周期查询，接通日期谓词、保存查询和路线图iterationFieldId；手动UUID日程语义不变。没有预复制有限周期、后台worker、原生写/新库/scope/UI。下方“自动循环尚缺”保留历史时点；任意月历/逐期覆盖未支持，自动分配/燃尽/通用自动化、新UI/非作者/生产仍缺。

F09路线图后端：真实完整Project成员、真实字段日期/迭代归属、可直接绘图的时间条与UTC刻度。不是原生里程碑别名、UI、完整规划系统或全B。[计划](plans/2026-11-15-project-roadmap.md)。学校SSO排除，仅本地开发；冻结源码与完整验收见[交付回执](evidence/2026-11-15-project-roadmap.md)，未签收生产。

## 开关与数据来源

`WEB_PROJECTS_ROADMAP_ENABLED=false`；true要求CUSTOM_FIELDS及MEMBERSHIP=true，沿其logic/view/read依赖。严格布尔/缺依赖启动拒绝。无新库、依赖、scope或原生写；新增日期/迭代值来自既有私有字段SQLite，仓库/Project/成员和当前权限唯一来自Gitea。只要求当前read，不把read当write；演示环境422，不模拟原生路线图。

`GET /api/portal/v1/repos/:id/projects/:projectId/roadmap`：

- `windowStart`、`windowEnd`必填，严格真实Gregorian `YYYY-MM-DD`、0001..9999；UTC左闭右开，1..366天。不得省略窗口猜测today、按本机时区移动日期或自动放大范围。
- `scale=day|week|month`，默认week；日按UTC，周一为周边界，每月1日为月边界；窗口首尾桶裁剪，总覆盖恰好一次。
- 互斥来源：`iterationFieldId=UUID`；或`startFieldId=UUID&endFieldId=另一个UUID`。必须活动字段、iteration或两个date类型，未知/已归档404，错误类型/角色/相同ID400。日期对的结束日也是排除端，不自动加一天；日期对可跨多年，限制的是请求窗口长度。
- 继承view原生条件、多值元数据、where/customWhere/combinedWhere和排序、placement。始终完整Project成员，`includeUnassigned`仅省略或true；显式false拒400，不以placed冒充完整。其它语法沿各独立开关，不因路线图绕过multi/iterations/combined gate。

示例：`/roadmap?windowStart=2028-02-27&windowEnd=2028-03-04&startFieldId=<开始字段UUID>&endFieldId=<结束字段UUID>&scale=week`。

## 响应和完整性

返回`{view,timeline}`；view是现有元数据视图，含当前customFields revision/schema和值、全部匹配任务以及原coverage/complete/nonAtomic。**view保留窗口外和未排期任务**，不是只剩时间条。字段/标题按不可信纯文本处理，不加载正文、外链/邮箱。

timeline包含`windowStart/windowEnd/scale/source`和：

- `buckets:[{startDate,endDate,offsetDays,durationDays}]`：窗口内日/周/月刻度。
- `bars:[{cardId,startDate,endDate,visibleStart,visibleEnd,offsetDays,durationDays,clippedStart,clippedEnd,iteration?}]`：startDate/endDate是实际规划日期，visibleStart/visibleEnd是窗口裁剪；offsetDays从窗口开始起算，durationDays是可见天数。iteration为当前真实期对象（稳定ID/当前名称/日期/archived），归档历史归属仍可画，不抹除或改成未排期。
- `unscheduled:[{cardId,reason}]`：missing_start/missing_end/missing_dates/missing_iteration。不填造日期；缺任一端时明确未排期，字段值清空立即改变分类。
- `outsideWindow:[cardId]`：有效排期与窗口无交集（仅接触边界也不相交）。

三组ID互斥，恰好覆盖view.cards；各组保留view筛选/排序顺序。闭合日期对开始>=结束时409 `PROJECT_ROADMAP_DATES_INVALID`，不是零长度里程碑；即使用户筛掉该卡或窗口不相交也拒绝整个结果。字段日期修改、迭代改期/名称/归档、原生成员移出移回实时反映，无结果缓存/快照卡片表；跨Project值隔离，移出后值休眠不授权。

完整未筛view先做原256KiB预算/字段值与全树验证，再同步构造**完整未筛路线图**校验日期和256KiB总JSON，之后才筛选，最终`{view,timeline}`再检查同一预算。超限413 `PROJECT_ROADMAP_LIMIT`，不截断或靠零命中过关。继承100成员/1000仓库行、真实空页和字段/表达式原预算。

## 授权、关闭与限制

沿完整成员双轮目录/alias/看板观察和固定及独立刷新actor-token-精确grant、全部所需单元终检；所有类型始终要求Issue/PR两单元。完整投影同步回调在筛选前执行，之后仍完成既有授权及字段revision终检；任何原生关系/本地字段读中变化不得混合返回。没有异步计算/后台凭据、额外固定原生GET或路线图写接口。

关闭roadmap flag只禁新路线503 `PROJECT_ROADMAP_DISABLED`，不删字段和值，schema/原view按原开关继续；重新开启/重启读取当前持久日期。独立iterations/multi关闭时，活动对应字段沿原503策略，不静默丢数据。GET不接受正文，HEAD空正文、no-store/private、登录/CSRF和未知方法沿全局策略。

非原子读取，无原子撤权/分布式事务、整体deadline或生产容量保证。字段写原409未知/不重试契约不变。本批不改变SQLite格式/备份脚本、实际.env/旧服务/业务库；沿字段库私有路径、同恢复点备份DB/WAL、同源重装和更名转移隔离限制。

A需真正路线图UI、日周月缩放/窗口控制、部分日期/窗口外任务说明、无障碍纯文本及错误体验；旧工作台不替代新UI验收。C需独立请求放大/延迟/并发/限流与恢复、非作者/生产签收。跨Project统一路线图/依赖与关键路径、保存路线图配置、自动循环/分配、燃尽/自动化、字段必填/默认/公式及其它F域仍缺，不据本批缩小全B目标。
