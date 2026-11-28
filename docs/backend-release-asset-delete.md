# Release 单附件显式删除

> 最终验收：18新专项、181相关/2980服务、类型构建/工作台4与八条冻结native/OAuth链通过；[回执](evidence/2026-11-16-release-asset-delete.md)。仅本地交付，生产/非作者未签收；下文是能力边界，不是上线许可。

F18 后端增量：删除当前草稿或正式 Release 中**一个明确选中的附件 ID**，不删除 Release/tag，不把删除再上传冒充原位替换。Gitea 仍为唯一来源，无新 UI、数据库、依赖或 scope；学校 SSO 排除。默认关闭，不自动部署或操作真实附件。[计划](plans/2026-11-16-release-asset-delete.md)。

## 开关与授权

`WEB_RELEASE_ASSET_DELETE_ENABLED=false`，严格只接受字面 true/false。开启依赖 `WEB_RELEASES_ENABLED=true` 和 `WEB_RELEASE_ASSETS_ENABLED=true`，不会启用上传、更名、Release manage/publish。沿用受支持精确 OAuth profile，基础仍为 `write:user write:repository write:issue read:organization`，不增加权限范围。旧读取、上传及更名接口/返回不变。

当前同一 actor ID/login、token、精确 grant 和有效门户会话；非归档仓库 write、明确开启 Release 单元才可预览及执行，不需 admin。read403、归档409、关闭单元422、未知单元502、撤权404，Demo422；全局 Origin/CSRF/维护模式守卫不变。此功能没有进入生产 feature 批准清单，原预检仍拒绝未审查标志；本地隔离验收不等于生产启用许可。

## 接口与显式确认

根路径 `/api/portal/v1/repos/:id/releases/:releaseId/assets/:assetId/delete`：

| 请求 | 结果 |
| --- | --- |
| `GET/HEAD /manage` | `{asset:{id,name,size,createdAt},revision,nonAtomic:true,irreversible:true}` |
| `POST` | 正文仅 `{expectedRevision:"<64hex>",confirm:true,nonAtomic:true,irreversible:true}`；200 `{deleted:true,releaseId,assetId,nonAtomic:true,irreversible:true}` |

所有 ID 为规范安全正整数；不接受 query、GET/HEAD 正文或 transfer-encoding，POST 上限16KiB。HEAD 执行相同管理核验但无正文；私有 `no-store`。名称只是显示元数据，可能含个人信息，不能当 HTML/文件路径。返回不包含 UUID、原生 URL、Release 正文/作者或下载计数。

revision 绑定**删除意图、目标仓库/Release/附件 ID**、actor/token/精确 grant，以及完整 Release/固定 tag 和附件快照。不能拿另一附件、更名或上传的预览确认本次删除；另一 actor/新凭据也不能复用。旧快照409；管理目标不存在404。POST先核对整体revision，借用其他Release或已删除目标的旧revision可返回409，不保证所有无效组合都404。拒绝缺失/非布尔/false确认、额外名称/URL/他人ID等字段。

## 观察、派发与未知结果

沿既有完整有界快照：Release详情及固定tag对象/提交、嵌入附件集合、原生完整不分页目录、逐项固定metadata GET，最多100项，不截断；畸形、重复ID/UUID、绑定不一致或目录超限均整拒。预览两轮一致；提交两轮预验和最后当前授权检查后，只发送一次固定原生 `DELETE /repos/{owner}/{repo}/releases/{releaseId}/assets/{assetId}`，无请求正文。

成功要求原生204/空确认，完整写后快照只少该目标，其他附件的ID/name/UUID/size/createdAt与Release/固定tag投影不变，再核对当前授权并记录 `release_assets.deleted`，审计 detail 为 `releaseId:assetId:non-atomic`（仓库/actor ID另列）。审计不含名称或正文。附件下载计数不参加revision，也不声称冻结所有原生附带字段。

**原生没有可用附件CAS：实测错误If-Match仍删除；归档仓库原生也允许删除。** 门户额外拒绝归档，但最后检查与DELETE之间的并发编辑/替换、归档、撤权或可见性变化仍有窗口。完整快照及回读能检测部分变化，不能锁住先前观察的字节、排除ABA或提供原子授权/发布隔离。

所有派发后异常（非204、断连/ACK丢失、畸形确认、目标仍在或重现、同级附件/Release/tag变化、读取/授权/退出/审计失败）统一503 `RELEASE_ASSET_DELETE_UNCERTAIN`。目标可能已删除；**不自动重发、重新上传、删除其他同名附件或回滚补偿**。仍获授权时只读人工核对；撤权/退出后停止私有读取，新预览或旧目标404不证明前次未执行。无持久HTTP幂等键，也不将重复提交当成功。

## 数据与容量边界

- 预览和删除只读metadata，不下载附件字节，不增加产品下载计数；已有附件可以超过门户1MiB下载/上传上限。单测用2MiB元数据证明没有错误沿用下载大小限制，但不是实际大文件负载测试。
- 真实隔离原生门禁确认选中metadata和固定UUID读取随后404；**不是安全擦除、清除代理缓存/副本/备份或法务数据删除证明**。附件无门户undelete；恢复必须遵循另行批准的备份策略，不能自动重新上传假装恢复同一ID。
- 验收额外读取了剩余非UTF8附件的真实字节；这与产品删除内部“无字节读取”分开。原生仓库计数/updated_at等可能有合法副作用；PR保全核对内容、ID和两端仓库/分支/固定SHA及全部refs，不把嵌套仓库统计误当PR内容。
- 最坏管理220、删除不超过330固定资源metadata GET＋1 DELETE（100附件、受支持最多4层tag），另有多次身份/仓库检查。无整体deadline/取消/全局速率/并发隔离或生产容量保证，C须独立预算。

附件替换、大文件/续传、完整发布隔离/签名/扫描、A新UI及非作者/生产签收仍缺，不等于完整F18或全B。组织普通成员自退出的[原生API缺口](backend-organization-self-exit.md)没有被此交付掩盖，也不计业务完成。
