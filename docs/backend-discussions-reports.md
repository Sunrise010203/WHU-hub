# Discussions 私有举报与处理工作流

> Main integration: discussion reports remain a separate historical candidate from project reports; production stays prohibited.

冻结源码与失败保全见[本批回执](evidence/2026-11-16-discussions-reports.md)。本批仅1个集成限定能力，94→95子项；非95完整包或全B。


## 范围与启用

本能力只提供独立讨论的成员举报、本人查询、管理员明确私有队列及处理历史，不是完整 Discussions、全站通知或全 B。学校统一登录不在范围内；没有新 UI、生产部署、真实配置或业务库操作。A/C 非作者和生产签收仍待。

- `WEB_INDEPENDENT_DISCUSSIONS_REPORTS_ENABLED=false`，独立严格布尔，依赖独立讨论及 governance 开关；不依赖 tags、notifications API 开关，不扩张既有生产批准清单。
> 历史候选：用户后续要求已将本轮 B2 改为[整个项目举报](backend-project-reports.md)。下文仅保留原讨论举报的实现说明与历史验收，不是本轮启用入口；开关保持关闭，不自动转换或迁移旧记录。

## 范围与启用

本能力只提供独立讨论的成员举报、本人查询、管理员私有队列及处理历史，不支持项目、文件、Issue 或 PR 举报。B2 开发工作区基于 `a14e440`，复用本地候选 `9e33594` 的独立讨论与举报依赖；没有新 UI、生产部署、真实配置或业务库操作。

- `WEB_INDEPENDENT_DISCUSSIONS_REPORTS_ENABLED=false`，独立严格布尔；只在隔离开发或验收环境与 `WEB_INDEPENDENT_DISCUSSIONS_ENABLED`、`WEB_INDEPENDENT_DISCUSSIONS_GOVERNANCE_ENABLED` 一起显式开启，不依赖 tags、notifications API 开关。候选禁止生产环境开启独立讨论，不扩张生产批准清单。
- 原四个精确 OAuth scopes、当前原生仓库 read 权限和仓库 incarnation 仍是权威。管理员处理必须当前 admin；普通 write 不够。Demo 不模拟。
- 使用同一个专用 Discussions SQLite 的 schema5；新增 `discussion_reports`、`discussion_report_events`。不是 Gitea 举报 API，不写原生 Issue/PR/ref。
- 现有 schema1–4 必须先停止所有写者、取得一致离线全库备份，再显式设置 `DISCUSSIONS_SCHEMA_UPGRADE_ENABLED=true` 升级。按需经过2/3/4再到5，DDL 整事务，不支持旧二进制滚动混跑或只改版本号。
- schema5 关闭举报开关只关闭入口，不删除举报、私有备注或旧订阅；既有通知仍随业务事务记录。回退应使用一致备份和配套版本，不把清空新表当回滚。

## API 与输入

前缀：`/api/portal/v1/repos/:id/discussions`。写操作均需 session、正常 Origin/CSRF 和最新共享 `revision`；禁止未知字段/query，响应 `no-store, private`。沿用64KiB请求体和2MiB完整响应上限。

| 方法/路径 | 含义 |
|---|---|
| POST `/topics/:topicId/reports` | 举报可见主题 |
| POST `/topics/:topicId/replies/:replyId/reports` | 举报可见一级/二级回复 |
| GET `/reports` | 本人举报列表，`page`、`status` 可选 |
| GET `/reports/:reportId` | 本人举报详情，无 query |
| GET `/moderation/reports` | 当前 admin 私有队列，`page`、`status` 可选 |
| GET `/moderation/reports/:reportId` | 当前 admin 私有详情/事件历史，可选 `page` |
| POST `/moderation/reports/:reportId/state` | 当前 admin 明确处理或重开 |

提交 body：`{revision, reason, detail}`。`reason` 为 `spam|abuse|off-topic|other`，detail 必须非空/非全空白，最多2048 UTF8字节，保留CRLF，拒绝非法Unicode/控制字符。不能代报、伪造 reporter、actor、时间或初始状态。

处理 body：`{revision, status, note}`。note 同样非空且最多2048 UTF8字节；无“只改状态不留记录”入口。服务端分配 UUID、reporter/actor、时间和版本；保存提交时目标 `contentVersion`，不复制原文标题、正文或历史快照。

列表每页20、真实 total，按提交 `created_revision DESC,id` 稳定排序；状态处理不改变提交排序。状态过滤只接受四种精确值。私有事件每页20、`version DESC`，创建事件也计入 total。

## 可见性与隐私

- 当前 read 成员可举报可见主题、一级回复和二级回复；主题隐藏、回复隐藏或父回复隐藏均404，即使提交人是 admin 也无普通提交旁路。跨仓库/不存在目标404。
- 可见但锁定、关闭或分类归档的内容仍可举报；这不解锁原内容。归档仓库禁止所有写，允许有资格的读取。
- 本人列表/详情只有自己提交的 reason/detail、目标不透明ID/提交时版本、当前状态/举报版本和时间；没有 reporterId、处理人或私有备注/事件。目标后来隐藏，本人仍可查自己提交的数据，但不会重新获得隐藏原文。
- admin 通过普通本人入口也不能查询他人举报。必须使用明确 `/moderation/reports` 入口，才能查看 reporterId 和私有处理历史；可查看隐藏目标关联举报，但仍不回放目标正文。
- 举报不会自动隐藏、编辑、采纳/取消采纳、加标签、锁定或关闭目标，也不改历史/回复树/订阅/通知。不会向被举报人广播举报或私有处理备注。单独的显式治理操作仍保留原有语义（例如隐藏已采纳回复会清除采纳）。
- 审计只记录 repo/actor、共享 revision、report/target ID、action/status，不记录 reason/detail/note、目标原文、登录名或 token。备份含私有数据，必须按敏感数据保护；这不是匿名举报或安全擦除功能。

## 状态、事务和容量

- 新举报初始 `pending`。`pending` 与 `reviewing` 可互转，也可进入 `resolved` 或 `dismissed`。
- `resolved/dismissed` 只允许明确重开到 `reviewing`；不能直接变回 pending 或互换终态。相同状态422，非法迁移409。
- 同一 reporter/目标最多一个 active（pending/reviewing）；终态后可重新提交，但旧举报重开时必须重新检查重复和 active 容量。
- 每 reporter/space 最多100 active，每 space 最多10000 retained reports，每 report 最多50 events（含创建），每 space 的 detail+note 合计最多32MiB。单字段仍受2048字节限制。
- 达限整事务413，不自动删除/淘汰旧记录。50次事件后不能再迁移，包括结案；管理员应避免无意义反复切换，人工归档/扩容和私有数据保留政策尚未交付，不能假设无限处理次数。
- `BEGIN IMMEDIATE` 内完成当前目标可见性、去重/容量、report/event、共享 revision CAS；SQL/冲突失败不留半条记录。两个相同旧 revision 写最多一个成功，另一个409。
- 每次原生 await 前后复核初始身份对象/token/grant、当前仓库权限和 incarnation；加载后的读结果还要通过最终 revision 证明，期间变化丢弃载荷。共享 revision 是整个 space，不是 report 局部锁。
- SQL COMMIT 已尝试或提交后审计/授权/回执无法确认时返回 `503 DISCUSSIONS_WRITE_UNCERTAIN`。可能已应用，**禁止自动重试、回滚或补偿**；由仍有权限者独立只读核对列表/状态/事件。身份权限与 SQLite 不是跨系统原子事务，最终观察之后仍有窗口。

## 离线保留与恢复

通知离线 retention 同时接受精确 schema4/schema5。schema5 的两张举报表进入完整 generation 摘要；通知导出不含举报私有数据，candidate 只能删除明确选中的通知并推进一次共享 revision，不得修改举报。即使私有备注变更未推进 revision，也使旧 generation 失效。不能靠伪造 receipt 的候选文件 hash 批准额外改动。

原 managed backup 是整库保护，schema5 举报与事件随同备份/新路径恢复；其确定性服务测试和真实门户停写后的离线复制/重启验收是两种不同证据，不冒称生产整站灾备。不能在线复制孤立主文件或忽略 WAL，也不能将通知 metadata export 当作私有举报备份。

## 尚未解除的边界

本能力为 API-only；新举报 UI、全站通知、私有数据保留/擦除和外部处理系统未实现。容量 fixture 不是生产容量签收，字段/事务预算也不是整体 HTTP deadline 或全局限流。仍需非作者隐私评审、真实部署资源/ACL/备份密钥/运维及生产批准。学校 SSO、其它 F13 与其它 B 缺口继续按台账推进，不以测试或迁移单独增加完成计数。

## A/C 接入交接

- A：从当前讨论读取 `revision`，明确提交目标与原因；普通用户只展示本人记录和状态。管理员处理页必须使用 `/moderation/reports`，不得把私有备注混入本人回执。409 时重读，不自动二次提交；503 不确定时只读核对本人队列或处理历史，不重发。
- C：确认有实际受理人及替补，限当前仓库 `admin`，不要仅为接单给普通成员赋管理员。确认终态后重报政策（候选允许主动重报）、私有库访问和备份 ACL、停止写者后的升级/回退及发布复查，再决定是否开放测试入口。
- 复验使用 `node --import tsx scripts/verify-collaboration.ts --discussions-reports-portal`，只允许新建隔离 Gitea 和虚构数据，不使用既有业务库。B 本轮开发、B1 的 5 人试用、C 的独立签收和测试发布分别记录。

## 2026-11-20 隔离复验

- 在 B1 基线加本候选上，真实 Gitea 28.2.0、三个虚构用户、本人 OAuth 的 11 组验收通过：三类讨论目标、本人/管理员视图隔离、私有受理历史、并发与重复拒绝、管理员降权和成员撤权、schema4→5 升级、关闭开关保留及离线恢复。原生 Issue/PR/refs 不变，举报链路不写原生服务。
- 本机证据：`.runtime/phase2-isolated-1795178625918/discussions-reports-portal.json`。日志和测试库只保留在隔离工作目录，不能当作 C 的独立验收或正式运营审批。
