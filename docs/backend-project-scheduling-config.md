# 多Project排程配置持久事务内核

当前为内部 `ProjectSchedulingConfigs`，**尚无公共HTTP/CLI/当前权限worker接线**。直接传入actor/binding不是当前授权证明，不能据此签收持久排程产品、排程写回、R02.4或全B。公共只读预览仍见[已接线契约](backend-project-resource-scheduling-preview.md)。

## 保存什么

一份明确多Project场景以单一配置保存共享日历、资源、容量、工作量与约束，而非每个Project复制一份：

- 客户端事先明确的v4 UUID、名称、不可变revision、归档状态、创建/更新actor（稳定ID+精确login）与UTC审计时间。
- `definition:{planning:ProjectPortfolioRequest,scheduling:ProjectResourceSchedulingInput}`。planning复用既有严格稳定字段/查询规范化，明确includeUnassigned，最多5个不同Project；完整定义不超过28KiB。
- scheduling复用[工作日/资源/约束内核](backend-project-resource-scheduling.md)的独立配置校验，不制造假native图来验证语法。所有task key是安全整数的`repositoryId:issueId`，仓库必须明确在planning targets内，重复task/资源/引用及未知字段拒绝；校验后深拷贝。
- anchor与全部targets按定义顺序绑定仓库ID、owner ID/type/login、名称、仓库创建时间，以及Project ID/created_unix/creator_id。anchor必须在targets内；同仓不同Project保留各自出生标识，其余仓库身份必须一致。版本归属依赖完整anchor，不因同ID、重命名或转移静默换绑。

**不存**任何私有图、原生Issue/PR正文、当前权限、OAuth凭据、计算结果或资源占用缓存。不同配置是独立显式场景，**不是跨场景的全局资源预订**。task实际存在/完整闭包、原生绑定真实来源与当前权限，仍须后续worker在保存前用真实完整预览/可靠原生上下文验证；存储层仅证明格式、绑定一致性和事务，不冒称有权访问传入ID。

## schema1与不可变历史

专用SQLite：meta绑定精确Gitea URL与schema1，heads保存最新指针，revisions保存完整不可变版本；不复用字段库/视图库，不改旧schema。传入无关既有数据库、不同origin或不支持schema时拒绝，不加表或补造缺失历史。当前类本身不做生产路径/静态目录校验，后续公共接线必须显式私有绝对独立路径及真实路径别名保护。

每次操作在`BEGIN IMMEDIATE`事务中重新核对全部表/trigger定义及meta；已打开连接也不能在schema版本改变或同名保护trigger被弱化后继续读写。revision更新/删除、head删除或跳回/跳级由SQL trigger拒绝，不仅靠TypeScript。100条配置/anchor（含归档）、100个版本/配置（含archive/restore），达到上限429，不覆写/清理旧历史；不是生产容量签收。

`create(anchor,id,actor,input,bindings,assertCurrent?)`只创建revision1。重复UUID冲突409 `PROJECT_SCHEDULING_CONFIG_CHANGED`，不冒充幂等重放；调用者在提交前就知道完整查找ID。

`change(anchor,id,expectedRevision,actor,'update'|'archive'|'restore',input?,assertCurrent?)`在同一事务内读取完整历史并CAS推进head，只允许最新未归档版本更新/归档、最新归档版本恢复。更新必须完整提交新name/definition/bindings，archive/restore保留定义。保留最初创建者和创建时间，更新者与版本另计。两连接或独立进程竞争同revision仅单赢家。

保存前与写入后、COMMIT前各执行一次调用者**同步**assertion；抛错时head和新revision一起回滚，不出现半份配置。它不是异步当前授权函数，后续worker必须先完成真实权限观察、再提供正确同步binding/CAS证明，不得借接口参数冒充授权。

若COMMIT确认丢失或回滚无法证明完成，写操作返回 `409 PROJECT_SCHEDULING_CONFIG_UNCERTAIN`，不把已保存的数据称回滚，不重试。按原UUID/anchor只读核对；这是选择客户端已知ID的原因。进程在COMMIT前退出保留原版本，COMMIT后退出保留新版本。

`get/history`在单一数据库事务内核对head和连续1..N的完整记录，避免并发提交被两次独立SELECT误判为缺口；缺失/重复/断裂历史或结构异常整体拒绝，不补写或返回部分版本。原始有效配置通过深拷贝与JSON持久化隔离调用者修改。此防护以受信任DB管理者/文件为边界，不承诺抵抗拥有任意数据库写权限者删改schema后重新伪造完整历史，也不提供native/SQL分布式原子性。

## 验证与后续

39项存储行为测试：初始可编译30项中28失败/2通过，schema弱化/旧连接两项RED，以及真实COMMIT后丢确认两项RED均保留。包括四种独立进程COMMIT前/后退出、三轮双进程同revision单赢家、两连接竞争、归档/恢复、100配置/100版本边界、作用域/目标出生绑定和SQL不可变保护。

**直接继续**默认关闭公共create/update/archive/restore/get/preview：严格字节/CSRF/原四scope/WEB_WRITE、全部旧/新目标当前可靠Projects writer、保存前完整当前预览、保存后审计及当前授权/版本核对和UNCERTAIN，读取只读当前目标授权；陈旧任务配置应能读取修复，不能用旧预览结果缓存回放。再显式版本绑定/CAS排程应用及UNKNOWN治理、真实多身份联验和原目标完整矩阵。学校SSO排除，不push/合main/部署/替换实例/A UI/Go，全B active。
