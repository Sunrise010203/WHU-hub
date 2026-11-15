# B 增量回执：受限Issue表单显式提交

## 范围

基线`82410cd`，分支`codex/b-issue-form-submit-20261113`，冻结源码`66cac1b`。
[契约](../backend-issue-form-submit.md)独立默认关闭依赖forms/templates、原四scope；
当前非归档read成员/Issues明确启用，显式确认后将校验后的标题/正文创建为普通Issue。
只派发一次原生POST且仅title/body，不应用模板labels/assignees/ref。不改旧普通创建和
schema/preview HTTP；标题提交200 UTF8字节，原preview256不变，正文32768。
无新UI/DB/依赖，学校SSO排除，不触A/C页面、真实.env、既有服务或业务库。

## 最终复验

| 检查 | 结果 |
|---|---|
| 新提交专项 | 16/16，失败/取消/跳过0 |
| 全表单/模板专项 | 43/43（新16＋旧表单17＋模板10） |
| 冻结后全服务 | 1167/1167（原1151＋新16），失败/取消/跳过0 |
| 冻结后TypeScript / Vite | PASS |
| 冻结后全新原生门禁 | 3组，`phase2-isolated-1794566530230` |
| 冻结后全新四scope双context真实OAuth | 5组，`phase2-isolated-1794566553256` |
| 既有工作台浏览器 | 4/4；demo兼容，不是新提交UI验收 |
| 全浏览器 / 课程Pages | 本批未重跑，不借用旧全量结果 |
| 新UI / 非作者 / 生产 | 未实施 / PENDING / 未启用 |

## 失败先行与修正

`red.log`首次新测试多一个右括号：1项transform失败，不是13项行为失败；修正后
`red-2.log`13项全红（缺模块/开关/路由），再做实现。首专项40项39过/1失败：测试错误
期待维护模式仍允许preview POST，既有全局守卫拒绝所有POST。修正为精确503、并核对GET
目录仍可用，不修改全局行为。首类型检查TS7053，门禁遍历title/body未收窄字符串，补
`as const`。第二专项40/40、类型通过。

再补3组：返回/回读ID/仓库/actor/空元数据/UTF8畸形，最终schema阶段单元/归档/默认分支/
actor/退出变化，以及200字节UTF8提交标题边界与preview256兼容；最终43/43。类型
2/3/4日志通过；空文件表示命令无诊断，冻结构建再次包含TypeScript。全部原日志归档，
不重写失败记录。

## 原生与真实OAuth

首次原生`1794565818710`3组通过，但模板元数据夹具较弱，不能用来证明实际存在标签和
负责人仍未应用。随后强化夹具：实际创建bug标签，模板assignees是仓库owner、ref为main，
核对原生返回hints labels=['bug']/assignees=['sandbox-alice']/ref='refs/heads/main'。
第二次`1794566275806`及冻结后新实例均3组通过；明确区分初次弱夹具与强化复验。

原生read成员（permissions.write=false）201创建，Unicode标题和CRLF正文保真、当前作者/
open普通Issue、空元数据、refs保持。相同显式请求/错误If-Match第二次201产生不同ID，
原生没有可依赖的持久幂等/CAS；归档423、Issue单元关闭403、真实撤权404。门户提前守卫
不消除派发竞态。

首真实OAuth`1794566168158`5组通过，随后只加强元数据hints记录/断言；冻结后新实例再次
通过5组，精确原四scope/两个独立context，无模拟原生响应/直接种业务行。
owner/member目录revision隔离；read成员明确preview→201，正文一致，真实标签/负责人/ref
提示不应用。非法答案/metadata/确认/超长标题在派发前拒绝；实际Git编辑模板后旧revision409，
fresh schema明确再次提交。归档409（归档读取/预览仍可用，非维护场景），单元关闭422，
实际成员撤销404，恢复read后可读。query/GET提交路径/HEAD目录/CSRF/退出与另一actor保留授权通过。

另独立真实时序阶段：产品fetch wrapper在真实native201后执行产品外fixture成员撤权，
不是伪造响应。门户503 ISSUE_FORM_SUBMIT_UNCERTAIN，恰好一次新增Issue且仍持久存在，无
续写/重试/认领/删除。恢复read仅为只读核验，不重复提交。全程产品POST /issues共3次，
正文keys仅body/title；成功2条ID-only审计，第三个已创建但撤权后未成功审计，**审计不是
完整已应用操作账本**。原Issue最小字段及refs保留，fixture模板编辑造成的Git变更另行
更新期望，不混称产品改refs。浏览器pageerror为空，没有新页面验收。

坏UTF8/元数据/actor/token/grant、最终观察期间变化、写后审计失败等由服务夹具验证，
并非所有边界都在真实OAuth中注入；不声称生产并发/全Issue历史状态冻结。

## 保全与剩余

590份选定源码冻结不变；1312份历史证据先备份，新工作台浏览器输出另存后逐SHA恢复。
全部红/专项/类型/全服务/构建/原生/OAuth/浏览器日志，初始与强化/最终JSON、源码/历史
清单、cleanup、凭据模式扫描及SHA256SUMS存于`issue-form-submit-20261113/`。
不复制真实.env/app.ini/数据库/凭据，模式扫描不是一般保密性保证。

最坏8固定资源GET＋1 POST另有身份/仓库核验，无整体deadline/取消/全站并发速率/容量承诺。
首次派发后任何失败均未知503，可能已创建，不返回部分私有结果，不自动重试/同名认领/
删除补偿；关闭开关不撤销Issue。revision不是幂等键，相同请求显式重放可能重复创建。
普通Issue可触发通知/提及/Hook/自动化，不能隔离或撤回。无事务/CAS/持久幂等/原子授权
隔离，ABA及最后核验后的变化仍在，需exactly-once的环境不得开启。非作者及生产PENDING。

新增1个限定能力，累计49＋1＝50后端能力/修复子项，不是50完整包。
完整规则/配置、模板元数据应用/管理、Markdown模板应用、可靠依赖写/子任务/重复/批量/
高级治理及新UI/容量/非作者/生产、F08/全B仍缺，没有冻结剩余总数/百分比。
仅本地提交，不自动push/合main/部署；PR #14是此前44项发布，不是本批发布证明。
