# B2 项目举报后端契约

## 范围与开关

按用户后续要求，首版举报对象为整个 Gitea 项目（仓库），不是文件、Issue、PR 或讨论主题/回复。复用 OAuth、session、原生 read 权限、Origin/CSRF、维护模式；不自动隐藏、删除或修改项目，不发送举报通知。

`WEB_PROJECT_REPORTS_ENABLED` 严格布尔、默认关闭。开启需 Gitea、绝对私有持久路径 `PROJECT_REPORT_DB_PATH`，以及 C 明确配置的 `PROJECT_REPORT_MODERATOR_IDS`（1–20 个原生数字用户 ID，逗号分隔，无空白/重复）。不依赖 Discussions，不配置默认受理人；仓库管理员和 Gitea 管理员不会自动获权。production 开启直接拒绝启动，仍待独立验收与批准。

旧 `WEB_INDEPENDENT_DISCUSSIONS_REPORTS_ENABLED` 保持 false，旧候选代码/数据库保留，不删除、不改写为项目举报。两种记录无隐式迁移或共享受理权限。

## 接口

统一前缀 `/api/portal/v1`。所有读取均需有效登录，`no-store, private`；全部写入需正常 Origin/CSRF，维护模式禁止写。JSON 请求体最大 8192 字节；未知字段、query、伪造身份/时间/目标均拒绝。

| 方法与路径 | 权限/含义 |
|---|---|
| POST `/repos/:id/reports` | 当前 read 成员举报整个项目，body `{reason,detail}` |
| GET `/repos/:id/reports` | 当前 read 成员仅查本人列表；可选 `page`、`status` |
| GET `/repos/:id/reports/:reportId` | 当前 read 成员仅查本人详情，无 query |
| GET `/moderation/project-reports` | 指定平台受理人的跨项目私有队列；可选 `page`、`status` |
| GET `/moderation/project-reports/:reportId` | 指定受理人查看举报及事件，无 query |
| POST `/moderation/project-reports/:reportId/state` | 指定受理人处理；body `{version,status,note}` |

`reason` 为 `spam|abuse|other`；`detail`、`note` 必须非空且不全空白，最大 2048 UTF-8 字节，保留换行，拒绝非法 Unicode 和控制字符。输入违规返回400；体积、记录容量限制见下。举报和处理成功均200，返回 `{report}`，创建时为 `pending`、`version:1`。

本人 report 字段：`id,repoId,reason,detail,status,version,createdAt,updatedAt`。不存在或不是本人的 ID 返回404。本人入口不含举报人 ID、受理人、私有备注或处理事件。普通项目页面不展示举报记录。平台队列另含 `reporterId` 和 `projectAtSubmission:{owner,name,createdAt}`，详情含 `events:[{version,status,actorId,note,createdAt}]`。受理人不需拥有目标仓库 read 权限，但仅能读举报及提交时项目标识，不因此获得仓库正文或下载权限；这是显式配置的敏感跨项目权限，不是匿名举报。

项目归档后仍可举报/查询，因为该操作不修改原生项目。失去 read 权限后，本人记录入口也404；项目转移/删除或撤权不会删除平台私有记录。目标用原生仓库 ID + 创建时间区分重建；在途读取还绑定当前 owner/name/visibility。终态后允许同一人再次举报。

列表每页20，page为1–50，真实total，`created DESC,id`稳定排序；处理不改变创建排序。事件按版本倒序，最多20条。

## 状态与失败语义

状态 `pending|reviewing|resolved|dismissed`。active 两态可互转或结案；终态只能显式重开到 `reviewing`。同状态422，旧版本或非法迁移409。同一人/项目最多一条 active（SQLite 部分唯一索引 + 事务），重开也须检查。处理必须带已读取的 report `version`；并发旧版本处理最多一项提交。

全库最多1000条保留举报，每人最多100条active，每条最多20个事件（含创建）；达到容量413且整项不写，不自动清理旧数据。20次后也不能继续结案，应由 C 人工评估保留/容量政策，不能当作无限处理次数。

创建/处理均在 `BEGIN IMMEDIATE` 内原子更新举报与事件；提交前重新核对身份对象、用户ID/login/token/grant，以及举报人的项目read/目标绑定。读取在最终原生授权之后同步加载数据库，不返回已失效身份的数据。受理人每次通过原生 current-user 核对账号仍有效。

COMMIT 已尝试、提交后审计/授权/版本核对失败时返回 `503 PROJECT_REPORT_WRITE_UNCERTAIN`，可能已保存。**禁止自动重发、自动回滚或补偿**；恢复权限后用本人列表或原report ID核对。身份授权与本地事务不是跨系统原子事务，最终观察后仍有窗口。

审计只记操作、repo/actor、reportId、version/status，不写 reason/detail/note、用户名、令牌。备份含私有举报与备注，按敏感数据保护。

## 持久化、备份与回退

独立 SQLite，绑定 Gitea origin；拒绝静态目录、其它配置数据库及其 WAL/SHM 路径冲突。关闭开关不打开或删除数据库。`PROJECT_REPORT_DB_PATH` 纳入统一 managed-backup inventory，关闭功能仍保留该配置，防止漏备份。停止全部写入及数据库连接后整体备份，恢复到新私有路径再核对，不在线单独复制主文件、忽略 WAL 或清空表当回滚。

## A/C 交接与验证

- A：项目页入口传原生仓库ID，不传 topic/reply；“我的举报”只接本人接口；受理页面使用明确平台路径，禁止按项目admin显示私有队列。输入与备注按纯文本显示。结果未知只读核对，不重发。
- C：指定并确认实际受理人、私有备注访问及保留政策；在独立 Gitea 实例验收权限撤销/账号禁用、并发去重、状态版本冲突、停机备份恢复、关闭开关保留数据。尚未开放实际入口、部署或替代B1试用门槛。
- 定向：`node --import tsx --test server/project-reports*.test.ts server/managed-backup.test.ts server/runtime-policy.test.ts`。
- 真实隔离联调：`node --import tsx scripts/verify-collaboration.ts --project-reports-portal`；虚构用户/独立本机数据库，结果仅写忽略目录 `.runtime`，不记录举报正文或令牌。

### 本轮本机结果（2026-11-20）

- 25项项目举报专项测试，连同备份/策略共32项定向测试通过；全量2624项服务端测试及 `npm run build` 通过，`git diff --check` 通过。
- 7组真实 Gitea/OAuth 联调通过，包括平台受理人与项目管理员隔离、并发去重/版本冲突、真实撤权、结果未知、归档项目、关闭开关、停写复制到新路径及移除受理人。脱敏证据：`.runtime/phase2-isolated-1795181382352/project-reports-evidence.json`。仅项目库离线恢复，不冒称整站生产灾备。
- B3既有公开贡献候选同时复验4组真实 Gitea/OAuth 隐私检查，证据：`.runtime/phase2-isolated-1795181430724/public-contributions-portal.json`。
- 上述本机验证阶段基于B1主线提交 `a14e440`，当时B2/B3尚未推送。本轮主线交付范围以[统一交接文档](B1-B2-B3-team-handoff.md)及包含它的提交为准；不改变实际环境开关、不部署，A页面接入、C非作者验收及实际受理人确认仍待完成。
