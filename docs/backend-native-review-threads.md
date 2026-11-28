# 原生线程与结构化建议门户

独立本地候选，`WEB_NATIVE_REVIEW_THREADS_ENABLED=false` 默认关闭；不启生产、不改 A 前端。原生必须明确提供 `review-threads-v1` 与 `review-suggestions-v1`，不推断旧评论为线程。完整验收与剩余工作只认 [R01 摘要](evidence/2026-11-17-r01.md)。

R01.3 已本地 B 后端/API VERIFIED / NOT_DEPLOYED：最终门户初始化→明确提交/建议、三轮独立完整 HTTP 竞争、实际响应丢失/重启恢复及完整贡献回归通过。不代表新线程 A UI、C 部署或完整 R01/B 验收。

## 客户端初始化

根路径为 `/api/portal/v1/repos/:id/pulls/:number/review-threads`，`:id` 是目标仓库 ID。登录后 `GET <根>/context`，不接受任何查询参数：

```json
{
  "selection": {
    "pull_request_id": 77,
    "base_repo_id": 10,
    "head_repo_id": 20,
    "base_branch": "main",
    "head_branch": "topic"
  },
  "commit_id": "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
  "base_commit_id": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
  "number": 1,
  "state": "open",
  "merged": false,
  "capability": "review-threads-v1",
  "suggestionsCapability": "review-suggestions-v1",
  "nonAtomic": true
}
```

`pull_request_id` 是原生 PR ID，不能猜成 URL number 或 Issue ID；即使尚无线程，也能从门户取得首次提交所需选择。白名单不含原生正文、URL、凭据或隐藏草稿。每次写入仍独立重新校验，context 不是写授权或原子快照。

当前用户、原四个 OAuth scope、目标/当前来源与真实 Fork 父链必须持续可读；返回前重查 PR 选择、作者、双 SHA、状态和仓库/身份/权限。维护期可读；关闭/归档的历史读取不要求写权限，不能借此创建或应用建议。所有响应禁止缓存。

## 读取与明确写入

类型见 `shared/native-review-threads.ts`（仓库相对定位）：

- `GET <根>`：线程 ID 游标页，参数 `after_id`、`review_id`、`limit`。
- `GET <根>/:thread`：固定锚点、revision 与评论页；续页须 `expected_revision`，可带 `after_id`、`limit`。
- `GET <根>/:thread/suggestions`、`GET .../suggestions/:suggestion`：结构化建议；集合续页同样绑定线程 revision。
- `GET <根>/:thread/suggestion-intents/:intent`：只读发现发布状态，绝不恢复或重新发布。
- `POST <根>`：此次明确的审核正文、事件、双提交与 old/new 多行范围集合，创建全新隔离审核。
- `POST <根>/:thread`：明确单项 `REPLY` / `EDIT` / `DELETE` / `RESOLVE` / `UNRESOLVE`，带选择与预期 revision；删除为保留 ID/父链的正文墓碑。
- `POST <根>/:thread/suggestions`：显式绑定 review/comment/content version、固定新侧 blob/行范围及 replacement；空字符串是明确删除内容，不是缺省值。
- `POST <根>/:thread/suggestions/:suggestion/apply`：当前来源代码写权限、固定完整来源 head 与精确 lease，原生保护继续生效。
- `POST <根>/:thread/suggestion-intents/:intent/recover`：明确证明式恢复，输入 `{}`；有读权限即可核对，不要求关闭/归档 PR 重开或移动任何 ref。

每个 POST 都有同路径加 `/preview` 的预览入口。预览发送具体 input；确认提交发送：

```json
{ "input": {}, "expectedPreview": "预览返回的64位revision", "confirm": true, "nonAtomic": true }
```

这里 `input:{}` 只适用于 recover，其它操作必须使用完整类型载荷。预览/提交不接受查询参数或多余字段；POST 受 CSRF、同源及维护守卫保护。旧版本、载荷、actor/token/grant/origin、仓库身份/父链/权限或 PR 选择变化须重新预览。

## 不可省略的边界

- 锚点不可重映射；过期状态明确返回，旧评论不是新线程。历史读取还要求原锚点来源仓库及其父链当前可读。
- 建议仅明确的新侧范围；不执行 Markdown、项目代码或仓库自定义驱动。固定 blob、范围和未选中字节由原生验证。
- 原生 POST 仅一次。派发后任何异常均 `503`、`outcome:"UNKNOWN"` / `NATIVE_REVIEW_OUTCOME_UNKNOWN`；不是“未应用”，不得自动重发、补偿、reset 或回滚分支。
- durable intent 为 `PUBLISHING` / `APPLIED` / `REJECTED`。GET 仅发现；显式 recover 只按实际 Git 证明判定，不能证明则仍待核对。
- 不承诺 Git/DB 原子、所有数据库/多服务器/跨 actor 并发、ABA 或持久请求幂等。审计只记操作 ID、SHA 和 revision，不记正文、替换内容或 token。
- v2 隔离单行审核使用[独立初始化接口与开关](backend-isolated-pull-review.md)，不依赖本线程入口。可信 PR draft 与可靠内容 CAS 仍属其它未完目标。
