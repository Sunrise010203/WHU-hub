# PR 团队与个人审核人统一管理

2026-11-14。F06限定后端切片：请求/撤销审核人，不提交review/批准、不解决安全审核草稿隔离。学校SSO排除。[实现计划](plans/2026-11-14-team-reviewer-management.md)。

## 开关与兼容

`WEB_PR_REVIEWER_MANAGEMENT_ENABLED=false`、`WEB_PR_REVIEWER_MANAGEMENT_WRITE_ENABLED=false`独立默认关闭；write依赖read，不依赖/启用旧个人路由，不改OAuth scope或UI。真OAuth验证使用原四scope，组织写权限只属于独立虚构fixture provisioner。目标必须当前非空、未归档的组织仓库，PR单元开启且open/unmerged。read可读取，write须普通目标仓库write，不要求org owner或审核团队成员。

旧[个人审核人请求](backend-pr-reviewer-requests.md)的输出、分页与遇非空团队422不变。新路径支持团队存在时继续管理个人请求。支持同仓与个人Fork到真实父链上的组织目标；后者来源owner必须individual并匹配作者，至多16个中间仓库逐ID证明parent/同visibility/当前read。中间父仓库可为organization，但不能把它误当个人来源。仅private/campus范围，不扩所有Fork。

## 读取

```text
GET|HEAD /api/portal/v1/repos/:id/pulls/:number/reviewer-management
GET|HEAD /api/portal/v1/repos/:id/pulls/:number/reviewer-management/candidates
?headRepoId=<正整数>&base=<完整40位SHA>&head=<完整40位SHA>
```

禁止正文、重复/额外query。响应no-store, private；HEAD无正文。快照只含context、users（id/login/name）、teams（id/name/organization{id/login}）、revision及nonAtomic:true。候选返回context/users/teams/complete:true/nonAtomic:true；没有外部分页、URL、邮箱、description或原生权限字段。revision需从快照获得，候选不是写入凭据。

完整有界读取：当前请求个人/团队各100；目标仓库原生`/teams`至多100，不用会隐藏非成员团队的org列表/search/detail代替。受测Gitea忽略repo teams的page/limit，真实24团队清单完整返回；超过预算整单413，不截断。仓库作用域team的organization:null按已核验目标owner绑定；PR requested teams必须显式组织ID/name匹配。团队name/ID、permission/visibility、完整units/units_map均严格核验；包含原生Owners的limited可见性。团队候选code和pulls权限均须read或更高。

个人候选每页50，最多20页，须出现短页证明结束，恰好1000条满页仍413；重复ID/login或坏资料整单拒绝。排除PR作者，响应总计256KiB预算。候选仅有界观察，不是原子成员快照。请求快照双轮观察，每轮最后再读PR核对请求集合；固定分支/SHA/commit对象、原生PR ID、双仓资格及固定/独立刷新actor/token/精确支持grant持续核验，原生JSON严格UTF8 bytes。

## 单项写入

```text
POST /api/portal/v1/repos/:id/pulls/:number/reviewer-management
```

恰好十字段（无query）：headRepoId:number、base、head、kind:"user"|"team"、action:"add"|"remove"、targetId:number、targetName:string、expectedRevision:64位hex、nonAtomic:true、confirm:true。JSON字符串数组不能冒充kind/action。继续沿用登录、CSRF、维护守卫和8KiB正文预算。

revision另绑定原actor/token/精确支持grant/origin、完整已观察仓库incarnation/权限及精确原生PR ID，不能跨actor复用；另一个writer须自己GET。派发前及started审计后重核revision、完整父链、选定ID/原生login或name和其它请求；add必须完整当前候选，拒绝作者/已有请求/满集合。remove必须已请求：允许团队已不再绑定仓库、个人已不再候选，但仍严格核验原生身份，不猜slug/改名/路径。

只派发一次目标PR原生requested_reviewers POST或DELETE，payload恰好`{reviewers:[login]}`或`{team_reviewers:[nativeName]}`。POST要求201、严格字节JSON单个REQUEST_REVIEW并匹配选定ID；DELETE要求204且空字节。回读选定变更、其它请求保留、团队资格/catalog不变，completed审计后再验完整父链当前资格。审计仅`reviewer_management.<kind>.<action>.started|completed|uncertain`，沿既有repo/actor/head列，detail为`PRnumber:targetID`，不记名字/token/内容。

## 失败与限制

输入400；权限/资格403/404/422；过期变化409；预算413；坏原生资料502。任何已进入原生派发后的失败，包括回包、撤权、状态或审计失败，返回503 `WRITE_OUTCOME_UNKNOWN`，可能已经修改；无自动重试、回滚、补偿或成功认领。调用方清理旧私密状态，只读核对后重新由用户明确操作。

原生错误If-Match不保护、closed PR仍可收到201；门户独立拒绝closed/merged/归档/关闭PR单元。revision不是CAS/锁/事务/持久幂等，双轮校验不能保证观察间隙无撤权/并发，不能证明原生通知等副作用已撤销。多次双仓/分支/commit读取较昂贵，无整体deadline、全局并发速率或生产容量签收。

无新UI、非作者/生产签收PENDING；默认关闭，仅本地提交。完整审核/线程/多行suggestion、草稿、冲突、可靠并发和其它F域/全B仍未完成，safe-review保持NO_GO。验证及全部失败见[回执](evidence/2026-11-14-team-reviewers.md)。
