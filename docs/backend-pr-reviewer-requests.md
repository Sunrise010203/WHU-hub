# PR 个人审核人请求

2026-11-10，延续用户批准的B全量计划。本批是**请求谁来审核**的元数据生命周期，不是提交审核/批准，不解决既有审核草稿隔离问题，也不是完整F06。

> 2026-11-14新增独立默认关闭的[团队/个人统一入口](backend-reviewer-management.md)。旧路径不扩输出，遇团队仍422；这里保留旧契约。

## 读取与候选

```text
GET /api/portal/v1/repos/:id/pulls/:number/reviewer-requests
    ?headRepoId=<ID>&base=<完整40位SHA>&head=<完整40位SHA>

GET /api/portal/v1/repos/:id/pulls/:number/reviewer-requests/candidates
    ?headRepoId=<ID>&base=<完整40位SHA>&head=<完整40位SHA>[&page=1]
```

严格字段白名单，ID正安全整数，拒绝前导零/重复/数组/原生URL/短SHA/额外owner。SHA输入规范为小写。读取集合不支持page；候选page为1–20，原生固定limit50，过滤PR作者后仍按**过滤前**页长度给hasMore满页提示；非快照/总数保证。

```ts
interface ReviewerContext {
  number: number; baseRepoId: number; headRepoId: number;
  baseBranch: string; headBranch: string; baseSha: string; headSha: string;
}
// requested collection:
{ context: ReviewerContext, items: User[], revision: string }
// candidate page:
{ context: ReviewerContext, items: User[], page: number, hasMore: boolean }
// User only: {id, login, name}; no avatar/external URLs or native private fields.
```

请求集合来自精确PR的 `requested_reviewers`，不是历史审核状态的猜测。候选来自当前目标仓库原生 `/reviewers`；这是目标仓库的审核资格，不保证候选也可读私有源Fork，不自动给被请求者授予权限。候选不代表有效批准、必需审核资格或可合并。

集合最多100个人，字段必须完整，重复ID/login、畸形用户或超限整体拒绝。原生 `requested_reviewers_teams` 必须明确为空数组；null/缺失不是无团队证明，非空团队整次422，不过滤后冒称完整。姓名最多200字符且无控制字符，login只接受Gitea普通ASCII账号名、最多100字符。

## 单人添加与撤销

```text
POST /api/portal/v1/repos/:id/pulls/:number/reviewer-requests
```

```json
{
  "headRepoId": 10,
  "base": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
  "head": "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
  "action": "add",
  "login": "reviewer",
  "reviewerId": 3,
  "expectedRevision": "<GET返回的64位小写SHA256>",
  "nonAtomic": true,
  "confirm": true
}
```

仅上述9字段，action为add/remove，一次仅一个个人。明确确认、Origin/CSRF、全局维护模式和8KiB body限制；写请求不接受查询参数。返回200为核对后的请求集合新快照。

1. 当前用户须有目标仓库**write**，且能读双方；PR作者身份不扩权。Gitea实测允许只读调用者请求审核，但门户刻意收紧为write，不能声称原生其它渠道也已被收紧。
2. 必须开放、未合并PR，非空/非归档仓库，目标PR功能开启。支持同仓库，以及作者本人拥有的个人Fork到其真实父链上的原始/中间目标；至多16个中间仓库，逐ID证明parent关系、同可见性和当前read，不凭共享commit推断网络。源Fork本身PR模块可关闭。
3. 精确仓库ID/owner/type/name/createdAt、完整父链incarnation/权限、原生PR ID/作者、双分支/SHA和提交对象前后核对；跨库源ID先从真实PR取得并授权，不能用客户端任意ID探测仓库。内部refs/pull引用不能代替真实来源分支。
4. revision绑定原actor/token/精确支持grant/origin、完整已观察仓库指纹、PR上下文及按ID排序的请求人ID/login投影，忽略姓名和列表顺序。不能跨账号复用，另一个writer必须自己GET；添加已请求者/撤销未请求者、旧revision、PR作者请求均在派发前拒绝。
5. 添加需在原生候选完整有界集合中证明相同login+ID：最多20页，每页50，尚未看到短页就拒绝（即使目标已出现在前页；恰好1000个也可能因不能证明终点被拒绝）。候选跨页重复整体拒绝。已知请求人达100时直接拒绝下一次添加，不能先写成101人再因超限无法核对。
6. 撤销不要求审核人仍是候选，便于清理失去资格的旧请求；但原生 `/users/:login` 必须仍绑定原ID，不能因login被复用而操作新人。
7. 写前再次检查集合、身份/会话、完整父链权限及双版本，started审计后再核对。只派发一次原生POST/DELETE `/requested_reviewers`，payload只有 `reviewers:[login]`，绝不调用 `/reviews`、compare、合并或自动授予权限。
8. 成功响应状态必须为201/204，并通过**成功PR读取**确认精确预期集合及所有其它请求人未改变，completed审计后最终父链权限和会话仍有效。404不能当作撤销成功。

## 并发与未知结果

原生没有已证实的本操作CAS/不可变user-ID写入契约；revision、SHA与login+ID都是**预检，不是事务锁**。因此必须显式 `nonAtomic:true`。外部并发、名字重绑定、ABA和响应后变动仍可能发生。

派发后超时/原生拒绝/错误回执/集合不符/权限或PR变化/注销，统一503 `WRITE_OUTCOME_UNKNOWN`。不自动重试、不撤销补偿、不通过改名重发。前端保留原PR/用户ID/动作，只读刷新同一PR重新核对；这不是持久化operation journal或全局幂等保证。audit只记录事件、PR号、账号ID和head SHA，不保存审核正文/草稿内容。

主要错误：400 `INVALID_REVIEWER_REQUEST`；401会话；403 `INSUFFICIENT_PERMISSION`/全局CSRF；404 `NOT_FOUND`隐藏无权限/对象/关系；409 `STALE_REVIEWER_REQUEST`；413 `REVIEWER_COLLECTION_LIMIT`/已有响应大小限制；422 `UNSUPPORTED_REVIEWER_REQUEST`或`INELIGIBLE_REVIEWER`；502 `INVALID_REVIEWER_RESPONSE`/适配器错误；503 `REVIEWER_REQUESTS_DISABLED`/维护/未知结果。沿用 `{error:{code,message}}`、private/no-store/Vary Cookie，不能把错误当空集合。

## 开关与交接

```dotenv
WEB_PR_REVIEWER_REQUESTS_ENABLED=false
WEB_PR_REVIEWER_REQUEST_WRITE_ENABLED=false
```

写依赖读，严格true/false。独立于Fork审核列表/保留写开关，无新OAuth scope，无Demo伪造。没有新增UI入口；A应显示“待审核人请求”而非“批准”，未知结果仅提供只读核对。

本批原生/OAuth验证请求/撤销不会提交既有PENDING行草稿；**不意味着旧同仓库 `/reviews` POST或跨Fork审核提交已获得草稿隔离保证**，这些写入治理仍待完成。原生PR有draft字段但当前EditPullRequestOption没有显式draft操作，本批未用标题前缀冒充草稿状态切换。本批当时仅发现resolve的schema声明；后续第五批实现范围与证据另见 `backend-pr-review-comments.md`，不是完整线程树。

全部使用新虚构实例，原环境`.env`/数据/服务不动，默认关闭，未提交/推送/合并/部署。容量/畸形/中途撤权等合成测试与真实OAuth分开记录；原生验证没有覆盖100个真实审核人或所有Gitea版本。A/C独立签收、团队审核请求、审核提交、草稿PR、行线程/建议、冲突和其它B任务仍未完成。证据：`docs/evidence/2026-11-10-pr-reviewer-requests.md`。
