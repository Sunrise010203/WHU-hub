# 2026-11-15 Projects多选字段交付回执

**范围：** F09稳定多选字段及真实集合值、选项生命周期、实时集合筛选/排序与保存查询。累计71→72一个限定能力，不按运算符/API/测试重复计数，不是72完整包、完整Projects或全B。学校SSO排除；只本地提交、不push/合main/部署/启用，新UI/非作者/生产仍待签收。

- 基线`f1899fa`、计划`34e8f0a`；**冻结测试源码`a5d19df1c31b0c9f9e1752ab762d4eee18630e26`**，分支`codex/b-project-multi-select-20261115`。
- [契约](../backend-project-multi-select.md)、[计划](../plans/2026-11-15-project-multi-select.md)、[原始汇总](project-multi-select-20261115/summary.json)、[SHA256SUMS](project-multi-select-20261115/SHA256SUMS)、[源码指纹](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/project-multi-select-20261115/source-manifest.json)。708源码冻结后逐字不变，2662历史证据SHA快照/恢复一致；新档案-text及raw Git index校验。

## 交付业务

独立默认关闭`WEB_PROJECTS_MULTI_SELECT_ENABLED`，依赖custom fields及其logic/view/read；无需开启membership/combined，开启后各自联通。复用既有专用字段SQLite真实存新增业务值，不造影子成员库、不把原生labels或逗号文本当多选，无新库/scope/依赖/UI/产品原生写。

新增multi_select，最多20选项含归档、稳定UUID及同单选的名称/重排/归档恢复/新增，不准静默删ID或改类型。值是1..20唯一当前字段UUID集合，按UUID字典序规范；[]和null清空为缺失。错误类型/重复/未知/外来ID整次拒400且revision不变。历史归档选项保留可读可查，新的全量赋值不能带归档项；字段归档隐藏、恢复还原。

customWhere与combinedWhere支持empty、集合eq/has_any/has_all，非空数组、精确集合与输入顺序无关，全树按schema/type/选项先验后匹配。contains仍只text、比较只number/date，不跨类型coerce。沿原4096字节/深度6/50节点/组10预算与保存query总体8192；不eval或转发查询到原生。排序按当前完整选项的数字rank向量字典序，前缀短者先、desc反转，缺失两向最后、同集合native card id升序，重排选项实时改变排序而不重写集合。

SQL同文档CAS覆盖schema/cell，完整未筛和最终view256KiB含集合/schema/filters，候选SQL事务内完整预算预检，超限413不提交，清空可修复。按原生当前成员授权，完整membership开时覆盖无列分支，跨Project值隔离、移出休眠。同实际dispatch/独立刷新actor-token-grant、全部必需单元及字段/保存revision终检；写后409未知不重试/补偿。

关闭multi不删持久数据：schema/存量保存定义可读；禁止多选create/update/restore及新集合查询，允许archive。活动多选字段存在时view/cell/apply503 PROJECT_MULTI_SELECT_DISABLED，不静默丢字段，即使只查原生/零匹配。存量集合查询解释也503，恢复flag/重启后实时恢复。

## 验证结果

| 验证 | 结果 |
| --- | --- |
| 新专项 | 37/37，已包含下两项，不叠加计数 |
| 扩大旧字段/表达式/混合/成员/保存专项 | 203/203，含新37 |
| 冻结全服务 | 1962/1962 |
| 冻结全部Projects/列专项 | 558/558，521旧＋37新 |
| 类型/生产构建 | 通过 |
| 新真实OAuth | 冻结前9组、冻结后9组完整通过 |
| 原生基线 | 既有字段native-only 3组，不算新多选产品验收 |
| 旧真实OAuth | membership7组、fields9组、mixed7组、saved views7组，新multi关闭 |
| 旧工作台浏览器 | 4项通过，不替代新多选UI验收 |

真实四scope、普通read成员/writer及Gitea，无mock响应/种业务行。独立Set oracle比较exact/any/all、嵌套mixed原生与多选逻辑、稳定UUID与排序；归档历史值/拒新赋/恢复、新选项与重排、[]清空实时改变保存结果，schema/cell真实旧revision冲突均通过。两Project同Issue值隔离、原生移出/移回后集合休眠恢复，目录200后真实关系/字段版本改变409。

最后窗口两讨论单元分别关闭422、实际撤权404、注销401；真实提交后writer撤权返回409 PROJECT_FIELD_WRITE_UNCERTAIN，恢复read后核对规范集合及revision已持久化。HEAD空正文、坏CSRF403、关闭flag定义/schema可读但view/cell/apply503，重启恢复读取当前集合。保存库最终1定义，不含卡片正文/值快照/凭据。全部新产品原生请求GET；fixture独立改关系/单元/权限，refs保留但不宣称原卡片顺序未变。

22成员/23仓库行仍118固定资源GET，旧placed模式22卡66的算法不变；不因新增类型添加固定原生GET，授权另计。完整模式最坏752、旧placed448另授权，无整体deadline/原子快照/生产容量签收。

## 初始失败与边界

[原始记录](project-multi-select-20261115/regression-findings.json)与日志保留：初始27全红因新类型/集合语法/flag尚未实现；初次类型检查2处TS报错，修正create输入投影和数组闭包窄化，不放松策略。最小实现27/27，补10个验证后37/37与203兼容专项/558 Projects通过。首轮真实OAuth9完整通过，没有借用旧批次失败充本批漏洞。

真实原生“仍属Project但不在任何列”状态本批没有构造；该分支是单元fixture验证，不称新原生无列状态/放置写验收。没有新增attach/place/detach写或放宽既有守卫；Gitea没有自定义字段持久化的旧门禁只是路线前提，不冒称原生支持multi_select。

## 交接与未完成

- A需真正多选控件/集合筛选、历史归档与全量重选说明、rank排序提示、503和409未知结果、安全纯文本；无新UI，不代签非作者。
- C沿字段库私有持久路径、同恢复点停门户备份DB/WAL及恢复要求，origin同源重装/更名转移ID隔离限制保持；SQLite表version1未变但文档新增多选/数组，关闭flag不是旧二进制降级兼容承诺，回滚需新格式兼容二进制或同恢复点启用前备份，未验旧程序迁移。本批未改真实.env/业务库/旧服务/备份脚本，未执行模型/项目代码。
- 本地SQL CAS非原生/权限/审计分布式事务，无原子撤权/持久create幂等/整体deadline/生产容量保证。未知409可能已提交，不重试/回滚/补偿。
- 必填/默认值/公式/迭代、路线图/自动化、真实无列状态验收及放置管理写、Project/列删除、卡片排序NO_GO/批量/跨仓及其它F域仍缺；完整B继续active，不缩成仅待A/C。

[清理记录](project-multi-select-20261115/cleanup.json)：本轮7个隔离Gitea实例退出，4580/4480/4288测试监听关闭，未停止旧服务。
