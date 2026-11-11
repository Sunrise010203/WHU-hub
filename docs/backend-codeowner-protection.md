# CODEOWNERS 受限保护接口（2026-11-11）

本批只交付原生CODEOWNERS审核开关的受限管理，不是完整F07、高级保护编辑器或签名信任链。Gitea28.2是规则和合并执行权威，不自建CODEOWNERS解析器，不通过门户提交review或merge。

## 开关与准入

```dotenv
WEB_CODEOWNER_PROTECTION_ENABLED=false
WEB_CODEOWNER_PROTECTION_WRITE_ENABLED=false
```

严格true/false，默认关闭，写依赖读。未登录401，关闭503 `CODEOWNER_PROTECTION_DISABLED`；Demo422 `UNSUPPORTED_CODEOWNER_PROTECTION`，不伪造成功。读写都需当前仓库admin，沿用登录/精确OAuth grant/CSRF/同源/维护/私有不缓存。无需新增OAuth权限，不能用站点admin/sudo令牌绕过。

仅非Fork、非归档、非空且PR开启的仓库；已有一个且只有一个精确分支规则，不能存在第二条规则（即使看似不重叠）。拒绝通配规则、推送/强推/合并/绕过白名单、管理员绕过、忽略过期审核、受保护/不保护文件模式等不能完整证明的策略组合。既有规则必须禁直接推送/强推，阻止拒绝审核，启用过期批准失效及禁止管理员覆盖；不会自动创建规则、删除规则、放宽门禁或重置其它字段。

规则schema严格验证，未知新字段、缺失/畸形字段、两次列表和精确getter不一致均拒绝。原生列表实测忽略分页，单规则限制同时避免截断/优先级歧义。审批0–6、状态contexts最多20个精确唯一名称；context名称**不等于可信CI发布者绑定**。

## API

前缀 `/api/portal/v1/repos/:id/security/codeowner-protection`。

### GET `?branch=main`

仅接收一个 `branch`，不接受重复/额外query。返回 `shared/advanced-protection.ts` 的 `CodeownerProtection`：

```ts
{
  repoId, branch, head, codeOwnerReviews, requireSignedCommits,
  codeowners: { path: '.gitea/CODEOWNERS', commitSha: head, content },
  safeguards: { approvals, contexts, statusChecks, dismissStaleApprovals: true,
    blockRejectedReviews: true, blockOfficialRequests, blockOutdatedBranch,
    directPush: false, forcePush: false, adminBypass: false },
  revision
}
```

CODEOWNERS只读取该固定路径及完整分支SHA，完整文本不超过64KiB；不接收客户端文件/URL，不支持软链接、二进制、截断或空文本。不解释模式、不声称预先算出有效owner；内容是不可信文本，A须安全渲染。`requireSignedCommits`只显示当前原生值，不提供修改。

### POST

严格六字段，无query：

```json
{"branch":"main","head":"完整40位SHA","codeOwnerReviews":true,"expectedRevision":"GET返回的64位hash","nonAtomic":true,"confirm":true}
```

规范revision包含原生完整规则、head和固定CODEOWNERS文本；context/key重排不制造虚假冲突。请求方需要先GET、展示当前策略和源码、明确确认；旧revision/head或无变化409 `STALE_CODEOWNER_PROTECTION`。畸形400 `INVALID_CODEOWNER_PROTECTION`，非admin403，失权404，不支持规则422，上游形状错误502。

派发前重新读取规则/源码/权限/会话，只发送一次原生PATCH：

```json
{"block_on_codeowner_reviews":true}
```

之后重新核验，只有该字段及原生 `updated_at`可变化，其余保护、head、CODEOWNERS必须保持。成功返回新 `CodeownerProtection`。审计仅事件/repo/actor/head/branch，不存CODEOWNERS正文或凭据。

**这是预检hash，不是原生CAS。** 原生PATCH不能原子比较revision；并发窗口无法排除。派发后拒绝、回执丢失、无效果、其它规则同时变化或最终身份核验失败一律503 `WRITE_OUTCOME_UNKNOWN`，不重发、不补偿回滚。A必须锁定原目标，只读GET核对，不自动再次POST。它不是持久幂等命令日志；页面刷新也不能据此推断写入未执行。

基础保护PUT仍须拒绝advanced规则，避免另一入口覆盖此策略（OAuth实测409）。

## 已验证与未交付

新虚构仓库中：缺owner审核405、非owner批准仍405，确切owner批准后同head普通merge200。新真正OAuth验证admin读/启停、其它策略保留、非admin/CSRF/额外签名字段拒绝、旧版本/多规则拒绝、实际PATCH后丢回执只读核对、撤权/logout阻断。

签名原生观察仅证明无签名head被拒绝；关闭签名要求后同head的正向merge仍405“Please try again later”，原因未证实，**签名策略写入NO_GO**，不重试merge写入掩盖。签名信任链、Git/SSH强制、可信CI发布者、队列/自动合并、多规则治理仍未完成；部分属B后续业务，C负责真实通道/运行安全独立签收，不能全部归为等待C。

作者证据：[本批验证](evidence/2026-11-11-codeowner-protection.md)。
