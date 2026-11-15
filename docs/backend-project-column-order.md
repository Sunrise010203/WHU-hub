# Projects 单列排序值调整

> 后续另有独立默认关闭的[完整现有列顺序调整](backend-column-permutation.md)，非原子逐列执行；下文只描述本单列接口，不因新能力改变旧契约。

F09限定排序切片：只修改指定原生列的sorting，不更改默认列、标题/颜色、Project配置或发送卡片写入。不提供整列置换、任意拖拽位置/批量重排、新UI/DB或额外scope。学校SSO排除，仅本地提交，不自动push/合main/部署。

## 开关与接口

严格`WEB_PROJECT_COLUMN_ORDER_ENABLED=false`，开启依赖`WEB_PROJECTS_READ_ENABLED=true`；不依赖或开启columns标题/颜色、Project write、卡片绑定/解绑等其它写。当前非归档write（无需admin）、open仓库Project、明确Projects单元、相同actor/token/精确grant/会话及原四scope必需。Demo422。仅列元数据，不要求无关Issue/PR单元或读取讨论/卡片内容。

根`/api/portal/v1/repos/:id/projects/:projectId/columns/order`，ID均规范安全正整数，无query：

- `GET/HEAD /manage` → `{project:{id,title,description,state},columns:[{id,title,color,default,sorting}],revision,nonAtomic:true}`（`ProjectColumnsManagement`）。完整有界最多20列、原生每页20以空页结束；空Project返回空数组。HEAD空正文，无GET/HEAD正文或传输标记，私有no-store。
- `POST /:columnId` → 200 `{column,columns,revision,nonAtomic:true}`，`ProjectColumnOrderResult`；columns为实际原生顺序的完整元数据，不返回卡片/计数、creator/邮箱/URL、template/card配置。
- POST仅接受全部字段`{expectedRevision:"<当前管理快照64位小写hex>",confirm:true,nonAtomic:true,sorting:127}`。sorting为整数[-128,127]，支持负值与明确0，不接受字符串/小数/null/越界或title/color/default/columns等额外字段。bodyLimit16KiB，保留Origin/CSRF/维护守卫。原title/color接口仍拒绝sorting。

旧revision/状态变化409；同sorting409 `PROJECT_COLUMN_NO_CHANGE`，不派发；不存在于当前完整清单的列404。关闭503，匿名读/退出GET401，匿名或退出POST可先CSRF403；read403，归档/closed409，Projects关闭422、未知/畸形502、容量413。错误沿用列管理的`PROJECT_COLUMNS_CHANGED`、`INVALID_PROJECT_COLUMNS`等，不另造同义异常。

## 观察、排序和派发

复用[列管理](backend-project-columns.md)双观察：完整有序元数据、原生Project元数据/config、当前仓库/actor/token/精确grant/会话绑定revision。额外拒绝sorting降序的畸形上游，不自行排序掩盖原生异常。写前两次一致管理快照和最后授权，再**单次**固定原生`PATCH /projects/:projectId/columns/:columnId`，正文仅`{sorting}`。

原生200投影必须仅指定列sorting改变；完整回读必须保留Project配置、选定列其它字段/默认标志、其它列完整元数据及相对顺序，且整体按sorting非降序。返回前再次授权和ID-only审计`project_columns.ordered`，detail=`projectId:columnId:non-atomic`，不记录标题/颜色/排序值。20列时仍可调整已有列。

sorting是原生排序键，不是下标。**相同值可并存**，不保证唯一序号或任意精确插入位置；返回当前原生顺序，不规定同值列按ID排列。只变一个键，可能无法表达完整拖拽意图；不会在后台为其它列自动编号。最小/最大值也不承诺在另有同值列时独占首/尾位置。

任何原生写调用后的失败均503 **`PROJECT_COLUMN_WRITE_UNCERTAIN`**：状态/超时/响应、未应用、目标/其它列/配置变化、撤权/退出/单元/actor/token/grant变化、最终授权或审计失败。可能已执行，无私有部分成功、不自动重试、反向排序或补偿。仍获授权时只读人工核对，退出/撤权后不得继续读取；关闭开关不撤回原生改变。

## 原生限制与验证边界

Gitea28.2.0实测nonadmin writer可200写-128/127/0，同值重复仍200，错误If-Match也200；无原生CAS或持久幂等。最后检查后仍有并发覆盖窗口，写后核验不能防止或撤回覆盖；状态恢复原样的ABA也可能无法识别，revision不是跨重启重放保护。

产品管理只核对列元数据，不读取/冻结全看板或全成员账本。原生/真实OAuth夹具验证本次排序保留普通Issue、PR的实际列绑定、内容和refs；不把此结果扩大成并发下所有卡片状态已被产品核验。首次原生门禁保留检查曾因closed/reopen夹具导致嵌入Project更新时间变化而失败，修正及原始失败见[回执](evidence/2026-11-13-project-column-order.md)。

最坏管理12固定JSON GET、排序36加1PATCH，另有多次身份/仓库检查；无整体deadline/取消/全站并发/速率/生产容量签收，C须独立预算，默认关闭。完整置换和默认切换已有独立限定接口；卡片排序/批量/跨仓、Project/列删除、字段/筛选/迭代/路线图/自动化、新UI与A/C非作者/生产仍缺，F09/全B未完成。
