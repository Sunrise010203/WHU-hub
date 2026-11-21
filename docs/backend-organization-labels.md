# 组织共享标签定义治理与仓库完整目录（R02.1）

本地 B/API，NOT_DEPLOYED；不是完整 R02.1/F08、A/C UI 或生产签收。学校统一登录排除。不添加数据库、标签真相源、OAuth scope 或新开关。

## 仓库 reader 目录

`GET /api/portal/v1/repos/:id/labels/catalog` 沿用默认关闭的 `WEB_ISSUE_ADVANCED_LABELS_ENABLED`（依赖 `WEB_ISSUE_LABELS_ENABLED`）。当前 repo reader，包括组织外部协作者，可读取原生 0024 证明的本仓库及所属组织共享定义；不要求组织可见性或 repo write，不查询组织 API，不借 owner 凭据。归档仓库仍可读，Issue 单元关闭则 422。

返回 `RepositoryLabelCatalogSnapshot`（`shared/issue-advanced-labels.ts`）：仓库/owner ID、owner 类型、带 `source:{kind,id}` 的完整 `items`、`complete:true`、绑定 actor/token/精确 grant/仓库及全部目录的 revision、`nonAtomic:true`。双轮完整有界分页直至实际空页，cap 200；来源/页/总数/UTF-8/授权异常整体拒绝，无部分结果。旧 `/labels` 仍仅返回仓库定义，不扩大旧管理权限。

## 组织 owner 治理

沿用默认关闭的 `WEB_ORGANIZATION_WRITE_ENABLED`，依赖组织只读开关。仅已明确选择的既有管理 profile 使用 `write:organization` 替换 `read:organization`；默认原四 scope 不变，旧 read grant、任意 broad/重复 grant 均不能升级。每次验证当前原生组织 id/login、调用者实际 `is_owner:true`、相同身份/token/精确 grant；普通成员、repo writer/admin 不能代替组织 owner。

根 `/api/portal/v1/orgs/:org/labels`：

| 方法/后缀 | 输入 | 结果 |
|---|---|---|
| GET `/management` | 无 | 完整组织定义目录、revision |
| POST `/management` | 完整定义、`confirm:true,nonAtomic:true` | 201 定义快照 |
| GET `/:labelId/management` | 无 | 定义快照 |
| PATCH `/:labelId/management` | 完整定义、`expectedRevision`、两个确认 | 定义快照 |
| POST `/:labelId/management/delete` | `expectedRevision,confirm:true,nonAtomic:true,confirmDetach:true` | `{id,deleted:true,nonAtomic:true}` |

完整定义必须显式包含 `name,color,description,exclusive,archived`；颜色六位 hex，name 非空、原始 UTF-8 ≤50 字节，description 必填可空、≤200 字节。名称 trim；描述保留原文并允许 CR/LF/tab，拒绝其余 C0/C1 和无效 Unicode。治理读取同样允许合法多行描述。快照类型见 `shared/organization-labels.ts`，含 org id/login、完整 label、revision、`deletionDetachesAll:true,nonAtomic:true`。revision 绑定全部定义与 actor/token/grant/组织，不返回凭据。

原生 0025 在组织创建时真正采用已有 `is_archived` 字段；组织目录认证 GET 的 `X-Gitea-Organization-Label-Create: flags-v1` 是创建能力证明。无证明 422、零写入；不使用创建后补 PATCH 冒充单次完整创建。无 schema/迁移/新 API 路径。

## 边界

- GET/HEAD 禁正文、全部禁 query、16 KiB 写入上限、登录/CSRF/Origin/维护门禁、private/no-store 沿用全局机制；Demo 明确拒绝模拟。
- 编辑/删除先双轮完整定义及当前 owner 校验；过期定义或组织身份变化 409，非 owner 403，外组织/隐藏定义 404。完整目录实际 EOF/cap 200，不截断；不保证最后预检后的容量不被并发改变。
- **没有原生 CAS 或跨库原子授权**。POST/PATCH/DELETE 各一次；写后完整返回值、回读、当前 owner/grant 和 ID-only 审计均需成功。删除只接受固定认证 GET 的实际 404；隐藏 403 不是缺失证明。
- 派发后任何错误、失权、假成功、回读或审计失败均 503 `ORGANIZATION_LABEL_WRITE_UNCERTAIN`。可能已改变多个仓库，不能重试、补写、恢复定义或绑定；只读核对原组织/编号后重新决策。
- 删除共享定义会解除本组织所有仓库的 Issue/PR 绑定，包括确认后新增者；不列举原子总数，不保证可恢复，不修改无关本地定义、正文或 Git refs。改变互斥定义不追溯整理旧绑定。
- **后续高级绑定已补齐多行标签描述消费**，保全原文而非截断/归一化，治理链现在直接以多行定义跨两仓绑定。早期治理联验中的拒绝失败与单行夹具保留为历史。此前“显式模板元数据也拒绝多行标签”的结论过宽：模板labelRows及完整目录原本已支持，新两格式回归在修复前已通过，未修改模板产品代码。负责人/里程碑及原F08逐项审计继续，R02.1 不因此结项。

实现、失败、最终真实 OAuth 与指纹索引只认 [R02 唯一摘要](evidence/2026-11-20-r02.md)。本批不 push、合 main、替换既有 binary/实例、部署、启用生产或修改 A 前端。
