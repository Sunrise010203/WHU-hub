# Issue 模板与选择器配置的有限生命周期管理

## 交付边界

在[完整有界源快照](backend-issue-template-sources.md)之上，提供单个 Markdown 模板、受支持 YAML 表单或选择器配置的创建、编辑和删除。不是普通文件编辑接口，不生成 PR，不提供新 UI，不表示完整 F08 或全 B 完成。学校 SSO 排除。

验收、源码冻结及失败记录见[历史回执](evidence/2026-11-16-issue-template-management.md)和[R02当前唯一摘要](evidence/2026-11-20-r02.md)；当前已补完整来源的默认关闭原生投影/legacy生命周期，R02.1原要求已本地B/API签收（非A/C或生产）；新增开关、legacy候选与选择结果见[统一消费契约](backend-native-template-projection.md)。仅本地提交；不 push/main、部署、启用生产，不修改真实配置或业务库。A/C 非作者与生产签收仍待。

## 开关和 API

- `WEB_ISSUE_TEMPLATE_MANAGEMENT_ENABLED=false`，独立严格布尔，启用依赖 `WEB_ISSUE_TEMPLATE_SOURCES_ENABLED=true` 和 `WEB_ISSUE_TEMPLATES_ENABLED=true`。
- 可选 `WEB_ISSUE_TEMPLATE_GIT_PATH` 必须为绝对可执行文件路径；默认 `git`。运行环境必须支持已验证的 Git partial-clone filter 与 GitHTTP。
- 不依赖或自动启用 generic web writes、auto-PR、表单提交、表单/配置读取开关；不会扩张既有生产 feature 批准清单。
- 原四个精确 OAuth scopes，不申请管理员或更宽授权；当前 write、非归档、非空项目且 Issue 单元启用。read 不能预览或提交；Demo 不模拟。
- 两个端点均为 `POST /api/portal/v1/repos/:id/issue-template-management/{preview|submit}`；无 query，wire body 上限 131072 字节，需正常 session/Origin/CSRF，响应 `no-store, private`。

先读取本人当前 `issue-template-sources`，将其 `revision` 作为 `baseRevision`：

```json
{
  "baseRevision": "64位源快照revision",
  "change": {
    "operation": "create",
    "path": ".gitea/ISSUE_TEMPLATE/bug.md",
    "source": "---\nname: Bug\nabout: Report a bug\n---\nDescribe the bug.\n"
  }
}
```

`operation` 为 `create|update|delete`；创建和更新必须有完整 `source`，删除必须没有。预览不启动 Git、不写入，返回固定默认分支/head、完整候选修改、派生模板或有效配置、独立管理意图 `revision`、`nonAtomic:true,historyRetained:true`。配置结果还包括 `selectedPath` 和 `editedSourceSelected`，明确影子源编辑与删除后的 fallback。

提交重发同一 `baseRevision/change`，另外提供预览 `revision` 作为 `expectedRevision`，以及 `confirm:true,nonAtomic:true`。不接受调用方 branch/ref、URL、commit message、作者或任意文件路径。成功返回新/旧 commit、分支、修改路径/操作、派生结果和新源 revision；不可用旧 revision 自动重试。

## 有限候选格式

- 只管理 8 个已证明候选目录下的**直接**文件：根 `ISSUE_TEMPLATE/issue_template` 以及 `.gitea/.github/.gitlab` 下各自大小写两种目录。文件名限定有界 portable ASCII，扩展名精确小写 `.md/.yaml/.yml`；拒绝设备名、嵌套和其它路径。
- 配置只识别 `.gitea/ISSUE_TEMPLATE`、`.gitea/issue_template`、`.github/ISSUE_TEMPLATE`、`.github/issue_template` 内 `config.yaml`、`config.yml`，顺序如前且每目录 yaml 优先。
- Markdown 必须有完整 LF/CRLF frontmatter，显式非空 `name`，描述支持 `about/description`，非空 `about` 优先，缺省/精确空串才回退 `description`（空白仍无效）；可选 `title/labels/assignees/ref`。保留 authored bytes，不重排或重写 YAML/换行。
- 表单显式 `name/body`，描述同样支持上述 `about/description`；缺省或精确空串字段 ID 按原生零基字段位置生成，生成后须唯一，最多 30 个字段，复用现有五种字段和展示属性受限校验。原生 Markdown 提示字段默认仅 form 可见，其它字段默认 form/content 可见；不是任意表单语言。
- R02.1当前本地开发已复用扩展numeric/regex、list、hide_label及字段/选项visibility投影；管理预览和发布前通过独立短命进程校验正则语法，无效422/资源不可用503，均不派发Git写入。具体规则与非OS沙箱边界见[规则契约](backend-issue-form-presentation.md)，不是整个R02.1签收。
- YAML 必须单文档 core schema、唯一字符串键、已知字段，无 anchor/alias/tag。拒绝未知/丢弃字段，避免“写入成功但原生静默忽略”。
- 配置 mapping 可省略键，缺省为 `blank_issues_enabled:true/contact_links:[]`；显式值仍严格校验 boolean/数组，null 和未知键拒绝，不代表支持任意空/null YAML 文档；复用严格 HTTP(S) URL 校验，链接需非空原生描述。删除首选揭露不受支持的 fallback 时，预写拒绝，不擅自修复/跳过它。
- 单源 32KiB、完整候选源集合 50 文件/256KiB；完整仓库树沿用源快照小于 1000 条及完整重算限制。不是大仓/大源支持。存在性、no-op、同目录文件大小写别名也在写前拒绝。
- 其它损坏、未知扩展、嵌套来源仍由完整源证明保全，但不能借此接口任意编辑；未触及的旧元数据不强行迁移。legacy 单文件、完整 YAML、通用文件管理不在本批。

## 发布、授权和结果核验

1. 源 revision 绑定 actor/token/精确 grant、仓库与当前默认 head/完整源集合；管理 revision 另绑定明确修改及派生结果。逐次原生读取前后复核当前上下文，预览和提交均要求 write。
2. 专用临时 bare Git worker 仅复用底层隔离传输、filter 探测和 push 分类，不调用或放宽 auto-PR 编排。禁外部配置/hooks/proxy/redirect、凭据不进 URL/参数，进程时间和输出有界，仅清理自建临时目录。
3. 固定服务端默认 ref，`depth=1,blob:none` fetch 核对旧 commit/tree；`read-tree` 后只改一个目标 index，保留既有普通文件 `100644/100755` mode 和所有其它 tree 项。临时仓库 `core.ignoreCase=false` 支持八个目录共存，不改真实 Git 配置。
4. `commit-tree` 生成单父为旧 head 的正常 child；核对 diff 恰好一个目标。重新完整推导计划、复核初始身份上下文并记录 started 后，仅一次显式旧 SHA 的 lease push。不是重置默认分支历史，不绕过原生保护。
5. 写后再次完整源证明，核对精确源集合/字节/nativeListed、新 commit/tree/唯一父。对变更目标核对原生 Markdown 元数据/body 或 form 字段；配置核对实际有效结果；最后复核权限与当前 head 才返回成功。
6. 审计只含 repo/actor 等 ID 与 `baseSha/commitSha/changeDigest`，不存原文、路径、token 或凭据。审计失败不伪装成功。

## 冲突与未知结果

- 已证实的旧 head 冲突或原生保护拒绝为 409；需重新只读核对、重新预览，不自动覆盖。
- 派发后无法确定、成功 push 后观察/撤权/审计失败为 `503 TEMPLATE_MANAGEMENT_UNCERTAIN`。可能已经应用，**不得重试、回滚、重建目标或创建补偿提交**；由仍有权限者独立检查当前 head/源与历史。
- ref lease 只为默认 ref 的精确旧 SHA CAS，不把项目权限、归档、Issue 单元或默认分支切换变成跨系统原子事务；最后观察之后仍有窗口。完整读取和 Git 子进程预算不是整体 HTTP deadline、全局限流或生产容量承诺。
- 删除只改变当前 tree，历史仍可读取，不是安全擦除。配置 `blank_issues_enabled=false` 是选择器行为，不是 Issue API 的授权禁令。新表单原文也不保证所有已有读取/提交消费者都支持任意格式。

## 后续仍缺

完整表单/模板语言、legacy/嵌套/大仓来源、新管理 UI、可靠依赖写/子任务/重复及其它 F08/F 域；全站请求预算、非作者评审、真实生产 Git/filter/保护与故障恢复签收均未由本批解除。不得把一个有限模板/配置生命周期闭环记作整个任务包完成。
