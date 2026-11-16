# B：Release基础后端交付

日期：2026-11-06。依据[用户批准设计](superpowers/specs/2026-11-06-releases-foundation-design.md)与[实施计划](plans/2026-11-06-releases-foundation-backend.md)。三接口已实现并通过最终真实OAuth/回归，状态**VERIFIED_LIMITED**；默认关闭，不声明生产或全量F18/B完成。

## 接口和输入

前缀`/api/portal/v1/repos/:id`，响应`Cache-Control: no-store, private`。

| 方法/路径 | 请求 | 成功 |
|---|---|---|
| GET `/releases?view=published&page=1` | view为published/drafts，默认published；page规范正整数1–10000，固定20项 | 200 `PageResult<RepositoryRelease>` |
| GET `/releases/:releaseId` | 规范安全正整数ID；禁止query和正文 | 200 `RepositoryRelease` |
| POST `/releases` | 显式完整`{tagName,tagObjectSha,commitSha,name,body,prerelease}`，禁止query/未知字段 | 201 `RepositoryRelease`且draft:true |

共享类型在`shared/contracts.ts`；[合成示例](contracts/releases.examples.json)不是生产数据。没有编辑、发布、删除、附件上传/下载或tag生命周期接口。自动HEAD继承GET规则，不返回正文；GET/HEAD拒绝正文、非零Content-Length和Transfer-Encoding，允许Content-Length:0。写入沿用已有会话、Origin/CSRF守卫（无CSRF的匿名POST可先403，匿名读取401）。

POST请求上限64KiB。name去首尾空白后1–256 UTF-8字节；body保留空白，0–32768字节，允许Tab/LF/CR，不允许其它Unicode Cc控制字符（含C0、DEL和C1 U+0080–009F）或不完整Unicode。名称/作者显示名同样拒绝C1。prerelease必须boolean；tagName沿用严格ref/NFC规则，双SHA完整40hex并规范小写。拒绝客户端draft、target_commitish、author、URL、assets、force等原生字段。原生读取每项name≤1024字节、body≤65536字节、作者login≤100字符/显示名≤1000字节，传输4MiB有界；任何畸形记录或超限整页失败。

## 权限、分页和标签

- 所有操作验证当前登录及当前仓库read。drafts列表和创建要求write；原生draft:true的详情先做当前write/隐藏检查，再解析私有字段和返回ID，read-only即使遇到畸形/错ID草稿也统一404。归档可读取，创建要求明确archived:false。
- 原生`has_releases`必须明确true；false返回422 `RELEASE_UNIT_DISABLED`，缺失/畸形502。原生开关对API不一致，不能只依赖Gitea自动拒绝。`Repository.releasesEnabled`不代表门户功能开关。
- 按仓库ID重取ownerId/owner/name/visibility/归档/单元状态，绑定当前用户ID/login和会话。输出前重新核验；仓库身份/状态变更409，失去授权不泄露内容。
- published/drafts分别明确向原生发送draft=false/true。固定limit20；满页保守hasMore:true，下一页可空。不捏造total、跨页快照或全库拼页；混合状态/重复ID整页502，不静默过滤。
- 每项精确核对tag命名空间、轻量/附注对象链与commit对象。返回tag是本次观察，不是Release永久不可变绑定；objectSha可以不同于commitSha，分支同名不参与解析。
- 历史Release标签消失时409 `RELEASE_TAG_UNAVAILABLE`；对象类型无法验证可422，不返回假SHA/部分页。这不是历史Release全兼容，也不能用原生target_commitish代替当前tag。
- 响应只投影声明字段；不返回assets、原生URL、archive/download URL、发布时间或原生对象透传。

## 草稿写入和恢复

1. 先校验输入、当前write/非归档和tag双SHA；服务端原生POST只发送tag_name/name/body/prerelease及强制draft:true，目标原生POST最多一次。
2. 必须收到201、有效Release，并按同一路径读回同一ID/内容/作者/draft/prerelease，重新核对tag双SHA和最终权限，再写入私有审计，全部通过才201。审计只有actor/repo/Release ID/tag/SHA，不保存正文/凭据。
3. 已测同tag重复原生409，仅在最终会话/身份/仓库上下文、当前write和非归档均复核通过后保留为409 `RELEASE_CONFLICT`，不覆盖原草稿；此复核失败则为 `RELEASE_WRITE_UNCERTAIN`。其余POST发出后的异常（包括401/403/404/422/429/500、网络、跳转、意外成功码/正文、读回不符、tag变化、撤权、审计失败）保守返回409 `RELEASE_WRITE_UNCERTAIN`，不能视为没有写入。
4. 不自动重试、回滚、删除、移动ref、清理或更名重发。请按同一仓库/tag/已知ID重新读取；无ID可由write成员查看drafts。若tag已消失导致门户读取也失败，需维护者使用本人已有权限在原生界面人工核对，保留待核对状态，不通过扩大权限/自动修复tag恢复。
5. 不承诺HTTP多步原子性、全局幂等、永久SHA锁定或完整Release生命周期。

## 开关与错误

独立`WEB_RELEASES_ENABLED=false`控制三接口，配置仅接受字面true/false；关闭503 `RELEASES_DISABLED`。显式开启的demo422 `UNSUPPORTED_RELEASES`，不伪造持久化。本批未修改实际.env、既有OAuth scopes或部署；模板仍默认false。

其余主要错误：400 INVALID_RELEASE_REQUEST；401会话；403写权限/CSRF；404资源/草稿隐私；409 STALE_RELEASE_TAG、RELEASE_TAG_UNAVAILABLE、RELEASE_CONTEXT_CHANGED、REPO_ARCHIVED、RELEASE_CONFLICT、RELEASE_WRITE_UNCERTAIN；413容量；422对象/单元不支持；502 INVALID_RELEASE_RESPONSE/上游畸形；503上游忙。原生拒绝正文/URL不透传，故障不变为空列表。

## 原生证据与限制

独立新实例`.runtime/phase2-isolated-1793972100320`：8组完成，读取与创建在上述限制下GO，不是产品验收。

- 已有轻量/附注tag及同名branch/tag准确解析；创建草稿ref完全不变。
- 重复同tag409，原草稿和refs不变。
- tag校验后删除/从未存在时，原生均201保存draft，但不创建ref；门户写后无法确认tag必须不确定。原生对tag移动没有expected-SHA CAS，不假装可原子绑定。
- 21published＋21draft，owner/write各过滤分页20/1/0一致；read-only不见draft、详情404，创建403。跨仓/撤权404；归档写入原生500，门户事前阻止。
- 关闭原生Release单元后列表200、创建201、详情404：门户三路均独立阻止。
- 原生PATCH draft:false会发布并发修改的正文与合成附件：发布继续排除，不能拿写前/写后查询或进程锁当CAS。
- 首次探测夹具创建同名branch/tag顺序错误失败；第二次错误假设关闭单元会统一拒绝，实测失败；两次失败日志/报告均保留，第三次修正探测并完整通过。没有反向清理或篡改失败证据。
- 首轮完整OAuth在前5个Release子组通过后，因测试夹具尝试删除已有Release且branch同名的tag而收到原生409；这不是门户创建失败。缺tag历史样本改用已证实的原生孤立草稿创建行为生成，产品仍要求已有tag；保留首轮失败记录并重跑完整集成，不能只凭前5组冒称完成。

## 最终验证与交接

- 服务411/411，Release专项37/37，辅助28/28，TypeScript及隔离构建通过。初始服务363，本批Release新增37，其余共享任务新增11项，未计作本批实现。
- 共享界面demo/mock浏览器本次68/68，无失败/跳过/重试；包括其他任务新增的Agent行级Diff UI/测试，不代表Release控件已接入。见`browser-tests-latest-ui.json`。其测试文件在运行期间/之后仍被并行修改，因此不将68通过冒称“最新工作区完整冻结验收”；早先64/66次通过及旧bundle导致新增两项失败的记录均保留。
- 全新Gitea28.2.0夹具`.runtime/phase2-isolated-1793974077342`完整28顶层组通过，保留原26组和1006文件大Diff。新增原生Release8子组与真实OAuth7子组，分别属于新增两顶层组，不能再加到28。
- Release真实OAuth覆盖本人writer/owner、附注tag、重复409、read-only隐私、实际GET/HEAD正文拒绝、CSRF/匿名/跨仓、归档/原生单元关闭、旧标签过期/缺失、历史孤立草稿整页拒绝、即时撤权。
- 记录179份源码/配置指纹；Release与所有运行时源码最终未变，1份共享`tests/browser/coding-agent.spec.ts`仍有并行编辑，差异如实保留，不称179份全部冻结。完整28组的原生后端与当前相同；后续共享Agent行级Diff UI另做重构建/68项mock浏览器回归，未重跑其新UI真实OAuth，不混作新的Agent产品验收。没有覆盖、回滚其他任务改动。
- 22份既有evidence JSON、7份既有contract JSON和196张历史PNG指纹全部不变。失败夹具与日志不覆盖。模型/OSV/Verifier仍显式mock，无真实Runner/项目执行、实际.env修改、生产启用、提交或推送。

可复验证据：[本批报告](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/backend-release-capabilities-20261106.json)；完整外部资料`E:/WHU-hub/review-20261106-b-releases-25e89a01`。最终原生及门户报告在上述新夹具的`release-capabilities.json`、`portal-releases-report.json`及`report.json`。

## 后续契约收紧批次（2026-11-06）

按原批准三接口范围修复4类缺口：完整C1控制字符拒绝、路径编码前异常仓库/owner Unicode拒绝、read-only畸形草稿先隐藏、重复409后最终当前授权复核。新增12项测试先失败；首轮48/49定位适配器编码边界，再最小修复为49/49。未新增scope、接口、发布或附件能力。

本批全新实例`.runtime/phase2-isolated-1793976978416`完整28顶层组通过，原生Release8/真实OAuth7仍为内部子组，保留1006文件大Diff；真实HTTP新增C1名称/正文400检查。服务423/423，后续共享Agent增加8项后431/431，辅助28/28、类型检查/独立构建通过。

本轮初次共享界面68/68浏览器通过；之后共享任务新增3项Agent修订UI用例，最新独立构建后71项为68通过/3失败，缺少修订表单控件，**当前共享工作区浏览器并非全绿**。相关失败与一次Agent服务失败均保留；B未修改这些用例/界面，其后服务24/24专项及431/431全套通过不代表原失败原因已独立确认。详见[集中对接红项](backend-ac-handoff.md)。

联调启动时179份源文件按哈希完整保存在外部快照，当前5份Agent相关源码/类型/测试有并行变化，不将28组或早一轮68项冒称当前最新全工作区冻结验收。Release实现/路由/专项/验证器及其运行时授权适配器未变。23份旧证据JSON、8份旧示例JSON与196张PNG保留；旧批报告不覆盖。

新证据：[契约收紧与共享回归状态](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/backend-release-hardening-20261106.json)。外部资料：`E:/WHU-hub/review-20261106-b-release-hardening-fea3cda3`。B剩余职责见[连续路线](backend-b-remaining-roadmap.md)；[通知只读确认稿](superpowers/specs/2026-11-06-notification-inbox-read-design.md)待用户批准，现有scope读取通知403，本轮未扩大授权。A/C签收、UI及生产状态仍未完成，B全量未完成。

当前A没有新增Release UI；AB09/BC09详见[集中对接清单](backend-ac-handoff.md)，A/C非作者复核、Release UI/产品验收与生产批准PENDING。后续发布等业务仍由B另行设计，不是只剩等待A/C。
