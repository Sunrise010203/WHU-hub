# Projects 完整现有列顺序调整（非原子）

F09限定能力：显式提交完整现有列ID顺序，最多20列；只调整sorting，不创建/删除列、不动卡片。不提供原子批量事务、自动续跑/恢复、持久幂等或新UI。学校SSO排除，仅本地提交，不自动push/合main/部署。

## 开关与HTTP

严格`WEB_PROJECT_COLUMN_PERMUTATION_ENABLED=false`，依赖`WEB_PROJECTS_READ_ENABLED=true`。独立于单列sorting、标题颜色、默认列、Project和卡片写开关，不启其它写。原四OAuth scope不变；当前同actor/token/精确grant/会话、非归档write仓库、明确Projects单元、open仓库Project必需，无需admin。Demo422；不要求无关Issue/PR单元，不读取卡片。

根`/api/portal/v1/repos/:id/projects/:projectId/columns/permutation`，ID为规范安全正整数，不接受query。

- `GET/HEAD /manage` → `ProjectColumnsManagement`：`{project:{id,title,description,state},columns:[{id,title,color,default,sorting}],revision,nonAtomic:true}`。完整0..20列，空Project为空数组；HEAD空正文，读入口拒绝正文/传输标记，私有no-store。
- `POST /`（实际路由不含末尾斜杠）只接受`{expectedRevision:"<64位小写hex>",confirm:true,nonAtomic:true,columnIds:[7,6,5]}`，成功200返回相同管理形状。bodyLimit16KiB，保留Origin/CSRF/维护守卫。
- columnIds必须是完整当前集合、无重复、安全正整数number数组。缺/多/外来集合或旧revision409；重复/坏ID/额外字段/非显式确认400；超过20项或body超限413。不接受排序值、标题/颜色/default。
- **ID顺序已相同即409 `PROJECT_COLUMN_NO_CHANGE`，即使原sorting不规范；0列和1列也是no-op，无写。** 不把同序请求当规范化工具。
- 关闭503；匿名/退出GET401，POST可先CSRF403；read403，归档/closed409，Projects关闭422、未知/畸形上游502、容量413。原单列接口形状/语义不变，仍拒绝columnIds。

## 调用与失败边界

复用[单列sorting管理与写入](backend-project-column-order.md)完整有界双观察、原生sorting非降序检查及当前授权。初始完整管理revision验证集合；按请求下标i将目标列sorting规范为i（0..n-1），已经等于i的列跳过。每个实际步骤独立重新核验最新revision、Project config、选定列其它字段/默认标志、其它列metadata及相对顺序，再固定原生PATCH，正文仅`{sorting:i}`，完整回读及最后授权。

全部步骤后另取完整管理快照，要求最新revision、完整期望ID顺序和sorting0..n-1都一致，最后同身份授权与整体ID-only审计。逐列审计`project_columns.ordered` detail=`projectId:columnId:non-atomic`；整体`project_columns.permuted` detail=`projectId:non-atomic`。不记录标题/排序值或卡片内容。逐列审计可能在部分失败后保留，**不是持久操作回执/幂等证明**；原生已经改变但步骤核验失败也可能没有逐列成功审计。

首次原生PATCH派发前失败保留原错误；**任何一次派发后发生错误均503 `PROJECT_COLUMN_PERMUTATION_UNCERTAIN`**。包括第一PATCH失败/超时/坏响应，后续预检409、授权/配置变化，最终回读或审计失败。停止剩余步骤，不重试、不续跑、不反向恢复或补偿，不返回私有部分结果。

提示用户：列顺序可能已部分执行，请在仍获授权时只读核对全部列，不要自动重发、续跑或反向恢复。撤权/退出不得继续读；恢复授权后也须重新读取，明确人工决定新的完整操作。验证夹具中的显式恢复是独立测试决定，不是产品自动补偿。关闭开关不会撤销已执行前缀。

## 原生限制、成本和交付边界

Gitea28.2.0实测普通writer可用sorting0..n-1表达完整顺序，错误If-Match仍200；第二请求404时首个PATCH保留。没有跨列事务/CAS/锁/持久幂等。两次观察和最终读回不能防止最后检查后的覆盖、撤权窗口或ABA，更不能撤销并发写。新操作规范化sorting，**显式恢复原ID顺序不等于恢复原sorting数值**。

最坏初始12＋20×36＋最终12＝**744个固定资源JSON GET＋最多20 PATCH**，另有大量当前身份/仓库核验。HEAD与管理同成本；无整体deadline/取消/全站并发/速率或生产容量承诺，不自动轮询；C独立预算与非作者签收前保持关闭。

真实原生与双context四scope OAuth使用全新私库，含普通Issue/真实PR及Control Project绑定，独立对比metadata/default/config、卡片/讨论和refs。另在产品外明确注入真实native降权（非mock响应）验证一个PATCH已应用、503停派无补偿；恢复授权后用fresh revision显式发起独立恢复。此证据不是产品冻结全看板/并发卡片账本或生产验收。见[回执](evidence/2026-11-13-column-permutation.md)。

列/Project删除、卡片排序[原生路线NO_GO](backend-project-card-order.md)/批量/跨仓、表格/字段/筛选/迭代/路线图/自动化、新UI/非作者/容量/生产仍缺，F09/全B未完成。累计48是限定能力/修复子项，不是48个完整包。
