# 仓库生命周期后端

2026-11-10补充：旧个人转移协议保留；新增独立默认关闭的“个人 → 本人拥有组织”接口、日志kind和只读核对，见 [第二批交接](backend-version-lifecycle.md)。下文原有个人接口限制不适用于新独立入口，组织自有仓库治理仍未结项。

2026-11-08。B 的导入、模板、个人所有权转移、可恢复删除、恢复及永久删除接口；不修改 A 的页面。新功能默认关闭，未操作现有业务仓库。Gitea 是唯一代码与协作数据权威。

## 配置与部署门禁

```dotenv
WEB_REPOSITORY_LIFECYCLE_ENABLED=false
# 必须为绝对路径；启用前明确配置，关闭功能后仍须保留同一路径。
REPOSITORY_LIFECYCLE_DB_PATH=/data/repository-lifecycle.sqlite
WEB_REPOSITORY_IMPORT_ENABLED=false
WEB_REPOSITORY_IMPORT_ORIGINS=https://github.com
# 仅在下述实际出网策略通过独立验收后配置；该字符串本身不是安全证明。
WEB_REPOSITORY_IMPORT_EGRESS_POLICY=native-restricted
```

* SQLite 日志须位于私有持久卷，不能放入静态资源目录；多进程必须共享**同一个支持 SQLite 文件锁的本机数据库**。不同数据库/不同主机不共享锁，不支持网络文件系统当分布式锁。备份包含本数据库、WAL/SHM 与原有审计库；丢弃日志可能丢失回收站排除信息。
* 配置了日志路径时，开关关闭仍加载它并排除已删除项目，不会自动恢复。不要通过删除环境变量/卷或更换路径“回滚”数据状态。既有部署未配置本功能且保持关闭时，不要求新增可写目录；首次启用必须先配置持久路径，以后必须保留。
* 导入的生产前置条件：Gitea 28.2 的 `[migrations] EGRESS_MODE=strict`、精确 `ALLOWED_HOST_LIST=github.com:443`（与门户 origins 匹配）、`SKIP_TLS_VERIFY=false`；限制原生迁移尝试/超时，使用**真正的出网防火墙或受控代理**，阻断回环、私网、元数据地址、重定向及 DNS 重绑定绕过。配置不是运行验收，管理员不能仅填门户变量就宣称完成 SSRF 防护。旧 `ALLOWED_DOMAINS`/`ALLOW_LOCALNETWORKS` 已弃用，不应用来全网放行。
* C 还须配置 native Git 进程/磁盘/CPU/pack/存储配额、用户建库配额、任务超时、LFS 策略和原生 Actions/Runner 策略。门户不执行导入/模板中的代码；原生后续工作流是否执行由原生部署控制。门户最多允许全局4个、每用户1个未核对的导入/模板创建；这不是字节或磁盘隔离。
* 仅非生产环境可显式允许精确本机 HTTP origin，供全新隔离夹具使用。生产仅允许无 userinfo/path 的 HTTPS DNS origin，不允许 IP、通配符或本地域名。不能把隔离测试的 loopback 白名单复制到生产。

## 共通协议

以下路径前缀 `/api/portal/v1`，全部要求实时登录。写请求要求 Origin、CSRF、非维护状态；8 KiB、无 query。GET/HEAD 禁止请求体，回收站仅允许 `page=1..99999`。响应 `no-store, private`。使用现有四项 OAuth scope，无服务账号、站点管理员借权或组织写权限扩张。

每个命令都有浏览器产生的 UUIDv4 小写 `operationId` 及 `confirm:true`。仓库命令还必须提交当前显示的 `owner,name`。名称为1–100个 ASCII 字母/数字/点/下划线/横线，以字母或数字开头，不以点或 `.git` 结尾，不允许 Windows 保留名。严格拒绝缺失/额外字段、字符串布尔值、错误身份与旧状态。个人所有者命令要求 native owner ID 等于本人且 admin=true，普通 admin 协作者不能转移、删除或恢复。转移目标须由 native 明确返回 `type:'User'`，组织、机器人及缺失类型均在发送前422拒绝。

成功200返回 `RepositoryOperation`：`{operationId,kind,state,repositoryId?,createdAt}`。state 为 pending/uncertain/completed/failed。提交前审计失败不发送；开始发送后断连、上游拒绝或复核失败均503 `REPOSITORY_LIFECYCLE_OUTCOME_UNKNOWN`，可能已生效。**不重试、不反向补偿、不删除创建出的目标**。2026-11-09 前端接入补充：命令 handler 已返回后，路由最终登录身份核验失败（包括会话失效或用户变化）也返回503 `REPOSITORY_LIFECYCLE_OUTCOME_UNKNOWN`，原日志保留供原身份核对；不冒充发送前401/409拒绝。

SQLite 事务绑定 actor/resource/kind/规范化参数；相同 operationId 不会再次发送。已有 pending/uncertain 的同资源新命令409，重复编号换参数/用户409；前置状态变化也可能让重放提前409/404，不保证旧命令永远返回200。元数据没有 native CAS，门户锁不约束原生网页、管理员、其它数据库或外部 Git；双读不能保证捕获全部并发状态往返。

| 方法/路径 | 严格请求 / 语义 |
|---|---|
| `GET /repos/:id/lifecycle` | 当前可读 native 项目，返回 `repositoryId,owner,name,archived,template,transfer:null\|{recipientId,recipient}`；回收站项目404。|
| `POST /repos/import` | `{operationId,name,cloneUrl,confirm:true}`；白名单 HTTPS `origin/owner/repo[.git]` 的**公开 Git**，不接受 token、用户名/密码、query、fragment、SSH/file/LFS endpoint。native `service:git,mirror:false` 导入历史/分支/标签/二进制 Git 对象，目的地限本人且私有。不搬迁远端 Issue/PR/Wiki/Release/附件或 LFS 实体，不是外站完整平台迁移。|
| `POST /repos/:id/template` | `{operationId,owner,name,expectedTemplate,template,confirm:true}`，两个相反布尔值，当前非归档/非待转移个人项目所有者标记或取消模板。|
| `POST /repos/:id/generate` | `{operationId,owner,name,newName,confirm:true}`，实时源读权限及 native template=true；生成本人新私有仓库。只复制 native 默认分支模板内容，不承诺 immutable-SHA 或全历史克隆；不复制 hooks/webhooks/权限/标签/组织状态。|
| `POST /repos/:id/transfer` | `{operationId,owner,name,newOwner,newOwnerId,confirm:true}`，当前个人所有者发起 native 待转移；接收方 login+ID 必须匹配。不是本地改 owner 字符串，不支持借权向组织转移。|
| `POST /repos/:id/transfer/accept`、`/reject` | `{operationId,owner,name,recipientId,confirm:true}`，仅实时待转移接收方本人确认/拒绝。保留仓库 ID 与 native 协作记录。拒绝后接收方可能失去私库读权限；已发送但响应丢失不伪造成功。|
| `POST /repos/:id/recycle` | `{operationId,owner,name,expectedArchived,confirm:true}`，**可恢复的门户删除**，不是硬删除。持久化回收条目后一次 native PATCH 将同一 ID 重命名为 `portal-deleted-ID-UUID前缀`、private=true、archived=true；保留原名/原归档状态。原名称可再次使用。|
| `GET /repository-recycle-bin?page=1` | 仅本人、每页20条，`{items,hasMore,page}`；条目含 `repositoryId,owner,originalName,storedName,version,originalArchived,deletedAt,recovery:'retained-native-repository'`。逐条实时 native 所有者/私有/归档/身份复核，不泄露其它用户记录。权限或 native 状态改变的条目不返回。|
| `POST /repository-recycle-bin/:id/restore` | `{operationId,owner,name,version,restoreName,confirm:true}`，owner/name为原显示身份，version为条目 UUID；校验同一 native ID、本人、私有归档及回收名。名称占用409，不覆盖；允许明确提供其它名字。一次 PATCH 恢复名称/原归档状态，**保持私有**，不自动重新公开。|
| `POST /repository-recycle-bin/:id/purge` | `{operationId,owner,name,version,permanentlyDelete:true,confirm:true}`；仅当前回收条目所有者。发送一次 native DELETE，需204及独立404才能确认；是不可逆硬删除，产品无 undelete。并不承诺安全擦除所有缓存、备份或存储块。|
| `GET /repository-operations/:uuid` | 仅操作发起人查询已持久化状态；不是轮询触发重试。|
| `POST /repository-operations/:uuid/reconcile` | 仅 `{confirm:true}`，仅发起人，**只读 native** 核对导入/模板/转移/回收/恢复的已生效后置状态。创建需匹配唯一可见 description marker，不能只凭同名推断成功。不接受无证据的失败解锁。丢失 purge/reject 响应无法仅凭404证明成功，保持503待运维核对。|

导入/生成的 description 明确包含 `Created by portal operation UUID` 作为可见核对标记，不含凭据。用户之后可以修改说明，但这会阻止尚未核对完成的创建被自动认定成功。

## 删除、恢复与访问边界

普通删除是**门户回收站语义**，界面不能称为“所有数据已从服务器删除”。标准仓库读取、列表、文件、协作、工作台及扫描使用的 adapter 会排除 active 回收条目；异常/重启保持排除。native 原有 collaborator 授权、原生路径访问、已发布的其它服务副本不被本操作撤销。native 归档不等于全部 Git/SSH/LFS/队列的隔离认证；需要全渠道撤权/法定擦除时不能使用本功能冒充完成。

恢复保留同一仓库实体及 Git/Issue/PR/评论/成员/Release 数据，而不是从 Git 文件重新搭建一个丢失协作历史的仓库。永久删除后只能依赖**删除前**完整的离线备份/平台恢复流程，不能恢复到删除之后的备份点。现有 `scripts/offline-backup.ts` 要求门户/Gitea/worker/数据库写入全部停止，校验清单/校验和，恢复到全新目录，绝不覆盖在线数据。备份必须覆盖 Gitea 数据、Git/LFS/附件/配置/数据库及所有门户持久库；外置数据库/对象存储须由 C 扩展一致性方案。隔离恢复演练不是生产 RPO/RTO 或全平台恢复签收。

错误：400 `INVALID_REPOSITORY_LIFECYCLE`，403 `REPOSITORY_OWNER_REQUIRED`/`REPOSITORY_RECIPIENT_REQUIRED`，不可见404，旧身份/状态409 `REPOSITORY_LIFECYCLE_CHANGED`，日志锁/编号冲突409 `REPOSITORY_OPERATION_CONFLICT`，容量503 `REPOSITORY_CREATION_CAPACITY`，关闭503；原生异常与不确定写入不回传 URL、token 或上游正文。

验证入口：`ISOLATED_GITEA_PORT=4596 npx tsx scripts/verify-collaboration.ts --repository-lifecycle`（PowerShell 用 `$env:ISOLATED_GITEA_PORT='4596'`）。只创建新随机密码的虚构账号、新数据库、新仓库，端口占用则拒绝；不读取生产 `.env` 或借用已有账号。详情见本批证据。
