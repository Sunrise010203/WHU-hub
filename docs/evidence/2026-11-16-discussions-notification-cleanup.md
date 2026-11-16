# Discussions 本人显式通知清理验收回执（2026-11-16）

## 结论与边界

- 基线 `62594ba`，计划 `635bad1`；最终冻结受测源码 `b8bc7e5ac0a48b01b34f5d956865c37937b25a4a`，新增29专项/920相关/2930服务、TypeScript/构建与工作台4全部通过。累计 **90→91 个限定后端子项**，不是91完整包、完整F13、全B或非作者/生产签收。
- [契约](../backend-discussions-notification-cleanup.md) / [计划](../plans/2026-11-16-discussions-notification-cleanup.md) / [原始归档](discussions-notification-cleanup-20261116/README.md)。所有最终验收从冻结源码重新执行，探索不代替最终绿灯；799份冻结源码与3937份旧证据逐字节保全。
- 十二条冻结链全部通过：原生4、新清理OAuth13、旧通知9、标签9、恢复8、搜索8、组织9、治理10、基础8、batch-plan9、fields9、Wiki7。见 [runs](discussions-notification-cleanup-20261116/runs.json) 和 [摘要](discussions-notification-cleanup-20261116/summary.json)。工作台是既有页面回归，无新通知 UI。

## 已验证的业务与安全

1. 当前read本人明确选择1–100个不同UUID；整批验证所有当前可见行才删除，shared revision仅+1。未读也必须明确选择，没有自动淘汰。其他收件人的同事件ID副本/原文/历史/订阅保持，旧事件不回填。删除不可撤销。
2. 他人/别仓/不存在/隐藏topic、reply或父树任一失败，整批404无部分删除；admin无旁路。严格输入与Origin/CSRF、会话退出、maintenance、仓库归档/no-store/Vary-Cookie均验证。
3. exact100真实通知分页选择；100000满额SQL fixture中原业务413回滚，清理本人2行后新事件可向两收件人事务投递并回满100000，其他记录不淘汰。第二次DELETE失败与revision失败整回滚，真实COMMIT后丢ACK报告未知而实际删除保留。两SQLite连接共享CAS；停机备份恢复/flag关闭不复活删除、仍保留其它副本并记录后续事件。
4. 新真实OAuth13组包含原通知9组及清理4组：实际read/unread两行清理、真实admin隐藏与混合集合拒绝、清理提交前/后真实撤权、实际HTTP新事件竞争409、停机备份/新路径恢复/flag关闭持久删除。七次实际原生撤权中清理新增两次；提交后未知由本人恢复授权核对，不让admin代看私人状态。产品原生API **1496次，全GET**；64条ID-only审计，页面错误为空，原生Issue/PR/refs保全。
5. 完整旧链单独执行；schema4无新迁移/表/flag/依赖/scope。全程仅隔离实例，不停止旧服务、不强停其它进程；实例关闭与端口核验见[清理记录](discussions-notification-cleanup-20261116/cleanup.json)。

## 原始失败保留

- RED：旧store动作400和缺失路由404；初版TypeScript因对`input.action`的predicate不能缩窄整个union失败，改用现有显式discriminant分支。
- 新夹具初版在100回复之后再加第101条触发原有上限，并遗漏原生仓库created_at；改为后续topic-edit通知、补齐真实仓库绑定，未放宽产品限制。
- 匿名/退出后POST初版期望401，实际既有CSRF门禁先拒绝403；保留403并单独断言退出后GET401。完整失败日志随归档保留，没有把失败改写为成功。

## 不能据此宣称完成

本人可见通知删除只是**部分容量恢复**。隐藏、失权或离校收件人记录仍不能代删；自动保留/导出/运维全量配额恢复未交付，不解除满额阻塞原业务的生产门禁。无撤销/持久HTTP幂等/跨库原子授权或审计/全局限流/deadline/生产负载保证。关flag仍投递但不能清理；恢复清理前旧备份可恢复旧记录。

举报、跨仓索引/高级组织、全站与跨通道可靠通知、UI/managed-backup自动整合、Wiki与其余F域、非作者与生产签收继续待办。学校SSO排除；仅本地提交，未push/main/部署/生产启用/操作真实库，全B目标active。

## 证据完整性

原始日志/JSON及[SHA256SUMS](discussions-notification-cleanup-20261116/SHA256SUMS)保留；旧证据和浏览器报告原字节复核、归档Git索引原字节与文档链接校验。无真实env/ini/数据库/密码/session header归档；文本秘密模式扫描通过不是普遍秘密安全保证。
