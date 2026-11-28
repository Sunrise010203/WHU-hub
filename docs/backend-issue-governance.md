# Issue 关联读取与管理员治理

> 2026-11-15后续：[跨项目原生依赖与计划关键路径](backend-project-planning.md)已接通完整所选成员/直接边界关系与闭合一致计划DAG分析；64专项、新真实OAuth8及受影响旧链通过，见[回执](evidence/2026-11-15-project-planning.md)。独立默认关闭，无新关系库/原生产品写/UI；不是全站递归闭包/可靠依赖写/资源日历或完整F09/全B，原子性及非作者/生产容量仍缺。以下保留原契约和历史时点。

## 范围与开关

两个独立默认关闭的开关：`WEB_ISSUE_RELATIONS_ENABLED=false`、`WEB_ISSUE_GOVERNANCE_ENABLED=false`。只支持Gitea当前仓库普通Issue，不增加OAuth scope，不改旧详情、评论、状态、metadata或内容编辑接口。全部要求登录、private no-store；写入还需Origin/CSRF与维护模式许可。无新增关系/治理UI，Demo不模拟成功。

本模块只读依赖关系，不提供依赖新增/删除、子任务、重复、模板、批量或Projects能力。新实例实测：自依赖201且持久化，循环/重复依赖500，删除实际201并非schema声明的200；不能直接包装成可靠DAG写入，也不能靠预先遍历保证无并发成环。依赖写仍未实现，不以NO_GO/只读代替完成。

## 关联读取

`GET /api/portal/v1/repos/:id/issues/:number/relations` → `{issue,dependencies,blocks,complete:true,nonAtomic:true}`。

- `dependencies`：此Issue依赖的前置Issue；`blocks`：被此Issue阻塞的后续Issue。每个Issue仅 `{id,number,title,state,updatedAt}`；不返回body、人员、URL或原生仓库对象。原生已有自依赖如实呈现，不伪造图正确性。
- 当前read可读，归档可读；Issue单元必须明确开启。原生关系列表每方向50/页，至多两页数据＋第三页终止空页（最多100条）；只以空页结束，不因短页假称完整。任何超限413、畸形/重复ID或编号502；跨仓或PR关系422整项拒绝，不返回过滤后的“完整”子集，也不访问原生提供的URL。
- 两次完整列表观察必须一致，前后源Issue内容/状态/metadata/版本及最终当前身份/仓库授权复核；变化409，撤权404。它仍不是原子图快照，不能将`complete`理解为跨请求/并发冻结。最坏每请求12次关系列表读取，加源Issue/当前授权复核；不是全站容量、deadline或取消预算验收。

## 管理快照

`GET /api/portal/v1/repos/:id/issues/:number/governance` → `{issue,locked,pinned,pins,revision,nonAtomic:true}`。

必须当前repo admin、非归档且Issue单元开启；作者、普通write、read均不能管理。原生锁定和置顶实测要求admin，不将write误作治理权。快照绑定repo、源Issue ID/编号、标题/正文/作者/状态/创建及更新时间、标签/负责人ID集/里程碑ID、锁状态和完整有序置顶投影；敏感正文仅参与服务端hash，不返回或审计。`pins`沿用上述最小投影，原生无分页，超过100拒绝，不作截断结果。

## 锁定/解锁、置顶/取消

以下均POST，根为 `/api/portal/v1/repos/:id/issues/:number/governance`：

- `/lock`：`{expectedRevision,confirm:true,nonAtomic:true,locked:boolean}`。
- `/pin`：`{expectedRevision,confirm:true,nonAtomic:true,pinned:boolean}`。

返回新管理快照。严格字段/64位小写hash/字面布尔确认；bodyLimit16KiB，query为空；GET/HEAD无body。无变化409 `ISSUE_GOVERNANCE_NO_CHANGE`，旧版本/观察变化409 `ISSUE_GOVERNANCE_CHANGED`。单元关闭422 `ISSUE_UNIT_DISABLED`，单元缺失或畸形502，admin不足403、不可见404、模块关闭503。

双次快照与最后当前admin授权预检；只派发一次原生操作：锁定PUT `/issues/:number/lock`空对象，解锁DELETE无body；置顶POST `/pin`、取消DELETE `/pin`均无body。无自由文本原因、重排、批量、force或额外字段。原生204后回读确认目标bool、源内容/状态/metadata、另一治理状态以及其它置顶相对顺序和投影保持；允许目标Issue正常推进updatedAt，不将其误判为另一个pin变动。

**非CAS**：错误If-Match仍原生204。最终预检后仍可能出现并发修改/撤权，nonAtomic是显式接受限制，不是锁。原生置顶容量规则仍适用；派发后任何非204、网络、回读/授权/审计失败均503 `ISSUE_GOVERNANCE_UNCERTAIN`，不得自动重试、反向解锁/重新置顶补偿。只读核对原Issue和置顶列表。需要原子保证的环境不得启用。

锁定不是冻结整个Issue：原生锁后read成员（含read作者）不能普通评论，但write/admin仍可评论；不承诺阻止作者内容编辑、状态、metadata或所有原生写通道。锁定/置顶可能产生原生系统事件/时间更新。审计仅repo/actor/操作/Issue编号/布尔/非原子标记，无自由文本。

## 验证与交接

新增15项服务测试（含循环多情形），先缺路由失败，再补实现；补充的“锁定已置顶Issue允许原生updatedAt推进”与“pin重用源ID但编号错配”先失败再修复。专项80、完整800服务及构建通过。原生/真实OAuth、完整浏览器、历史证据保全与源码指纹见 `docs/evidence/2026-11-11-b-issue-governance.md`。作者验证不是A/C签收或F08/B全量完成；无新UI、生产开关启用、推送或部署。
