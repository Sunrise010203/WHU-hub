# Release 编辑/删除后端

## 开关和范围

`WEB_RELEASE_MANAGE_ENABLED=false` 默认关闭，只有显式true且 `WEB_RELEASES_ENABLED=true` 才能启动。Gitea模式、有效会话、实时仓库write权限；不要求admin，归档/Release单元关闭/撤权拒绝修改。沿用Origin、CSRF、维护模式、private no-store及上游响应/请求容量限制；不增加OAuth scope。

旧列表、详情、创建草稿和独立发布接口契约不变。新增管理API，没有编辑/删除UI；附件上传下载、签名/完整版本策略和发布并发隔离仍未完成。

## API

根 `/api/portal/v1/repos/:id/releases`：

1. `GET /:releaseId/management` → `{release,revision,assetCount,nonAtomic:true,deletionRemovesAssets:true}`。仅write可读。release沿用旧公开投影，revision为SHA256：版本ID、名称/正文/草稿/预发布、作者ID/login、精确tag object/commit、按ID排序的附件ID/名称/大小/UUID/创建时间。附件列表必须完整有效且不超过1000项，异常拒绝而非忽略；下载URL不返回。
2. `PATCH /:releaseId` → 同上。完整请求 `{expectedRevision,confirm:true,nonAtomic:true,name,body,prerelease}`；只向原生传后三字段。名称trim后非空≤256 UTF8字节，正文≤32768字节；保留换行/tab、拒绝不安全控制符和无效Unicode。禁止tag、author、draft、assets及所有未知字段；不隐式发布/退回草稿。
3. `POST /:releaseId/delete` → `{deleted:true,releaseId,nonAtomic:true,assetsDeleted:true}`。请求 `{expectedRevision,confirm:true,nonAtomic:true,confirmDeleteAssets:true}`。**删除Release及其所有附件，不可撤回，包括最终预检后并发新增的附件；不删除原标签或其他refs。** 没有逐附件清理、重建或补偿事务。

请求query必须为空，GET不接受body，ID为规范正整数。新写入bodyLimit64KiB，非法输入400、无权403/404、快照过期409、单元关闭422、模块关闭503。只读用户无法获取管理快照，旧草稿详情仍隐藏404。

## 并发与未知结果

- Gitea 28.2.0错误If-Match仍PATCH200且内容确实改变，**没有CAS**。两次精确快照和身份复核只能收紧窗口，不能锁住并发修改/撤权/附件变化。调用者显式nonAtomic表示接受此限制，不应在需要原子安全保证的环境开启。
- 编辑一次派发后核对返回与重新读取的完整revision，保证观察到的草稿/作者/tag/附件未变化；删除只发一次Release DELETE，必须204，仍有write权限下原生Release GET精确404、tag精确对象和commit不变，再最终授权。
- 删除核对新增窄口径 `GiteaAdapter.readReleaseAfterDelete`，只对固定认证GET保留原生404；403仍抛错。不能将适配器普通隐藏403的404误当“已删除”，也不能把撤权视为删除成功。
- 派发后任何网络/状态/回读/授权/标签/审计异常，统一503 `RELEASE_MANAGE_UNCERTAIN`；不自动重试、回滚、重建或删除标签。调用方只读核对同一仓库、releaseId及tag，不能直接更名重发。
- 审计仅releaseId、观察附件数量、tag指纹及非原子标记，不存正文、令牌、URL或附件内容；审计失败也不能回报确定成功。

## 已验证边界

- 新虚构原生门禁：owner和非admin writer可编辑草稿/已发布，保留作者、draft与全部refs；外库ID GET/PATCH/DELETE均404且原记录不变；read PATCH/DELETE403；归档原生PATCH500，门户提前409；轻量/附注tag上的Release删除后附件不可读而refs/tag原样保留。
- 11项新增Release测试（含多场景循环），专项64通过；首次删除回读失败暴露普通适配器不保留upstreamStatus404，未简单扩大catch，而新增窄GET并补“仓库仍可写但单行403”测试。管理快照包含附件/标签变化、双预检、撤权/身份、维护/CSRF/容量、字段不变量、未知单派发和ID-only审计。
- 真OAuth精确原四scope、两个浏览器context，owner/普通writer各编辑草稿与已发布记录，read拒绝，writer删草稿/owner删已发布及附件，原生refs保持，6条持久审计。审核安全UI与普通评论另行验证，不使用上游mock或种业务行，不等于全Release/全B业务签收。

原始报告和完整回归见 `docs/evidence/2026-11-11-b-review-release.md`。仅本地后续提交，未推送/部署或启用真实环境开关。
