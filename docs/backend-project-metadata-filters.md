# 当前Project标准元数据筛选

补F09当前看板标签/负责人/里程碑条件。沿[基础看板筛选](backend-project-board-filters.md)新增可选query；Gitea唯一来源，无新索引/表/UI/依赖/权限或产品写。只交付一个限定能力，不是自定义字段或完整高级Projects；学校SSO排除。

## 开关与契约

`WEB_PROJECTS_METADATA_FILTERS_ENABLED=false`，严格true/false；开启同时要求`WEB_PROJECTS_FILTER_ENABLED=true`和`WEB_PROJECTS_READ_ENABLED=true`。不启任何写开关或元数据目录开关。原四scope可用，普通仓库read成员不需write/admin；当前会话/精确支持grant、Projects及实际卡片类型Issue/PR单元均须通过既有守卫。归档/closed Project可读。

路径仍为`GET/HEAD /api/portal/v1/repos/:id/projects/:projectId/filter`，成功/错误私有no-store、无正文/传输标记，HEAD完整核验后成功空正文。Demo422；基础filter关闭503。新开关关闭时下述额外query400，基础条件仍可用；不修改旧目录/board路径的query拒绝或返回形状。

| 新query | 语义 |
|---|---|
| labelId | 当前卡片labels集合含指定ID；`none`表示实际空集合 |
| assigneeId | 当前**复数assignees**集合含指定用户ID；`none`表示未分派，不只看旧singular assignee |
| milestoneId | 当前milestone ID相同；`none`表示原生明确null。关闭里程碑仍可匹配 |

每字段省略即不施加条件；值仅为规范正整数或精确小写`none`，不接受0/负数/前导0/空白/`null`/`None`/CSV/重复键。三个条件及基础kind/state/q/columnId全部AND。ID按实际卡片元数据比较，未知或其它仓库ID自然零命中，不额外查询目录推断资源是否存在/属于何处；零命中仍不绕过权限或完整性校验。

示例（合成）：

```text
GET /api/portal/v1/repos/10/projects/4/filter?labelId=7&assigneeId=2&milestoneId=none&kind=issue&state=open
```

响应沿旧`FilteredProjectBoard`，`filters`只追加本次实际请求的元数据字段，例如：

```json
{"kind":"issue","state":"open","q":"","columnId":null,"sort":"native","labelId":7,"assigneeId":2,"milestoneId":"none"}
```

不请求新字段时filters字节字段集合不变，也不启用额外元数据解析。卡片仍仅id/number/title/state/kind/updatedAt，**不返回内部metadata、标签名、用户名/邮箱或里程碑对象**；不为筛选增加个人资料读取。A的友好ID选择器仍需按既有元数据目录的独立开关/权限接入，不能假定本开关自动开启目录或新增UI。

所有原生列（含筛后空列）保留；coverage仍只覆盖原生列接口实际列出的完整有界`placed-cards`。totalCards为筛前总卡片数，matchedCards为组合筛后数，不是全Project成员账本/未分配成员/全站索引。展示排序语义不变，绝不移动卡片或写原生sorting。

## 同一观察内核验，无额外固定资源GET

原有双轮扫描抽取到单一私有实现。旧`projectBoard`仍只用原最小card parser；新`projectBoardWithMetadata`**强制先执行同一基础card parser**再投影元数据，不放宽仓库/路径/ID/状态/时间、重复/容量、原生严格UTF8 bytes和当前单元/授权校验。共享泛型的默认类型不改变旧消费者类型或HTTP形状。

请求了任一新条件时，对**全部**原卡片同时解析三种元数据：

- labels必须显式数组，最多200，成员对象ID为安全正整数且无重复；原生实际空形状为`[]`，不把missing/null/封套当空。
- assignees必须显式数组或原生实际合法`null`（规范为空集合），最多50，无重复安全正整数；若存在非null旧assignee，其ID必须在plural集合中。没有用单一旧字段替代完整集合，也不把缺失plural当无分派。
- milestone必须明确null或对象的安全正整数id。只用ID，不执行/返回其它字段；关闭/归档标签等原生ID成员不套用“普通标签写入”的限制。
- 内部labels/assignees按ID排序，只比较集合；原生对象字段/数组编码顺序变化不造成伪冲突。元数据ID集合/里程碑纳入每轮list-vs-current-alias及两轮完整digest；即使updatedAt没变、最终卡片不命中，也不得默默忽略关系变化。
- 完整观察结束后筛选，剥除内部metadata再返回，最后仍复核实际派发/独立刷新actor/token/精确grant，以及**原看板**全部卡片类型的当前单元。

只复用已存在列卡片和`/issues/:number`响应，不新增逐卡请求/目录/个人资料查询。旧20列/整看板100卡片、每页20且只以空页终止及保守最多448固定资源GET保持，另有多次授权/仓库核验；实测22卡片夹具基础和新条件均66固定资源GET、路径/query/status序列相同。不是平均性能或生产容量承诺；HEAD/零匹配同样昂贵，不自动轮询。

## 错误、并发与交接

新元数据缺失/畸形/重复/不安全ID/矛盾旧assignee为502 `INVALID_PROJECT_CARD_METADATA`；集合超限413 `PROJECT_CARD_METADATA_LIMIT`，不截断。列表/alias/双轮变化409沿原`PROJECTS_CHANGED`。其它输入400、会话/身份/凭据401、缺grant403、隐藏资源404、关闭单元422、上游网络/重定向502/429映射503等沿原契约；没有原生失败自动重试/目录补位或旧结果降级。

仍非原子，存在ABA、跨页及最后复核后窗口，不是CAS/固定Git提交/原子撤权。没有整体deadline/取消/并发速率/生产容量保证。退出/身份切换/失败清旧私有结果；409不是空集，不自动放宽条件，用户重新读取核对。新开关关闭停新条件，旧基础filter继续可用；未改实际.env、旧服务或业务库。

[实际回执](evidence/2026-11-14-project-metadata-filters.md)保留原生和真实OAuth、13新增/122专项/1349完整服务、类型构建及旧filter/board/放置兼容。真实OAuth中原生标签修改同时改变updatedAt，所以不冒称该OAuth单独证明“同时间戳元数据变化”；该边界由专项同时间戳夹具验证。仅本地提交，不push/合main/部署/生产启用。

新增1限定能力，累计60；多值/布尔逻辑条件、元数据友好投影/自定义字段/保存视图、迭代/路线图/自动化/跨仓/批量/Project与列删除、新UI/非作者/容量/生产及其它F域/全B仍缺。不用这三个过滤条件冒称完整高级Projects或全B结项。
