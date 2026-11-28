# 已提交 PR 行评论与解决状态

> 2026-11-17 R01.3前提复核：专用回复路径在全新原生夹具中不改调用者已有隐藏PENDING，实际回复加入原根review；但两个同锚点独立根及其回复没有显式root/parent字段，resolve仅改变选中ID，来源推进后旧commit/position仍不自动变成当前行号。不能把平面集合猜成线程或把旧锚点直接用于suggestion写回。新增验证脚本不开放产品回复/多行/建议接口，完整R01.3仍IN_PROGRESS，见[R01唯一摘要](evidence/2026-11-17-r01.md)。下方旧产品契约保持。

2026-11-10，B 第五批。交付**已提交审核的平面行评论列表及单评论 resolve/unresolve 后端**，不等于完整线程树或全部 F06。Gitea 是唯一权威，不另建评论库。

## 接口

```text
GET /api/portal/v1/repos/:id/pulls/:number/reviews/:reviewId/line-comments
    ?headRepoId=<ID>&base=<40位SHA>&head=<40位SHA>

POST /api/portal/v1/repos/:id/pulls/:number/reviews/:reviewId/line-comments/:commentId/resolution
```

POST 严格接受以下七字段，不接受查询参数；ID 为 JSON 正安全整数，GET ID 为无前导零十进制字符串，双 SHA 规范为小写：

```json
{
  "headRepoId": 10,
  "base": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
  "head": "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
  "action": "resolve",
  "expectedRevision": "<GET返回的64位小写SHA256>",
  "nonAtomic": true,
  "confirm": true
}
```

action 仅 resolve/unresolve。POST 返回经过读回核对的新集合，不能仅凭原生204就宣告成功。8KiB 请求体限制、Origin/CSRF、维护模式、会话撤销沿用全局防线。

响应契约在 `shared/pr-review-comments.ts`：

```ts
{
  context: {number, baseRepoId, headRepoId, baseBranch, headBranch, baseSha, headSha},
  review: {id, state, author, commitSha, stale, dismissed},
  items: [{
    id, reviewId, body, author, resolver, resolved, createdAt, updatedAt,
    anchor: {path, commitSha, originalCommitSha, position, originalPosition, diffHunk}
  }],
  revision
}
```

用户仅 `{id,login,name}`；不透传 email、头像、原生 URL 或其它私有属性。正文、diffHunk 是不可信文本，A 不得当作 HTML 执行。无原生父/根/回复关系字段，不按相同路径或位置猜测线程分组。

## 归属、权限与完整性

- 当前会话与目标 read；写额外要求目标 write，作者身份不扩权。只支持开放、未合并 PR，非空/非归档仓库、目标 PR 模块开启。
- 同仓库，或作者本人拥有的个人 Fork 到其真实父链上的原始/中间目标，至多16个中间仓库逐ID证明parent、同可见性与当前read；不凭共享commit推断关系。源 Fork PR 模块可关闭。源 ID 从真实 PR 获取并授权，不能用客户端 ID 代替。
- 原生 PR ID/号、base/head 仓库 ID、分支、完整双 SHA、各库自身提交对象及完整父链的 owner/type/name/createdAt/incarnation/权限前后复核。旧输入409，缺少对象或授权404；内部refs/pull不能代替真实来源分支，不用 compare、fetch、clone 或对象导入。
- 原生 `/pulls/:number/reviews/:reviewId` 在实测版本中拒绝错 PR（404），作为审核归属权威；只接受 COMMENT/APPROVED/REQUEST_CHANGES。PENDING/未知状态在读取评论前拒绝，不把本人可见草稿当已提交。
- 然后读取该 review 的完整评论集合，逐条验证 `pull_request_review_id`，写入的 comment ID 必须是其中成员。resolve 原生路径不含 PR/review ID，因此不允许仅凭客户端 comment ID 写入。
- 原生集合**忽略 page/limit**；仅请求一次完整集合，不伪造分页。最多100条、原始 JSON 共1MiB，每条正文和 diffHunk 各最多65,536 JS字符；原生单次传输仍受适配器4MiB/10秒限制。字段畸形、重复ID、与 `comments_count` 不符、超限整次拒绝，不过滤出部分冒称完整。
- resolver 必须明确 null 或有效用户；null 表示未解决。缺失不是未解决。所有锚点保留原生语义：原始提交允许空字符串、位置允许0；历史 commit 不改写为当前 head，position 不承诺是当前文件行号或多行范围。
- 评论读取前后复核审核元数据/count/update，再复核双方授权、版本和会话。返回 `no-store, private`、Vary Cookie，不将读取错误当空集合。

## 写入、并发与未知回执

revision 是上述规范投影按评论 ID 排序的 SHA256，另绑定原actor/token/精确支持grant/origin及完整已观察仓库指纹；原生解决后会重排列表，不把重排当冲突。正文/锚点/作者/解决状态/时间/审核元数据/PR上下文变化会改变 hash。不能将一个writer的revision交给另一账号使用，后者须自己GET新快照。

写前两次完整读取，绑定精确 PR/review/comment、revision、完整父链权限与版本，started审计后再核对；已是目标状态则409，不把重发当幂等成功。只发一次无 body 的原生 `POST /pulls/comments/:id/resolve|unresolve`；不调用集合 `/reviews` POST，不提交、回复或删除草稿。

204 后成功读回原集合：选中评论只能改变 resolver/resolved/updatedAt，resolve 的 resolver 必须是当前已验证账号；其它评论、正文、锚点和审核投影必须一致，completed审计后最终完整父链权限/会话/版本仍有效。派发后任何异常、原生拒绝、权限/身份变化、读回不符均503 `WRITE_OUTCOME_UNKNOWN`，不重试/补偿，只允许同 PR 只读核对。audit 仅事件、actor/repo ID、head SHA 与 PR/review/comment ID，不存正文。

**非 CAS**：尚无原生条件解决写入保证。hash、双 SHA 与授权都是预检，不是事务锁/原子快照；外部并发、ABA及返回后的变化仍可能发生。必须明确 `nonAtomic:true`。未知结果不是持久化操作日志或全局幂等保证。

主要错误：400 `INVALID_REVIEW_COMMENTS`；401会话；403权限/CSRF；404 `NOT_FOUND`；409 `STALE_REVIEW_COMMENTS`；413 `REVIEW_COMMENT_LIMIT`；422 `UNSUPPORTED_REVIEW_COMMENTS`；502 `INVALID_REVIEW_COMMENT_RESPONSE`/传输错误；503 `REVIEW_COMMENTS_DISABLED`/维护/`WRITE_OUTCOME_UNKNOWN`。统一 `{error:{code,message}}`。

## 开关与未完成项

```dotenv
WEB_PR_REVIEW_COMMENTS_ENABLED=false
WEB_PR_REVIEW_RESOLUTION_ENABLED=false
```

严格 true/false，写依赖读；独立于旧审核写入开关，不新增 OAuth scope。Demo 不模拟原生状态。无新 UI，A/C 签收另列，未改真实 `.env`、部署、提交或推送。

原生门禁与真实 OAuth 证明本批 resolve/unresolve 不发布既有 PENDING 行草稿；**并未解除旧审核提交入口的草稿隔离风险**。线程父子/根、回复、新行或多行审核、建议应用、团队请求、冲突/保护和其它 B 职责仍未完成。无法证明关系的响应会整体拒绝，不声称所有原生复杂讨论均已兼容。

证据见 `docs/evidence/2026-11-10-pr-review-comments.md`。
