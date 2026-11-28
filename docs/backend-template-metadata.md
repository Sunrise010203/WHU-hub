# 模板元数据显式应用（受限、默认关闭）

> 2026-11-21多行标签描述核对：模板labelRows及完整来源目录在本轮产品修复前即已支持CR/LF/tab，新增两格式标签描述/控制符/确认变化/写后未知测试已证实；上一批组织治理摘要把“高级绑定拒绝多行”扩展成“模板也拒绝”不准确。本轮只修高级仓库定义/绑定的消费不一致，不改模板产品代码、不自动归一化描述。当前结论及真实链见[R02唯一摘要](evidence/2026-11-20-r02.md)，旧冻结制品不改写。

> 2026-11-21高级仓库标签应用已本地验证：产品`d953094`，3401服务与真实投影OAuth10及旧CRLF11/标签10通过；当期错误/来源限制与冻结索引只认[R02唯一摘要](evidence/2026-11-20-r02.md)。本页历史计数不是当前全B完成数，非生产/容量或组织共享标签签收。

> 2026-11-16后续：[CRLF模板头语义兼容修复](backend-template-crlf.md)在完整源证明下派生提示与去头正文，LF外层CRLF示例正文不二次解析。新增有界源GET及yaml@2.9.1依赖，旧显式title/body-only不自动应用元数据，显式元数据仍需write；没有源文件写或新UI。兼容修复累计仍82，[最终验证回执](evidence/2026-11-15-template-crlf.md)；完整模板/配置管理及高级表单未完成，非作者/生产PENDING。下方“未解析CRLF/无解析器或依赖/无额外GET”等描述保留各自历史切片事实，不代表本次修复后当前行为。

F08新增独立入口，为现有Markdown模板和受限表单一次创建普通Issue并应用原生模板的labels、assignees、branch ref。**不是创建后补写，不把原生提示当权限，也不改变旧title/body-only接口。** 无新UI/数据库/依赖/scope，学校SSO排除。

> 当前补齐高级标签仅沿用独立显式metadata开关，不要求开放仓库标签管理；旧title/body-only仍不应用任何提示。完整定义的exclusive/archived变化继续绑定revision，写后变化一律未知，不补写或删除。组织共享标签来源/治理及其余原F08仍待审计，不据仓库来源子集签收全R02.1。

## 配置、权限及旧接口

严格`WEB_ISSUE_TEMPLATE_METADATA_ENABLED=false`。启用须同时开启templates及form submit、Markdown apply至少一种；form沿旧forms依赖，所选format还须对应旧提交开关开启。不会隐式开启任何旧开关。Demo422；全局Origin/CSRF/维护守卫不变，所有响应private/no-store。仅POST，不新增GET/HEAD目录接口。

新preview和submit均要求**当前write**、非归档、Issues明确开启，同actor/id/规范login/token/精确受支持grant及会话、仓库身份持续复核；固定请求identity与refresh返回identity都要一致。原四scope：`write:user write:repository write:issue read:organization`。不要求admin。原生read成员POST201会静默丢弃labels/assignees但保留ref，因此不能凭201认定元数据已应用；新接口在派发前独立拒绝read。旧模板/forms/Markdown读取及旧title/body-only提交权限、字段/错误码不变，不因新开关开启而自动应用元数据。

## 请求及结果

共同前缀`/api/portal/v1/repos/:id/issue-template-metadata`，规范正整数id，无query。POST bodyLimit128KiB，未知字段包括调用者自带labels/assignees/ref全部400。

1. 从旧`/issue-forms`或`/issue-markdown-templates`目录取得所选fileName和revision，称为`templateRevision`。
2. POST `/preview`仅`{format:"form"|"markdown",fileName,templateRevision,title,answers|body}`；form只能answers，Markdown只能body。复用旧显式答案/编辑校验，不用默认答案、不插值/追加正文。Markdown原title输入200 UTF8字节，form仍沿旧输入256校验后trim；新入口最终标题都须≤200字节。正文≤32768字节，Markdown允许显式空串/保留CRLF，旧完整表单规则仍适用。
3. 200 `TemplateMetadataPreview`：`{format,fileName,title,body,templateRevision,metadata,revision,nonAtomic:true}`。`metadata`为`{labels:[{id,name}],assignees:[{id,login}],ref:{name:"refs/heads/...",commitSha}|null}`。展示最终标题/正文和**全部实际元数据**，人工明确确认。
4. POST `/submit`同preview字段，再加`{expectedRevision:preview.revision,confirm:true,nonAtomic:true}`。重新构建预览匹配后仅一次原生POST，201 `TemplateMetadataSubmission`：`{issue:{id,number,title,body,state:"open",labels:[{id,name}],assignees:[{id,login}],ref:string},nonAtomic:true}`。不要混用两个revision。

preview revision绑定actor/token/精确grant、仓库id/root、最终内容、完整原生模板proof和两轮候选观察/分支SHA。完整模板proof含未选模板和未展示原生字段；候选标签仅绑定id/name/color/description/exclusive/archived，可分派账号仅绑定id/login，**不声称绑定其所有原生字段**。候选按id排序；template原数组顺序有意义、map key顺序规范化。结果完整envelope≤256KiB，超限不截断。

## 可应用范围与完整有界读取

- 原生模板labels最多100项、名称100字节；必须无重复，每个精确名称唯一解析到本仓库非归档标签。2026-11-21起显式应用支持含`/`、字面`::`及互斥标签，但所选集合不能有两个同原生互斥scope标签。scope仅由exclusive=true且最后一个非首尾`/`前缀确定，大小写敏感，`::`不是scope；普通同前缀标签不互斥。完整集合预览/一次创建，不自动选择“赢家”或丢弃任何标签。归档、同名歧义、缺失、重复或互斥冲突仍422整单拒绝、零派发。候选完整读取20条/页，最多100条且实际空页结束（最多6页），各页`x-total-count`须有效一致且与完整结果相等，唯一id；不取第一页假装完整。投影name≤1024、description≤16384字节，严格UTF8/控制字符校验，description允许合法多行。
- assignees null为空，否则≤50个ASCII安全账号名；大小写折叠重复拒绝，大小写不敏感唯一解析为canonical id/login。原生`/assignees`在本版**不分页**，`page=2&limit=1`仍返回完整结果；一次读取完整最多100个，唯一id/折叠login，超限整单拒绝，不拿查询窗口假装全量。
- ref为空或原生哨兵`refs/heads/`明确无分支；否则仅`refs/heads/<name>`，沿现有refs安全名称子集，不支持tag/任意SHA。固定branch GET须返回精确名称和非零40位小写hex SHA，纳入revision。**Issue最终存储可变分支ref，不是将Issue钉在不可变commitSha。**
- 仅有对应非空提示才读取候选/分支。缺失/未知/重复/歧义/不可分派/不支持ref整单拒绝，不部分应用、不自动创建候选、不回退旧接口。两轮完整观察及最后授权检查不等于原子快照；读取后变化/ABA仍可能发生。

## 写入、未知结果及风险

派发前最终授权，单次原生POST `/repos/:owner/:repo/issues`精确五字段`{title,body,labels:[ids],assignees:[logins],ref}`；不用PATCH/多步补写。严格201及UTF8 JSON，核对正整数id/number、仓库/作者/open普通未锁定Issue、精确内容及全部label id/name、assignee id/login、ref；不接受milestone/assets/projects等额外应用。两次固定number回读，再重新完整预览及最后授权，成功只写ID-only审计`issue_template_metadata.submitted`，detail=`id:number:non-atomic`。

派发前保留原错误：关闭503 `ISSUE_TEMPLATE_METADATA_DISABLED`，非法400、容量413、所选模板404、不支持422 `UNSUPPORTED_TEMPLATE_METADATA`，旧或变化409 `ISSUE_TEMPLATE_METADATA_CHANGED`或继承模板冲突、无write403/不可见404/会话401（匿名POST可先CSRF403）、归档409、Issues关闭422/未知502、上游坏数据502。**派发后任何失败统一503 `ISSUE_TEMPLATE_METADATA_UNCERTAIN`**，包括原生非201/坏数据、元数据未全部应用、回读/模板/候选/分支/授权/审计失败。可能已经创建且元数据可能不完整，仍获授权时仅只读人工核对；不自动重试/按同名认领/补写/删除补偿，关开关也不撤销已创建Issue。

revision不是CAS/一次性票据/持久幂等键。同请求和错误If-Match都可重复创建；无事务、原子撤权/并发隔离/ABA防护。原生通知/提及/Hook/自动化副作用不可撤回，需exactly-once的环境不得开启。成功审计不是完整已应用操作账本，未知实际创建可能没有成功审计。

## 验证与交接

[回执](evidence/2026-11-14-template-metadata.md)保留失败先行、测试预期/类型修正和真实原生/OAuth证据。新17＋既有73＝90专项，服务1232、类型/Vite构建、冻结后原生4/真实四scope双context OAuth7及既有工作台4通过。OAuth真正普通write成员应用两种格式，真实候选/模板变更、归档/Issues关闭/降权/撤权/退出；native201后fixture撤权使503且单Issue元数据保留，无补写/删除。产品5 POST＝旧title/body1＋metadata4，metadata成功审计3。不是新UI/全浏览器/课程/生产或所有F域重新验收。

最坏preview24固定资源GET，submit50 GET＋1 POST，另多次身份/仓库核验；沿适配器单请求超时/响应限制，无整体deadline/取消/全站并发速率/生产容量保证。A须安全文本/Markdown展示（禁原始HTML/自动远端加载）、完整metadata及非原子风险确认，失败/退出/换身份清私有编辑/结果。C独立容量、非作者和生产签收前关闭；不代签、不自动push/合main/部署。

新增1个限定能力，累计53个后端能力/修复子项，不是53完整包。完整规则/配置、更多元数据类型/模板管理、CRLF frontmatter兼容、可靠依赖/子任务/重复/批量/高级治理及新UI/非作者/容量/生产、F08/全B仍未完成。

## 2026-11-21 完整仓库/组织标签候选（本地候选）

显式metadata有label提示时现在必须有原生0024仓库上下文catalog，最多100个仓库与所属组织标签总和，不再把repo-only列表冒充完整来源。目录版本、repo/owner/来源、稳定ID分页、总数、EOF、UTF8及容量都完整校验；来源也绑定双观察/revision。组织与仓库重名不会按优先级静默选择，而是422整单拒绝。旧title/body-only提交、无label提示入口及默认关闭不变，无新增OAuth scope/前端/依赖。缺失catalog端点404、200无版本证明422，均零业务派发，不回退组织API或旧repo-only目录。后续组织定义治理和R02.1原要求已本地B/API签收，当前结论见[R02唯一摘要](evidence/2026-11-20-r02.md)，不是A/C或生产签收。
