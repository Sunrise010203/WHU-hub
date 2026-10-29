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

写会话请求发送 `X-CSRF-Token`，值取同一会话 `/me` 的 `csrfToken`，请求 `Origin` 必须等于 `PORTAL_ORIGIN`。不要从别的会话复用 token。会话暂存于服务端内存，最长 8 小时，重启后需要重新登录；当前实现不支持跨进程会话共享，正式多实例运行前需替换为受保护的共享会话存储。

Gitea 应用回调地址：开发为 `http://127.0.0.1:4180/auth/callback`；正式为 `${PORTAL_ORIGIN}/auth/callback`。配置的 scope 为 `read:user read:repository read:organization`。真实实例必须验证这些只读范围生效且写请求失败，不能只检查 OAuth 登录成功。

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

## 错误与资源限制

未登录返回 401；非法参数返回 400；无权访问的仓库按不存在处理，避免暴露项目名称；上游连接失败返回明确错误，不伪造成功数据。大文件和二进制内容使用 `content:null` 配合标记展示下载说明，不尝试执行或渲染用户代码。

每次真实模式请求使用当前用户令牌调用 Gitea重新核对权限。客户端不能通过 `userId` 或修改显示身份跨越授权。服务端不能缓存可绕过成员移除或撤回分享的项目内容。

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
