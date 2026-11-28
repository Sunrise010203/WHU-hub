# R02.2 原要求逐项核对

对照[重排计划R02.2](2026-11-16-b-delivery-reset.md)、[依赖闭环清单](2026-11-21-r02-issue-relations-closure.md)、[typed原生清单](2026-11-21-r02-structured-relations.md)及[门户清单](2026-11-22-r02-relations-portal.md)。签收范围仅本地B后端/API，非整个F08、A/C界面、生产或全B。

原文：“子任务、重复/关联、可靠依赖写入与相应批量操作，验证循环、跨仓授权、部分应用和未知结果。”不以旧只读关系/正文引用或普通metadata批量替代。

| 原要求 | 实现与直接证据 | 边界 |
|---|---|---|
| 可靠依赖写入与移除 | 原生0026共同DAG锁、0027能力API；既有依赖门户单项/20条批量及独立intent；本批当前0029上的真实依赖OAuth9组复验 | 旧通用依赖入口仍NO_GO；只开放独立guarded能力，默认关 |
| 子任务创建/读取/移除 | 原生0028 typed parent唯一权威、0029完整能力API，门户单项及跨仓多源batch；真实Issue/PR双向源/目标 | 子→父，一个source一个父；显式移除再新增换父，不隐式转移 |
| 子项进度/状态 | 当前完整parent入边状态派生children；真实closed子项及stale确认验证 | 不存第二份状态，不自动关闭/重开父项或合并PR |
| 重复项 | 独立duplicate类型与单目标有向链，真实单项/批量及Issue/PR | 不冒充parent/依赖或自动关闭重复项 |
| 对称关联 | canonical related单边、双向读及反向移除；原生真实三角与门户反向移除 | 允许相关三角，不能按有向DAG误拒绝 |
| 对应单项/批量 | 单项就是1项batch，1–20明确唯一选择，真实20项执行/21拒绝/重复UUID零派发；多源混合parent/duplicate/related与no-op | 顺序非原子，只推进本批预期边，不吸收外部变化；全no-op422 |
| 环与并发 | 0026依赖跨进程8轮竞争、0028独立事务有向环/双父/删除竞争、0029真实OAuth并发防环；本批真实传递parent环拒绝保留成功前缀 | 原生共同DB图锁而非门户锁；本批未重跑Go，复用未变原生冻结证据；其它数据库未运行时验 |
| 跨仓当前授权 | 三轮上下文与逐仓权限/单元；实际source降权、target降权、隐藏已有peer、Issue/PR单元关闭及双仓归档 | source write；parent/related target write、duplicate target read；整包隐藏，不泄漏部分图 |
| 部分应用 | 实际三步parent批次先移除/新增成功，第三步native409成环；verified/unknown/未派发逐项记录 | 第一成功不能授权后续继续，不续跑/自动回滚/补偿 |
| 不可确认/丢响应 | 丢弃实际native200；提交后真实peer撤权；单测无效响应/图或state变化/审计失败 | 503 UNKNOWN，不按当前边存在归因APPLIED；恢复read后仍unknown |
| 实际进程中断/重启 | 门户进程durable dispatch边界终止，3worker关闭/开启恢复；原生与门户实际重启；边不存在仍UNKNOWN | 记录先于派发；只读核对、不重放；凭据仅worker私有stdin |
| 确认与隐私 | UUIDv4精确确认、当前actor/repo/origin绑定、严格JSON/UTF8/query/GET/HEAD/Origin/CSRF、退出及reader读取他人operation404 | 独立typed operation表，既有dependency同UUID记录互不改写；不存token/标题/图 |
| 非关系内容保全 | 真实所有原始/新增Issue/PR标题正文state、PR merged、refs及非空既有依赖逐项保全 | 原生关系/门户不写正文引用、不删除对象、不把依赖当typed边 |
| 旧功能兼容 | 最终新实例：依赖9、guard-aware规划8、治理6、普通批量9；当前候选原完整贡献链以30项report为验收门槛 | 规划self REST夹具遵守共同守卫，不SQL制造环；失败/未运行及空壳exit0不能当通过 |
| 源码/制品保全 | 44旧索引/3339旧制品、36binary、29patch、原生clean c4d340b及上次freeze逐hash；840旧门户源仅3个入口/类型/示例开关有意改动 | 不改冻结目录、不重跑旧finalizer、不替换旧源码/binary/实例；新freeze后禁止编辑 |

## 证据归属与复用

- 任务1共同守卫：[原生依赖图冻结索引](../evidence/r02-dependency-graph-20261121-artifacts.csv)。共同模型在旧Web/API与新guarded服务之间生效。
- 任务2原生服务与门户：[0027冻结](../evidence/r02-reliable-dependencies-20261121-artifacts.csv)、[门户冻结](../evidence/r02-dependencies-portal-20261121-artifacts.csv)。本批源码/补丁不变并真实兼容复验，不冒称重跑全部Go或最早双进程实验。
- 任务3原生模型/服务：[0028冻结](../evidence/r02-structured-relations-model-20261121-artifacts.csv)、[0029冻结](../evidence/r02-structured-relations-api-20261122-artifacts.csv)。6完整Go包254顶层/484通过事件及原生真实OAuth11组在其阶段验证，保留全部失败。
- 门户decoder：[36制品冻结](../evidence/r02-relations-portal-context-20261122-artifacts.csv)。本批新增授权/HTTP/single/batch/durable恢复，43 typed/228相关/3515全服务与类型构建；真实typed OAuth12组以最终新开关实例为准。
- 本批新冻结位置 `.runtime/r02-relations-portal-20261122/`，由新finalizer校验当前验收、逐hash保全及实际PID/端口退出后生成新索引。最终签收与当前45目标状态只认[R02唯一摘要](../evidence/2026-11-20-r02.md)，不以此矩阵或测试数另增完成项。

## 不包含与持续限制

内容revision允许ABA；不是权限事件版本或跨数据库授权原子事务，图锁不使所有权限/state更新同事务。verified表示当时完整回读，未知恢复不推断业务事件归属。SQLite本地独立实例通过不代表所有数据库/多节点/生产验收。默认开关仍关；学校SSO排除，A/C非作者、UI及部署另验。R02.3 Project/列/卡片/无列成员、R02.4高级规划及其余原B目标保留，不因R02.2签收删减。
