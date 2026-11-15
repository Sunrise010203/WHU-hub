# Projects默认值配置与显式初始化作者验收回执

2026-11-15，基线be939e8，计划f0da145，冻结受测源码`c64480a5863d2d26da2aa2a681124fb36ceb95f5`，分支codex/b-project-defaults-20261115。[契约](../backend-project-defaults.md)、[计划](../plans/2026-11-15-project-defaults.md)、[机器摘要](project-defaults-20261115/summary.json)。仅本地提交，无push/合main/部署/启用，不改实际.env、业务库、旧服务或运行模型/用户代码。

## 业务与计数

七种可写字段的有类型默认配置与单个当前真实成员显式缺失值初始化：实际持久化、保留既有值、只读无fallback/无隐式写；生命周期、完整成员候选公式/预算、SQL CAS、当前原生权限及提交后终检。真实Issue及PR Issue alias已验证；初始化后的公式结果不持久化。配置变化不追溯，空值需显式再次初始化；无缺失的成功请求仍revision加1，不是幂等重放。

新增1限定能力，76→77，不按类型/接口/用例拆数；**自动加入/移回初始化、可靠事件、批量及必填未交付**，不是完整F09/全B。学校SSO排除，F01–F27全部其它差距保留。

## 测试及保留失败

| 记录 | 实际结果/说明 |
| --- | --- |
| [初始红](project-defaults-20261115/red.log) | 35全红，缺路由 |
| [首次尝试](project-defaults-20261115/first.log) | 仍35全红；编辑脚本Python本机locale解码失败，改用明确UTF8执行，不冒称产品实现已生效 |
| [首版](project-defaults-20261115/green.log) | 26/35；8处fixture误把cell结果当schema取fields，另1公式常量fixture错误期待没有派生值；修测试oracle，不放宽产品 |
| [纠正fixture](project-defaults-20261115/green-corrected.log) | 35/35 |
| [扩展](project-defaults-20261115/expanded.log)、[容量调试](project-defaults-20261115/budget-debug.log) | 36/37及0/1，合法最大title仍247961字节，未超预算；加第二个合法共享label真正接近容量，不放宽256KiB |
| [最终专项](project-defaults-20261115/green-final.log) | 37/37，默认配置和初始化超限均不增长SQL revision；另含两个入口提交后revoke/unit/logout各3种未知回执 |
| [全服务](project-defaults-20261115/service.log) | 2151/2151 |
| [Projects与列](project-defaults-20261115/projects.log) | 747/747 |
| [类型](project-defaults-20261115/types-final.log)、[构建](project-defaults-20261115/build.log) | PASS |
| [旧工作台](project-defaults-20261115/browser.log) | 4/4，不是新UI验收；root旧报告原字节恢复 |

一次Projects命令误与service短暂重叠，发现后中断；[部分日志](project-defaults-20261115/projects-interrupted.log)及[重叠但通过的service](project-defaults-20261115/service-overlap.log)保留、不计最终验收。随后Projects/类型/构建、最终service/工作台串行完成，OAuth期间未重建dist。

## 全新真实OAuth

[新7组](project-defaults-20261115/oauth.json)：原四scope、read不能配置/初始化，七有类型默认值实际落SQL；Issue与PR alias、保留0/文本/集合、read/view/saved apply不改SQL、公式不存结果；配置非追溯/清空不补、选项引用归档拒绝、CAS/真实读中配置变化及最后撤权；观察SQL revision实际增长后才在后续原生GET撤writer，两个新POST均未知409，恢复read只读证实已提交、不重试；移出404/移回休眠保留、关闭/重启保留、HEAD/CSRF/退出。无mock/业务SQL种值、新UI或产品原生写。整链记录34209次原生请求，含登录及权限复核，不是单请求预算。

旧链：[formulas6](project-defaults-20261115/legacy-formulas.json)、[fields9](project-defaults-20261115/legacy-fields.json)、[multi9](project-defaults-20261115/legacy-multi.json)、[iterations9](project-defaults-20261115/legacy-iterations.json)、[recurring6](project-defaults-20261115/legacy-recurring.json)、[membership7](project-defaults-20261115/legacy-membership.json)、[saved7](project-defaults-20261115/legacy-saved.json)均为独立新实例、冻结同源码。真实原生无列状态未构造，不冒称已验收；该分支仍仅fixture。

首次最终链接检查发现全量计划在docs/plans内误用根文档相对链接，已仅修新段为../，见[失败记录](project-defaults-20261115/integrity-first-failure.log)；产品源码不变，随后重新完整核验。

## 保全与未签收

723选定源码冻结前后SHA一致，2933历史证据逐字保全；归档53文件附[SHA256SUMS](project-defaults-20261115/SHA256SUMS)、原字节-text/raw Git index核验及[凭据模式扫描](project-defaults-20261115/credential-scan.json)。只关闭本批8个隔离Gitea实例及4580/4480/4288监听，旧服务未动，见[清理记录](project-defaults-20261115/cleanup.json)。不提交实际.env、业务库、OAuth secrets、session headers。

本机运行时Node26.10.0，不能代签其它Node/生产环境。新写需完整前后读取，固定基础118 GET不是总开销；原生/权限/字段SQL/审计非分布式事务，无原子撤权、ABA解决、整体deadline或生产请求/并发/容量保证。C性能/备份恢复、A新UI、A/C非作者及生产PENDING。新JSON属性不保证旧二进制降级。自动初始化/必填/燃尽/通用自动化、跨Project规划/依赖/路线图配置、其它F域及全B保持未完成，长期goal仍active。
