# B 增量回执：Markdown Issue模板显式应用

## 范围

基线`54cc269`，分支`codex/b-markdown-issue-apply-20261113`，冻结源码`6801501`。
[契约](../backend-markdown-issue-apply.md)独立默认关闭依赖templates、原四scope，新增
Markdown目录/proof、完整编辑标题/正文预览及明确确认普通Issue创建；不启forms或其它写。
read成员/非归档/Issues明确开启，模板labels/assignees/ref不自动应用。title输入200 UTF8
字节、body32768/显式空串，CRLF/空白保真，不插值/合并/隐式默认；旧模板HTTP形状、表单
行为/错误码/审计不变。抽出已有创建核验供两个实际调用者共用，旧表单另真OAuth复验。
无新UI/DB/依赖，学校SSO排除，不碰A/C页面、真实.env、既有服务/业务库。

## 最终复验

| 检查 | 结果 |
|---|---|
| 新Markdown应用专项 | 18/18，失败/取消/跳过0 |
| 全模板/表单专项 | 61/61（新18＋原43） |
| 冻结后全服务 | 1185/1185（原1167＋新18），失败/取消/跳过0 |
| 冻结后TypeScript / Vite | PASS |
| 冻结后全新原生门禁 | 4组，`phase2-isolated-1794567763647` |
| 冻结后新四scope双context真实OAuth | 6组，`phase2-isolated-1794567791566` |
| 冻结后旧表单提交真实OAuth兼容 | 5组，`phase2-isolated-1794567836632` |
| 既有工作台浏览器 | 4/4，demo兼容，不是新模板应用UI验收 |
| 全浏览器 / 课程Pages | 本批未重跑，不借用旧全量结果 |
| 新UI / 非作者 / 生产 | 未实施 / PENDING / 未启用 |

## 原生失败与支持边界

首次原生`1794567073402`在夹具准备阶段失败，模板labels实际null，而期望bug/triage。
该次尚未进入finally，没有原生JSON；保留原失败日志，不伪造原始响应文件。原因不是
Issue创建丢标签，而是**全CRLF frontmatter未被本版本原生识别**：之后新实例明确重复
该发现并记录原生name=bug.md、labels/assignees=null、ref=refs/heads/、content保留frontmatter、
about含换行。旧门户单行metadata规则会整目录502，不以此创建/返回部分模板，也不另建
解析器修复。该兼容缺口保留，不称完整Markdown模板支持。

第二次`1794567246938`使用LF frontmatter＋CRLF正文，4组通过；第三次`1794567296509`
明确记录全CRLF发现后恢复LF，4组通过。冻结后第四个新实例再次4组通过。强化夹具实际
建立bug/triage两个标签、owner assignee和main ref，原生hints确实有效。read成员
permissions.write=false用显式编辑内容201创建，UTF8/CRLF保真、当前作者/open普通Issue，
labels/assignees/ref未应用，原Issue全部原生对象及refs保持。相同请求/错误If-Match201
创建不同ID，显式空正文201；归档423/Issues关闭403/撤权404记录，不靠门户预检冒充CAS。

## 失败先行与实现

初始17组全部行为红，缺路由/模块/开关。之后在实施前修正一处空目录用例的夹具读取：
不能在清空rows后调用依赖rows[0]的input helper；改为显式missing filename输入，不改变
预期404。首专项60/60（新17＋旧43）与类型通过。

审查补新revision envelope完整容量回归：旧投影262100字节可读，但加revision后越过
262144仍返回200，`envelope-red.log`新增1红复现。最小补新结果envelope容量检查（不改旧
目录），第二专项61/61。该原始失败日志包含大段合成x正文，完整保留；后仅把断言诊断
截为100字节，不放宽断言。另将发现的CRLF fallback多行about纳入502服务回归，最终
61/61；三次TypeScript均无诊断，冻结构建再包含tsc。

新增专项覆盖完整proof隐藏form/assignee/顺序变化、map key顺序稳定、编辑/空内容、
UTF8/控制字符/容量、单元/归档/仓库/默认分支/身份、派发前变化、坏上游/两次回读/元数据、
最终观察期间变化、重复创建与审计失败；不是只测试缺路由也能满足的404。

## 真实OAuth及兼容

首新OAuth`1794567557646`6组通过。冻结后另建上表新实例，再加入实际Git写全CRLF
frontmatter→目录502→明确恢复LF且修改正文的场景，6组通过；两个context精确原四scope，
没有mock原生响应/直接种业务行。owner/member revision不同，跨actor409。read成员实际
读取Markdown目录（过滤原生form）、明确编辑预览后201；simple模板显式空正文也201。
元数据/答案/确认/超长标题前置拒绝，旧revision在实际Git变更后409，fresh目录重新确认
201；归档409但仍可预览、Issue单元关闭422、实际撤权404/恢复read、query/HEAD/CSRF/退出
及另一actor继续可读通过。旧目录仍三字段、含form摘要，表单提交未被新开关偷偷开启。

独立真实时序阶段：产品fetch wrapper观察真实native201后执行产品外fixture成员撤权，
门户专用未知503且恰好一个Issue仍持久存在，只有一次POST，没有重试/认领/删除。
恢复read仅做只读核对，不重复提交。产品共4次原生POST /issues，keys仅body/title；成功
3条ID-only审计，另1实际创建未成功审计，**审计不是完整已应用操作账本**。原Issue最小
字段及refs保留；fixture模板修改/恢复的Git提交单独更新期望，不混称产品改refs。
浏览器pageerror为空，未做新UI。

共享创建核验后，旧表单提交另全新真实OAuth5组通过：read权限、旧错误码/未知503、元数据
不应用、2条成功ID-only审计及第3条撤权后实际创建保留等旧契约均复验。服务43旧专项也
全部通过，不只靠结构类型兼容声明。

坏UTF8、token/精确grant、末次观察时各类状态/退出变化、审计失败及极限容量由服务
夹具验证，不声称在真实OAuth中注入所有变化或已完成生产并发/全Issue历史冻结。

## 保全与剩余

595份选定源码冻结不变；1351份历史证据浏览器前备份，新输出另存后逐SHA恢复。
全部原生/OAuth（含旧兼容）、红/专项/类型/全服务/构建/浏览器日志、初始失败说明及实际
JSON、源码/历史清单、cleanup、凭据模式扫描和SHA256SUMS归档在`markdown-issue-apply-20261113/`。
不复制真实.env/app.ini/数据库/凭据；模式扫描不是一般保密性保证。

目录2固定模板GET、preview4、submit最多8固定资源GET＋1 POST，另有多次身份/仓库核验；
无整体deadline/取消/全站并发速率/容量签收。无事务/CAS/持久幂等/原子授权隔离，ABA和
最后核验后变化仍在。相同请求可重复创建及原生通知/提及/Hook等副作用，不能撤回；
派发后未知503不重试/同名认领/删除补偿，需exactly-once环境不得开启。非作者/生产PENDING。

新增1个限定能力，累计50＋1＝51后端能力/修复子项，不是51完整包。
完整规则/配置、模板元数据应用/管理、可靠依赖写/子任务/重复/批量/高级治理、CRLF
frontmatter兼容及新UI/非作者/容量/生产、F08/全B仍缺，没有冻结剩余总数/百分比。
仅本地提交，不自动push/合main/部署；PR #14是此前44项发布，不是本批发布证明。
