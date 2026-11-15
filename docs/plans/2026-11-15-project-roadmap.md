# Projects真实日期与迭代路线图实施计划

**Goal:** 为真实Project完整成员提供可直接绘图的路线图后端：日期字段/迭代归属、UTC时间窗口、日周月刻度、裁剪条带和未排期/窗口外任务，以及完整筛选与授权闭环。
**Architecture:** 复用完整成员与字段实时视图，以同步的“完整投影验证”回调在用户筛选之前验证所有任务的时间区间/容量。最终返回现有view及timeline，不复制业务库、缓存结果或写Gitea。原四scope、默认关闭，无新依赖/执行能力。
**Tech Stack:** TypeScript/Fastify/Node test，既有SQLite字段库，真实隔离Gitea28.2.0与OAuth。

基线4917ee9、累计73限定能力，学校SSO排除。按用户自主连续执行授权直接开发，不委派、不重复请求方案批准；仅本地提交，不push/合main/部署/启用，不改真实.env/业务库/旧服务。上一轮完成验收归档，是有效进展，不是全B完成。

## 设计与取舍

- 原生里程碑没有真实起止规划，不能冒充路线图；只让前端包装现有view会缺少一致的时间语义/全量验证，因此采用后端实时投影。
- 独立`WEB_PROJECTS_ROADMAP_ENABLED=false`，true依赖custom fields及membership及其既有依赖。`GET /api/portal/v1/repos/:id/projects/:projectId/roadmap`，要求登录/当前read/两讨论单元，默认完整Project成员，不能改为仅placed冒充完整。
- 必填windowStart/windowEnd为严格UTC YYYY-MM-DD，[start,end)，1..366天；scale=day/week/month，默认week。来源互斥：iterationFieldId，或不同的startFieldId/endFieldId（两个date字段）。全部字段必须活动且类型正确，未知/归档不可选；迭代数据仍由独立iterations开关守卫。
- 复用view全部原生/自定义/混合条件和排序、placement；includeUnassigned仅可省略或true。完整未筛卡片区间和投影先验证，条件/窗口/零命中不能隐藏倒置区间或超限；继承原生与本地字段revision/固定及刷新actor-token-grant终检。
- 时间条保留真实startDate/endDate，返回窗口内visibleStart/visibleEnd、offsetDays/durationDays、clippedStart/clippedEnd和可选当前iteration元数据。结束日不占一天；边界接触不相交。窗口外、未排期明确分类，未排期区分缺开始/缺结束/两者缺失/缺迭代，不能伪造日期或丢任务。日期对可跨多年，限制的是请求窗口；倒置/同日范围明确409，全部未筛任务均检查。
- UTC刻度覆盖窗口恰好一次；周以周一分界，月以每月1日，首尾裁剪；支持闰年/0001与9999边界，不受机器时区/当前日期影响。条带顺序与筛选view一致，原字段/历史归档期名称按当前真实schema。
- 输出`{view,timeline}`，timeline含source/window/scale/buckets/bars/unscheduled/outsideWindow，三组cardId互斥且完整覆盖筛选view，view包含所有匹配任务供UI检索元数据，避免条带重复卡片正文。完整未筛及最终JSON均256KiB，原view完整预算也不变。不自动扩窗/截断/隐含today。
- 不在本批冒称UI、依赖/关键路径/跨Project统一路线图、保存路线图配置、燃尽/自动循环/自动分配或完整F09；这些要求保留，不以本批范围替换全B目标。

## 逐步执行与验证

1. 新`server/project-roadmap.test.ts`：先失败的HTTP专项覆盖flag依赖/默认关闭、两种来源、区间/缺失/历史归档、窗口裁剪和UTC桶oracle、全量先验/零命中/CAS、完整成员/休眠/旧查询/HTTP/授权/容量，保留初始输出。
2. 新`shared/project-roadmap.ts`及`server/project-roadmap.ts`、`server/project-roadmap-routes.ts`；在`server/project-view.ts`及`server/project-custom-view.ts`增加可选同步完整投影回调。只在attach+完整预算之后、selection之前调用，不改旧筛选/排序/授权。
3. `server/app.ts`登记路线、`.env.example`默认false。专项、全部Projects/列和tsc/build通过，补边界测试并检查最小性。
4. 新`scripts/verify-project-roadmap-portal.ts`与协作harness入口：真实四scope普通read/writer、空专用字段库；真实日期对/迭代归属、独立日期/原生成员oracle、改期/清空/移出休眠、字段revision与原生关系读中改变、末段两单元/撤权、HEAD/CSRF/注销/flag-off/重启及零产品原生写，保留实际失败。
5. 冻结源码后全服务/全Projects/类型构建，真实新OAuth与旧iteration/membership/fields/混合/保存查询兼容链，构建和OAuth不同时重建同一dist；工作台4。历史证据SHA/新档案-text/SHA256SUMS/raw Git index/凭据模式/链接核验，只清理本批实例。
6. 更新契约/回执/A-C/当前矩阵和台账，只有全部上述通过后才能记新增1限定业务能力（73→74），不是接口/桶/测试分拆计数。全B保持active，燃尽/自动化等其余F域、非作者/生产仍待完成。
