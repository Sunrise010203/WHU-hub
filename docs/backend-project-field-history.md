# 门户字段事务历史（内部底座）

当前仅本地候选；不是公开历史HTTP、燃尽或全R02.4验收，不改A界面。原生0037及全部旧补丁/binary不变。

## 覆盖与安装

`ProjectCustomFields`在现有`BEGIN IMMEDIATE`中把本字段库升级到schema 2：生成独立SQL epoch和数据库观察UTC毫秒，逐scope保存当下完整字段文档基线。旧文档原字节不改，旧revision不归零，已有值/显式清空来源/所有定义均保留。安装失败全部回滚，不留下部分基线或schema标记。

schema 1只有在原origin匹配且没有新历史表时才能安装；schema 2缺表、缺元数据或缺写入门禁拒绝打开，不重新生成epoch。此升级在字段库打开时发生，不等待某次GET；GET本身不新建scope、基线或事件。此前未存在的scope以安装时的空文档作为逻辑基线，第一次成功字段写入才持久化该空基线。覆盖只针对该精确scope key/Project ID；仓库身份改名/转移不自动合并旧scope历史。

`coverage.fromRevision`为基线revision，`prehistoryCertified:false`始终明确：基线里的值只证明安装时所见，不能推造安装前的设置时间、迭代归属、完成历史或actor。不存在的原生Project也不会因内部空scope读获得存在/授权证明。

## 实际共同写点

全部正常字段文档写入共用`ProjectCustomFields.mutate`：

|入口|历史operation|实际记录|
|---|---|---|
|字段create/update/archive/restore|`field.*`|完整定义before/after，含选项/手动或循环迭代/公式|
|required/default|`required` / `default`|真实必填或默认配置变化|
|单卡values|`values`|稳定Issue/PR身份、值、显式clear provenance before/after|
|valuesBatch|`values-batch`|整个批次一个revision，不能拆成假独立提交|
|显式initializeDefaults|`initialize-defaults`|真实效果，不从默认配置倒推旧卡|
|applyAutomationEvent有字段效果|`automation.values`|实际差量及已有规则actor/revision、native事件key/本地ordinal和membership revision|

规则配置/启停、消费位置、仅负责人intent、ignored/stale/unchanged事件、finish/只读acknowledge不增加字段revision，因此不制造字段事件。自动收据及位置与有字段效果的history/document同一SQLite事务；applied/UNKNOWN是实际提交事实，后来的确认不能删改该字段历史，且不证明原提交授权。

手动事件不声称执行actor，因为旧字段存储API没有可信actor入参；自动source是已有策略绑定，不是新增身份认证。公式记录定义/输入，不伪造物化公式值。

## 原子性及旧写者

先验证原revision/历史head，再在同一事务中写差量/推进head，最后CAS当前文档并提交；任何历史写、文档写或既有预算/类型/必填/公式验证失败，字段、历史、新scope基线、自动收据和策略位置全部回滚。接受的same-value操作若原契约递增revision，就保存空差量，不编造值变化。

schema 1旧程序新开库会拒绝schema 2。数据库INSERT/UPDATE/DELETE门禁也拦截升级前已打开连接的原旧SQL写法：没有匹配新revision journal/head不能增写，禁止无事件删除。这不是在线混版本发布方案；当前不部署，实际升级仍应停旧写者并备份完整字段库。门禁不是对数据库管理员的权限隔离，不能防止管理员同时改写历史、当前文档、哈希或触发器。

## 内部完整读取

`history(scope)`在一个SQLite读快照中返回安装基线、全部实际差量、epoch/head和精确重放当前状态。校验scope绑定哈希、连续revision/数量、每一步before匹配及状态hash、链prev hash、当前文档revision/内容和最终head。缺中间/尾事件、损坏基线、旧无历史覆盖或当前文档不匹配整体拒绝`PROJECT_FIELD_HISTORY_UNAVAILABLE`，不会返回已验证前缀、重基线或补造事件。

完整历史最多10000个变更，存储输入和最终JSON各受16MiB门禁；超限`PROJECT_FIELD_HISTORY_LIMIT`，不会截断。存储仍持久追加，不因读取超限删除旧事实；未来产品读取/归档策略尚待实现，不签生产保留期或容量。哈希用于一致性/损坏检测，不是外部签名或不可篡改审计。

事件的`observedUnixMs`是同事务内的实际数据库进程观察时间，不是精确commit时间；时钟倒退原样保留，顺序只认本scope revision。SQL epoch/revision与原生epoch/事件顺序没有分布式原子性，不能把两个时钟排序当可靠全序。自动source能证明所处理事件关联，不能推广成所有手动变更的跨库总顺序。

此读取不暴露产品路由，不自行认证原生Project/成员/当前权限；后续燃尽消费者必须重新证明当前授权、完整历史覆盖和真实原生状态，并明确范围/覆盖不足及跨库不确定性。安装前、缺口、超限或无法确定的原生/SQL关系不得计算完整燃尽。

## 本批验证范围

行为测试涵盖所有共同写点、legacy升级/回滚、真正预先打开且预编译旧SQL的连接、历史/文档注入失败、清空来源、same-value、时钟倒退、损坏/缺口拒绝、16MiB及10001真实事务上限；独立进程双写CAS和事务中实际exit后恢复，包括journal+document已执行但尚未commit时退出。

新真实验收器复用原四scope浏览器OAuth、HTTP配置和独立自动worker链，直接核对这些真实提交的内部SQL历史/收据关联，再用不带凭据的独立Node进程重开读取。该验收不声称已公开历史HTTP或完成燃尽。Go未重跑，原生既有Windows失败/外网skip保留。
