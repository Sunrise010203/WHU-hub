# 保存统一路线图配置（限定能力）

## 范围与开关

`WEB_PROJECTS_SAVED_ROADMAPS_ENABLED=false` 独立默认关闭，启用要求 `WEB_PROJECTS_SAVED_VIEWS_ENABLED=true` 及其既有依赖。仅 Gitea；无新 UI、新 OAuth scope、原生产品写、结果缓存或全站索引。沿 `PROJECT_VIEWS_DB_PATH`、Gitea origin 和 schemaVersion1 绑定，独立加性表 `project_saved_roadmaps`；旧 `project_saved_views` 行和响应形状不变。

配置归属一个明确仓库 Project（anchor），保存一个固定 UTC 时间窗和 1..5 个明确同仓/跨仓目标，沿[统一路线图](backend-project-portfolio.md)的稳定字段 UUID、日期/手动迭代/循环迭代时间源及现有查询语法。不保存卡片、时间轴、授权凭据或应用结果；固定窗口不自动滚动。保存只校验定义语法和当前目标归属/权限，不扫描卡片，也不承诺未知字段存在或定义可执行；apply 再完整验证真实字段、值、成员和日期。

不强依赖 portfolio 开关：关闭 portfolio 或字段类型功能时，完整定义仍可读取、显式修复和归档；不会悄悄丢掉查询条件。apply 要求 portfolio 与所有相关旧门禁，关闭返回 503。

## HTTP

前缀 `/api/portal/v1/repos/:id/projects/:projectId/saved-roadmaps`：

| 方法/后缀 | 请求 | 成功响应 |
| --- | --- | --- |
| GET/HEAD（列表） | `page` 正整数≤10000；`archived=true\|false`，默认 false | `{items,page,hasMore}`，每页20 |
| POST | `{name,visibility,definition}` | `SavedProjectRoadmap` |
| GET/HEAD `/:roadmapId` | 无 query/body | `SavedProjectRoadmap` |
| POST `/:roadmapId/update` | `{revision,name,definition}` 全替换 | `SavedProjectRoadmap` |
| POST `/:roadmapId/archive` | `{revision}` | 仅 `{id,revision,archived:true}` |
| POST `/:roadmapId/restore` | `{revision}` | `SavedProjectRoadmap` |
| GET/HEAD `/:roadmapId/apply` | 无 query/body | `{savedRoadmap,roadmap:ProjectPortfolio}` |

所有层拒绝未知键，名称去外侧空白、非空且≤160 UTF8字节、拒控制字符。ID 为 UUIDv4；revision 为正安全整数。visibility 仅 personal/shared，不能修改归属、creator 或 visibility。正文32KiB，规范定义24KiB；完整列表和最终 apply 包装256KiB，超过整请求拒绝，不截断。查询规范化并强制 `includeUnassigned:'true'`；时间窗/目标/查询沿 portfolio 限制。

`SavedProjectRoadmap` 包含 `schemaVersion:1,id,repoId,projectId,creator:{id,login},visibility,name,definition,revision,archived,createdAt,updatedAt`。内部目标仓库安全绑定不返回。归档配置可读但不能 apply/update；恢复需归档状态和当前版本。无永久删除、所有权转移、创建幂等或同名唯一保证。

## 权限与持久化

- 当前 anchor read 是共同前提；个人仅 creator 的 ID+login 可见/管理，普通 read 用户也可管理自己的个人配置。共享当前 anchor read 可读，当前 write 可管理，不只限创建者。
- get/list/restore 和新定义写前后核验每目标当前 read、Projects 单元及原生仓库 Project 归属；绑定仓库 id/ownerId/owner/name，改名或转移必须显式更新重新绑定。固定和独立刷新 actor/token/grant 不能在请求中替换。
- list 对包括第21条探测项在内的完整候选两轮授权，任一失权整页拒绝，不返回其它条件/hasMore，也不把失败伪装为空列表；最后同步确认完整 SQL 候选页没有新增、修改或重排。get 两轮目标检查后同步检查定义版本。
- 旧目标失权或删除时允许 update **只授权完整新定义**；archive **只授权 anchor** 并返回最小回执，不泄露旧敏感条件。restore 仍要求全部旧目标。anchor 归档禁止所有配置写；归档目标仓库仍可作为只读来源。
- 每 anchor 的个人域各100、共享跨创建者合计100，含归档。创建容量用 BEGIN IMMEDIATE；更改使用 SQL revision+状态 CAS。没有新业务结果表，也不改旧保存查询数据。
- 写后审计、授权或版本确认失败返回 `409 SAVED_ROADMAP_WRITE_UNCERTAIN`：可能已经提交，先只读核对，不盲重试、不声称回滚。

## 实时应用与最终证明

apply 读取可见定义/版本后复用真实 portfolio：所有目标预授权、两轮完整未筛/已筛观察、最后各目标原生/身份/三单元复核。底层完整100成员关系、未筛256KiB及零命中不能掩盖错误的门禁保留。

portfolio 第六个可选内部 completion 门禁，在原生终检后再异步复核 anchor/全部目标绑定及最终身份。所有 await 结束后，连续同步执行所有目标字段 revision 证明和保存定义 revision 证明，此后无 await。末段原生检查期间实际修改先前字段或保存定义，分别拒绝 `PROJECT_FIELDS_CHANGED` / `SAVED_ROADMAP_CHANGED`，不返回旧结果。旧 preview 不传 completion，既有调用兼容。

这不是原生、权限和 SQLite 的分布式事务。原生 ABA、目标最后观察之后的变化窗口、最终观察之后的撤权仍未解决；本地同步证明不等于原生 CAS 或原子撤权。多目标及保存配置终检增加原生 GET/授权成本，无整体 deadline 或生产请求/并发容量承诺。默认关闭，需 A/C 非作者及生产独立签收。

仅一个配置生命周期加 live apply 的限定能力，不按 CRUD/API/测试拆计。跨项目依赖/关键路径、全站发现、燃尽/自动分配/可靠事件/通用自动化及其它 F 域仍未完成；不是完整 F09 或全 B。学校统一登录排除。
