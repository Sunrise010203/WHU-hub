# R02.2 任务3：原生结构化关系执行清单

**Goal:** 完成真实子任务、重复/关联（含PR）及相应单项/批量，不以正文引用、依赖或操作记录冒充关系真相。

**当前：第1–4步已本地B/API验证；R02.2完整原目标核对通过，NOT_DEPLOYED。** 原生clean `c4d340b`/0029及29补丁、6完整Go包254顶层/484事件、真实原生OAuth11组冻结不变，本批未重跑Go。门户43 typed/228相关/3515服务及类型构建、最终真实typed OAuth12组与旧依赖9/规划8/治理6/批量9/完整贡献30通过；当前授权/HTTP/单项/20条批量及durable UNKNOWN已接，包含实际中断/重启与零重派。详见[门户清单](2026-11-22-r02-relations-portal.md)、[全原要求核对](2026-11-22-r02-relations-final-audit.md)与[R02摘要](../evidence/2026-11-20-r02.md)。45目标11 VERIFIED/0 IN_PROGRESS/34 TODO、历史102/main74不加数。旧NO_GO、默认关闭及不push/合main/部署保持；下方阶段过程保留。

**Architecture:** 沿已批准独立原生扩展路线，从clean `8aa20ae`创建新候选`r02-structured-relations`，不修改任何旧源码/binary/冻结制品。现有`models/issues/issue_xref.go`来自标题/正文/评论解析并生成引用事件，未发现明确父子/duplicate/related权威模型；新增原生typed关系表是这些新业务的唯一权威，不是门户影子表。门户只消费能力证明、完整上下文与受控写；复用durable dispatch模式，不缓存关系或可重放凭据。

**Tech Stack:** 既有Go/XORM/SQLite、Fastify/TypeScript、原四scope OAuth。仅本地，不push/合main/部署/替换旧实例/A前端/生产启用；不派subagent。

## 语义与最小边界

- `parent`：source是子项，target是父项；每个source最多一个明确父项，链不可成环。`duplicate`：source明确重复于target；每个source最多一个目标，链不可成环。两种图独立，不把依赖/阻塞混为父子或重复。所有节点保留原生Issue/PR种类。
- `related`：对称关系；按两个稳定原生ID canonical顺序存一条，逆向读取/移除指向同一条，拒绝self和重复。对称相关网络可有三角关系，不误按有向父子环拒绝。
- 添加/移除不改标题正文、state、PR合并状态或既有依赖，不自动关闭/重开/合并重复项，不因移除关系删除对象。状态来自当前权威对象，父子进度由完整当前子项状态派生，不存另一份状态。替换父项/重复目标需显式移除再新增，不隐式转移。
- 模型层沿既有共同数据库图锁协调关系变更（与依赖共用协调点但独立边）；服务层另做全部端点当前权限、归档、单元、身份和revision检查。不得把模型测试冒称完整授权或可靠API已完成。
- 有向链检查有界且完整，旧异常环/多父或容量拒绝新附件，可明确移除修复；无自动数据修复。删除Issue/仓库必须与关系清理同一事务/协调边界，防止新增与删除并发留下dangling关系。

## 1. 原生模型/迁移（实现与定向/相关验证通过）

文件：新候选`models/issues/relation.go`、`relation_test.go`、空fixture、`modelmigration/v29/v364.go`及测试/迁移清单；必要删除入口最小接入。

1. 先提供可编译最薄模型并运行行为测试：三种类型与Issue/PR双向读取/移除、self/重复、单父/单重复目标、传递环/跨仓、事务回滚和内容状态保全。保留失败源码/测试/日志，缺方法编译失败不当业务RED。
2. 实现canonical对称边、源唯一目标、完整有向链检查、同数据库图锁下重载端点与写入。补边界、旧异常修复和独立事务竞争测试。
3. 迁移只加独立typed关系表，重放不改旧依赖/引用/既有新关系；补Issue/仓库删除与并发清理测试，再运行模型/迁移/删除相关回归、fmt及相关lint。

## 2. 原生可靠服务/API（实现与本地局部验收通过）

新`GET/POST /api/v1/repos/{owner}/{repo}/issues/{index}/relations/reliable`，明确能力`issue-relations-guarded-v1`与新header，不复用依赖能力。GET显式`target_id`，上下文完整覆盖source所有入/出typed边及选择对象；每个节点当前授权/单元/身份独立检查，隐藏/dangling/超限整包拒绝。POST严格`target_id,type,operation,expected_revision`；源当前write，parent/related再要求对端write（影响其层级/对称网络），duplicate目标至少read；归档端点不修改。所有读取/回读遵循相同隐私规则。

写入先共同图锁再加载当前actor/对象/权限/内容revision，调用模型后精确完整回读同一事务。内容revision允许ABA，不宣称权限写原子或幂等。失败先行测试覆盖当前撤权/单元/归档、外通道图变化、隐藏既有端点、状态变化、容量、回滚和并发；更新Swagger并独立clean构建/补丁顺序重放后才真实运行。

## 3. 门户当前授权、单项/批量与UNKNOWN

新增默认关闭独立开关和严格decoder/HTTP，不变旧只读关系入口。选择为`kind,number,targetId,type,operation`，1–20唯一明确关系；single是一项batch。预览绑定当前actor/token/grant/origin、全部仓库及完整上下文；每步只推进本批已知边，不吸收外部状态/图变化。复用显式SECURITY_DB_PATH独立operation表，不在依赖operation表混写其它命令。

先行为RED后实现；严格UUID/确认/CSRF/Origin/GET/HEAD/JSON。持久dispatch边界前后结果分类、部分停止、丢响应/重启UNKNOWN与flag-off只读恢复遵循可靠依赖已批准边界，不自动重派/续跑/补偿，不从当前边归因已应用。反向入边和多种关系同批更新也须测试。

## 4. 真实验收与签收

原四scope普通非admin actor、Issue/PR、跨仓、三种关系单项/批量、实际循环/撤权/归档/状态/单元、丢弃真实成功、实际进程中断/重启、重复UUID零派发、内容/refs/依赖保全；复验旧依赖9/规划8/治理6/批量9及贡献。保存新baseline/失败/最终证据和旧制品逐hash保全，冻结后不编辑。任务3和任务1/2完整原要求均有证据才评估R02.2 VERIFIED；此前45目标10 VERIFIED/1 IN_PROGRESS/34 TODO与历史102/main74保持。
