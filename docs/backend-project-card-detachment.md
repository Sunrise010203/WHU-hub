# Projects 卡片解绑后端

F09独立、可逆的当前Project卡片解绑。不删除Issue/PR、Project或列，不移动到其它Project；不含卡片排序/批量/跨仓、新UI/DB/额外scope。学校SSO排除，仅本地提交，不自动push/合main/部署。

## 开关、权限和接口

严格`WEB_PROJECT_CARD_DETACHMENT_ENABLED=false`，开启依赖`WEB_PROJECTS_READ_ENABLED=true`；不依赖或开启placement、Project write或列管理。原精确四scope不变。当前登录、非归档write（无需admin）、open仓库Project、明确Projects及候选/看板对应Issue/PR单元、同一actor/token/grant/本地会话必需；Demo422，不模拟成功。

根`/api/portal/v1/repos/:id/projects/:projectId/cards/:number/detach`，ID须规范安全正整数；number是仓库讨论编号，非PR数据库ID或全局Issue id。无query：

- `GET/HEAD /manage`返回既有`ProjectCardPlacementManagement`最小投影：`{project:{id,title,description,state},card:{id,number,title,state,kind,updatedAt},columns:[{id,title}],columnId:number|null,revision,nonAtomic:true}`。HEAD成功空正文；无GET/HEAD正文或传输标记。未绑定可读`columnId:null`，写时409无派发。
- `POST`仅接受全部字段`{expectedRevision:"<64位小写hex>",confirm:true,nonAtomic:true,action:"detach"}`，bodyLimit16KiB，Origin/CSRF/会话及维护守卫。无客户端columnId/globalIssueId/URL、正文或排序字段。
- 成功200：`{card,columnId:null,revision,nonAtomic:true}`，类型`ProjectCardDetachmentResult`；card仍为实际存在的讨论，不是被删除对象。响应/错误私有no-store，不披露正文、其它Project的ID/内容、其它卡片清单/计数或原生配置。

关闭503、匿名读/退出GET401；匿名或退出后的POST可能先由全局CSRF403拒绝。read成员403、归档/closed Project409、当前单元明确关闭422（若原生已因讨论单元隐藏当前alias则404）、不可见/外来资源404、旧revision/观察变化409、畸形502/容量413。新路由复用既有管理快照错误码，包括`PROJECT_CARD_PLACEMENT_CHANGED`、`INVALID_PROJECT_CARD_PLACEMENT`等；未绑定写409 `PROJECT_CARD_NOT_BOUND`。

## 归属、容量和派发

复用[卡片绑定/移动](backend-project-card-placement.md)完整有界候选/Project/看板快照：20列、全看板100卡片、候选最多100个同仓仓库Project成员，正文最多256KiB，仅内部指纹。完整原生分页以空页终止，不截断；不能枚举的成员、跨仓/组织/个人Project成员422，不猜测“未绑定”。看板必须精确定位候选所在列并与alias的当前Project成员关系一致。

客户端revision绑定actor/token/精确grant、仓库、Project元数据/config、完整有序看板及候选内容/成员。写前两次一致快照、当前revision和已绑定检查、最后授权；从服务端快照取列ID和全局Issue alias ID，单次固定原生`DELETE /projects/:projectId/columns/:columnId/issues/:globalIssueId`，无正文。仅204空响应作为原生确认；满100卡片可解绑，不增加容量。

写后再完整回读：当前Project成员必须移除且所有列均不再定位该候选；其它已观察到的成员ID集合、讨论id/number/title/state/kind、正文/content_version、Project元数据/config和所有列/其它卡片投影及顺序保留。候选updatedAt可因原生操作变化，不对其它Project另建全站账本。最后授权复核及ID-only审计`project_cards.detached`，detail=`projectId:globalIssueId:oldColumnId:non-atomic`。

任何原生写调用后的失败均503 **`PROJECT_CARD_WRITE_UNCERTAIN`**：状态/超时/不合确认、未应用、回读不一致、撤权/退出/身份或精确grant变化、最终授权/审计失败。可能已执行，不回私有部分成功、不自动重试、重新绑定或补偿。仍获授权时只读人工核对；撤权后不得继续读私有状态。开关关闭不能恢复已解绑关系。

## 原生事实与非原子限制

Gitea28.2.0实测非admin writer成功204空响应；重复、错误列、外来列/跨仓Issue404且错误列不改变绑定；PR使用全局Issue alias，closed讨论可解绑，讨论本体/内容及控制Project保留。read403、closed Project403、归档423、Projects关闭403、真实撤权读/写404。**Issue/PR单元关闭时原生DELETE仍204**，门户不能仅依赖原生权限。错误If-Match仍204，无expected-membership CAS。

revision不是原生锁、原子授权或幂等键。最后检查后并发仍可能变化；解绑/重绑回同一列的ABA等不能保证检测，写后核验不能防止/撤销并发覆盖。重复请求在当前未绑定时409，不等于跨重启持久幂等或对未来重新绑定关系的重放保护；不得自动重放未知请求。

管理快照最坏454固定JSON GET，一次解绑最多1362固定JSON GET加1原生DELETE，另有多次身份/仓库检查；复用底座有界但没有整体deadline/取消/全站并发/速率和生产容量保证。C须独立预算，默认关闭。不是完整F09/全B结项：卡片排序/批量/跨仓、未分配成员管理、Project/列删除、列排序/默认切换、字段/筛选/迭代/路线图/自动化及A新UI/C非作者/生产签收仍缺。真实成功和失败均见[回执](evidence/2026-11-13-project-card-detachment.md)。
