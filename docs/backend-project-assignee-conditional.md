# R02.4 原生空集合负责人条件写（本地候选）

这是负责人自动规则所需的原生条件原语，不是已接入的自动分配worker或完整R02.4验收。沿用原四scope和旧membership协议，学校SSO排除，不替换旧实例/部署/push/合main/改A UI。

## 输入及事务边界

先使用当前授权可靠membership读取取得actor-bound完整revision，然后POST `/repos/{owner}/{repo}/projects/{id}/assignee/reliable`，JSON只有`expected_revision`、`member_id`、`target_id`、`assignee_id`和精确`assignee_login`。ID为原生稳定ID，不是编号或显示名。最多4KiB，未知/重复/转义重复键、非法UTF8、尾随JSON、额外query均拒绝；不提供force或省略revision回退。

共同Project/Issue事实锁下的同一原生事务重新核对完整membership、当前真实成员行、Issue/PR身份、开放且未归档的仓库Project、当前有效执行actor的Projects写和所选Issue/PR单元写权限。不能凭Code或Projects写替代Issue/PR写。目标用户必须当前有效、非组织、未禁用，稳定ID和精确login相符，并通过原生可分配/阻止关系校验。目标失去权限或改名均拒绝，不用旧列表缓存授权。

只在实际负责人集合为空时添加一人；已有任意负责人保留，不替换、不追加第二人、不创建comment/event。重复/异常/超过50行负责人集合整拒。成功添加沿原生负责人服务创建comment、更新时间及真实issue事实事件；赋值、comment、journal/序号在同一事务，任意失败全回滚。原普通UI/API负责人写点已共用事实锁，竞争在原生库串行化，而不是门户内存锁。

跳过仍会更新原生串行化锁计数；POST不是只读核对。

结果`capability:project-assignee-empty-v1`，响应头`X-Gitea-Project-Assignee:empty-v1`和`Cache-Control:no-store, private`；`applied`区分实际添加与保留既有集合，`assignee_ids`为完整实际集合，嵌入完整当前membership。失败不带成功能力header。后验只允许目标comment引起的更新时间变化，成员/列/其它Project归属/其它Issue内容、状态和时间仍须精确保留。

服务拥有自己的commit，拒绝传入外部事务，避免原生通知逃逸外层回滚；通知仅在实际commit后调用旧通知链。通知不是durable exactly-once交付：提交后崩溃可能未发送，通知失败不自动回滚已提交业务事实。

## 不保证与接续

该端点**不是幂等key或自动重试API**。拿到新的当前观察后再次调用可能保留已有集合，但不证明旧请求是否成功；如果旧分配又被人工移除，盲重试可能重新分配，因而禁止。配置版本、稳定事件、派发前持久intent、写后UNKNOWN及重启只读核对需要后续门户worker接线，不能拿条件端点代签。

共同锁保护成员/负责人事务竞争，不把权限更改、token生命周期、原生与门户SQLite说成授权原子或分布式事务；当前权限最后窗口和ABA限制不变。完整membership原容量/HTTP响应上限及未签生产容量不变。未增加原生迁移或新scope，旧GET和普通assignee端点均不修改。

本批11新增顶层通过，两种并发各20轮；18包全量后按最终6受影响包完整重跑去重合并为603顶层/1383通过事件，保留原6项Windows失败/1外网skip。37补丁精确重放、clean独立构建、fmt/Linux范围lint和Swagger检查通过；旧363路径/所有旧schema不变，仅增1route/2schema。3650服务、最终类型/构建通过，0失败/skip。

真实原四scope非admin OAuth原feed6组及新条件6组通过：Issue/merged PR、保留已有/双条件单赢家/普通人工API竞争、真实移出重加/旧revision拒绝、writer与目标协作者撤权/单元关闭/login变化拒绝、真实native重启后GET及明确新条件操作保持原分配。该POST不是只读恢复或幂等重试证明。首runner旧exe名、第二实例验证器误假定空assignees只能[]而非原生null、初始Go cleanup和Swagger模型注册失败均留存，未放宽产品条件。两实例已退出、5090/4890空闲。见[冻结索引](evidence/r02-project-assignee-conditional-20261123-artifacts.csv)。

尚未完成负责人自动worker、通用自动化、SQL完整历史/燃尽及其余高级规划。45目标12 VERIFIED / 1 IN_PROGRESS / 32 TODO，全B active。
