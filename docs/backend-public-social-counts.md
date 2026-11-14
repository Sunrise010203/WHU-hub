# 他人公开普通用户的完整有界关系计数

> 2026-11-14另有独立默认关闭的[公开用户仓库动态窗口](backend-public-activity.md)，不是本关系接口的扩展或完整活动/贡献系统；本页旧批次范围保留其当时事实。

F11限定只读能力，复用[本人有界计数](backend-social-counts.md)的双方向双轮完整扫描及[公开来源窗口](backend-public-social-lists.md)的来源隐私约束。不使用原生profile计数、不把分页可见长度当完整总数，无关系写/新UI/DB/依赖；学校SSO排除，仅本地提交，不自动push/合main/部署。

## 配置与HTTP

严格`WEB_SOCIAL_PUBLIC_COUNTS_ENABLED=false`。开启同时要求`WEB_SOCIAL_PUBLIC_LISTS_ENABLED=true`与`WEB_SOCIAL_COUNTS_ENABLED=true`（继承social/lists依赖），不启`WEB_SOCIAL_WRITE_ENABLED`。原四OAuth scope不变，不增加权限。Demo422，非作者/容量/生产签收前关闭。

`GET/HEAD /api/portal/v1/social/users/:login/counts`，无query/正文/传输标记。login沿现有规范校验，允许大小写输入、返回规范来源名。返回`PublicSocialCounts`：

```json
{"user":{"id":2,"login":"sandbox-bob","name":"sandbox-bob","description":""},"followingCount":21,"followersCount":21,"coverage":{"scope":"visible-public-users","complete":true},"nonAtomic":true}
```

这是本批真实OAuth夹具的结果形状。user是**关系来源**，不是访问者；只允许他人public普通User。本人来源404，继续用旧`/social/counts`；旧本人接口没有user、旧窗口HTTP形状也不变。来源private/limited/组织/Bot/不存在404；访问者若作为关系成员，只有public普通User才计入，无本人隐私豁免。

两方向各独立最多100个原生账号（含被过滤项），按20条完整读取，必须实际空页终止；原生满100时仍读第6空页。重复跨页ID/大小写login、成员/排序/资料变化409；超过100原生账号413 `SOCIAL_COUNT_LIMIT`，不能过滤后硬凑进预算。有效空集返回0，失败不能假零或返回部分方向数量。

私有`Cache-Control: no-store, private`，HEAD同核验且空正文。关闭503 `PUBLIC_SOCIAL_COUNTS_DISABLED`；匿名/退出401；坏login/query/正文400，CSRF缺失POST可能403，认证且有效CSRF的POST404（没有写路由）。来源/关系/资料上游403/404按既有隐藏规则处理，429→503、坏JSON/UTF8/重定向/未知类型/损坏结构→502。成员profile实际404是已知删除可排除；403等未知失败是整次失败，不能假删除。最终已经计入的成员再404则拒绝，不悄悄降低数量。

## 完整观察与隐私

同actor/规范login/token/精确supported grant/会话贯穿请求。读取最小有效来源，绑定ID、规范名、投影资料、type和visibility的key。每次关系原生窗口读取前重新核验来源。每页三窗口夹两轮当前候选profile，过滤已知private/limited/非User/来源自身/实际删除成员，不输出成员列表或过滤原因。

following与followers完成为一轮，连续两轮窗口原生ID/login集合、排序、候选当前状态和投影均一致。随后逐个复核所有计入profile，访问者也必须保持public；最后重新读取来源并比对key、再同身份授权。空集也执行最终来源核验。只返回两个可见public计数和最小来源资料，不返回原生总数/排除数/成员身份或hasMore。

`coverage.complete=true`仅指100预算内实际空页完整枚举并经过当前过滤的口径，不代表原生全部关系总数，也不是事务/实时快照。存在ABA、跨请求和最终核验后的隐私变化。精确可见计数在小集合中可被差分推断关系变化；**不是关系存在性匿名化**。需要隐藏这类统计/差分信息的环境不得开启。

name/description为来源自填文本，不作为可信HTML/URL；客户端纯文本展示，禁用HTML解释和自动远端加载。不自动轮询，失败/退出/换身份清除私有计数状态，不拿旧值当当前值。

## 成本、验证与剩余

最坏原计数1072资源GET＋来源初始/72窗口前/最终74＝**1146固定资源GET**，另有大量当前身份检查；无整体deadline/取消/全站并发/速率/生产容量保证。HEAD同成本，C须独立预算。

全新虚构关系图原生20/1/0和完整drain21/21；来源private/limited列表仍可能200，门户不能依赖原生过滤。真实四scope双context验证空集、21/21含public访问者、对侧1/1、来源隐私404、private访问者排除、双方向实际取消和明确恢复、旧本人形状/HTTP/退出，产品原生API零写。100/101、请求内变化、token/grant等细节由服务夹具覆盖，不冒称都是真实并发联验。见[本批回执](evidence/2026-11-13-public-social-counts.md)。

新增1个限定能力，累计49后端能力/修复子项，不是49完整包。完整类型计数/更大图、完整主页/贡献、活动流/私有活动过滤、新UI/非作者/容量/生产以及F11/全B仍缺；不编造剩余总数或百分比。
