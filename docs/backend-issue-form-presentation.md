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
