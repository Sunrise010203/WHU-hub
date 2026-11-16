# 独立 Discussions：本人显式通知清理

> 2026-11-16后续：[受保护离线保留/导出/恢复候选](backend-discussions-notification-retention.md)及DISCUSSIONS_DB_PATH的managed-backup覆盖已新增代码，包含隐藏/失权记录的本地运维流程，但不开放在线admin收件箱或自动替换源库。下文“运维导出/恢复/备份整合尚缺”是本页原始验收时点；当前边界以新契约和[回执](evidence/2026-11-16-discussions-notification-retention.md)为准，真实停写采用/ACL/生产和非作者签收仍未完成。

F13 的限定后端扩展，建立在[持久站内通知](backend-discussions-notifications.md)之上。只删除明确选定的本人通知副本，不删除讨论内容、订阅、历史或其他收件人的副本。不新增依赖、scope、数据库表、迁移、开关或 UI；学校统一登录仍排除。

## API 与确认

`POST /api/portal/v1/repos/:id/discussions/notifications/delete`

```json
{"revision": 42, "notificationIds": ["00000000-0000-4000-8000-000000000001"]}
```

请求字段必须恰为 `revision` 和 `notificationIds`。revision 为当前讨论空间的安全非负整数；ID 数组必须为 1–100 个不同的小写 UUIDv4，保持用户选择顺序。拒绝空集合、重复、非法 ID、超量、查询参数和 actor/recipient 等附加字段，不接受“删除全部”“按年龄删除”或隐式筛选。

```json
{"revision": 43, "deletedNotificationIds": ["00000000-0000-4000-8000-000000000001"]}
```

调用者须有当前仓库 read 权限，并提供现有 CSRF/Origin。管理员没有代删能力。每条选中通知都须属于当前仓库、本人且当前可见；任一不存在、属于他人/别仓、关联隐藏 topic/reply/隐藏父树，则整批404，不返回哪条失败。已读与未读均可由本人显式选中删除。可见的锁定/关闭/分类归档内容仍可清理通知，不解除这些状态；仓库归档拒绝 POST，关闭讨论空间也不能绕过。

**删除通知副本不可撤销，无恢复 API。** A 应先读取当前通知，由用户明确选择并确认，再以最新 revision 提交；不是自动清理、已读即删除或关闭页面自动删除。每批可跨当前仓库多个可见 topic，不能跨仓库/用户。删除后重读分页、total、unreadTotal；旧事件不回填，订阅继续收取后续事件。原讨论内容应通过当前授权详情读取，不能依赖通知作为审计档案或历史正文。

## 原子性与失败边界

- 沿现有 schema4 的 `BEGIN IMMEDIATE` 和共享 space revision CAS：事务中先检查**全部**选中行，再按 space/recipient/id 删除，最后 revision 仅增加1。删除第二行或 revision 写失败，所有已删行一起回滚。不产生新的通知，不修改正文/历史/采纳/订阅。
- 事件 ID 可被多个收件人共享；DELETE 始终同时限制当前 recipient，不能按事件 ID 删除所有副本。正常收件箱与删除资格复用同一当前可见谓词，admin 也不绕过。
- 旧 revision409；使用新 revision 重复删除已不存在行404，不能伪称再次成功。没有持久 HTTP 幂等、自动重试、补偿或撤销。
- 提交前授权/身份/仓库绑定变化不写。COMMIT 确认丢失、提交后撤权/上下文变化、终 revision 冲突或审计回调失败：503 `DISCUSSIONS_WRITE_UNCERTAIN`，只返回 error，不返回已删 ID 或部分进度。此时可能已删除，先只读核对，不能补回或盲目重放。私人收件箱须由本人重新获权核对，不能声称管理员能代查。
- 本地 SQL 不与原生授权/审计组成跨库原子事务；ABA、末次观察窗口、整体 deadline/全局限流仍未解决。审计只记录动作、仓库/actor、revision 和所选 ID，无正文/title/login/token。

## 开关、容量、备份与尚未完成项

复用默认关闭的 `WEB_INDEPENDENT_DISCUSSIONS_NOTIFICATIONS_ENABLED`，依赖基础讨论和 governance；不用启用 tags/search/organization/history-restore。**新 API 不触发新的迁移**；已有1/2/3迁移到4仍必须停止全部写者、一致离线备份、显式升级，不支持旧二进制滚动混跑/在线降级。

100000 保留 recipient 行/space 的限制不变，已读也占容量。本人清理 N 条释放 N 行，不能把一个共享事件的其他副本也扣除。再次 fan-out 仍做完整容量校验；不足时413整笔业务回滚，不静默淘汰消息。没有提高上限或删除未选中记录。通知 API flag 关闭时，删除入口503，schema4仍为已有订阅记录原业务事件；不能把关 flag 当作解除配额或降级。

停全部写者后的一致离线备份/新路径恢复保留删除结果；恢复清理**之前**的旧备份仍可能恢复旧通知，这是恢复点语义，不是通知去重保证。

**这仅是本人可见通知的部分容量恢复，不代表运维闭环或生产可启用。** 隐藏记录、失去访问权或离校账号持有记录不能通过本接口代删；仓库/空间停用时也不能用来清空。管理员保留/导出/全量配额恢复、全站/跨通道可靠投递、UI、managed-backup 自动整合、非作者与生产签收仍待完成。C 的容量与保留方案仍是生产启用前置，不能提供绕过权限的直接删 SQL 建议。

## 验证入口

- `server/discussions-notification-cleanup.test.ts`：严格输入、exact100、隐藏树/本人隔离、共享副本、整批回滚、COMMIT ACK、真实双连接 CAS、100000行满额清理后继续投递、离线恢复/flag-off 与授权窗口。
- `npx tsx scripts/verify-collaboration.ts --discussions-notification-cleanup-portal`：在原通知真实 OAuth 链上额外验收本人 read/unread 选择清理、真实 admin 隐藏隔离、真实撤权、实际 HTTP 并发冲突和离线恢复。旧 `--discussions-notifications-portal` 模式不执行清理，仍单独回归。容量/SQL故障由 service fixture 验证，不冒称 OAuth 或生产负载结果。
- 最终冻结验收、原始失败与边界见[本批回执](evidence/2026-11-16-discussions-notification-cleanup.md)；全 B 状态以[当前台账](backend-b-current-status.md)为准。本接口不是完整 F13 或全 B 完成。
