# B：本人通知只读收件箱

> 2026-11-11 补充：本文保留首批历史事实；新 `coverage=window`、有界并发和现有收件箱接入以 [F06 契约](backend-notification-coverage.md) 为准。未指定 coverage 的旧读取契约保持不变。后续已读写入是独立能力，本批不修改其安全边界。

更新：2026-11-07。用户已批准[只读设计](superpowers/specs/2026-11-06-notification-inbox-read-design.md)和 `read:notification`，按[计划](plans/2026-11-06-notification-inbox-read-backend.md)实施。仅一个读取接口；不代表通知中心、F10或B全量完成。默认关闭，无前端控件或生产启用。

## 1. 接口与共享类型

`GET /api/portal/v1/notifications?view=unread&page=1`

- `view`仅`unread|all`，默认unread；page规范正整数1–10000，固定limit20。不接受limit/user/URL等未知参数或重复参数。
- 返回`PageResult<PortalNotification>`：`{items,page,hasMore}`。每项严格投影`id,repoId,kind,number,title,state,unread,updatedAt`；kind为issue/pull，state为open/closed/merged。类型见`shared/contracts.ts`，合成示例见[示例](contracts/notifications.examples.json)。
- 没有总数、未读总数、跨页快照、稳定跨视图排序或跨页去重保证。只有整页全部核验成功才按20项保守返回hasMore；不静默过滤无权限/坏记录后伪造完整页。
- GET及自动HEAD禁止正文、非零Content-Length与Transfer-Encoding；允许Content-Length:0，HEAD无响应正文。`Cache-Control: no-store, private`，`Vary: Cookie`。
- 没有详情、标已读/未读、固定、批量、删除、偏好、邮件/推送接口；不返回正文/评论、原生URL、下载地址、收件人或完整repository对象。首批不支持Commit/Repository类型，遇到则整页422。

## 2. OAuth、开关与旧授权

模板`WEB_NOTIFICATIONS_ENABLED=false`，只接受字面true/false，配置非法则启动失败。关闭时原登录scope完全不变：`write:user write:repository write:issue read:organization`；开启环境的新登录精确增加`read:notification`，没有write:notification/all/admin。

期望scope保存在一次性登录state中，callback按该集合精确校验；缺少、重复、额外scope均拒绝。token响应省略scope时需introspection证明active和精确grant；不能通过放宽为“包含所需scope”接入。只有成功核验的grant进入服务端Identity，不接收客户端能力声明。

没有经核验五scope的身份仅通知接口403 `NOTIFICATION_REAUTH_REQUIRED`；本模块不自动换令牌、升级scope或主动注销旧会话，原业务继续使用原授权。配置由应用启动时固定；现有会话为内存实现，重启丢失会话是既有约束，不承诺跨重启延续，持久会话治理仍属于F01/C协作事项。

原生401失效和403/404拒绝保持失败关闭；不会把撤销授权误认成空通知。开启功能不等于批准生产扩权；本批没有修改实际.env或已有凭据。

实际OAuth补充验证已使用**同一原生客户端**在五scope登录后关闭模块、精确四scope重新登录，再开启并精确五scope登录；两次均未接受缓存的额外grant。关闭时原仓库读取200、通知503，重开后两者200。不是以两个不同client的分别通过代替降权兼容验证。

## 3. 逐项授权及归档适配

1. 每次输出前验证当前原生本人ID/login和会话存活、精确已核验grant。只读取固定本人`/api/v1/notifications`，不支持他人身份或sudo。
2. 读取一页，检查数组/数量、唯一稳定线程ID、布尔状态和时间。4MiB有界传输、严格UTF-8/JSON，不跟随上游跳转；未知/畸形/超限没有部分数据。
3. 原生本人列表仍不替代线程归属证明：另读固定`/notifications/threads/:id`，核对ID/仓库/subject标识/状态/时间；原生门禁证实其它用户访问该线程403。
4. 由当前仓库ID重新取权限及ownerId/owner/name/visibility/archived，检查列表repository一致；无权或原生repository:null整体404，不能解析/输出已经隐藏的subject或缓存旧标题。归档允许读取，不要求write。
5. subject URL只用来提取规范编号：限配置origin、精确当前仓库的规范Issue/PR API或网页路径；拒绝凭据/query/fragment/规范化穿越/非规范数字/其它仓库。**不请求或透传此URL**，按已核验仓库和编号自行构建固定原生路径。
6. 当前标题/状态/类别统一读取`/repos/:owner/:repo/issues/:number`。普通Issue必须没有PR标记；PR必须有明确`pull_request.merged:boolean`，merged:true还要求state=closed。不使用旧通知subject.title/state，也不将缺失merged默认false。
7. 再读线程和当前subject核对未变，并在最后一次subject await之后重查全部仓库及本人会话；变化409，无部分结果。不承诺多个HTTP请求间的原子权限快照、永久不可变通知或全局一致性。

**为什么PR也用Issue入口：** 实际Gitea28.2.0归档后`/pulls/:number`会404，但当前`/issues/:number`仍返回可核验的PR元数据。已在全新实例核验21个归档subject及明确PR merged布尔值；不是遇403/404后改走另一路径绕过授权，也不是使用旧缓存。所有通知始终使用同一当前Issue入口并复核仓库权限。

## 4. 错误与恢复

| HTTP / code | 含义与前端动作 |
|---|---|
| 400 INVALID_NOTIFICATION_REQUEST | 非法/重复query或读取正文；修正请求，不自动猜参数 |
| 401 登录/SESSION_EXPIRED | 重新登录；丢弃私有缓存 |
| 403 NOTIFICATION_REAUTH_REQUIRED | 旧/未核验grant，仅提示明确重新授权，不假装空列表 |
| 404 NOT_FOUND | 已无权/已删除对象、非本人线程或原生repository:null；不返回具体资源/线程详情 |
| 409 NOTIFICATION_CONTEXT_CHANGED | 线程、当前subject或仓库上下文变化；允许用户重新GET，不展示旧数据 |
| 413 NOTIFICATION_TOO_LARGE / RESPONSE_TOO_LARGE | 数量或传输超限，无部分页；不扩大limit/拼库 |
| 422 UNSUPPORTED_NOTIFICATION / UNSUPPORTED_NOTIFICATIONS | 未支持的类型或demo；不伪造通知 |
| 502 INVALID_NOTIFICATION_RESPONSE / 适配器错误 | 畸形/不完整上游，保留可恢复故障态，不降级为空态 |
| 503 NOTIFICATIONS_DISABLED / 上游繁忙 | 模块未启用或暂态故障；禁止显示假成功 |

只读重试不会进行原生写入；本批无状态写入、不确定写入恢复或自动补偿。仓库/线程失权或历史对象删除导致整页失败是明确的首批限制，不用旧通知内容兜底，也不自动标已读/删除旧线程来“修复”。

## 5. 实际验证与历史失败

- 原生门禁证明原四scope两条通知GET403、只新增read:notification后200；两个用户真实OAuth精确五scope通过。跨用户线程403；unread/all各21项分页20/1/0，重复GET不改变unread/pinned。
- 撤权后原生仍保留通知列表及本人线程200，列表repository为null；门户必须先统一404，不能依赖原生自动清除通知。
- 最初探测错误地假设不同视图/异步通知worker完成后的顺序相同，以及subject.url一定是API而非规范网页/底层Issue路径；保留失败，修正为设计本来要求的完整ID/状态集合及受控命名空间验证，未承诺跨页快照。
- 首次门户实际OAuth在归档PR读取处失败404；补原生当前Issue PR元数据门禁、失败先行的归档PR测试，统一当前Issue读取后解决，未放宽归档200断言。
- 后续撤权返回502暴露repository:null及私有字段检查顺序问题；分别保留失败和补充测试，改为先统一404，不放宽为“502也通过”。
- 详细成功/失败、全套回归、源码/历史指纹和原生实例见[新批证据](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/backend-notifications-20261107.json)。原28组/旧scope兼容和通知独立五scope验证分开计数，不将原生组数当门户验收，也不把demo/mock浏览器当通知UI验收。

最终通知实例`.runtime/phase2-isolated-1793983453999`原生6子组、真实门户OAuth8子组通过，后者包含同client开关兼容；普通原四scope完整28顶层组另在`.runtime/phase2-isolated-1793982281056`通过，保留1006文件大Diff。专项28/28、辅助33/33。全服务先460/460；共享Agent后续变更后补跑469/469，新增9项不记作B实现。完整28组启动快照的175份选定源码中，后续12份变化分别为B补充的通知验证器及11份共享Agent相关文件（含共享类型的replace_text事件），不宣称最新整个工作区已经重跑28组真实联调；具体指纹和后续界面回归见证据。

复验命令（全新实例、占用端口则停止，不操作现有进程）：

```powershell
node node_modules/tsx/dist/cli.mjs --test server/notifications.test.ts
node node_modules/tsx/dist/cli.mjs --test scripts/notification-probe.test.ts
node node_modules/tsx/dist/cli.mjs scripts/verify-collaboration.ts --notifications-gate
node node_modules/tsx/dist/cli.mjs scripts/verify-collaboration.ts --notifications-portal
# 普通完整28组仍走原4scope，不启用通知：
node node_modules/tsx/dist/cli.mjs scripts/verify-collaboration.ts
```

普通完整验证需已构建界面，保存证据时使用独立staticRoot/输出目录，不覆盖历史报告和截图。原生固定4580，通知门户4490，常规门户4480；避免同时启动共用原生端口。模型/OSV/Verifier在常规全套中仍为显式mock，没有真实Runner/项目执行。

## 6. A/C交接与完成边界

- **AB10 / A**：接入unread/all、分页、重新授权、整页失败/未知类型/归档与撤权、退出清缓存；仅本地受控Issue/PR导航，不显示总数/标已读/固定/邮件控件。新UI未实现、真实页面/手机/键盘验收待A完成。
- **BC10 / C**：非作者复核五scope授权、原生repository:null隐藏、Issue PR元数据适配、线程本人隔离和最终授权；按拟启用环境确认审计/日志/运行与关闭流程。不由B作者测试替代签收。
- **作者自查限制 / BC10**：每页最多20项，但逐项与最终多次身份/仓库/线程/subject复核会放大原生请求量。单次上游有4MiB/10秒限制，本切片没有独立的整页总deadline或每用户并发预算；本机通过不能当容量/限流验收。C须在拟启用环境完成延迟、取消、并发、原生限流与资源预算复核，未批准前保持关闭，不临时增加未经设计的基础设施。
- 关闭开关使新登录恢复原scope、停止通知读取，不自动撤销用户已授予的原生OAuth grant；如需撤销，按C获批规程操作，不在代码中代用户回收权限。
- F10余项（已读写入、提及语义、偏好、投递/邮件等）及组织/仓库等其它B业务依然未完成，见[全量台账](backend-b-completion-ledger.md)和[连续路线](backend-b-remaining-roadmap.md)。
