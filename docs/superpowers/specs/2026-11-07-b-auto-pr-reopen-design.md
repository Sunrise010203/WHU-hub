# B：用户明确确认后重新打开原自动 PR

日期：2026-11-07。状态：本文已由用户确认，进入实施与验证；实际结果另见同日 reopen 证据文档。用户已确认：关闭但未合并的自动 PR，下一次上传前由用户明确确认重新打开原 PR，保留草稿和审核记录。本文将该行为限定为一个独立的元数据操作，供实现前审阅。

## 1. 范围与方案取舍

采用独立 reopen 操作，不把上传与重新打开捆绑成一次请求。这样用户可以先核对并恢复审核，再读取最新状态、单独提交文件；重新打开失败或不确定时，没有文件写入需要补偿。

不采用上传时静默 reopen，也不采用新建替代 PR/后缀分支或重置旧分支：前者跳过用户确认，后者改变历史或产生重复记录。

本切片只处理 closed 且 merged=false 的当前用户固定分支 PR。已合并后的新周期、孤立分支、已删除草稿分支、多个候选/身份不一致等仍拒绝自动处理。不会修改 A 的页面、C 的部署、真实 .env 或其它已有改动；不提交或推送 Git 变更。

## 2. 请求与返回

新增 `POST /api/portal/v1/repos/:id/auto-pr/reopen`。

```ts
interface AutoPrReopenRequest {
  number: number;
  baseBranch: string;
  baseSha: string;
  draftSha: string;
  confirm: true;
}
```

- 五个字段均必填，拒绝未知字段、非对象、无效编号、非完整 SHA、confirm 缺失/false；不接受 files、用户名、branch、state 或权限覆盖字段。
- baseBranch 必须仍是仓库默认分支，baseSha 为用户核对的当前默认分支 SHA，draftSha 为用户核对的当前草稿 SHA，number 为用户确认的原 PR 编号。
- 成功200返回现有 `AutoPrState`，state=open，pull.number 不变，draftSha 不变。现有 GET、上传接口及其响应结构不变。
- 重新打开不依赖 Git CLI 或追加开关；沿用 Gitea 模式、`WEB_WRITE_ENABLED`、`AUTO_PR_ENABLED` 开关，以及会话、CSRF、Origin、维护模式和当前仓库写权限。请求体上限8KiB，无查询参数。
- `confirm:true` 是客户端明确操作的契约，不是额外权限凭证；A 必须在用户确认后才发送，不能由轮询或上传失败处理自动触发。

## 3. 读写流程

1. 严格校验请求；获取当前 OAuth 身份与仓库，拒绝只读、归档、空仓库、禁用 PR。
2. 复用自动 PR 的有界完整列表和固定分支规则，确认当前选择的 PR 编号、作者、同仓库 base/head、默认分支身份，以及 closed、未合并、分支存在且 SHA 匹配。不得仅凭请求提供的编号 PATCH 任意 PR。
3. 以原生 PR detail 和分支读取核对当前状态、草稿和默认分支 SHA；发送前再次复核目标及会话/仓库/写权限。审计 started 失败时不写入。
4. 只发一次当前用户 OAuth 的原生 `PATCH /repos/<owner>/<repo>/pulls/<number>`，请求内容仅 `{state:'open'}`。不写文件、分支、评论、审核或新 PR。
5. 验证 PATCH 响应和独立读回：同一用户/仓库/PR/分支、open 且未合并、草稿 SHA 和默认分支 SHA 不变。返回前再次核对授权，记录完成审计。appendSupported 按现有追加配置求值；追加不可用不妨碍重新打开。
6. 已经 open 的请求返回409，不把重复请求伪装为本次 reopen 成功。成功后用户需要重新读取/核对状态，才能另行上传。

审计包含事件、仓库、用户、PR编号、分支和草稿 SHA，不记录代码内容或 OAuth 凭据。

## 4. 错误与原生并发边界

- 400 `INVALID_AUTO_PR`：结构或显式确认无效。
- 403 `INSUFFICIENT_PERMISSION`：无写权限；撤权不可访问沿用404；归档等沿用422 `REPOSITORY_READ_ONLY`。
- 409 `STALE_DRAFT` / `STALE_BASE`：发送前观察到 SHA 过期。
- 409 `AUTO_PR_CHANGED`：编号、身份、分支或状态已经变化（包括已打开）。
- 409 `AUTO_PR_RECOVERY_REQUIRED`：已合并、没有可恢复草稿/原 PR 等超出本切片的情况。
- 原生 PATCH 开始后，超时、响应不一致、独立读回/权限/审计失败统一503 `AUTO_PR_REOPEN_OUTCOME_UNKNOWN`：审核可能已经打开，不能自动重试、自动关闭、重置/删除分支或创建替代 PR；应 GET 并人工核对。

**不宣称原生状态 CAS。** 现有 Gitea PR PATCH 不是带 expected SHA 的 Git ref CAS。发送前的读取不能锁住原生客户端：预检与 PATCH 之间的变更可能已发生，能在读回发现的变化返回不确定结果；不能保证检测所有状态往返变化。此接口绝不移动 Git ref，因此不会因为 reopen 覆盖任何文件或提交。两个并发确认也不会生成新 PR/提交，但不承诺只有一个原生元数据 PATCH。Git 文件追加仍走上一轮真正的显式 lease。

## 5. 验证与交接

- 单元/路由：明确确认、严格输入、当前用户固定 PR、SHA/编号/merged/删除分支/默认分支改变、重复操作、只读/撤权/维护/CSRF/开关、前后审计失败和 PATCH 后未知结果；断言唯一写请求只能是原 PR 的 state=open，不出现分支/文件/PR创建写入或自动补偿。
- 真实隔离 Gitea + 浏览器 OAuth：普通协作者关闭并显式重新打开自己的 PR，保持编号、提交、评论/审核记录和 main；随后使用已有 lease 路径追加仍归原 PR；旧 SHA、merged、只读、撤权拒绝；真实已应用 PATCH 丢失响应为503且不重试、不回关。
- 为 A 增补确认请求、成功和不确定结果夹具，更新 API 和 B 交接文档；不修改 UI。
- 执行服务端测试、构建和有明确 scope 的真实 reopen 联调；需要时重跑既有追加/默认关闭切片。历史549测试/93浏览器/29组全量结果保持历史身份，不冒充新增 reopen 的结果。

## 6. 评审结论

方案只增加一个明确确认的非 Git 写操作，不扩展已有上传请求，不引入第二套 PR 状态库、锁服务、分支重置或恢复后台任务。用户确认本文后再编写实施计划和代码。
