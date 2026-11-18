# B 第八批：跨 Fork 审核列表（只读、默认关闭）

> 2026-11-18：另建的[原生v2隔离审核入口](backend-isolated-pull-review.md)已完成本地验收，默认关闭、无新UI，只有新flag和精确v2候选可用；**本文旧集合提交仍NO_GO**，不会降级或通过旧flags解禁。R01.2本地VERIFIED不代表完整线程/PR草稿/内容CAS或生产发布，详见[R01唯一摘要](evidence/2026-11-17-r01.md)。

> 2026-11-17当前扩展：`b782eec`支持间接来源已提交个人审核读取到真实父链上的原始/中间目标，至多16个中间仓库；全部当前read、原actor/token/精确grant/origin及仓库incarnation/权限绑定，最终再核对。3235服务/327相关、新真实OAuth10及旧完整链30通过，见[R01唯一摘要](evidence/2026-11-17-r01.md)。不开放审核写入或签收完整R01.6，不push/合并/部署/启用；下方保留早期直接Fork批次的历史范围。

> 2026-11-17 R01.2复核：显式PENDING草稿ID与`POST reviews/:id`替代仍NO_GO。新原生7组观察发现旧草稿复用/正文改写、后加入隐藏行误发布、审核head被自动改成提交时最新head；即使传未声明的commit_id也不能固定版本。产品写入口继续硬拒绝，不把本次原生PAT探测当真实OAuth产品验收。详见第7节及[R01唯一摘要](evidence/2026-11-17-r01.md)；下方保留旧历史时点。

日期：2026-11-05。**状态：IMPLEMENTED_READ_ONLY_OPT_IN_BACKEND；213项服务测试、构建及22组完整隔离联调通过，审核写入 NO_GO。** 本批不是完整审核/合并闭环，更不是 B 全部任务或 GitHub 功能对齐完成。

## 1. 实测后收缩范围

用户以“继续”确认[审核设计](superpowers/specs/2026-11-05-fork-review-design.md)及“写入不通过则只做列表”的规则。按[实施计划](plans/2026-11-05-fork-reviews-backend.md)先启动全新 Gitea28.2.0 数据目录，8项原生能力检查得到 **read=GO / write=NO_GO**。

阻断证据：已有带1条行评论的 PENDING 审核27，随后向集合端点创建 COMMENT，原生返回的仍是审核27，并将该草稿改为 COMMENT、保留1条行评论。这会发布本次请求未展示或提交的内容；进程内锁、写前查询或写后检测都不能阻止已经发生的误发布。因此**没有实现任何产品原生审核 POST**，不靠删除草稿、换身份或悄悄放宽断言绕过。

首轮门禁夹具为 `.runtime/phase2-isolated-1793873788078`，只作原生行为验证，不作最终产品/OAuth验收。其他观察：原生允许只读用户 APPROVED（official=false），作者自审422；审核更新 head 后仍可能 stale=false，故不能根据匹配 SHA 或单个标记判断有效批准。

## 2. 已实现接口

```text
GET /api/portal/v1/repos/:id/pulls/:number/fork-reviews
    ?headRepoId=<ID>&base=<fullSHA>&head=<fullSHA>[&page=<page>]
```

- 独立 `WEB_FORK_REVIEWS_ENABLED=false`；真实登录、真实 Gitea、双仓库即时读取权限。读取者不必拥有 Fork 或具备 write。
- 仅开放、未合并 PR；目标原始仓库、源为其直接 Fork、可见性一致、双分支及对象存在。为保守限定个人来源，源 owner ID/login 必须等于 PR 作者 ID/login；不能用这一要求限制当前读取者。组织/共享来源由另一用户发起的流程不在本批。
- 路径/源 ID 为正安全整数，SHA完整40位并规范小写，page默认1且不超过10000；固定limit20。拒绝额外/重复查询、数组、短 SHA 或任意原生 URL/ref。
- 返回200 `ForkPullReviews`：`{context:{number,baseRepoId,headRepoId,baseBranch,headBranch,baseSha,headSha},items,page,hasMore}`。
- 每项包含审核ID、作者、body、state、原始commitSha、submittedAt/updatedAt、dismissed/stale/official/commentsCount及headMatches。**headMatches只表示SHA相等，不是有效批准/可合并。**不向历史审核附加当前base SHA，不覆盖原生stale标记。
- 姓名缺失则用login；login最多100、姓名200字符且无控制字符；body最多10000个UTF-16代码单元，不含NUL；时间严格RFC3339/有效日历；完整commit、正安全ID、明确布尔状态及非负commentsCount。畸形记录、重复ID、超过20项的页整体拒绝。
- PENDING、REQUEST_REVIEW或团队记录整页422，不过滤后冒充完整结果。已提交行审核可显示commentsCount，不读取行评论/线程内容。
- hasMore仅为满页提示，不提供总数/有效批准汇总；原生审核集合会变化，跨页不提供快照保证。

## 3. 写入拒绝是硬限制

保留 `WEB_FORK_REVIEW_WRITE_ENABLED=false`，**不是可用的启用开关**。新POST仅作为明确拒绝入口，不解析/转发候选审核请求：

| 条件 | 新 POST `/fork-reviews` |
| --- | --- |
| 列表开关关闭 | 503 `FORK_REVIEWS_DISABLED` |
| 列表开但写入开关关闭 | 503 `FORK_REVIEW_WRITE_DISABLED` |
| 两开关均开 | 422 `UNSUPPORTED_FORK_REVIEW`，仍零原生审核调用 |

仍沿用登录、全局Origin/CSRF/维护模式、48KiB请求限制；全局CSRF可能早于路由认证返回403，不能据此声称已登录。文档中候选的写入事件、body校验、并发和未知结果设计未交付，没有借用只读通过结果声称写入成功。

旧跨 Fork `/reviews` GET/POST、状态、merge、AI/Agent拒绝不变；旧同仓库路径不变。原生端人工审核本来就可能影响其分支保护与合并资格，本批既不保证原生审核无副作用，也不自动完成合并。

## 4. 授权、资源与一致性

1. 从经授权的目标PR取得真实源ID，不把请求ID当成任意仓库探测入口；双方不可读或关系不符合时404隐藏。
2. 分别在目标/源核对base/head对象和精确分支；读取前后验证PR、双仓库身份/关系/可见性、状态和完整双SHA，最后再次检查会话与双仓库访问。
3. 任一撤权/注销或版本变化均丢弃已读页面。前后观察不提供跨服务事务锁，不能排除A→B→A或承诺返回后的权限不变。
4. 只调用一个已核验目标PR页；无可变Diff/compare读取、原生写入、clone/fetch、模型/Runner或仓库代码执行。
5. 沿用原生适配器4MiB流式预算、10秒超时和不跟随重定向；响应no-store/private，不保存审核正文到审计或诊断。不返回/跟随原生URL或错误正文。
6. 原生路由的PR归属与生命周期字段依赖经验证的原生实现，不把一次门禁当作所有后续版本保证；升级需重跑能力验证。单页不提供原子审核集合或审批汇总。

主要错误：400 `INVALID_FORK_REVIEW_REQUEST`、401会话、404 `NOT_FOUND`、409 `STALE_FORK_REVIEW`、422 `UNSUPPORTED_FORK_REVIEW`、502 `INVALID_FORK_REVIEW_RESPONSE`；适配器413超限及502/503故障均不返回部分页。

## 5. 最终验证记录

- 设计前187项服务基线；本批新增26项，全量 **213/213**，0失败/跳过；类型检查与构建通过。
- 先保存模块不存在的红灯；首轮新测试21/22，失败因为匿名POST未带CSRF，被全局CSRF403提前拒绝。补充合法匿名会话/CSRF后验证实际未登录401；未放宽产品检查。
- 首次构建发现测试flags联合类型含undefined，改用NodeJS.ProcessEnv匹配真实配置类型；之后类型检查/构建通过。上述失败日志均保留。
- 快速原生门禁8项通过，读取GO/写入NO_GO。最终完整联调再次验证相同结论；最终隔离草稿29被原生create复用并连同行评论发布，报告保留前后状态。
- 自检发现新增OAuth脚本把只读用户的旧merge拒绝误写为422；旧目标write检查实际先403。仅改验收脚本为只读403、目标所有者422，不改产品权限；中止尚未执行该用例的首轮，保留日志并用全新实例完整重跑，不重试中断夹具的不确定写入。
- 最终完整隔离联调 **22组**：前七批20组全部保留并通过，本批新增8项原生与8项真实双OAuth各为一组。OAuth覆盖双读取、生命周期、分页、历史head、草稿整页拒绝、两flag开也零新增审核、旧接口限制、撤权；源/目标与PR未被产品读请求修改。
- 独立浏览器套件未重跑，不计入历史43项；完整联调使用实际浏览器OAuth，模型/安全扫描/验证器保持原有显式mock。

最终夹具 `.runtime/phase2-isolated-1793874672084`，日志 `E:/WHU-hub/review-20261105-b-fork-reviews-backend/gitea-integration-final.log`。13份受测源码指纹与启动前一致；8张历史截图SHA256不变，4180/4480/4580均无遗留监听。日志目录只复制脱敏原生/OAuth/汇总报告与schema摘要，不复制配置、凭据、数据库。

详细[验收证据](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/backend-fork-reviews-20261105.json)及[8份合成API样例](contracts/fork-reviews.examples.json)分别标明真实验证与虚构响应，不能混作生产数据。

## 6. A/C交接与后续

A：显示当前双仓库/双SHA上下文，历史审核单独显示commit及原生状态；不要把headMatches或APPROVED计作“已满足合并”。422草稿页不能展示之前缓存的部分页。没有UI实现。

C：复核私有Fork各渠道授权、原生升级兼容、响应预算、最后会话、代理缓存及原生人工审核对保护分支的影响。**A/C独立评审及生产批准仍PENDING。**不启用真实环境，无提交/推送/部署。

下一步若要安全审核写入，需要解决原生草稿隔离（可能需要上游API能力变化）并另行设计/批准，不是把保留开关改成true。合并、行评论、同步和B更广范围仍未完成。

## 7. R01.2显式ID替代：仍不满足写入门禁

`05afd39`增加`--fork-review-isolation-gate`，仅全新Gitea28.2.0虚构私有仓库/个人Fork、两个PR和非作者审核者的原生PAT探测。最终实例`phase2-isolated-1794907180811`共7组观察执行完成，**write=NO_GO**，不是7组审核业务交付。

- 含隐藏行的PENDING再次创建仍返回同一ID，并改写旧body。随后对该ID显式提交COMMENT，旧隐藏行已公开。
- 干净PR的正确ID可提交；错PR/错actor均404，重复提交422且正文不变。这些归属检查通过不能补足隔离。
- 同actor两次并发PENDING均200并返回相同ID。即使最初候选comments_count=0，另一个原生请求后加入隐藏行，显式ID提交仍连同行评论一起发布。
- 普通write审核者选定旧head建草稿，来源分支推进后，无commit字段的显式提交APPROVED200，审核commit自动改成新head、official=true/stale=false。另一新草稿传入旧commit_id重复独立实验，仍绑定新head；schema仅声明body/event，不能把被忽略字段或单个stale标记当CAS。

最小可靠替代需原生支持**单次隔离创建已提交审核**（永不查找/复用当前PENDING），正文/行内容仅来自本次已确认载荷，commit永久绑定所选完整SHA，且不会把旧批准记到更新版本。若仍用两阶段草稿，必须独立ID，并在提交与任何正文/行修改之间提供原生原子的内容revision比较与状态迁移。保护合并对旧head的处理亦须真实验证；仅写后发现错版503不能撤销已经误发的审核/批准。

这不是现有API或获准的升级操作。当前标准API既无隔离创建也无提交内容revision/commit前置条件；门户锁、先查无草稿、删除旧草稿、隐藏哨兵、换owner/PAT、重复写入或另建本地“官方审核”均不构成上述保证。未取得可验证原生能力前，不放开旧flag、不添加假写入口、不写原生数据库、不升级现有二进制/引入新scope，也不把普通Issue评论当审核。

下一步仍在R01内推进可独立的贡献链目标，同时保留R01.2原生能力缺口；完整R01与全B继续未完成。实现原生扩展须先取得对应源版本/独立测试环境与变更批准，不能由门户私自替换运行组件。
