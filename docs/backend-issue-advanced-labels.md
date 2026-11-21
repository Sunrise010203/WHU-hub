# 完整仓库标签及显式互斥绑定（R02.1）

仅B后端/API，本地验证，不是R02.1/F08全量、A/C UI或生产签收。旧普通标签接口保持原样；新入口独立默认关闭：`WEB_ISSUE_ADVANCED_LABELS_ENABLED=false`，开启需`WEB_ISSUE_LABELS_ENABLED=true`。不要求开启旧lifecycle，不扩大原四OAuth scope，不增加本地标签真相源。

## 接口

根 `/api/portal/v1/repos/:id`，全部需登录、当前write、明确非归档且Issue单元开启；包括管理读取/预览，不向read成员暴露管理快照。所有响应private/no-store，查询必须为空，GET/HEAD禁止正文，写受CSRF/Origin/维护门禁及16KiB限制。

| 方法/路径 | 输入 | 成功 |
|---|---|---|
| POST `/labels/management` | `{name,color,description,exclusive,archived,confirm:true,nonAtomic:true}` | 201定义快照 |
| GET `/labels/:labelId/management` | 无 | 定义快照 |
| PATCH `/labels/:labelId/management` | 完整创建字段加`expectedRevision` | 定义快照 |
| POST `/labels/:labelId/management/delete` | `{expectedRevision,confirm:true,nonAtomic:true,confirmDetach:true}` | `{id,deleted:true,nonAtomic:true}` |
| POST `/issues/:number/labels/preview` | `{labelId,operation:'add'|'remove'}` | `IssueLabelChangePreview` |
| POST `/issues/:number/labels/apply` | 预览输入加`expectedRevision,confirm:true,nonAtomic:true` | `{labels,nonAtomic:true}` |

共享请求/预览类型见`shared/issue-advanced-labels.ts`，定义快照沿用`RepositoryLabelSnapshot`：`{label,revision,nonAtomic:true,deletionDetachesAll:true}`。revision绑定actor、实际凭据/精确支持grant、仓库身份/可见性/状态与完整定义，不能跨操作者、凭据、仓库更名/迁移重放；不包含凭据原文。绑定preview另含普通Issue的实际ID/编号、目标定义、完整当前绑定和操作，返回`label,labels,operation,removedLabelIds,resultingLabelIds,revision,nonAtomic:true`。

创建/编辑全量显式`exclusive/archived`；原生PATCH省略is_archived会解归档，新入口始终发送该字段。name非空trim≤50原始UTF8字节，description必填、可空、原始UTF8≤200字节，保留首尾空白与CR/LF/tab；名称保持单行，其余C0/C1及无效Unicode仍拒绝。color为六位hex，输出小写。名称允许`/`、`::`，不假设名称唯一。定义编辑不重写现有绑定、不追溯消除历史互斥冲突；删除定义解除全部Issue/PR绑定，包括确认后新增的绑定，不能恢复或列举原子总数。

## 绑定语义与失败

- scope严格沿原生：只有`exclusive=true`且名称最后一个`/`两侧均非空才取前缀；大小写精确、`::`无特殊语义、层级scope不相等。新增互斥标签时预览列出原生会移除的同scope标签；一次原生单项POST完成，不使用全量PUT覆盖其它绑定。
- 已存在目标的add不执行互斥清理，按原生no-op；remove缺失目标也是no-op。归档标签可明确移除，新增一律422，需先明确解归档。不自动解归档或删除其它定义。
- 完整绑定最多200，按替换后的数量判断新增容量；现有集合超过200整体413、不截断。上游4MiB字节限制不变。外仓/组织共享定义不能凭仓库列表ID绕过仓库详情归属证明；组织定义治理仍待组织范围审计。Issue路径的PR别名404。
- 双次完整预览/定义revision及最终授权不一致409 `ADVANCED_LABEL_CONTEXT_CHANGED`；单元关闭422，缺失/畸形单元502，归档409，write不足403，被隐藏/撤权404。未知/不安全输入400，超容量413。
- **没有原生CAS**，最后预检后的并发定义/绑定/权限变化仍可能发生；必须显式接受nonAtomic。新增后核对响应及重新读取的完整标签（不仅ID），删除后核对实际404且独立证明仍有授权，隐藏403不能证明已删除；绑定写后再核对普通Issue身份及当前权限。
- 一旦派发，所有状态/网络/解析/回读/撤权/单元关闭/审计失败均503 `ADVANCED_LABEL_WRITE_UNCERTAIN`，即使原生已应用也不重试/补偿。调用方只读核对原仓库/编号后重新决策，不自动重放旧确认。审计仅ID/操作及移除IDs，不存名称/描述/凭据。

## 验证与未完成项

路由/身份/审计/容量专项及真实OAuth结果见[R02唯一摘要](evidence/2026-11-20-r02.md)。验收使用独立原生候选，不改原生源码/binary或既有实例；没有新UI、部署或生产开关。

尚不能因此签收完整R02.1：显式模板元数据仍沿旧普通标签约束，负责人/里程碑完整原要求及其余消费端仍需逐项核验。R02.2关系/子任务/批量和R02.3–.4独立保留，不用增加标签端点/测试数计算完成度。

## 2026-11-21 组织共享标签来源（本地候选，待真实链验收）

- 高级Issue绑定先走原仓库定义GET；仅404时读取原生0024的仓库上下文完整目录。目录属于当前仓库及其明确所属组织，不调用组织目录、不借owner token；外部仓库写作者不需要加入私有组织或扩大scope。
- 目录只读，要求`X-Gitea-Label-Catalog: repo-owner-v1`、精确repository_id/owner_id/owner_type及每项repository_id/organization_id，稳定ID分页直至空页，total一致、无重复且最多200。无版本证明422，404/拒绝仍隐藏为404；未知来源/缺失页/坏字节整单拒绝。
- 组织标签绑定遵循原互斥/归档规则，来源加入确认revision；现有写后unknown、零重试/补偿不变。仓库标签定义管理仍仓库限定，不能修改/删除组织共享定义。组织定义治理尚未签收。

## 2026-11-21 后续治理与 reader 目录

后续 `805edb0` 新增当前 repo reader 的完整来源目录 `GET /labels/catalog`，以及独立组织 owner 定义治理；接口、既有管理 profile、单次创建初始归档证明与跨仓删除影响见[组织标签契约](backend-organization-labels.md)。旧仓库定义管理权限不扩大，默认四 scope 不变。新目录/组织治理接受合法多行描述，**不等于旧高级绑定或模板元数据消费者已接受多行**；该差异明确保留为 R02.1 后续工作。最终验证只认[R02摘要](evidence/2026-11-20-r02.md)，不据本批签收完整 R02.1/F08。

### 后续多行描述一致性与结论纠正

高级仓库定义及Issue增删绑定现与目录/组织定义一致接受合法多行描述，并保全首尾空白、CR/LF/tab原文；不把换行归一化，完整描述变化仍使旧确认失效，写后变化仍503未知。旧受限普通标签写接口不变。**上段对模板元数据的缺口推断过宽**：其labelRows及目录解析在修复前已允许合法多行标签描述，新两格式正反回归在RED阶段已通过；本轮无需修改模板产品代码。旧冻结摘要/失败保留，当前覆盖与限制以[R02唯一摘要](evidence/2026-11-20-r02.md)为准。
