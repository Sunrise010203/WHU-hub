# 2026-11-15 Projects完整成员读取交付回执

**范围：** F09完整有界Project成员读取、无列成员查询投影、字段值与保存查询按真实成员联通。累计70→71一个限定能力，不是71完整包、完整未分配管理或全B。学校SSO排除；只本地提交，未push/合main/部署/启用。新UI、A/C非作者、容量/生产未签收。

- 基线`ec3d948`、计划`fab1386`；**冻结测试源码`47e7fd4535d41f4265cc0231ccbc0fa6ccd7604a`**，分支`codex/b-project-membership-20261115`。
- [契约](../backend-project-membership.md)、[计划](../plans/2026-11-15-project-membership.md)、[汇总](project-membership-20261115/summary.json)、[SHA256SUMS](project-membership-20261115/SHA256SUMS)、[源码指纹](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/project-membership-20261115/source-manifest.json)。706源码逐字不变、2608历史证据快照/恢复一致；新档案-text及原始Git index校验。

## 交付

默认关闭`WEB_PROJECTS_MEMBERSHIP_ENABLED`，依赖view/read。既有view显式`includeUnassigned=true`切到`coverage.scope=project-members`，`columnId:null`代表原生关系确属当前Project但不在任何真实列；不伪造列0。可用placement=placed/unassigned，与原生/自定义/混合条件AND、原排序和保存查询联通。无参数继续旧placed-cards；false规范省略，flag关闭拒新参数，不静默扩大或缩小范围。

成员权威来自完整仓库Issue/PR目录的projects关系；每页20、真实空页结束、最多1000仓库行/100目标成员，两轮全目录及目标alias夹住双轮列看板，前后Project及最终身份/权限/单元复核。全部放列卡片必须确属成员并同摘要/metadata；非成员不返回正文或关系细节，畸形/跨仓/非repository关系与变化/超限整请求拒绝。固定实际派发actor-token-精确grant并独立刷新，不替换为刷新后的其他凭据。

两个讨论单元在完整模式始终必须开启：真实原生关闭PR仍200但悄悄省略PR，即使目标Project只有Issue也不能放行。完整未筛及最终view256KiB包括无列行和filters，条件不隐藏坏数据/容量/未命中单元。22成员、23仓库行实测118固定资源GET；最坏752，频繁授权另计。无整体deadline、原子快照或生产容量保证。

字段与membership同时开时，cell GET/POST按完整成员授权；同Issue跨Project值隔离，移出目标Project才休眠，仍属其它Project不授权目标值。SQLite同文档schema/cell CAS与事务内完整候选预算保留，提交后完整终检失败409 PROJECT_FIELD_WRITE_UNCERTAIN，可能已提交，不自动重试/补偿。默认view仍placed。保存定义持久化新范围，关闭flag仍能GET/list，apply503 PROJECT_MEMBERSHIP_DISABLED，不丢条件；重启开启后实时apply。

## 验证

| 验证 | 结果 |
| --- | --- |
| 新专项 | 45/45，包含于下两项，不叠加计数 |
| 冻结全服务 | 1925/1925 |
| 冻结Projects/列专项 | 521/521，476旧＋45新 |
| 类型/生产构建 | 通过 |
| 新真实OAuth | 冻结前7组、冻结后7组完整通过 |
| 新native-only门禁 | 修正后的冻结前4组、冻结后4组，不冒称产品验收 |
| 旧真实OAuth | fields9组、mixed7组、saved views7组，membership关闭 |
| 旧工作台浏览器 | 4项通过，不替代新成员UI验收 |

新真实OAuth使用原四scope、真实read成员/writer和Gitea，无mock响应或种业务行。独立原生目录oracle、两Project隔离、实时字段和mixed保存查询、真实移出/移回后值休眠恢复均通过。目录200后真实关系改变/字段revision冲突409；最后Project窗口分别关两个单元422、实际撤权404、注销401。真实cell已提交后撤权返回未知409，恢复只读成员后核对值11已持久化。HEAD空正文、flag-off定义可读但apply503、重启恢复实时读取。全部新产品原生请求GET，fixture独立变更关系/单元/权限不混计；最终保存库仅1定义、不含卡片正文/值快照/凭据。

## 原始失败和未验证边界

[记录](project-membership-20261115/regression-findings.json)与原日志保留：初始路由25项全红时已有核心observer草稿，但新flag/参数未接入；首次实现24绿1红是容量fixture不足256KiB的错误预期，添加第三个无列成员fixture修复，不改变产品预算。后30/30、扩大302/302（当时36新），复核9项后45/45。

原生首探测2组后因错误假设列0可读而404中止，不删除失败；修正探测记录后4组完成。列0 GET404、move column_id0为422；none模板添加projects关系自动建默认列。**本批没有构造真实“仍属Project且不在任何列”的原生状态**；该分支只有单元fixture验证，不是实际原生无列状态/放入列写入验收。不能因列0不支持便判所有替代路线NO_GO。

真实fixture移出/移回关系会改变原生卡片顺序，仅声明Git refs保持，不宣称原顺序保持。未新增原生关系写、放宽旧placement/detachment守卫、新库/scope/UI；未改真实.env、业务库或旧服务，未执行模型/项目代码。

## 继续保留的缺口

- 无列成员原生状态专门验收及放入列/解绑管理写仍缺；字段多选/必填/默认值/公式、迭代/路线图/自动化、Project/列删除、卡片排序NO_GO/批量/跨仓等仍缺。
- 非原子权限、ABA、原生与字段/保存库/权限/审计非分布式事务；本地CAS不能包装成原生CAS。无整体deadline/生产容量签收，C须独立评估高请求放大。
- A需null列与两种coverage范围、placement UI及安全纯文本/409未知体验；C沿同恢复点私有持久库、同源重装/更名转移隔离要求，恢复与非作者/生产不代签。
- 其它F域及完整B仍未完成，长期目标保持active，不缩成仅待A/C。

[清理记录](project-membership-20261115/cleanup.json)：本轮8个隔离Gitea实例退出，4580/4480/4288测试监听关闭，未停止旧服务。
