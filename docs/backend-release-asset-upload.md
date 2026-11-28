# Release 有界单文件上传

> 2026-11-16后续：[单附件显式不可逆删除](backend-release-asset-delete.md)已独立默认关闭交付，不由本页开关启用，不替代附件更名/上传/原位替换。下文“删除仍缺”为历史时点；当前真实验收和未知结果边界见[新回执](evidence/2026-11-16-release-asset-delete.md)，新UI/非作者/生产仍待。

F18限定后端增量：向当前Release新增一个附件，不覆盖/删除/替换既有附件，不更改Release/tag。Gitea为唯一来源，无新UI/DB/依赖或scope，学校SSO排除。默认关闭、仅本地提交，不自动push/合main/部署。[验证回执](evidence/2026-11-13-release-asset-upload.md)。

## 开关、身份与接口

严格`WEB_RELEASE_ASSET_UPLOAD_ENABLED=false`，开启依赖`WEB_RELEASES_ENABLED=true`及`WEB_RELEASE_ASSETS_ENABLED=true`。不启rename、Release manage/publish或附件删除；底座已有草稿创建行为不变。精确原四scope：`write:user write:repository write:issue read:organization`；当前非归档write、明确Release单元、同actor/token/grant/门户会话必需，无需admin，published/draft均可上传。read管理/写403、归档409、单元关闭422、实际撤权404、Demo422。

根路径`/api/portal/v1/repos/:id/releases/:releaseId/assets/upload`：

- `GET/HEAD /manage` → `{items:[{id,name,size,createdAt}],complete:true,revision,maxBytes:1048576,nonAtomic:true}`。完整有界目录最多100项，HEAD成功空正文但执行相同核验；目录满时仍可管理，但不能上传。
- `POST`，仅`{expectedRevision:"<64hex>",confirm:true,nonAtomic:true,name,contentBase64}` → 201 `{asset:{id,name,size,createdAt},sha256,revision,nonAtomic:true}`。

全部ID为规范安全正整数，无客户端query/GET或HEAD正文/传输标记，沿Origin/CSRF/维护守卫及私有no-store。POST JSON正文上限2MiB；contentBase64必须是规范标准base64（解码再编码完全相同，无空白、URL-safe变体或缺padding）。解码文件0..1MiB，支持空文件；编码长度最多1398104，超限413。不是流式/multipart客户端上传，base64约4/3开销，字符串/Buffer/Blob/上游响应可同时存在，不能以1MiB当进程/请求总内存上限。

名称原样非空、无首尾空白、有效Unicode、最多255 UTF8字节，无斜杠/反斜杠/C0/C1、不为`.`/`..`。引号/百分号/分号/问号/井号等合法字面字符不被重新解释成URL参数。完整目录已有精确同名409，不归一化Unicode或大小写；旧revision/预检变化409、满100/超限413、畸形上游502。返回类型在`shared/release-assets.ts`，不返回UUID、原生URL、作者/Release正文/下载计数。名称纯文本、可能自含个人信息，不承诺内容脱敏。

## 传输、绑定与成功核验

管理两轮完整快照，revision绑定actor/token/精确grant及Release/固定tag投影、嵌入附件/完整不分页目录/逐项metadata；不含原生下载计数。上传两轮预检与最后当前授权检查，拒绝同名/容量满后，只派发一次原生multipart POST `/releases/:releaseId/assets?name=<精确编码名称>`，唯一form字段`attachment`，Blob为`application/octet-stream`，传输filename固定`portal-upload.bin`。

使用原生受支持的name query而不把实际名称写入multipart filename：实测字面`"`在multipart中会变成`%22`而改变名称；明确name query可精确保留。只发送校验后的一个name参数，无客户端URL/外部链接或额外form字段。该名称可能出现在原生/代理访问日志的query中，C应独立制定访问日志保留/脱敏策略；门户安全审计只含ID不等于全部基础设施日志不含名称。

严格201 JSON、新id/UUID不得与旧目录重复，name/size精确匹配提交内容。写后完整快照必须仅新增该元数据成员，旧附件相对顺序/metadata与Release/tag投影保留；新成员与原生确认精确一致。两次从核对后的固定UUID读取真实字节，分别与客户端解码内容逐字节相等，夹在三轮写后完整快照之间，最后当前授权及ID-only审计`release_assets.uploaded`，detail=`releaseId:assetId:non-atomic`。忽略原生URL，不跟重定向，不展开/执行上传文件。

SHA256是本次回读匹配的内容摘要，不是签名、发布者信任或恶意内容扫描。既有附件仅核对metadata，不在每次上传时逐个下载/冻结其字节；新文件回读也不是跨请求不可变证明。

## 非原子、未知结果与副作用

原生错误If-Match仍201、同名重复创建不同id/UUID，且归档仓库上传仍201。门户独立拒绝归档及同名，但最后预检与原生写间仍可能归档/撤权/创建同名或耗尽容量，无CAS、原子权限/归档隔离、全局唯一名、持久幂等或ABA保护。回读只能发现部分事后变化，不能防止/撤销并发。

所有派发后异常，包括非201/超时/畸形确认、重复id/UUID、未加入目录、字节不同/读取失败、其它附件或Release/tag改变、晚期归档/撤权/退出/审计失败，统一未知503 `RELEASE_ASSET_UPLOAD_UNCERTAIN`。附件可能已创建，不自动重发、换名重发、按同名认领或DELETE补偿；新revision不证明前次未执行。仍获授权时只读人工核对，退出/撤权后停止私有读取。

成功上传的双字节回读使新附件原生download_count增加2；失败发生前已经进行的读取也可能计数。不能用原生计数代表真实用户下载次数；不修改或补偿计数。后续既有门户下载/HEAD仍各双读增加2。管理仅metadata，不读字节/增加计数。

最坏管理220固定资源GET；上传至多552固定资源GET（两轮预检、三轮写后完整metadata、两次文件读取）＋1原生POST，另有多次当前用户/仓库检查。无整体deadline/取消/全站并发/速率/生产容量保证，需C独立预算，默认关闭。

附件删除/替换、更大文件/续传、发布隔离/签名/扫描策略、新UI、非作者/生产仍缺，非完整F18/全B结项。
