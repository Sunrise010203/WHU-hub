# Projects自动循环迭代实施计划

**Goal:** 在现有字段库上实现真正按UTC规则自动推演的循环迭代，并与真实卡片归属、查询、保存视图和路线图联通。
**Architecture:** 新增独立`recurring_iteration`类型，保存不可变锚点与固定天数规则；按索引计算任意可表示完整周期，不预复制有限日程、不运行定时worker。卡片保存0起安全整数索引，与手动迭代UUID语义分离。
**Tech Stack:** TypeScript/Fastify、既有SQLite CAS、Node test、隔离Gitea及真实四scope OAuth。

基线467a57f/累计74限定子项。按用户连续自主开发授权直接执行，不委派、不重复方案审批；学校SSO排除。本批仅本地提交，不push/合main/部署/启用，不改真实.env、业务库或旧服务。

## 设计及边界

- `WEB_PROJECTS_RECURRING_ENABLED=false`，true依赖custom fields。新字段`recurrence:{startDate,durationDays,gapDays}`；严格UTC日期，durationDays=1..366、gapDays=0..366整数。创建时首期必须完整，endDate至多9999-12-31；区间左闭右开。规则不可修改，只能改名、归档/恢复，以保留历史归属。
- 值为0起非负安全整数，必须对应完整可表示周期。`null`清空，0非空；禁字符串/数组/普通数字比较强转。生成期`{id:fieldId+':'+index,index,name,startDate,endDate,archived:false}`，改名不改日期/索引/ID。字段归档使活动视图隐藏但数据不删。
- `GET .../custom-fields/:fieldId/periods`，`on=YYYY-MM-DD`（省略取本次UTC今天），或互斥`windowStart/windowEnd`（1..366天）。单日返回period或null；窗口返回所有相交完整周期。按算式跳至目标周期，不从锚点扫描、不增加SQL行/revision。只查日程，不读取任务，继承schema原生Project/身份前后授权及revision终检。
- 开关关闭schema/已有保存定义可读、归档可用；禁止创建/改名/恢复/周期查询。活动循环字段使view/cell/apply明确503不丢数据。日期语法在手动迭代或循环任一开放时可解析，各字段独立gate。
- 接通eq/empty及既有日期谓词、按索引时间排序（两向缺失最后）、混合树完整先验、保存查询实时apply、路线图iterationFieldId。手动迭代与原六类型不变，沿用完整投影/候选预算、CAS及写后未知不重试。
- 本批不是任意月历RRULE、例外/逐期覆盖、后台分配任务、燃尽/通用自动化、跨Project统一日程、必填/默认/公式、UI或生产。全量B缺口不删、不缩。

## 执行与验证

1. 写`server/project-recurring.test.ts`失败测试并保留红日志：默认flag/依赖、首期0/闰日/gap/锚点前/远期/9999边界、严格输入及immutable规则。
2. 实现shared类型、core周期数学及值校验，custom-field routes周期读取/独立gate，接通expression/custom-view/roadmap以及saved query日期语法；专项转绿。
3. 补HTTP权限/终检/CAS/休眠/容量/重启/flag-off与实时saved/roadmap测试；不使用执行用户代码的能力。
4. 新真实OAuth验证器及harness入口：真实read/writer、空字段库、周期独立oracle及PR Issue alias、保存/路线图、真实撤权/读中变化/关闭重启/零产品原生写；之后冻结源。
5. 串行跑全服务、全Projects与列、tsc/build、工作台4、新OAuth及旧roadmap/iteration/membership/fields/mixed/saved/multi；OAuth期间不重建dist。记录失败不掩盖。
6. 契约/回执/台账/A-C更新，旧证据逐字不动、新证据SHA256/-text/凭据检查、只清理本批隔离实例。全部通过才74→75计一个限定能力，全B继续active。
