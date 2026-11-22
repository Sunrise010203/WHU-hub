# 门户结构化关系契约（仅响应decoder基础）

R02.2任务3第3步的首个局部步骤；沿已验证0029原生 `c4d340b`，不修改其源码或binary。**没有门户当前授权整合、HTTP路由、单项/批量写、operation表或UNKNOWN恢复**，不能作为写能力启用证明。

`parseRelationContext`消费原生`relations/reliable`成功响应的原始字节，不从URL识别对象、不回退依赖或正文引用：

- 只接收200、独立`X-Gitea-Issue-Relations: guarded-v1`、JSON Content-Type与`no-store, private`。缺能力422，其它无效响应502；错误不带私有端点内容。
- 8MiB字节上限、严格UTF-8、完整JSON及重复键拒绝（含转义同名键）、尾随文档拒绝、精确字段和类型。新typed边每条有两个节点形状，字节限额独立于500条原始边限额。
- 独立选择绑定源repoID/owner/repository/编号/Issue或PR种类与候选原生ID。每个节点严格正安全整数/种类/state/文本；同ID内容、同repoID路径、同路径repoID、同仓编号与ID必须一致。复用DependencyNode仅是身份数据形状，不复用依赖能力或授权。
- 每条边必须与源相邻，仅允许parent/duplicate/related、精确source/target字段。按type/sourceID/targetID严格唯一升序，related按ID canonical方向；500条完整接收、501拒绝，无部分结果。
- children的open/closed/total必须逐一等于完整parent入边当前状态推导结果。两个选择节点同仓时归档标志必须一致；归档/closed可保留供后续当前授权只读核对。
- legacy self/多父/有向环不被decoder擅自清洗或宣称全图DAG；支持完整读取后显式修复。图防环仍是原生共同模型，decoder不授予写权限。

当前单测覆盖无权占位、身份混用、无关边、重复/无序/逆向canonical、500/501、伪造父子计数、状态/归档及原始字节边界。真实原四scope11组使用独立夹具选择，每个成功GET/POST上下文（含并发成功）都走decoder；仍直接调用原生写，**不是门户写消费者**。原生服务/API签收见[原生契约](backend-native-issue-relations.md)，下一步见[门户执行清单](plans/2026-11-22-r02-relations-portal.md)。

revision只校验原生格式，不冒称权限事件版本/ABA保护或授权原子事务；后续预览/确认/派发必须重新检查全部当前授权。默认关闭开关、20条有序批量和独立durable派发记录仍需开发，不重派/续跑/补偿未知结果，不从当前边归因已应用。仅本地，不push/合main/部署/替换旧实例/A UI；R02.2仍IN_PROGRESS / NOT_DEPLOYED。
