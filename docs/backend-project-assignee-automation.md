# R02.4 新成员明确负责人自动派发（本地候选）

承接[字段自动规则](backend-project-automation.md)和[0037原生空集合条件写](backend-project-assignee-conditional.md)，不改旧原生源码/补丁/binary，不push/合main/部署/替换实例/改A UI。学校SSO排除。

后续已增加独立默认关闭的[配置/状态/只读确认HTTP](backend-project-automation-http.md)，可供A消费，仍不托管凭据或启动worker。下方CLI专有描述保留原负责人worker检查点；通用规则、actor迁移和实际历史/燃尽仍未完成。

## 配置和触发

- 沿用默认关闭的自动化开关、原四scope、明确actor/repository/Project/stream/epoch及配置revision。配置只在操作员CLI中建立，没有公共HTTP、应用启动隐式worker或GET副作用。
- `--configure`的stdin可包含`"assignee":{"id":明确原生正整数ID,"login":"精确登录名"}`。必须同时匹配当前原生可分配列表；不按显示名、客户端推断或仅login选人。执行时再查可分配列表，原生事务还会核对目标用户身份、可分配条件及当前操作权限。
- 支持仅负责人策略：`defaults:false,iterations:[]`且提供assignee。不改字段也必须持久提交派发意图；不人为增加字段revision或建立空卡片。
- 更新配置不提供assignee即移除负责人规则，默认补缺/迭代可继续。暂停时应传完整要保留的配置；不是隐式PATCH。仅负责人策略若移除最后一种效果，应改为有效字段策略或保留负责人配置并停用，空效果策略拒绝。
- 只消费启用检查点之后的真实`membership.created`，不回填安装基线。暂停后按当前配置处理积压。实际成员行ID、Issue/PR稳定ID/编号/类型必须仍匹配；旧触发stale，不对重新加入的新成员行转写。负责人事件不再次触发本规则。

## 持久意图与派发

1. 可靠原生成员观察、完整字段投影及当前身份/权限前检通过后，SQLite同一事务提交字段补缺、规则位置和`applied`收据。收据的assignment包含完整精确请求：expected_revision、member_id、target_id、assignee_id、assignee_login，以及用于核对的number/kind。插入失败/字段验证/配置竞争整回滚。
2. 只有刚获得该事务收据的执行者进入派发。第二worker或重启只要看见`applied`/`unknown`即阻断，不把它当待重试队列。没有租约超时重放、重新生成条件、普通负责人POST fallback或补偿删除。
3. 再次复核完整原生观察、当前授权、配置和字段revision，然后仅POST一次0037条件端点。原生仅在实际集合为空时加一人；已有人工分配保留全部集合。失败即使发生在POST之前也保留UNKNOWN，待显式核对。
4. 严格解码真实HTTP字节、状态200、能力/缓存/内容类型headers、无重复键JSON、稳定ID及精确login、完整递增负责人ID集合、applied含义和完整嵌入membership。复用纯结构decoder，不伪造原生成员HTTP headers；除实际赋值目标的updated_unix外，Project/列/成员/其它Project成员关系/Issue正文指纹及状态必须保全。
5. 再GET实际Issue/PR负责人集合、核对目标类型/身份/login及集合，并复查原生成员、当前授权、字段/配置。终检成功才标verified；解析或终检失败为UNKNOWN。已解码的原生proof可随UNKNOWN保留，但不是原提交授权认证。

## 只读恢复

- `--status`及`--acknowledge`沿用当前完整权限及eventKey/字段revision/规则revision CAS。确认读取当前完整Project字段视图、目标原生成员上下文和实际Issue/PR负责人集合；不POST、不改字段或重放。
- resolution记录当前负责人ID集合及原始成员是否仍在，保留原intent、已有原生proof和priorStatus，并明确`originalAuthorizationCertified:false`。观察为空也可以确认；这是解除后续事件阻塞，不代表原操作成功。
- 原目标被删除、当前权限不足、完整观察失败或身份/login已不满足核对时拒绝确认，不凭404猜空集合。原生用户改名等变化可能需先明确处理身份问题；不能把只读确认用作扩大执行权限。
- 原生与字段库非分布式事务；本地字段可能已提交而原生未派发，也可能原生已提交但HTTP结果丢失。UNKNOWN不自动消除。最后观察窗口、ABA、请求放大和非持久通知交付限制不变，不承诺原生幂等、跨库或通知恰好一次。

## 验证范围与未完成项

专项包含byte decoder、Issue/Pull核对、持久intent/双连接、字段与意图整回滚、proof和只读确认；真实OAuth使用独立0037实例及原四scope，实际触发、暂停积压、双worker、权限撤销、独立进程中断/重启、写后未知和结果丢失均独立验证。最终数量和历史失败见本批冻结索引，不能用本契约当测试回执。

通用自动规则/公共配置HTTP/A消费、执行actor治理、门户SQL完整事件历史/实际燃尽、资源日历与其它高级规划及原要求联验仍未完成。本批只推进R02.4内部子步骤，45目标仍12 VERIFIED / 1 IN_PROGRESS / 32 TODO；全B目标active。
