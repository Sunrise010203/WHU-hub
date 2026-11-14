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

## 门禁实证后的产品契约（2026-11-15）

隔离native首轮已证实目录projects关系真实，但把列0当有效接口导致404并中止，保留原失败。修正为记录不支持后第二轮4组完成：columns/0为404、move column_id0为422；none模板添加Issue项目关系会自动创建默认列，未生成真实无列成员。完整仓库目录能枚举同仓Project成员，但关闭PR后200目录隐藏PR。因此不走列0、不伪造真实未分配fixture或声称已交付原生“移到未分配”写操作。

- `WEB_PROJECTS_MEMBERSHIP_ENABLED=false`，依赖VIEW/READ。既有view仅显式`includeUnassigned=true`切到完整成员模式；`false`规范省略，非法值400。不开flag拒参数，旧无参数继续placed-cards。完整模式coverage.scope=project-members，cards.columnId可为null，未分配成员附于原生列卡片之后，顺序为完整原生讨论目录顺序；不伪造列ID。
- 既有布尔条件/排序/元数据都作用于完整成员，新增`placement=placed|unassigned`仅完整模式可用且与其它条件AND；无placement即全部。保存定义规范持久化includeUnassigned/placement，flag关闭定义可读/apply明确503；不改SQLite schema。
- 完整模式强制两个讨论单元都明确开启（即使目标Project恰好没有该类卡片），防止原生目录悄悄漏成员。固定实际actor/token/精确grant/仓库scope，并独立刷新；完整原生目录含非成员最多1000行、空页终止/每页20，目标Project成员最多100。所有行验证同仓身份/明确kind及projects关系封套；最多100嵌入Project、同仓repository类型与唯一ID，不返回其它Project细节。
- 两轮完整仓库目录＋每个目标成员alias，夹住原既有双轮列看板观察；身份/成员/友好元数据全部指纹比较，全部列卡片必须在真实成员目录且投影一致，否则409。无列的成员来自真实projects数组而不是猜测，返columnId:null。固定读取最坏752（原board448＋目录102＋目标alias200＋前后Project2），另频繁授权；明确无整体deadline/容量签收。
- 字段flag开且membership开时，字段cell GET/POST验证完整成员；旧无参数view仍placed，不自动扩范围。SQL候选完整成员投影256KiB预验/超限修复和写后完整终检/409未知保持。不新增原生关系写或松绑旧placement/detachment限制；把无列成员放入列的管理仍后续，不计为已完成。
- 双轮扫描/未分配分支必须有单测（包括只在projects数组中存在而任何列都没有的行），真实OAuth必须独立比较原生完整目录/列关系、两Project隔离、保存查询/值实时性、单位关闭/撤权/字段改版及flag-off。真实原生无列状态本轮未构造，明确记录此验证边界，不把mock分支称真实OAuth未分配写入验收。
