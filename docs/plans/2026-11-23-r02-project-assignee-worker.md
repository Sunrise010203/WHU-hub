# R02.4 自动负责人派发与只读恢复执行清单

承接已批准任务3、原生0037条件端点及字段worker，不另开审批、不派子代理，仅本地，不push/合main/部署/替换旧实例/A UI，学校SSO排除。原生0037、37patch及既有冻结不得修改。

1. 在现有策略中增加可选明确负责人稳定ID/login；配置仍绑定actor/repo/Project/stream/epoch和revision，只处理之后真实membership.created，旧行stale不转写。可仅负责人策略，旧字段策略不变。CLI明确选择或移除配置，沿用默认关闭总开关和真实当前可分配列表；目标权限在原生事务中再次校验。
2. SQLite同事务提交字段补缺、规则位置及带精确条件请求的applied派发意图；没有字段变化也不得跳过持久intent。只有刚取得该收据的执行者可派发一次，其他worker及重启看到applied/unknown一律阻断，不盲重试/补偿。配置/字段并发、意图写失败整回滚；派发前最后复核失败也留未知以待明确只读确认，不重放。
3. 新strict byte decoder核对0037能力/状态/headers/JSON和完整嵌入membership；抽取纯membership结构decoder复用，不伪造成功HTTP headers。核对所有稳定ID/login、完整有序负责人集合及applied语义、成员/其它Project/内容状态保全；仅允许实际目标comment更新时间改变。无旧POST fallback。派发后实际赋值GET及授权/字段/配置终检，任何失败UNKNOWN；不称分布式或授权原子。
4. acknowledge仅完整当前GET观察和CAS，记录当前负责人集合、保留旧意图/proof/priorStatus及originalAuthorizationCertified:false，不POST、不改字段、不重放。独立进程恢复和真实提交后撤权/正常轮询/暂停积压/双worker/旧成员及原字段规则回归，全部真实OAuth；原生幂等和通知恰好一次不代签。
5. 先decoder及持久intent行为RED，再GREEN、专项/全服务/类型构建和真实OAuth，保全898旧源/37patch/所有旧制品与binary后独立冻结、本地提交。通用自动化、配置公共HTTP/A消费/actor治理、SQL历史/燃尽和其它高级规划/32 TODO仍继续，45目标12 VERIFIED/1 IN_PROGRESS/32 TODO，全B active。
