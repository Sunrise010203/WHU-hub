# 当前可见 Issue/PR 未读计数

## 接口与授权

`GET /api/portal/v1/notifications/unread-count`（支持空正文 HEAD）。独立
`WEB_NOTIFICATION_COUNT_ENABLED=false`，依赖 `WEB_NOTIFICATIONS_ENABLED=true`；
仅真实 Gitea 模式、当前本人会话及已核验通知 grant。沿既有五 scope 的
`read:notification`，兼容既有精确 write profile，但不新增或自动开启写授权。
拒绝所有 query、正文和 transfer-encoding。响应 `Cache-Control: no-store, private`。

```json
{"unreadCount":21,"coverage":{"scope":"visible-issue-pr","complete":true},"nonAtomic":true}
```

这是当前有权查看的 Issue/PR 未读线程数，不是全部通知类型、投递数或实时强一致总数。
不返回标题、仓库、排除数量、原生总数或窗口明细；旧通知列表响应完全不变。
无新 UI、缓存、索引、业务数据库、依赖或产品写入，不标已读/固定。

## 完整性与失败语义

- 每轮固定20条、最多6页，最多100条原生线程，必须读到实际空页；隐藏/排除线程也占预算。
- 两轮完整枚举的原生 ID/顺序/状态指纹、当前投影及仓库快照必须一致。跨页重复拒绝。
- 复用窗口的逐线程本人归属、当前仓库、当前讨论两轮核对；最后重新核验全部观察仓库、
  实际展示类型对应的 Issue/PR 单元及同 actor/token/grant/本地会话。
- `repository:null` 不读取其标题/地址；核验本人线程后排除。已支持窗口排除语义的
  Commit/Repository 不计入；未知类型、坏数据、访问失败不能转成零或部分成功。
- 100条加空第6页可成功；101条或未读到结束返回413 `NOTIFICATION_COUNT_LIMIT`。
  集合/上下文变化409；会话变化401；单元关闭422；坏上游502；开关关闭503。
  授权不足/资源不可见沿既有403/404语义。零只表示成功完成的可见 Issue/PR 集合为空。

## 实测依据与运行边界

真实 Gitea28.2.0 在成员撤权后仍保留21条本人线程，但仓库全部为 null；原生
`/notifications/new` 及原生列表总数不能作为当前可见数量。真实双 context OAuth 验证
21条跨页、本人隔离、归档、撤权后0、恢复后21及退出；全程零产品通知写入。
详见[回执](evidence/2026-11-13-notification-count.md)。

非跨 HTTP 事务快照；两轮及最后复核仍不能消除读后并发、ABA或随后撤权窗口。
最多12个列表 GET，加最多800个线程/subject GET（合计812），另有逐项身份/仓库授权调用；
最终最多100个不同仓库复核。四路并发仅约束单窗口阶段，不是全站限流。
既有单上游请求10秒/4MiB限制不等于整个计数 deadline、取消、每用户并发或容量保证。
不得接入自动轮询，C独立预算及非作者/生产批准前保持关闭。

## A/C 对接

- A：只展示明确的 `visible-issue-pr` 口径；413/409/失败不得显示0或旧计数冒充当前值。
  退出/换身份清状态。没有新计数 UI 验收，不启其它通知写入。
- C：复核实际 grant、撤权 null、本人线程隔离、请求放大及拟启用资源预算。
- B：本批仅新增1个限定计数能力，累计43→44个能力/修复子项；不是44个完整包。
  提及/忽略/自定义偏好、可靠投递及完整 F10/全B仍缺；学校SSO继续排除。
