# Projects自动循环迭代后端契约

> 2026-11-15后续：[跨Project统一路线图](backend-project-portfolio.md)已接通明确同仓/跨仓多目标及本契约既有实时语义；54专项、真实OAuth6和受影响旧链通过，见[回执](evidence/2026-11-15-project-portfolio.md)。这是默认关闭、无新UI的只读聚合限定能力，不是完整跨项目规划/F09/全B；依赖/关键路径/保存路线图配置、原生最终观察后窗口、非作者与生产容量签收仍缺。以下为原契约及历史时点，不以本批替代。

## 范围和开关

新增独立`recurring_iteration`字段，不将有限手动日程/选择标签冒充自动循环。只保存不可变UTC锚点及固定天数规则，任意可表示完整周期按算式即时生成，无预创建期表、定时worker、后台凭据、新库/scope/依赖/产品原生写或新UI。学校SSO排除，本批仅本地提交，未push/合main/部署/生产启用。

`WEB_PROJECTS_RECURRING_ENABLED=false`，严格布尔；true依赖custom fields及其原VIEW_LOGIC/VIEW/READ依赖。与手动`WEB_PROJECTS_ITERATIONS_ENABLED`分开，各字段独立守卫；无需为了循环开放手动迭代。

## 创建、归属与历史

沿[字段API](backend-project-custom-fields.md)及当前仓库写权限/CSRF/CAS：

```json
{"revision":0,"name":"开发迭代","type":"recurring_iteration","recurrence":{"startDate":"2028-02-28","durationDays":2,"gapDays":1}}
```

- startDate为严格UTC Gregorian `YYYY-MM-DD`，0001..9999；durationDays=1..366、gapDays=0..366整数，禁字符串强转/额外键。首期完整结束日不能超过9999-12-31。固定日数不是月历RRULE、时区本地午夜或节假日规则。
- 第i期开始=anchor+i×(duration+gap)，结束=start+duration，左闭右开。周期从0起，gap日期不属于任何期；锚点前也无期。不生成结束日期超出9999-12-31的残缺期，9999-12-31当天无可表示完整期。
- 返回schema保留recurrence，不包含预生成iterations/options数组。创建后规则不可修改，包括提交相同规则也拒绝；名称可修改，字段可归档/恢复。需要新规则应新建字段，不能移动旧锚点篡改既有归属。
- 卡片值是0起非负安全整数，必须对应完整可表示期；`0`有效非空、`null`清空。字符串`"0"`、UUID、数组、负数/小数/越界索引拒400。手动迭代仍使用UUID，普通number字段不会自动变为周期。
- 生成期含`{id:fieldId+":"+index,index,name,startDate,endDate,archived:false}`；name是当前字段名加` #`及1起显示序号。重命名不改ID/日期/索引。无逐期独立改名/归档/覆盖；字段归档隐藏活动投影但不删除历史值。
- 沿原字段20个（含归档）/1000历史卡身份/4MiB及投影256KiB、SQLite CAS、身份和当前Project成员授权；移出Project值休眠、移回恢复。同Issue跨Project不串值。新增JSON类型不保证旧二进制降级读取，部署前备份并由C验证恢复，不改备份脚本或实际.env。

## 周期查询

`GET /api/portal/v1/repos/:id/projects/:projectId/custom-fields/:fieldId/periods`

互斥两种模式：

1. `on=YYYY-MM-DD`，省略所有查询参数时捕获一次服务器UTC今天。返回`{revision,fieldId,on,period}`；gap/锚点前/末期后period=null。返回on便于A展示“当前”的实际时间上下文，跨期不需要客户端写入或重启。
2. `windowStart=YYYY-MM-DD&windowEnd=YYYY-MM-DD`，严格UTC左闭右开、1..366天。返回`{revision,fieldId,windowStart,windowEnd,periods}`，按开始升序包含所有与窗口相交的完整期；仅接触结束边界不相交。保留真实未裁剪周期日期，最多366期，不从锚点逐期扫描。

未知/归档字段404，非循环类型400，混用模式/缺端/重复参数/非法日期/过长窗口/正文拒400。HEAD空正文，no-store/private，全局登录/HTTP策略不变。只读普通成员可用；只读日程schema，不需要读取Issue/PR内容或两讨论单元，不包含任务。前后复核当前Project、固定及刷新身份/token/grant及schema revision，读中改名/归档返回409，不返回混合版本。读取不新增SQL行、不改schema revision，不是原子原生授权快照。

## 筛选、保存视图、路线图

复用`eq`（整数索引）、`empty`及`active_on`/`starts_before`/`starts_on_or_after`（严格日期），customWhere/combinedWhere仍在任何短路/零命中之前完整验证类型。`gt/gte/lt/lte`只用于原number/date，不允许把周期索引当普通数值比较。customSort按数字索引即时间排序，asc/desc均缺失最后、同值按卡片ID；保留原筛选AND和排序优先级。

[保存视图](backend-project-saved-views.md)存查询而非期快照，apply实时解析当前规则/名称/任务归属；指定日期谓词本身是固定日期窗口，不会隐式变成随今天滚动的查询。[路线图](backend-project-roadmap.md)的iterationFieldId接受手动或循环字段，bars.iteration额外携带index，日期/裁剪及完整未筛预算规则不变。view仍须按原开关选择placed或完整成员，路线图始终完整成员且要求两讨论单元；周期查询不替代任务授权。

## 关闭、风险与剩余

关闭循环flag：schema/已有保存定义可读、允许归档；新建/改名/恢复/周期查询503 `PROJECT_RECURRING_DISABLED`。活动循环字段使view/cell/apply明确503，不静默丢字段。重新开启/重启重新读取原规则及索引。全部日程语法关闭时，原无schema语法预检仍可返回`PROJECT_ITERATIONS_DISABLED`，不会丢查询条件。字段写后终检失败仍409 `PROJECT_FIELD_WRITE_UNCERTAIN`，可能已提交，先只读核对，禁止盲重试。

非原子授权/读取、无整体deadline或生产容量承诺。完整成员高请求放大不因数学计算减少。新UI/非作者及生产容量/备份恢复仍待签收。任意月历/例外/逐期覆盖、自动分配卡片、跨Project统一日程、燃尽/通用自动化、字段必填/默认/公式和其它F域仍缺，不能据此缩小全B目标。

验收结果见[交付回执](evidence/2026-11-15-project-recurring.md)。
