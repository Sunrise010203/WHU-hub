# B → A/C：仓库归档和恢复

2026-11-07，R04/F02 的可逆基础切片。仅归档状态，不是删除/备份、数据恢复、导入或仓库转移；没有新 UI 或生产启用。

## API

两个路径均以 `/api/portal/v1` 开头，仅 Gitea + `WEB_REPOSITORY_ARCHIVE_ENABLED=true`，开关默认 false；只接受严格小写 true/false，非法值启动失败。无新增产品 OAuth scope，沿用既有四 scope；不依赖 `WEB_WRITE_ENABLED`（后者控制代码写入，不控制管理状态）。开启归档不是解除其它写入门禁。

| 方法/路径 | 请求 | 成功 |
|---|---|---|
| `GET /repos/:id/archive` | 无 query/正文；HEAD 同规则 | 200 `RepositoryArchiveState` |
| `POST /repos/:id/archive` | 严格 `{owner,name,expectedArchived,archived,confirm:true}`，五项必填、8KiB、无 query | 200 同上 |

`RepositoryArchiveState = {repositoryId:number,owner:string,name:string,archived:boolean}`。两个状态必须为相反 boolean，不接受字符串转换；owner/name 为1–100字符、有效UTF-8，不含斜杠、反斜杠或C0/C1/DEL，且必须精确等于当前项目。URL 的 repo ID 仍为严格正安全整数。无任意原生URL、凭据或其它settings字段。

GET 与 POST 都需要当前项目 read + **admin**；普通 write 不足，不能把可上传当可归档。按 ID 实时重新获取原生身份/仓库，不使用列表授权缓存；原生 archived 必须为 boolean，缺失不能当 false。数据只在 Gitea 保存，门户只记录私有审计。

POST 将用户所见 owner/name/旧状态与当前状态绑定，审计 started 后再次核对项目/身份/admin/read/旧状态；只发一次原生仓库 PATCH，正文仅 `{archived}`。回复中的 ID/owner/name/目标 archived 及独立按 ID 读回、当前会话/admin 再次核对，才记录 completed 并返回最小状态。CSRF/Origin、维护模式和登录/会话复用既有守卫，所有响应 private/no-store。

## 错误与恢复

- 400 `INVALID_REPOSITORY_ARCHIVE`：字段/类型/确认/项目名/编号/query/读取正文错误；正文超8KiB为413 `INVALID_REQUEST`。
- 401：未登录或会话失效；403 `INSUFFICIENT_PERMISSION`：不是当前admin；无私有项目资格404 `NOT_FOUND`。
- 409 `REPOSITORY_ARCHIVE_CHANGED`：显示项目身份、当前账号或旧状态变化；重复确认也拒绝，不算一次新成功。
- 502 `INVALID_REPOSITORY_ARCHIVE_RESPONSE`：上游缺少可靠状态/项目ID，或其它既有上游故障码；预检失败没有发送PATCH。
- 503 `REPOSITORY_ARCHIVE_DISABLED`：未启用；演示模式开启时422 `UNSUPPORTED_REPOSITORY_ARCHIVE`，不假装归档成功；维护写入503 `MAINTENANCE`。
- **PATCH开始之后的任何异常**（包括原生拒绝、回复丢失、不一致、后置权限/会话失效、审计失败）均503 `REPOSITORY_ARCHIVE_OUTCOME_UNKNOWN`。可能已生效，不重试、不反向PATCH、不删除。先重新GET并由有权用户在原生服务核对；503不是安全重试的许可。

原生元数据无 expected-state CAS。预读/读回不是锁；并发相同确认可能各发一次同目标PATCH，不能承诺跨客户端/实例互斥、所有状态往返可检测，或与Git/Issue/PR形成事务。确认不代表冻结整个仓库内容版本；本接口不写文件/ref。

审计 `repository.archive.started/completed/uncertain`：repo ID、actor ID，detail为 `{owner,name,from,to}`；不记凭据、代码或用户正文。started失败不发PATCH；写后审计失败仍报告未知。

## 实测语义与交接

Gitea28.2.0新夹具确认：普通owner和admin协作者可以归档/恢复，read/write不能；归档保留branch refs、private和课程topic，拒绝owner及write协作者的contents/Issue新增；恢复后普通协作者写入可用。**归档期间原生PR详情GET返回404，不代表PR已删除**：Issue alias仍为open，恢复后PR详情及原refs仍保留。A应展示归档状态，不能把详情404说成已删除，也不能用新建PR绕过。不是保证全部Git/SSH/LFS/队列/后台作业都被停止。

- A：独立确认归档与取消归档，明确取消归档会恢复已有原生写通道；只展示admin入口，409刷新但保留用户意图，503停止写入并提供人工核对，不轮询自动POST；清理登出/撤权的私有缓存。
- C：独立复核版本语义、所有写通道和后台作业、无CAS竞态、实际权限和审计保留、备份/配额及拟启用/关闭步骤；本轮无生产配置、部署或代签。关闭开关不会自动取消已归档仓库。
- B：导入/模板、转移、删除/真正恢复和其它R04职责仍未交付，不转嫁A/C，也不因本切片通过宣布F02/B全量完成。

[合成示例](contracts/repository-archive.examples.json) · [本轮验证](evidence/2026-11-07-b-repository-archive.md)。运行专题：`npm run verify:collaboration -- --repository-archive-portal`；只运行原生门禁用 `--repository-archive-gate`。均新建虚构实例，不读取已有.env/数据库；归档响应丢失是实际原生应用后测试层丢回复，不冒充真实TCP断连。
