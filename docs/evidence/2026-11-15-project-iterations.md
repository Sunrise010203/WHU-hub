# 2026-11-15 Projects迭代日程交付回执

**范围：** F09手动迭代/冲刺日程、真实卡片归属、日期窗口筛选/时间排序及实时保存查询。累计72→73一个限定业务能力，不按日程/赋值/操作符或测试拆计，不是73完整包、完整敏捷规划/F09或全B。学校SSO排除；仅本地提交、不push/合main/部署/启用，新UI/非作者/容量/生产仍待签收。

- 基线`d215258`、计划`702daef`；**冻结测试源码`ac86690b345ddfe06eb782a0bf632cab584dae2a`**，分支`codex/b-project-iterations-20261115`。
- [契约](../backend-project-iterations.md)、[计划](../plans/2026-11-15-project-iterations.md)、[汇总](project-iterations-20261115/summary.json)、[SHA256SUMS](project-iterations-20261115/SHA256SUMS)、[源码指纹](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/project-iterations-20261115/source-manifest.json)。710源码冻结后逐字不变，2714历史证据快照/恢复一致；新档案-text及原始Git index核验。

## 业务闭环

独立默认关闭WEB_PROJECTS_ITERATIONS_ENABLED，依赖custom fields及原logic/view/read，不强制multi/combined/membership。新增iteration类型、专门iterations日程结构而非单选换名或原生milestone；字段SQLite只存门户新增日程与真实归属，Gitea仍是成员/权限唯一权威，无新库/依赖/scope/UI或产品原生写。

每字段最多20期含归档、稳定UUID，严格UTC真实YYYY-MM-DD，1..366天、[startDate,endDate)，活动期不得重叠、相邻可共边界。可新增/重命名/改期/重排/归档恢复，旧ID必须保留、不可换type或借外来ID；恢复重叠拒400且revision不前进。归属只存当前字段期UUID，null清空，新赋不能归档期，历史归档值保留可查；改期不改归属ID但实时改变时间结果。

custom/mixed支持eq/empty和active_on/starts_before/starts_on_or_after，显式固定日期、结束日排除；不隐含today或周期执行。旧五类型不能coerce为迭代，非法日期/type/字段全树先验，不用OR/零命中绕过。按startDate/endDate/期UUID排序，缺失两向最后、卡片id打破同值，输入顺序/名称不当时间顺序。原AST4096字节/深度6/50节点、query8192、字段文档4MiB/20字段/1000历史身份不变。

同schema/cell SQL CAS覆盖日程及值；完整未筛/最终view256KiB包括日程/值/filters，候选SQL事务内完整预算预验，超限413不提交，清空可修复。完整成员模式按当前原生成员授权，跨Project隔离/移出休眠，实际dispatch及独立刷新actor-token-精确grant、所有必需单元与字段/保存revision终检不变。写后409 PROJECT_FIELD_WRITE_UNCERTAIN可能已提交，不重试/补偿。

关闭flag不删数据：schema及存量定义可读，禁止迭代create/update/restore及新日期语法，允许archive；存在活动迭代时view/cell/apply503 PROJECT_ITERATIONS_DISABLED，不丢字段冒充完整。重新开启/重启实时读取，不缓存结果。旧二进制不保证支持新增文档格式，关flag不能当降级迁移验收。

## 验证

| 验证 | 结果 |
| --- | --- |
| 新专项 | 44/44，已包含下两项，不叠加 |
| 冻结全服务 | 2006/2006 |
| 冻结全部Projects/列专项 | 602/602，558旧＋44新 |
| 类型/生产构建 | 通过 |
| 新真实OAuth | 冻结前9组、冻结后9组完整通过 |
| 原生基线 | 既有字段native-only 3组，不算新原生迭代产品验收 |
| 旧真实OAuth | multi9组、membership7组、fields9组、mixed7组、saved views7组，iteration关闭 |
| 旧工作台浏览器 | 4项通过，没有新迭代UI |

真实原四scope、普通read/writer及Gitea，无mock响应/种业务行。独立原生成员oracle、日期毫秒比较oracle验证闰日/首尾界限、混合原生条件、时间排序；实际改期改变同一保存查询命中，归档保留历史归属/拒新赋、恢复重叠和旧ID删除拒绝、真实SQL stale revision冲突通过。两Project同Issue值隔离、原生移出/移回后休眠恢复，读中目录200后实际关系/日程revision改变409。

末段分别关闭两个讨论单元422、真实成员撤权404、注销401；冻结版本先把Issue归属清空并读回，再真实writer赋值成功后撤权，返回未知409，恢复read后核对归属和revision已持久化，不只是重复同值赋值。HEAD空正文/坏CSRF403，关闭flag schema/定义可读但view/cell/apply503，重启重开后返回当前日程/归属。最终保存库1定义，不含卡片/正文/值快照/凭据。所有新产品原生请求GET，fixture独立写单列；refs保留，但关系移出移回改变卡片顺序，不宣称原顺序保全。

完整22成员/23仓库行仍118固定资源GET，原placed算法22卡66不变，新增日程/日期查询不加固定原生GET。完整上界752、旧placed448另频繁授权，无原子快照/整体deadline/生产容量签收。

## 原始失败和修正

[记录](project-iterations-20261115/regression-findings.json)保留：初始34项12绿22红，12个既有非法输入拒绝已通过，不伪报全红。最小实现33/34，剩余has_any跨类型测试未开multi，既有gate正确503而非预期400；只修该fixture开启对应flag，不放松产品策略。扩到43后41绿2红，分别是cell结果误当schema、5500字节title超既有1024限制的fixture错误；改为显式取schema和100张合法1024字节title卡，验证组合投影容量而非原生单标题限额。之后43/43，补严格查询日期空格拒绝后44/44。所有类型检查通过，没有借上批TS错误充失败。

首轮真实OAuth9通过但未冻结，不替代最终版本；冻结版本加强提交后未知证明，先清空再赋值而不是重复旧值。冻结版首轮在8组通过后因浏览器CSS预加载失败未完成：OAuth运行期间旧工作台测试重建同一dist，日志中的同名CSS在前次构建与重建后均存在，符合重建窗口短暂缺失；保留失败日志和报告，不忽略pageerror、不改源码或断言，待构建结束后保持静态产物不变，以独立4581/4481端口全新实例重跑9组通过才计最终验收。本轮无原生真实无列状态构造，该分支只单元fixture验证，不冒称新原生无列状态/管理写验收。

## 未完成与交接

- A需真实日程/归属控件，说明UTC结束日排除、固定日期窗口、归档历史和改期影响保存结果；安全纯文本及409未知/503体验，旧工作台不能代签新UI。
- C沿字段库私有路径、与Gitea/saved views同恢复点停门户备份DB/WAL及恢复要求，origin同源重装/更名转移隔离不变；表version1未变不等于旧二进制兼容，回滚需新格式兼容程序或同恢复点启用前备份，未做旧程序降级迁移/非作者/生产签收。
- 原生/SQLite/权限/审计非分布式事务，无原子撤权/持久create幂等/整体deadline/生产预算保障；未改实际.env/业务库/旧服务/备份脚本，未执行模型/项目代码。
- 自动循环/批量生成/跨Project统一迭代、自动分配/燃尽/路线图/自动化，必填/默认值/公式，真实无列状态验收及放置写、Project/列删除、排序NO_GO/批量/跨仓及其它F域仍缺，完整B继续active。

[清理记录](project-iterations-20261115/cleanup.json)：本轮9个隔离Gitea实例退出，4580/4480/4581/4481/4288测试监听关闭，未停止旧服务。
