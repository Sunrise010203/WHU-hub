# B Issue 元数据接口：标签、负责人、基础里程碑

> 2026-11-21当前：R02.1 B/API原要求已按矩阵本地签收，非全F08/部署；现有高级仓库/组织标签及里程碑生命周期不受本页初版子集限制。负责人新增在核对ID集合外，现也核对回包目标canonical login与写前候选一致，同ID改名仍409未知、单次派发无补偿，不声称原生ID事务。54定向/494相关/3439服务与真实OAuth10/完整贡献30见[R02唯一摘要](evidence/2026-11-20-r02.md)。下方初版记录保留其时点。

日期：2026-11-06。范围为F08的基础元数据子集，**不是全部Issue能力、B全量任务或GitHub对齐完成**。

依据：[批准设计](superpowers/specs/2026-11-06-issue-metadata-design.md)、[实施计划](plans/2026-11-06-issue-metadata-backend.md)。标签原分页方案的[NO_GO记录](backend-issue-labels.md)与[边界调查](backend-issue-label-boundaries.md)保留；本批使用明确批准的有界快照契约，不宣称原生Issue分页已经存在。

## 接口与共享类型

前缀：`/api/portal/v1/repos/:id`。三个模块独立默认关闭，仅Gitea模式支持；所有响应`no-store, private`。

| 方法/路径 | 输入 | 响应 |
|---|---|---|
| GET `/labels?page=1` | page1–10000 | `PageResult<IssueLabel>`，每页20 |
| POST `/labels` | `{name,color,description?}` | 201，`IssueLabel` |
| GET `/issues/:number/labels` | 无查询参数 | `BoundedList<IssueLabel>`，最多200 |
| POST `/issues/:number/labels` | `{labelId}` | `{ok:true}` |
| DELETE `/issues/:number/labels/:labelId` | 无正文 | `{ok:true}` |
| GET `/assignees` | 无查询参数 | `BoundedList<User>`，最多500 |
| GET `/issues/:number/assignees` | 无查询参数 | `BoundedList<User>`，最多50 |
| POST `/issues/:number/assignees` | `{userId}` | `{ok:true}` |
| DELETE `/issues/:number/assignees/:userId` | 无正文 | `{ok:true}` |
| GET `/milestones?state=open&page=1` | state=open/closed/all | `PageResult<IssueMilestone>`，每页20 |
| POST `/milestones` | `{title,description?}` | 201，`IssueMilestone`，初始open |
| PATCH `/milestones/:milestoneId` | `{state:'open'|'closed'}` | `IssueMilestone` |
| GET `/issues/:number/milestone` | 无查询参数 | `{milestone:IssueMilestone|null}` |
| PUT `/issues/:number/milestone` | `{milestoneId:正整数|null}` | `{ok:true}`，null明确清除 |

其它成功状态均200。`BoundedList<T>`是`{items:T[],complete:true}`，不接受page/limit、不返回hasMore、不截断。原生分页列表满20项时保守hasMore=true，下一页可能为空，不提供总数或并发一致快照。

`IssueLabel`保留id/name/color/description/exclusive/archived。`IssueMilestone`保留id/title/description/state/openIssues/closedIssues。用户只返回id/login/name。不透传原生URL、令牌或未声明字段。合成示例见[契约示例](contracts/issue-metadata.examples.json)。

## 状态切换期限保全（2026-11-21）

旧 `PATCH /milestones/:milestoneId` 请求仍仅 `{state}`、成功仍为原六字段；基础开关保持默认关闭，不新增 UI/scope。现在要求当前 Issue 单元明确开启，固定派发与刷新 actor/token/精确支持 grant、当前仓库 write/非归档持续一致。

原生 stock/0022 的省略 `due_on` 会清空期限；不能回传旧期限（会归一化任意时刻并覆盖并发修改）。仅接受原生 GET 明确返回 `X-Gitea-Milestone-State-Only: preserve-v1` 的 `0023` 候选；无证明则 422 `MILESTONE_STATE_UNSUPPORTED`、零派发，无不安全 fallback。两次严格 UTF-8 快照核对期限/定义/计数；预检变化 409 `METADATA_CONTEXT_CHANGED`。

只派发一次精确 `{state}` PATCH，由原生专写状态列；不提交期限/标题/描述/计数。回包须有能力 header，且期限/定义及回读一致；成功审计仍仅 `issue_milestone.state` 和 ID。派发后任何错误、失权、单元关闭、并发变化或审计失败统一 503 `MILESTONE_STATE_UNCERTAIN`，不重试、不恢复期限。原生保全未请求字段，不是完整 metadata CAS 或原子授权；未知时只读核对原编号。管理编辑日期仍按独立日历契约归一化，显式清除仍有效。

## 输入、容量与来源

- URL编号与页码须规范正整数十进制字符串；JSON ID须安全正整数，不隐式转换字符串。未知/重复查询、未知body字段和DELETE正文拒绝。
- GET及自动HEAD也禁止正文：检查实际解析正文、非空Content-Length和Transfer-Encoding，在访问仓库/元数据前返回400 `INVALID_ISSUE_METADATA`；Content-Length: 0无正文请求仍可用。不能因Fastify忽略GET正文就把非法请求当成功。
- 请求体最多16KiB。名称/标题/描述trim后检查UTF-8字节预算、控制字符与不完整Unicode：标签名称50字节、描述200字节；里程碑标题100字节、描述2000字节。可省略描述，不接受null描述。颜色仅六位hex，输出小写。
- 不创建含`/`或`::`的标签；标签绑定增删只支持当前仓库路径验证过的普通非互斥/非归档/非作用域标签。列表保留高级属性、不静默过滤；组织共享标签的ID不能绕过本仓库来源检查。
- 标签名可重复，以ID区分；不承诺并发名称唯一。添加不能仅凭原生200判定成功，必须核对目标及原有集合。
- 负责人按ID解析当前可分配用户，再用当前login执行原生单人增删；移除可处理不再可分配但仍在Issue上的用户。不会以全量替换清空其它成员。
- 里程碑通过当前仓库路径验证来源；支持closed里程碑分配，不自动reopen。设置/清除仅发送milestone字段，不发送其它Issue字段。
- 响应由适配器按4MiB流式预算限制；集合超限整体413，不返回部分内容。字段另有保守读取预算：标签名1KiB、里程碑标题2KiB、描述16KiB、用户login100字节/显示名1000字节。畸形集合、重复ID、错误类型、缺失标记/计数整体拒绝。
- 原生空负责人明确为null时转换为空数组；缺失字段不是空列表。错误、404或解析失败不会转换为null里程碑或空集合。

## 权限与写入结果

读要求当前仓库可读；所有写要求write及明确`archived=false`。作者身份不提升元数据写权限，即使原生允许作者修改自己的里程碑，门户仍拒绝。所有Issue入口先确认普通Issue，原生复用的PR编号404。

请求前校验仓库ID/所有者ID/命名空间，写前立即复核；返回前再次检查当前身份、会话、权限和仓库状态。归档时连原生允许的标签创建也拒绝。没有权限缓存或管理员代办，不扩大产品OAuth scope。

主要错误：

- 400 `INVALID_ISSUE_METADATA`：输入/查询/容量格式错误。
- 401 登录或会话/身份失效；403 `INSUFFICIENT_PERMISSION`或全局CSRF/Origin拒绝。
- 404 资源、权限隐藏、PR别名或跨仓库来源不匹配。
- 409 `REPO_ARCHIVED`、`METADATA_CONTEXT_CHANGED`，或`METADATA_WRITE_UNCERTAIN`。
- 413 `METADATA_LIMIT` / `RESPONSE_TOO_LARGE` / 全局body上限。
- 422 `UNSUPPORTED_ISSUE_LABEL` / `UNSUPPORTED_ISSUE_METADATA`或原生明确拒绝。
- 502 `INVALID_METADATA_RESPONSE` / 适配器上游故障；503 `ISSUE_METADATA_DISABLED`或原生暂态忙。

**不确定写入**：网络/超时、异常成功状态、写后内容不符、最后复核/审计失败时返回409 `METADATA_WRITE_UNCERTAIN`。写入可能已经发生，需要重新读取核对；不自动重试、不反向覆盖、不假称回滚。原生明确401/404/422/繁忙拒绝保留已有安全错误协议。

串行普通增删验证其它绑定保留；并发管理员改标签标记、用户改名、其它成员同时修改元数据不构成跨请求事务。负责人原生按login操作，前后校验不等于原子按ID写入。里程碑字段采用原生最后写入者生效语义，不宣称版本锁或永久快照。

成功写入经过最终复核后写入现有私有审计存储，事件为`issue_label.*`、`issue_assignee.*`、`issue_milestone.*`，只记录仓库/操作者/资源ID，不存元数据正文或OAuth凭据。不确定操作没有自动恢复状态机，需人工核对。

## 开关与交付边界

```text
WEB_ISSUE_LABELS_ENABLED=false
WEB_ISSUE_ASSIGNEES_ENABLED=false
WEB_ISSUE_MILESTONES_ENABLED=false
```

开关必须严格true/false；关闭时503，显式开启后的demo仍422。三个开关不影响旧协作、Fork同步或审核开关。只在全新隔离测试配置开启，不修改实际`.env`，不部署。

没有新增UI；没有标签编辑/资源删除、里程碑期限/标题编辑、Issue模板/子任务/重复/关联、批量操作、Projects或通知。本批验证计数与限定环境结果见[证据](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/backend-issue-metadata-20261106.json)。A/C独立评审与生产批准保持PENDING。

## 已完成验证与交接

- 服务测试244/244（原213＋新31）、辅助21/21；构建/类型检查通过。源码指纹在最终联调前冻结，联调后12个文件全部匹配。
- 最终全新夹具`.runtime/phase2-isolated-1793955039053`完整联调24组通过，保留原22组（包括1006文件Diff夹具）。新增原生4组及真实OAuth8组在24组内部，覆盖全部14接口；原生和OAuth均包含非所有者的write成员操作。
- OAuth验证包含只读作者拒绝、撤权后不泄露、跨库/PR/归档/高级标签拒绝、单项增删保留其它绑定、closed里程碑分配/清除、分页跨20条边界及CSRF。原生允许作者修改自己的里程碑，门户仍要求write；适配器将原生403/404隐藏为404，映射404不是对原生403的精确断言。
- 独立43项浏览器套件本批未运行，避免覆盖旧证据/截图；完整联调内的真实OAuth/UI流程已运行。模型、OSV及验证器只使用夹具mock，无真实Runner或项目执行。
- 17份历史证据、186张历史截图SHA256未变。日志与脱敏报告保存在`E:/WHU-hub/review-20261106-b-issue-metadata`；本批没有提交、推送或部署。待A完成UI接入、C/A非作者评审及生产批准后另行启用，不能按测试结果自行打开生产开关。

### A工作区合并后的补充回归

2026-11-06追加：复现并修复6个元数据读取入口忽略GET正文的问题，覆盖GET/HEAD的JSON、文本、分块传输和有效零正文，以及真实本机HTTP连接。新增组合回归确认20个元数据/订阅接口在开关打开/关闭时不改变旧Issue详情契约；只读、归档下元数据写入仍拒绝，本人订阅仍可用。没有改动旧证据结论；本次没有重跑真实Gitea/OAuth全套联调，详见[本次对接说明](backend-a-integration-20261106.md)。
