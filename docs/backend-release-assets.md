# Release 附件目录与受控下载

> 2026-11-13后续：[有界单文件上传](backend-release-asset-upload.md)由另一个独立默认false开关补齐，0..1MiB/两次字节回读；不改本目录/下载接口。下文“无上传”仅为原读取切片范围，上传核验使新文件原生计数增加2；删除/替换/大文件仍缺。

> 2026-11-13后续：[附件可逆更名](backend-release-asset-rename.md)由独立默认false开关补齐，依赖本读取开关但不改变目录/下载契约。下文“无重命名/管理”是本读取切片当时范围；上传/删除/替换等仍缺，更名不读文件字节/不增加下载计数，非原子限制见新契约。

F18限定后端切片：真实附件目录、二进制下载；无附件上传/重命名/删除、源代码归档、新UI、存储或额外OAuth scope。Gitea为唯一来源。学校SSO排除，默认关闭，本批仅本地提交，不推送/部署。

## 开关与接口

严格`WEB_RELEASE_ASSETS_ENABLED=false`，开启必须`WEB_RELEASES_ENABLED=true`。新开关只增加附件读取，不启用Release manage/publish或附件写入；底座Releases开关的原有行为（包括既有草稿创建）保持不变。真实Gitea模式、原四scope及既有受支持profile，当前repo read/明确Release单元/归档状态及同一actor/token/grant/会话必需。归档允许读取；草稿需当前write，read成员404隐藏，不回退其它资源入口。Demo422。

根路径`/api/portal/v1/repos/:id/releases/:releaseId/assets`：

- `GET/HEAD`：`{items:[{id,name,size,createdAt}],complete:true,nonAtomic:true}`。完整目录最多100项，不分页/截断；0、21及100均有效，超过100拒绝413。
- `GET/HEAD /:assetId/download`：最多1MiB的实际二进制字节；强制`application/octet-stream`、`Content-Disposition: attachment`、固定ASCII回退文件名与编码UTF8文件名、`nosniff`、`X-Content-SHA256`。不返回JSON/base64或跳转到原生URL。

所有ID严格规范安全正整数；仅当前仓库/当前Release的目录成员可下载。无query/GET或HEAD正文/传输标记，Range及If-*条件读取均400，不支持续传/部分响应或缓存协商。HEAD成功空正文但执行完整核验。响应及错误沿用私有no-store，关闭503、匿名/退出401、无权限/不存在404、单元关闭422、观察变化409、畸形502、容量413。

目录不暴露uuid、browser_download_url、作者/邮箱、Release正文、原生download_count等。名称为原生纯文本（最多255 UTF8字节，无控制符/斜杠/反斜杠/点目录），可能自含个人信息，不承诺内容脱敏。A不得将文本当HTML；退出/身份切换清缓存。

## 原生行为与绑定

Gitea28.2.0附件列表是**不分页完整列表**：21条在page1/2/3且limit20时均返回21，schema无分页参数。产品固定无query读取一次完整列表，拒绝超限，而非把21条当超大20条窗口或把前20当完整。每轮还核对当前Release嵌入附件集合与独立目录的完整投影一致，逐附件固定metadata GET再次核对id/name/size/uuid/createdAt；目录顺序跨观察必须稳定。

metadata API即使Accept octet-stream仍返回JSON，不能作为文件内容。真正字节只通过服务端从已核对metadata取得的严格UUID构造`/attachments/:uuid`，忽略原生browser_download_url，不允许客户端URL/路径/跨Release或跨仓附件ID，也不跟跳转。强制identity编码，拒绝非identity Content-Encoding、非200/Content-Range及长度不符。

附件JSON以bounded bytes严格校验完整UTF8/JSON，不把空正文、封套、畸形、403/404当空目录。复用Release当前草稿隐藏、字段与固定标签对象/提交核验，额外绑定当前Release字段、完整目录和元数据；不修改原Release接口。

## 观察、成本与副作用

目录读取两轮完整快照。下载为三轮完整快照夹两次实际字节读取，文件大小须匹配元数据，两次字节完全相同；最后再复核身份、仓库/可见性/归档、Release单元、精确grant/token及本地会话。任一变化/撤权/退出整项失败，所有核验完成前不向客户端发送文件前缀，无自动重试或私有部分成功。

顺序观察**不是原子权限/文件快照**，最后核验之后仍可变化。SHA256仅为本次观察到的字节摘要，不是发布者签名、内容可信承诺或固定版本凭证。目录complete仅指本次有界完整目录，不是跨请求稳定或全Release产品结项。

一次目录最多220个固定资源GET，一次下载最多332个（含两次二进制），另有多次当前用户/仓库检查；按100附件及最多4层已支持标签解析计算。接受的文件最多1MiB，但既有适配器可能先缓冲最多4MiB的上游响应再由本接口拒绝，不能把1MiB当整个进程/请求的内存上限。没有整体deadline/取消/全站并发/速率或生产容量保证，C须独立预算，默认关闭。

**原生下载计数会变化：** 两次字节GET使一次成功下载计数增加2，HEAD同样核验并增加2；后续核验失败前已经发生的原生GET也可能计数。目录不受download_count变化影响，不计入稳定指纹。本接口无显式POST/PATCH/DELETE或产品写审计，不等于对原生计数完全无副作用。不能用该计数代表真实用户成功下载次数，不补偿或额外改计数。

## 剩余与交接

本批只交付有界目录/下载，无新附件UI、非作者或生产签收；附件上传/管理、更大文件/续传、发布并发隔离及签名策略仍缺，F18/全B未完成。[本批证据](evidence/2026-11-13-release-assets.md)保留原生分页误判、首次OAuth失败、复现红测及修正后最终新实例验收。上一批main既有浏览器/课程失败并未由本批修复，不能宣称全站全绿。
