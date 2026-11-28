# 原生结构化关系（本地模型与可靠API）

R02.2任务3第1–2步，独立clean原生 `c4d340b5febb69c3821a1b321535975f16064b1a` / 0029，父0028 `deaf9f5`。**仅原生模型与可靠服务/API，不是门户单项/批量、durable UNKNOWN或完整R02.2签收**。现有文本cross-reference及依赖语义不改；只用于独立本地候选，未部署、未替换旧实例。

## 权威数据与语义

新原生 `issue_relation` 表保存稳定source/target原生IssueID、kind、actorID与创建时间；它是新typed关系唯一权威，不是门户影子图。

- `parent`：source子项→target父项，一个子项最多一个父项，链不可成环。
- `duplicate`：source重复项→target明确目标，一个source最多一个目标，链不可成环。
- `related`：对称关系，按ID较小端为source存一条；双向读取/移除同一边，不存双份。有向图规则不误拒绝对称相关三角网络。

Issue/PR节点均保留原生身份；三种关系和依赖图各自独立。不自动关闭/重开/合并，不修改标题正文/state、PR合并状态或依赖，也不因移除关系删除对象。替换父项/重复目标需明确先移除再新增。

## 模型原语与完整边界

`CreateIssueRelation`、`RemoveIssueRelation`及`GetIssueRelations`供后续可信服务调用；**模型不授予仓库权限，也不是可公开调用的可靠API**。新增在既有数据库共同图锁事务中重载actor和两端，拒绝self/非法类型/缺失端点；parent/duplicate检查source已有目标并沿target链检查最多1024个节点（逐节点重载对象并查询其完整出边），容量、dangling、旧异常环/多父均拒绝，不截断放行。显式移除可修复旧自边/环/多父，不自动更改旧数据。

完整读取source所有入/出typed边，500条完整返回，第501条拒绝且不返回部分结果。对称边唯一约束与canonical模型共同防重复；有向单目标由共同图锁内检查保护。该锁协调新typed边、依赖以及Issue删除，不把不同业务的图合并。删除Issue和仓库逐项删除入口在同一事务/锁下清理两端typed边，外层回滚同时恢复对象和关系。

迁移364只新增typed表/索引，重放保全已有新关系、旧依赖与引用。不能复制到未知上游版本或已有生产库直接执行，未来升级须重查迁移号冲突。

## 可靠服务/API

- `GET /api/v1/repos/{owner}/{repo}/issues/{index}/relations/reliable?target_id=ID`：严格唯一正整数候选，无其它query或body。返回`capability: issue-relations-guarded-v1`、`X-Gitea-Issue-Relations: guarded-v1`、`Cache-Control: no-store, private`。
- `POST`同路径，严格JSON `{target_id,type:parent|duplicate|related,operation:add|remove,expected_revision}`，4KiB上限，拒绝未知/重复字段、尾随文档和query。不回退依赖或旧通用写。
- 上下文包含`issue`、`target`的稳定ID/repoID/owner/repository/编号/Issue或PR种类/标题/状态，`relations:[{type,source,target}]`完整入/出typed边（按type/sourceID/targetID排序），当前两个仓库归档标志、`revision`和`complete:true`。`children:{open,closed,total}`只从完整parent入边的当前状态派生，不存第二份状态或级联关闭。节点形状复用既有IssueDependencyNode，不复用依赖能力。
- 从数据库重载当前actor（active、非禁登录/组织），对源、候选和所有已有端点逐个检查当前仓库/Issue或PR单元权限。隐藏、dangling、未知存储kind、超限整包拒绝，不返回部分图或私有细节。GET连续两轮完整上下文revision一致才返回。
- 写源当前write；parent/related还要求候选当前write，duplicate候选read即可；两个选择仓任一归档不可写，但允许完整只读核对。先共同数据库图锁，再重载当前授权/内容revision、模型增删和精确完整回读，同一事务。只允许本条canonical边及派生children按预期变化，trigger修改标题等会整单回滚。
- revision是actor绑定的可见内容hash，允许ABA；不是权限事件版本、跨数据库授权原子事务或幂等证明。提交后失权/HTTP丢响应仍可能未知，不能从当前边归因成功，不自动重派/补偿。
- 400非法命令/JSON/选择，404不可用或当前无权，409上下文/归档/单目标/重复/环冲突，413请求或完整图容量；错误不携带隐藏端点详情。

## 验证与未完成项

本批6个完整相关Go包 **254顶层/484通过事件**，零失败/跳过；其中模型/删除/迁移原证据仍保留。500/501整包读取/新增回滚、未知kind/dangling、当前禁登录/单元/授权、外层事务及写后trigger回滚由单测验证，不冒称真实大容量业务写。fmt、配置Linux相关lint、两次Swagger稳定生成/validate/check、独立clean编译与29补丁顺序重放通过；其它数据库未运行时验证。

全新原四scope真实OAuth **11组**通过，非admin writer/reader，三类型跨仓、Issue和PR双向源/目标增删、related反向移除/三角、独立单目标/防环、实际子项state/失权/归档/单元与stale、真实并发防环及实际原生重启持久化、非空既有依赖/正文/状态/PR合并/refs保全。前一全新实例亦11组通过（最终实例额外覆盖Issue→PR写）。旧依赖9/规划8/治理6/批量9真实兼容、3472全服务及类型/Vite构建通过；原完整贡献30链本批未重跑。

0028父候选真实新GET为404的RED、服务/handler行为RED及Swagger/夹具失败历史均保留。父子进度首次真实夹具将“要关闭的子项”设为仍有开放依赖的任务，触发既有关闭规则；改为其它任务持有非空保全依赖后通过，不修改产品关闭规则。原生服务/API没有门户消费者、批量或durable UNKNOWN；继续任务3第3–4步，旧通用依赖写NO_GO仍保持。[执行清单](plans/2026-11-21-r02-structured-relations.md)、[R02唯一摘要](evidence/2026-11-20-r02.md)。
