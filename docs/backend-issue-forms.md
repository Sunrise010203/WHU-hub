# 受限 Issue 表单读取、校验与 Markdown 预览

> R02.1当前本地开发：独立默认关闭的presentation开关已扩展numeric/隔离regex、list、hide_label及字段/选项visibility；关闭开关的旧基础契约不变。所有提交入口共享服务端校验；明确语义差异与资源限制见[展示/规则契约](backend-issue-form-presentation.md)。完整R02.1尚未签收，旧批次限制及回执保留历史时点。

> 2026-11-14：另有[模板标签/负责人/分支显式应用](backend-template-metadata.md)，独立默认关闭、两格式需当前write，显式预览/确认后仅一次创建POST；不是对下述旧title/body-only或只读接口隐式应用元数据。累计53限定子项，完整模板/F08/全B仍未完成。

> 2026-11-13后续[模板固定/刷新身份一致性修复](evidence/2026-11-13-template-identity-guards.md)：共享读取helper在初始及每次准入同时校验固定请求身份与刷新身份的actor/token/精确grant；即使刷新返回独立新对象也不能漏检固定凭据变化。旧HTTP/投影/规则及写入未知边界不变，不新增能力或scope，累计仍52；不声称真实OAuth已注入身份对象分离或原子撤权。

> 后续另有独立默认关闭的[受限表单显式提交](backend-issue-form-submit.md)：只创建标题/正文、不应用元数据，非原子且无持久幂等。本文原目录/预览HTTP仍不写入；旧批次未完成描述保留当时事实。

只交付F08的一个限定后端子集，不是完整表单、Issue创建、模板管理或完整F08。Gitea是唯一内容源，没有本地模板表、YAML执行器、新UI/数据库/依赖或新OAuth权限。学校SSO排除。

## 开关、权限与接口

`WEB_ISSUE_FORMS_ENABLED=false`，严格true/false，依赖`WEB_ISSUE_TEMPLATES_ENABLED=true`，不启任何产品写开关。真实Gitea模式、当前有效会话/精确支持grant和仓库read必需；原四scope可用。不要求write，归档仍可读和预览；Issue单元必须明确开启。Demo422，关闭503。

- `GET/HEAD /api/portal/v1/repos/:id/issue-forms`：无query/正文/传输标记。成功返回`IssueForms`（[共享类型](../shared/issue-forms.ts)），仅原生yaml/yml表单；Markdown模板仍使用旧接口。原生目录中任何表单不受支持时**整目录失败**，不静默跳过。
- `POST /api/portal/v1/repos/:id/issue-forms/preview`：无query，JSON仅`fileName/expectedRevision/title/answers`，需要Origin与当前CSRF。此POST仅计算纯文本，不创建Issue、不修改模板/分支、不应用labels/assignees/ref。
- 全部响应`no-store, private`；成功HEAD空正文，但同样完整核验，不是廉价健康检查。旧`issue-templates` HTTP形状和摘要观察语义不变，不会因打开forms开关就向旧接口加入字段或执行表单规则。

预览输入（合成示例）：

```json
{"fileName":".gitea/ISSUE_TEMPLATE/report.yaml","expectedRevision":"<当前目录64位小写十六进制revision>","title":"My report","answers":{"summary":"New summary","details":"Line one\nLine two","severity":[1],"checks":[0]}}
```

成功仅返回`{fileName,title,body,revision,nonAtomic:true}`。title必须显式提供、非空且单行，最多256 UTF8字节；不自动采用模板title。未知filename404，不据filename拼接上游请求。revision绑定当前actor/token/精确grant、仓库身份/所有者/路径/可见性/归档/默认分支及**整个原生模板目录**，不是仅绑定当前表单。不能跨身份复用；assignee等未输出元数据变化也会使revision变化。revision是不透明观察摘要，不是提交SHA、签名或创建凭据。

## 支持的明确子集

每个字段只接受原生`type/id/attributes/validations/visible`。ID为1..64字节ASCII字母数字开头及字母数字/下划线/连字符，允许原生自动编号`0`，禁用constructor/prototype/__proto__，全表唯一。

`validations:null`视为无规则，仅支持布尔`required`。visible必须是包含`form`的无重复`form/content`子集；`content`决定是否生成正文。未知/条件可见性、content-only、未知规则或属性整目录422。所有可填写字段即使不生成正文，也必须满足校验。

| type | 支持attributes | answers |
|---|---|---|
| markdown | value | 不接受答案，默认只显示说明，不进正文；明确content时按模板Markdown纳入 |
| input | label/description/placeholder/value | 单行字符串，最多8192字节 |
| textarea | label/description/placeholder/value | 多行用户Markdown，最多16384字节 |
| dropdown | label/description/options/multiple | 选中的**零起始选项下标数组**，multiple=false最多1项 |
| checkboxes | label/description/options | 下标数组；每项仅label/required，逐项必选和组required均校验 |

原生默认value仅在schema展示，不当成已填写答案。缺失的文本/选择分别为空字符串/空数组；required文本去空白后非空，required组至少一项。禁止未知ID、markdown答案、错误类型/负数/越界/重复下标。选择按模板选项顺序渲染，不按输入下标顺序。dropdown/checkboxes选项label须唯一，防止歧义。textarea render、dropdown default、自定义字段、regex等未支持，不执行也不忽略。

门户Markdown格式明确为`### label\n\nanswer`，段间空行；dropdown为选中名称逗号连接，checkboxes输出所有项的`- [x]`或`- [ ]`。空白可选文本不生成章节。label/input/选项按单行Markdown字面文本转义，textarea及明确纳入的markdown保留作者Markdown；**不承诺原生/GitHub渲染器字节等价**。

## 容量与错误

沿旧目录50模板/262144字节投影限额；每表单1..30字段、每选择1..20项，label256、description/placeholder2048、markdown值16384字节，文本默认同答案上限。整个表单响应262144字节、生成body32768字节、POST请求131072字节。所有值为严格UTF8，拒绝无效代理项及危险控制字符，单行文本拒绝换行；不截断结果。

畸形上游类型/ID/结构502，未知规则/属性422，超限413。非法请求/答案400，失效会话401，旧/缺CSRF先403，缺grant403，模板/身份绑定观察变化409，隐藏的原生403/404整目录404。原生空目录200/null及[]是授权下的可用空集合；空正文、损坏UTF8/JSON及403/404不是空。网络/重定向502，429为503。不自动重试失败，不将错误显示为空表单或旧预览成功。

## 稳定性、安全与运行边界

复用旧固定`/issue_templates`两轮原始UTF8 JSON读取，额外比较完整原生结构；对象key排序不重要（Gitea map编码顺序会变），字段/选项/模板数组顺序重要。每轮前、最终返回前复核仓库read/单元/默认分支/actor/token/grant/会话。预览先完整观察、比较expectedRevision、校验/渲染，再完整观察并比较revision后才返回。因此GET为2次目录GET，preview为4次，另有多次当前身份/仓库核验；不发产品上游写请求。

这是非原子观察，存在ABA及最后复核后的权限/模板变化窗口，不保证Git快照或实时强一致。单次原生超时/响应上限仍在，但没有整体deadline、取消、全站并发/速率或生产容量承诺；不要自动轮询。revision冲突应重新读、让用户复核填写，不悄悄重提交旧答案。

模板说明、名称、默认值、用户答案可能包含个人信息、HTML/脚本示例/链接，错误不回显私有答案但成功内容不保证脱敏。A仅按纯文本或禁用原始HTML及自动远端加载的安全Markdown展示；不得执行字段规则或把预览当已建Issue。退出/身份切换清除私有schema/答案/预览，不能把revision转交其它用户。

Gitea28.2.0实测五种字段、默认编号/visible/validations；read成员可预览，归档可读。原生关闭Issue单元仍返回表单，门户必须另行拒绝；真实撤权拒绝。实际文件编辑使旧revision失效，产品操作无Issue创建/refs修改。证据与限制见[本批回执](evidence/2026-11-13-issue-forms.md)。完整规则/配置/管理、模板应用和创建、新UI、非作者/容量/生产签收仍缺；默认关闭，仅本地提交，不自动push/合main/部署。
