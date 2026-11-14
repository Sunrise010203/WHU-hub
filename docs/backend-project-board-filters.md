# 当前 Project 看板筛选与列内展示排序

> 2026-11-14后续另有独立默认关闭[标签/负责人/里程碑ID与none筛选](backend-project-metadata-filters.md)。复用同一双轮响应、不增固定资源GET；旧board及基础filter未请求新条件时不增加字段/元数据解析，不隐式启新条件。以下初次交付范围与累计数保留历史事实，完整F09/全B仍未完成。

F09的一个限定后端能力，不是完整高级Projects。基于[既有完整有界看板](backend-projects-read.md)在门户计算，不把原生忽略的query当筛选成功；Gitea仍为唯一来源，无新索引/持久层/UI/依赖/权限/产品写。学校SSO排除。

## 开关和请求

`WEB_PROJECTS_FILTER_ENABLED=false`，严格true/false，开启必须同时`WEB_PROJECTS_READ_ENABLED=true`。不启用任何Projects写开关；真实Gitea、当前会话/精确支持grant和仓库read必需，原四scope可用，普通只读成员不需write/admin。归档和closed Project可读；Projects及所有实际卡片所需Issue/PR单元必须当前明确true。Demo422，关闭503。

`GET/HEAD /api/portal/v1/repos/:id/projects/:projectId/filter`，无正文、无传输标记，ID为规范正整数。成功与错误均`no-store, private`；HEAD执行同样完整核验但成功空正文。没有POST/PATCH/DELETE产品入口。旧目录/看板HTTP形状不变、仍拒绝query；打开新开关不会偷偷改变旧数组顺序或开放写入。

可选query仅以下字段；每字段一次，未知字段/重复键/非字符串400。不同条件均为AND。

| 字段 | 语义/缺省 |
|---|---|
| kind | `all`（默认）、`issue`、`pull`；PR来自原生Issue alias，不冒用PR数据库ID |
| state | `all`（默认）、`open`、`closed`；closed包括所有关闭卡片，不区分merged PR |
| q | 卡片**标题**字面子串；去首尾空白后1..256 UTF8字节，禁止无效Unicode/C0/C1控制符。省略不筛标题；显式空值400。双方JS `toLowerCase()`后比较，无locale/重音/Unicode规范化、分词、正则或正文/评论搜索 |
| columnId | 当前看板的原生列ID；省略不筛列。未知列404，不把它当空命中，不接受跨Project列 |
| sort | `native`（默认）、`title-asc`、`title-desc`、`updated-asc`、`updated-desc` |

排序仅在每个列的返回卡片数组中进行，不跨列移动、不改列顺序、原生sorting/default标志或原生卡片顺序。title按原字符串大小写敏感UTF16序比较，不用localeCompare；updated按原生updatedAt可解析时间比较。同key一律按全局卡片id升序破同序，包括降序模式。默认native保持原生顺序，不保证原生顺序本身有稳定排序键。

## 返回和覆盖范围

合成示例：

```json
{
  "project": {"id": 4, "title": "Planning", "description": "Board", "state": "open"},
  "columns": [
    {"id": 5, "title": "Todo", "color": "", "default": true, "sorting": 0,
     "cards": [{"id": 21, "number": 7, "title": "Fix report", "state": "open", "kind": "issue", "updatedAt": "2026-11-14T00:00:00Z"}]},
    {"id": 6, "title": "Done", "color": "", "default": false, "sorting": 1, "cards": []}
  ],
  "complete": true,
  "nonAtomic": true,
  "filters": {"kind": "issue", "state": "open", "q": "report", "columnId": null, "sort": "updated-desc"},
  "coverage": {"scope": "placed-cards", "totalCards": 22, "matchedCards": 1}
}
```

保留**所有原生列**，包括未选列及筛后空列。`filters`为规范化实际条件；`totalCards`为筛选前完整观察的列内卡片总数，`matchedCards`为筛后数。不是独立计数API或原生Project成员总账。零命中仍可有非零total，原生空列集合/空看板可真实200。

`complete`仅表示此次通过旧看板上限/完整性校验的**已被原生列接口列出的卡片**，不包括未分配/未被列接口枚举成员、其它Project、跨仓或全站讨论。不会先截断再筛、按命中数补位、跳过不可用的未命中卡片或返回私有部分结果。返回只沿旧最小Project/列/卡片字段，无正文、用户/邮箱/URL、labels/assignees/milestone或其它元数据。

## 授权、稳定性及运行边界

新路径局部绑定最初实际派发identity及每次独立刷新identity的actor/token/精确支持grant。复用旧MetadataContext仓库身份/路径/可见性/归档快照，并在新路径每次刷新要求Projects明确开启；旧读取helper和写入路径不改。看板仍两轮完整有序观察、逐卡当前alias核验；观察完成后再筛选，返回前额外复核固定/刷新凭据和**原看板全部卡片类型**对应的单元。即使q不命中任何卡片，也不能绕过撤权、坏UTF8、超限、卡片变化或已关闭的讨论单元。

上限沿旧20列/整看板100卡片、每页20且只以空页结束；短页继续、超限413，不截断。固定资源GET沿旧保守上界448/次，另有多次当前身份/仓库核验和新路径守卫；筛选、排序与零命中不会降低这些读取成本，没有新metadata目录读取。该上界是旧逐列100页窗口的保守预算，不是实际平均耗时或容量签收。HEAD同样昂贵，不要自动轮询。

这不是原子权限/跨页数据快照，仍有ABA和最后复核后变化窗口；不是CAS、固定Git提交或实时索引。没有整体deadline/取消/全站并发速率或生产容量保证。启用前C须独立预算；A/C非作者、UI及生产签收仍待完成。

输入400；登录/退出/身份或凭据变化401、缺grant403；当前仓库/原生隐藏403/404整项404；关闭单元422、缺失/畸形单元或回包502、超限413、两轮或当前alias变化409；网络/重定向/上游故障502、429映射503。无自动重试。409不是空命中，不自动删条件/显示旧私有结果，需用户重新读取核对。

A按纯文本或禁原始HTML/自动远端加载的安全渲染展示标题/描述；用户文本不承诺脱敏。退出、换身份、失败清旧看板/条件结果，不能把观察条件当授权证明或跨身份缓存依据。关新开关即可停新入口，不改变旧看板；未操作实际.env或旧服务。

## 证据和未完成范围

[本批回执](evidence/2026-11-14-project-board-filters.md)包含native参数忽略/关闭PR单元仍200、真实双角色四scope/末段撤权/修改观察、专项/完整服务/类型构建及旧Projects兼容验证。新增1限定能力，累计59，不将筛选、排序、测试和提交分别计数。

labels/assignees/milestone等元数据筛选、自定义字段/保存视图、迭代/路线图/自动化、卡片排序写/批量/跨仓/Project及列删除，以及完整F09、其它F域与全B仍缺。375px旧工作台兼容不是新筛选UI验收。仅本地提交，不push/合main/部署/生产启用。
