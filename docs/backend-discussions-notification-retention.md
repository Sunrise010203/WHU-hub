# Discussions 通知：受保护离线导出、保留与恢复候选

> 2026-11-16 schema5兼容更新：[私有举报工作流](backend-discussions-reports.md)新增两表后，本工具接受精确schema4十一表或schema5十三表；完整generation覆盖report/detail和私有事件/note，通知候选不得改变两表，export不含举报。讨论库managed全库备份/新路径恢复覆盖5且不主动迁移。新66专项含篡改/伪造receipt与v5备份恢复，真实OAuth停写retention/重启见[回执](evidence/2026-11-16-discussions-reports.md)。下文十一表/schema1–4为原始交付时点，不是当前排除v5；生产/ACL/非作者仍待。


本批补齐[持久通知](backend-discussions-notifications.md)和[本人可见通知清理](backend-discussions-notification-cleanup.md)以外的**文件系统运维者**流程：可处理隐藏内容、已失权/离校收件人及停用讨论空间中的通知，不提供在线管理员代看/代删接口。不新增 scope、依赖、schema/迁移、API、开关或 UI，学校 SSO 排除。

## 权限边界与停写前置

- 这是拥有本地数据库及受保护备份权限的运维者操作，不是仓库 admin 的新能力，不使用用户/OAuth 凭据，不替代审批或当前原生授权。源库始终以 SQLite readOnly 打开，不直接 DELETE、改名、覆盖或自动替换源库；修改只发生在新建候选副本。
- **停止全部讨论库写者，直到确认采用候选或放弃本次操作。** `--stopped` 只是运维者明确声明，不检测进程、不防止别的进程重新启动，也不提供分布式维护锁。SQLite 一致快照不等于停写证明；即使读到一致旧快照，后续源库变化也会使候选过期。
- 运维者须先准备真实、非公开、不可被他人写入的受保护父目录与足够空间。工具拒绝相对路径、点路径段、public/dist 路径分量、符号链接/junction/硬链接文件、链接祖先、已有输出和源/输出重叠。POSIX0700/0600仅防御加固，**不是 Windows ACL 或任意 Web 静态根安全证明**，不防有权限者替换路径的 TOCTOU 攻击。C 必须核对 ACL、挂载、发布规则和磁盘预算。
- 导出的 `before.sqlite` 是**完整私密讨论库备份，含正文/历史**；`notifications.json` 虽只含 ID/动作/时间/状态，收件人和 actor ID 仍属私密数据。都不得提交 Git、放入静态目录或发送到公共渠道。下面示例是虚构路径/仓库，不能不替换就用于真实环境。

## 1. 只读预览与导出

```powershell
npm run ops:discussions:retention -- plan --database "C:\protected\portal\discussions.sqlite" --output "C:\protected\retention\repo1-20261116" --origin "https://git.example.edu" --repo-id 1 --created-at "2026-01-01T00:00:00.000Z" --before "2026-11-01T00:00:00.000Z" --state read --stopped
```

父目录必须已存在；output 必须是全新绝对路径。所有参数必填、拒绝重复/未知参数；库须为固定十一表的 schema4、原始 origin 完全相同、指定 repoId 与规范化仓库创建时间匹配。未知版本/外来表/视图/trigger、quick_check/FK错误、坏通知字段均拒绝，不自动修复或升级旧库。

保留条件严格为 **createdAt < before**；before 须为不在未来的规范UTC毫秒时间，边界相等不删除。`read` 仅选择已读；**显式 `all` 会选择未读及隐藏/失权收件人记录**，必须依运维批准的保留策略确认，不能把它当安全默认或无损操作。单次只处理一个明确仓库 incarnation，最多100000保留 recipient 行；同事件多个收件人副本逐行计数。零命中可以导出预览，不能 apply。

新目录内生成：

| 文件 | 内容 |
| --- | --- |
| `before.sqlite` | SQLite VACUUM INTO 的一致完整快照，不靠复制活跃WAL主文件猜测一致性 |
| `notifications.json` | 全部**选中** recipient 行的元数据；无 title/body/history/login/email/token |
| `plan.json` | 精确源路径、策略、space、revision、总行数/选中行数、快照SHA、导出SHA、十一表及schema逻辑代际摘要 |

stdout只返回 confirmation 完整SHA256、selectedRows、totalRows 和 revision，不枚举收件人。运维者审核策略、选中行和回退点后，复制返回的完整 confirmation；它绑定 plan 原字节，不能只核对短前缀。摘要用于一致性确认，不是防拥有完整文件权限者伪造新计划并取得新批准的数字签名。

## 2. 明确确认后生成候选

```powershell
npm run ops:discussions:retention -- apply --input "C:\protected\retention\repo1-20261116" --confirm "<plan返回的完整64位SHA256>" --stopped
```

重新核对快照、导出、策略、代际及确认摘要，才复制为新 `after.sqlite`。事务中删除精确选中的 space/recipient/id，修改该 space revision 一次；不删订阅、正文、历史、分类、标签、采纳和其他仓库，不因事件 ID 共享而误删未选中副本。隐藏/归档/停用状态保持，不解除业务治理。

候选关闭后核对完整逻辑结果，必须等于从原快照推导的“仅选中行删除+该空间revision增加1”，再生成 `receipt.json`（确认摘要、删除数、新revision、候选SHA和逻辑摘要）。不能仅相信可编辑 receipt 自称的结果。已有候选/receipt 均拒绝重放或覆盖。

SQL/COMMIT ACK、磁盘或receipt写失败时，源库仍保持不变，但候选可能已有提交、文件可能只完成一部分；**没有有效receipt并通过verify，不得采用**。不宣称自动回滚候选文件，不自动删除现场，也不在原路径盲重试；核查后用全新 output 重新规划。删除影响只在之后显式采用候选时进入产品运行。

## 3. 切换前验证与显式采用

```powershell
npm run ops:discussions:retention -- verify --database "C:\protected\portal\discussions.sqlite" --input "C:\protected\retention\repo1-20261116" --confirm "<同一完整SHA256>" --stopped
```

verify核对快照/导出/候选/receipt与推导结果，并核对**原路径**源库的十一表及schema完整逻辑代际。任何业务表（包括别仓）、订阅/已读变化都使候选过期；不能只比较通知数量、单仓revision或用before.sqlite假扮原库。成功返回 `sourceGenerationMatches:true, automaticAdoption:false`，不会改配置、换文件、停/启服务或批准生产。

**结果只证明验证时的读取快照，不是原子文件切换锁。** C 须确保持续停写，再依已批准的变更窗口显式采用候选的新持久路径；保留原路径/前快照作为回退点，先做新路径启动与业务验证再恢复流量。不要在线滚动混用旧文件/候选，不要把活跃库直接覆盖或仅复制主文件遗漏WAL。若验证后任何写者恢复，放弃候选并重新规划。这里不自动执行实际部署/路径切换，生产停写与采用须另行签收。

候选投入运行后新写入会改变它的文件/代际，旧receipt不再是“当前库不变”的证明；它是当时的变更回执。恢复before.sqlite或保留前的旧备份会恢复旧通知，符合恢复点语义，不是幂等去重保证。

恢复的是**逻辑通知行配额**，不是安全擦除或磁盘立即回收承诺。DELETE不清除所有文件空闲页/备份中的旧数据；原库、before快照和旧备份本来就保留原记录。规划空间须同时容纳源库、before/after和元数据/managed备份，不能将此当作法务删除、备份销毁或磁盘压缩工具。

## managed-backup 覆盖

`DISCUSSIONS_DB_PATH` 已进入公共数据库清单：基础讨论启用时必须配置持久文件；只要配置了该路径，**即使所有讨论 API flag 关闭也纳入 managed-backup/restore**。延续/data持久路径、数据库/-wal/-shm碰撞、路径逃逸校验；restore仍验证完整清单/SHA，恢复到新目录并quick_check。可覆盖讨论schema1–4，不主动迁移。

这次仅新增讨论库槽位，不代表所有新业务库或整站灾备已全量签收。**没有将尚未审查的 WEB_INDEPENDENT_DISCUSSIONS_* 标志加入生产批准清单**；原生产预检仍fail closed。全站managed-backup仍要求停止其覆盖的全部写者，包括Gitea等；本批schema4备份单测不是完整原生Gitea灾难恢复/生产认证。

## 验收范围与仍待工作

- 新专项覆盖100000行含失联收件人、严格时间/read/all、隐藏/停用空间、跨仓保全、候选篡改且receipt摘要同步伪造、源库并发变化、SQL/ACK/receipt失败、链接路径、真实CLI以及schema4 managed备份恢复。
- 新真实OAuth链复用原四scope，在实际HTTP业务、真实隐藏/撤权后停全部portal/context，导出/生成候选/verify，证明源库与正文历史保全，再显式新路径启动并继续真实投递、离线恢复和flag关闭期间投递。没有用SQL种子冒充真实OAuth业务；100000容量和故障边界由单测fixture证明，非生产性能负载。
- 无定时自动淘汰、在线运维收件箱、全站/邮件/跨通道可靠投递、订阅者清退/身份系统整合或新UI。生产ACL/磁盘与负载、真实停写采用演练、非作者签收及其余F域仍需完成；不是全F13或全B。详见[验收回执](evidence/2026-11-16-discussions-notification-retention.md)及[当前台账](backend-b-current-status.md)。
