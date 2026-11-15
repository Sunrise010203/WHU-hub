# 2026-11-15 Projects自动循环迭代交付回执

**范围：** 不可变UTC固定日数规则的自动周期推演、真实卡片索引归属、当前/有界窗口日程及与筛选排序/保存查询/路线图联通。新增1限定业务能力，74→75；不是75完整包、完整F09或全B。仅本地提交，不push/合main/部署/启用，学校SSO排除；新UI/非作者/容量/生产PENDING。

- 基线467a57f、计划3ed83aa，冻结源码`5ff5bda3f73f0598af43411f336a5481dda80336`，分支codex/b-project-recurring-20261115。
- [契约](../backend-project-recurring.md)、[计划](../plans/2026-11-15-project-recurring.md)、[汇总](project-recurring-20261115/summary.json)、[源码指纹](project-recurring-20261115/source-manifest.json)、[SHA256SUMS](project-recurring-20261115/SHA256SUMS)。718选定源码冻结后逐字不变、2831历史证据原字节不变；新档案-text与raw Git index一致。

## 业务与验证

新增recurring_iteration，不把选择标签或预复制20期冒充自动循环。只存不可变startDate/durationDays/gapDays，0起稳定索引即时生成任意可表示完整期；单日默认捕获一次UTC今天，跨期/gap无需写SQL、重启或后台worker。窗口1..366天只按算式跳到目标附近，最多366期。日期严格0001..9999、左闭右开，结束不超9999-12-31；闰日/锚点前/gap/三百多万期索引/最后完整期都有边界测试。名称可改但日期/索引/生成ID不变，规则创建后不可改。

0是有效非空归属、null清空，禁字符串/UUID/数组/负数/小数/越界索引。eq/empty和日期谓词、全树混合先验、数字时间排序（缺失双向最后）、保存查询实时apply、完整成员路线图沿当前schema和值。固定保存日期不是随today滚动的查询。独立默认关闭开关依赖fields，原手动UUID迭代/六类型不变；关闭schema/定义仍可读、可归档，活动循环使view/cell/apply503，重新开启/重启保留历史归属。

| 验证 | 结果 |
| --- | --- |
| 新专项 | 37/37 |
| 冻结全服务 | 2080/2080 |
| 冻结全部Projects/列 | 676/676（639旧+37新） |
| 类型/生产构建 | 通过 |
| 冻结新真实OAuth | 6组完整通过 |
| 冻结旧真实OAuth | roadmap7/iteration9/membership7/fields9/mixed7/saved7/multi9 |
| 旧工作台浏览器 | 4项通过，无循环迭代新UI |

真实四scope普通read与writer、空专用字段库，真实Issue及PR的Issue alias值，无mock/SQL种业务值。独立逐日oracle核验窗口、独立UTC setDate逐期推进1000期核验远期、read可读不可赋值；SQLite原行data/revision在日程读取前后相同、不增加期表/行。混合日期筛选/保存apply/路线图真实日期及裁剪、改名稳定ID、规则不可改、原生成员移出休眠/移回恢复均通过。

原生Project第二次GET后实际更名导致日程revision409，或真实撤权导致404，即使锚点前无期也不返回旧数据；单日/窗口读取只读schema，不读取任务，独立禁用任一讨论单元时日程仍可读，但完整任务view仍422。HEAD空正文/no-store、坏CSRF403、注销401、关闭开关后定义可读/apply明确503、允许归档/禁止恢复、再次开启重启恢复索引0与原保存查询均通过。产品原生请求全部GET，夹具独立原生变更不计产品写；refs不变，不声称移出移回保全卡片顺序。

候选回调拒绝时SQL回滚、20历史字段上限/CAS/写后撤权或单元/注销未知409由专项覆盖；完整投影/路线图容量和原生授权/身份/精确grant守卫沿既有测试回归，不冒称本批新增生产容量证明。真实无列原生状态本批未构造，该分支仍只有单元fixture。

## 保留失败与修正

[初始失败](project-recurring-20261115/red.log)：30项中14绿16红，14绿仅旧代码拒绝未知新类型的非法创建，不冒称全部30红。最小实现[29/30](project-recurring-20261115/green-initial.log)，保存查询apply在循环flag关闭时先走旧日期语法gate，错误码变成PROJECT_ITERATIONS_DISABLED。将活动字段类型guard放到通用日期语法预检之前，保留PROJECT_RECURRING_DISABLED且不忽略历史查询；没有放宽规则/预算或修改断言规避。随后[30/30](project-recurring-20261115/green.log)，补7项边界/CAS/未知后[37/37](project-recurring-20261115/green-expanded.log)。

冻结5ff5bda3f73f0598af43411f336a5481dda80336后串行完整服务/Projects/构建/工作台，再新OAuth及旧七链。未并行CPU重测与OAuth，OAuth期间未重建dist，未提高HTTP超时或盲重试未知写。浏览器覆盖的历史根报告已原字节恢复；本轮真实OAuth没有失败轮。

## 交接、限制和剩余

A按契约实现循环日程/索引选择UI、明确on/UTC排除端/gap/0与null、规则不可变和503/409体验；无新UI，旧工作台不代签。C沿原字段私有库DB/WAL同恢复点备份及scope隔离，新JSON类型不保证旧二进制降级，恢复/并发/限流/延迟/生产容量须独立签收。日程本身不扫描历史，不减少完整Project任务读取的高请求放大；无整体deadline、原子读取/撤权或分布式事务保证。字段写后409未知不可盲重试。

固定日数不是任意月历RRULE/节假日例外/逐期覆盖；本批没有自动分配卡片、跨Project统一日程/路线图、依赖关键路径/保存路线图配置、燃尽/通用自动化、字段必填/默认/公式、真实无列验收/管理写、Project/列删除、卡片排序NO_GO/批量/跨仓或其它F域。全B保持active，不缩为等A/C。未改真实.env/业务库/旧服务/备份脚本，无模型或用户项目执行能力。

[清理记录](project-recurring-20261115/cleanup.json)：8个本批隔离Gitea实例及4580/4480/4288测试监听均关闭，未停止旧服务。
