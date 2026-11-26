# 账户后端交接：首批（2026-11-10）

这是全量 B 任务的**账户子集**，不是 F01 或全 B 完成声明。实现不包含学校统一登录，不更改现有页面或真实部署。执行范围和剩余职责见 [全量台账](plans/2026-11-10-b-full-completion.md)。

## 开关与权限

```dotenv
WEB_ACCOUNT_ENABLED=false
WEB_ACCOUNT_WRITE_ENABLED=false
WEB_ACCOUNT_SHARED_SESSIONS_ENABLED=false
# 共享模式必须另配显式绝对私有路径；默认不创建此文件。
# PORTAL_SESSION_DB_PATH=<absolute-private-path>/portal-sessions.sqlite
```

账户读写两个开关严格接受 `true/false`，默认关闭，写入依赖读取。仅 Gitea 模式开放；Demo 登录后返回 `422 UNSUPPORTED_ACCOUNT`，不模拟账户修改。关闭返回 `503 ACCOUNT_DISABLED`。没有修改真实 `.env` 或本地 4484 服务。

2026-11-25共享模式候选：第三个开关同样严格且默认关闭，启用要求Gitea和独立私有持久SQLite文件；账户CRUD开关不控制已启用的认证撤销检查。下述新增接线不表示R04.1完整联验或生产启用已完成。

沿用精确 OAuth profile：`write:user write:repository write:issue read:organization`；已有组织/通知 profile 的受支持变体也可用。不申请额外 scope，不接收客户端 token/password，不允许指定其他账号。不支持的宽 grant、缺失或重复授权返回 `403 ACCOUNT_REAUTH_REQUIRED`。所有请求重新验证当前人和门户会话；响应 `Cache-Control: no-store, private`、`Vary: Cookie`。

下文路径均省略 `/api/portal/v1/account`。写请求需同源 `Origin`、`X-CSRF-Token` 和 `confirm:true`；维护模式统一阻止写入。未知 query/body 字段直接拒绝，GET 不允许请求体。资料/会话沿用 16 KiB body 限制，公钥路由为 64 KiB。

## 原生安全自助入口

`GET /security` 返回 `AccountSecurity`：当前门户 `account:{id,login}`、`authentication:"native-session"` 与服务端固定的 `native:{applicationsUrl,securityUrl,sessionsUrl}`，分别指向已配置 Gitea origin 的 `/user/settings/applications`、`/user/settings/security`、`/user/settings/security/sessions`。

沿用账户读开关、本人当前鉴权、精确管理 grant 与 private/no-store；不依赖账户写开关，维护模式可读，Demo拒绝。拒绝全部 query 和 GET body，不接收 userId、URL、returnTo、token，也不访问这些设置 URL、代理敏感表单或执行 GET 写入。返回只含当前门户 ID/login 与固定入口，不含凭据或原生登录状态。

**A交接：** `native-session` 表示跳转后需要独立原生认证，不证明原生已登录、原生会话功能已启用或两端账号相同。必须提示用户到原生核对账号；固定入口可见不算 PAT/MFA/WebAuthn 仪式完成。页面接入和此提示尚待 A 独立确认，不由本后端/API检查点代签。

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

2026-11-26原生0046本地候选修复本人 GPG 验证：原生 `/api/v1/user/gpg_key_verify` 对他人/不存在/已删除 key 返回404并立即结束，验证错误后不再追加 key 元数据；成功后的读取也限定当前 owner，并处理空集合。真实有效签名200/无效422/他人及删除后404与重启已验证。这是原生所有权签名协议，不是门户接收签名/私钥的新接口，也不等于 SSH Git transport 或 PGP 密钥数学撤销；见[A1证据](evidence/2026-11-26-r04-account-current.md)。

## 本人门户会话

| 接口 | 请求 / 返回 |
| --- | --- |
| `GET /sessions?page=1` | `{items:AccountSession[],page,hasMore}`，固定20 |
| `GET /sessions/:id` | 仅共享模式：`AccountSessionState`，本人active/revoked/expired只读核对 |
| `DELETE /sessions/:id` | `{confirm:true}` → `{revoked,currentRevoked}` |
| `POST /sessions/revoke-others` | `{confirm:true}` → `{revoked,currentRevoked:false}` |

`AccountSession` 只有 `{id,createdAt,expiresAt,current}`，时间为 ISO 格式；管理 ID 是独立随机32字符 base64url，**不是认证 cookie**，不返回 cookie、CSRF、OAuth token、IP或 UA。排序为创建时间降序、管理 ID 打破同时间平局；不保证当前会话在第一页。只列本人未过期的门户会话；他人/不存在的有效 ID 返回404。

可撤销当前会话；200 后前端应立即清除私有状态并重新读 `/api/portal/v1/me`，旧 cookie 已不可用。撤销其他会话按请求执行时的本人会话集合操作，不影响其他账号。没有要求用户先逐一列完所有分页。

默认关闭共享模式时保留现有**单进程Map**语义，固定8小时、重启清空；该模式的新增状态查询返回`503 SHARED_SESSIONS_DISABLED`，不伪造持久终态。共享模式的列表来自持久目录，称“本人未过期且未撤销会话记录”，不证明所属节点在线；排序/旧四字段及固定分页兼容。

共享模式的凭据仍只在各进程Map；SQLite仅存随机管理ID、userId、随机bootId、创建/到期/撤销时间及最小审计。OAuth成功后先登记再发已认证cookie，匿名/PKCE中间态不登记；普通logout或独立登录替换旧身份会终结原行。GET鉴权/重启/目录缺行不收养旧身份、不恢复token，需黏性路由和重新OAuth登录。每次`requireUser`在上游身份检查前后证明Map对象、主体、期限与目录五字段/终态；关账户CRUD不停止此检查。

`AccountSessionState`保留旧四字段，新增`status:active|revoked|expired`及`revokedAt:ISO|null`（撤销优先于到期）；不返回bootId或认证材料。他人/不存在的合法ID统一404。保留终态至少至原到期，没有本批自动清理任务。只读状态仍须另一条有效本人会话；当前已撤销cookie不能凭管理ID重新认证。

共享撤销事务再次核对当前actor，选择全部本人目标（跨boot和分页），同事务写终态与最小审计；重复已终态目标返回`revoked:0`且不新增成功审计。他人/不存在404，无关账号保持。确定提交并证明后才报告成功；当前撤销同时清cookie，前端仍须清私有缓存。目录忙、缺失、文件身份/绑定变化或损坏返回`503 SESSION_DIRECTORY_UNAVAILABLE`，不会退回Map或伪报401；目录恢复后仍有有效本地凭据的会话可继续证明。确定回滚报告失败，不可证明提交/回滚或提交后证明失败返回`503 WRITE_OUTCOME_UNKNOWN`，**禁止自动重试**；仅GET原管理ID核对，无行不能推出未提交。不把该本机SQLite方案称为NFS/跨主机认证存储。

原生仍已登录时可重新走OAuth生成新门户会话；本功能不注销原生、吊销grant、PAT或SSH/GPG。已经派发的上游写入无法撤回，只返回结果待核对；既有其他业务仍按自己的最终授权边界执行，不承诺全局取消所有外部I/O。

## 审计、前端和运行交接

审计沿用安全库 `repo=0`：`account.profile.updated`、`account.key.added/removed` 及 `.uncertain`、`account.sessions.revoked`。仅记actor、字段名、key类型/ID或会话数量，不记录资料文本、公钥内容、令牌或认证 cookie。读取无副作用。

共享会话撤销改以会话DB的`portal_session_events`同事务审计为权威，含actor用户/管理ID、目标管理ID（其它操作使用actor管理ID）、操作、计数和时间；不额外承诺与SecurityStore跨库原子。未启用共享模式时原安全库会话审计不变。

A：本批没有新增页面；需按共享 `shared/account.ts` 接入、独立确认写入，401/撤销清除私有缓存，503未知结果锁住原操作并提供只读核对。不扩充现有四项 `/write-capabilities` 的语义来伪称账户可用，按部署开关/账户端点状态处理。

C：开启前复核原生版本/精确OAuth scope、HTTPS/cookie、安全库备份及实际拓扑。共享文件绑定规范Gitea origin/clientId/版本/store身份和单调enabled；同配置文件关闭flag拒绝启动。路径漏配/旧binary无法由文件自证，首次启用须排空全部旧门户实例。DB及wal/shm/journal不得公开或与其它业务DB重叠；实际Windows ACL、黏性路由、备份恢复及本机多进程拓扑须C独立签收，mode参数不代表ACL。不得复制隔离DB到真实服务；未验证拓扑不启用。2026-11-26最后候选本地B的A1–A11完整证据及A12实际运行/独立签收条件见[逐项矩阵](evidence/2026-11-26-r04-acceptance-matrix.md)；本地出口通过不代表A12或部署通过。

## 首批未完成子项与当前证据

以下前两项描述最初门户适配边界，仍不提供四scope之外的门户PAT/MFA管理。当前R04.1已在原生本人入口验证PAT/TOTP/WebAuthn及新增native会话治理，详见[最后候选矩阵](evidence/2026-11-26-r04-acceptance-matrix.md)；不能再用最初Swagger未暴露接口推断原生业务未实现。A12未独立签收继续保留。

- 真实 OAuth 下 PAT 列表和创建均401：不能收集用户密码、用 admin token 或扩大 sudo scope 绕过。本批不提供 PAT 管理。
- 当前原生 Swagger 未暴露 MFA/原生会话 REST 管理；不据此声称产品不存在 MFA，只表明本批没有可验证的安全适配路径。门户会话治理不替代这两项。
- 学校统一登录及学校生命周期按用户要求暂缓；其他 F01/全 B 缺口继续保留在全量台账。
- [首批验证记录](evidence/2026-11-10-b-account.md) 区分模拟故障、原生 scoped PAT 门禁、真实 OAuth 联调及已有页面回归，不代签 A/C 或生产验收。
