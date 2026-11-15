# 直接 Fork PR 标题/正文编辑（显式非原子）

这是 F06 的限定业务能力，不是安全审核提交、合并、同步、分支写入或完整 PR 生命周期。Gitea 唯一数据源，无新 UI、表、缓存、依赖或 scope；仅本地提交，不 push/合 main/部署。

## 开关与契约

`WEB_FORK_PULL_CONTENT_ENABLED=false`，严格 true/false，依赖 `WEB_DISCUSSION_CONTENT_ENABLED=true`。不启用 Fork 创建、审核、合并、同步或其它开关。既有 `/content` 仍拒绝跨 Fork；同仓与普通 Issue 行为、旧 payload/输出不改。

新路径 `/api/portal/v1/repos/:id/pulls/:number/fork-content`：

- GET/HEAD → 既有 `DiscussionContentSnapshot`：`{discussion:PullRequest,revision,nonAtomic:true}`。
- PATCH → 同形新快照，输入 `{expectedRevision,confirm:true,nonAtomic:true,title,body}`。只接受这五字段；不接受客户端 native content_version、state、base/head、allow_maintainer_edit、metadata、force、URL 或命令。
- title 在 trim 前最多 200 UTF8 字节，trim 后非空；body 最多 32768 UTF8 字节，保留换行/空白，拒绝控制符/非法 Unicode。64KiB HTTP bodyLimit、query 为空、规范正整数 id/number，GET/HEAD 无正文和 transfer-encoding。全局 Origin/CSRF、维护模式、会话守卫沿用。
- 已登录真实 Gitea 才可用；匿名 401、关闭 503、已登录 Demo 422。所有响应 no-store/private，成功 HEAD 无正文但执行完整核验，不用于低成本轮询。

返回既有 PR 编辑资料，不返回邮箱、原生 URL 或自由原生对象。title/body/author name/ref 按不可信文本/受控 Markdown 展示；不自动执行 HTML/外部内容。此接口不是只读 PR 详情：**获取编辑快照也必须作者或目标仓库 write**。

## 两端权限与版本绑定

两端都必须由当前用户通过统一门户 repository access 读取，沿用回收/隔离/不可用拦截，不能绕过应用生命周期守卫。源仓库为目标的直接 Fork，身份/owner ID/login/name、相同 visibility、fork/parent、非归档必须明确有效；源或目标不可访问 404，任一归档 409，目标 PR 单元关闭 422/缺失 502。不要求源仓库 write，也不以源仓库 write 替代目标授权。

目标仓库 read 的 **PR 作者**可编辑；非作者必须目标仓库 write，无需目标 admin。原生 `allow_maintainer_edit=false` 不阻止该标题/正文权限，它不等于源分支维护者写权；本接口不改变它。源仓库 write 但目标 read 的非作者仍 403。

支持 open 和 closed 但未合并 PR；同仓与 merged 422，不走 Issue alias、更改状态或隐式重开。固定/刷新两个 identity 对象均绑定 actor ID/login/token/精确受支持 grant；scope 顺序变化允许，支持 grant/token 变化 401、缺失或额外/重复 scope 403。真实验收为原四 scope，不增加权限。

revision 绑定 actor digest、两端仓库身份、PR 原生 ID/编号、title/body/作者/状态/创建和更新时间、两端 ref/完整 SHA、merged、labels/assignees ID 集、milestone ID、锁标记、allow_maintainer_edit 与原生 content_version。mergeable 是派生状态，不绑定；不是所有 PR 原始字段或整个 Git 历史的快照。

新路径 PR GET 和 PATCH 确认使用 bytes 严格 UTF8 JSON 解码；统一 repository access 仍沿旧 adapter，不声称所有旧仓库 JSON 都变成原始字节解析。坏版本/ID/字段/ref/UTF8 502，不截断或以替换字符成功。权限/身份变更、双预检或 revision 不一致时在派发前拒绝。

## 原生 content_version 不是可靠 CAS

**实测推翻了原子性假设：** 错误 If-Match 仍原生 201；错误/过期 content_version 在顺序调用下 409，正确值 201 并 +1。但一次实际同时提交相同版本的两个仅title请求均 **201**，存储版本完全未前进，存在覆盖。首次并发门禁断言失败完整保留；后续某次 [201,409] 不能抹掉该反例。原子 content-version 门禁明确 **NO_GO**。

另行补测与产品完全一致的title/body/content_version三字段并发，首次完整三字段并发实测[201,409]；不能用title-only探针冒充产品字段的完整并发验证。另用外部title-only修改（版本不变）后携带旧version的三字段编辑，实测仍201并覆盖外部标题，因而跨原生通道的完整编辑原子保证仍不成立。新路径仍将服务端已核对的 content_version 作为尽力过期检查发送；只派发一次目标 PR PATCH，字段恰为 title/body/content_version。它减少已过期请求，不保证并发防覆盖、原子授权/归档隔离、ABA 或持久幂等。要求不能丢失任何并发编辑的环境不得启用；A 必须明确展示非原子限制，不能把 confirm/nonAtomic 当互斥锁。

原生 201 后核对返回/存储内容、同一原生 ID、两端版本/身份、上述选择性 metadata/allow_maintainer_edit 保留及 content_version 精确 +1；再次检查作者/目标 write 与双仓当前资格。成功才写既有 ID-only 审计 `discussion.content.edited`，detail=`pulls:<number>:non-atomic`，不记录正文/title/token。

**任何派发后异常均未知 503 `DISCUSSION_CONTENT_UNCERTAIN`**，包括原生 409、非 201/网络、坏确认/回读、版本增长不符、metadata/refs/SHA/身份变化、晚期撤权/归档/退出或审计失败。可能已修改，禁止去掉版本条件重发、自动重试、回滚或补偿；当前仍有两端授权时人工只读核对，撤权/退出后停止读取。原生通知/提及不可撤回，标题前缀可能影响原生草稿展示语义；本接口不提供独立 draft 状态机。

## 运行与交接

最多快照 11 个固定资源 GET，编辑 33 GET＋1 PATCH，另有多次当前身份 API 核验；单次上游超时/容量限制仍生效。无整体 deadline、取消、全站并发/速率或生产容量签收。refs 保留为隔离验证结果，本接口不额外枚举全部 Git refs 或冻结仓库。

双仓顺序观察仍有最后复核后变化、ABA、跨原生通道竞态；有版本字段也不能承诺完全防覆盖或原子撤权。A 清旧编辑器与 revision（退出/换身份/404/409/失败），503 不认领成功、不自动恢复旧内容。C 在非作者/容量/生产签收前保持关闭。

[本批验证回执](evidence/2026-11-14-fork-content.md)。新增 1 个限定能力，累计 56 子项，不是 56 完整包。merged/非直接 Fork 内容、安全审核提交 NO_GO、完整线程/suggestion、团队审核人、独立草稿/冲突、可靠防覆盖和全部其它 B 缺口仍保留；学校 SSO 排除。
