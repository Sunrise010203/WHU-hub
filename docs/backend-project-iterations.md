# Projects迭代日程、卡片归属与日期窗口

> 2026-11-15后续：[自动循环迭代](backend-project-recurring.md)已独立默认关闭交付，见[回执](evidence/2026-11-15-project-recurring.md)。新增recurring_iteration的不可变UTC固定日数规则/0起索引与即时周期查询，接通日期谓词、保存查询和路线图iterationFieldId；手动UUID日程语义不变。没有预复制有限周期、后台worker、原生写/新库/scope/UI。下方“自动循环尚缺”保留历史时点；任意月历/逐期覆盖未支持，自动分配/燃尽/通用自动化、新UI/非作者/生产仍缺。

> 2026-11-15后续：[真实日期/迭代路线图](backend-project-roadmap.md)已独立默认关闭交付，见[回执](evidence/2026-11-15-project-roadmap.md)。沿完整原生成员、当前schema/值及revision与授权终检；筛选前验证完整时间区间及路线图预算，改期/归档/移出移回实时反映，无额外固定GET或原生写。下方“路线图尚缺”保留历史时点，跨Project统一规划/依赖/保存配置、新UI/生产和自动循环/燃尽仍未完成。

F09后端迭代/冲刺日程及真实卡片归属，非完整敏捷规划/自动循环/路线图/新UI或全B。[计划](plans/2026-11-15-project-iterations.md)。学校SSO排除，只本地提交，不push/合main/部署/生产启用。

## 权威、开关与存储

`WEB_PROJECTS_ITERATIONS_ENABLED=false`，启用依赖CUSTOM_FIELDS=true及其原logic/view/read依赖；非法布尔/缺依赖启动拒绝。不强制开启multi/combined/membership，各按既有开关联通。不是普通单选换名或原生milestone：迭代有明确独立日程结构、时间区间约束及时间查询语义。

沿专用字段SQLite唯一保存新增日程和实际归属，Gitea唯一维护仓库/Project/成员/列与当前权限。不复制原生数据、不建新库/加依赖/scope/UI、不新增原生写或模型/项目执行。沿同Project schema/cell SQL revision CAS，所有修改需当前非归档repo write，read可读。

## 日程结构与管理

既有custom-fields API新增`type:'iteration'`：

```json
{"revision":0,"name":"Sprint","type":"iteration","iterations":[{"name":"Sprint 1","startDate":"2028-02-15","endDate":"2028-03-01"}]}
```

返回`iterations:[{id:UUIDv4,name,startDate,endDate,archived}]`。id稳定且type不可变；options不接受，不能拿里程碑ID或其它字段的期ID替代。最多20期含归档，名称trim后非空<=160 UTF8字节、无控制/损坏UTF8，字段内名称大小写不敏感唯一（含归档）。

日期严格YYYY-MM-DD、真实日历与0001..9999，不接timestamp、空格或本地时区。UTC日精度，区间**[startDate,endDate)**，天数1..366；结束日不算本期，首尾相邻允许。所有活动期不能重叠，输入数组顺序不代表时间顺序。归档期保留历史，不占活动时间，恢复成活动期时仍校验重叠。

POST `/:fieldId/update`传完整iterations数组，每项明确id/name/startDate/endDate/archived；所有旧ID必须保留，新期id:null分配UUID，不能静默删除/借外来ID/重复ID。可重命名、改期、重排、归档恢复，同一SQL事务失败整体回滚、revision不前进。字段归档/恢复沿原API，隐藏后恢复所有日程及值，归档字段不能直接更新。

## 卡片归属、休眠与历史

cell POST `values:{fieldUUID:iterationUUID}`，null清空；不接数字、数组、名称或日期字符串。新赋只允许当前字段活动期；过去或未来的有效期可显式分配，不自动跳到“当前”或下一个迭代。历史已归档期的归属仍读取、查询和排序，不会自动抹除；重新显式赋归档期400，用户需恢复该期或选其它期。

归属存期UUID，不存日期/名称副本；日程重排/改期后归属ID不变，时间结果实时改变。原生成员校验/同Issue跨Project隔离不变，移出目标Project才休眠，移回同原生身份恢复；membership开时cell覆盖完整原生成员（含无列单测分支），无参数view仍旧placed。没有新attach/放置/解绑或放宽旧管理写守卫。

## 查询与展示排序

既有customWhere与combinedWhere的fieldId叶：

| op | value | 语义 |
| --- | --- | --- |
| empty | 不可传 | 当前没有归属；可NOT取非空 |
| eq | 期UUID | 精确当前字段期ID，历史归档期也可查 |
| active_on | UTC日期 | 归属期的startDate<=日期<endDate |
| starts_before | UTC日期 | 归属期的startDate<日期 |
| starts_on_or_after | UTC日期 | 归属期的startDate>=日期 |

日期操作只接受iteration字段；text/date/number/单选/多选不能coerce为迭代。迭代不支持contains/数值gt/gte/lt/lte/多选has操作。完整AST按当前全部schema/type/日期先验证再匹配，不因OR真分支、NOT或原生零匹配掩盖错误；沿4096 UTF8字节/深度6/50节点/组1..10预算，不为日期叶另开额度。

`customSort=fieldUUID:asc|desc`按归属期的startDate、endDate、期UUID时间键顺序比较，不按名称、输入数组位置或UUID单独排序；缺失两向最后，同值卡片id升序。归档期按其历史日期参与排序。沿原优先级，customSort覆盖native sort。

日期是明确固定日期，不读取浏览器时钟、不隐含today/current动态变量。保存query规范持久化日期窗口/混合条件/排序，apply实时取当前日程、归属、原生metadata和权限，不存结果；改期能改变相同保存查询的命中。跨午夜自动窗口/周期生成/自动分配未实现，不冒充已完成。

## flag关闭与旧数据

关闭iteration不删除数据，schema及存量保存定义GET/list仍可读；禁止迭代create/update/restore及新日期迭代查询，允许原archive隐藏字段。存在活动iteration字段时view、cell GET/POST、apply明确503 PROJECT_ITERATIONS_DISABLED，即使只用native条件或零命中，不丢字段冒充完整。显式日期语法也503；全部迭代字段归档后普通view可读。flag开启时显式引用归档字段沿原语义409。

重启/重开flag实时恢复日程与值；SQLite表version1未变但文档新增type/iterations结构，关闭flag不是旧二进制降级兼容承诺。C回滚需保留新格式兼容二进制并关flag，或按同恢复点恢复启用前备份；本批不做旧程序降级迁移/生产恢复签收。

## 一致性与运行限制

schema/归属同文档SQL CAS，日程/值任一修改使旧revision409。完整未筛及最终view256KiB包括全部当前日程/归属/filters；cell在SQL事务内候选完整投影预验，已知超限提交前413且revision不前进，清空可修复。schema修改沿旧策略不扫描所有卡片，可读schema/归档管理修复过大投影；最多20字段/1000历史卡片身份/4MiB文档、保存query8192不变。

沿实际dispatch及独立刷新actor-token-精确grant、两轮完整原生观察、全部必要单元与字段/保存revision终检；日程读中变化409，不混旧日期与新归属。写后409 PROJECT_FIELD_WRITE_UNCERTAIN可能已提交，只读核对，不自动重试/回滚/补偿。不是原生CAS/原子撤权或跨Gitea/SQLite/权限/审计分布式事务，无持久create幂等、整体deadline/生产容量保证。

未新增类型导致的固定原生GET：旧placed22卡66，完整22成员/23仓库行118；完整最坏752、旧placed448另频繁授权。C独立预算/非作者/生产仍待签收。字段库沿原私有持久路径、与Gitea/saved views同恢复点停门户备份DB/WAL、origin同源重装与repo更名转移隔离限制；未改实际.env/业务库/旧服务/备份脚本。

## 未完成与A/C交接

A需真实日历/迭代管理与卡片选择控件，说明endDate排除、固定日期查询、历史归档及改期会改变保存结果；安全纯文本、409未知与503体验待签收。本批没有新UI，旧工作台测试不替代迭代UI。

自动循环/批量生成/跨Project统一迭代、自动归属/燃尽/路线图/自动化、必填/默认值/公式、Project/列删除、卡片排序NO_GO/批量/跨仓及其它F域仍缺。真实原生无列状态仍未构造，仅单元fixture验证读取分支，不能当原生无列状态/放置写验收；完整F09和B目标继续active。
