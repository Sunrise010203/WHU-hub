# SQLite 查询与审计索引交接

2026-11-11，A 审查 F10（不是总计划通知 F10）。本批仅优化已测量的本地读取，不更改 HTTP 协议、授权策略或业务存储归属；作者验证不等于 A/C 签收或生产容量结论。

## 已实施

| 路径 | 旧实现 | 新实现及不变语义 |
|---|---|---|
| CampusStore.submissions | 取21个ID，前20条逐条详情/评价，满页41次SELECT | 一次取21行，截前20后一次批读当前评价；非空页2次、空页1次 |
| RepositoryLifecycleStore.bins | 取21个repo再逐条回查，22次SELECT | 一次取完整21行，复用原JSON/标量投影；ownerId和active仍以SQL标量为准 |
| security audit/jobs、部署历史 | repo过滤但可能全表扫描 | 新增非唯一repo索引，不改变查询/分页/授权 |

课程教师与学生采用两条固定参数化SQL：task或task+student精确筛选，均按rowid倒序。动态IN只生成最多20个占位符，值仍绑定参数；评价按submission、rowid读取，逐提交的插入顺序和重复反馈保留。旧JSON内嵌reviews继续被当前评价表覆盖，列表仍去掉files，详情入口不变。不解析课程第21条sentinel及其评价；回收站则保留原来完整投影21条再由业务层分页的语义。

没有跨请求缓存、权限缓存、第二套数据源、JSON重写或新读事务。两次读取不是同一原子快照，多进程并发写入时不承诺与旧逐条读取具有相同的中间时刻视图。单次批读只限制提交ID数，**不是评价总行数或JSON大小新上限**；提交JSON仍含原有文件数据，需要读取/解析后才去掉files，未承诺解决所有内存成本。

## 六个加性索引

| 数据库/索引 | 列 | 目的 |
|---|---|---|
| campus_submissions_recent | campus_submissions(task) | 教师task列表按rowid倒序；学生继续用已有(task,student) |
| campus_reviews_submission | campus_reviews(submission) | 当前评价批量读取及原详情读取 |
| static_deployments_repo | static_deployments(repo) | 当前仓库部署历史 |
| security_audit_repo | security_audit(repo) | 当前仓库审计按id倒序分页 |
| security_jobs_repo | security_jobs(repo) | 当前仓库最近20项job |
| repository_recycle_owner_active | repository_recycle(owner,active) | 本人有效回收项按repo倒序 |

均在原构造器中IF NOT EXISTS创建；不删改表、唯一约束或原索引。普通SQLite索引隐含rowid；INTEGER PRIMARY KEY的id/repo就是rowid，不额外重复排序列。实际EXPLAIN与同驱动结果见[回执](evidence/2026-11-11-sql-query-audit.md)。

## 授权与运行约束

- store不是授权入口。课程教师/学生名单、仓库admin审计、read任务及回收站本人边界仍在原服务/路由验证；没有用索引命中代替实时权限检查。
- Pages仍逐公开请求独立核验原生公开资格；加索引不能绕过失格404、暂时错误503或绑定检查。
- scan队列恢复、active唯一索引、delivery摘要冲突/幂等、未知生命周期操作资源锁、审计写入和保留规则均未更改。
- 不增删开关或OAuth scope，不自动启用任何既有写能力；未修改真实.env、业务数据库或旧运行服务。

## C 的升级/回滚前置条件

本轮仅复制**已关闭的合成旧库**进行升级，不打开实际数据库。同步CREATE INDEX会占写锁、增加磁盘/WAL或临时空间、延长启动；busy_timeout不是整个迁移的硬deadline。真实大库必须先按现有停写/备份规程取得可恢复备份，确认磁盘余量和版本兼容，在维护窗口测量后启动；合成库毫秒数不作真实库停机承诺。中断可能只建成部分索引，下一次IF NOT EXISTS补齐，仍需检查启动结果而非忽略异常。

回滚旧应用不需要还原表或JSON；这些非唯一索引可保留。若确需删除，只在停止相关写入、备份并核对具体数据库后删除上述六个新索引，不删除既有唯一/幂等索引；下一次新应用启动会重建它们。没有自动执行DROP或VACUUM（删索引也不保证文件立即缩小）。审计保留/容量、运行备份恢复与A/C独立签收仍是独立任务。

## 其余SQL盘点：未测量、未改动

以下按当前源码检查，不冒称全库优化完成；单页LIMIT不意味着扫描工作有界。

| 范围 | 当前情况 / 后续测量 |
|---|---|
| campus任务目录 | kind/teacher和JSON students audience条件；无本批新索引。先测真实分布和授权条件，不随意拆表 |
| campus claims | (task,student)主键支持过滤，但task内rowid排序仍需测量 |
| campus replay/详情/文件 | student+request、id、deployment+path已有唯一/主键；详情评价受益于本批索引，其它不改 |
| Pages sources/runs | sources全表用于调度；runs已有repo索引及每库20条清理；调度/保留规模另测 |
| organization invitations | issuer/recipient历史列表及issuer active计数没有对应普通索引；已有active唯一索引不能替代两类列表。1000是每issuer待处理限制，不是全部历史上限 |
| AgentStore | repo+user列表无复合普通索引；总任务容量1000、返回50，启动解密扫描另有必要语义；不能为了索引绕过解密/恢复 |
| lifecycle operations | resource pending/uncertain有唯一部分索引；actor/kind容量检查及历史治理另测，未知锁不可清除 |
| security调度/恢复 | active部分唯一索引保留；claim按state/source/due/attempts/id条件和启动恢复不属于本轮repo列表测量。审计/历史job长期保留及容量还须治理 |

这些是明确保留的后续工作，不以“已盘点”标为业务完成。依赖告警、真实双角色全流程、实际Fork同步、审核草稿隔离、Release与可靠通知投递等全B缺口继续保留；学校统一登录仍排除。
