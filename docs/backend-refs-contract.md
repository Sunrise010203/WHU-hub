# B → A/C：分支与标签接口契约（新建默认关闭）

2026-11-10独立扩展：新增 `/refs/manage`，不改变以下旧创建协议；配置、非原子边界及严格请求见 [第二批版本生命周期](backend-version-lifecycle.md)。

日期：2026-11-05。对应三人计划 F04/P2，延续网页新分支提交之后的后端工作。

**状态：IMPLEMENTED_OPT_IN_BACKEND；用户确认后已实现三个门户端点和共享类型，新建默认关闭。** 只在新建隔离门户中显式启用验证，未修改已有环境、未开发 UI；A/C 独立评审及生产批准仍待完成。交接及本批结果见 [第四批交付](backend-refs.md)。

实施与证据入口：[本批计划](plans/2026-11-05-refs-backend.md)、[本批证据](evidence/backend-refs-20261105.json)、[上一批原生证据](evidence/backend-ref-capabilities-20261105.json)、[合成夹具](contracts/refs.examples.json)。已有网页文本提交能力另见 [第二批交接](backend-web-changes.md)，其默认关闭状态不变。

## 1. 已确认的最小切片与取舍

本切片采用 **带类型的分页读取 + 从固定提交新建 ref**，保留 Gitea 为唯一权威来源。

- 相比直接扩展旧 `/branches` 响应：新增 `/refs` 不破坏已有 `{items:string[]}` 的前端依赖，并将分支、轻量标签、附注标签统一为明确的版本选择模型。
- 相比立即开放删除/重命名/移动标签：仅新建不会主动覆盖已有 ref；当前公开删除 schema 没有 expected-SHA 条件，不能用“先查再删”假装全局原子 CAS。
- 相比仅跳转原生页面：保留原生页作为复杂操作入口，但门户可以形成创建/选择固定版本的正常闭环。危险操作须另行设计和验证，不作为本切片隐含能力。

首版不提供删除、重命名、强制更新、批量 ref、Release/附件、签名标签、空仓初始化、后台重试、自动 PR/合并或保护规则修改。附注标签不是签名标签，标签也不是 Release。

## 2. 已有能力与上一批原生探测边界

- 现有 `GET /api/portal/v1/repos/:id/branches` 返回分支名称，不含每个分支的固定 SHA 或标签。**保持兼容，不改其形状。**
- 新探测 `scripts/verify-ref-capabilities.ts` 仅在新建隔离 Gitea 中运行；新建虚构账号的 CLI PAT 与当前 OAuth scope 集相同，不使用现有凭据/仓库。
- 真实原生检查包括固定旧 SHA、中文/斜线名称、轻量/附注对象区别、分支/标签同名、重复、不同目标的并发创建、静止分页、只读拒绝、普通写入者受保护限制，以及撤权后的列表/详情拒绝。
- 上一批原生 PAT 探测不能替代门户验收。本批单独增加 `scripts/verify-refs.ts`，使用两个真实 OAuth 身份调用新增 ref 路由；限定环境结果见第四批交付和对应证据。
- 原生保护以普通 write 成员测试，不能由此宣称仓库所有者/站点管理员无法改变规则。SSH/Git/raw/archive/派生副本撤权不在这组新测试范围内。

### 上一批实际结果与调试记录（历史保留）

- Gitea 28.2.0：12 项新原生检查通过。重复 branch/轻量 tag/附注 tag 均返回 409，原 ref 未移动。
- 全量服务测试 109/109、类型检查与构建、15 组真实隔离联调均通过；其中原有 11 项能力探测和 6 项网页提交验收一并回归。
- 分支并发原始状态为 500/201，标签为 201/500；分别验证恰好一个成功，当前 ref 等于成功请求的目标 SHA，而非只接受任意错误码。
- 只读写入返回 403/403；普通 writer 命中保护时 branch/tag 为 500/422，精确读回确认两个目标均未创建；撤权后四个列表/详情读取均为 404。
- 首轮探测在创建空 allowlist 标签保护夹具时被适配器以 422 拒绝，未完成保护验收；保留失败日志/部分报告。随后改为明确只允许 owner 的规则，读回规则确认 allowlist，再验证普通 writer 被拒绝。没有放宽产品权限或移除失败断言。
- 这些状态是上一批特定版本/夹具实测，不是保证所有版本统一返回某个 HTTP 状态。上一批无 UI/产品服务改动，未重跑独立浏览器套件；对应历史 JSON 不被第四批覆盖，也不能冒用以前 43 项为本批新测试。

## 3. 已实现共享类型（shared/contracts.ts）

```ts
type RefKind = 'branch' | 'tag';
interface RepositoryRef {
  kind: RefKind;
  name: string;
  commitSha: string;  // 最终可读代码的完整 40 位提交 SHA
  objectSha: string;  // ref 直接指向的对象；附注标签通常与 commitSha 不同
}
type RefCreateRequest = {
  kind: 'branch'; name: string; baseBranch: string; baseSha: string;
} | {
  kind: 'tag'; name: string; baseBranch: string; baseSha: string; message?: string;
};
type RefCreateResult = RepositoryRef & { baseSha: string };
```

`kind` 是必需字段，不能用同名分支猜测标签，也不能将 `objectSha` 当作 file 接口的 commit 参数。读取任何旧/外部标签时都必须验证目标确为提交；缺少有效 commit 时拒绝并说明不支持，不静默使用 objectSha/defaultBranch 代替。

分支和轻量标签的 objectSha 等于 commitSha；附注标签的 objectSha 是 Git tag 对象 SHA，commitSha 是剥离后的目标提交。列表暂不返回标签正文、下载 URL、保护/可写布尔值，避免未复核的原生元数据被当作写入授权。

## 4. 已实现读取接口

### GET /api/portal/v1/repos/:id/refs?kind=branch&page=1

- `kind=branch|tag` 必填；`page` 默认 1，十进制正整数、最多 10000；每页固定 20，不接受任意上游 URL、排序表达式或完整 ref 前缀。
- 返回 `{items:RepositoryRef[],page,hasMore}`，沿用现有 PageResult 风格。
- `hasMore` 是继续尝试下一页的提示，不是总数或分页快照保证；满页可保守为 true，最后可能额外读取到空页。
- 每次重新验证当前用户和仓库读取权限；输出前再次验证撤权，不缓存跨身份列表。撤权没有权限继续读时，不以旧列表响应代替错误。
- 不对同时增删 ref 承诺跨页一致性。A 按 `(kind,name)` 去重，允许手动刷新；选定后另行精确解析，并以返回的 commitSha 固定代码。
- 空仓或合法无 ref 返回空页；不能把上游鉴权失败或异常 JSON 当作空列表。

### GET /api/portal/v1/repos/:id/refs/resolve?kind=tag&name=v1%2F%E8%AE%BE%E8%AE%A1

- 精确解析 `(kind,name)`，返回 RepositoryRef；名称按独立查询参数编码，不能自行拼接路径或只搜索第一页。
- 服务端请求原生明确命名空间；若使用 git/refs 前缀查询，则必须查找完整 `refs/heads/<name>` 或 `refs/tags/<name>`，不能取第一个前缀匹配。
- 响应表示一次已校验观察，不保证分支从此不动。后续文件读取始终使用 commitSha。

## 5. 已实现新建接口（默认关闭）

`POST /api/portal/v1/repos/:id/refs`

需要真实 Gitea、当前用户写权限、有效会话、Origin/CSRF 与维护门禁。独立 `WEB_REFS_ENABLED=false` 只控制此切片新建，不顺带开启网页文件写入；读取不受新建开关控制。仅为 `.env.example` 增加 false 安全默认，未读取/修改已有 `.env` 或启用常用服务。Demo 可以读取现有样例分支及空标签列表，但即使配置 true 也禁止真实/模拟新建。

```json
{
  "kind": "tag",
  "name": "v1.0.0",
  "baseBranch": "main",
  "baseSha": "1111111111111111111111111111111111111111",
  "message": "First internal version"
}
```

- 只允许已初始化仓库、baseBranch 为真实分支、baseSha 为完整 40 位 SHA1；不接受表达式、短 SHA、tag object ID 或任意 URL。
- 创建前检查当前 baseBranch 与 baseSha 一致；若过期返回 STALE_BASE。不把原生探测“允许从旧 SHA 新建”解释成门户应接受已过期的基线。
- 检查之后 base 仍可能前移；原生请求必须始终绑定用户已确认的 SHA，不能改用移动分支名。
- 名称按 Git/UTF-8/NFC 和跨平台安全规则验证，最多 256 字符；支持中文/斜线，拒绝控制符、非法 Unicode、路径穿越/重复斜线、`.lock`、`HEAD`、完整 SHA、`refs/` 前缀及 Windows 危险名称。第一版采用保守子集，不宣称覆盖所有合法 Git 名称。
- 新 branch 名不能等于 baseBranch；同名 tag/branch 属于不同命名空间，允许但必须在 UI 明确展示 kind。
- branch 不接受 message；tag 未传或空 message 创建轻量标签，非空 message 创建附注标签。非空消息最多 2000 字符，允许正常换行，拒绝无效 UTF-8、NUL/其他控制字符和纯空白。无自定义 author/tagger/signature/时间或 force 参数。
- 附注消息会保存到原生 Git tag 对象，不是秘密存储；不要填写密码或令牌。审计不保存正文并不意味着 Git 对象不保留正文。
- 拒绝所有未知字段；JSON 体最多 16 KiB。项目归档/镜像、原生规则和实际令牌权限仍由 Gitea 最终裁决。

### 5.1 服务端顺序

1. 严格结构/字节验证；以本人令牌重新获取身份、仓库与写权限。
2. 明确按 branches 解析 baseBranch，验证固定 baseSha 确为仓库提交且等于当前 head。
3. 同 kind 精确检查目标不存在；已存在即 REF_EXISTS，不因“目标已指向同一 SHA”假装本次创建成功。
4. 重新验证权限；记录不含消息正文的 `ref.create.started` 元数据，使用原生 POST branches 或 tags。
5. branch 使用 `old_ref_name=baseSha`；tag 使用 `target=baseSha`；不指定 force、不使用旧的 old_branch_name，也不删再建。
6. 用原生精确解析读回，检查名称、kind、commitSha、objectSha；精确解析附注链最多 4 层，并检查目标提交真实存在；循环、非提交目标、过深链拒绝，不做 fallback。列表只归一化原生 tag 元数据并验证其中目标提交；不会逐个展开附注链或验证签名。每页最多校验 20 个不同提交，去重仅限本次请求。
7. 对象验证后再次精确读取目标元数据，检查返回/当前目标一致；重新验证授权，审计创建结果，返回 `201 RefCreateResult`。最后一次检查后仍可能发生其他人的更新，不承诺全局 CAS 或永久锁。

不会产生新代码提交。成功也不保证 ref 之后永不移动；以返回 commitSha 阅读/审核。新分支/标签可能触发既有 Gitea webhook/CI，不能承诺“绝无外部执行”；C 必须在启用前核对信任、秘密和执行隔离。本轮隔离实例 Actions 明确关闭，没有 Runner。

## 6. 错误与恢复

沿用 `{error:{code,message}}`，不透传上游正文或秘密。以下协议已接入：

| HTTP | code | 含义及恢复 |
|---|---|---|
| 400 | INVALID_REF_REQUEST | kind/名称/参数非法；保留输入，不自动改名 |
| 401 | LOGIN_REQUIRED / SESSION_EXPIRED | 重新登录，不自动重发写操作 |
| 403 | CSRF_REJECTED / INSUFFICIENT_PERMISSION | 停止操作，不切换管理员令牌 |
| 404 | NOT_FOUND | 不存在或无权限，不泄露私有 ref 是否存在 |
| 409 | STALE_BASE | 尚未调用创建；刷新并重新确认固定版本 |
| 409 | REF_EXISTS / REF_CONFLICT | 名称已存在/显式冲突；核对，不能移动现有 ref |
| 413 | INVALID_REQUEST | HTTP 体预算拒绝，尚未写入 |
| 422 | UNSUPPORTED_REF | 空仓初始化/非提交标签/对象类型超范围 |
| 502 | INVALID_REF_RESPONSE | 原生列表格式/大小/重复名称异常；不当作空结果 |
| 503 | REF_WRITE_DISABLED | 默认未开放或 Demo 禁止真实写入 |
| 503 | WRITE_OUTCOME_UNKNOWN | 创建调用后超时/上游异常/验证不符；可能已创建，不自动重试、换名或清理 |

原生并发不保证始终为 409；500 不能等价为“肯定未创建”。即使最终存在同名同 SHA，未知结果也不能仅凭这一点自动认领成功，因为没有持久幂等记录。精确查询用于人工核对，不是恢复任务系统。

若创建前只读/撤权，禁止发送写请求；创建后撤权无法保证回滚，只返回保守未知且不清理别人的对象。写入后的审计失败也不能返回虚假成功。是否需要持久任务记录、限流/配额由 C 与 B 后续评审。

## 7. 独立评审与后续验收

- **用户/A：** 用户已授权按只读/新建范围实现，不含删除。A 仍需独立确认新增 API 可用性、固定基线、同名类型选择及 unknown 后保留输入的交互；本批没有代替 A 签收。
- **C：** 复核原生保护/管理员边界、开关、审计、配额及新建 ref 触发已有 CI/webhook 的策略。无生产启用或危险操作授权。
- **B：** 已按测试先行实现 service/routes/types；继续根据 A/C 反馈修订，保持新建默认关闭，不将限定环境通过当作全部 P2 完成。
- 新增门户验收使用自己的真实 OAuth/CSRF 与两个身份调用；维护、故障注入等由服务测试覆盖。原生 PAT、模拟故障、真实 OAuth 三类证据分别记录。

**后端已实现，只有获准环境显式开启新建开关后才可调用 POST；前端、独立审核、生产启用与其余 P2 功能仍未完成。**
