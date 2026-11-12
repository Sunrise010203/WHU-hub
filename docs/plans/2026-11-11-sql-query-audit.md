# SQL query / audit implementation plan

> 使用 writing-plans 制定、executing-plans 执行；承接用户“继续”授权，当前会话完成，不委派。A 审查 F10，不是总计划通知 F10。

**Goal:** 消除已确认的两处本地SQLite N+1，为审计/扫描/提交评价/Pages/回收站热点增加索引，保持接口和授权语义。

**Architecture:** 课程提交页一次取21条（20条+sentinel）、一次取选中20条的全部当前评价；回收站一次读取21条完整记录。不使用缓存、JSON投影重写或新业务存储。仅加性非唯一索引，现有表/JSON/幂等锁/重启恢复不改。

**Tech Stack:** TypeScript、node:sqlite、Fastify、Gitea、Node test、Playwright。

## 方案与边界

选择批量SQL与普通索引，代替缓存（容易陈旧且增加失权风险）或JSON拆表/物化视图（需要业务迁移且超出热点修复）。无产品协议变化，不需要像部分通知一样让调用方选择新语义。只有测量证实的查询才优化。

拟添加6个索引：security_audit(repo)、security_jobs(repo)、campus_submissions(task)、campus_reviews(submission)、static_deployments(repo)、repository_recycle(owner,active)。INTEGER PRIMARY KEY对应rowid，普通索引隐含rowid支持既有排序；学生精确task/student路径继续使用已有复合索引。

索引在构造器IF NOT EXISTS创建，可升级旧库且幂等；大型实际库建索引会占用写锁、磁盘和启动时间，C须先备份及在维护窗口评估，本轮绝不打开真实库。其它组织邀请、Agent列表等SQL也盘点但不凭推测改动；已存在的索引/容量上限及后续测量需求列入交接。

## Task 1：固定基线和失败测试

Files: `scripts/benchmark-sql-queries.ts`、`server/sql-query-performance.test.ts`。

1. 冻结旧76f98f7完整源码到独立忽略目录，不碰现有before-source/junction；备份历史证据。
2. 相同driver/SQLite合成数据，实际调用旧store方法，统计SELECT数量、结果摘要和EXPLAIN QUERY PLAN、50样本p50/p95。只用临时数据库，无生产负载结论。
3. 写失败测试：41→2、22→1；新索引使用；21/20/page2/空页、student/task/owner隔离、评价顺序/重复与缺失、sentinel/其它用户坏JSON不读取、当前评价优先于旧JSON、旧库重开/索引幂等/锁与未知回执保留。
4. `node --import tsx --test server/sql-query-performance.test.ts`，保留预期失败。

## Task 2：最小实现

Files: `server/campus-store.ts`、`server/repository-lifecycle-store.ts`、`server/security-store.ts`。

1. campus按student===null拆静态SQL分支，保持参数绑定及rowid DESC；选前20再批读评价，按submission/rowid排序组装，files不输出。详情入口不改。
2. 回收站直接投影完整行，复用原JSON/标量覆盖语义，保留21条sentinel。
3. 加6个非唯一索引，不改唯一索引或表。运行专项/原queue恢复/幂等/课程/Pages测试，核对实际执行计划。
4. 相同driver测新实现，比较结果摘要；不以减少SQL次数宣称减少Gitea授权读取。

## Task 3：授权与真实集成

1. 课程HTTP验证教师/学生/他人列表隔离与summary无files；审计仅admin、jobs按read、回收站只本人授权继续回归。
2. 全新原生实例/真正OAuth运行受影响的课程、生命周期读取；审计授权单列受控数据+真正OAuth，不能称为真实扫描/Runner或完整业务生产签收。
3. 有原生能力/环境故障则保留失败，不为SQL性能改动放宽权限或修理无关业务。

## Task 4：回归、证据与本地交付

1. `npm test`、`npm run build` → 完整主浏览器 → 课程/Pages，严格串行；保留新报告再恢复历史证据并逐字节校验。
2. 新契约/评估报告记录所有SQL盘点、索引升级/锁/磁盘/回滚成本、真实验证和未解决热点；更新全B台账，区分A审查编号与全量编号。
3. 随Git保留原始计数/计划/日志/摘要，不打包临时db或秘密。per-command已确认身份本地提交，不推送、部署或启用新开关。

## 执行结论（2026-11-11）

- Task 1–2：新增7项SQL测试先6失败/1通过，最小实现后受影响17/17；真实SQLite同driver六组结果摘要完全一致，课程满页41→2、回收站22→1，审计/jobs/部署使用repo索引。保留50样本、实际EXPLAIN、旧archive及driver指纹。
- Task 3：新实例真正原四scope三角色OAuth五组通过，含两条真实原生私有快照、40条明确合成volume、原生空仓库回收、审计admin/read隔离及同DB重启。没有声称真实扫描、全UI或全业务签收。
- Task 4：738服务、TypeScript/Vite、205主浏览器后7课程/Pages严格串行通过；初次测试闭包类型错误和修复后日志均保留。140历史证据恢复逐字节一致；旧版已关闭合成DB副本升级后表/数据摘要相同、二次重开成功，本轮测试监听关闭。
- 交接 `docs/backend-sql-query-audit.md`、回执 `docs/evidence/2026-11-11-sql-query-audit.md` 及随Git原始报告。同步建索引的真实库写锁/空间/启动成本、未测其它SQL与审计治理仍保留。无真实库/配置/旧服务变更、无推送合并或部署，不代表全B结项。
