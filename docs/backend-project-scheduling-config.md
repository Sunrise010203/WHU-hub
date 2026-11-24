# 多Project持久排程配置

> 2026-11-24 P0 本地收口：已真实复现并最小修复其它 SQLite WAL/SHM 消失/重建造成的归档提交后 ENOENT→UNCERTAIN；原历史失败缺内部 trace，不宣称唯一根因。最后候选配置79/相关281/标准全量4403全部通过、类型/build通过，真实原四scope双身份配置10组+旧预览11组及native/portal重启通过。原失败与首修失败保留；详见[P0最终证据]( evidence/2026-11-24-p0-scheduling-path-race.md )。用户已授权阶段验收后同步GitHub main，目前待集成验证；不含生产部署/开关。R02.4仍IN_PROGRESS，12 VERIFIED/1 IN_PROGRESS/32 TODO，全B goal active；下方旧时点结论和禁止push描述保留为历史，不替代新授权及当前状态。


`ProjectSchedulingConfigs`事务内核已接当前权限worker与独立默认关闭公共HTTP。直接调用store并传actor/binding仍不是当前授权证明；不能据此签收排程日期写回、R02.4或全B。临时只读预览仍见[独立契约](backend-project-resource-scheduling-preview.md)。

## 默认关闭公共接口

明确开启`WEB_PROJECTS_SCHEDULING_CONFIG_ENABLED=true`，依赖`WEB_PROJECTS_RESOURCE_SCHEDULING_ENABLED=true`及其原依赖链。显式绝对专用`PROJECT_SCHEDULING_DB_PATH`，所有环境（包括测试）均不自动使用memory/默认路径。与其它配置DB及其WAL/SHM隔离，拒绝静态目录、真实路径/junction别名和hardlink；开库前、每请求存储访问及最终同步证明检查路径/文件身份。开关关闭不打开DB；已存在路径仍须非公开，不能靠关闭API掩盖静态暴露。其它SQLite自动生成的regular/缺失WAL与SHM只解析规范父目录+文件名，避免最后连接关闭unlink/recreate造成误报；链接仍完整realpath，排程自己的main/sidecar、其它main DB、权限错误和文件身份检查不放宽。内部UNCERTAIN保留cause供诊断，HTTP不返回cause或私有路径，无自动业务重试。文件目录管理者仍须受信任，不承诺对抗任意本机文件权限攻击者。

根路径：`/api/portal/v1/repos/:id/projects/:projectId/scheduling-configs/:configId`，configId为客户端提交前就知道的小写v4 UUID。

|方法|后缀|正文|
|---|---|---|
|GET|无|无；返回当前完整配置，允许任务图已陈旧|
|POST|`/create`|`{actorId,confirm:true,name,definition}`，重复ID409，不重放|
|POST|`/update`|`{actorId,confirm:true,revision,name,definition}`，完整替换定义|
|POST|`/archive`、`/restore`|`{actorId,confirm:true,revision}`|
|POST|`/preview`|`{revision}`；返回`{configuration,preview,complete:true,nonAtomic:true}`|

全部query/未知键/GET正文拒绝，严格32KiB原始字节、UTF8、嵌套重复JSON键和旧Origin/CSRF门禁；不扩原OAuth scopes。写另需`WEB_WRITE_ENABLED=true`及与当前登录ID精确相同的actorId。preview为只读POST，不需WEB_WRITE、actor确认或写权限；归档配置不能preview。返回版本不匹配409；错误只返回error，不附带已观察的私有配置/图。

配置为一个共享多Project场景，没有个人可见性分支；读取者须当前可读anchor及全部保存目标并启用Projects/Issue/PR三单元。GET不检查任务是否仍齐全，便于显式update修复。写操作要求**全部旧、新目标**当前可靠membership证明`projects_write=true`，不能以Code push替代；已移除目标也不能跳过授权，归档仓库/关闭Project只读。所有保存目标出生绑定必须仍精确匹配，改名、转移、同ID重建不静默换绑；anchor变化可能返回404，其它绑定变化409。

create/update/archive/restore均先完整当前原生递归预览（明确unavailable允许保存，但不伪造日期），再最后同步字段证明与事务CAS保存。陈旧任务定义须先显式update修复，不能靠archive/restore绕过完整性检查。旧、新全部目标当前权限核对在最终SQL字段证明**之前**；保存发生在最后同步回调，store写前/后还保留相同证明。审计后再次完整当前预览，并同步核对所有先前字段证明、路径与配置版本。已保存后审计、权限、字段、图、版本或路径失败统一`409 PROJECT_SCHEDULING_CONFIG_UNCERTAIN`，可能已提交；按原ID只读核对，绝不假回滚、自动重试或另建ID。

saved preview将完整配置与**未筛**planning/schedule共同计入256KiB预算，不以展示过滤缩小资源占用或隐藏超限。每次按当前完整图重算，不缓存图/排程结果；保存不写原生业务或日期。原生/SQLite非全局事务、多次观察非原子授权、未观察ABA及请求放大限制继续适用，非生产容量或全局资源预订证明。

## 保存什么

一份明确多Project场景以单一配置保存共享日历、资源、容量、工作量与约束，而非每个Project复制一份：

- 客户端事先明确的v4 UUID、名称、不可变revision、归档状态、创建/更新actor（稳定ID+精确login）与UTC审计时间。
- `definition:{planning:ProjectPortfolioRequest,scheduling:ProjectResourceSchedulingInput}`。planning复用既有严格稳定字段/查询规范化，明确includeUnassigned，最多5个不同Project；完整定义不超过28KiB。
- scheduling复用[工作日/资源/约束内核](backend-project-resource-scheduling.md)的独立配置校验，不制造假native图来验证语法。所有task key是安全整数的`repositoryId:issueId`，仓库必须明确在planning targets内，重复task/资源/引用及未知字段拒绝；校验后深拷贝。
- anchor与全部targets按定义顺序绑定仓库ID、owner ID/type/login、名称、仓库创建时间，以及Project ID/created_unix/creator_id。anchor必须在targets内；同仓不同Project保留各自出生标识，其余仓库身份必须一致。版本归属依赖完整anchor，不因同ID、重命名或转移静默换绑。

**不存**任何私有图、原生Issue/PR正文、当前权限、OAuth凭据、计算结果或资源占用缓存。不同配置是独立显式场景，**不是跨场景的全局资源预订**。公共worker在保存前用真实完整预览/可靠原生上下文证明task完整闭包、绑定来源与当前权限；存储层本身仅证明格式、绑定一致性和事务，不冒称有权访问传入ID。

## schema1与不可变历史

专用SQLite：meta绑定精确Gitea URL与schema1，heads保存最新指针，revisions保存完整不可变版本；不复用字段库/视图库，不改旧schema。传入无关既有数据库、不同origin或不支持schema时拒绝，不加表或补造缺失历史。当前类本身不做生产路径/静态目录校验，公共接线在打开store之前及操作边界执行私有真实路径/别名检查。

每次操作在`BEGIN IMMEDIATE`事务中重新核对全部表/trigger定义及meta；已打开连接也不能在schema版本改变或同名保护trigger被弱化后继续读写。revision更新/删除、head删除或跳回/跳级由SQL trigger拒绝，不仅靠TypeScript。100条配置/anchor（含归档）、100个版本/配置（含archive/restore），达到上限429，不覆写/清理旧历史；不是生产容量签收。

`create(anchor,id,actor,input,bindings,assertCurrent?)`只创建revision1。重复UUID冲突409 `PROJECT_SCHEDULING_CONFIG_CHANGED`，不冒充幂等重放；调用者在提交前就知道完整查找ID。

`change(anchor,id,expectedRevision,actor,'update'|'archive'|'restore',input?,assertCurrent?)`在同一事务内读取完整历史并CAS推进head，只允许最新未归档版本更新/归档、最新归档版本恢复。更新必须完整提交新name/definition/bindings，archive/restore保留定义。保留最初创建者和创建时间，更新者与版本另计。两连接或独立进程竞争同revision仅单赢家。

保存前与写入后、COMMIT前各执行一次调用者**同步**assertion；抛错时head和新revision一起回滚，不出现半份配置。它不是异步当前授权函数；公共worker先完成真实权限观察，再提供同步字段/binding/CAS证明，不得借接口参数冒充授权。

若COMMIT确认丢失或回滚无法证明完成，写操作返回 `409 PROJECT_SCHEDULING_CONFIG_UNCERTAIN`，不把已保存的数据称回滚，不重试。按原UUID/anchor只读核对；这是选择客户端已知ID的原因。进程在COMMIT前退出保留原版本，COMMIT后退出保留新版本。

`get/history`在单一数据库事务内核对head和连续1..N的完整记录，避免并发提交被两次独立SELECT误判为缺口；缺失/重复/断裂历史或结构异常整体拒绝，不补写或返回部分版本。原始有效配置通过深拷贝与JSON持久化隔离调用者修改。此防护以受信任DB管理者/文件为边界，不承诺抵抗拥有任意数据库写权限者删改schema后重新伪造完整历史，也不提供native/SQL分布式原子性。

## 验证与后续

39项存储行为测试：初始可编译30项中28失败/2通过，schema弱化/旧连接两项RED，以及真实COMMIT后丢确认两项RED均保留。包括四种独立进程COMMIT前/后退出、三轮双进程同revision单赢家、两连接竞争、归档/恢复、100配置/100版本边界、作用域/目标出生绑定和SQL不可变保护。

公共接线新增26测试、267相关/4389全服务及类型/build通过，包含真实SQL字段证明、完整预览漂移、旧/新目标writer、配置CAS竞争、已提交后撤权/审计失败UNCERTAIN、陈旧配置读取修复及旧临时preview200/新saved preview413组合预算；真实原四scope双身份OAuth新10组/旧资源预览11组与重启验收、失败原件和逐hash保全以[R02唯一摘要](evidence/2026-11-20-r02.md)及独立冻结索引为准。

**直接继续**显式版本绑定/CAS日期应用、UNKNOWN治理、跨Project写回一致性及真实竞争联验，再其它原约定动作和原目标完整矩阵；不重复实施已接线的配置HTTP。学校SSO排除，不push/合main/部署/替换实例/A UI/Go，全B active；业务计数仍12 VERIFIED / 1 IN_PROGRESS / 32 TODO，不签全R02.4。
