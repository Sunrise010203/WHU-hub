# Issue 模板管理前置：完整有界源快照验收（2026-11-16）

冻结源码 **`25f55f02e34bc4a9711e574b766c5a6c28f37b06`**；[契约](../backend-issue-template-sources.md)、[计划](../plans/2026-11-16-issue-template-sources.md)。这是来源证明，不是模板/配置 CRUD，子项仍 **93**，全 B active；无 push/main/部署/生产启用、真实配置或业务库操作。

## 最终验证

| 检查 | 结果与原始证据 |
|---|---|
| 新增专项 | [unit-frozen.log](issue-template-sources-20261116/unit-frozen.log)：25通过；含每组内边界循环 |
| 相关回归 | [related-final.log](issue-template-sources-20261116/related-final.log)：310通过 |
| 全服务 | [full-services.log](issue-template-sources-20261116/full-services.log)：3005通过 |
| 类型、构建 | [types-final.log](issue-template-sources-20261116/types-final.log)、[build-final.log](issue-template-sources-20261116/build-final.log)：均通过 |
| 旧工作台 | [workbench.log](issue-template-sources-20261116/workbench.log)：4通过，无新模板管理 UI |
| 冻结原生门禁 | [native-final报告](issue-template-sources-20261116/native-final-issue-template-sources-native.json)：5组 |
| 冻结真实 OAuth | [oauth-final报告](issue-template-sources-20261116/oauth-final-issue-template-sources-portal.json)：5组；2358次产品原生请求全部GET，零产品写/无关blob读取 |
| 旧模板/配置/CRLF | [模板4组](issue-template-sources-20261116/legacy-templates-issue-templates-portal.json)、[配置6组](issue-template-sources-20261116/legacy-config-issue-template-config-portal.json)、[CRLF11组](issue-template-sources-20261116/legacy-crlf-template-metadata-portal.json)，[既有手机工作台](issue-template-sources-20261116/legacy-templates-issue-templates-existing-mobile.png) |

新原生门禁为安装版本28.2.0的实测：八个目录聚合；损坏YAML/未知扩展/嵌套源在catalog缺席，但完整tree/blob存在。八个配置路径的优先级和逐个删除fallback已验；损坏首选配置返回默认而非有效次选。固定commit读取源字节，真实私有成员撤权拒绝。

只在隔离探测分支对写条件做实验：无关提交已推进head后，过期last_commit_id与错误If-Match的PUT仍200，result父节点是较新head，无关文件保留。这证明文件SHA不是分支CAS；没有因此开放默认分支产品写，也没有穷尽全部安全发布路线。门禁及其fixture修改不冒充产品写验收。

新真实OAuth用原四scope的owner/read角色，读取13个原始源（8个原生列出、损坏/未知/嵌套及2个配置），严格原字节核对。真实末轮catalog200后编辑源返回409；关闭Issue422、切换默认分支409、真实撤权404均不返回源。归档允许读、owner独立回读、HEAD/query/body/logout/no-store及全部refs、Issue内容和PR两端身份/ref/SHA保全已验。fixture自身编辑引起的refs变化按阶段基线记录；并非宣称它们从未变化。没有mock响应、预填业务库或新UI。

## 原始失败与边界

- [RED](issue-template-sources-20261116/red.log)：新路由尚不存在，404不满足预期。
- [首次类型诊断](issue-template-sources-20261116/types-initial.log)：测试fixture headers推导过窄，不接受content-type；仅修测试类型声明。
- [扩展identity测试失败](issue-template-sources-20261116/unit-expanded.log)：测试把当前资格回读用的替换token误算为源读取token；限于源请求采样后通过，没有放宽产品身份守卫。
- [开发原生](issue-template-sources-20261116/native-initial-issue-template-sources-native.json)、[开发OAuth](issue-template-sources-20261116/oauth-initial-issue-template-sources-portal.json)、开发中间日志全部保留；只有最终冻结的五条链作为最终验收，不复用开发绿灯。

完整有界来源证明不等于原生语义解析、原始commit对象独立重算、CAS、原子撤权、全量历史来源、CRUD、生产性能或完整B。未知源原文仅数据，不能当HTML/指令；后续写入需要独立安全ref更新、候选语义和最终状态验收。明显请求放大仍须C预算。没有扩张生产flag批准清单。

## 保全与清理

[源码manifest](issue-template-sources-20261116/source-manifest.json)810源码逐字不变；[历史清单](issue-template-sources-20261116/history.json)4204旧证据逐字不变；新浏览器报告另存后恢复旧报告。[冻结全回归日志](issue-template-sources-20261116/regression.log)、[七次隔离实例](issue-template-sources-20261116/runs.json)、[清理](issue-template-sources-20261116/cleanup.json)确认本批七实例均结束、测试端口无监听，未停他人服务。

[SHA256SUMS](issue-template-sources-20261116/SHA256SUMS)、Git -text与索引原字节复核保护本批档案；[完整性检查](issue-template-sources-20261116/integrity.json)无文本凭据模式命中，不是普遍无秘密证明；额外PNG仅既有虚构fixture UI，未纳入文本扫描。无SQLite/env/ini/密码/session header归档。
