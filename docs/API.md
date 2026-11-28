# 门户 API 与登录约定

契约来源：`shared/contracts.ts`；当前开发地址 `http://127.0.0.1:4181`，浏览器经 `http://127.0.0.1:4180` 同源代理调用。除 `/health`、`/me` 和登录入口外，仓库接口要求登录。前端不得持有 Gitea 客户端密钥或用户访问令牌。

## 会话与身份

| 方法与路径 | 输入 | 输出/说明 |
|---|---|---|
| `GET /health` | 无 | 服务存活检查，不能代表 Gitea 连接和权限已验证 |
| `GET /api/portal/v1/me` | 会话 Cookie | `{user,mode,giteaUrl,csrfToken}`；匿名 `user:null` 也返回 200 |
| `POST /auth/demo` | JSON `{login:"lin"}`，可选 `lin`/`zhou`/`chen` | 仅演示模式可用；需有效 Origin 和 CSRF 头 |
| `GET /auth/login` | 无 | Gitea OAuth2 授权跳转，使用 code/state/PKCE |
| `GET /auth/callback` | OAuth2 code、state | 交换令牌并建立服务端会话，回到门户 |
| `POST /auth/logout` | 无 | 清除会话，需有效 Origin 和 CSRF 头 |

所有写请求发送 `X-CSRF-Token`，值取同一会话 `/me` 的 `csrfToken`，请求 `Origin` 必须等于 `PORTAL_ORIGIN`。不要从别的会话复用 token。会话暂存于服务端内存，最长 8 小时，重启后需要重新登录；当前实现不支持跨进程会话共享，正式多实例运行前需替换为受保护的共享会话存储。

Gitea 应用回调地址：开发为 `http://127.0.0.1:4180/auth/callback`；正式为 `${PORTAL_ORIGIN}/auth/callback`。配置的精确 scope 为 `write:user write:repository write:issue read:organization`。Gitea 的个人建库路由需要 user 与 repository 两类写权限；门户不暴露账号资料/令牌管理接口。旧只读授权不再满足要求，升级后必须重启门户并重新登录。AI 没有写入工具。

学校统一认证应由 Gitea 的外部身份源或校方身份网关接入，门户只信任已完成用户授权的 Gitea 身份。本仓库不提供一个假学校登录入口。

## 仓库读取接口

以下路径都以 `/api/portal/v1` 为前缀。

| 方法与路径 | 参数 | 返回类型 |
|---|---|---|
| `GET /repos` | `scope=mine|campus`，`query` 搜索文本，`page=1`，`limit=12` | `RepoPage` |
| `GET /repos/{id}` | 项目数字 ID | `Repository` |
| `GET /repos/{id}/tree` | `ref` 分支/提交，`path` 目录路径，根目录为空 | `TreeResponse` |
| `GET /repos/{id}/file` | `commit` 固定 40 位十六进制提交编号，`path` 文件路径 | `FileResponse` |
| `GET /repos/{id}/download` | 演示模式的固定提交与路径 | 经同等权限验证的演示文件下载；真实模式使用 Gitea 授权入口 |

路径参数使用 URL 编码，不能把未编码的 `#`、`?` 或中文路径拼接到 URL。前端先请求目录获得 `commitSha`，再以该编号读取文件；分支切换应重新解析目录与提交，不能把上一分支文件显示在新分支标题下。

### 数据字段

- `User`：`id`、`login`、`name`、可选 `avatarUrl`。
- `Repository`：`id`、`owner`、`name`、`description`、`visibility:private|campus`、`language`、`updatedAt`、`stars`、`defaultBranch`、`htmlUrl`、`topics`、`permissions:{read,write,admin}`。
- `RepoPage`：`items`、`total`、`page`、`pageSize`。请求参数叫 `limit`，返回字段叫 `pageSize`。
- `TreeResponse`：`commitSha`、`ref`、`path`、`entries`、`branches`。每个 entry 有 `name`、`path`、`type:file|dir|symlink|submodule`、`size`。
- `FileResponse`：`commitSha`、`path`、`name`、`size`、`language`、`content:string|null`、`truncated`、`binary`、`downloadUrl`。
- 错误格式：`{error:{code,message}}`。界面使用可读消息，不显示内部异常与令牌。

`visibility:campus` 的成立依赖 Gitea 全站要求登录、关闭自行注册以及账号均为有效校内账号；不能把开放互联网上的公共仓库自动解释成“仅全校”。`permissions` 用于显示操作入口，真实权限仍必须由服务端和 Gitea执行。

## 第二阶段协作接口

以下路径均以 `/api/portal/v1` 为前缀。所有写接口使用同源 Origin、CSRF 和当前用户令牌，禁止额外字段和管理员令牌代操作。列表固定每页 20 项，返回 `PageResult<T> {items,page,hasMore}`；`page` 从 1 开始，上限 10000。所有变更必须检查响应，不自动重试写请求。

| 方法与路径 | 输入 / 返回 | 权限 |
|---|---|---|
| `POST /repos` | `{name,description?,visibility:private|campus}` → `Repository`；个人仓库，初始化 main/README | 登录 |
| `PATCH /repos/{id}/settings` | `{name,description?,visibility,defaultBranch}` → `Repository` | 管理员 |
| `GET /repos/{id}/archive` | 无 query/正文 → `RepositoryArchiveState`；默认关闭 | 管理员 |
| `POST /repos/{id}/archive` | `{owner,name,expectedArchived,archived,confirm:true}` → 同上；8KiB，仅相反boolean；PATCH后故障503不自动重试；[归档契约](backend-repository-archive.md) | 管理员 |
| `GET /repos/{id}/branches` | `{items:string[]}` | 可读 |
| `GET /repos/{id}/members?page=1` | `PageResult<Member>`，直接协作者 | 管理员 |
| `PUT /repos/{id}/members/{login}` | `{permission:read|write|admin}` → `{ok:true}` | 管理员，不能修改所有者 |
| `DELETE /repos/{id}/members/{login}` | 无请求体 → `{ok:true}` | 管理员，不能移除所有者 |
| `GET /repos/{id}/issues` 或 `/pulls` | `state=open|closed|all&page=1` → `PageResult<Discussion|PullRequest>` | 可读 |
| `POST /repos/{id}/issues` | `{title,body?}` → `Discussion` | 可读，Gitea 再授权 |
| `POST /repos/{id}/pulls` | `{title,body?,base,head,baseSha?,headSha?}` → `PullRequest`；当前仓库的不同分支 | 写入；固定版本流程须同时提供两枚完整 SHA，检查不匹配返回 409，派发后无法确认结果返回 503；不指定则沿用原接口 |
| `GET /repos/{id}/{issues|pulls}/{number}` | `Discussion` 或 `PullRequest` | 可读 |
| `PATCH /repos/{id}/{issues|pulls}/{number}` | `{state:open|closed}` | 作者或写入成员；已合并不能重开 |
| `GET /repos/{id}/{issues|pulls}/{number}/comments?page=1` | `PageResult<Comment>` | 可读 |
| `POST /repos/{id}/{issues|pulls}/{number}/comments` | `{body}` → `Comment` | 可读，Gitea 再授权 |
| `GET /repos/{id}/pulls/{number}/diff` | `head=<40位SHA>&base=<40位SHA>` → `{text}`；取 Diff 前后核对版本 | 可读 |
| `GET /repos/{id}/pulls/{number}/reviews?page=1` | `PageResult<Review>` | 可读 |
| `POST /repos/{id}/pulls/{number}/reviews` | `{event:APPROVED|REQUEST_CHANGES|COMMENT,body,commit:<headSHA>}` | 可读，Gitea 再授权；禁止自身批准/请求修改 |
| `POST /repos/{id}/pulls/{number}/merge` | `{method:merge|squash|rebase,head:<40位SHA>}` → `{ok:true}` | 写入；不得强制合并，保留分支保护/检查 |
| `GET /repos/{id}/commits?ref=main&page=1` | `PageResult<Commit>` | 可读；SHA 链接固定版本代码 |
| `GET /repos/{id}/file-history?commit={sha}&path={path}` | `{commitSha,path,items:Commit[]}` | Gitea，只读；完整 SHA 和相对路径，返回近期路径提交窗口，不跟踪改名。不替代仓库历史 |
| `POST /repos/{id}/changes/reconcile` | `{branch,baseSha,files:[{operation,path,blobSha?}]}` → `{branch,baseSha,state,commitSha}` | Gitea，只读核对；需要同源 CSRF 和仓库读权限，不写原生服务。见 B1.4 契约 |

本轮给 A/C 的全部接入说明、配置与验收清单统一见 [B1/B2/B3 队友交接文档](B1-B2-B3-team-handoff.md)。

本轮 B2 改为针对整个项目（仓库）的举报；本人记录与平台指定受理人的私有队列见[项目举报契约](backend-project-reports.md)。独立开关默认关闭，不依赖 Discussions；项目管理员不自动获得受理权限。旧[讨论举报候选](backend-discussions-reports.md)保留关闭，不属于本轮交付入口，也不迁移旧记录。

`GET /social/users/{login}/contributions` 返回按上海日期汇总的近期已确认门户公开创建量，不是账户全量历史。见[B3 接口与隐私契约](backend-public-contributions.md)，默认关闭。

项目名和用户名最长 100 字符且仅接受安全字符；标题 1–200 字符，正文/评论/审核说明最多 10000 字符；协作写请求体上限 48 KiB。分支名按 Git ref 限制校验，不能注入上游路径。Diff 超过 1 MiB 或 20000 行返回 413，不静默截断；一般上游响应还受 4 MiB 流式上限约束。

403 表示门户角色不足或 CSRF 校验失败；仓库无权访问仍掩蔽为 404；409 表示过期 head/Diff、状态冲突或合并保护；422 表示 Gitea 拒绝输入。上游原始错误、凭据与内部诊断不返回客户端。Merge 请求显式携带 `head_commit_id`，`force_merge:false`、`merge_when_checks_succeed:false`；新提交到达时需要重新读取与确认。

## 错误与资源限制

项目级只读 AI 的 `GET /ai/status`、`POST /repos/{id}/assistant` 输入、来源信息、历史及预算见 [AI 项目助手说明](ai-assistant.md)。该 POST 需要同源 Origin、CSRF 与明确外发同意；不获得 Git 写入或执行权限。

未登录返回 401；非法参数返回 400；无权访问的仓库按不存在处理，避免暴露项目名称；上游连接失败返回明确错误，不伪造成功数据。大文件和二进制内容使用 `content:null` 配合标记展示下载说明，不尝试执行或渲染用户代码。

每次真实模式请求使用当前用户令牌调用 Gitea重新核对权限。客户端不能通过 `userId` 或修改显示身份跨越授权。服务端不能缓存可绕过成员移除或撤回分享的项目内容。

## 第三阶段 AI 协作接口

前缀 `/api/portal/v1/repos/{id}`，要求当前用户可读项目；POST 还要求同源 Origin 和 `X-CSRF-Token`。

- `POST /ai-collaboration`：公共字段 `consent:true`、可选 `question`（最多 2000 字符），任务输入：
  - `{task:"issue-analysis",number,updatedAt,consent:true}`
  - `{task:"pr-summary"|"pr-review",number,head:<40位SHA>,base:<40位SHA>,consent:true}`
  - `{task:"build-diagnosis",source:"manual",log,consent:true}`
  - `{task:"build-diagnosis",source:"gitea",run,job,logHash:<预览指纹>,consent:true}`
- `POST /ai/log-preview`：`{log}` → `BuildLog`，仅服务端脱敏，不请求模型。
- `GET /ai/build-log?run=<正整数ID>&job=<正整数ID>`：读取当前仓库已有 Actions 日志 → `BuildLog`。不支持/禁用/无权限/格式过大/重定向均明确失败，不伪造记录。

`BuildLog`：`{source,hash,text,totalLines,redactions,run?,job?,name?,commitSha?,status?}`。手动来源不含构建状态或代码提交。

分析响应：`{answer,task,commitSha?,contextHash,generatedAt,sources,warnings,issue?,pull?,log?}`。`sources` 包含 `kind:code|issue|comment|diff|log` 及适用的 `path/number/startLine/endLine/commitSha`；log 元数据不含正文。来源证明内容曾提供给模型，不保证结论正确。Diff 行号是完整统一 Diff 行号，代码和日志是其原始行号。

409 `AI_CONTEXT_CHANGED` 表示讨论/版本/日志变化；422 `ACTIONS_UNAVAILABLE` / `UNSUPPORTED_LOG` 表示不可用日志/格式；413 超过预算；429 与项目级 AI 共享配额；503 模型未配置。无权项目仍为 404。不提供写入、执行或任意 URL 代理。完整限制见 [第三阶段说明](ai-collaboration.md)。

## 第四阶段安全接口

以下前缀为 `/api/portal/v1/repos/{id}/security`。读取需当前项目权限；所有写请求要求同源 Origin、`X-CSRF-Token`，拒绝多余输入字段。

| 方法 / 路径 | 输入 / 输出 | 权限 |
|---|---|---|
| `GET /info` | 安全布尔配置和固定 receiver；不返回 token/secret/数据库路径 | 可读 |
| `GET /checks?commit=SHA` | `CheckSummary`，最多 100 条，未知不当通过 | 可读 |
| `GET /gate?commit=SHA&branch=main` | `MergeGate`，required/missing/blocked | 可读 |
| `POST /scan` | `{commit:<完整SHA>,consentDependencies?:boolean}` → `SecurityJob`，同步扫描；已有活动任务可能返回 202 | 写入 |
| `GET /jobs` | 最新 20 个 `SecurityJob`，安全报告无秘密正文 | 可读 |
| `GET /audit?page=1` | `{items,hasMore,page}`，每页 20，最多 10000 页 | 管理员 |
| `GET /protections` | `{items:BranchProtection[]}`，指纹/高级只读标记 | 管理员 |
| `PUT /protection` | `{branch,contexts:string[],approvals:0..6,expected:<64位指纹或null>}` → `{ok:true}` | 管理员 |
| `DELETE /protection` | 同上，需当前指纹，不能删除高级规则 | 管理员 |
| `GET /hooks` | 只返回 id/active/managed/events，不返回其他 Hook 的 URL/配置/签名密钥 | 管理员 |
| `POST /hooks` | `{confirm:true,consentDependencies?:boolean}` → `{ok:true}`；仅安装到本门户 | 管理员且配置自动化 |
| `DELETE /hooks/{hookId}` | `{ok:true}`；仅本门户管理的扫描 Hook | 管理员 |

完整 SHA 为 40 位十六进制；contexts 必须 1–20 个不重复精确名称，无通配符/控制字符，每项最多 100 字符。`expected:null` 仅用于新规则。409 表示门禁未满足、规则已变化、Hook 已有或投递重放冲突；429 并发忙；503 未配置/队列已满。没有任意状态发布、URL 代理或执行接口。

另有 `POST /hooks/gitea/{repoId}`，不使用浏览器会话/CSRF；要求 `application/json` 原始体 HMAC-SHA256 的 `X-Gitea-Signature`、安全投递 ID `X-Gitea-Delivery` 和限定 `X-Gitea-Event`。限制 256 KiB；返回 202 `{accepted,duplicate,jobId}` 或 `{ignored:true}`，签名/允许列表无效 401，正文无效 400，过大 413。详细配置/边界见 [第四阶段说明](automation-security.md)。

## 环境变量

| 变量 | 开发默认 | 说明 |
|---|---|---|
| `MODE` | `demo` | `demo` 或 `gitea` |
| `HOST` | `127.0.0.1` | demo 只允许回环监听 |
| `PORT` | `4181` | 接口端口 |
| `PORTAL_ORIGIN` | `http://127.0.0.1:4180` | 浏览器来源、OAuth 回调基址、CSRF 检查 |
| `GITEA_URL` | `http://127.0.0.1:3180` | Gitea 基址，不含令牌 |
| `GITEA_CLIENT_ID` | 空 | Gitea OAuth 应用 ID |
| `GITEA_CLIENT_SECRET` | 空 | 只存服务器秘密配置 |
| `NODE_ENV` | `development` | `production` 禁止 demo，并要求正式 HTTPS URL |
| `WEB_WRITE_ENABLED` | `false` | 实验性网页文本提交；仅 `MODE=gitea` 且显式 `true` 可写，待独立评审后启用 |
| `WEB_REFS_ENABLED` | `false` | 仅开启真实分支/标签新建；读取不受影响，不开启文件写入/删除/覆盖 |

更多正式运行限制见 [operations.md](operations.md)。
# Coding Agent 与运维增量

所有 `/repos/:id/agent/*` 均位于 `/api/portal/v1`，需登录和项目写权限；写请求沿用 Origin + CSRF，任务仅作者可访问。`POST` 错误不会自动重试。

| 方法/路径 | 输入或作用 |
| --- | --- |
| `GET /repos/:id/agent/status` | 是否启用、模型/验证器 origin 与固定 node-test profile（不返回凭据） |
| `GET /repos/:id/agent/tasks` | 本人的最近 50 个任务摘要（不含代码，详情单独获取） |
| `GET /repos/:id/agent/tasks/:task` | 任务状态、摘要、前后文本、digest、基线、新分支/PR 编号；不含完整快照 |
| `POST /repos/:id/agent/tasks` | `{base,instruction,paths:string[],consent:true,issue?:number}`，固定基线生成提案，不写仓库 |
| `POST /repos/:id/agent/tasks/:task/verify` | `{digest,approve:true,consent:true}`，人工审核后向固定隔离服务验证 |
| `POST /repos/:id/agent/tasks/:task/publish` | `{digest,confirm:true}`，仅 verified 且基线未变/验证未超时，原子新分支提交并创建 PR，不合并 |

任务状态：`proposed → verifying → verified/failed → publishing → published/publish-uncertain`。重启验证任务变 failed，重启发布任务变 publish-uncertain；不确定发布只能人工核对，不自动覆盖/重试。功能禁用/验证器缺失返回 503；审核/版本/状态冲突 409；不安全快照或无受支持测试 422（验证过程中错误也可能落为 failed 任务，需检查 state 而非仅 HTTP 200）。Demo 模式禁止发布真实分支。

运维：`GET /health` 为 liveness，`GET /ready` 为 readiness（503 表示不可就绪），`GET /metrics` 需独立 Bearer `METRICS_TOKEN`，未授权返回404。维护模式阻止新写请求，不是后台任务暂停或停机备份证明。详见部署与运维文档。

## B 增量：网页文本提交（默认关闭）

`POST /api/portal/v1/repos/:id/changes`，需当前登录、项目写权限、同源 Origin、`X-CSRF-Token`、`MODE=gitea` 与 `WEB_WRITE_ENABLED=true`。未开启或 Demo 返回 503 `WEB_WRITE_DISABLED`。本轮不提供前端编辑器，不改现有环境配置，不自动创建/合并 PR。

- 输入 `WebChangeRequest`：`{baseBranch,baseSha:<完整40位SHA>,newBranch,message,files}`。
- `files` 为 1–8 个 `{operation:"create"|"update",path,content:<原始UTF-8文本>}` 或 `{operation:"delete",path}`；拒绝未知字段/身份伪造/命令/强推参数。
- 单个旧/新文本各 48 KiB，旧内容累计读取/新内容累计各 192 KiB；完整目录少于 1000 项；HTTP JSON 体最多 1 MiB。中文/空格与 BOM/CRLF 支持，拒绝链接/子模块、危险路径、大小写别名及受限 CI 配置路径。
- 从固定 SHA 创建**全新分支**，以服务端解析的旧 blob SHA 做一次原子多文件提交，再复核父版本、完整树和当前 head；不写 base 或现存分支。
- 成功 `201 WebChangeResult`：`{branch,baseSha,commitSha,files:[{operation,path}]}`，不返回编辑正文或凭据。后续可使用已有 PR 接口。
- `409 STALE_BASE / BRANCH_EXISTS / WRITE_CONFLICT`：刷新/核对，不能覆盖；`422 NO_CHANGES / UNSUPPORTED_EDIT`：空改动或范围不支持；`413 CHANGE_TOO_LARGE` 为文件预算，HTTP 体预算沿用 `413 INVALID_REQUEST`。
- 一旦文件写入调用发生，任何错误/超时/异常校验都保守返回 `503 WRITE_OUTCOME_UNKNOWN`，不要自动重发、更换分支补发或自动删除远程结果。创建后的授权拒绝也可能留下空分支。
- 审计记录 `web.change.started/created/uncertain` 和安全元数据；不保存文件正文。审计是否持久化沿用 `SECURITY_DB_PATH`；没有新增持久幂等任务或多实例锁。

详细契约、并发边界和 A/C 交接见 [网页写入契约](backend-web-write-contract.md) 与 [B 第二批交付](backend-web-changes.md)。

## B 增量：带类型的分支与标签（新建默认关闭）

- `GET /api/portal/v1/repos/:id/refs?kind=branch|tag&page=1`：需本人登录及项目读取权限，每页固定 20，返回 `PageResult<RepositoryRef>`。满页的 hasMore 是下一页提示，不保证分页快照。
- `GET /api/portal/v1/repos/:id/refs/resolve?kind=branch|tag&name=<编码名称>`：精确解析指定命名空间，返回 `{kind,name,commitSha,objectSha}`。附注标签最多解析 4 层；读取代码始终使用 commitSha，不能用 tag object SHA。
- `POST /api/portal/v1/repos/:id/refs`：需项目写权限、Origin/CSRF、非维护模式、真实 Gitea 及独立 `WEB_REFS_ENABLED=true`，默认关闭，Demo 永不新建。
- 输入 `RefCreateRequest`：`{kind,name,baseBranch,baseSha,message?}`；message 仅 tag 可选，空/未传为轻量，非空为附注。名称最多 256 字符，消息最多 2000 字符，JSON 体最多 16 KiB；拒绝未知字段、身份/签名伪造、force 和危险名称。
- 新建只绑定完整基线提交 SHA、不能覆盖现存 ref；成功 `201 RefCreateResult` 为读取模型加 baseSha。已有 `/branches` 仍返回原来的名称数组。
- `400 INVALID_REF_REQUEST`、`409 STALE_BASE / REF_EXISTS / REF_CONFLICT`、`422 UNSUPPORTED_REF`、`502 INVALID_REF_RESPONSE`；未启用 `503 REF_WRITE_DISABLED`，创建调用后不确定则 `503 WRITE_OUTCOME_UNKNOWN`。无自动重试、更名补发或清理。
- 不支持删除/重命名/移动/强推/Release/签名标签；新 ref 可能触发已有原生 CI/Webhook，启用前须由 C 复核信任与隔离。

详见 [分支/标签契约](backend-refs-contract.md) 和 [B 第四批交付](backend-refs.md)。

## B 增量：个人 Fork / 跨 Fork PR（写入默认关闭）

- `POST /api/portal/v1/repos/:id/forks`：输入 `{name}`，当前用户个人空间创建所选目标的直接Fork；所选目标可以是Fork，需可读非空非归档，不能Fork自己的仓库。JSON上限16 KiB；不收 owner/organization/private/URL。返回202 `{sourceRepoId,forkRepoId,state:"accepted"}`，不代表克隆就绪。
- `GET /api/portal/v1/repos/:id/forks/:forkId`：先验证所选上游访问，再验证本人个人所有、完整真实祖先父链（最多16个中间仓库，逐个当前read/身份/parent终检）及可见性；不收查询参数。200 pending仅限明确empty的目标；200 ready增加defaultBranch/headSha，均通过分支、commit和最终权限验证。403/404不被当作pending或已删除。
- `POST /api/portal/v1/repos/:id/fork-pulls`：输入 `{title,body?,baseBranch,baseSha,headRepoId,headBranch,headSha}`；JSON上限48 KiB。标题200/正文10000字符，分支256字符、严格NFC名称，两个SHA完整40位。目标至少可读，源必须是本人个人可写Fork，完整原生父链到达所选目标且可见性一致（目标自身可为Fork）；允许跨仓库同名分支。
- 两个写入均需真实Gitea、登录、Origin/CSRF、非维护模式及独立 `WEB_FORKS_ENABLED=true`。默认关闭；Demo不模拟持久写入，状态读取422。原有 `/pulls` 的目标write要求及通用validRef不放宽。
- PR成功201含明确 `baseRepoId/headRepoId`，原有同仓库PR也补充这两个字段；原生ID缺失或不一致不猜测。Fork复制和PR均不保证固定全局快照，PR会继续跟踪源分支。
- `400 INVALID_FORK_REQUEST`、`404 NOT_FOUND`（含关系隐藏）、`409 FORK_CONFLICT / FORK_PULL_CONFLICT / STALE_FORK_PULL`、`413 FORK_NETWORK_LIMIT`、`422 UNSUPPORTED_FORK / UNSUPPORTED_FORK_NETWORK`；默认关闭 `503 FORK_WRITE_DISABLED`，状态变化 `503 FORK_STATE_UNCONFIRMED`。发送写入后无法确认统一 `503 WRITE_OUTCOME_UNKNOWN`，可能已创建，不自动重试/采用/删除。

### Fork 上游同步（R01.1，独立默认关闭）

- `GET /api/portal/v1/repos/:id/forks/:forkId/sync-plan`：固定四字段 `upstreamBranch/upstream/forkBranch/fork`，返回快进/已包含/分叉合并/冲突状态及绑定当前双端授权、精确 grant、身份/创建时间、双 head 的 revision。
- `POST /api/portal/v1/repos/:id/forks/:forkId/sync`：原四字段加 `expectedRevision/confirm:true/nonAtomic:true/confirmHistoryRetained:true/confirmPullPublication:true`。仅向本人个人Fork单次精确旧head lease，选定上游须为其原生父链祖先（可为Fork，至多16个中间仓库，全部当前read及身份/parent终检）；分叉成功为正常双父child，不force丢历史，冲突409不写。完整分支filtered fetch无固定depth，完整联合图≤4096提交/4096对象、单blob64KiB/总8MiB，不是无限规模或传输/磁盘配额保证。计划/结果明确`pullPublicationPossible:true`，既有PR会更新内部ref并使来源对象可读；缺少发布确认400，旧v1/v2 revision不可用于当前v3父链/完整历史语义。`8a6ca28`局部冻结通过，完整R01.6仍待。
- 独立 `WEB_FORK_SYNC_WRITE_ENABLED` 默认关闭，不解禁旧 compare；相同原四 scope，GitHTTP 使用当前 OAuth。原生保护拒绝/并发409，派发后不明或已应用后失权503 `FORK_SYNC_UNCERTAIN`，不得自动重试或回滚。源撤权不擦除已转移历史副本。
- 当前完整有界历史/对象预算、忽略仓库merge属性的明确策略、错误及限制见[完整契约](backend-fork-sync-write.md)，实际验收见[R01摘要](evidence/2026-11-17-r01.md)。不代表完整R01.6/全部贡献入口、A页面或生产启用已完成。

### Fork 明确冲突解决（R01.5，验收中，独立默认关闭）

- `GET /api/portal/v1/repos/:id/forks/:forkId/conflicts`：与同步相同四参数，返回完整冲突路径/三阶段mode/SHA/惰性base64内容，不返回可发布marker tree。
- `POST .../conflict-plan`：四选择字段加`resolutions`，完整逐路径明确选择base/fork/upstream/delete或普通文件base64新内容，返回绑定完整意图的专用revision/候选树，不写原生仓库。
- `POST .../conflict-resolution`：重复选择和resolutions，加`expectedRevision/confirm:true/nonAtomic:true/confirmHistoryRetained:true/confirmPullPublication:true`；单次精确旧head lease、正常双父child写回本人来源Fork，明确既有PR可能发布来源对象，审计`fork.conflict.*`仅ID/hash。旧GET冲突/同步preview不能授权此发布；未知503 `FORK_CONFLICT_UNCERTAIN`禁止重试/回滚。
- 独立`WEB_FORK_CONFLICT_RESOLUTION_ENABLED`默认关闭；跨库本人个人Fork与完整已证实的祖先父链，另支持`:forkId=:id`的同仓库当前write来源分支（base/source必须不同且非大小写别名，非owner亦可）；只更新来源分支，普通同步仍不接受相同repo ID。完整有界历史/32冲突/内容预算、非原子/副本保留事实见[冲突契约](backend-fork-conflict-resolution.md)，当前局部冻结与剩余目标见[R01摘要](evidence/2026-11-17-r01.md)。不解禁审核/旧compare或代表完整R01/全B。
- 跨Fork PR元数据读取检查两仓库可读及最终会话；旧通用Diff/审核、状态更改、合并与AI PR分析明确422 `UNSUPPORTED_FORK_PULL`，不误用目标仓库读取源head，不启用Agent跨仓发布。新增独立只读入口见下文。
- 撤权不等于删除个人私有Fork或收回旧内容；全部传输/同步渠道与私有副本保留仍须C独立评审。无组织Fork、删除或自动合并；间接父链支持不自动扩展其它PR消费路径。
- 相同actor/双仓库/双分支的PR创建在当前门户adapter/进程内防重入，并发直接409，不排队/重试。这不是跨实例或外部写入的全局锁；多实例去重必须另行评审。

详见 [Fork契约](backend-forks-contract.md)、[B第六批交付](backend-forks.md) 及 [本批证据](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/backend-forks-20261105.json)。

## B 增量：跨 Fork 固定版本 Diff（独立读取，默认关闭）

- `GET /api/portal/v1/repos/:id/pulls/:number/fork-diff?headRepoId=<ID>&base=<完整40位SHA>&head=<完整40位SHA>`：返回 `ForkPullDiff`，包含PR编号、双仓库ID、双分支、双SHA、`comparison:'three-dot'`及text；严格拒绝额外/重复查询字段。
- 独立 `WEB_FORK_DIFF_ENABLED=false`；只处理当前开放、未合并、同可见性的直接Fork PR。双方均可读即可，不要求write或本人拥有源；上游所有者也必须获得源读取授权。
- base commit在目标、head commit在源验证，双分支/PR版本前后核对；使用完整SHA三点比较，不回退可变PR Diff，不执行任何原生写入、模型或Runner。最终再次校验双仓库与会话。
- 200绑定内容身份；400非法输入，401未登录/注销，404双仓库授权/关系隐藏，409 `STALE_FORK_DIFF`，413超限且无部分内容，422 `UNSUPPORTED_FORK_DIFF`，502无效原生响应，503 `FORK_DIFF_DISABLED`或暂态服务故障。
- 1MiB/20000行限制、严格UTF-8、raw Diff/hunk校验和原生4MiB流式上限；binary只显示变更标记，不返回可应用binary patch。no-store/private；原生升级后需重跑完整性门禁。
- 旧 `/diff` 跨Fork仍422，审核/合并/状态更改/AI/Agent限制不变。详见 [固定Diff契约](backend-fork-diff-contract.md)、[第七批交付](backend-fork-diff.md)。

## B 增量：跨 Fork 审核列表（只读，默认关闭）

- `GET /api/portal/v1/repos/:id/pulls/:number/fork-reviews?headRepoId=<ID>&base=<完整40位SHA>&head=<完整40位SHA>[&page=1]`：返回 `ForkPullReviews`，含当前PR `context`、`items/page/hasMore`；固定limit20，page1–10000，拒绝未知/重复参数。
- 独立 `WEB_FORK_REVIEWS_ENABLED=false`。双方仓库均需即时可读，不要求write或读取者拥有源；源为直接同可见性Fork，且owner ID/login等于PR作者；只支持开放未合并PR及精确存在的双分支/对象。目标所有者未获源访问仍404。
- 每项保留原生commit、state、dismissed/stale/official/commentsCount、提交/更新时间；headMatches仅为SHA相等，不代表有效批准或可合并。历史记录不补写当前base SHA，hasMore不是总数/分页快照。
- PENDING/REQUEST_REVIEW/团队记录整页422；畸形字段、缺少布尔状态、无效时间或重复ID整体502，不过滤/截断后展示。不读取行评论，不返回原生URL，不执行原生写入或模型。读取前后复核版本、关系、权限，最终校验会话；no-store/private。
- 400 `INVALID_FORK_REVIEW_REQUEST`、401未登录/注销、404双仓库/关系隐藏、409 `STALE_FORK_REVIEW`、422 `UNSUPPORTED_FORK_REVIEW`、502 `INVALID_FORK_REVIEW_RESPONSE`；适配器4MiB/10秒预算及502/503故障均无部分页，未开启为503 `FORK_REVIEWS_DISABLED`。
- **原生草稿隔离实测NO_GO：不实现审核提交。** 保留 `WEB_FORK_REVIEW_WRITE_ENABLED=false`；新POST `/fork-reviews` 在列表开关关时503 `FORK_REVIEWS_DISABLED`，写入开关关时503 `FORK_REVIEW_WRITE_DISABLED`，两开关均开也422 `UNSUPPORTED_FORK_REVIEW`，零原生审核请求。POST沿用登录/Origin/CSRF/维护模式和48KiB限制；候选写入body契约没有开放。
- 旧 `/reviews`、合并/状态更改/AI/Agent限制不变，没有UI或生产启用。详见 [第八批交付](backend-fork-reviews.md)、[设计与NO_GO边界](superpowers/specs/2026-11-05-fork-review-design.md)及[合成示例](contracts/fork-reviews.examples.json)。

## B 增量：Issue 标签、负责人、基础里程碑（独立默认关闭）

前缀`/api/portal/v1/repos/:id`，14接口及类型/错误详见[完整契约](backend-issue-metadata.md)与[合成示例](contracts/issue-metadata.examples.json)。

- 标签：GET/POST `/labels`、GET/POST `/issues/:number/labels`、DELETE `/issues/:number/labels/:labelId`。
- 负责人：GET `/assignees`、GET/POST `/issues/:number/assignees`、DELETE `/issues/:number/assignees/:userId`。
- 里程碑：GET/POST `/milestones`、PATCH `/milestones/:milestoneId`（仅state）、GET/PUT `/issues/:number/milestone`（PUT的milestoneId=null明确清除）。
- 三个开关`WEB_ISSUE_LABELS_ENABLED`、`WEB_ISSUE_ASSIGNEES_ENABLED`、`WEB_ISSUE_MILESTONES_ENABLED`默认false，分别控制整个模块；demo不模拟真实持久化。
- 原生不分页的集合返回`{items,complete:true}`：Issue标签≤200、仓库可分配用户≤500、Issue负责人≤50，不接受page/limit。仓库标签/里程碑原生分页固定20，拒绝未知或重复字段。4MiB响应、16KiB请求预算，超限无部分结果。
- 元数据GET及其自动HEAD入口、DELETE均不接受正文；非空Content-Length或Transfer-Encoding也会在仓库/元数据访问前拒绝为400 `INVALID_ISSUE_METADATA`，不依赖框架是否解析正文。普通无正文请求及Content-Length: 0保持可用。
- 只读作者不能写；归档及PR编号拒绝；标签/里程碑验证当前仓库来源，负责人使用稳定ID并核对原生login写入结果。所有读写最后复核当前授权/会话，保留高级标签读取属性，不开放高级标签写入或组织scope扩权。
- 新增共享类型`BoundedList<T>`、`IssueLabel`、`IssueMilestone`及创建输入。不改变旧Discussion/PR契约。创建标签/里程碑201，其余成功200。
- 不确定写入409 `METADATA_WRITE_UNCERTAIN`，可能已执行，必须重新读取核对，不自动重试/回滚。其它主要错误为400/401/403/404/409/413/422/502/503；各错误语义见完整契约。
- 本批没有UI或生产启用，不代表F08或B全部职责完成；旧标签分页方案NO_GO证据、Fork同步/审核写入NO_GO保持原样。

## B 增量：本人两态Watch / Issue订阅（默认关闭）

- GET/PUT/DELETE `/api/portal/v1/repos/:id/subscription`：GET返回`{state:'none'|'watching'}`；PUT仅接受`{state:'watching'}`，DELETE明确取消。成功均200。
- GET/PUT/DELETE `/api/portal/v1/repos/:id/issues/:number/subscription`：返回`{subscribed:boolean}`；PUT/DELETE无正文，分别订阅/取消。只支持普通Issue，不接受PR编号或他人身份。
- 独立`WEB_SUBSCRIPTIONS_ENABLED=false`；当前read即可调整本人偏好，归档允许；不要求write、不扩大scope，demo不模拟真实订阅。未知/重复query、ignored、他人字段和多余正文拒绝，4KiB请求/4MiB响应预算。
- 专用Watch GET仅在精确原生404结构和前后当前授权均验证后输出none，真实403不当空状态；普通适配器403/404隐藏行为不变。原生Watch ignored状态422，畸形/冲突状态502，不输出原生URL/私有正文。
- 单次原生变更、回读与最后会话/身份/权限复核，私有ID/动作审计。不确定写入409 `SUBSCRIPTION_WRITE_UNCERTAIN`，可能已执行，需重读核对、不自动重试/回滚。
- 原三态NO_GO保留；不代表通知投递、F10/B整体完成。2026-11-08 A 本地界面已接入两态 Watch 与普通 Issue 本人订阅，生产默认仍关闭；当前实现及验收范围见[设计记录](design.md)。本地 checkout 中缺少原交接引用的 `backend-subscriptions-v2.md` 与对应示例，接入以本目录现有 API 说明、`server/subscription-routes.ts`、`server/subscriptions.ts` 及共享类型为依据。

A工作区合并后的兼容回归、20接口接入规则及原前端待办见[B对接说明](backend-a-integration-20261106.md)。该文档记录后端交接时点；2026-11-08 本地 A 界面已接入普通 Issue 的标签、负责人、里程碑读写与标签/里程碑创建，以及自动 PR 下一轮和草稿恢复，详见 [设计记录](design.md)。订阅 UI 尚未接入，生产默认开关保持不变。

网页提交、refs、Fork、元数据/订阅的集中UI对接，以及独立安全复核、审计/恢复和环境启用条件，见[B→A/C任务与验收清单](backend-ac-handoff.md)。新实例真实OAuth回归的最新结果见[复验证据](evidence/backend-real-oauth-handoff-20261106.json)，不是生产启用许可。

## B 增量：Release读取与已有标签草稿（默认关闭）

2026-11-09 A本机已接入Release列表、详情和已有标签草稿；同批接入本人组织/团队清单与管理员归档控制。只开启本机配置，保持通用及线上真实服务默认关闭。具体权限、未知结果处理、样例环境限制与实际验收见[设计记录](design.md)的本批章节；以下历史后端契约的“未接UI”描述不再代表当前前端进度。

- GET `/api/portal/v1/repos/:id/releases?view=published&page=1`：view仅published/drafts，固定20项，返回`PageResult<RepositoryRelease>`，满页保守hasMore，不返回假total或过滤混合页。
- GET `/api/portal/v1/repos/:id/releases/:releaseId`：按仓库作用域详情，禁止query/正文。
- POST `/api/portal/v1/repos/:id/releases`：显式完整`{tagName,tagObjectSha,commitSha,name,body,prerelease}`；只能基于已有tag创建draft:true，成功201。拒绝客户端draft/target_commitish/author/URL/assets/force及未知字段，64KiB请求预算。
- 三接口独立`WEB_RELEASES_ENABLED=false`，严格true/false，关闭503，demo显式开启仍422。所有操作要求当前read；draft列表/创建还要write，read-only草稿详情404。归档允许读但不能创建；原生`has_releases`必须明确true，否则关闭/失败，不依赖原生创建API自动阻止。
- GET/自动HEAD不接受正文或Transfer-Encoding，允许Content-Length:0。ID/page必须规范安全正整数，page≤10000，未知/重复query拒绝。
- 返回字段只有id/name/body/draft/prerelease/author/tag；tag含name/objectSha/commitSha，为核验时观察值，不是永久SHA锁。精确验证tag对象及commit；历史缺tag409，不伪造SHA或返回部分页；无原生URL/附件透传。
- 原生POST最多一次，强制draft:true；读回、标签/最终权限和私有审计全部通过才返回201。已测原生重复409仍须最后复核当前会话/身份/仓库/write/非归档，全部通过才为RELEASE_CONFLICT，失败为RELEASE_WRITE_UNCERTAIN；其余发出POST后的异常也保守409 RELEASE_WRITE_UNCERTAIN，不重试/回滚/更名重发/清理。详细恢复方式及容量/错误见[完整契约](backend-releases.md)和[合成示例](contracts/releases.examples.json)。
- 名称/正文/作者显示名拒绝C1 U+0080–009F；正文仅保留Tab/LF/CR这三种控制字符。read-only访问原生标为draft:true的畸形/错ID草稿仍统一404，解析私有字段前完成隐藏检查。畸形仓库/owner Unicode在路径编码前以502拒绝，不暴露内部500。
- 没有编辑、发布、删除、附件或下载入口；未扩OAuth scope、未接入Release UI或生产启用。原生发布会带出并发新增正文/附件的风险仍在，不能把该3接口当F18/B全量完成。A/C待办AB09/BC09记录在[集中清单](backend-ac-handoff.md)。

## B 增量：本人通知只读收件箱（默认关闭）

- GET `/api/portal/v1/notifications?view=unread&page=1`：view仅unread/all，默认unread；page规范1–10000，固定20。返回`PageResult<PortalNotification>`，仅id/repoId/kind/number/title/state/unread/updatedAt，无总数、原生URL或正文。
- `WEB_NOTIFICATIONS_ENABLED=false`；关闭时原四scope不变，开启环境的新登录精确增加用户批准的`read:notification`，不含写通知权限。期望grant绑定登录state，callback精确核验/必要时introspection；旧/未核验grant仅通知入口403要求重新授权，不自动扩权或注销。
- 当前read即可，归档允许。Issue/PR当前标题/状态通过固定本仓库Issue入口及明确PR元数据核验，避免原生归档`/pulls`404；不是从拒绝请求回退到旧缓存。本人线程固定GET验证归属，输出前复核全部仓库/subject/当前会话；repository:null或任何失权整页404，不返回部分内容。
- 未知/重复query、GET/HEAD正文/Transfer-Encoding拒绝；允许Content-Length:0。严格UTF-8/JSON，4MiB/10秒上游限制；满页hasMore保守，无稳定跨页快照/去重承诺；无缓存，private/no-store。
- 没有通知详情/总数/标已读/固定/批量/删除/偏好/投递接口，不支持Commit/Repository类型。主要错误400 INVALID_NOTIFICATION_REQUEST、403 NOTIFICATION_REAUTH_REQUIRED、404 NOT_FOUND、409 NOTIFICATION_CONTEXT_CHANGED、413超限、422不支持、502畸形上游、503 NOTIFICATIONS_DISABLED；401沿用会话错误。
- 2026-11-08 A 本地 `/notifications` 已接入只读收件箱：未读/全部、每页20条、当前页数量、问题/PR内部链接、明确重新登录授权入口；失败时整页收起旧数据，不显示伪空状态。没有已读写入或全局未读计数。当前 checkout 缺少原交接引用的 `backend-notifications.md` 与对应示例，依据现有 `server/notifications.ts`、`server/notification-routes.ts` 和共享类型接入；具体证据见[设计记录](design.md)。C容量/限流和生产启用仍未签收，不能将本切片当F10/B全量完成。

## A 后续本地接入：分支、标签、Fork

2026-11-08：`/repo/:id/refs` 与 `/repo/:id/forks` 已使用现有 refs、Fork 创建/状态、fork-pulls、fork-diff、fork-reviews 契约；代码页版本选择按 kind/name 精确解析并固定完整SHA。只在真实本机配置开启对应四个开关，不改变通用默认值。跨 Fork 审核写入、合并、状态修改与 AI 仍不接入，不得从专用读取接口回退同仓库接口。完整交互和验收边界见[设计记录](design.md)的后续本地批次。

## B 增量：本人组织/团队清单（默认关闭）

- GET `/api/portal/v1/orgs?page=1`返回`PageResult<PersonalOrganization>`，仅id/login/name；GET `/api/portal/v1/teams?page=1`返回`PageResult<PersonalTeam>`，仅id/orgId/name。只读本人当前资格，不是组织全局目录、人员或有效仓库权限。
- `WEB_ORGANIZATION_READ_ENABLED=false`，严格true/false；不增加产品OAuth scope，普通四项/通知明确开启时五项均保留精确核验。独立fixture-only组织写权限只用于用户批准的全新虚构隔离夹具，不进入产品会话。
- 固定limit20，page规范1–10000；未知/重复query、GET/HEAD正文/Transfer-Encoding拒绝，Content-Length:0允许。两次固定本人同页读取核对ID集合/投影及团队所属组织，最后当前身份/会话复核；变化409，畸形/重复/超限整页失败，无部分数据、URL、邮箱、permission/units、总数或跨页快照。
- private/no-store、Vary Cookie，4MiB/10秒单次上游限制。没有组织/团队详情、管理/邀请/退出/人员/仓库绑定接口，没有UI/生产启用。owner本人团队不代表所有可管理团队，不能凭列表赋予权限。
- 主要错误400 INVALID_ORGANIZATION_REQUEST、401会话失效、404 NOT_FOUND、409 ORGANIZATION_CONTEXT_CHANGED、413超限、422 UNSUPPORTED_ORGANIZATION_READ（demo）、502 INVALID_ORGANIZATION_RESPONSE、503 ORGANIZATION_READ_DISABLED/UPSTREAM_BUSY。原生拒绝/故障不变空列表。
- 详见[完整契约与实际原生语义](backend-organizations.md)、[合成示例](contracts/organizations.examples.json)及AB11/BC11[交接清单](backend-ac-handoff.md)；作者测试不替代A/C签收，也不代表F14/B全量完成。
## 双模式后端增量（2026-11-07）

- `GET /api/portal/v1/workspace/repos`：共享工作台聚合；scope/query/page/limit，limit最高20。返回 `WorkspaceRepositories`，含默认分支最新提交、管理员协作者头像预览、首批 open PR、场景与可见性锁。非管理员 collaborators=null；空仓库无伪造提交。两种 UI 模式权限完全一致。
- `POST /api/portal/v1/repos` 可选 scenario=`coursework|research|personal|open-source`；coursework强制private，并以Gitea topic持久化；settings不能变更场景，课程锁拒绝campus（403 COURSEWORK_VISIBILITY_LOCKED）。具备原生topic修改权限的用户仍可移除标记，不代表不可撤销的全平台锁。多步创建失败503 REPOSITORY_OUTCOME_UNKNOWN，不自动重试。
- `GET /api/portal/v1/repos/:id/auto-pr` → `{branch,draftSha,pull,state:'none'|'open'|'orphaned'|'closed',appendSupported:boolean}`。
- `POST /api/portal/v1/repos/:id/auto-pr` 输入 `{baseBranch,baseSha,draftSha,message,files}`；首次draftSha=null、默认分支完整SHA，message最多200字符，文件预算同changes。当前用户创建固定 `auto-pr/<login>` 分支、原子多文件提交、PR；201 `{change,pull,appendSupported:boolean}`。需Gitea模式且WEB_WRITE_ENABLED和AUTO_PR_ENABLED均true（默认关闭）。
- 追加默认503 AUTO_PR_APPEND_UNAVAILABLE；额外开启AUTO_PR_APPEND_ENABLED=true，且验证原生v2 fetch filter与Git运行时后，可在同一open PR/固定分支追加。GET的appendSupported会按当前权限/项目/运行时求值；布尔值不是写入必然成功的保证。可选AUTO_PR_GIT_PATH须运维配置绝对路径。
- 追加请求baseSha为当前默认分支SHA、draftSha为当前草稿SHA；以draftSha为唯一父节点构造快进提交，当前用户OAuth Git explicit lease做原生整分支CAS；201的change.baseSha是**前一个草稿SHA**。不调用contents API假装CAS，不生成新PR。
- 旧SHA409 STALE_BASE/STALE_DRAFT；PR变化409 AUTO_PR_CHANGED；原生保护/权限/ref明确拒绝409 GIT_WRITE_REJECTED（并发ref竞争也可能是此码）；无变化422 NO_CHANGES。推送后断连、超时、复核/审计失败503 WRITE_OUTCOME_UNKNOWN，可能已写入，禁止自动重试/回滚/删分支。PR关闭和Git更新没有跨系统事务保证。
- 普通上传遇到孤立/已关闭/合并历史409 AUTO_PR_RECOVERY_REQUIRED；首次PR创建不确定503 AUTO_PR_OUTCOME_UNKNOWN。不会覆盖已有历史、创建后缀分支或自动重发；恢复须用户明确调用独立入口，不静默触发。
- `POST /api/portal/v1/repos/:id/auto-pr/reopen` 严格输入 `{number,baseBranch,baseSha,draftSha,confirm:true}`，8KiB、无query。用户明确确认后只重新打开本人的同仓库 closed、未合并自动PR，200返回现有AutoPrState；同编号、同草稿、不写Git ref/文件/新PR，保留评论和审核。沿用WEB_WRITE_ENABLED/AUTO_PR_ENABLED和会话/CSRF/维护/写权限，不依赖Git或追加开关。
- 普通上传仍拒绝closed历史，不自动reopen。重复已打开/目标变化409 AUTO_PR_CHANGED，旧SHA409，merged/孤立/删除草稿409 AUTO_PR_RECOVERY_REQUIRED；PATCH开始后故障/读回/审计失败503 AUTO_PR_REOPEN_OUTCOME_UNKNOWN，不重试/回关。原生状态PATCH没有SHA CAS：读回检测不是锁，不能保证捕捉所有状态往返变化；不会覆盖任何文件或提交。
- `POST /api/portal/v1/repos/:id/auto-pr/cycle` 严格 `{number,baseBranch,baseSha,draftSha:string|null,message,files,confirm:true}`，1MiB、无query；仅本人最新已合并审核，沿用三个既有写入/追加开关。核对原生已审核PR ref、当前main和草稿；基于main树建立新周期并创建新PR，固定分支不变。已有草稿通过main树双父桥接＋单父内容提交保留历史，一次显式lease快进；已删除的已合并分支以expected-absent lease创建，父为main。不重置或删分支。201 AutoPrResult的change.baseSha为main，不一定是直接父节点；新PR随后可正常追加。原生额外草稿提交拒绝，不会隐藏未审核工作。
- `POST /api/portal/v1/repos/:id/auto-pr/recover` 严格 `{baseBranch,baseSha,draftSha,title,confirm:true}`，8KiB、无query；仅没有任何对应历史PR的本人孤立草稿。只创建PR，201 AutoPrState，同SHA、不移动refs，不依赖Git/追加开关。已有历史不创建替代PR。两入口都复核授权/状态/heads；重复/旧SHA409，发送后的不确定PR结果503 AUTO_PR_OUTCOME_UNKNOWN，不重试/回滚。cycle Git发送后故障仍为503 WRITE_OUTCOME_UNKNOWN；已写但未创建PR需原生核对，不再上传。
- 自动历史按最大PR编号选择；Gitea删除分支后的`head.ref=refs/pull/<n>/head`须精确原生label才能规范化，仍保留closed历史。原生历史head.sha跟随复用分支，cycle另核对保留的原生PR ref；保留旧merged状态/评论/审核/ref/提交，不承诺动态head.sha不变。删除未合并分支仍不自动恢复。Git lease不是PR元数据CAS，不承诺跨Git/PR事务或跨实例互斥。
- `changes` 新增归档项目显式422 REPOSITORY_READ_ONLY。其它CSRF、会话、只读、原生保护及维护边界不变。不是通用二进制上传，不代表C的秘密扫描/LFS配额已完成。

完整联调说明：[backend-dual-mode.md](backend-dual-mode.md)；状态夹具：[dual-mode.examples.json](contracts/dual-mode.examples.json)。

## 项目克隆信息与文档图片

以下路径均位于 `/api/portal/v1`，需要登录，并在返回前重新核对项目读权限。`commit` 必须是完整 SHA。

| 方法/路径 | 作用与限制 |
| --- | --- |
| `GET /repos/:id/access?commit=SHA` | 返回 `available,commitSha,httpUrl?,sshUrl?,archiveUrl?,nativeLoginRequired?,reason?`。真实 Gitea 版本和项目地址必须匹配当前授权项目及已配置服务；不返回 token。ZIP URL 固定提交，指向 Gitea 原生页面，由其执行下载鉴权。样例环境返回 `available:false` 及原因。 |
| `GET /repos/:id/image?commit=SHA&path=PATH` | 读取当前用户有权访问的固定版本图片。仅 PNG/JPEG/GIF/WebP，校验文件类型、大小和内容签名，最大 1 MiB，拒绝符号链接及 SVG。返回正确图片 MIME、`Cache-Control: no-store, private` 与 `X-Content-Type-Options: nosniff`。 |

未登录返回 401，权限被撤销或项目不可读返回 404；无效版本或路径沿用参数校验错误，超限图片为 413，格式不支持为 422，上游地址/文件元数据异常为 502。门户没有整库 ZIP 字节代理接口。文档中的外部图片不会自动访问；库内相对图片使用上述受权限保护的图片接口。

## 项目发现与 Star 排行

`GET /repos` 与 `GET /workspace/repos` 新增可选 `sort=updated|stars|created|alpha` 和 `filter=all|owned|starred`，默认仍为 `updated/all`。排序和过滤在上游分页前应用；`owned` 和 `starred` 始终绑定当前登录用户，不接受其他人身份。校内范围仍强制公开项目。非法或重复排序/筛选值为 400。收藏与项目创建时间来自真实 Gitea；演示身份的收藏为明确样例状态。

`GET /api/portal/v1/discovery/leaderboard?query=昵称或账号&page=1&limit=20` 需登录，`query` 最长 100，`page` 最大 10000，`limit` 最大 50，拒绝未知参数。返回 `items,total,page,pageSize,scannedProjects,rankedProjects,limited,asOf,viewer`；每项为 `rank,login,name,totalStars,projectCount,projects[{id,name,stars}]`。个人项目按当前公开范围累计，私有/组织/Bot 不计入；同分并列（1、1、3），按人过滤或分页前已确定名次。

最多扫描 500 个公开项目，上限或并发可见性变更会置 `limited:true`，前端必须明确局部统计。项目权限在扫描结束后重新读取，最终再次检查登录身份；统计时间预算 25 秒。畸形数据失败为 502，超时 503，身份变化 409，未登录 401。没有跨用户权限缓存，没有 Star 历史增长指标。本轮仅接入本地服务，现有线上体验包尚未包含新接口。

## 仓库导入、模板、转移与删除/恢复

新增13个生命周期接口、严格确认与持久化操作日志，完整请求/响应、默认关闭配置、权限、并发和不确定写入规则见 [backend-repository-lifecycle.md](backend-repository-lifecycle.md)，样例见 [repository-lifecycle.examples.json](contracts/repository-lifecycle.examples.json)。导入为白名单公开 Git 历史，不是外站协作数据迁移；普通删除为显式门户回收站，原生同一仓库 ID 保留供恢复；永久 DELETE 单独双确认且不可产品内恢复。恢复保持私有。原生全渠道撤权、生产出网/配额与灾备签收不能由本 API 验证替代。

## 2026-11-10 协作写入补充

新增独立默认关闭的正式 Release 发布、单条通知标已读、owner-only 组织/团队管理及同意绑定邀请、直接跨 Fork 普通合并。完整接口、精确 OAuth scope 替换、邀请持久化和恢复规则见 [协作写入契约](backend-management-writes.md)。基础只读接口继续保留；历史章节中的“尚未开放写入”描述对应当时批次，不覆盖本次独立开关。原生 Release/通知/组织设置和目标 base 无 CAS，不能把读回当事务锁。外部仓库导入仍默认关闭，未做生产启用。
