# 原生 Wiki 基础生命周期后端契约

> 2026-11-14：后续[受限Unicode生命周期写](backend-wiki-unicode-write.md)独立默认关闭，依赖旧write及Unicode read，沿旧POST显式创建/原标题保持编辑/历史保留式删除；不是更名/历史擦除或恢复。新开关关闭仍旧ASCII策略，下文Unicode只读及旧未实现范围为原批次事实，当前累计54限定子项，F13/全B未完成。

后续[受限Unicode名称只读](backend-wiki-unicode-read.md)独立默认关闭，逻辑name/路径编码一次；仅GET/HEAD，不开放Unicode写，混合目录仍可能阻止旧ASCII写。全部Wiki actor/revision已补精确grant绑定，更新后重新读取；下文旧ASCII及未实现范围保留为原批次事实。

后续[Wiki更名原生REST路线NO_GO](backend-wiki-rename.md)：实际会覆盖已有目标、移除源，且没有no-replace/CAS。没有门户更名API/开关；下文原标题保留及不接收更名字段的约束不变，不得用双写/反向补偿或原生跳转替代。

后续增量：[当前页面完整有界提交历史只读 API](backend-wiki-history.md) 已单列实现与验收；独立默认关闭，没有历史正文/恢复或新 UI。下文“本批未实现历史”是基础生命周期批次的历史范围，不否定后续增量。

本切片是 F13 的**限定 Wiki 基础生命周期**，不是独立 Discussions、完整 Wiki 或整个 F13 完成。Gitea 是唯一内容真相源；不建第二套内容库，无新 UI，无新增 OAuth scope。学校统一登录排除。

## 开关、接口与请求

`WEB_WIKI_ENABLED=false`、`WEB_WIKI_WRITE_ENABLED=false`；写依赖读，只接受精确 true/false。仅真实 Gitea 模式，需当前登录及精确受支持 grant；沿用全局 CSRF、维护模式及 `no-store, private` 响应。

以下路径均位于 `/api/portal/v1/repos/:id/wiki/pages`：

| 方法 | 后缀 | 成功结果 |
|---|---|---|
| GET | 无 | 完整有界清单或明确 unavailable |
| GET | `/:name` | 正文与版本快照 |
| POST | 无 | 创建，201 |
| POST | `/:name` | 编辑正文，200 |
| POST | `/:name/delete` | 删除当前页，200；Git 历史保留 |

所有 POST 必须带 `expectedRevision`（64 位小写 SHA256）、`confirm:true`、`nonAtomic:true`，其余字段：

- 创建：`name`、`body`。清单 unavailable 时必须另外 `confirmUnavailable:true`，且只能创建 `Home`。此确认不是“已证明空库”，原生仍可能拒绝。
- 编辑：仅 `body`，禁止客户端 title/name/rename。
- 删除：必须 `confirmHistoryRetained:true`，明确删除不是擦除历史。

禁止额外字段/query、actor/token/URL/任意上游路径；GET 及自动 HEAD 拒绝正文/传输标记。请求上限 64KiB。写入正文须非空、有效 UTF8、最多 32768 字节，保留空格/换行，不允许非法控制字符；读取允许空正文但同样限长、严格 base64/UTF8。不能批量操作。

## 名称与投影

- **新建**：`^[A-Za-z][A-Za-z0-9]{0,63}$`，不猜测原生复杂标题到 slug 的转换。
- **读/删**：使用清单返回的 canonical `name`，只支持 `^[A-Za-z0-9][A-Za-z0-9._-]{0,199}$`。任何清单项名称不受支持，整单 422，不返回部分结果；不支持 Unicode、百分号、特殊开头页名或路径。
- **编辑**：原生标题还须满足 `^[A-Za-z][A-Za-z0-9]*(?: [A-Za-z0-9]+)*$`，且空格替换为 `-` 后精确等于 canonical name。Home、Guide、Legacy Title → Legacy-Title 支持；其它 codec 422 `UNSUPPORTED_WIKI_EDIT_NAME`，派发前拒绝，仍可在读/删名称范围内读取/删除。
- Gitea 28.2.0 Swagger 称编辑 title 可省略，**真实 PATCH 省略返回 422 `[Title]: Required`**。门户只转发再次读回的原标题，并验证结果标题、名称不变，不接受用户重命名。

清单项仅 `{name,title,commitSha}`；正文页仅另加 `body`。不透传作者/邮箱/头像/侧栏/克隆地址/原生外链或其它字段。标题/正文是用户自填文本，可能主动包含个人信息/链接，不承诺内容脱敏。门户不解释 Markdown、不加载远程资源；A 展示时须另行落实安全 Markdown/HTML/外链策略，本批无渲染 UI。

清单为以下联合之一：

```ts
{ available: true, complete: true, pages: WikiPageSummary[], revision, nonAtomic: true }
{ available: false, complete: false, pages: null, revision, nonAtomic: true }
```

正文为 `{page,revision,nonAtomic:true,historyRetainedOnDelete:true}`；删除为 `{name,deleted:true,historyRetained:true,nonAtomic:true}`。

**原生首窗口实际 404 只能称 unavailable**，不能当作空清单或确定未初始化。403 即使普通适配器隐藏成门户 404，也整体失败，绝不作为 unavailable/已删除的证据。初始化后真正清空可返回 200 空数组及 total=0，与 unavailable 区分。

## 授权、完整性与预算

读取需实时仓库 read；写入需 write、非归档、原生 Wiki 启用。普通非 admin writer 可写；read 不能写。禁用单元 422、外部 Wiki 422；未知单元格式 502，绝不跟随外部 Wiki URL。归档读取可用，写入 409；撤销私库权限隐藏 404，退出 401。

每个完整观察固定请求原生 `page=1..6&limit=50`，要求合法且全窗口一致的 `x-total-count`，最多 100 条目，必须翻到真正空窗口并核对累计数，不能按请求 limit/短页猜结束；名称大小写折叠去重，排序后比较。重复/格式缺失/数量不符 502、途中 total/快照变化 409、超预算 413，均不截断/返回部分清单。原生实测 limit=1 仍可返回两条目，因此此限制是有意保守，不是完整大 Wiki 支持。

清单读取做两次完整观察；正文在清单前后读取，页 commitSha/标题/名称须与清单一致，最后实时重验身份及授权。revision 绑定当前 actor ID/login/凭据、仓库 ID/owner ID/owner/name/visibility/archived/Wiki 单元及清单/正文。不缓存授权；不能借用另一 actor 的快照。

多轮原生观察会放大请求，只有单次上游 10 秒超时和上述窗口/条目/正文预算，**没有整请求 deadline、全站并发预算或原子权限快照**。不适合作为大 Wiki/生产容量验收。

## 写入、安全边界与恢复

创建检查名称不存在（固定认证 GET 的实际 404）及清单；编辑/删除检查正文快照，旧版本/重复/no-op 409。两轮完整预检及最后授权后，只派发一次固定 POST/PATCH/DELETE，再读取结果、检查其它页 summary 不变量、最终授权与审计。创建仅 201、编辑仅 200、删除仅空 204 被接受。

审计事件 `wiki.created/wiki.edited/wiki.deleted`，数字 repo/actor ID，detail 为 `SHA256(name):commitSha:non-atomic`，无明文页名/正文/邮箱/token。审计不是 Wiki 历史归档，不构成原子提交日志。

**不是 CAS，也没有回滚事务。** 原生忽略错误 If-Match，预检到派发之间仍有并发写/撤权竞态，不能保证不覆盖并发正文、恰好一次、跨通道一致性或无原生活动/通知副作用。其它页校验只比较可观测 summary，不读取全部页正文或完整历史。写后授权失败不能撤销已发生的操作。需要这些更强保证的环境不得启用。

派发后的任何异常（含原生拒绝、网络、回读、身份/授权变化及审计失败）统一 503 `WIKI_WRITE_UNCERTAIN`：**可能已执行，只能只读核对，禁止自动重试/补偿/反向恢复**。不得将 503 当作“必定没写入”。

删除只移除当前 Wiki 工作页；原生 Wiki Git 中的旧提交和内容仍存在，读 Git 历史者仍可能取回。清空全部页也不擦除 Git 历史。本批没有可靠机密擦除、门户恢复/历史浏览、重命名、附件、完整 Unicode/原生保留页、跨仓导入、独立 Discussions/分类/问答/治理、非作者产品签收或生产启用。

## 验证与交接

原生行为探测、真实四 scope 双 context OAuth、服务与旧页面回归、历史证据保全见[本批回执](evidence/2026-11-12-b-wiki-foundation.md)。真实 OAuth 仅 API 加既有仓库阅读器兼容，不是 Wiki 新 UI 验收。A/C 独立签收及全 B 任务继续保留。
