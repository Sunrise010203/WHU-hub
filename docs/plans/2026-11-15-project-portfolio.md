# 多Project统一路线图实施计划

**Goal:** 在一个明确UTC窗口中实时汇总用户明确选择的多个同仓/跨仓原生Project，保留各自字段/成员/查询语义，不能把几个旧缓存拼接当成跨项目规划。
**Architecture:** 新只读POST预览接口复用单Project完整成员、字段/迭代/公式/必填投影与路线图。全部目标预授权，两轮完整读取比较所有未筛与已筛投影，最终全目标Project/单元/身份/grant终检；追加本地字段revision同步证明回调，防末仓读中或最终授权读中改首仓schema/值。无结果存储/原生写/新库/scope/UI。
**Tech Stack:** TypeScript/Fastify、既有ProjectCustomView/roadmap、Node test、全新隔离Gitea/真实四scope OAuth。

基线fcc43da，累计78限定子项，上一turn代码/真实验证/本地提交已完成，是有效进展。用户授权连续自主实现，不重复方案审批、不委派；学校SSO排除。本批仅本地提交，不push/合main/部署/启用，不动实际.env、业务库或旧服务，不执行模型/用户脚本。

## 设计与取舍

- 不采用客户端拼图：不能统一全目标授权/容量/一致性；也不先做持久化全站索引/组织自动发现，当前没有获验收可靠事件与容量资源。选择明确最多5个目标的真正实时服务端统一路线图，支持同仓多个Project和跨仓，依赖/关键路径/配置保存及大范围索引仍属后续，不缩小全B。
- POST /api/portal/v1/projects/roadmap/preview（只读，但沿现有POST需Origin/CSRF），bodyLimit32KiB；严格{windowStart,windowEnd,scale?,targets:[{repositoryId:number,projectId:number,source:{startFieldId,endFieldId}|{iterationFieldId},query?:原view查询字符串键值}]}。1..5唯一repo+project，显式稳定字段UUID，不按同名猜映射；不允许目标覆盖公共时间窗/刻度/includeUnassigned:false，不接受额外querystring。
- 公共UTC左闭右开窗口1..366天、day/week/month沿原语义；每组复用完整roadmap，所有组相同轴、各自source/原生仓库最小身份/Project/schema/revision/成员/必填统计、bar/未排期/窗口外分类。输入顺序保留，同Issue跨Project按各自字段值独立列示，不合并或把PullRequest.id当Issue alias。
- 结果{windowStart,windowEnd,scale,groups:[{repository:{id,owner,name},projectId,roadmap}],coverage:{projects,totalCards,matchedCards},complete:true,nonAtomic:true}。totalCards为未筛**Project成员关系次数**，同Issue不同Project计多次；matchedCards筛后。最多100关系及完整未筛组合JSON256KiB，零命中不能绕过全体原生/字段/算术/日期/必填/总容量验证，不截断/跳过失败目标。
- WEB_PROJECTS_PORTFOLIO_ENABLED=false，true依赖ROADMAP及其原fields/membership/logic/view/read；旧多选/迭代/循环/公式/必填/mixed flag仍生效。只需每仓当前普通read、原四scope，非write；不开旧写功能或新scope。仅Gitea，demo不伪造。
- 第一轮之前先完成所有目标仓库/Project及Projects/Issue/PR单元授权和目标归属校验；任一无权/非法整请求拒绝，不先读首仓成员。两轮按同序完整实时读取全部目标，比较未筛与筛后roadmap（含schema revision/原生title/完整值/计划日期/元数据），失败409 PROJECT_PORTFOLIO_CHANGED，单目标自身错误保持原有码；空结果也不能短路。
- 最终逐目标重新核验固定及独立刷新actor-token-grant、仓库安全上下文、全部类型单元和Project身份/投影；最后同步执行所有已捕获本地SQL revision证明，不在其间await，防最后原生检查才改前一组字段。ProjectCustomView只增加第5个可选内部证明回调，不暴露SQL scope/token，不改变既有4参数调用。
- 两轮不是全局原子快照；原生ABA/最终观察后窗口、权限/SQL/原生分布式事务、整体deadline/生产请求及并发容量仍未解决。两轮×最多5目标会显著放大GET，默认关闭需C独立签收，不能拿单Project118固定GET当整接口预算。

## 执行与成功标准

1. 新server/project-portfolio.test.ts及多目标fixture：先失败覆盖默认关闭/严格依赖、输入边界/重复/时间源、同仓多Project实际不同日期/同Issue不同值、跨仓/PR、查询/缺失/完整分类、全部预授权、后目标读中首目标字段/原生/仓库/单元/撤权变化、第二轮及最后原生检查时SQL变化、身份/会话、100关系/256KiB完整预算、旧单Project兼容/零产品原生写。
2. shared/project-portfolio.ts、server/project-portfolio.ts/routes.ts及app注册；custom-view增加可选证明回调。复用原解析/roadmap，不引入存储/通用索引/排序算法。专项转绿，审查后冻结源码。
3. scripts/verify-project-portfolio-portal.ts与verify-collaboration新分支：真实同仓两Project同Issue不同字段 + 另一私仓Project，日期/手动和循环迭代公共轴、真实read/writer/PR别名、逐仓预授权/后仓读中首仓schema与原生变化/最后撤权与末段SQL revision变化、重启/关闭/只读DB检查；不mock/业务SQL种值，保留全部失败。
4. 串行专项/全服务/全Projects与列/tsc-build/旧工作台4，新真实OAuth及旧roadmap/recurring/membership/fields/mixed/saved/formulas/defaults/required受影响链；OAuth时不重建dist。原字节保全历史，SHA/-text/raw index/凭据模式/链接检查，关闭仅本批实例。
5. 全通过78→79计一个限定能力（不是5项目=5项、完整跨Project规划/F09/全B），更新契约/回执/全量矩阵/台账/A-C并本地提交；其余全B仍active。
