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
| `GET /repos/{id}/branches` | `{items:string[]}` | 可读 |
| `GET /repos/{id}/members?page=1` | `PageResult<Member>`，直接协作者 | 管理员 |
| `PUT /repos/{id}/members/{login}` | `{permission:read|write|admin}` → `{ok:true}` | 管理员，不能修改所有者 |
| `DELETE /repos/{id}/members/{login}` | 无请求体 → `{ok:true}` | 管理员，不能移除所有者 |
| `GET /repos/{id}/issues` 或 `/pulls` | `state=open|closed|all&page=1` → `PageResult<Discussion|PullRequest>` | 可读 |
| `POST /repos/{id}/issues` | `{title,body?}` → `Discussion` | 可读，Gitea 再授权 |
| `POST /repos/{id}/pulls` | `{title,body?,base,head}` → `PullRequest`；当前仓库的不同分支 | 写入 |
| `GET /repos/{id}/{issues|pulls}/{number}` | `Discussion` 或 `PullRequest` | 可读 |
| `PATCH /repos/{id}/{issues|pulls}/{number}` | `{state:open|closed}` | 作者或写入成员；已合并不能重开 |
| `GET /repos/{id}/{issues|pulls}/{number}/comments?page=1` | `PageResult<Comment>` | 可读 |
| `POST /repos/{id}/{issues|pulls}/{number}/comments` | `{body}` → `Comment` | 可读，Gitea 再授权 |
| `GET /repos/{id}/pulls/{number}/diff` | `head=<40位SHA>&base=<40位SHA>` → `{text}`；取 Diff 前后核对版本 | 可读 |
| `GET /repos/{id}/pulls/{number}/reviews?page=1` | `PageResult<Review>` | 可读 |
| `POST /repos/{id}/pulls/{number}/reviews` | `{event:APPROVED|REQUEST_CHANGES|COMMENT,body,commit:<headSHA>}` | 可读，Gitea 再授权；禁止自身批准/请求修改 |
| `POST /repos/{id}/pulls/{number}/merge` | `{method:merge|squash|rebase,head:<40位SHA>}` → `{ok:true}` | 写入；不得强制合并，保留分支保护/检查 |
| `GET /repos/{id}/commits?ref=main&page=1` | `PageResult<Commit>` | 可读；SHA 链接固定版本代码 |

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
