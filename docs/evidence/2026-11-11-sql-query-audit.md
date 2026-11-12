# A 审查 F10：SQLite 查询与审计优化回执

日期：2026-11-11。执行[计划](../plans/2026-11-11-sql-query-audit.md)，[交接与SQL盘点](../backend-sql-query-audit.md)。本批是作者本地验证，未推送、合并或部署；不是总计划通知F10结项，也不代表全B完成。

## 1. 交付与基线

生产代码仅改三个store：课程提交页批读、回收站完整行单读，以及六个非唯一加性索引。接口、授权、审计保留/队列恢复/未知写入锁不改。无缓存或JSON业务迁移，未操作真实业务数据库。

固定旧基线76f98f7完整git archive导出至独立忽略目录；同一个`scripts/benchmark-sql-queries.ts`动态导入旧/新真实store方法，用真实node:sqlite测试。driver只在测试中Proxy统计实际SELECT执行，不加入生产instrumentation。Node v26.10.0、SQLite 3.53.4。

随Git的[原始报告目录](sql-query-audit-20261111/)保留JSON、日志、comparison、源码指纹和SHA256SUMS。不打包DB、archive、node_modules junction、app.ini或凭据。

## 2. 同驱动测量

合成夹具：1042 submissions、20084 reviews、10005 deployments、100021 audit、20021 jobs、10021 recycle。目标repo/owner数据刻意较早且稀疏，偏向暴露旧反向扫描成本；不是所有业务的数据分布。每场景先一次未计时读取/结果与执行计划采集，再50次热读；p50/p95是nearest-rank。断言比较在计时段外，样本全保留。

| 场景 | SELECT旧→新 | p50旧→新(ms) | p95旧→新(ms) |
|---|---|---|---|
| 教师提交页 | 41→2 | 69.8336→0.1272 | 84.1789→0.3058 |
| 学生提交页 | 41→2 | 63.3380→0.1257 | 75.0480→0.3830 |
| 本人回收站 | 22→1 | 1.9754→0.0294 | 4.0322→0.0458 |
| 仓库审计 | 1→1 | 7.5343→0.0305 | 10.2857→0.0398 |
| 仓库jobs | 1→1 | 0.3429→0.0338 | 0.7070→0.0485 |
| 仓库部署历史 | 1→1 | 1.4831→0.0093 | 2.0215→0.0114 |

六场景完整结果JSON摘要逐一相同。旧评价/审计/jobs/部署/回收列表出现SCAN，教师提交页还出现TEMP B-TREE；新实际EXPLAIN均按目标索引SEARCH、无临时排序。学生使用已有(task,student)索引，无额外业务列迁移。

这些是本机合成SQLite热读，不是HTTP/Gitea授权请求测量、并发读写/冷启动容量、生产SLA或统计显著性结论。未隔离全部其它开发活动，未减少原生权限读取。批读最多20个submission ID，评价行数和JSON解析成本未新增总量上限；无跨查询原子快照或总deadline。

## 3. 旧库升级

`scripts/verify-sql-query-upgrade.ts`仅接受固定before报告中的本项目合成runtime目录，复制已关闭的旧版本DB文件到全新目录，不接收业务DB路径。打开新store建索引后，全部业务表定义、rowid和原字段值的流式摘要一致，六索引存在，第二次重开成功。

| 旧库副本 | 升级打开(ms) | 页数旧→新（4096B/页） |
|---|---|---|
| campus | 21.3704 | 2232→2375 |
| security | 37.3364 | 2373→2682 |
| lifecycle | 8.5794 | 564→590 |

`upgrade.json/log`保留原始结果。这不是实际大库备份恢复演练；同步建索引的写锁、磁盘和启动时间风险仍需C用备份/维护窗口验证，见交接。没有删除旧审计、释放未知锁或改变恢复规则来获得更快结果。

## 4. 失败先行与完整回归

| 检查 | 原始证据与结论 |
|---|---|
| 新SQL测试先失败 | red.log：7项中6失败/1通过，旧计数与缺索引断言确实失败 |
| 最小实现专项 | green.log：受影响17/17；本批7项新增，覆盖分页/隔离/当前评价顺序、坏JSON、参数绑定、实际执行计划和幂等重开 |
| 完整服务 | full-tests.log：738/738 |
| TypeScript/Vite | build.log成功；tsc.log保留初次测试闭包union缩窄错误，修正为局部const后tsc-final.log成功且完整构建通过 |
| 完整主浏览器 | browser.log、browser-full-report.json：205/205，4.3分钟，单worker |
| 课程/Pages | campus.log：主浏览器完成后串行7/7，19.1秒 |
| 历史证据 | restored.json及复核：140份历史证据按原字节恢复 |

浏览器使用现有受控transport，不能与下面API-only真实OAuth拼称真实双角色全业务验收。未新增UI或降低断言。

cleanup.json记录本轮4295/4297/4595监听均关闭；旧4484/3180仍无监听，未擅自重启。原checkout两份未跟踪文档保持原状，仅只读记录摘要和mtime；本轮没有修改它们。

## 5. 新实例真实Gitea与OAuth

`.runtime/phase2-isolated-1794397788181/`，独立Gitea4595、门户随机空闲端口；五组通过，原始oauth.log、native-report.json、sql-query-portal-report.json随Git保留。

- 三个真实原四scope OAuth会话；两学生各有真实私有仓库及固定SHA的README快照，教师原仓库404但能看获准作业汇总。
- 两条真实快照加40条显式合成volume构成42条，验证教师首/第三页20/2、两学生各20/1分页且只本人，汇总不含files；当前评价顺序、非名单任务404。没有声称42条都走原生提交。
- 新建真实私有审计仓库，授予一学生read：审计403、另一学生404，job读取200/404，owner能读审计且跨repo夹具不泄漏。审计/job种入是合成已完成数据，不是真实扫描或Runner。
- 实际新建空原生仓库并回收，只有owner回收站可见，外部投影不含内部ownerId/active。
- 同库关停/重开，旧会话401；重新OAuth可读课程和原生回收项。

报告显式标记realOAuth/realGitea、sqliteVolumeSeeded、actualNativeSnapshots:2、actualNativeRecycles:1、actualScannerOrRunner:false、frontendVerified:false、fullBusinessAcceptance:false。仅本轮测试实例被关闭；不重启旧服务。

## 6. 复现与边界

```powershell
# source指向76f98f7完整独立git archive导出；当前driver分别运行同一fixture
node --import tsx scripts/benchmark-sql-queries.ts --source=<旧源码绝对目录> --samples=50 --out=.runtime/b-completion/sql-query-audit/before.json
node --import tsx scripts/benchmark-sql-queries.ts --source=. --samples=50 --out=.runtime/b-completion/sql-query-audit/after.json
node --import tsx scripts/verify-sql-query-upgrade.ts
node --import tsx --test server/sql-query-performance.test.ts
npm test
npm run build
$env:ISOLATED_GITEA_PORT='4595'
node --import tsx scripts/verify-collaboration.ts --sql-query-portal
# 以下严格串行，先备份历史docs/evidence；报告保存后恢复旧字节
$env:CI='true'; $env:TEST_PORT='4295'
npm run test:e2e
$env:PAGES_PORT='4297'
npm run test:campus
```

其它campus JSON audience/claims、组织邀请历史、Agent列表、security调度与审计容量等SQL仅盘点，未测未改。依赖未动，既有3项moderate告警继续保留。F04/F05/F06和本批F10均未随之前PR7进入main；真实双角色全流程、实际同步、草稿隔离、Release、可靠投递及总表其它B任务仍未完成，学校统一登录排除。
