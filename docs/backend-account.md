# 账户后端交接：首批（2026-11-10）

这是全量 B 任务的**账户子集**，不是 F01 或全 B 完成声明。实现不包含学校统一登录，不更改现有页面或真实部署。执行范围和剩余职责见 [全量台账](plans/2026-11-10-b-full-completion.md)。

## 开关与权限

```dotenv
WEB_ACCOUNT_ENABLED=false
WEB_ACCOUNT_WRITE_ENABLED=false
```

两个开关严格接受 `true/false`，默认关闭，写入依赖读取。仅 Gitea 模式开放；Demo 登录后返回 `422 UNSUPPORTED_ACCOUNT`，不模拟账户修改。关闭返回 `503 ACCOUNT_DISABLED`。没有修改真实 `.env` 或本地 4484 服务。

沿用精确 OAuth profile：`write:user write:repository write:issue read:organization`；已有组织/通知 profile 的受支持变体也可用。不申请额外 scope，不接收客户端 token/password，不允许指定其他账号。不支持的宽 grant、缺失或重复授权返回 `403 ACCOUNT_REAUTH_REQUIRED`。所有请求重新验证当前人和门户会话；响应 `Cache-Control: no-store, private`、`Vary: Cookie`。

下文路径均省略 `/api/portal/v1/account`。写请求需同源 `Origin`、`X-CSRF-Token` 和 `confirm:true`；维护模式统一阻止写入。未知 query/body 字段直接拒绝，GET 不允许请求体。资料/会话沿用 16 KiB body 限制，公钥路由为 64 KiB。

## 本人资料

| 接口 | 请求 / 返回 |
| --- | --- |
| `GET /profile` | `AccountProfile`，含 `revision` |
| `PATCH /profile` | `{expectedRevision,changes,confirm:true}` → 更新后 `AccountProfile` |

仅允许 `fullName`、`description`、`location`、`website`、`hideEmail`、`hideActivity`。`changes` 至少一个字段，名称/位置至多100字符、简介1024、网站255；网站写入仅 HTTP(S)、无 URL 凭据。**不支持**登录名、邮箱、密码、管理员权限、语言/主题设置。读返回原生既有网站值，前端仍须执行安全链接渲染。

```json
{"expectedRevision":"GET 返回的64位hash","changes":{"fullName":"新显示名","hideActivity":true},"confirm":true}
```

`revision` 是六字段规范投影的 SHA-256，**仅预检，不是 Gitea CAS/事务**。旧 revision 返回 `409 ACCOUNT_CONFLICT`，不派发 PATCH。派发一次后读回目标字段；任何晚到身份变化、错误、超时、读回差异或审计失败均为 `503 WRITE_OUTCOME_UNKNOWN`。不自动重发或回滚。原生并发修改发生在检查窗口时不能承诺零覆盖。

## 本人公钥

| 接口 | 请求 / 返回 |
| --- | --- |
| `GET /keys/ssh\|gpg?page=1` | `{items:AccountKey[],page,hasMore}`，固定20；最多 page10000 |
| `POST /keys/ssh` | `{title,publicKey,access:"account",confirm:true}` → `201 AccountKey` |
| `POST /keys/gpg` | `{publicKey,confirm:true}` → `201 AccountKey` |
| `DELETE /keys/ssh\|gpg/:id` | `{expectedRevision,confirm:true}` → `{removed:true}` |

`AccountKey`：`{id,kind,title,publicKey,revision,sshFingerprint?,keyId?}`。SSH 返回规范公钥及完整 SHA-256 指纹（不含注释）；GPG 只返回 key ID，`title/publicKey` 为空，**key ID 不冒充完整指纹**，revision 仍包括原生 public-key 内容观察的 hash。创建 GPG 时从输入 v4 主公钥指纹计算 ID，并与原生创建/本人列表对照。

- SSH 接受普通 Ed25519/RSA/ECDSA 公钥；title 1–100字符、无换行，key至多16 KiB。拒绝私钥、authorized_keys 选项、未知参数、证书或 SK key 等本批未覆盖格式。
- **个人 SSH key 不等同仓库 deploy key**。原生实测忽略 `read_only:true`，因此仅接受明确 `access:"account"`；它继承账号可用 Git 权限，不提供逐仓库/只读承诺。`read_only` 或 `access:"read-only"` 直接拒绝。
- GPG 仅接收至多48 KiB的 v4 public-key armor，检查包边界并拒绝秘密主/子钥包；本批不支持 v5/v6、分段/不定长包及私钥。密码学有效性/邮箱及签名关系由原生进一步验证；不接收私钥或签名伪造凭据。
- 删除前从**当前用户自己的列表**查找 ID，再检查 revision，不能使用公开 `GET key/:id` 当所有权证明。至多查100页；超出返回 `422 ACCOUNT_KEY_LIMIT`，不猜测所有权。不属于本人返回404。原生 GPG 他人 DELETE 可能返回无效果的204，门户会提前拒绝而非当作成功。
- 创建/删除派发后均读回本人集合核对，错误为 `WRITE_OUTCOME_UNKNOWN`，不自动重试或清理。创建未知时读取原集合并比对原公钥指纹/ID，**不要换标题重发**；删除未知时核对原 ID（不是重新 POST）。分页不是稳定快照，列表中暂时找不到不能推出原生未写入。

## 本人门户会话

| 接口 | 请求 / 返回 |
| --- | --- |
| `GET /sessions?page=1` | `{items:AccountSession[],page,hasMore}`，固定20 |
| `DELETE /sessions/:id` | `{confirm:true}` → `{revoked,currentRevoked}` |
| `POST /sessions/revoke-others` | `{confirm:true}` → `{revoked,currentRevoked:false}` |

`AccountSession` 只有 `{id,createdAt,expiresAt,current}`，时间为 ISO 格式；管理 ID 是独立随机32字符 base64url，**不是认证 cookie**，不返回 cookie、CSRF、OAuth token、IP或 UA。排序为创建时间降序、管理 ID 打破同时间平局；不保证当前会话在第一页。只列本人未过期的门户会话；他人/不存在的有效 ID 返回404。

可撤销当前会话；200 后前端应立即清除私有状态并重新读 `/api/portal/v1/me`，旧 cookie 已不可用。撤销其他会话按请求执行时的本人会话集合操作，不影响其他账号。没有要求用户先逐一列完所有分页。

会话仍使用现有**单进程 Map**、固定8小时寿命；重启清空。不具备持久化、多实例或原生 Gitea/学校会话撤销能力。原生仍已登录时可重新走 OAuth 生成新门户会话；本功能不是注销原生或吊销 OAuth grant。并发 `requireUser` 在上游身份返回后再次证明原会话存在、未过期且身份未变化，撤销不会被晚到身份读复活。已经派发的上游写入无法撤回，只返回结果待核对；既有其他业务仍按自己的最终授权边界执行，不承诺全局取消所有外部 I/O。

## 审计、前端和运行交接

审计沿用安全库 `repo=0`：`account.profile.updated`、`account.key.added/removed` 及 `.uncertain`、`account.sessions.revoked`。仅记actor、字段名、key类型/ID或会话数量，不记录资料文本、公钥内容、令牌或认证 cookie。读取无副作用。

A：本批没有新增页面；需按共享 `shared/account.ts` 接入、独立确认写入，401/撤销清除私有缓存，503未知结果锁住原操作并提供只读核对。不扩充现有四项 `/write-capabilities` 的语义来伪称账户可用，按部署开关/账户端点状态处理。

C：开启前复核原生版本/精确 OAuth scope、HTTPS/cookie、安全库备份和单实例限制；不得复制隔离数据库到真实服务。提供持久化/多实例会话与原生 MFA/PAT 授权路径前，相关子项保持缺口。

## 未完成子项与证据

- 真实 OAuth 下 PAT 列表和创建均401：不能收集用户密码、用 admin token 或扩大 sudo scope 绕过。本批不提供 PAT 管理。
- 当前原生 Swagger 未暴露 MFA/原生会话 REST 管理；不据此声称产品不存在 MFA，只表明本批没有可验证的安全适配路径。门户会话治理不替代这两项。
- 学校统一登录及学校生命周期按用户要求暂缓；其他 F01/全 B 缺口继续保留在全量台账。
- [首批验证记录](evidence/2026-11-10-b-account.md) 区分模拟故障、原生 scoped PAT 门禁、真实 OAuth 联调及已有页面回归，不代签 A/C 或生产验收。
