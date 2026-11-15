# 2026-11-15 Projects实时数值公式交付回执

**范围：** 有界数值AST定义、活动稳定字段引用/完整无环依赖图、当前卡片实时只读结果及筛选/排序/保存查询联通。新增1限定业务能力，75→76，不是76完整包、完整公式语言/F09或全B。学校SSO排除，仅本地提交，不push/合main/部署/启用；新UI/非作者/容量/生产PENDING。

- 基线5f779cb、计划8272e47，冻结源码`75c714ef2efac6e9965c4d973e40e6db0b150de3`，分支codex/b-project-formulas-20261115。
- [契约](../backend-project-formulas.md)、[计划](../plans/2026-11-15-project-formulas.md)、[汇总](project-formulas-20261115/summary.json)、[源码指纹](project-formulas-20261115/source-manifest.json)、[SHA256SUMS](project-formulas-20261115/SHA256SUMS)。721选定源码冻结后逐字不变，2877历史证据原字节保全；新档案-text及raw Git index一致。

## 业务与验证

formula字段只保存有界数值AST（常量、同schema活动number/formula稳定UUID引用、加减乘除），不是文本标签或JavaScript。完整活动依赖图无环先验，未知/错类型/自环/互环拒绝；活动依赖源不可先归档，归档定义保留、恢复重验。每字段4096字节/50节点/深度6，字段总历史20，单次按拓扑序/内存已算引用计算，不指数展开、不存结果/跨请求缓存。

数值沿原number有限IEEE754/MAX_SAFE_INTEGER绝对值边界、可小数、规范-0；缺操作数省略值不猜0，0有效。两操作数都有时除0/非有限或越界整次409，即使零命中也不隐藏。公式patch包括null全部只读400，混合patch回滚。eq/gt/gte/lt/lte/empty与数字排序、混合全树、保存查询实时apply联通，旧类型/排序契约保留。

涉及公式的schema写先读完整原生成员，SQL候选中完整派生/预算后提交，再实时读取及授权/revision终检；值写候选亦复用完整计算。无新库/scope/依赖/原生写/worker/脚本执行/UI，不复制原生任务真相。关闭flag schema/定义可读、按依赖顺序归档，活动公式使view/cell/apply503不丢数据；重启恢复只读派生。

| 验证 | 结果 |
| --- | --- |
| 新专项 | 34/34 |
| 冻结全服务 | 2114/2114 |
| 冻结全部Projects/列 | 710/710（676旧+34新） |
| 类型/生产构建 | 通过 |
| 冻结新真实OAuth | 6组通过 |
| 冻结旧真实OAuth | recurring6/roadmap7/iteration9/membership7/fields9/mixed7/saved7/multi9 |
| 旧工作台浏览器 | 4项通过，无公式新UI |

真实四scope普通read与writer、空专用字段库、Issue及PR Issue alias，独立四则oracle核验派生值及缺失，read不可改源、writer不可写公式null/0；源值/稳定名称/公式编辑改变当前结果，混合及保存查询实时。SQLite原行只读检查证实卡片只存源值、不含公式结果，读取前后data/revision不变；没有mock/SQL种业务值。坏算术混合数值patch未部分提交，循环引用/活动源归档拒绝且revision不变。

实际目录读取后改公式导致schema409；末段第6次Project GET后真实撤权404，即使零命中不返回旧值。另将read临时授予write后发起schema更新，以**只读观测SQL revision已提交**为门槛，在随后原生Project GET撤权：返回PROJECT_FIELD_WRITE_UNCERTAIN409，无盲重试；恢复read后核对定义/revision及实际派生值已提交。原生成员移出值休眠、移回按原源值重新计算。HEAD空正文、CSRF403、注销401、关闭/按依赖顺序归档/禁止恢复/开启重启后派生和保存查询恢复通过；产品原生请求全部GET，refs保留。真实原生无列状态未构造，仍仅单元fixture覆盖，不冒称专门验收或放置写。

专项覆盖20层含重复引用的拓扑计算、非数值六类型不强转、缺失/小数/符号零、AST边界、原生成员移回暴露坏算术的完整未筛409与清空源修复、恢复依赖/CAS/末段更名、schema写后实际提交再撤权/单元/注销未知。100成员合法元数据+49节点合法公式实际触发候选256KiB413，原revision保留、旧有效schema仍能读取，不降低预算或靠零命中过关。

## 失败记录与修正

[初始20项](project-formulas-20261115/red.log)13绿7红；13绿来自旧代码拒未知类型/非法请求，不冒称全红。最小实现[19/20](project-formulas-20261115/first.log)：日期谓词类型测试未开启旧iterations语法开关，正确先返回503而非预期400；只补fixture语法flag使其真正测试formula/date不强转，未修改产品gate。

扩展[23/26](project-formulas-20261115/review.log)：三个“写后”测试硬猜第7次Project GET，实为提交前，收到真实404/422/401。改为只读SQLite观测revision增长后再触发，验证提交后未知并检查实际revision已+1，[26/26](project-formulas-20261115/green.log)。两次容量fixture[33/34](project-formulas-20261115/expanded.log)、[33/34](project-formulas-20261115/green-expanded.log)仍未超256KiB；加合法一致1024字节标签元数据、49节点/深度6合法公式，先证明裸view200且至少一个公式已成功，再测新增候选413/SQL回滚，最终[34/34](project-formulas-20261115/green-final.log)。未放宽产品预算或把提交前失败冒称写后验证。

冻结75c714ef2efac6e9965c4d973e40e6db0b150de3后串行完整服务/Projects/构建/工作台，再新OAuth及旧八链；不并行CPU重测与OAuth、不在OAuth期间重建dist、不提高HTTP超时或盲重试。根browser历史报告已逐字恢复；本轮真实OAuth没有失败轮。

## 交接、限制与剩余

A需真正公式编辑/只读显示、稳定字段引用、缺失与0及409/503体验，不能把返回值回写；旧工作台不代签公式新UI。C沿原字段私有路径/同恢复点DB-WAL备份与scope隔离、新JSON类型旧二进制降级不保证；纯内存计算不减少完整原生授权读取，schema编辑新增完整前后读取，生产请求放大/限流/并发/延迟/容量与恢复需独立签收。不是原子读取/撤权、整体deadline或分布式事务。

[限定安全复核](project-formulas-20261115/security-review.json)覆盖新AST/图/候选/授权路径，不是全平台安全认证；补充[HTTP深层JSON探针](project-formulas-20261115/probe-depth.log)在当前Node26运行时发出16057字节非法嵌套公式，返回400，未计入34项或真实OAuth组数。旧Node/旧二进制降级仍未签收。

未交付日期/字符串/条件/聚合/跨Project函数或完整表格语言、字段默认/必填、自动分配/燃尽/通用自动化、跨Project统一规划/依赖关键路径/路线图配置保存、真实无列验收/管理写、删除/排序NO_GO/批量/跨仓及其它F域。全B保持active，不缩为仅等A/C。未动实际.env/业务库/旧服务/备份脚本，不运行模型或用户项目代码。

[清理记录](project-formulas-20261115/cleanup.json)：本轮9个隔离Gitea实例和4580/4480/4288监听均关闭，旧服务未停止。
