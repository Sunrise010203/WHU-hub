# 门户结构化关系契约

沿已验证0029原生 `c4d340b`，不修改其源码或binary；门户增加当前授权、单项/20条批量与独立durable UNKNOWN。**仅本地 B/API，默认关闭，非A/C UI或生产启用证明。** 原始decoder阶段及后续验收分别见[R02唯一摘要](evidence/2026-11-20-r02.md)。

`parseRelationContext`消费原生`relations/reliable`成功响应的原始字节，不从URL识别对象、不回退依赖或正文引用：

- 只接收200、独立`X-Gitea-Issue-Relations: guarded-v1`、JSON Content-Type与`no-store, private`。缺能力422，其它无效响应502；错误不带私有端点内容。
- 8MiB字节上限、严格UTF-8、完整JSON及重复键拒绝（含转义同名键）、尾随文档拒绝、精确字段和类型。新typed边每条有两个节点形状，字节限额独立于500条原始边限额。
- 独立选择绑定源repoID/owner/repository/编号/Issue或PR种类与候选原生ID。每个节点严格正安全整数/种类/state/文本；同ID内容、同repoID路径、同路径repoID、同仓编号与ID必须一致。复用DependencyNode仅是身份数据形状，不复用依赖能力或授权。
- 每条边必须与源相邻，仅允许parent/duplicate/related、精确source/target字段。按type/sourceID/targetID严格唯一升序，related按ID canonical方向；500条完整接收、501拒绝，无部分结果。
- children的open/closed/total必须逐一等于完整parent入边当前状态推导结果。两个选择节点同仓时归档标志必须一致；归档/closed可保留供后续当前授权只读核对。
- legacy self/多父/有向环不被decoder擅自清洗或宣称全图DAG；支持完整读取后显式修复。图防环仍是原生共同模型，decoder不授予写权限。

decoder单测覆盖无权占位、身份混用、无关边、重复/无序/逆向canonical、500/501、伪造父子计数、状态/归档及原始字节边界。前批真实原四scope11组全部109个成功GET/POST（含并发成功）经过decoder；该批只直接调用原生写。本批另验真实门户入口，不能混算为同一验收。原生规则见[原生契约](backend-native-issue-relations.md)，实现清单见[门户执行清单](plans/2026-11-22-r02-relations-portal.md)。

## 开关、当前授权与HTTP

- 独立 `WEB_ISSUE_STRUCTURED_RELATIONS_ENABLED=false`；不能复用旧只读 `WEB_ISSUE_RELATIONS_ENABLED`，也不开放旧通用关系/依赖写。要求原四scope、当前OAuth会话、真实0029能力。Demo不模拟写。
- 启用需显式持久绝对 `SECURITY_DB_PATH`，不能位于public/dist/自定义静态根；生产不接受memory。关闭后已有operation仍用只读数据库恢复，不能因关闭而公开记录。
- `GET /api/portal/v1/repos/:id/{issues|pulls}/:number/relations/reliable?targetId=ID`：当前完整上下文。只接受唯一query，无body；HEAD继承只读，不派发。
- `POST /api/portal/v1/repos/:id/issue-relations/preview`：精确 `{edits}`。每项精确 `{kind:issue|pull,number,targetId,type:parent|duplicate|related,operation:add|remove}`，1–20项，不截断；原选择与真实canonical边均不得重复。
- `POST .../issue-relations/apply`：精确 `{operationId,edits,expectedRevision,confirm:true,nonAtomic:true}`，小写UUIDv4；revision来自同一actor/选择的完整preview，不是上述GET的只读revision。
- `GET .../issue-relations/operations/:operationId`：原actor、原repo和原origin绑定，当前read核对所有端点；失权/其他actor404，不返回记录。恢复不要求write，但仍需原四scope当前有效会话。
- 写请求均受Origin/CSRF及会话检查；16KiB严格UTF-8/重复JSON键/尾随文档/未知字段和多余query拒绝。响应no-store/private，错误不含私有标题或隐藏图。
- 三轮完整原生观察及逐仓当前授权，绑定actorID/login/token/grants、native origin与所有repoID/ownerID/type/path/创建时间/visibility/权限/功能状态。所有已有边端点独立read及Issue/PR单元检查；源write，parent/related候选write，duplicate候选read；源和候选任一归档不写（含no-op）。

## 批量与未知结果

- 单项就是一项batch；有序逐项写，每项派发前后重新观察与授权。只在本批预期图推进明确typed边和派生children，不吸收外部边、标题或状态变化。全部no-op422；混合no-op记录unchanged。显式移除旧parent再新增另一parent可换父，不隐式转移。
- 原生POST精确绑定当前端点、type、operation、expected_revision，严格解码并完整回读，审计后再观察；循环或其它部分应用/不可确认立即停止，不续跑/补偿。parent/duplicate有向防环由原生共同模型保证，related允许三角。
- 独立 `issue_relation_operations` 表与既有dependency intent命名空间分离。仅UUID、actor/repo/origin hash、确认digest、必要稳定选择、步骤状态及时间；无token/正文/标题/影子图。durable dispatch先于原生请求。
- 步骤 `verified|unchanged|unknown|not_dispatched`，批次 `completed|stopped|unknown`；跨进程遗留running/dispatching只读映射UNKNOWN。verified是当时核对事实，不保证当前图未变化；operation同时返回当前完整只读上下文，不能把两者混为一次原子快照。
- 重复UUID相同确认只读原操作，零再次派发；相异确认409、其它actor/repo/origin404。提交后丢响应/撤权、实际进程中断、原生及门户重启、开关关闭后均不重派，不从当前边存在或不存在归因APPLIED。
- revision绑定当前可见内容与actor，不是权限事件版本、ABA保护、幂等业务写保证或跨数据库原子授权事务；共同图锁也不代表权限写与关系写原子。全批非原子，未知需人工只读核对。

仅本地，不push/合main/部署/替换旧实例/A UI；生产NOT_DEPLOYED，旧通用依赖写NO_GO保持。
