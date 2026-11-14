# Projects完整成员与未分配卡片实施计划

**Goal:** 核验并补齐F09未分配到列的原生Project成员，不能继续将placed-cards视图冒充完整成员；实时字段和保存查询按真实成员闭环。
**Architecture:** Gitea仍唯一维护仓库/Project/Issue/PR成员及列关系。先用隔离原生门禁验证`projects`嵌入成员与仓库完整Issue/PR目录能否枚举无列成员，明确默认列/列0和跨仓/归档/单元语义；若可行，在独立默认关闭模式下做完整双轮成员/列/alias一致性观察，再接view及字段。不能猜测未分配成员或自行复制成员数据库。
**Tech Stack:** 既有TypeScript/Fastify/Node test、隔离Gitea28.2.0、真实原四scope OAuth；不加依赖/新scope/UI，不改真实.env/业务库/旧服务或执行模型/项目。

基线`ec3d948`，已有70限定能力/修复子项不是全B。按用户要求自主继续，不反复审批/不委派；只本地提交，不push/合main/部署/启用。学校SSO排除，产品删除/权限扩展/外部资源/真实执行仍不隐含批准。历史2608份证据先快照。

## 原生门禁先行

1. 新`scripts/verify-project-membership-gate.ts`及collaboration harness入口，仅在本批新隔离实例创建fixture。核对原生API schema、普通read权限的Issue/PR目录`type=all&state=all`及项目成员projects封套、真实空页；通过Issue projects属性创建/更新成员并观察列位置，不以成功状态当持久关系。
2. 对比有默认列看板与template:none项目；原生Project成员集合与完整列集合交叉核对，记录原生是否自动归入默认列/列0、是否能直接列举无列成员。验证成员修改不覆盖其它Project关系/正文及refs，真实撤权返回404；原生单元关闭时即使目录200也不能成为产品放行依据。
3. 原生证据足够再冻结产品契约、容量与成功标准并实现；不足则如实记NO_GO/未完成，不用拒绝接口、空目录、假UI或重复探测计新能力，继续其它可独立推进B业务。

## 产品拟接入与验证（须按门禁实证收敛）

- 新模式独立默认关闭、依赖view/read；旧placed-cards API/条件/写入行为兼容，不静默改变已有数据范围。
- 完整成员来自有界真实仓库Issue/PR目录（含非本Project行、空页终止）与逐成员alias，两轮目录/列/成员一致；同仓/身份/type/成员数组唯一且明确，畸形/跨仓/重复/超限整请求拒绝。成员无列用null，不发明原生列ID。
- 完整view能查询/排序未分配成员，自定义字段值按真正Project成员而非仅列卡片读写，保存定义实时apply；当前权限/actor/token/精确grant/全部类型单元终检、字段及定义revision一致性与完整响应容量不能因条件短路跳过。
- 不承诺原生CAS/原子撤权/整体deadline/生产容量。若扩展字段值写，保留SQLite候选预算提交前检查、写后未知409及无重试/补偿；原生关系不写本地缓存。
- 失败测试→最小实现→专项/类型→真实OAuth→源码冻结→全服务/Projects/类型构建/原生基线/新OAuth/旧fields及mixed/saved必要回归/工作台4。保留初始失败，源码/历史SHA、-text/SHA256SUMS/raw Git index/链接/凭据模式核验；只清理本批实例。
- 完成本批实证才计70→71一个限定能力，不按接口/测试/探测计数；不把完整F09、其它F域/非作者/生产缺口缩成只待A/C，长期目标保持active。
