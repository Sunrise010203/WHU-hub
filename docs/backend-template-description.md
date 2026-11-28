# Issue模板多行描述兼容修复

> 2026-11-16后续：[CRLF模板头语义兼容修复](backend-template-crlf.md)在完整源证明下派生提示与去头正文，LF外层CRLF示例正文不二次解析。新增有界源GET及yaml@2.9.1依赖，旧显式title/body-only不自动应用元数据，显式元数据仍需write；没有源文件写或新UI。兼容修复累计仍82，[最终验证回执](evidence/2026-11-15-template-crlf.md)；完整模板/配置管理及高级表单未完成，非作者/生产PENDING。下方“未解析CRLF/无解析器或依赖/无额外GET”等描述保留各自历史切片事实，不代表本次修复后当前行为。

2026-11-14。F08既有模板读取/应用链的缺陷修复，不新增能力计数（仍63）、API、开关、权限、依赖、存储、UI或源文件管理功能。仅本地提交，不push/合main/部署。学校SSO不在范围。

## 修复与不变项

`server/issue-templates.ts`只将原生`about`从单行校验改为有界多行文本。适用于Markdown目录、form摘要及复用目录的form结构/预览/提交、Markdown预览/提交和显式元数据应用。

- about必须字符串、严格UTF8，最多**2048 UTF8字节**；原样保留CR/LF/tab，不trim、归一换行、折叠/截断或自行解析YAML。禁止其余C0、DEL和C1控制字符及损坏Unicode，未知类型仍502、超限仍413；任一模板失败仍整目录拒绝。
- 路径、name、title、ref和label名称的单行限制不变；50模板、每正文32KiB和完整响应256KiB等既有限额不变。此修复未增加任何原生GET或扩大原有字节预算。
- 默认关闭的既有开关及其依赖仍不变，原精确四scope不变；当前read/Issue单元、归档规则及实际派发/独立刷新身份绑定不变。两轮描述连换行差异也使观察冲突409；完整原生revision仍绑定描述，不是源SHA或CAS。
- 描述仍是不可信作者文本，可能含HTML/Markdown/URL、内网地址、邮箱或任意作者内容。服务端不抓取/执行它们；A必须按安全文本展示，不自动加载图片/URL，不把description拼到可执行HTML。此次没有新UI验收。

## CRLF与模板管理边界

真实Gitea28.2.0支持LF Markdown frontmatter的YAML块描述，以及CRLF YAML form的多行description（原生投影为LF）。门户保留**原生投影**，不承诺源文件换行在about中不被原生规范化。

**全CRLF Markdown frontmatter仍未被原生识别。** 原生把frontmatter保留在content、about也可能为多行，labels/assignees为空。此前about单行校验使整个目录502；本次在限额内可返回原生原文，也可由用户显式编辑完整title/body后走既有普通Issue应用链。门户不剥离frontmatter，不从正文推断元数据，也不把空labels解释为已解析的语义。about超过2048字节/含危险控制字符的fallback仍整请求拒绝；没有“全部CRLF文件可用”保证。

完整CRLF frontmatter语义兼容仍缺，不能将原文可用称作正确解析。模板源文件新增/编辑已可走通用Git固定基线、新分支写入，但没有本批新增的模板管理器/源审计/配置管理；不能拿有效配置revision代替源文件SHA去覆盖作者字段。更完整表单规则、高级Issue业务与其它F域也仍缺。

## 验证与交接

[计划](plans/2026-11-14-template-description.md)、[回执](evidence/2026-11-14-template-description.md)。产品实际改动仅一处校验参数，测试脚本扩展复用原有隔离fixture，不触碰真实.env、数据库或旧服务。

新增13测试（12先跑，其中10失败/2旧守卫已过，追加1元数据兼容），149专项、1447服务与类型/构建通过。真实native验证合法多行/源字节；真实四scope OAuth复现修复前502，并验证目录、form预览、Markdown显式创建、描述两轮间实际Git编辑409和真实201后撤权未知503。后者不是事务回滚，结果保留且不重试/补偿。

没有新增产品原生写；回归原有提交链另有真实Issue创建，fixture另有Git/权限/仓库变更，不称整个批次零写。非原子、ABA/最后观察后窗口、CAS/持久幂等、整体deadline、生产请求预算/容量以及A/C非作者验收均未因本次修复解决。
