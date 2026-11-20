# B1 / B2 / B3 统一交接文档

- 更新日期：2026-11-20（Asia/Shanghai）
- 面向：A（页面与交互）、C（独立验收与运行配置）、B（后端维护）
- 仓库：`Sunrise010203/WHU-hub`，交付目标：GitHub `main`

> 队友以本文件作为本轮统一交接入口。B1 是轻量文件协作，B2 已改为**整个项目举报**，B3 是**已确认的门户公开活动**。下文包含接入契约、权限、状态、配置、失败处理及验收清单，不需要拼接其他文档才能理解流程。本文随本轮代码提交；准确源码版本以包含本文的 Git 提交为准。

## 1. 完成状态与不能混淆的边界

| 工作包 | 已完成的后端交付 | 尚待队友完成 |
|---|---|---|
| B1 文件协作 | 100 MB 二进制上传、固定版本下载、按路径查历史、同仓建 PR、请求指定队友审核、冲突与丢回执只读核对。B1 已在 `a14e440` 进入 main | A 轻量页面及恢复交互；C 非作者独立复验、容量/代理限制复验；5 位新手试用与发布签收 |
| B2 项目举报 | 整个仓库举报、本人记录、指定平台受理人的私有队列/备注、状态版本冲突、事务去重、持久化及停写恢复 | A 项目举报/我的举报/受理页面；C 确定实际受理人、保留政策并独立验收 |
| B3 公开贡献 | 近30个上海自然日、启用后经门户确认公开的 Issue/PR 创建量；公开性重核、角色结果一致、故障不返回伪零 | A 图表与不可用状态；C 专用读取账号/PAT、容量与隐私独立复验 |

**代码合入 ≠ 页面已接入 ≠ C 已验收 ≠ 测试版或生产已发布。** B2/B3 仍默认关闭，代码明确禁止在 `NODE_ENV=production` 开启；本次提交不修改实际环境开关，不部署。不能通过把生产伪装成 test 来绕过门禁。

旧独立 Discussions 主题/回复举报候选一并保留源码和测试，但不是本轮 B2 入口；`WEB_INDEPENDENT_DISCUSSIONS_REPORTS_ENABLED` 保持 false。旧数据不自动转换、不迁移为项目举报，也不删除。不要把项目管理员的旧讨论受理权限套用到新项目举报。

## 2. 通用接入约定

- API 前缀统一为 `/api/portal/v1`；下文 `{repoId}` 是原生 Gitea 仓库 ID，不是 Projects 看板 ID。
- 使用用户本人已有门户 OAuth/session。写请求必须带同源 `Origin` 和从 `/me` 取得的 `X-CSRF-Token`；不得在客户端保存或代传服务端令牌。
- 当前原生仓库权限及服务端最终复核是权威；页面按钮是否可见不能代替授权。无权目标通常404，登录失效401，CSRF/角色不足403。
- 私有接口响应 `Cache-Control: no-store, private`。切换账号、退出、撤权或请求失败时，清除页面缓存中的旧私有数据。
- 使用明确字段，不自行添加 reporter/user/status/时间等身份覆盖参数。路径和 query 需 URL 编码，版本参数使用完整 SHA，不能用分支名冒充固定版本。
- 已派发写入后出现断网、超时或结果未知，禁止自动重发、换分支重传、补偿删除或重复建 PR；先只读核对。未知不是失败，更不是“肯定没写”。
- 维护模式禁止写入；不会因此删掉历史数据。三项能力均不代表新增原生批准、合并或管理员权限。

## 3. B1：轻量文件协作

### 3.1 用户流程与界面状态

首版流程：已有初始化项目 → 上传到新待审分支 → 下载旧版 → 独立建同仓 PR → 请求有当前读权限的指定队友 → 用户另行完成原生合入流程。

| 界面状态 | 必须具备的证据 | 不能宣称 |
|---|---|---|
| 已上传 | 上传201回执，或只读核对 `state:"confirmed"` 确认固定提交与预期内容吻合 | 不是“仅自己可见”，未替换当前默认分支版本，未证明已请求队友 |
| PR 已建立 | 已读取并核对原 PR 编号、仓库、分支及双 SHA | 不等于待审核，也不等于队友已收到通知 |
| 待审核 | 同一 PR/版本的审核人请求集合中，确认存在所选账号 ID + login | 不等于已查看、批准、邮件送达或授予额外权限 |
| 已合入 | 原生 PR 结果 `merged:true` | 不能由上传、建 PR 或请求审核回执推断 |
| 结果待核对 | 无法证明写入结果 | 不能当作未写入后自动重做 |

### 3.2 接口清单

本节路径均以 `/repos/{repoId}` 为前缀。

| 方法与路径 | 用途与关键参数 |
|---|---|
| GET `/tree?ref=main` | 读取用户选定基线，保存 `baseSha`；main 仅示例，实际用项目默认/已确认目标分支 |
| POST `/binary-changes` | PDF/DOCX等二进制上传；带 `baseBranch,baseSha,newBranch,message,confirm:true,files` |
| POST `/changes` | 既有UTF-8文本编辑接口，使用 `content`，不是 `contentBase64`；原文本限额不变 |
| GET `/file-history?commit={sha}&path={path}` | 固定SHA的单路径近期历史，返回 `{commitSha,path,items:[{sha,message,author,createdAt}]}` |
| GET `/file?commit={sha}&path={path}` | 取选中固定版本元数据及原生授权 `downloadUrl` |
| GET `/commits?ref={branch}&page=1` | 原有仓库提交历史，不是单文件历史 |
| POST `/pulls` | 独立建PR，带 `title,body,base,head,baseSha,headSha` |
| GET `/pulls?state=all`、GET `/pulls/{number}` | 建PR回执未知时只读查找、按编号复核；有已知PR时沿用它 |
| GET `/pulls/{number}/reviewer-requests` | 当前审核人集合；query `headRepoId,base,head`，后两项是双SHA |
| GET `/pulls/{number}/reviewer-requests/candidates` | 当前可选队友；同上query，可选page |
| POST `/pulls/{number}/reviewer-requests` | 请求指定队友，示例见下 |
| POST `/changes/reconcile` | 原生只读核对上传结果；仍需同源Origin/CSRF及 `WEB_WRITE_ENABLED` |

### 3.3 上传及大小边界

二进制示例（ID、SHA、内容均为合成示意；实际必须替换为已读取值）：

```json
{
  "baseBranch": "main",
  "baseSha": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
  "newBranch": "report-v2",
  "message": "上传课程报告新版",
  "confirm": true,
  "files": [
    { "operation": "update", "path": "course-report.pdf", "contentBase64": "AA==" }
  ]
}
```

- 支持 `create|update|delete`，最多8项；删除项不传内容。已有路径替换用update，新增路径用create。路径为仓库内相对路径。
- **单文件及单次提交解码总量均不超过100,000,000字节（十进制100 MB）**，不是100 MiB。恰好100 MB可用，多1字节413 `CHANGE_TOO_LARGE`。Base64会膨胀，C须复验代理、网关、内存和请求体限制，不能只把代理设为100 MB。
- 文本接口仍为单文件48 KiB、合计192 KiB；Auto PR原有限额和行为不变。
- 成功201返回 `{branch,baseSha,commitSha,files:[{operation,path}]}`；只写新分支，不更新默认分支，不自动建PR。上传者需要当前写权限，只读403、无权404。
- 不使用“上传即开PR”的auto-pr组合接口冒充独立上传。不得直写默认分支或自动合并。

### 3.4 历史与下载

- `/file-history` 复用原生第一页路径历史，最多接受100条；没有客户端翻页、完整历史索引或改名跟踪。混合提交中不应混入其它文件的改动。
- 查看正式版历史用已看到的默认分支SHA；查看待审版用上传 `commitSha`。选中条目后，用该条目的 `sha` 和原路径取 `/file`。
- `content:null` 不等于文件不存在，二进制文件保留下载按钮。真实Gitea模式使用返回的原生 `downloadUrl`，由原生会话授权，不套用Demo下载接口。
- 有当前读权限的队友可下载；撤权后，旧会话和已取得的新旧原生下载链接均须被拒绝。已下载到本地的副本不能撤回。删除提交可能没有同名文件可下载。

### 3.5 独立建PR与请求审核

建PR示例：

```json
{
  "title": "请审核课程报告新版",
  "body": "",
  "base": "main",
  "head": "report-v2",
  "baseSha": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
  "headSha": "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"
}
```

建PR成功200后，单独保存PR编号及版本；再读取审核人集合和候选，用户确认后发送：

```json
{
  "headRepoId": 1,
  "base": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
  "head": "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
  "action": "add",
  "login": "teammate",
  "reviewerId": 4,
  "expectedRevision": "1111111111111111111111111111111111111111111111111111111111111111",
  "nonAtomic": true,
  "confirm": true
}
```

`expectedRevision` 用最新集合返回的 `revision`，不自行计算或复用旧值；审核人ID和login均从当前合格候选选择。成功返回 `{context,items,revision}`，核对指定人确在items后才显示待审核。

PR创建与审核请求是两项独立写入，不是原子事务。候选/请求失败时保留已建PR，不重新上传、不重复建PR。建PR派发前核对双SHA，但原生建PR仍按分支名执行，不能承诺跨系统原子绑定；派发后无法确认就停止并只读核对。

### 3.6 冲突与断网续办

派发上传前，按当前用户及仓库隔离保存：目标分支、原 `baseSha`、各文件操作/相对路径及预期Git blob SHA。不要持久化文件正文或Base64。

Git blob SHA算法：`SHA-1("blob " + 原始字节长度 + NUL + 原始字节)`，不是直接对文件求SHA-1。删除项不传blobSha。

```json
{
  "branch": "report-v2",
  "baseSha": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
  "files": [
    { "operation": "update", "path": "course-report.pdf", "blobSha": "f76dd238ade08917e6712764a16a22005a50573d" }
  ]
}
```

向 `/changes/reconcile` 提交后：

- `200 {branch,baseSha,state:"confirmed",commitSha}`：当前分支head是原基线唯一直接子提交，完整树、操作/文件模式及指纹吻合；只证明提交内容关系，不证明是谁派发了原请求。
- `200 {branch,baseSha,state:"unknown",commitSha:null}`：缺分支、仅空分支、指纹不符、树不完整或head已前进等情况；**不是没写入**。
- `409 STALE_BASE|STALE_PULL|STALE_REVIEWER_REQUEST`：保留选择，刷新并让用户重新确认版本。`BRANCH_EXISTS|WRITE_CONFLICT` 先查原分支，不盲换分支。
- `503 WRITE_OUTCOME_UNKNOWN|PULL_CREATE_OUTCOME_UNKNOWN` 或派发后断网：只读核对原上传/PR。PR找不到或不唯一继续保持未知；已找到PR就沿用它。
- 审核请求未知：只读同一PR/双SHA的集合，按ID+login匹配；已存在不重发。仅版本不变且明确不在集合时，才让用户重新确认单次请求。
- 401/404/上游故障不等于目标不存在。重新登录后仍用原核对信息，不从不确定分支猜基线。

## 4. B2：整个项目举报

### 4.1 权限和对象

- 举报整个Gitea仓库，不是文件、Issue、PR、讨论主题/回复，也不是看板卡片。项目无需启用Discussions、Issue或PR即可举报；归档但仍可读的项目也可举报。
- 当前read成员可提交、查询**自己**的记录；无权者不能代报或探测。撤权后本人入口也404。
- 只有C通过 `PROJECT_REPORT_MODERATOR_IDS` 明确配置的平台受理人可查看跨项目私有队列及备注；仓库管理员、项目owner、Gitea管理员都**不会自动获权**。
- 受理人无需有目标仓库read权限，但只能读取举报与提交时项目标识，不因此得到仓库内容/下载权限。该角色能看到举报人，不是匿名举报。
- 不自动下架、删除、锁定或修改项目，不向被举报人广播举报/备注。项目转移、删除或成员撤权不删除私有举报记录。

### 4.2 接口与输入

以下路径均在 `/api/portal/v1` 下：

| 方法与路径 | 含义 |
|---|---|
| POST `/repos/{repoId}/reports` | 提交 `{reason,detail}`，成功200 `{report}` |
| GET `/repos/{repoId}/reports` | 本人列表，可选page/status，返回 `{items,page,pageSize,total}` |
| GET `/repos/{repoId}/reports/{reportId}` | 本人详情，返回 `{report}`，不接受query |
| GET `/moderation/project-reports` | 指定平台受理人的跨项目队列，可选page/status |
| GET `/moderation/project-reports/{reportId}` | 私有详情，返回 `{report,events}`，不接受query |
| POST `/moderation/project-reports/{reportId}/state` | 处理 `{version,status,note}`，成功200 `{report}` |

提交示例：`{"reason":"abuse","detail":"请按事实描述整个项目的问题"}`。reason仅 `spam|abuse|other`；不能添加reporterId、topicId、replyId、时间或初始状态。

处理示例：`{"version":1,"status":"reviewing","note":"受理人内部记录"}`。version必须来自最新详情，不能省略或当作列表页码。

- detail/note必须非空且不全空白，各最多2048 UTF-8字节；拒绝非法Unicode和控制字符。按纯文本显示，不解析HTML。
- JSON请求体最多8192字节；未知字段/query和不合法输入400。列表每页20，page为1–50，真实total，`created DESC,id`稳定排序。
- 本人report字段：`id,repoId,reason,detail,status,version,createdAt,updatedAt`，不含reporterId、受理人、私有备注或事件。
- 平台队列另含 `reporterId`、`projectAtSubmission:{owner,name,createdAt}`；详情events为 `[{version,status,actorId,note,createdAt}]`，版本倒序。
- 目标绑定原生仓库ID+创建时间，区分删除后重建；在途校验还绑定当前owner/name/visibility。

### 4.3 状态与结果未知

- 初始 `pending`；active状态为 `pending|reviewing`，可互转或进入 `resolved|dismissed`。
- 终态只能明确重开到 `reviewing`，不能直接换另一个终态或回pending。同状态422；旧version、非法迁移409。
- 同一人/同项目最多一条active，重复409 `PROJECT_REPORT_EXISTS`。结案后可重新举报；旧记录重开仍检查active重复。
- 全库最多1000条保留举报、每人最多100条active、每条最多20个事件（含创建）。达限413 `PROJECT_REPORT_LIMIT`，整项不写、不自动淘汰历史。到20个事件后也不能继续结案，C须人工评估保留/扩容政策。
- 事务内写举报与事件，不留半条记录。提交后审计/授权/版本核对无法确认，返回503 `PROJECT_REPORT_WRITE_UNCERTAIN`，可能已经保存；恢复权限后先查本人列表或原ID，不自动重发/回滚。
- 审计只存操作、repo/actor、reportId、version/status，不记录正文、备注、reason或令牌。备份仍包含敏感举报和备注，不能公开。

## 5. B3：已确认的门户公开活动

### 5.1 给用户看的准确口径

建议标题：**已确认的门户公开活动**，不要称全量贡献、全年热力图、代码提交数或GitHub同口径。

- 仅统计启用后，通过门户普通同仓创建流程，且在创建时完成公开性核对的Issue/PR；每个目标只计一次。
- 不补旧历史，不计私有仓库、原生网站/API直接创建、提交、评论、审核、独立Discussions或Fork专用创建入口。
- 使用专用public-only读取账号/PAT核对，不用查看者本人或管理员的OAuth令牌读取贡献来源。具备相同展示资格时，本人、项目管理员和无私仓权限用户结果一致。
- 每次读复核来源资料/公开资格、当前公开活动、仓库及目标、作者和时间。隐藏、删除、转私有等不应保留可展示计数；旧私有或隐藏期间活动不会因后来公开而补入。
- 原生动态窗口和原生heatmap不能直接累加冒充完整历史。不能证明、来源不完整或上游异常就整图不可用，不返回部分结果。

### 5.2 接口与显示

`GET /api/portal/v1/social/users/{login}/contributions`，不接受query/body，需有效本人门户登录，返回：

```ts
interface PublicContributions {
  scope: 'confirmed-portal-issue-pr-creations';
  timezone: 'Asia/Shanghai';
  from: string;
  through: string;
  days: Array<{ date: string; count: number | null }>;
}
```

- 固定30个上海自然日，包含今日截至查询时刻，日期升序。早于数据库开始追踪的日期为null；启用当天不是完整一天。
- `null` 显示“未追踪”，不能当0。`0`仅表示本口径当前无已确认活动，不能标为“没有贡献”。
- 源账号不可展示404；503 `PUBLIC_CONTRIBUTIONS_UNAVAILABLE` 不含计数。显示不可用并清除旧图，禁止补30个0或继续显示上一个账号的数据。
- 每次最多复查40条本地活动，公开源每轮最多4页、每页50条；超预算、总量/分页异常或重复ID时整图拒绝。不要把容量错误当作没有活动。
- 可选采集失败不回滚或重发已成功创建的Issue/PR；该创建不属于“已确认”统计，不应阻止用户看到真实创建成功。

## 6. C：隔离配置、数据与发布门禁

以下是**隔离测试**需要的配置项，不是生产启用授权。仓库模板仍为false；不要把实际令牌、私有路径、举报正文、用户报告或测试库提交到GitHub。

| 能力 | 配置及限制 |
|---|---|
| B1网页写入 | `WEB_WRITE_ENABLED=true`；二进制另需 `WEB_BINARY_WRITE_ENABLED=true`；审核人集合 `WEB_PR_REVIEWER_REQUESTS_ENABLED=true`，写请求另需 `WEB_PR_REVIEWER_REQUEST_WRITE_ENABLED=true` |
| B2项目举报 | `WEB_PROJECT_REPORTS_ENABLED=true`；`PROJECT_REPORT_DB_PATH` 指向绝对非静态私有持久文件；`PROJECT_REPORT_MODERATOR_IDS` 为1–20个原生正整数用户ID，逗号分隔，无空白/重复 |
| B3公开活动 | `WEB_PUBLIC_CONTRIBUTIONS_ENABLED=true`；`PUBLIC_CONTRIBUTIONS_DB_PATH` 指向独立私有绝对路径；`PUBLIC_CONTRIBUTIONS_READ_TOKEN` 为专用非管理员账号原生PAT，精确scope为 `public-only,read:user,read:repository,read:issue`，不是用户OAuth令牌 |
| 历史候选 | `WEB_INDEPENDENT_DISCUSSIONS_REPORTS_ENABLED=false`；不要为了项目举报开启旧讨论举报或执行讨论schema升级 |

所有开关严格接受true/false。B2/B3要求真实Gitea、不用Demo模拟，并拒绝在production开启；不得扩张生产预检批准清单。B1请求审核不意味着放开提交审核/批准门禁。

数据与恢复：

1. B1文件/提交/PR仍由原生Gitea持有，没有第二套文件版本库；B2/B3分别使用独立SQLite，不能指向静态目录或复用其他数据库。
2. `PROJECT_REPORT_DB_PATH`、`PUBLIC_CONTRIBUTIONS_DB_PATH` 及保留的 `DISCUSSIONS_DB_PATH` 已纳入统一备份inventory；关闭功能后仍保留数据库路径配置，防止漏备份。不清空新表当回退。
3. 停止全部写入并关闭连接后整体备份，处理SQLite WAL/SHM及原生Gitea/独立密钥的完整性。禁止在线单独复制主文件、忽略WAL。恢复到新私有路径后核对权限与数据，再决定启用。
4. 本机项目举报验证做的是停写后单项目举报库复制/新路径重启；managed-backup另有确定性测试。这不等同于生产整站灾备已验收。

## 7. A/C 待办与通过标准

### A：页面接入

- [ ] B1上传、当前版/上一版下载、PR建立、指定队友请求拆开；按第3节状态展示，不把已上传画成最终版。
- [ ] B1派发前保存最小核对信息；结果未知时提供只读核对入口，恢复不重传正文、不重建已知PR。
- [ ] B2项目页传原生repoId，独立“我的举报”页只接本人接口；受理页只用平台路径，绝不凭项目admin显示队列。
- [ ] B2输入/备注纯文本；409刷新版本，503只读核对；不向被举报者暴露举报人或备注。
- [ ] B3正确处理null/0/404/503、口径说明与账号切换清理，不显示伪零或全量承诺。

### C：非作者独立验收

- [ ] B1用同一私有初始化仓库与三个真实OAuth角色：上传者、只读队友、无权者。实测100 MB及多1字节；代理/内存/原生限制一致。
- [ ] B1上传不改默认分支、混合提交仍能找到目标文件旧版、合入后旧SHA可下载；队友撤权后新旧链接均拒绝。
- [ ] B1并发与丢回执只写一次；PR与审核请求分别核对；专业模式回归，不解开原审核门禁。
- [ ] A/C安排5位Git新手无提示试用，至少4位独立完成，并说清“谁能看、新版是否替换、旧版在哪”；把已上传误认最终版也算失败。
- [ ] B2确认实际平台受理人及保留政策；检查项目管理员无自动权限、本人不能读他人、并发去重/旧version冲突、真实撤权/账号失效、开关关闭保留及停写恢复。
- [ ] B3确认专用PAT精确scope；检查三类角色一致、私有/隐藏/删除剔除、公开往返不补旧、日期/去重/预算、来源不完整和上游失败不返回数字。
- [ ] 分开记录源码版本、B后端通过、C签收、实际测试发布；B1试用/发布门槛未满足时不借B2/B3代码合入跳过顺序。

## 8. 验证记录与复验命令

本轮本机后端结果：**2624项服务端测试、构建、diff检查通过；B2项目举报7组真实Gitea/OAuth检查、B3公开活动4组真实Gitea/OAuth检查通过。** 不是A页面或C独立验收结论。B1历史实测已验证真实PDF与100 MB边界、旧版下载、同仓PR/指定审核和故障核对。

在包含本文件的仓库根目录运行：

```powershell
npm test
npm run build
git diff --check
node --import tsx --test server/project-reports*.test.ts server/managed-backup.test.ts server/runtime-policy.test.ts
node --import tsx --test server/public-contributions.test.ts
```

真实隔离联调需要已安装的本地Gitea二进制（既有脚本使用28.2.0）、Git、依赖及可用的无头浏览器；使用虚构账号，不复用学校/生产账号，结果写入被忽略的 `.runtime`。示例端口先确认空闲，不停止别人已有服务：

```powershell
$env:ISOLATED_GITEA_PORT='4756'
$env:ISOLATED_PORTAL_PORT='4757'
node --import tsx scripts/verify-collaboration.ts --project-reports-portal

$env:ISOLATED_GITEA_PORT='4758'
$env:ISOLATED_PORTAL_PORT='4759'
node --import tsx scripts/verify-collaboration.ts --public-contributions-portal
```

本机脱敏证据索引（运行产物不上传GitHub）：

- B2：`.runtime/phase2-isolated-1795181382352/project-reports-evidence.json`。
- B3：`.runtime/phase2-isolated-1795181430724/public-contributions-portal.json`。
- B1：原验证工作区的 `.runtime/b11-4973345/.runtime/phase2-isolated-1795177121525/b11-evidence.json`（100 MB）、`1795177520067`（B1.2）、`1795177784810`（B1.3）、`1795178064870`（B1.4，同级路径）。B1脚本/真实样本依赖当时本机隔离副本，不能承诺新克隆直接一键复现；C应使用自己的脱敏课程报告独立复验。

## 9. 代码定位（排查时使用）

| 能力 | 主要源码 |
|---|---|
| B1 | `server/web-changes.ts`、`server/web-change-routes.ts`、`server/gitea.ts`、`server/collaboration-routes.ts`、`server/pr-reviewer-requests.ts`、`server/pr-reviewer-request-routes.ts`、`shared/contracts.ts` |
| B2 | `server/project-reports.ts`、`shared/project-reports.ts`、`server/project-reports*.test.ts`、`scripts/verify-project-reports-portal.ts` |
| B3 | `server/public-contributions.ts`、`shared/public-contributions.ts`、`server/public-contributions.test.ts`、`scripts/verify-public-contributions-portal.ts` |
| 配置/备份 | `.env.example`、`server/app.ts`、`ops/runtime-policy.ts`、`scripts/managed-backup.ts`、`server/managed-backup.test.ts` |

更细的历史技术记录和合成响应夹具仍保留在仓库，便于追溯；本文件是本轮给队友的统一说明，不要求队友逐篇阅读历史记录。
