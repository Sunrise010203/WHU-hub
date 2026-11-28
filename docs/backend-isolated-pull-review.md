# 原生 v2 隔离审核门户接口

**本地验收：** R01.2 VERIFIED / NOT_DEPLOYED。首次冻结为两实例各8组真实OAuth、125相关/3274服务及旧完整30组；2026-11-19补齐门户context初始化后，35定向/3297服务、类型/构建、当前候选真实v2 OAuth八组和完整贡献30组再次通过，客户端不再依赖native fixture提供PR ID。证据与失败记录以[R01唯一摘要](evidence/2026-11-17-r01.md)为准。

独立本地候选功能，`WEB_ISOLATED_PULL_REVIEWS_ENABLED` 默认关闭，只接受严格的 `true` / `false`。不替换现有实例、不授权生产启用，不修改 A 前端。旧 `/reviews` 与 `/fork-reviews` 集合提交仍为 **NO_GO**；旧读写开关不能开启新入口。

## 请求与确认

当前用户登录、原有 OAuth 授权、CSRF、同源与维护守卫均适用，不新增 scope，不用 owner 凭据代办。原生必须明确返回 `isolated-review-v2`，不回退到 v1 或旧集合提交。

1. `GET /api/portal/v1/repos/:id/pulls/:number/isolated-review/context`：只读初始化，返回原生 `pullRequestId`、`baseRepoId`、`headRepoId`、`baseBranch`、`headBranch`、`baseSha`、`headSha`、`number`、`capability:"isolated-review-v2"`、`nonAtomic:true`。
2. 使用初始化字段与此次明确输入 `POST /api/portal/v1/repos/:id/pulls/:number/isolated-review/preview`。
3. 读取预览 `revision`，明确确认后 `POST /api/portal/v1/repos/:id/pulls/:number/isolated-review`。

三个入口都不接受查询参数。context 受相同独立开关/会话/当前父链读权限保护，返回前再次核对 PR 和权限；维护期可读但不能预览/提交。不返回原生 PR 正文、URL、token 或草稿，不能据此绕过提交时校验；关闭/已合并/归档 PR 不提供 v2 写入初始化。该入口不依赖线程开关或新原生线程能力。预览完整载荷（每个字段都必填）：

```json
{
  "pullRequestId": 77,
  "headRepoId": 20,
  "baseBranch": "main",
  "headBranch": "topic",
  "baseSha": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
  "headSha": "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
  "event": "COMMENT",
  "body": "此次明确提交的审核正文",
  "comments": [
    { "path": "file.txt", "body": "此次明确提交的单行评论", "oldPosition": 0, "newPosition": 2 }
  ]
}
```

`pullRequestId` 从门户 context 获取，等于原生 PR 的 `id`，不是 PR number 或 Issue ID；客户端不需要原生凭据或夹具旁路。`:id` 是目标仓库 ID。事件仅 `COMMENT` / `APPROVED` / `REQUEST_CHANGES`；本人不能批准或拒绝自己的 PR。审核官方资格由原生判定，读成员的非官方审核不冒充保护批准。

分支和完整 40 位 SHA 均需精确选择；同 SHA 改目标分支也必须重新预览。正文/每条评论各最多 64KiB UTF-8，最多 100 条单行评论，HTTP 总上限 8MiB。路径不能越界或含无效 UTF-8；每行恰有一侧为正整数，另一侧为 0。`COMMENT` 至少有非空正文或一条评论。空集合为 `[]`，不能传 draft ID、隐式 publish 或额外字段。

提交载荷为同一预览载荷加：

```json
{
  "expectedRevision": "预览返回的64位小写十六进制revision",
  "confirm": true,
  "nonAtomic": true
}
```

预览成功为 200；明确提交成功为 201，仅返回 review ID、PR/仓库 ID、head SHA、事件、行数和 `commitBound/nonAtomic` 等元数据，不返回审核正文、行内容或原生 URL。响应均禁止缓存。

## 授权与结果边界

- 支持同仓及真实可读的直接/间接 Fork 父链、组织/共享来源；不是只认个人作者所有的来源。完整父链每个仓库均须当前可读，目标与来源均不得归档/为空。
- revision 绑定 actor、token、完整 grant、代码服务 origin、仓库身份/父链/权限、原生 PR ID/作者、双分支/SHA 与此次内容。变化后拒绝，不能跨用户复用 revision。
- 原生 POST 只派发一次。按返回的新 ID 核对审核与此次行集合，重复行按多重集核对；不列举、读取、复用、发布或删除旧 PENDING。
- **派发后任何错误均返回 503 `ISOLATED_REVIEW_OUTCOME_UNKNOWN`**，包括上游拒绝、丢失响应、畸形回读、撤权或审计失败。它不等于“未提交”。只能在仍有权限时只读核对同一 PR；不得自动重发、删除补偿或发布草稿。
- 审计仅记录 ID、SHA、事件、行数与 revision，不记正文/行内容/token。没有持久幂等承诺，不保证 Git/DB 原子性或所有 ABA/跨通道并发。

本接口是独立提交与单行集合，不是完整线程、多行范围、suggestion 应用或 PR 草稿/正式转换；R01.3 / R01.4 / R01.6 的未完要求不由此替代。实际验证结果与限制统一见 [R01 摘要](evidence/2026-11-17-r01.md)。
