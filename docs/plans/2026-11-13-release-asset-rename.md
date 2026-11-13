# Release Asset Rename Implementation Plan

**Goal:** 补F18可逆附件重命名，不上传/删除/替换字节，不更改Release状态；卡片排序原生门禁NO_GO单独保留不计完成。

**Architecture:** 独立默认false依赖Releases和附件read，原四scope；当前非归档write/Release单元和同actor/token/grant/会话。复用完整有界嵌入/目录/逐项metadata快照，写前两次一致与显式revision/confirm/nonAtomic/name，单次固定PATCH仅name，写后整个快照仅目标name变化，最后授权和ID-only审计。无CAS/持久幂等，派发后任意失败未知503不补偿/重试。

无新UI/DB/依赖/scope，不操作真实业务库/旧服务或生产，学校SSO排除、不委派，沿用户直接开发授权执行。管理只核对metadata，字节保留由原生/真实OAuth夹具核验，不宣称每次改名都下载文件或冻结字节。

1. 全新原生门禁：21附件、draft/published、真实writer/read/外来Release和仓库、Unicode/重复名/If-Match、归档/单元/实际撤权，验证UUID/size/created/content/其它附件和refs保留；无可限定语义则NO_GO。
2. `server/release-asset-rename.test.ts`先红：默认/依赖/HTTP/字段/ID/安全名/快照/旧revision/no-op/同名、权限/晚期身份变化、所有派发后不确定和保留核验。最小扩展release-assets.ts及release-routes.ts/shared/.env.example，保持旧read/download不写。
3. 专项+原Release/类型，提交冻结；新实例原生/真四scope双context OAuth、全服务/类型/构建/既有Release浏览器专项。保全历史证据/他人文档/依赖/端口，主浏览器和课程未全跑则明确保留旧基线失败。
4. 契约/台账/AC交接和原始SHA证据。卡片排序不计数；真实rename才新增1限定能力40→41，非F18/全B；默认关闭、本地提交不自动push/合main/部署。
