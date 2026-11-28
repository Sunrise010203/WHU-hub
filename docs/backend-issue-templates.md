# Issue 模板目录与 Markdown 正文只读后端

> 2026-11-16补充：[候选目录完整有界源快照](backend-issue-template-sources.md)已交付为管理前置，独立默认关闭；不改变本接口有效投影，不等于模板/配置创建编辑删除，业务完成数仍93。


> 2026-11-16后续：[CRLF模板头语义兼容修复](backend-template-crlf.md)在完整源证明下派生提示与去头正文，LF外层CRLF示例正文不二次解析。新增有界源GET及yaml@2.9.1依赖，旧显式title/body-only不自动应用元数据，显式元数据仍需write；没有源文件写或新UI。兼容修复累计仍82，[最终验证回执](evidence/2026-11-15-template-crlf.md)；完整模板/配置管理及高级表单未完成，非作者/生产PENDING。下方“未解析CRLF/无解析器或依赖/无额外GET”等描述保留各自历史切片事实，不代表本次修复后当前行为。

> 2026-11-14后续：[多行描述兼容修复](backend-template-description.md)允许有界about原样含CR/LF/tab，仍禁止其它控制字符；合法多行描述不再导致整目录失败。全CRLF Markdown仅保留原生未解析的frontmatter正文，不推断元数据，不代表完整CRLF语义或模板管理完成；无新API/权限/写能力，累计仍63。

> 2026-11-14：另有[模板标签/负责人/分支显式应用](backend-template-metadata.md)，独立默认关闭、两格式需当前write，显式预览/确认后仅一次创建POST；不是对下述旧title/body-only或只读接口隐式应用元数据。累计53限定子项，完整模板/F08/全B仍未完成。

> 2026-11-13后续[模板固定/刷新身份一致性修复](evidence/2026-11-13-template-identity-guards.md)：共享读取helper在初始及每次准入同时校验固定请求身份与刷新身份的actor/token/精确grant；即使刷新返回独立新对象也不能漏检固定凭据变化。旧HTTP/投影/规则及写入未知边界不变，不新增能力或scope，累计仍52；不声称真实OAuth已注入身份对象分离或原子撤权。

> 后续独立默认关闭的[Markdown模板显式应用](backend-markdown-issue-apply.md)提供编辑预览/确认创建；旧目录HTTP仍无写且三字段形状不变，不自动应用元数据。

> 后续增量：[受限Issue forms](backend-issue-forms.md)另设独立默认关闭的结构/校验/预览接口。**本文旧接口仍保持摘要和投影稳定性语义**，不因新接口交付而变成完整表单/创建接口；下文“未交付”描述保留其原切片边界，最新范围见新契约。

本切片只补F08的原生可识别模板目录、Markdown正文和表单摘要，不是完整表单填写/验证、模板管理或自动建Issue。Gitea是唯一内容源，无本地模板表/解析器/抓取HTML/后台任务；学校SSO排除，默认关闭，仅本地提交，不推送合main/部署。

## 开关与接口

`WEB_ISSUE_TEMPLATES_ENABLED=false`，独立严格true/false，不启任何写开关、不扩原精确四scope。真实Gitea模式；当前有效登录/grant/会话与仓库read必需，归档可读，Issue单元必须明确开启。

`GET/HEAD /api/portal/v1/repos/:id/issue-templates`，没有query或请求正文，拒绝page/ref/file/actor/URL/传输标记，不接受任意原生路径。HEAD成功空正文，全部响应沿用私有no-store。

成功JSON（纯合成示例）：

```json
{"templates":[{"fileName":".gitea/ISSUE_TEMPLATE/bug.md","name":"Bug report","about":"Describe a bug","title":"[Bug] ","labels":["bug"],"ref":"refs/heads/main","format":"markdown","content":"## Reproduction\nDescribe it.\n"},{"fileName":".gitea/ISSUE_TEMPLATE/form.yaml","name":"Form","about":"Structured report","title":"","labels":[],"ref":"refs/heads/","format":"form","content":null}],"complete":true,"nonAtomic":true}
```

- `format=markdown`提供原生剥离frontmatter后的content纯文本，不另行按fileName读取原始文件。
- `format=form,content=null`明确只读摘要，**不是空表单正文或已支持表单**。不返回/解析/执行结构化body、attributes、validations、可见性规则或assignees。
- labels只是模板声明的名称提示，不是当前仓库标签ID/可用性/授权证明，不自动应用。原生labels:null规范化为[]。
- ref是原生未解析的提示文本，可能是`refs/heads/`，不代表已解析的现存分支或固定提交；不据此派发请求、自动切分支/建Issue。
- complete只指当前原生可识别目录的完整投影，不代表仓库所有模板文件/配置都被原生识别、表单body完整或整个Issue产品完成。目录原生不分页，不暴露分页/截断假象。

## 容量、真实性与当前授权

两轮独立固定GET `/issue_templates`，必须200且原始字节为完整有效UTF8 JSON；空正文、损坏UTF8或畸形JSON为502，不能经通用adapter空正文归一化冒充JSON null。该版本实测的**200/null**和空数组可在当前授权下表示可用空目录。404/403/其它状态不当空，不增加原始404例外。每轮验证/限制如下，任何错误整目录失败：

- 最多50个模板、无重复fileName；fileName相对路径文本1024字节，拒绝空段、`.`/`..`和反斜杠，不据其发起文件/网络访问。
- name256、about2048、title1024、ref512字节；name非空。labels最多100个，每个非空100字节；未知/损坏类型不静默省略。
- Markdown扩展名md、body必须null，content最多32768字节；表单yaml/yml须原生body数组和空content，只投影摘要。未知格式整页422，而非丢弃后称完整。
- 所有输出文本严格UTF8/控制符校验，Markdown正文及about允许CR/LF/制表且不归一化；其它字段仍单行。整个JSON模板投影最多262144字节，超限413，不截断。

两轮**投影及顺序**必须一致；未返回的表单结构/assignees不作内容稳定保证。每轮前及返回前复核当前仓库/单元，MetadataContext绑定仓库身份/所有者/名称/可见性/归档，额外绑定默认分支和actor/token/精确grant/本地会话。当前read、Issue单元关闭、撤权或退出不能靠旧目录绕过；默认分支或投影变化409，缺权限/单元/未知状态整页拒绝，不泄漏部分正文。

## 错误与使用限制

非法query/正文400；未登录/退出/actor或凭据变化401，缺grant403；关闭503，Demo422。当前单元关闭422、未知单元/归档状态502；畸形502、容量413、未知格式422、观察变化409。原生403/404沿既有隐藏策略整目录404，重定向/网络/服务异常502，429为503；不自动重试失败。

name/about/title/labels/ref/fileName/content均为用户文本，可主动包含个人信息、HTML、脚本样例或链接，不承诺文本脱敏。A应按纯文本或明确安全的Markdown方式展示，禁用原始HTML和自动加载远端资源；不能执行模板内容/表单规则或把提示当已确认的创建输入。

两次目录与顺序权限复核不是原子Git/权限快照，未固定commitSha，最后观察后仍有并发窗口；不承诺模板表单内容原子性或整个目录的Git树完整性。最多2次目录GET并伴随多次当前仓库/身份核验，沿用单次原生超时/响应上限，无整体deadline、取消/全站并发/速率/生产容量保证。新UI、模板管理、完整表单与自动应用/创建、非作者及生产签收仍未交付。

Gitea28.2.0原生实测：read可读取私库目录/Markdown正文/表单摘要；page/limit被忽略，空目录200/null，归档200，关闭Issue单元仍200且返回模板，真实成员撤权404。因此门户必须主动检查当前Issue单元。最终证据与计数见[本批回执](evidence/2026-11-12-issue-templates.md)。
