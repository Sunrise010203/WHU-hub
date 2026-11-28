# 原生共享文本 CAS 门户（独立本地，默认关闭）

本入口接续原生 0020 的共同标题/正文版本及 0021 的明确能力发现，不复用旧内容接口的 best-effort 语义。`WEB_NATIVE_ISSUE_TEXT_ENABLED=false`，不依赖或自动启用旧 `WEB_DISCUSSION_CONTENT_ENABLED` / `WEB_FORK_PULL_CONTENT_ENABLED`。原四个 OAuth scope 不增加；无迁移、新业务数据库或 A 前端改动。

## 原生前提

认证且当前可读取仓库的客户端通过 `GET /api/v1/repos/{owner}/{repo}/issue-text-capabilities` 获得：

```json
{
  "capability": "issue-text-cas-v1",
  "shared_title_body_revision": true,
  "atomic_text_edit": true,
  "max_content_version": 2147483647,
  "legacy_omitted_version": "request-snapshot-only"
}
```

仅有 `content_version` 或版本号不是支持证明；缺失、错误或不完整能力均拒绝，绝不降级。能力声明不是某个用户的编辑授权。原生旧 API 省略版本仍只有请求快照 CAS，不保护旧客户端此前读取至提交的间隔；本门户必须显式携带读取版本。

## 门户契约

两类路径均支持 `GET` 和 `PATCH`：

- `/api/portal/v1/repos/:id/issues/:number/native-content`
- `/api/portal/v1/repos/:id/pulls/:number/native-content`

GET 返回白名单 `capability/nativeId/contentVersion/discussion/revision/canEdit/nonAtomic`。`nativeId` 为该原生端点的实体 ID（Issue 或 PR），不是跨端点通用 Issue ID。当前有读取权限且完整来源可读取的用户可只读核对；`canEdit=false` 不授予编辑权限。GET 不接受 body/query，不触发恢复或写入。

PATCH 必须提交全部字段：

```json
{
  "expectedRevision": "GET 返回的 64 位十六进制 revision",
  "contentVersion": 4,
  "title": "明确的新标题",
  "body": "明确的新正文",
  "confirm": true,
  "nonAtomic": true
}
```

标题 trim 后非空、输入至多 200 UTF-8 bytes；正文至多 32768 bytes。请求/原生响应严格 UTF-8 与重复 JSON 键检查，拒绝额外输入、版本负数/小数/溢出及已耗尽写版本。原生最后一个可移植版本可成功一次，随后只读，不回绕。title/body 同值编辑也消耗一次证明。

当前作者或目标仓库 writer 才能提交；仅来源 write 不授予目标编辑权。PR 只支持未合并、当前真实命名分支、同库或来源沿完整真实父链到所选目标的场景；目标可为中间 Fork。最多 16 个中间仓库，缺失/循环/异可见性/归档/内部缓存 ref/实际分支缺失拒绝，不能仅删除 direct-fork 检查。逐仓读取权限、精确 actor/token/grant/origin、仓库 incarnation/父节点/权限、真实双分支/SHA 与文本/元数据共同绑定 revision。

两轮读取及 started 审计后的终检通过才单次原生 PATCH，载荷只有 `title/body/content_version`。原生文本事务保护标题、正文、共同版本及相关历史；保存后核对精确 +1、返回/存储文本、实体、元数据、双 refs/完整来源与当前授权，completed 审计后再查。审计仅编号/版本，不含正文、标题或凭据。

## 并发、未知与边界

- 派发前过期证明返回 409，确定无写；当前无编辑权返回 403。实际原生 CAS 防止最终预检后的文本竞争覆盖；不是仅靠两次预读。
- **派发后的任何拒绝、冲突、超时、响应丢失、校验/审计或授权失败均为 503 `outcome: UNKNOWN`**。不会重发、去掉条件或写回补偿。明确保守处理，不把所有原生错误当作确定回滚。
- UNKNOWN 后可 GET 核对当前内容/版本，包括原生重启后及当前只读用户。相同文本与 +1 不能证明是哪次请求写入，因此 GET 不返回 APPLIED、没有自动归因或自动重试；本接口不是持久幂等/操作意图系统。
- `nonAtomic=true` 仍然必需：权限/父链/ref/归档/元数据的预后检查不是与文本同一数据库事务；整个 PATCH 元数据、外部文件与通知、权限撤销、Git/DB 原子性均不在保证内。

原生源码 `fcef0eaf5bc6707f421cda873e148d3ec58a59dd`，候选 `28.2.0+r01-text-contract` 仅独立本地验证，不替换既有实例，静态资源未嵌入 exe。实际验证、失败和指纹只认 [R01 唯一摘要](evidence/2026-11-17-r01.md)。旧内容入口和 stock Gitea 的 NO_GO 保留；最终 R01.6 / R01 的本地B后端/API验收已归档；不是 A/C UI、生产或 B 全量完成，不推送/合 main/部署/生产启用。
