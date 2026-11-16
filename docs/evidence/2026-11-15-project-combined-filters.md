# 2026-11-15 Projects统一混合布尔查询交付回执

**范围：** F09内建及自定义字段混合任意AND/OR/NOT、实时view及保存查询联通；不是完整Projects/新UI/全B。累计69→70一个限定能力，不按语法/API/测试计数。学校SSO排除；只本地提交，未push/合main/部署/启用，A/C非作者/容量/生产仍待签收。

- 基线`d4db595`、计划`734656c`；**冻结测试源码`84797329e5b389b7037f17be82d82d787036b048`**，分支`codex/b-project-combined-filters-20261115`。
- [契约](../backend-project-combined-filters.md)、[计划](../plans/2026-11-15-project-combined-filters.md)、[原始汇总](project-combined-filters-20261115/summary.json)、[SHA256SUMS](project-combined-filters-20261115/SHA256SUMS)、[源码指纹](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/project-combined-filters-20261115/source-manifest.json)。701源码冻结后逐字不变，2562历史证据SHA快照/恢复一致；新档案设-text并验证原始Git index。

## 完成的业务

独立默认关闭`WEB_PROJECTS_COMBINED_FILTERS_ENABLED`，依赖custom fields及logic/view/read。新combinedWhere叶复用已交付原生field及自定义fieldId语义，同树可任意all/any/not，支持四类型字段，既有where/customWhere及其它条件与整树AND。规范AST回显，旧排序/customSort优先级不变；没参数不添combinedWhere空键。

整棵混合树共享4096 UTF8字节、深度6、50节点/每组1..10预算，重复转义键、额外键、混合叶属性及非法类型拒绝；不eval/正则/网络委托。先完整schema/type验证、原生所有卡片及完整未筛投影校验，再匹配，不因短路/NOT/零匹配忽略未知/归档字段、坏metadata、容量或未命中类型单元授权。原生与字段仍各为原生业务/新增字段值唯一来源，无新库或卡片缓存。

保存定义规范持久化combinedWhere，create/update需开flag，沿原个人/共享当前权限与定义SQL CAS；存量GET/list不因flag关闭失读，关闭combined时apply503 PROJECT_COMBINED_FILTERS_DISABLED，关闭custom时503 PROJECT_CUSTOM_FIELDS_DISABLED，绝不丢条件。重启恢复使用实时原生与字段值，不保存结果快照。基础无字段snapshot的view及禁用mixed的custom reader各有503 fail-closed guard。

## 验证结果

| 验证 | 结果 |
| --- | --- |
| 新专项 | 53/53（含在下列服务与Projects专项，不叠加计数） |
| 初次实现＋旧字段/logic/saved专项 | 264/264，当时51新；复核补2项后53新通过 |
| 冻结全服务 | 1880/1880 |
| 冻结Projects/列专项 | 476/476，423旧＋53新 |
| 类型/生产构建 | 通过 |
| 新真实OAuth | 冻结前7组、冻结后7组完整通过，早期代码不充当冻结源码验收 |
| 原生基线 | 沿用字段native gate 3组；不是新混合查询产品验收 |
| 旧真实OAuth | fields 9组、saved views 7组、logic 7组，mixed关闭 |
| 工作台浏览器 | 4项通过，没有新增筛选UI |

新真实OAuth为原四scope、真实用户/read-only及writer、真实Gitea，无mock响应或种业务行。按独立原生卡片metadata期望验证混合OR、嵌套AND/NOT、空值、四类型及旧条件AND；22卡仍66固定native资源GET，授权请求另计，表达式未转发原生。

同一保存查询先因实际字段值变化从Issue命中变为空，再因原生PR标题变化命中PR；另真实修改未命中标签导致观察冲突409、字段读中改名导致revision冲突409。末段未命中Issue/PR单元关闭422、实际成员撤权404/注销401，HEAD无正文、重启/两种flag-off定义可读apply拒绝/恢复开启后实时apply均实证。专用保存库最终1条定义，不含卡片/值正文/凭据。全部新产品原生请求GET；fixture独立原生标题/标签/权限/单元修改单列，refs及原生卡片顺序保持。

## 原始失败与复核

[原始记录](project-combined-filters-20261115/regression-findings.json)和日志保留：初始18项2绿16红，失败因新参数/依赖flag尚未实现；2项既有拒绝校验已经通过，不伪报全红。最小实现18/18，通过扩大264专项（51新）；复核增加保存查询总体8192字节限制、apply期间定义改版/当前共享writer保护两项后新53/53。类型与两轮真实OAuth无失败，不借用前批漏洞或fixture失败充数。

## 限制与交接

- 无新scope/DB/UI或产品原生写，未改真实.env/业务库、旧服务、备份脚本，未执行模型/项目代码。A需完整混合表达式UI与安全纯文本渲染，不把AST当代码。
- 完整未筛/最终view256KiB含AST、保存规范query总体8192字节，apply外包装不冒充被内部view预算覆盖；20列100卡/placed-cards范围保留，高请求放大无整体deadline/生产预算签收。
- 固定实际dispatch与独立刷新actor-token-grant、全部类型单元终检、字段及保存定义revision复核不变；不是原子撤权/跨原生与字段库/权限/审计分布式事务。保存定义写后409未知仍可能已生效，不重试/补偿。
- C沿原字段/保存库私有持久路径、与Gitea同恢复点停门户备份DB/WAL要求；origin不能识别同源重装ID复用、更名转移不自动迁移，生产恢复与非作者尚未签收。
- 未分配成员、字段多选/公式/默认值/必填/迭代、路线图/自动化、Project/列删除、卡片排序NO_GO/批量/跨仓及其它F域仍缺。完整B目标继续active，不改写为只需A/C或仅剩本批。

[清理记录](project-combined-filters-20261115/cleanup.json)：本轮6个隔离Gitea实例已退出，4580/4480/4288测试监听关闭，没有停止旧服务。
