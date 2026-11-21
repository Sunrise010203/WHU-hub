# Issue表单：代码文本域与下拉默认提示

F08模板兼容的一个限定后端能力，沿既有表单目录、预览和两种显式提交路径；不是完整表单规则、模板管理或新UI。[实施计划](plans/2026-11-14-issue-form-presentation.md)。

## 开关及兼容

`WEB_ISSUE_FORM_PRESENTATION_ENABLED=false`，严格true/false，开启依赖 `WEB_ISSUE_FORMS_ENABLED=true`（forms继续依赖templates）。不隐式启用普通提交、元数据提交、Markdown应用或写权限，不扩原四OAuth scope。

- 原有GET/HEAD `/api/portal/v1/repos/:id/issue-forms`、POST同路径的 `/preview`、`/submit`；无新query/客户端render参数。
- 原有POST `/api/portal/v1/repos/:id/issue-template-metadata/preview`、`/submit`，仅format=form的内容解析使用同一policy；Markdown分支不变。
- 原有登录/精确grant、仓库授权、Issue单元、CSRF、GET/HEAD无正文、query拒绝和no-store/private保持。Demo仍不模拟真实表单。
- 关闭新开关，原生包含render/default的扩展表单仍422，目录/预览/两种提交一致，不静默丢属性后提交。旧 `/issue-templates` 摘要不解析这些属性，仍原契约。
- 原生没有新属性时，不增返回字段、不改原textarea Markdown处理或默认答案规则；开关on/off目录与预览结果保持相同。仅改 `.env.example`，不修改真实环境或默认启用。

## textarea render

仅textarea允许原生 `attributes.render`，存在时投影为可选 `fields[].render`。是1..64字节ASCII标记，首字符字母/数字，其余字母/数字/`_ + . # -`；例如shell、text、c++、c#。它不是执行命令、HTML、模板表达式或任意Markdown info string。类型/UTF8/控制字符错误502，超过64字节413，空或不支持语法422；放在input/其它字段仍未知属性422。未知其它属性/validators不会因此放行。

显式非空答案生成门户确定的Markdown格式：反引号围栏长度至少3，且**大于答案内每个连续反引号段**；开围栏后接安全render标记、LF、未经转义/裁剪的答案，必要时补一个LF后闭围栏。CRLF、HTML形状文本、波浪线和反引号原文保留，不能用答案中的较短围栏提前闭合。没有render的textarea继续原有作者Markdown，不擅自围栏化；input仍转义单行Markdown。

答案的required规则不变，空白不变成源value默认值；includeInBody=false仍先校验必填再省略。该格式是**门户显式Markdown格式，不声称原生UI序列化字节一致或实际运行/高亮任何语言**。新增围栏计入原完整正文32768字节上限，过长413，不截断/拆分。单textarea仍16384 UTF8字节。

## dropdown default

仅dropdown允许原生 `attributes.default`，必须是options范围内的非负安全整数，**零基索引**；投影为可选 `fields[].defaultIndex`。不存在则不增字段。null、boolean、string、数组、非整数/不安全/负数/越界502，不做Number转换或默认为0。单选/多选均仅一个默认索引，不接受未核实的默认索引数组。

defaultIndex只供A提示原生建议。**预览和提交绝不替用户填写答案**：仍须显式提交数字索引数组；required缺少答案或空数组400，单选多项400，重复/越界拒绝，多选按options顺序输出。可选字段不填仍省略；源textarea/input的value也仍只提示。客户端不能在请求里注入render/default/defaultIndex覆盖源规则。

## 权限、版本及写后未知

复用同一完整原始模板canonical revision：render/default、字段/选项/visible/required及未投影原始结构变化都参与原先proof。旧revision409，前后观察变化丢弃完整结果，不返回半个目录/旧预览。固定/刷新actor/token/精确grant、默认分支、单元和仓库状态守卫不改；新增解析/围栏没有额外上游请求，但现有多次重读/授权放大仍在，无整体deadline/生产容量签收。

普通创建仍当前read、非归档仓库、显式confirm/nonAtomic，一次原生POST**仅title/body**；不自动应用源标签/负责人/ref。元数据创建仍当前write及旧独立开关，一次原生POST五字段，完整候选/proof及实际回读不变。两条链路的预览、提交前及写后重读都用同一policy。

原生201后实际撤权、模板改变或回读/最终核验失败仍未知503；可能已创建，禁止自动重试、同名认领、补写或删除/回滚补偿。没有事务/CAS/持久幂等或原子撤权承诺，相同确认请求仍可能重复创建/触发原生通知。审计仍成功时ID-only两类旧事件，无答案正文日志。

## 原生事实与覆盖边界

- 全新隔离Gitea 28.2.0的JSON真实返回render=shell、单选default=1、多选default=0；经原生模板选择器实际链接进入表单后，隐藏表单值分别为1/0，不把widget焦点selected误当多选已选集合。
- 初探误用短template路径打开了普通空白表单，未证明默认选择；原始报告保留。之后按原生chooser给出的完整编码路径验证真实字段及默认值，冻结门禁加入断言。
- 原生default数组/负数/null/string会使该fixture模板被丢弃，API **200/null**，不是客户端收到错误结构。门户对“已返回行”的严格验证由专项覆盖；无法从空原生目录反推Git源树没有损坏/被原生忽略的模板。complete沿旧契约仅指收到的原生目录，不是源树审计。
- 原生归档和关闭Issue单元后目录仍200；门户独立校验当前单元和写入资格。真实私有read成员撤销后原生404。

[验证回执](evidence/2026-11-14-issue-form-presentation.md)。仅本地提交，不push/合main/部署/启用，新增1限定兼容能力，累计61个能力/修复子项，不是61完整包或F08/全B完成。完整表单条件/校验/配置、其它元数据类型/模板管理、CRLF frontmatter、可靠依赖写/子任务/重复/批量/高级治理、A/C新UI/非作者/容量/生产及其它F域继续保留；学校SSO排除。

## R02.1 扩展规则（本地B/API已纳入逐项验收）

沿用独立默认关闭的 `WEB_ISSUE_FORM_PRESENTATION_ENABLED`，不自动启用提交、元数据应用或生产。关闭时旧规则拒绝边界不变；没有新属性的响应保持旧形状。A 前端未改动。

- `input.validations.is_number/regex` 投影为 `isNumber/regex`。数字是有限十进制/科学记数法，拒绝十六进制、Infinity、溢出、外围空格；不复刻原生浏览器隐式 `step=1`，因此 API 可接受有限小数。两项同时声明时门户均在服务端验证，不沿用原生 number 输入忽略 pattern 的行为。
- 正则固定 Unicode `v`、全串匹配；语法不合法明确422，不能像原生浏览器那样静默忽略。可选空答案不触发匹配，required 仍检查非空。普通预览/提交、显式元数据预览/提交共享同一校验和正文，管理预览/发布前也校验正则可编译性。
- 不可信正则仅在短命 Node 子进程编译/执行，stdin 传数据、固定代码/可执行文件、无shell、不继承凭据/NODE_OPTIONS。单规则2048字节、单input答案8192字节、每批30项/256KiB；每服务进程最多2个同时执行、1秒到期终止、V8 old-space32MiB及stdout/stderr各4KiB限制。等待自有子进程close后才释放名额；超时/繁忙/异常503，不自动重试。
- 这是请求线程及独立V8故障隔离，不是OS级内存/网络沙箱或多实例全站配额。现有默认关闭与C的真实生产隔离/容量门禁不放宽。
- `dropdown.attributes.list` 生成按源选项顺序排列的Markdown列表；`hide_label` 只省略字段标题，不丢正文或取消校验；旧render围栏/显式defaultIndex提示规则保留。
- 字段与checkbox选项保留原始下标，额外用`formVisible:false`表达不显示于表单，`includeInBody`控制正文；不通过删除选项重编号。字段空visibility按原生缺省处理；选项空visibility仍form可见、content不可见。隐藏必填字段/原生会拒绝的隐藏必填选项在源校验中拒绝。
- visibility只是展示/正文控制，不是授权或服务端只读约束。所有非markdown字段仍使用显式答案；value/default只作提示，不替调用者自动填入，包括隐藏字段。保留现有成员权限和title/body-only与显式元数据的分离。

原生真实HTTP矩阵已证实：number/pattern主要是浏览器约束，直接POST可绕过；原生非法pattern被忽略、缺省答案不自动采用源value。上述门户规则是明确的服务端契约，不宣称原生渲染字节或所有HTML隐式校验完全等价。完整R02.1已在后续legacy语义消费/生命周期及最终原要求审计后本地B/API签收；本节规则本身不是完整签收依据，见[R02唯一摘要](evidence/2026-11-20-r02.md)。
