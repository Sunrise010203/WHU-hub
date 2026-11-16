# B 两态Watch与Issue本人订阅后端

日期：2026-11-06。按[批准设计](superpowers/specs/2026-11-06-subscriptions-v2-design.md)与[计划](plans/2026-11-06-subscriptions-v2-backend.md)交付六接口；不是通知中心、F10或B全部完成。旧[三态NO_GO](backend-subscriptions.md)与证据保留，用户已明确批准两态替代，不宣称ignored原生写入被修复。

## 契约

前缀`/api/portal/v1/repos/:id`，成功均200，响应`no-store, private`：

| 方法/路径 | 输入 | 输出 |
|---|---|---|
| GET `/subscription` | 无查询/正文 | `{state:'none'|'watching'}` |
| PUT `/subscription` | `{state:'watching'}` | `{state:'watching'}` |
| DELETE `/subscription` | 无查询/正文 | `{state:'none'}` |
| GET `/issues/:number/subscription` | 无查询/正文 | `{subscribed:boolean}` |
| PUT `/issues/:number/subscription` | 无查询/正文 | `{subscribed:true}` |
| DELETE `/issues/:number/subscription` | 无查询/正文 | `{subscribed:false}` |

共享类型`RepositorySubscription`、`IssueSubscription`；[合成示例](contracts/subscriptions-v2.examples.json)不是生产数据。只处理当前登录本人，不接受userId/login或他人路径。请求ID须规范安全正整数；拒绝未知/重复query、非法枚举/未知字段、不允许的正文。PUT Issue不得发送`{}`。请求4KiB，适配器响应4MiB流式上限，超限不返回部分状态。

## 授权、404与原生状态

- 当前read即可调整本人偏好，不要求write/admin；归档仍允许。Issue先确认普通Issue，原生复用的PR编号404。外部其它仓库编号不构成访问授权。
- 原生路径由当前仓库ID解析的owner/name构造，用户名来自当前身份；校验稳定用户ID/login、ownerId/命名空间/可见性/归档标记及最后会话。撤权后不保留访问能力。
- **原生无Watch和无权都可返回同样的404 `not found`，不能靠正文区分。** 专用`readRepositoryWatch`只对固定GET保留真实404；真实403仍拒绝，普通`request`的403/404隐藏行为不变。只有符合已测404结构（精确message/url字段）并且前后当前仓库身份/授权复核均成功时才输出none；畸形404整体502，401/403/解析错误不转为空。
- 原生Watch200仅接受`subscribed:true,ignored:false`。合法ignored状态422，不假装none；缺字段/错误类型/非互补布尔502。Issue check接受互补布尔，返回其中subscribed，不返回ignored/原生URL/私有正文。
- 本人Watch原生PUT不发送JSON状态体，只使用真实普通关注能力；DELETE204后回读404。Issue首次PUT/DELETE201，重复200，必须回读相同目标状态。门户不暴露这些上游状态码差异。

`none`只表示当前没有仓库Watch记录，不承诺所有通知静默。Issue boolean不推导仓库Watch、参与/提及、全局偏好或实际通知投递；没有实现仓库ignored写入。

## 写入与错误

一次请求最多一次目标原生变更：校验资源 → 最后身份/授权复核 → 原生变更 → 状态回读验证 → 最后复核 → 私有成功审计。事件`repository_subscription.watch/unwatch`和`issue_subscription.subscribe/unsubscribe`仅含操作者/仓库/Issue编号及动作，不保存令牌、邮箱或正文。

- 400 `INVALID_SUBSCRIPTION`：输入/枚举/查询/编号错误。
- 401 登录/会话或身份变化；403 CSRF/Origin（未登录写请求也可能先触发CSRF）。原生权限隐藏及PR/资源404。
- 409 `SUBSCRIPTION_CONTEXT_CHANGED`：仓库身份/状态变化；409 `SUBSCRIPTION_WRITE_UNCERTAIN`：写入可能执行，但网络、异常状态/正文、回读、最后复核或审计无法确认。
- 413 请求/上游容量超限；422 `UNSUPPORTED_SUBSCRIPTION_STATE`或明确原生拒绝；502 `INVALID_SUBSCRIPTION_RESPONSE`或上游故障。
- 503 `SUBSCRIPTIONS_DISABLED`或上游暂态忙；开启后的demo422 `UNSUPPORTED_SUBSCRIPTIONS`。非法开关值导致启动失败。

不确定写入需要重新读取核对，不能盲目重试；无自动重试、反向覆盖或假回滚。明确原生401/404/422/503拒绝沿用安全协议。并发操作为原生最后写入者语义，多个HTTP请求不是权限/改名/偏好原子事务；最后复核不能承诺消除之后的所有权限竞态。没有缓存或第二套偏好数据库。

## 开关与验证边界

`WEB_SUBSCRIPTIONS_ENABLED=false`独立控制六接口，只在全新隔离夹具显式true；不访问实际`.env`或旧实例/凭据，不改变旧模块开关，不扩大产品OAuth scope。没有前端或生产部署，A/C非作者评审及生产批准仍PENDING。

本批服务测试277/277（原244＋新33），辅助28/28，构建/类型检查通过。包括针对Fastify不解析GET正文的实际失败回归：即使`request.body`为空，也会检查非空Content-Length/Transfer-Encoding并拒绝正文。完整隔离原生/OAuth联调最终结果及受测源码指纹见[证据](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/backend-subscriptions-v2-20261106.json)；未完成的检查不以旧报告替代。

最终夹具`.runtime/phase2-isolated-1793962540044`完整26组通过，保留原24组及1006文件Diff样本。新增原生4组与真实OAuth6组覆盖全部6接口：只读成员、本人/所有者隔离、真实PR别名、归档、撤权、CSRF、他人字段和GET正文拒绝均验证；这些是26组内的子分组，不另外累加。10份受测源码指纹匹配，19份旧JSON证据和186张历史截图未变。

首轮完整26组已通过，但收尾时发现并修复GET正文被框架忽略的问题，保存红灯/修复测试并从全新实例重跑最终完整流程。早期门禁“空与撤权404正文不同”的错误预期也已纠正并保留；实际正文相同，安全判断依赖独立当前授权而非正文差异。

独立43项浏览器套件不覆盖旧固定输出，未运行则标NOT_RUN；完整harness内的真实OAuth/UI检查另行记录。模型、OSV、验证器仅夹具mock，无真实Runner或项目代码执行。收件箱、未读计数、已读、推送/邮件、提及、忽略、自定义通知偏好以及B其它长期职责仍未完成。
