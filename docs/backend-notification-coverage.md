# B / A 审查 F06：通知窗口覆盖与有界并发

2026-11-11；用户明确选择方案二。基于本地 `8f0a504`，不表示全 B、全通知中心或独立 A/C 签收完成。原接口历史见 [通知读取](backend-notifications.md)。

## 调用及兼容

旧调用完全保留 `{items,page,hasMore}`，仅整页成功；repository:null 仍整体404，不支持类型仍整体422。新调用必须显式协商：

```http
GET /api/portal/v1/notifications?view=unread&page=1&coverage=window
```

```json
{
  "items": [],
  "page": 1,
  "hasMore": true,
  "coverage": { "scope": "native-page", "complete": false }
}
```

以上表示当前原生满20条的窗口没有可展示项，但不是“没有通知”。`complete:true` 只代表本次原生窗口的所有条目都已核验并输出，不代表全部通知或所有支持类型已经扫描。空原生页 complete=true；发生可省略项则 false。无 omitted/count/reason/被省略资源编号及链接字段。

`hasMore` 由原生本页数组长度等于20决定，不受过滤后长度影响；不预取、补扫或凑满，下一页仍可能空。无总数/未读总数、跨页快照或稳定排序保证。view只允许unread/all，page为规范1–10000；coverage只接受字面window，未知/空/重复均400。旧调用不增加coverage字段。GET/HEAD正文拒绝、no-store/private 和 Vary:Cookie 保留。

## 唯二省略规则

1. 原生 `repository:null`：必须有安全正整数ID、有效布尔unread/pinned及时间，且两轮本人线程GET匹配ID/状态/时间和同样null；最后一次subject读取之后第三次核对该线程。不读取或输出残留subject，也不请求已失权仓库。
2. 明确的 `Commit` 或 `Repository` 类型：列表结构、非空有界URL字段、本人线程两轮、当前仓库ownerId/namespace/visibility/archived及最终read权限都须通过，只省略不支持的展示内容；不访问subject URL，也不输出其内容。

普通403/404、网络/上游5xx、401、grant失效、未知类型、损坏/重复/超限、仓库或subject途中变化**不属于省略规则**，继续整页失败。没有catch后跳过条目的降级。受支持项初读可见但途中撤权/脱敏时仍失败，不能临时变成省略项。空页/全省略页同样检查最终会话。

不提供遗漏计数和细分原因是为缩小披露面，不意味着零信息侧信道：complete=false本身表示本人原生窗口存在不可展示项；已知原生满页时可能推断省略数量。该模式只向已授权的当前收件人开放，不能用于他人查询。

## 并发与限制

- 初次投影、第二轮一致性、最后仓库复核各最多4worker；阶段之间有屏障，输出保留原生顺序。失败停止派发新条目，等待已经开始的worker完成后再返回错误；不让底层请求悄悄留在成功/错误响应之后。
- 不同条目并发失败时返回先观测到的错误，不承诺旧串行读取的错误优先级；仍是整页失败，无任何已验证条目的输出。
- 所有逐读取原生身份检查和三轮仓库授权保留，未修改app认证、access或已读写入器；没有跨请求缓存、权限缓存或授权fallback。
- 20条正常同仓fixture仍285次native GET，其中144次/user、60次仓库、40次线程、40次subject和1次列表。这里只缩短串行等待，不宣称解决所有请求放大。请求数/真实容量及跨请求限流仍需后续专项，不伪装成降载。
- 上限是单请求阶段内4worker，不是全站/每用户预算；没有新增整页硬deadline或客户端断开取消，原单上游10秒/4MiB限制不变。跨服务TOCTOU仍存在，最终复核不是原子授权快照。

## A 前端与写后核对

`src/Notifications.tsx` 显式请求window并严格校验coverage、完整性与hasMore关系；协议缺失/错误不自动退回旧模式。部分结果有笼统不完整提示及“本页可展示N条”；全省略页使用“本页没有可展示的通知”，允许按hasMore翻页。刷新、身份/视图/分页变化、离页、退出仍清私有标题并阻止晚到结果覆盖。

已读POST的expected/confirm、CSRF、nonAtomic限制及未知结果不重发语义未改；写后第一页只读核对继续请求旧严格模式，找不到不等于写失败。新模式不做自动已读、删除、重试写入或清理原生历史通知。

## 开关与验证边界

沿用 `WEB_NOTIFICATIONS_ENABLED` 默认false，不增加或放宽scope，不改真实.env/数据库或旧服务。本批不会自动推送、部署或开放生产。原生门禁验证脱敏和Issue/PR混合窗口；Commit/Repository分类与故障/并发撤权由合成测试证明，不冒称真实原生已生成这两类通知。原生OAuth测试为API-only，浏览器UI回归使用受控transport；不能拼称真人双角色全业务验收。

运行与证据见 [本批回执](evidence/2026-11-11-notification-coverage.md)。可靠投递、偏好/邮件、整页资源预算以及总表其它B职责继续保留。
