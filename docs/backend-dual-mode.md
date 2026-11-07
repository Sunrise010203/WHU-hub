# B → A/C：轻量/专业双模式后端交接

日期：2026-11-07。**本文件限定双模式分工书的 B 后端、文本写入及明确恢复，不代表整个 GitHub 对标路线完成、A/C 签收或生产启用。** 不修改前端、部署、已有 .env 或历史 Gitea。接口不接受 UI 模式作为权限依据。

## 1. 工作台统一聚合（B-01）

`GET /api/portal/v1/workspace/repos?scope=mine|campus&query=&page=1&limit=12`

- 已登录，沿用列表筛选，page 1–10000、limit 1–20；未知/重复参数拒绝。两种模式共用 `WorkspaceRepositories`。
- 每个 item：`repository` 原契约；`scenario` 原生 topic 推导或 null；`visibilityLocked`；默认分支 `branch` 和 `latestCommit`；`collaborators` 管理员可读的首批最多20个用户，非管理员为 null（**不是无人协作**）；`reviews` 首批 open PR，保留 hasMore。
- 空列表是正常200。空仓库的 branch/latestCommit 为 null，reviews 空。禁用 PR 的项目不请求审核列表。上游故障原样返回安全错误，不伪装空列表；归档状态随 Repository 返回。
- 数据来自当前用户可访问的 Gitea 原生 API，无独立协作数据库。返回前复核会话、项目和权限；多仓库聚合不是跨仓库事务快照。
- 管理员协作者列表只是头像预览，不是完整成员管理列表；缺少头像 URL 时 A 使用现有首字母头像，不请求外部图片。

## 2. 创建场景和私有锁（B-04）

`POST /repos` 在原 `{name,description?,visibility}` 上可选 `scenario:'coursework'|'research'|'personal'|'open-source'`。未指定保持旧行为；后三种保留明确传入的可见性，不擅自默认公开。

- coursework 强制 private，即成员可见；不信任前端隐藏的单选框。原生创建请求第一步已经是 private，标记失败不会暴露课程作业。
- 场景存在原生 topic `luojia-scenario-<scenario>`；创建后设置并读回验证。不新增门户仓库库。创建及场景设置是多步操作，失败可能残留已创建项目：503 `REPOSITORY_OUTCOME_UNKNOWN`，先核对同名项目，不能自动重试或删除。
- `PATCH /repos/:id/settings` 不接受 scenario；每次读取原生 topics，有 coursework 标记则拒绝 campus：403 `COURSEWORK_VISIBILITY_LOCKED`，允许私有重命名。不改已有无场景仓库。
- **边界：** 具备原生 topic 修改权限的用户可以移除标记，原生管理员本身也可直接修改可见性；此锁约束门户创建/设置链路，不是不可撤销的全平台保密策略。需要校园级不可绕过锁时，须 C 配置原生权限/策略；本次不作此保证。

## 3. 网页原子写入（B-02）

沿用 `POST /repos/:id/changes` 与 `WebChangeRequest/Result`，新增归档仓库显式拒绝；仍需 `WEB_WRITE_ENABLED=true`。完整 SHA、新建专用分支、一次多文件 create/update/delete、写后校验父版本和完整目录。权限/CSRF/维护/原生保护继续生效。默认分支不变，不直写现有分支、不强推、不在未知结果后重试。

仍限 1–8 个 UTF-8 文本文件，各48KiB、新内容累计192KiB、请求1MiB、完整树少于1000项；不是通用二进制/大文件上传。沿用现有路径、符号链接、子模块和工作流文件限制。详细边界见 `backend-web-write-contract.md`。

## 4. 轻量自动 PR 与同 PR 安全追加（B-03 增量交付）

仅 `MODE=gitea`、`WEB_WRITE_ENABLED=true` **且** `AUTO_PR_ENABLED=true`（默认关闭）可用。使用当前用户 OAuth，不收 admin token、用户名、author、branch 或 force 字段。

`GET /repos/:id/auto-pr` → `AutoPrState`：

- 固定 branch=`auto-pr/<当前登录名>`；`draftSha` 当前完整 SHA 或 null；`pull` 原 PullRequest 或 null。
- state=`none|open|orphaned|closed`；`appendSupported:boolean`。默认 false；仅追加开关打开、当前项目可写、原生 Git v2 支持 filter 且本机 Git 可用时返回 true。closed/orphaned、只读、归档、空仓库或禁用 PR 均 false；这不是未来写入必然成功的保证。
- 读取最多500条 PR记录，超出拒绝，不在截断结果上判断“无 PR”；身份冲突、多个 open PR 或分支/PR SHA 不一致返回409。无 open 时选择编号最大的历史 PR，不依赖更新时间排序。原生删除分支后 `head.ref` 可能变成 `refs/pull/<number>/head`，只有其原生 label 精确等于本人固定分支时才规范化；仍保留 closed 历史，不能误判 none 后隐式重开新周期。

`POST /repos/:id/auto-pr`：

```ts
{ baseBranch: string, baseSha: string, draftSha: string | null,
  message: string, files: WebChange[] }
```

- 首次 draftSha 必须 null；baseBranch 必须是默认分支，baseSha 必须是用户核对的完整 SHA。message 1–200字符、单行；文件限制同网页写入。不是 multipart 上传。
- 首次成功201 `{change:WebChangeResult,pull:PullRequest,appendSupported:boolean}`：固定分支、一次原子多文件提交、当前用户创建同仓库 PR，核对父提交/目录/PR/SHA/授权。不会自动合并。
- 旧草稿 SHA：409 `STALE_DRAFT`；旧默认分支 SHA：409 `STALE_BASE`（首次及追加流程）。
- 已有 open PR 且 SHA 匹配：默认仍是503 `AUTO_PR_APPEND_UNAVAILABLE`；额外启用 `AUTO_PR_APPEND_ENABLED=true` 并满足安全前提后允许同分支、同 PR 追加，**不新建后缀分支**。
- 上传遇到孤立分支、已关闭/合并历史仍是409 `AUTO_PR_RECOVERY_REQUIRED`，不会静默重新打开、删除、重置或新建后缀分支。关闭未合并走独立 reopen，已合并新周期和首次孤立恢复走下面独立 cycle/recover；不支持的情况仍需原生核对。
- PR阶段超时/返回不一致：503 `AUTO_PR_OUTCOME_UNKNOWN`；文件可能已成功提交，PR也可能已创建。重新 GET 状态并人工核对，禁止盲目重发。审计只记身份、仓库、分支、SHA，不记代码。

### 安全追加的 SHA 与失败语义

- POST 路径和请求结构不变；`baseSha` 是用户核对的**当前默认分支 SHA**，`draftSha` 是用户核对的**当前草稿完整 SHA**。update/delete 的旧内容以 draftSha 而非 main 为准。
- 新提交只有一个父节点，精确等于 draftSha；原生 Git 一次 `push --force-with-lease=refs/heads/auto-pr/<login>:<draftSha>` 做整分支 CAS。虽使用 lease 参数，构造的历史始终快进，绝不构造覆盖历史的提交。
- 201 返回的 `change.baseSha` 是**前一个草稿 SHA**（新提交的父版本），不是请求的 main SHA；pull.number、branch 不变，pull.headSha=change.commitSha。不合并、不 rebase。
- 推送前复核同一账号/项目、写权限、默认分支 SHA、同一 open PR 和草稿 SHA；推送后复核完整目录、父节点、分支及同一 PR。审核关闭与 Git ref 更新之间没有跨系统事务：关闭发生在推送前则停止，发生在推送后则503 `WRITE_OUTCOME_UNKNOWN`，可能已写入。
- 原生明确 stale lease / no-op 为409 `STALE_DRAFT`；预推送 PR 状态变化409 `AUTO_PR_CHANGED`；原生明确保护/权限/ref 拒绝409 `GIT_WRITE_REJECTED`（两个客户端都通过预检后竞争 ref 锁也可能返回此码）。都不覆盖赢家。
- 新增内容完全无变化422 `NO_CHANGES`；原生账号无合法提交邮箱422 `GIT_IDENTITY_UNAVAILABLE`；Git 运行时故障503 `GIT_RUNTIME_UNAVAILABLE`，缺少 filter 等前提503 `AUTO_PR_APPEND_UNAVAILABLE`。
- **推送启动后的超时、断连、未知输出、写后复核/审计失败统一503 `WRITE_OUTCOME_UNKNOWN`**：不声称明确失败，不重试、不删远端分支、不回滚、不创建新 PR。A 应重新 GET 并提示人工核对；不要自动换 SHA 重发。

### 用户明确确认后重新打开原 PR

`POST /repos/:id/auto-pr/reopen`，输入严格为 `{number,baseBranch,baseSha,draftSha,confirm:true}`，五项必填，number 为正整数、SHA 为完整提交号。请求体最多8KiB，无 query，不收 files/用户名/branch/state。成功200返回现有 `AutoPrState`，state=open、同一个 PR 编号和草稿 SHA；不同时上传、不创建替代 PR、不移动/删除/重建分支，保留原评论及审核记录。

- 仅限当前用户 `auto-pr/<login>` 的同仓库、closed 且未合并 PR。原生 detail、完整有界列表、实际默认/草稿分支 SHA 与当前账号/项目/权限在发送前后复核。不是任意 PR 管理入口，管理员不能通过这个入口选择他人的自动 PR。
- 沿用 Gitea + WEB_WRITE_ENABLED + AUTO_PR_ENABLED、会话/CSRF/Origin/维护/写权限；没有新开关，不依赖 Git CLI 或 AUTO_PR_APPEND_ENABLED。返回的 appendSupported 仍按原有追加配置求值，即重新打开成功也可能不能网页追加。
- `confirm:true` 只表达明确操作，不是权限凭证。A 必须先展示确认并由用户触发；轮询、普通上传及503处理不得自动发送。成功后重新读取/核对状态，再由用户单独提交上传。
- 缺少/无效确认400 INVALID_AUTO_PR；无写权限403、撤权404；已打开/编号/身份变更409 AUTO_PR_CHANGED；旧 SHA409 STALE_BASE/STALE_DRAFT；已合并/缺少草稿/原PR等409 AUTO_PR_RECOVERY_REQUIRED。删除分支不能借此重建。
- 原生 PATCH 请求只含 state=open，并且仅发一次。PATCH 开始后的超时、返回不一致、读回/权限/审计失败503 `AUTO_PR_REOPEN_OUTCOME_UNKNOWN`：原 PR 可能已经打开。先 GET 并人工核对，不自动重试、重新关闭或补偿。
- **原生 PR 状态 PATCH 没有 expected-SHA CAS。** 预检不能锁住原生客户端，读回能发现的变化报告未知；不承诺检测所有状态往返变化，也不承诺两个同时确认只有一个元数据 PATCH。不移动 Git ref，故不会覆盖文件/提交；文件追加仍使用真正的 Git lease。
- 审计事件 auto-pr.reopen.started/completed/uncertain，detail 保存分支和 PR 编号的 JSON，另记仓库/当前用户/草稿 SHA，不含代码、评论正文或凭据。

### C 的新增运行时交接（不代表已生产启用）

- 开关依次为 `WEB_WRITE_ENABLED=true`、`AUTO_PR_ENABLED=true`、`AUTO_PR_APPEND_ENABLED=true`，三者默认关闭；本轮没有修改真实 .env。可选 `AUTO_PR_GIT_PATH` 必须是运维配置的绝对可执行文件路径，不来自 HTTP 请求；未提供时执行 PATH 中的 git。追加开关非法值导致启动失败。
- 需安装支持 protocol v2 / partial clone 的受维护 Git，并确保当前用户 OAuth Bearer 对原生 HTTP Git 有效。目标服务必须声明 v2 fetch filter；不支持时不退回全仓库下载。源站必须 HTTPS（回环测试例外）、无 URL 凭证或子路径；无重定向；Git 固定 HTTP/1.1，并对每次请求发送 Connection: close，避免 libcurl 在复用连接丢失响应后透明重放 receive-pack POST。
- 临时 bare 仓库，无 checkout，无仓库脚本/自定义 hook/filter/signing/全局 Git config/凭证助手/继承代理和 trace。OAuth 仅传入隔离子进程的源站限定 HTTP header 环境变量，不进入 argv/URL/配置文件/日志/响应；同 OS 账号/管理员仍需按服务安全边界隔离。
- 浅层 blobless fetch 后仅 plumbing 写 index/tree/commit；保留文本预算和完整树预算。单命令30秒、bare 会话累计60秒、stdout+stderr 2MiB上限，超限终止进程树；临时目录仅清理本次生成路径。过滤回退警告立即终止。预算不等价于容器级磁盘/网络配额，生产隔离仍属 C。
- 原生授权、receive-pack 分支保护为最终裁决；不借用管理员/PAT/服务账号写入。能力布尔值不表示可绕过保护。

**明确禁止/不自动处理：** 关闭后的静默重启、删除未合并分支的自动恢复、隐藏原生新增草稿提交、未知结果自动重发/回滚，以及 A 的交互、C 的生产部署/隔离。contents API 的 blob SHA 仍不是整分支 CAS；仅对 Git lease 路径开放已有分支写入，不改为先读 head 再调用 contents。

### 已合并后的明确新周期

`POST /repos/:id/auto-pr/cycle`，严格输入 `{number,baseBranch,baseSha,draftSha,message,files,confirm:true}`，无 query、1MiB。201 返回现有 `AutoPrResult`。需现有三个写入/自动 PR/安全追加开关和 Git/filter 前提，无新开关。

- number 必须是本人固定分支上编号最大的、closed 且 merged 的原审核；baseSha 是当前 main，draftSha 是当前固定分支 SHA，分支确已删除时显式 null。参数、文件/文本/路径/树预算与普通网页写入一致。旧 SHA409、状态/身份/编号变化409 AUTO_PR_CHANGED；未合并409 AUTO_PR_RECOVERY_REQUIRED；前提不足503 AUTO_PR_APPEND_UNAVAILABLE。
- 原生历史 PR 的 `head.sha` 会跟随复用分支，不能证明已审核版本。服务额外读取 `refs/pull/<number>/head`：已有草稿必须精确等于该原生已审核提交；外部新增草稿提交即使提供最新 SHA 仍拒绝，避免把未合并工作藏在 main 树下。缺少原生证明不降级。
- 新周期取当前 main 文件树加本次修改，保留 main 的其他文件。已有草稿不等于 main 时生成**一个 main 树基线桥接提交（父：旧草稿、main）＋一个单父普通内容提交**，一次 SHA lease push 后才创建新 PR。主分支不变，旧历史仍可达，无 force 改写。内容不能放进 merge commit，否则原生 rebase 可能跳过修改；真实验收核对 merge/squash/rebase 后完整树。
- 已删除的已合并分支用 expected-absent lease 创建，仅一个以 main 为父的内容提交；并发重建不能覆盖赢家。已有草稿恰等于 main 也只需一个内容提交。`change.baseSha` 始终为用户确认的 main SHA，**不一定是新内容提交的直接父节点**；直接父节点可能是内部桥接提交。
- 新审核编号变化、固定分支不变，随后普通上传继续追加到新审核。旧审核仍 merged/closed，评论/审核/原生历史 PR ref 和提交保留；不承诺历史 API 的动态 head.sha 展示不变。
- Git 推送后失败503 WRITE_OUTCOME_UNKNOWN；已推送、但 PR 阶段（含中间复核）失败503 AUTO_PR_OUTCOME_UNKNOWN。不重试、不删除分支、不回滚或重开旧 PR；GET 后人工核对。单个 Git ref 有真实 lease，PR 创建没有 SHA CAS，没有跨原生客户端/多实例的事务保证。推送成功但没有新 PR 时，需原生创建审核，不再次 cycle 上传。

### 首次孤立草稿的明确审核恢复

`POST /repos/:id/auto-pr/recover`，严格输入 `{baseBranch,baseSha,draftSha,title,confirm:true}`，无 query、8KiB、标题1–200字符单行。201 返回现有 `AutoPrState`，同草稿 SHA、state=open。仅限本人固定分支已存在、没有任何对应历史 PR 的 orphaned；已有历史必须走 reopen/cycle 或原生处理。

唯一原生写入是当前用户的一个 PR POST，不提交文件、不移动/创建/删除分支，不依赖 Git CLI 或追加开关。双 SHA/当前授权/项目身份在审计前后及 POST 前核验，POST 后独立读取列表、detail、heads 和授权。重复确认409 AUTO_PR_CHANGED；任何 POST 开始后的故障503 AUTO_PR_OUTCOME_UNKNOWN，不重试/回滚/补偿。native PR POST 本身没有 expected-SHA CAS，不能把预读当锁。

新增审计：auto-pr.recover.started/completed/uncertain；cycle 的 started/created/uncertain 为 Git 阶段，review-started/completed 为审核阶段，仅包含身份、仓库、SHA、分支/编号元数据。A 必须由用户明确触发这些恢复操作，不得通过轮询或失败处理自动发送。夹具区分 merged、merged+draftDeleted、cycle、recover 和未知结果；不是新增 UI。

## 5. A 的状态夹具 / C 的剩余边界

`docs/contracts/dual-mode.examples.json` 提供成功、空态、400失败、403、409、502、503未知结果、自动分支状态及冲突读回场景。`conflictReadback` 是测试设置，不是新错误字段；真实409后另取固定SHA文件，展示“保留现有/采用上传”仍须用户重新核对提交，**不能换SHA自动覆盖**。

现有 PR Diff/审核接口继续复用。服务端不输出虚假的自动合并冲突解决能力；追加能力必须通过真实前提检查。C 的秘密扫描、LFS/配额及生产运行隔离没有在本次补做；不要把本次文本接口作为安全上传全量方案。

## 6. 验证命令

`npm test`、`npm run build`、`npm run test:e2e`、`npm run verify:collaboration`。

`npm run verify:collaboration -- --auto-pr-lifecycle-portal` 运行真实 OAuth/Git 生命周期切片，scope=`AUTO_PR_LIFECYCLE_PORTAL_ONLY`；区别已应用 native PR POST 的测试层丢回复与实际 Git receive-pack 断连。最终结果及未签收边界见 `docs/evidence/2026-11-07-b-auto-pr-lifecycle.md`。

可用 `npm run verify:collaboration -- --auto-pr-reopen-portal` 运行真实 OAuth 重新打开切片（scope=`AUTO_PR_REOPEN_PORTAL_ONLY`）；其中响应丢失为测试传输层丢弃已应用的真实原生 PATCH 回复，不冒充真实 TCP 断连。新增验证记录见 `docs/evidence/2026-11-07-b-auto-pr-reopen.md`。

可用 `npm run verify:collaboration -- --auto-pr-append-portal` 仅运行显式开启追加的真实 OAuth/Git 切片，报告 scope 为 `AUTO_PR_APPEND_PORTAL_ONLY`；`--git-lease-gate` 是原生能力门禁，不等于产品验收。

可用 `npm run verify:collaboration -- --dual-mode-portal` 仅重跑新增真实联调切片；报告 scope 为 `DUAL_MODE_PORTAL_ONLY`，不代替全量回归。OAuth 验证兼容首次授权和已授权直接回跳。

新增 `scripts/verify-dual-mode.ts` 挂接原有全隔离协作脚本，创建临时作业仓库，实测真实 OAuth 场景锁、聚合、保护 main、原子中文路径提交、自动 PR、重复/追加拒绝及只读/撤权。其 `dual-mode-report.json` 保存在本次 `.runtime/phase2-isolated-*/`，不读取原有 .env 或数据库。模拟测试不代替原生并发能力证明。

上一轮结果：534项服务端测试、93项既有浏览器测试、构建及29组全量隔离协作验证通过；新增双模式5项真实检查通过。详见 `docs/evidence/2026-11-07-b-dual-mode.md`。这些是追加实现前的历史结果；当前追加验证见 `docs/evidence/2026-11-07-b-auto-pr-append.md`，不代表 C 安全/部署完成。
