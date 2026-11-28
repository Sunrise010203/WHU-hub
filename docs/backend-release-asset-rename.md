# Release 附件可逆重命名

> 2026-11-16后续：[单附件显式不可逆删除](backend-release-asset-delete.md)已独立默认关闭交付，不由本页开关启用，不替代附件更名/上传/原位替换。下文“删除仍缺”为历史时点；当前真实验收和未知结果边界见[新回执](evidence/2026-11-16-release-asset-delete.md)，新UI/非作者/生产仍待。

> 2026-11-13后续：[有界单文件上传](backend-release-asset-upload.md)已独立默认关闭交付，不由rename开关启用，不改变本更名契约。下文“上传仍缺”是本切片当时范围；删除/替换、大文件/续传及完整F18仍缺。

F18限定增量：只修改当前Release的一个附件名称，不上传、删除、替换字节或改变Release状态。Gitea仍为唯一来源，无新UI/DB/依赖/scope，学校SSO排除；默认关闭，仅本地提交，未push/合main/部署。[验证回执](evidence/2026-11-13-release-asset-rename.md)。

## 开关与契约

严格`WEB_RELEASE_ASSET_RENAME_ENABLED=false`，开启依赖`WEB_RELEASES_ENABLED=true`及`WEB_RELEASE_ASSETS_ENABLED=true`，不启用Release manage/publish或其它附件写。底座已有草稿创建行为不变。精确原四scope：`write:user write:repository write:issue read:organization`；当前非归档write、明确Release单元、同一actor/token/grant/门户会话必需，无需admin；published/draft均支持。read成员管理及写入403，归档409、关闭单元422，实际撤权404，Demo422。

根路径`/api/portal/v1/repos/:id/releases/:releaseId/assets/:assetId/rename`：

- `GET/HEAD /manage` → `{asset:{id,name,size,createdAt},revision,nonAtomic:true}`。HEAD成功空正文，但执行同样的完整管理核验。
- `POST`，正文仅`{expectedRevision:"<64hex>",confirm:true,nonAtomic:true,name:"新文件.bin"}` → 同管理类型，200。

全部ID为规范安全正整数，无query，GET/HEAD无正文或transfer-encoding；POST上限16KiB，沿既有Origin/CSRF/维护守卫和私有no-store。名称原样非空、无首尾空白、最多255 UTF8字节、有效Unicode，不含斜杠/反斜杠/C0/C1，不为`.`/`..`。不做Unicode归一化或大小写等价判定。相同旧名409、当前Release另一附件精确同名409；旧revision/变化409。管理中的外来Release/仓库/附件404；POST先检查整个Release的revision，借用其它Release的revision可先返回409，不承诺所有无效组合均404。

返回类型`shared/release-assets.ts`的`ReleaseAssetRenameManagement`，不暴露UUID、原生URL、Release正文/作者或下载计数。名称仍是原生纯文本，可能自含个人信息，不是内容脱敏；A不得解释成HTML/路径。

## 观察、派发与不确定性

复用完整有界附件快照：当前Release及固定tag对象/提交、嵌入附件集合、完整不分页目录、每项固定metadata GET。最多100附件，超限拒绝而非截断。管理两轮一致；revision绑定actor/token/精确grant与完整快照，不含下载计数。

写入两轮预检与最终权限检查后，只派发一次固定原生`PATCH /releases/:releaseId/assets/:assetId`，正文仅`{name}`。严格原生201 JSON确认；写后快照仅允许目标name变化，保留其UUID/size/createdAt、其它附件、Release与固定tag投影，再复核当前授权并写ID-only审计`release_assets.renamed`，detail=`releaseId:assetId:non-atomic`。

**原生没有CAS，错误If-Match仍成功；重复名及精确同名附件也被原生接受，且归档仓库竟仍允许附件PATCH。** 门户独立拒绝归档及名称冲突，但最后预检到原生写之间仍可能发生归档、撤权、同名创建或其它并发；回读只检测部分事后变化，不能防止或撤销覆盖。revision不是锁，无持久幂等、ABA保护或原子归档/权限隔离。恢复旧名是重新观察、明确确认后的另一次非原子写，不是自动补偿。

所有派发后异常，包括非201/空或畸形响应、UUID/其它字段改变、未应用、读失败、晚期归档/撤权/退出/审计失败，统一未知503 `RELEASE_ASSET_WRITE_UNCERTAIN`。可能已成功，不自动重发、反向更名或补偿；仍获授权时只读人工核对，退出/撤权后停止私有读取。新revision不证明前次未执行。

## 字节、副作用与预算

管理及重命名不下载文件字节，也不触发原生下载计数；快照只观察元数据，**不承诺每次更名都验证/冻结附件内容**。真实夹具另行下载非UTF8文件、核对SHA256及UUID保留，这些是验收的额外读取，不是产品rename内部操作。既有门户下载仍双读字节并增加原生计数2，HEAD同样，不改旧契约。

最坏管理220固定资源GET，写入330固定资源GET＋1PATCH（100附件、受支持最多4层标签），另有多次身份/仓库检查。无整体deadline/取消/全站并发/速率或生产容量保证，C需独立预算，默认关闭。

上传/删除/替换附件、更大文件/续传、发布并发隔离/签名策略及新UI/非作者/生产仍缺，非完整F18/全B结项。卡片排序的[NO_GO](backend-project-card-order.md)不计业务完成。
