# B 第八批设计提案：跨 Fork 审核列表与显式 head 提交审核

日期：2026-11-05。状态：**IMPLEMENTED_READ_ONLY_OPT_IN_BACKEND / WRITE_NO_GO**。用户在本设计确认问题后回复“继续”，确认先隔离验证、按门禁收缩的方案；不包含生产或合并授权。

**实施结论（2026-11-05）：**全新原生8项检查得到读取GO；原生create实际复用并发布带行评论的已有PENDING，写入NO_GO。因此仅实现独立GET列表；下文候选POST载荷/并发/审计/未知结果流程未开放。保留写入flag即使true也422，零原生审核提交；最终213项服务测试、构建与22组完整隔离联调通过（含8项原生/8项OAuth），详见[本批记录](../../backend-fork-reviews.md)。

承接[第七批固定版本 Diff](../../backend-fork-diff.md)和[三人总计划](../../plans/2026-11-05-github-parity-three-person-plan.md)。此前用户的“是”只批准第七批，不作为本批授权。

## 1. 假设、范围和成功标准

假设继续由 B 负责后端，A 负责 UI，C 负责基础设施与安全；不修改真实环境、不提交或推送，不调用真实模型、Runner 或执行托管项目代码。本文件只是待确认设计，不修改总计划的完成状态。

本批拟增加两个独立入口：开放、未合并的直接 Fork PR 的审核列表，以及显式绑定完整 head SHA 的 COMMENT / APPROVED / REQUEST_CHANGES 审核提交。双方仓库必须可读，目标为原始仓库、源为其一层个人直接 Fork，可见性一致；不要求读取者本人拥有 Fork。适用范围沿用第七批，不能扩展成任意跨仓库审核。

实施时的保守来源约束：原生 PR 作者 ID/login 必须等于源仓库 owner ID/login（个人 Fork 由所有者本人发起），不将组织/共享来源猜成个人来源；读取者仍不必是作者或 Fork 所有者。

**成功标准：**先在全新隔离实例验证原生语义，分别给出读取与写入 GO/NO_GO；仅实现通过门禁的部分，再通过服务测试、构建、真实 OAuth 和完整隔离联调。写入门禁不通过时，只交付已通过门禁的列表，写入继续拒绝；两者都不通过时只报告能力缺口，不修改旧保护绕行。

不包括：行评论/线程/suggestion、草稿创建或提交、审核请求/团队审核、dismiss/undismiss/delete、合并/自动合并、PR 状态改变、同步 Fork、AI/Agent、UI、部署。旧 `/reviews` 和 `/merge` 的跨 Fork 拒绝保持不变，同仓库行为不变。

**重要副作用：**APPROVED 和 REQUEST_CHANGES 会改变原生审核状态，可能影响原生分支保护与原生端合并资格。门户继续拒绝跨 Fork 合并，不代表审核写入对合并无影响；不得为了门禁通过而放松保护规则。

## 2. 已核对的依据及其局限

- `server/collaboration.ts` 的旧审核映射不保留 `dismissed/stale/official/comments_count`，不能直接复用为跨 Fork 审核契约，也不能删除 `requireSameRepoPull()` 就宣布完成。
- `server/fork-diff.ts` 已有双仓库、关系、分支、对象、PR 和会话复核模式。新审核不得为了鉴权调用 Diff 读取函数，以免额外取正文、受 Diff 容量限制或耦合开关；不进行无关的大范围抽象重构。
- 历史保存的 schema 声明原生 GET/POST `/repos/{owner}/{repo}/pulls/{index}/reviews`，创建成功为 **200**，创建字段包含 `body/comments/commit_id/event`。事件还包含本批不接受的 PENDING 和 REQUEST_REVIEW。
- 原生 `PullReview` 声明 `dismissed/stale/official/comments_count`、`submitted_at/updated_at`，但没有每条审核对应的 base SHA。schema 不是这些字段含义或授权行为的实测证明。
- 历史行 COMMENT 探测不能证明本批 OAuth 审核、审批资格、草稿复用、生命周期和并发语义。
- 本轮未改产品代码的服务测试基线为 **187/187**，0 失败/跳过；这是已有功能基线，不是本批验收。没有重新运行原生探测、构建或完整联调，也不将旧浏览器结果计作本批结果。

设计基线和历史 schema 摘要保存在仓库外的 `E:\WHU-hub\review-20261105-b-fork-review-design`，不包含凭据或数据库。

## 3. 三种方案与推荐

| 方案 | 收益 | 代价 / 结论 |
| --- | --- | --- |
| **推荐：独立列表 + 经门禁的显式 head 审核提交** | 不弱化旧路径，读写分离，明确保留原生生命周期字段 | 先验证草稿与版本语义，写入可能 NO_GO；接受安全的部分交付 |
| 只提供列表，审核全部在原生端操作 | 写入面最小，容易验证 | 门户审核闭环未完成；作为写入 NO_GO 时的降级范围 |
| 直接放开旧审核并同时做行评论/合并 | 看似少一次迁移 | 丢失生命周期字段，扩大草稿、错版、权限及合并风险；本批不采用 |

这里“显式 head”仅表示审核提交所绑定的 commit。**不承诺 base/head 的原生原子比较交换，不称为不可变审核集合或原子固定双版本审批。**

## 4. 拟定接口与数据契约

```text
GET /api/portal/v1/repos/:id/pulls/:number/fork-reviews
    ?headRepoId=<ID>&base=<fullSHA>&head=<fullSHA>[&page=<page>]

POST /api/portal/v1/repos/:id/pulls/:number/fork-reviews
    { headRepoId, base, head, event, body }
```

路径 ID、PR 编号为正安全整数；GET 的 headRepoId 为十进制字符串，POST 为正安全整数。base/head 必须完整40位十六进制 SHA，规范为小写；源 ID 必须与原生 PR 一致且不同于目标 ID。拒绝额外字段、重复查询、数组、URL、任意 ref、owner、用户/团队身份、comments、草稿事件及客户端审核 ID。

GET page 缺省1，范围1–10000，固定原生 limit=20；不接受客户端 limit。POST 六个字段都必填，event 严格为上述三个值；body 沿用现有审核规则：字符串，不超过10000个 JS UTF-16 代码单元，不含 NUL，发送前 trim；只有 APPROVED 可为空。请求上限48 KiB，不截断后提交。POST 不接受查询参数。

拟定共同上下文：

```ts
context: {
  number: number;
  baseRepoId: number;
  headRepoId: number;
  baseBranch: string;
  headBranch: string;
  baseSha: string;
  headSha: string;
}
```

拟定审核项：

```ts
{
  id: number;
  author: { id: number; login: string; name: string };
  body: string;
  state: 'COMMENT' | 'APPROVED' | 'REQUEST_CHANGES';
  commitSha: string;
  submittedAt: string;
  updatedAt: string;
  dismissed: boolean;
  stale: boolean;
  official: boolean;
  commentsCount: number;
  headMatches: boolean;
}
```

GET 返回200 `{context, items, page, hasMore}`；POST 返回200 `{context, review}`，而非声称201。hasMore 只表示本页满20项、可尝试下一页，不是总数或下一页存在的保证。审核集合会因提交、撤销等变动，页码分页不是快照，不承诺跨页无重复或遗漏。

每条审核保留其原生 commitSha，不把当前 baseSha/headSha 写成历史审核版本。`headMatches` 只作完整 head SHA 相等判断；即使相等，也**不能**据此计算有效批准数、保证没有 stale/dismissed 或承诺可合并。`official` 原样传递，不把“目标有写权限”推导成 official=true。

审核项 ID/作者 ID 为正安全整数，login 非空，姓名缺失时沿用 login；正文有界且不得静默截断；提交和更新时间必须为有效 RFC3339 时间；commitSha 必须完整；四个状态字段中三个布尔值必须明确，commentsCount 为非负安全整数。正文超过10000代码单元/NUL、必需字段缺失、非200或畸形列表整体拒绝，不补默认生命周期状态。

首版不呈现 PENDING、REQUEST_REVIEW 或团队记录；遇到这些记录整页返回不支持，不过滤后伪装完整列表，不把草稿转成已提交审核。历史已提交行审核可返回摘要和 commentsCount，**不读取或返回行评论内容**。不给客户端返回原生 URL，也不跟随响应内 URL。

## 5. 授权和只读流程

1. 严格参数校验、真实登录、独立开关检查；复用现有 OAuth/session/no-store/private，不接受测试用户冒充或管理凭据代理。
2. 即时授权目标读取，从目标路径加载 PR，核对目标 ID/PR 编号；只使用该 PR 声明的真实源 ID 查源，不把请求源 ID 作为任意仓库探测入口。
3. 即时授权源读取，验证目标原始仓库、源个人直接 Fork 关系、可见性及稳定的仓库/owner 身份；支持范围与第七批一致。PR 开放未合并，双分支名称合法，源/目标非空；源分支不存在时不猜标签或历史分支。
4. 请求上下文必须与当前 PR 的完整双 SHA/源 ID 一致；分别在目标读取 base 对象、源读取 head 对象，并核对两条当前分支精确指向，不能用目标库里的源对象代替源授权。
5. GET 只在已经核验的目标 PR 路径获取指定页，严格检查整页形状和审核字段。原生路由的 PR 绑定须先通过第7节门禁，不信任响应 URL 提供身份。
6. 返回前重新核对 PR、双仓库读取权限/身份/关系/可见性、双分支和完整 SHA、开放状态，最后校验会话。发现变化就丢弃整页，不返回部分正文。

COMMENT 提交需双方读取且由原生审核权限最终裁决；APPROVED / REQUEST_CHANGES 另需目标即时 write，并拒绝 PR 作者本人提交这两类事件。源不要求 write。所有检查不能代替原生授权，原生拒绝时不降权重试、不换身份。

目标/源不可读、关系不符优先404隐藏；只有双方已可读才能报告版本冲突或不支持。原生返回的权限和对象不存在不可可靠区分时，不猜测删除或泄露源信息。

## 6. 审核写入、竞态与不确定结果

写入须同时通过列表及写入开关、维护模式/CSRF/同源检查，沿用现有门户安全边界。先完成上述版本及权限检查，然后写审计 started，发起**一次**原生 POST，载荷仅 `{event, body, commit_id: head}`；不创建草稿，不提交已有审核 ID，不自动追加 comments。

每个 adapter/process 使用 actor + 目标仓库 + PR 的进程内 in-flight 拒绝并发，不将 event 或版本放入 key，避免同一用户在同一 PR 重叠提交相反事件。锁 finally 释放，不持久化，不宣称跨实例/原生端去重；顺序重复审核可能合法，不做“同正文即同一请求”的推测幂等。

成功响应须200，返回 ID 后通过**同一已核验目标 PR 的审核详情路径**回读；验证 ID、作者与当前用户、event、规范正文、完整 head commit 均一致，commentsCount=0，且非 dismissed/stale。official 必须明确但允许 false。最后再次检查双仓库权限、PR、分支和会话，审计 succeeded 成功后才返回。

原生接口没有 expected-base 参数。即使门户前后检查一致，也不能排除 base/head 或权限 A→B→A、也不能保证原生写入瞬间双版本不变；能承诺的是发送显式 head commit，并观察到前后上下文一致。变化发生时原生写入可能已经生效，**不能撤销、删除或 dismiss 作为补偿**。若业务必须保证 base 的原子绑定，此接口能力不足，写入应 NO_GO 而非更名为“固定版本”掩盖限制。

发出 POST 后的超时、网络异常、错误/畸形状态、详情不匹配、隐含行评论、复核变化、撤权/注销、审计失败，均按503 `WRITE_OUTCOME_UNKNOWN`处理（不返回审核正文）；不得说“未创建”。客户端应人工核对，不自动重试、不搜索同文审核后冒认本次成功。写入前失败则保证零原生审核 POST；审计 started 失败也阻止发送。

审计仅存操作、actor/仓库/PR/审核 ID、event、请求双 SHA 和结果，不写正文、令牌、Diff 或原生错误正文。若无法确认审核 ID，记 uncertain 而非构造 ID。

**草稿是写入硬门禁：**原生“创建审核”可能复用/发布同一用户已有 pending review，连带未在本次请求中提交的行评论。先查列表不提供原子排除能力，进程内锁也管不到原生 UI。必须验证本次 create 独立于先前或并发草稿、不会提交隐藏内容；仅“成功后 commentsCount=0”不是防止误发布的措施。不能证实时，整类写入 NO_GO，不靠换账号、预先删除草稿、静默提交草稿或禁用用户原生入口绕过。

## 7. 原生 GO/NO_GO 门禁（确认后执行）

仅用新数据目录、新账号和临时凭据启动隔离实例；不读取真实 .env/旧令牌/数据库，不重启旧实例、不降低保护规则。记录实例版本和实际 schema；历史文件只作背景。

| 门禁 | 必须观察的行为 | 不满足时 |
| --- | --- | --- |
| 列表形状与权限 | 普通双只读用户可读；源撤权则门户拒绝；实际页码/limit，事件/时间/生命周期字段明确 | 读取 NO_GO，不猜字段 |
| 审核 PR 归属 | 两个不同 PR 的 review ID 不能互换访问；列表/详情始终对应核验的目标 PR | 读取及写入 NO_GO，不靠 URL 补身份 |
| 生命周期 | 新 head、重复同类/相反事件、原生 dismiss/undismiss 的 state/stale/dismissed/official 实际变化记录清楚；门户不汇总合并资格 | 不支持的页 fail-closed；必需字段不可靠则读取 NO_GO |
| 事件授权 | 双只读 COMMENT、目标 write APPROVED/REQUEST_CHANGES，作者自审、撤权、保护分支条件的实际原生裁决 | 不扩大门户授权；拟支持事件不能安全支持则写入 NO_GO |
| commit 绑定 | 显式 head 被保留；head/base 移动、旧 commit 提交的实际行为可复现；不把前后检查称原子锁 | head 被替换/忽略则写入 NO_GO |
| 草稿隔离 | 创建已有含行评论的 PENDING；用原生 UI 等价请求并发创建/提交草稿；本次 create 不复用/发布它们，不提交隐藏评论 | 无可靠隔离保证则写入 NO_GO；仅 preflight 或少量无碰撞用例不足以 GO |
| 成功可核对 | POST200与 scoped detail 一致，正确作者/正文/event/commit，零隐藏评论；原生拒绝不会被门户当成功 | 写入 NO_GO |

生命周期探测可在隔离夹具调用原生 dismiss/草稿接口，但不是新增门户功能。草稿隔离不能仅凭 schema 或有限竞态抽样声称原子保证；结合对应已安装版本可核实的实现语义/明确接口保证。无法获得充分依据就保持写入关闭并记录 NO_GO。

## 8. 默认关闭与错误分类

拟新增 `WEB_FORK_REVIEWS_ENABLED=false` 和 `WEB_FORK_REVIEW_WRITE_ENABLED=false`，分别控制列表与写入；POST 要求两者均开。启动时只接受 true/false，未设置为 false。与 Fork/PR 创建、Diff 和旧同仓库写入开关相互独立。仅新隔离门户可以测试开启；真实环境和 A/C 评审待批准。

| 场景 | 拟定结果 |
| --- | --- |
| 非法参数/额外字段/短 SHA/不支持事件 | 400 `INVALID_FORK_REVIEW_REQUEST` |
| 未登录，或只读返回前注销 | 401，丢弃列表 |
| 任一仓库不可读/关系隐藏 | 404 `NOT_FOUND`，无正文 |
| 双方可读，但请求源 ID/SHA 或读取期间上下文变化 | 409 `STALE_FORK_REVIEW` |
| 本进程同 actor/PR 已有提交在途 | 409 `FORK_REVIEW_IN_PROGRESS`，本次零 POST |
| 批准/要求更改缺少目标 write 或作者自审 | 403 `INSUFFICIENT_PERMISSION`，零 POST |
| Demo/非开放直接 Fork/不支持的原生草稿或团队记录 | 422 `UNSUPPORTED_FORK_REVIEW`，不得部分展示 |
| 读取响应畸形/缺字段/超长正文 | 502 `INVALID_FORK_REVIEW_RESPONSE`；适配器现有4 MiB上限错误保持不返回部分结果 |
| 开关关闭 | 503 `FORK_REVIEWS_DISABLED` / `FORK_REVIEW_WRITE_DISABLED`，零审核内容读取/写入 |
| 网络故障或原生异常 | 写入前沿用脱敏502/503；POST 发出后统一503 `WRITE_OUTCOME_UNKNOWN` |

权限/版本错误的普通状态只适用于 POST 发出前；发出后即使原因为401/403/404/409，也不能覆盖结果不确定提示。读取可按404隐藏，不回传原生错误正文。读取开关关闭的检查早于读取审核内容，未登录仍401。

## 9. 用户确认后分步验收

1. 编写实施计划 → 明确读取/写入各自 GO/NO_GO，保留本契约的草稿与非原子限制；不得预写通过。
2. 新隔离原生门禁 → 记录成功及失败历史；写入 NO_GO 时收缩为只读，不自动寻找风险更大的替代实现。
3. 服务红灯测试 → 严格输入/开关零请求、双仓库权限与身份、关系/分支/commit、状态字段缺失、草稿/团队记录拒绝、列表分页、会话撤销；写入仅在 GO 后测试。
4. 最小实现 → 独立路由/服务/共享类型；保持旧跨 Fork guards；不扩大 Diff/AI/合并能力。只提取必须共享且有测试的身份检查，不重构其他模块。
5. 写入专项（有 GO 才执行）→ actor/event/body/commit/详情错绑、并发相反事件、头/基底变化、超时和审计失败，验证零重试/零补偿、结果未知不假报成功；正文不入审计。
6. 真实 OAuth → 新夹具的贡献者、上游所有者和双只读用户；实际审核与读取、源撤权、原生保护语义、旧接口仍拒绝；拒绝场景原生无意外审核/草稿发布。无 UI 或合并执行冒充审核验证。
7. 最终回归 → 全量服务测试、构建和完整隔离联调；记录实际计数与最终源码指纹，不重复计算旧浏览器43项，不删除耗时完整性夹具。保留前七批证据及8张历史截图，仅停止本轮进程。

## 10. 当前检查表与已确认决策

- [x] 核对已有代码、历史 schema、前一批边界及187项基线。
- [x] 明确三种方案、推荐边界、草稿误发布与 base 非原子风险。
- [x] 设计阶段完成草稿并自检，当时未修改产品代码、开关或既有验收状态。
- [x] 用户以“继续”确认本设计及“写入 NO_GO 时仅做已验证列表”的收缩规则。
- [x] 确认后写实施计划，执行新原生门禁：读取GO、写入NO_GO；已条件性实现只读列表。
- [x] 最终213项服务测试/构建、22组完整隔离联调与8项新增真实OAuth验收；写入仍NO_GO。
- [ ] A/C 独立评审、生产批准：**PENDING**。

已确认并执行的决策：先做隔离探测，只实现通过门禁的列表；写入因草稿隔离NO_GO保持拒绝，合并与生产启用继续关闭。
