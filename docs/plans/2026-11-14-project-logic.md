# Projects跨字段布尔组合与排除筛选实施计划

**Goal:** 补F09跨元数据组AND/OR/NOT组合及排除条件，继续向完整B推进，不把66个已有限定子项当全量完成。

**Architecture:** 沿现有完整授权Project view，在新默认false开关WEB_PROJECTS_VIEW_LOGIC_ENABLED下接受where JSON表达式；只有view/read已开才可启用。不委托已证实忽略条件的原生列表、不执行JavaScript/正则，不增加写/目录/索引/依赖/UI。关闭时where仍400、旧shape不变。

**Tech Stack:** TypeScript、Fastify、Node test、现有Gitea28.2.0隔离夹具及真实OAuth。

基线9f884b9，历史2404份证据先快照。用户要求自主连续开发、不反复方案审批，不委派；只本地提交，不push/合main/部署/真实.env/业务库/旧服务修改。学校SSO排除，新增scope/不可逆或实际执行不在本批。

## 核对与取舍

1. 原拟处理CRLF frontmatter。现有源码与template-description原始证据证明此为原生YAML前置边界不识别，门户只有原生投影；没有可直接修复的门户解析器。拒绝用简化YAML/正文猜元数据或静默改Git源码冒充兼容。本批不新增依赖，原缺口保留，不计完成；转向当前F09矩阵确实未交付的逻辑筛选。
2. 用显式结构表达式而非文本DSL/动态eval；复用现有view完整观察、友好metadata一致性和固定/独立刷新身份/全部类型单元终检，不复制读取器。保存视图/字段/自动化另属剩余范围。

## 契约

- GET/HEAD `/api/portal/v1/repos/:id/projects/:projectId/view?where=<JSON>`，仍无body。独立WEB_PROJECTS_VIEW_LOGIC_ENABLED=false，依赖WEB_PROJECTS_VIEW_ENABLED=true（后者已依赖read），不自动开启旧FILTER或其它功能。
- 表达式之一：`{all:[expr,...]}`、`{any:[expr,...]}`、`{not:expr}`；all/any必须1..10子项。根深度1，最多6层、50节点，原始where最多4096 UTF8字节；重复JSON对象键/多操作键/未知字段/损坏UTF8/错误类型均400。
- 叶：`{field:'labels'|'assignees'|'milestone',op:'any'|'all',ids:[1..10个不同正安全整数]}` 或 `{field:同前,op:'none'}`；集合ID排序规范化。单里程碑的all多个不同ID自然不匹配。
- 标量叶：`{field:'kind',value:'issue'|'pull'}`、`{field:'state',value:'open'|'closed'}`、`{field:'columnId',value:正安全整数}`、`{field:'title',value:trim后非空≤256字节单行严格UTF8文本}`。title大小写不敏感字面子串；NOT可否定任意子树，包括none/标量，无隐含目录查询。
- where与旧basic/多值组全部AND，非空where在filters.where回显规范AST。原生列顺序保留/排序仍最终全局，coverage基数仍完整placed-cards；不是授权过滤器，不得用于扩大资源或隐藏坏字段/超预算/关闭单元。
- 原20列100卡/全部未筛投影和最终JSON256KiB、固定GET与授权/非原子边界原样；预算包含AST。查询值不执行为代码，不访问URL，不写原生顺序。

## 1 先原生与失败测试

1. 新`verify-project-logic-gate.ts`复用22卡独立native fixture，记录native where被忽略、实际元数据与种类、归档/单元/撤权行为，不用产品求值器作oracle；dispatcher只加精确新分支。原生门禁报告不等同新产品验收。
2. 新`server/project-logic.test.ts`先红：跨组OR、嵌套AND/NOT、排除none、De Morgan、双NOT、标量/元数据叶、旧条件AND、规范回显、空结果/全局sort/空列；严格schema/JSON重复键/节点深度字节边界。
3. 测不匹配坏元数据、预算与最终未命中单元/撤权/注销仍拒整请求；HEAD/full读取与零产品写。旧view flag关闭或logic off拒where，依赖与Demo/login/body不变。

## 2 最小实现与真实联调

1. 新`shared/project-view-expression.ts`定义AST、`server/project-view-expression.ts`严格解析/纯求值。局部改`shared/project-view.ts`可选where、`project-view.ts`query开关与最终AND谓词、`projects-read-routes.ts`flag依赖、`.env.example`默认false；旧端点/helper不改。
2. 新`verify-project-logic-portal.ts`真实原四scope owner/read，独立原生fixture，表逻辑独立expected集合、同fixed GET序列、无新目录或写。实际未匹配标签修改409、末段未命中Issue/PR单元422、真实撤权404/logout401，归档closed可读；逻辑值安全纯文本/严格HTTP/refs顺序保留。
3. 类型/专项先过后冻结源码，完整1614+新增服务、全Projects专项/类型构建；串行新native/OAuth与旧view/metadata/filter/placement必要兼容，既有工作台4项。

## 3 冻结交付

1. 历史2404逐字恢复；新archive-text/SHA256SUMS/原始红与类型错误及真实失败报告保留，源码manifest、Git-index原字节与凭据模式/新增文档链接核验。仅清理当前batch实例与测试监听。
2. 契约/回执/当前F09矩阵/状态/路线/台账/全计划指针与A/C交接同步；若能力真实交付计1限定业务，66→67，不按运算符/字段/测试另计。表格UI、自定义字段/保存视图、未分配成员、删除/卡片排序NO_GO/批量/跨仓/迭代/路线图/自动化、CRLF及其它F域、非作者/容量/生产仍缺。目标保持active。
