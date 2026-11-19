# 原生 PR 草稿接口（本地候选）

仅 B 后端/API；未部署、未启用生产功能，也未改 A 前端。独立开关 `WEB_NATIVE_PR_DRAFTS_ENABLED` 只接受 `true` / `false`，缺省关闭，不依赖旧审核开关。演示模式不模拟可靠草稿，OAuth 沿用原四 scope。验收结论以 [R01 唯一摘要](evidence/2026-11-17-r01.md)为准。

## 客户端初始化与写入

仓库 ID 与 PR number 来自正常项目/PR 导航，不需要提前配置原生 PR ID。

| 方法 | `/api/portal/v1/repos/:id` 下路径 | 用途 |
|---|---|---|
| GET | `/pulls/:number/draft-state` | 获取当前独立草稿状态、原生 selection/context/version 与完整双 head |
| POST | `/pulls/:number/draft-state/preview` | 明确转换预览，无原生写入 |
| POST | `/pulls/:number/draft-state` | 提交同一明确转换 |
| GET | `/pull-drafts/context?headRepoId=…&baseBranch=…&headBranch=…` | 获取当前来源、分支与完整双 SHA；不创建 PR |
| POST | `/pull-drafts/preview` | 明确创建草稿预览，无原生写入 |
| POST | `/pull-drafts` | 原生同事务创建为 draft，成功 201 |

状态读取返回 `capability: "independent-pr-draft-v1"`、`selection`、`issue_id`、`index`、`context_id`、`draft`、`draft_revision`、`legacy_wip`、`merge_blocked`、`merge_intent_pending`、`is_closed`、`has_merged`、`can_transition`、`head_commit_id`、`base_commit_id`、`nonAtomic:true`。不返回正文、标题、隐藏审核、完整仓库元数据或凭据。

转换 input 必须完整提供以下七项；不得从标题、旧 PR 的 draft 投影或缓存猜测：

```ts
{
  selection: state.selection,
  expected_context_id: state.context_id,
  expected_draft: state.draft,
  expected_revision: state.draft_revision,
  draft: !state.draft,
  head_commit_id: state.head_commit_id,
  base_commit_id: state.base_commit_id
}
```

创建 input 必须提供 `headRepoId, baseBranch, headBranch, baseSha, headSha, title, body, draft:true`。前五项来自当前 context。标题 1–200 字符且不可全空白/含换行，正文最多 65536 UTF-8 bytes；保留明确输入字节，不自动裁剪。仅新草稿入口拒绝 false/缺省 draft，不改变既有普通 PR 创建流程。同库来源发送明确分支，跨库发送完整 `owner/repo:branch`，防止按 owner 猜中别的 Fork。

两类 preview 都直接接收 input，返回 `{capability,revision,nonAtomic:true}`。正式提交接收严格包装：

```ts
{ input, expectedPreview: preview.revision, confirm: true, nonAtomic: true }
```

必须使用当前会话、同源 Origin、有效 CSRF。额外/缺失字段、重复 JSON key、非法 UTF-8、尾随 JSON、非明确确认均拒绝；请求上限 256 KiB。除 context 的三个 query 外不接受 query。维护期间只允许当前授权下读取，不能预览或提交。

## 状态与失败边界

- 独立 draft/revision 持久化在原生 PR 行。创建首次 INSERT 即 true/revision0；转换使用原生 CAS，成功恰好 +1。预览绑定 actor/token/grant/origin、双仓 incarnation/权限、完整真实祖先链、原生 PR/Issue/选择/状态/context/revision、双 SHA 及明确载荷。
- 原生能力必须明确支持 atomic create / versioned transition；没有能力不降级为标题 WIP 或先创建 ready 再转换。真实间接、同库及共同根 sibling Fork 不被强制缩成 owner 的直接 Fork。
- `merge_blocked` 仅表示 `draft || legacy_wip`，**不是所有合并保护的汇总**。显式 ready 不改标题，因此旧 WIP 可继续阻止合并。任何未决 merge intent 都不能由转换清理。
- GET 不写。关闭/归档后只要当前授权及 refs 仍允许，可以历史读取，但不能转换；原生最后授权/refs 校验仍为最终裁决。
- 每次确认最多一个原生 POST。发送之后的拒绝、响应丢失、状态证明不符、读回变化、撤权/退出、审计失败统一返回 HTTP503、`outcome:"UNKNOWN"`。结果可能已落库；只能只读核对同一 PR，创建不明时先在原生 PR 列表识别实际创建项。**不得自动重发、删除补偿、改标题或清理意图。**
- 原生数据库状态转换/插入事务不等于 Git/DB、权限变更、Portal 审计的跨系统原子事务；审计不是 outbox。固定 SHA 可为小写完整 40 或 64 hex，不能用短 SHA。

类型见 `shared/native-pr-drafts.ts`；执行与剩余验收见 [实施计划](plans/2026-11-19-native-pr-draft-state.md)。学校统一登录仍排除。
