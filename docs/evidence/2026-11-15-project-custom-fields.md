# 2026-11-15 Projects自定义字段交付回执

**范围：** F09四类型字段、同仓placed Issue/PR真实自定义值、实时筛选排序与保存查询联通后端；不是完整Projects/F09/新表格UI/全B。累计68→69一个限定能力，不按类型/API/测试分别计数。学校SSO排除；仅本地提交，未push/合main/部署/生产启用，A/C非作者、容量及生产签收待完成。

- 基线`ff6e8b0`、计划`4acdb76`；**冻结测试源码`08adc1350e1bdb2aa244f5afee44a2fd2cbfcf1e`**，分支`codex/b-project-custom-fields-20261115`。
- [契约](../backend-project-custom-fields.md)、[计划](../plans/2026-11-15-project-custom-fields.md)、[原始汇总](project-custom-fields-20261115/summary.json)、[SHA256SUMS](project-custom-fields-20261115/SHA256SUMS)、[源码指纹](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/project-custom-fields-20261115/source-manifest.json)。696源码冻结逐字不变，2507历史证据SHA恢复一致；新档案`-text`且原始Git index字节核对。

## 已实现与权威边界

Gitea28.2.0原生字段集合404、未知custom_fields PATCH成功但不持久化，不能当作原生支持。门户专用SQLite保存新增字段和实际自定义值，不向Issue正文/标签夹带数据；仓库、Project、卡片身份及当前权限唯一来源仍是Gitea。默认false，依赖logic/view/read，无新scope、产品原生写、目录或执行能力，关闭不初始化字段库。生产明确绝对私有持久路径，与保存查询配置库分离；没有碰实际.env、真实业务库或旧服务。

四类型text/number/date/single_select，UUID/type不可变，严格值校验、选项稳定ID/重排/归档恢复，字段归档保留值。schema/cells共用Project document revision SQL CAS；当前read读取，当前非归档write修改。值绑定native id+number+kind，移出看板休眠、同身份重新加入恢复，不返回休眠值、不跨Project共享。null显式清空，1..20字段patch；20字段/20选项含归档、1000历史卡身份、4MiB文档。

实时view附加活动字段/值，customWhere有界all/any/not和类型化叶、customSort类型排序/空值最后/ID稳定。整树先验、所有原生卡片先验，完整未筛与最终投影256KiB；原生条件与customWhere AND，**混合内建/自定义任意OR仍缺**。保存查询支持规范custom条件；字段关闭时已有定义可读，apply明确503不丢条件。

候选完整投影预算在SQL事务内提交前验证，已知超限413不前进revision；预读原生基础投影，允许writer减少旧值修复过大视图。schema修改不扫描所有卡片，schema仍可读/修复，view超限整次拒绝。读中revision改变409。写后实时核对成员/全部单元/身份/当前权限/审计，失败409 PROJECT_FIELD_WRITE_UNCERTAIN，可能已提交，只读核对、不自动重试/回滚/补偿；原生与本地DB/审计/权限不是分布式事务。

## 验证

| 验证 | 结果 |
| --- | --- |
| 新专项 | 95/95（包含在服务及Projects专项内，不叠加计数） |
| 冻结全服务 | 1827/1827 |
| 冻结Projects/列专项 | 423/423，328旧＋95新 |
| 类型/生产构建 | 通过 |
| 新原生门禁 | 冻结前3组、冻结后3组；字段REST无真实持久能力，非产品验收 |
| 新真实OAuth | 冻结前9组、冻结后9组，各自完整通过，不把早期源码当冻结验证 |
| 旧真实OAuth | saved views 7组、logic 7组、view 7组（字段开关关闭） |
| 既有工作台浏览器 | 4项通过，无新增字段UI |

新OAuth采用原四scope、真实用户登录/当前read-only及writer、真实Gitea请求，无mock响应/种业务数据行。覆盖四类型Issue/PR、SQL schema/cell并发、选项改名重排归档恢复、字段归档保值、实时保存查询、原生真实移出/重新加入、归档仓库、零匹配后未命中Issue/PR单元关闭、实际末段writer撤权、CSRF/HEAD/注销、门户重启与flag-off持久定义。22卡view仍66固定资源GET，额外授权另计；最终新字段库4字段/2卡记录，13条不含值正文的字段审计。

新产品原生请求全GET，refs保持；**fixture主动detach/reattach第一张Issue会改变原生目录顺序，不能宣称原顺序保留**。测试fixture的原生成员/仓库/权限修改与产品写分开记录。

## 原始失败与改进

[失败记录](project-custom-fields-20261115/regression-findings.json)及全部原始日志保留：初始18红/0绿（接口尚未实现）；首次17绿/1红为测试把schema变量覆盖成card响应后读取fields，修正保存field id。扩大测试91绿/2红为测试身份fixture绑定与被变异对象不同，修正实际dispatch绑定和独立刷新对象后93全绿。这些是测试fixture错误，不冒充生产漏洞。

随后增加候选投影提交前容量与超限修复测试至94；基础projectView无字段snapshot时必须拒custom选择器，防止未来调用者静默忽略条件，再增至95。原生/OAuth首轮都通过，冻结前最后守卫仍重新做冻结源码验证；本批没有“首轮真实OAuth失败”记录，不借用上批共享权限漏洞充数。

## 剩余与交接

- SQL CAS只覆盖本地schema/cells，原生无CAS，最终权限检查后仍有窗口；无持久create幂等key、永久删除、旧库迁移/全库垃圾回收或休眠身份硬删除。
- 字段库保存真实新增值，可能敏感；C须私有权限并停门户与Gitea/saved views同恢复点备份DB/WAL，repo更名/转移不自动迁移，origin不能识别同URL重装ID复用。未改备份脚本或做生产恢复签收。
- 保留20列100卡/placed-cards范围、完整256KiB与非原子高请求放大；无整体deadline/生产预算签收。无新UI，A需纯文本渲染、revision冲突及未知写后结果体验。
- 混合任意OR、未分配成员、必填/默认值/公式/多选/迭代字段、路线图/自动化、Project/列删除、卡片排序NO_GO/批量/跨仓及其它F域仍缺，不能把这些转称只待A/C。

[清理记录](project-custom-fields-20261115/cleanup.json)：仅本轮7个隔离Gitea实例，测试4580/4480/4288监听关闭，没有停止旧服务。长期B目标继续active，不宣告全量完成。
