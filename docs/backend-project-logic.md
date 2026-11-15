# Projects跨字段布尔组合与排除筛选

> 2026-11-15后续：[个人/仓库共享保存查询定义](backend-project-saved-views.md)独立默认关闭，复用本契约where语义；不改变本批布尔筛选历史验收和限制。

F09增量：在[元数据行视图](backend-project-view.md)上支持字段之间的AND/OR/NOT，包括排除任意子树。没有文本DSL、eval、正则、索引/表/新UI、scope或原生写；固定完整看板仍是唯一数据来源。不是保存视图/自定义字段或完整Projects交付。

## 开关和输入

`WEB_PROJECTS_VIEW_LOGIC_ENABLED=false`，严格true/false；开启要求`WEB_PROJECTS_VIEW_ENABLED=true`，后者仍要求read。不开旧filter/metadata目录或任何写。默认关闭时view中的where为未知query而400，省略where的旧响应字段集合不变。

路径仍`GET/HEAD /api/portal/v1/repos/:id/projects/:projectId/view`，新增可选query **where=JSON**（必须URL编码）；不接受body、数组或重复where键。原普通read/精确支持grant（原四scope足够）、归档/closed可读、Demo422/未登录401、private no-store、HEAD完整读取核验等边界不变。

表达式只有下列形状，字段区分大小写，拒绝额外或重复JSON对象键（含转义后相同的键）。

| 形状 | 语义 |
|---|---|
| `{ "all": [表达式,...] }` | 子项全部成立（AND） |
| `{ "any": [表达式,...] }` | 任一子项成立（OR） |
| `{ "not": 表达式 }` | 否定完整子树（NOT）；可嵌套、否定复合式或none |
| `{ "field":"labels\|assignees\|milestone", "op":"any\|all", "ids":[7,8] }` | 当前元数据ID集合任一/全部匹配。ids为1..10个不同正安全整数，回显升序；单里程碑all多个不同ID自然不成立 |
| `{ "field":"labels\|assignees\|milestone", "op":"none" }` | 实际空集合/null；不得附带ids |
| `{ "field":"kind", "value":"issue\|pull" }` | 卡片类型精确匹配，无all伪叶 |
| `{ "field":"state", "value":"open\|closed" }` | 当前状态精确匹配 |
| `{ "field":"columnId", "value":5 }` | 当前放置列ID相等，未知ID自然不匹配，不查询存在性 |
| `{ "field":"title", "value":" task " }` | trim后非空、≤256 UTF8字节、无控制符的标题大小写不敏感字面子串；不执行代码、正则或URL |

表中的`|`表示选项，不是实际字段值。all/any必须1..10子项，不接受空组的隐含真假。根深度1、最多6层、整棵树最多50节点；原始where最多4096 UTF8字节（包括JSON空白），JSON必须完整且严格UTF8。超限/损坏Unicode/非法JSON或schema均400、读取任何看板资源前拒绝。HTTP服务器自身URL/头部限额仍独立适用，不承诺所有最大4096字节JSON经任意编码后均能穿过任意代理。

例：标签7或未分派的人物任务中排除关闭项：

```json
{"all":[{"any":[{"field":"labels","op":"any","ids":[7]},{"field":"assignees","op":"none"}]},{"not":{"field":"state","value":"closed"}}]}
```

where与已有kind/state/q/columnId、多值组条件**全部AND**。filters.where回显规范AST，不回显原JSON空白；数组子项顺序保留。先筛选再按原sort全局展示排序，不改变原生列/卡片顺序。coverage仍完整placed-cards总数与最终匹配数；不是完整未分配成员账本。

## 安全与容量

表达式只是显示条件，绝不是授权依据。沿完整list/当前Issue别名/双轮观察，全部友好元数据先校验且跨卡一致，再求值；短路求值不能藏掉未命中卡片的畸形字段、并发变化、超预算或关闭单元。固定派发及独立刷新actor/token/精确grant、所有观察到的Issue/PR与Projects单元、当前仓库和会话最终复核；zero-match和HEAD同样昂贵。错误整请求失败，无私有部分行。

20列、总100卡、分页20实际空页、标签200/负责人50及字段限制保持；**完整未筛投影和最终JSON均≤256KiB，预算含规范AST**。保守最多448固定GET另频繁身份/仓库复核；22卡夹具新旧view均66固定GET，无where委托/额外个人资料目录/产品原生写。底层adapter4MiB限制、非原子/ABA/无CAS/无整体deadline/无生产容量与并发签收不变。

原生/fixture写与旧回归写另计。A需表达式构造/解释与安全纯文本显示、排除与空集合语义及覆盖提示；C需独立请求放大/并发/生产和非作者评审，不能因作者测试通过自动开启。新UI/自定义字段/保存视图/未分配成员、删除/卡片排序NO_GO/批量/跨仓/迭代/路线图/自动化、CRLF模板语义及其它F域仍缺，学校SSO排除。

[回执](evidence/2026-11-14-project-logic.md)保留原始失败、类型诊断和真实联调。仅本地提交，不push/合main/部署/生产启用；累计计一个限定业务，不按运算符/叶字段另计，也不声称完整F09/全B完成。
