# 多 Project 实时统一路线图（限定能力）

> 2026-11-15后续：[跨项目原生依赖与计划关键路径](backend-project-planning.md)已接通完整所选成员/直接边界关系与闭合一致计划DAG分析；64专项、新真实OAuth8及受影响旧链通过，见[回执](evidence/2026-11-15-project-planning.md)。独立默认关闭，无新关系库/原生产品写/UI；不是全站递归闭包/可靠依赖写/资源日历或完整F09/全B，原子性及非作者/生产容量仍缺。以下保留原契约和历史时点。

> 2026-11-15后续：[保存统一路线图配置](backend-project-saved-roadmaps.md)已接通个人/共享定义、显式修复/最小归档及真实live apply，独立默认关闭；50专项/真实OAuth8及相关旧链通过，见[回执](evidence/2026-11-15-project-saved-roadmaps.md)。无新UI/原生写/结果缓存，不是完整跨项目规划/F09/全B，依赖关键路径、全局原子/最终观察后窗口及非作者/生产容量签收仍缺。以下保留原契约及历史时点。

## 范围与开关

`WEB_PROJECTS_PORTFOLIO_ENABLED=false` 独立默认关闭；启用依赖 `WEB_PROJECTS_ROADMAP_ENABLED=true`，后者继续依赖 custom fields、完整成员及既有 logic/view/read。各字段类型、混合查询和必填开关照常生效，不能用聚合或零命中降级绕过。仅 Gitea，demo 不伪造数据；学校统一登录排除。

这是服务端只读实时聚合，不是客户端缓存拼图。最多五个明确目标，支持同仓多个 Project 和多个仓库。无全站发现/持久索引、跨项目依赖/关键路径、配置保存、新 UI、新库或新 OAuth scope；不是完整跨项目规划、F09 或全 B 完成。

## HTTP 契约

`POST /api/portal/v1/projects/roadmap/preview`，32KiB 正文上限，拒绝 URL 查询参数。虽然只读，仍要求当前会话、精确的既有受支持授权档、正确 Origin 与 CSRF；本批真实验证原四 scope，不新增授权范围。每仓只需当前普通 read，不要求 write。产品原生请求只有 GET，字段 SQL 不因读取改变。

正文（所有层拒绝未知键，编号必须正安全整数）：

```json
{
  "windowStart": "2028-02-27",
  "windowEnd": "2028-03-05",
  "scale": "week",
  "targets": [
    {
      "repositoryId": 10,
      "projectId": 4,
      "source": {
        "startFieldId": "11111111-1111-4111-8111-111111111111",
        "endFieldId": "22222222-2222-4222-8222-222222222222"
      },
      "query": { "kind": "all", "q": "" }
    }
  ]
}
```

- 目标数 1..5，`repositoryId+projectId` 唯一，保留输入顺序；项目须为目标仓库的原生 repository Project。
- 公共 UTC 左闭右开日期窗口 1..366 天，`scale` 可省略，默认 week；支持 day/week/month，沿[单项目路线图](backend-project-roadmap.md)边界语义。
- 每目标显式映射自己的稳定字段 UUID，不能按同名猜测：两不同活动 date 字段，或只给 `source:{iterationFieldId}`（活动手动/循环迭代字段）。不同目标可以使用不同类型时间源。
- `query` 可省略，仅接受现有 view 查询的字符串键值，复用原生、custom、mixed 条件及排序；强制完整成员。不能 `includeUnassigned:false`，也不能覆盖公共窗口、刻度或 source。
- 同 Issue 属于两个 Project 时分别读取各自 SQL 值并分别计数，不按 Issue ID 合并；PR 仍用 Issue alias ID。未排期、窗口外、裁剪、历史归档期等语义继承单项目链。

成功形状：

```ts
{
  windowStart, windowEnd, scale,
  groups: [{ repository: { id, owner, name }, projectId, roadmap: ProjectRoadmap }],
  coverage: { projects, totalCards, matchedCards },
  complete: true, nonAtomic: true
}
```

`totalCards` 是未筛完整 Project 成员关系次数，同卡跨 Project 各计一次；`matchedCards` 是筛后次数。每组仍有自己的完整覆盖/必填缺失计数、schema/revision、当前值和时间轴。所有组使用公共轴，不把空结果当完整空项目。

## 授权与变化检查

1. 第一张卡片/目录读取前，所有目标先核验当前身份/grant、仓库 read/安全身份、Projects/Issue/PR 三单元和原生 Project 归属。
2. 按相同顺序做两轮完整实时视图读取。每组完整未筛路线图先校验再筛，立即复制完整观察，避免原 view 原地选择修改快照。
3. 比较两轮全部未筛与已筛投影；包括字段 revision、成员、原生元数据/标题和规划值。变化返回 `409 PROJECT_PORTFOLIO_CHANGED`，不返回部分组；子链自己的失败保留原码。
4. 最后逐目标重新核验固定/独立刷新 actor-token-grant、仓库安全身份、三单元及原生 Project 投影。
5. 所有异步原生/授权检查完成后，同步执行所有目标第二轮捕获的本地 SQL revision 证明，中间不 await。即使最后一仓原生检查时首仓字段改变，仍返回 `409 PROJECT_FIELDS_CHANGED`。

`ProjectCustomView` 仅增加第五个可选内部证明回调，原四参数调用不变。闭包捕获私有 scope/revision/固定身份，不返回或持久化凭据、scope 或闭包；聚合器缺失完整观察或证明就拒绝，不能静默跳过。

## 容量与失败

- 最多 100 个完整成员关系次数、完整未筛组合 JSON 256KiB；最后结果也校验，超过返回 `413 PROJECT_PORTFOLIO_LIMIT`。每组原限额继续有效，不截断、不跳过失败项目。
- 零命中不能掩盖完整集合的坏日期、失效字段、公式/元数据错误、必填统计或容量；既有源错误、容量、单元、授权、会话码不改写成成功。
- 结构输入错误 400（沿用元数据/字段/路线图/查询解析器错误码，聚合特定结构为 `INVALID_PROJECT_PORTFOLIO`）；独立开关关闭 503 `PROJECT_PORTFOLIO_DISABLED`；不支持 demo 422；CSRF/Origin 错误 403。

## 明确限制

这不是原生、权限和字段 SQL 的全局事务。两轮观察不能消除原生 ABA、某目标最后一次观察之后的变化窗口或原子撤权；同步证明只覆盖本地字段 revision，不伪称原生卡片也有同步 CAS。

两轮最多五个完整链加逐目标终检，原生 GET 与授权开销明显高于单 Project。无整体 deadline、生产请求/并发容量承诺；单 Project 的固定 GET 数不能当整接口预算。真实隔离小样本、单元容量边界不等于生产或非作者签收；默认仍关闭，需 C 独立签收。全站自动发现、依赖关键路径、保存统一路线图配置及其它 F 域仍属未完成范围。
