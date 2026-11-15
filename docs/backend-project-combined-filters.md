# Projects内建与自定义字段统一布尔查询

> 2026-11-15后续：[迭代日程与卡片归属](backend-project-iterations.md)独立默认关闭交付，见[回执](evidence/2026-11-15-project-iterations.md)。iteration为独立日程结构及稳定UUID归属，不是单选换名；明确UTC日期谓词进入custom/mixed及保存定义，改期实时影响结果。关闭flag定义可读但活动迭代使view/cell/apply503；SQL CAS/预算与旧类型不变。下方“迭代尚缺”是原时点记录，自动循环/燃尽/路线图、必填/默认/公式和新UI仍未完成。

> 2026-11-15后续：[多选字段](backend-project-multi-select.md)已独立默认关闭交付，见[回执](evidence/2026-11-15-project-multi-select.md)。同一fieldId叶支持集合eq/has_any/has_all/empty并保留整树预算和全schema验证；没有给多选另开预算。本页下方“多选尚缺/四类型”保留原时点基础契约；必填/默认/公式/迭代及完整UI仍缺。

> 2026-11-15后续：[完整成员模式](backend-project-membership.md)与[回执](evidence/2026-11-15-project-membership.md)。显式完整成员view及保存查询同样支持mixed树；条件不能隐藏无列成员容量/坏数据或必需讨论单元。真实原生无列状态本批未构造、该分支仅单测；未分配放置写与专门验收仍缺。下方旧placed范围为当时基础行为，不能据此回退新显式完整模式。

F09后端统一混合表达式；不是完整Projects、新UI或全B。[计划](plans/2026-11-15-project-combined-filters.md)、[验收回执](evidence/2026-11-15-project-combined-filters.md)。原生Project/卡片与当前权限继续取Gitea，自定义字段/值继续取专用字段SQLite；本批不另建库、缓存卡片或复制原生业务数据。仅本地提交，不push/合main/部署/启用。

## 开关与API

`WEB_PROJECTS_COMBINED_FILTERS_ENABLED=false`，true必须同时启用`WEB_PROJECTS_CUSTOM_FIELDS_ENABLED`及其logic/view/read依赖。非法布尔或依赖缺失启动拒绝。仍用原四OAuth scope，不扩权限、原生写、目录或执行能力；与保存查询flag独立。

既有`GET/HEAD /api/portal/v1/repos/:id/projects/:projectId/view`新增可选URL参数`combinedWhere=<JSON>`：

```json
{
  "any": [
    { "field": "kind", "value": "pull" },
    {
      "all": [
        { "field": "state", "value": "open" },
        { "fieldId": "11111111-1111-4111-8111-111111111111", "op": "gte", "value": 5 }
      ]
    }
  ]
}
```

只支持已经交付的原生和字段叶，不添加隐式字段/任意路径：

- 组`{all:[expr,...]}`、`{any:[expr,...]}`、`{not:expr}`可任意混合嵌套，不是仅把两个同类表达式AND。
- 原生叶完全沿[logic契约](backend-project-logic.md)：kind/state/columnId/title标量，labels/assignees/milestone集合any/all/none；ID规范排序、title大小写不敏感字面包含。
- 自定义叶完全沿[字段契约](backend-project-custom-fields.md)：`{fieldId,op:'empty'}`或`{fieldId,op:'eq'|'contains'|'gt'|'gte'|'lt'|'lte',value}`。empty为缺失，eq严格同类型，contains仅文本字面匹配，比较仅number/date；已归档选项仍可按旧值匹配，归档字段显式拒绝。
- 混合树共享4096 UTF8字节/6层/50节点预算，每个all/any组1..10；不是每种字段或每个子树各有一份预算。重复键含Unicode转义等价键、额外键、混合field/fieldId同叶、非法值/ID拒400；不eval/正则/网络执行。
- 既有where/customWhere及kind/state/q/column/metadata等所有外层条件与**整棵混合树AND**。现有sort不变，customSort仍优先；不改原生顺序。

开关关闭时combinedWhere作为未知参数400（不会忽略）；未登录仍401。body/重复query/旧API不接受新参数。开启但不传参数时filters没有combinedWhere键，旧响应只保留字段功能本来已有的额外schema/values，不新添空表达式。

## 完整观察、当前授权和预算

先解析整棵树、完整原生看板/元数据观察、当前字段快照，再完整验证所有自定义叶的schema/type（未知404、归档409、不兼容400），再匹配；不能让OR真分支、AND假分支、NOT或零结果隐藏另一个坏字段。

所有原生行及完整未筛字段投影都校验，不允许条件隐藏未命中单元关闭/撤权、坏metadata或容量。完整未筛及最终JSON256KiB含规范AST；既有placed-cards/20列100卡范围不变，超限413整次拒绝不截断。保存查询规范总JSON仍8192字节，不能叠加多种4096字节表达式绕过总预算；整个apply包装不另宣称受view内部预算覆盖。

不新增固定native GET，沿用22卡66次资源读取（授权请求另计）；表达式不传给原生。固定实际dispatch与独立刷新actor-token-grant、完整看板/全部类型单元最终授权不跳过。自定义字段document revision读取中变化409，保存定义revision变化也409，不将旧结果标新版本。无原子撤权/分布式事务、整体deadline或生产容量签收。

基础projectView没有字段快照时显式拒combinedWhere503，禁用混合查询的custom reader也显式拒503，防止内部调用将来静默忽略条件。路由先做当前身份校验，以上内部guard不替代请求鉴权。

## 保存查询与关闭行为

既有保存视图`query.combinedWhere`存规范JSON，create/update须开混合及字段flag；个人/共享权限、定义SQL CAS、归档恢复与写后未知409保持原契约，未改数据库schema。定义GET/list解析存量语法与当前flag独立，不丢弃条件、不迁移或删除行。

- 字段及混合开启：apply每次实时读取原生metadata与字段值，返回`{savedView,view}`，不是保存卡片快照。
- 混合关闭但字段开启：定义可读，含combinedWhere的apply503 `PROJECT_COMBINED_FILTERS_DISABLED`。
- 字段及混合关闭：定义可读，apply503 `PROJECT_CUSTOM_FIELDS_DISABLED`；不传新条件的普通view恢复字段关闭时旧shape。
- 重启重新开启：用同一专用字段库/保存查询库恢复并实时apply，不能靠旧definition绕过开关或当前权限。禁用期间也不能新建/更新含该条件的查询。

## 交接和未完成

A需新增表达式构造器/统一混合筛选UI，显示组间AND、缺失值/NOT、字段UUID与归档错误；名称、title和自定义文本全是不可信纯文本。没有新增前端，不把接口通过当产品签收。

C沿既有字段和saved views私有持久路径/同恢复点停机备份要求，无新持久层；字段库含真实新增值，origin仍不能识别同源重装ID复用、更名转移不自动迁移。本批未修改真实.env/业务库/旧服务/备份脚本，未做真实生产恢复/容量/非作者验收。

未分配成员、字段多选/默认值/必填/公式/迭代、路线图/自动化、Project/列删除、卡片排序NO_GO/批量/跨仓和其它F域、非作者/生产仍缺；统一混合表达式不等于完成全F09或全B。
