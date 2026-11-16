# Markdown Issue 模板显式应用

> 2026-11-16后续：[CRLF模板头语义兼容修复](backend-template-crlf.md)在完整源证明下派生提示与去头正文，LF外层CRLF示例正文不二次解析。新增有界源GET及yaml@2.9.1依赖，旧显式title/body-only不自动应用元数据，显式元数据仍需write；没有源文件写或新UI。兼容修复累计仍82，[最终验证回执](evidence/2026-11-15-template-crlf.md)；完整模板/配置管理及高级表单未完成，非作者/生产PENDING。下方“未解析CRLF/无解析器或依赖/无额外GET”等描述保留各自历史切片事实，不代表本次修复后当前行为。

> 2026-11-14：另有[模板标签/负责人/分支显式应用](backend-template-metadata.md)，独立默认关闭、两格式需当前write，显式预览/确认后仅一次创建POST；不是对下述旧title/body-only或只读接口隐式应用元数据。累计53限定子项，完整模板/F08/全B仍未完成。

> 2026-11-13后续[模板固定/刷新身份一致性修复](evidence/2026-11-13-template-identity-guards.md)：共享读取helper在初始及每次准入同时校验固定请求身份与刷新身份的actor/token/精确grant；即使刷新返回独立新对象也不能漏检固定凭据变化。旧HTTP/投影/规则及写入未知边界不变，不新增能力或scope，累计仍52；不声称真实OAuth已注入身份对象分离或原子撤权。

F08的限定后端闭环：读取原生Markdown模板，用户明确编辑完整标题/正文，预览后确认创建普通Issue。不是完整模板引擎、自动元数据应用或模板管理；不新增UI/本地模板表/依赖/数据库/scope，不改旧普通创建或表单HTTP。学校SSO排除，仅本地提交，不自动push/合main/部署。

## 配置和接口

严格`WEB_ISSUE_MARKDOWN_APPLY_ENABLED=false`，依赖`WEB_ISSUE_TEMPLATES_ENABLED=true`，不依赖/开启forms或form submit。原精确四scope；当前read成员可用（同原生普通Issue权限，不要求write/admin），必须有效同actor/规范login/token/supported grant/会话、同仓库/默认分支和明确开启的Issues单元。归档可读及预览，但不能提交；Demo422。

共同前缀`/api/portal/v1/repos/:id/issue-markdown-templates`：规范正整数仓库ID，无query，Origin/CSRF/维护守卫保持，全部私有no-store。

| HTTP | 契约 |
|---|---|
| GET/HEAD 前缀 | `MarkdownIssueTemplates`：`{templates:[...仅format:markdown投影],revision,complete:true,nonAtomic:true}`；GET/HEAD不接受body/传输标记，HEAD空正文 |
| POST `/preview` | 仅`fileName,expectedRevision,title,body`；200 `MarkdownIssuePreview`：`{fileName,title,body,revision,nonAtomic:true}` |
| POST `/submit` | 同preview字段，再加`confirm:true,nonAtomic:true`；201 `TemplateIssueSubmission`：`{issue:{id,number,title,body,state:"open"},nonAtomic:true}` |

POST bodyLimit128KiB。title/body都必须显式传入字符串：标题原输入最多200 UTF8字节，禁止单行控制字符、trim后非空；正文最多32768 UTF8字节，保留CRLF/空白，明确允许空字符串，禁止不合规控制字符/损坏Unicode。没有变量替换、自动默认值、追加/合并正文或HTML执行；正文可与模板原文不同。A可用目录content/title初始化编辑器，但预览/提交不能省略它们。**模板labels/assignees/ref均不自动应用**；禁止请求添加这些字段/answers等额外字段，不能把form.yaml交给此接口。预览不接受confirm/nonAtomic。

目录沿原模板50项、单内容32768/投影容量等限制；**新返回包括revision的完整envelope最多262144字节**，不截断。只返回Markdown投影，隐藏表单结构/assignees等原生私有字段；revision使用两轮完整原生目录proof，绑定actor/token/精确grant、仓库身份/可见性/归档/默认分支及全部原生字段，包含未展示表单/metadata变化。map key顺序忽略，数组顺序保留。空目录200＋空templates＋revision；不是仓库所有文件/配置都被原生识别的保证。

关闭503 `ISSUE_MARKDOWN_APPLY_DISABLED`；非法输入400，超限413 `ISSUE_MARKDOWN_LIMIT`或继承模板限制；未知/非Markdown文件404 `ISSUE_MARKDOWN_NOT_FOUND`；旧/跨actor或变化409 `ISSUE_MARKDOWN_CHANGED`或继承目录/仓库冲突；Issues关闭422、未知502、当前仓库不可见404、匿名401（POST可先CSRF403）。无GET/HEAD submit。维护模式拒绝所有POST含preview，GET目录仍可读。新能力不改变旧`/issue-templates`三字段形状或forms的256字节预览/200字节提交规则。

## 原生来源和创建边界

不从任意URL/原始文件重读，不自建YAML/frontmatter解析器；目录content是原生投影，而不是对所有Markdown文件的重新解释。Gitea28.2.0夹具发现：**全CRLF frontmatter未被原生识别**，labels/assignees为空，frontmatter保留在content，about含换行。最初该夹具被单行about校验整目录502拒绝（旧回执保留当时事实）；[2026-11-14多行描述修复](backend-template-description.md)后，限额内about/正文按原生原文保留，可显式预览/应用，但不剥离或推断frontmatter元数据。LF frontmatter＋CRLF正文正常识别且正文保真；仍不是完整CRLF frontmatter语义兼容。

预览先后两次完整目录观察（每次双原生GET），当前revision和准确Markdown filename必须匹配，再返回显式编辑结果。提交复用相同预览；抽出已有表单创建核验供两个实际调用者共享，旧表单错误码/审计/HTTP不变。当前非归档read、同凭据/仓库/默认分支持续核验，单次固定POST `/repos/:owner/:repo/issues`仅`{title,body}`、严格201/UTF8 JSON。核验正整数id/number、同仓库/作者、open普通Issue、精确内容、空labels/assignees/assignee/milestone/ref/assets/projects且未锁定；两次固定number回读，再完整模板观察和最后授权。成功ID-only审计`issue_markdown.submitted`，detail=`id:number:non-atomic`。

首次派发前保留原错误；派发后任何异常均503 `ISSUE_MARKDOWN_SUBMIT_UNCERTAIN`，包括坏返回、上游状态、撤权/退出/归档/单元/模板/默认分支变化、最终授权或审计失败。Issue可能已创建，不返回部分私有结果，不自动重试/按同名认领/删除补偿；关闭开关不撤销Issue。仍获授权时只读人工核对，同名结果不是确定操作回执。

**revision不是幂等键/一次性票据/创建锁。相同请求显式重放可能重复创建；错误If-Match也不阻止原生重复。** 没有事务/CAS/持久幂等/ABA或原子授权隔离，最后核验后的变化仍在。普通Issue会触发原生通知/提及/Hook/自动化，不能隔离或撤回；需要exactly-once的环境不得开启。

## 验证和A/C交接

[回执](evidence/2026-11-13-markdown-issue-apply.md)区分初始CRLF原生夹具失败、强化发现、17行为红、新envelope边界红及全部复验。原生4组，真实四scope双context6组，另旧表单真实OAuth5组兼容复验。实际模板编辑/归档/单元/撤权/退出、显式编辑和空正文、原Issue/ref保留；独立真实native201后产品外fixture撤权，503且一个Issue仍持久存在，无重试/补偿。产品共4次只title/body创建、成功3条ID-only审计，另1实际创建未成功审计；审计不是完整已应用操作账本。

成本：目录2固定模板GET，preview4，submit最多8固定资源GET＋1 POST，另多次当前身份/仓库核验。沿原适配器每原生请求超时/响应限制，**没有整体deadline/取消/全站并发速率/生产容量承诺**，不自动轮询。UI须安全展示纯文本Markdown，禁用原始HTML/自动远端加载，明确展示实际内容和未应用提示，人工确认后仅派发一次；失败/退出/换身份清私有目录/答案/预览/结果。没有新UI验收，非作者/独立预算/生产签收前保持关闭。

新增1个限定能力，累计51后端能力/修复子项，不是51完整包；完整规则/配置、模板元数据应用/管理、可靠依赖写/子任务/重复/批量/高级治理、CRLF frontmatter兼容及新UI/非作者/容量/生产、F08/全B仍缺。
