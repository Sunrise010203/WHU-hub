# Projects多值筛选与元数据表格投影实施计划

**Goal:** 推进F09多值/组内逻辑筛选与友好标签/负责人/里程碑投影，让已放置卡片可作为表格行消费，不把原有单ID最小卡片接口改坏。

**Architecture:** 独立默认false的WEB_PROJECTS_VIEW_ENABLED，仅依赖Projects read。新GET/HEAD `/repos/:id/projects/:projectId/view` 复用完整双轮看板/当前alias观察，新增严格friendly metadata parser并绑定固定/独立刷新actor-token-grant和全部卡片单元。只投影当前授权卡片内的ID/label名称颜色、assignee登录名、milestone标题状态，无额外个人资料/目录GET、无原生写或新索引/UI。

**Tech Stack:** TypeScript/Fastify、Node test、Gitea28.2.0、真实原四scopeOAuth/Playwright。

用户要求自主执行/不再方案审批，不委派。沿brainstorming/writing-plans/executing-plans在现有隔离工作树实施；基线bf5c13b，2351历史证据先快照。仅本地提交，不push/合main/部署，不改A/C前端、真实.env/业务库/旧服务或依赖，不扩scope或启真实模型/项目执行。

## 设计取舍与契约

- 新入口而不是扩大旧filter响应：保持旧最小形状、单ID/none及关闭时query拒绝。另造表/保存视图会引入同步/持久化授权，暂不采用；直接信任原生query已知会被忽略，不采用。
- basic kind/state/q/columnId/sort沿现有语义，表格sort对扁平行全局排序。labelIds/assigneeIds最多10不同规范正整数（集合排序）或独立none；labelMode/assigneeMode只any/all、默认any，无IDs/none时不允许mode。milestoneIds最多10或none，组内any。组间和basic条件全部AND，不虚构任意布尔AST。
- 返回project、无cards的全部columns、扁平cards含columnId及friendly元数据、规范filters、placed-cards total/matched覆盖。保留空列；不是未分配成员或全部Project账本/自定义字段/保存视图。
- 原生labels200、assignees50和看板20列/100卡、分页必须实际空页不改；全部行先校验再过滤。标签/里程碑/登录名同ID在全看板须一致，负责人同login不得多ID；原生order集合规范，非目标字段不透传。
- 全观察投影和最终JSON均≤256KiB，超限不截断；原生沿adapter4MiB流读预算。固定资源GET不比基础board增多，保守最多448另授权，无整体deadline/原子快照或生产容量签收。

## 1 原生门禁 → 真实字段/角色/空值
1. 新verify-project-view-gate.ts复用新22卡虚构fixture，含双标签/双负责人、closed/open milestone、空元数据和PR；实际read成员卡片list/alias的名称颜色/login/title/state一致，包含不可信标签文本。
2. 记录原生多值query被忽略，不能委托筛选；实际归档可读、关闭单元残留列表及真实撤权拒绝，refs不变。

## 2 先红后实现 → 新端点，旧端点不改
1. 新shared/project-view.ts、server/project-view.ts及test-fixture/服务/分离身份测试。先验证缺端点红；局部修改projects-read-routes.ts注册独立flag和GET，.env.example默认false。
2. 复用projectBoardWithMetadata，先既有base/card和ID集合校验，再严格UTF8/控制符/字段容量/颜色/login/state投影。全看板及list/alias/双轮变化都不能被筛掉。
3. 测多值any/all/none/AND/全局排序/空列/未知ID零结果；严格query/body/HEAD/flag依赖/Demo，label文本不是HTML，email/body/原生URL不透传。name/color/login/title/state变化即使ID/updatedAt不变也拒绝；跨卡同ID矛盾和总回包限额失败关闭。
4. 当前read/归档/Issue与PR/Projects全部单元、最终固定/刷新token/grant/actor及logout/撤权，原生异常无部分结果、零产品写；旧board/filter/metadata/placement回归。

## 3 冻结与交付 → 可复验证据
1. 新verify-project-view-portal.ts真实owner/read原四scope，无mock/直写业务行；所有筛选与投影、固定GET数量相同、真实中途改标签、末段关闭未命中单元和撤权/logout，失败整请求丢弃。
2. 冻结源，专项和全量1548+新增/类型/构建；新native/OAuth与旧metadata-filter/基础filter或board、placement及工作台。重全量结束再建原生仓；活句柄只等，不因观察超时重启。
3. 历史2351逐字恢复，新archive-text/SHA256SUMS/Git index字节和链接/凭据模式核验，关闭自己进程。不改写历史失败或自签非作者/生产。
4. 更新契约/回执/实际F09矩阵/状态/路线/台账/全量原计划/A-C交接，合并为1限定业务，65→66；任意布尔/排除条件、未分配成员、自定义字段/保存视图/迭代/路线图/自动化、跨仓/批量/删除、完整F09和全B缺口保留。
