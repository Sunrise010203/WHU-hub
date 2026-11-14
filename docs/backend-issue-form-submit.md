# 受限 Issue 表单显式提交

> 2026-11-14：另有[模板标签/负责人/分支显式应用](backend-template-metadata.md)，独立默认关闭、两格式需当前write，显式预览/确认后仅一次创建POST；不是对下述旧title/body-only或只读接口隐式应用元数据。累计53限定子项，完整模板/F08/全B仍未完成。

> 2026-11-13后续[模板固定/刷新身份一致性修复](evidence/2026-11-13-template-identity-guards.md)：共享读取helper在初始及每次准入同时校验固定请求身份与刷新身份的actor/token/精确grant；即使刷新返回独立新对象也不能漏检固定凭据变化。旧HTTP/投影/规则及写入未知边界不变，不新增能力或scope，累计仍52；不声称真实OAuth已注入身份对象分离或原子撤权。

F08限定后端：将[已校验的受限表单](backend-issue-forms.md)渲染成标题/正文，显式确认后创建一个普通Issue。不是完整模板引擎、元数据应用、事务或持久幂等；不改既有普通Issue创建接口，不提供新UI。学校SSO排除，仅本地提交，不自动push/合main/部署。

## 配置、权限和HTTP

严格`WEB_ISSUE_FORM_SUBMIT_ENABLED=false`，依赖`WEB_ISSUE_FORMS_ENABLED=true`（继承templates依赖），原四OAuth scope不变，不启其它写开关。当前read成员即可（与原生普通Issue创建一致，不要求write/admin），但必须非归档、Issues明确开启、同actor/规范login/token/精确supported grant/会话、同仓库及默认分支。Demo422。

`POST /api/portal/v1/repos/:id/issue-forms/submit`，规范正整数仓库ID，无query，保留Origin/CSRF/维护守卫，bodyLimit128KiB。仅接受：

```json
{"fileName":".gitea/ISSUE_TEMPLATE/report.yaml","expectedRevision":"<当前actor表单目录64位小写hex revision>","title":"Report","answers":{"summary":"Explicit summary","details":"Details","severity":[1],"checks":[0]},"confirm":true,"nonAtomic":true}
```

fileName/title/answers/revision沿原preview校验与五种字段明确子集，不执行未知规则。title显式输入并trim，**提交标题最多200 UTF8字节**（预览原256字节不变）；生成正文最多32768字节。默认答案不会自动提交。禁止body/labels/assignees/ref/其它额外字段；**模板labels/assignees/ref均不自动应用**，包括真实存在的名称/用户。原preview/目录HTTP仍无写，预览不能传confirm/nonAtomic。

成功201，`IssueFormSubmission`：`{issue:{id,number,title,body,state:"open"},nonAtomic:true}`，正文完整返回；不返回author、邮箱、URL、repo对象或模板私有信息。私有no-store。关闭503 `ISSUE_FORM_SUBMIT_DISABLED`；非法输入400、标题/body超限413、未知表单404、旧或跨actor revision/模板或仓库变化409、归档409、Issue单元关闭422/未知502、当前仓库不可见404、匿名401（POST可先CSRF403）。本入口没有GET/HEAD，目录仍支持HEAD；维护模式沿全局规则拒绝所有POST，包含既有preview，但GET目录仍可读。

## 创建流程及不确定边界

1. 绑定当前actor/token/精确grant/会话、非归档read仓库/Issue单元及默认分支。
2. 复用`previewIssueForm`：两次完整表单结构观察，校验revision、所有字段/答案规则、渲染后再观察，合计4次原生模板GET；派发前重新授权。
3. **单次固定原生POST `/repos/:owner/:repo/issues`**，正文仅`{title,body}`，必须201；严格UTF8 JSON，核验当前actor、同仓repo ID/owner/name、普通open Issue及内容一致。
4. 两次固定返回number的Issue GET及当前授权，要求ID/number/标题/正文一致，labels/assignees/assignee/milestone/ref/assets/projects无自动应用且未锁定。再完整表单观察（2次模板GET）比对原revision，最后授权和纯ID审计`issue_forms.submitted`，detail=`issueId:issueNumber:non-atomic`。

首次派发前保留原错误；**派发后任何失败均503 `ISSUE_FORM_SUBMIT_UNCERTAIN`**，包括原生403/404/422/429、超时/坏响应、返回或回读不一致、模板/默认分支变化、撤权/退出/凭据变化、最终授权或审计失败。Issue可能已经存在，不返回私有部分结果，不自动重发、按同名认领或删除补偿；关闭开关不撤销已创建Issue。

**revision不是幂等键、一次性提交令牌或创建锁。相同请求显式重放可能再创建一个Issue。** 即使服务只派发一次，也不能保证客户端/代理重复请求只创建一次。超时、连接断开或503后仍获授权的用户只能先只读人工核对，不能按同名搜索结果当确定操作回执。需要exactly-once或持久防重复的环境不得开启当前接口；未来须独立设计持久幂等/协调，不能靠审计或模板revision冒充。

创建可触发原生通知、提及、Hook/自动化等副作用；这是普通Issue创建，不提供通知/事件隔离或撤回。最后核验与写入之间仍有并发/授权窗口，模板可能在最后观察后变化，ABA无法完全识别。回读也不冻结所有评论/讨论/仓库状态，不是事务或防覆盖保证。

## 原生、成本与交接边界

Gitea28.2.0全新私库实测read成员201创建、UTF8/CRLF原样保留、错误If-Match不阻止创建，同样请求第二次得到不同ID。归档原生423、Issue单元关闭403、撤权404；门户独立前置守卫，但不能消除派发竞态。强化夹具实际创建bug标签并返回有效模板assignee/ref，产品仍只写title/body、不应用提示。

真实四scope双context覆盖actor-bound revision、read提交、实际模板编辑、生命周期/撤权/退出；另明确产品外fixture在真实201后撤权，门户503且新增Issue仍存在、恰好一次POST、不重试/补偿。成功2条ID-only审计，另1条实际创建因撤权未成功审计；**审计不是完整已应用操作账本**。原Issue及refs独立核对保留；fixture修改模板的Git提交另行记录，不混称产品改refs。见[回执](evidence/2026-11-13-issue-form-submit.md)。

最坏**8固定资源GET＋1 POST**，另有多次当前身份/仓库核验；无整体deadline/取消/全站并发/速率/生产容量保证。UI须安全展示Markdown、禁用原始HTML和自动远端加载，明确展示实际标题/正文及未应用提示，人工确认后仅派发一次；失败/退出/换身份清理私有表单和结果。非作者/运行预算/生产签收前默认关闭。

新增1个限定能力，累计50后端能力/修复子项，不是50完整包。完整表单规则/配置、模板元数据应用/管理、Markdown模板应用、可靠依赖写/子任务/重复/批量和高级治理、新UI/非作者/容量/生产与F08/全B仍缺。
