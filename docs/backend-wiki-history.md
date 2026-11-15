# 当前 Wiki 页面历史只读后端

> 2026-11-14：后续[受限Unicode生命周期写](backend-wiki-unicode-write.md)独立默认关闭，依赖旧write及Unicode read，沿旧POST显式创建/原标题保持编辑/历史保留式删除；不是更名/历史擦除或恢复。新开关关闭仍旧ASCII策略，下文Unicode只读及旧未实现范围为原批次事实，当前累计54限定子项，F13/全B未完成。

后续[受限Unicode名称只读](backend-wiki-unicode-read.md)可在独立开关下读取Unicode当前页历史；仍另需history开关，不支持历史正文/恢复或Unicode写。逻辑名称/UTF8字节上限见新契约；下文ASCII是原批次范围，不表示新模式的完整名称支持。全部Wiki revision已补精确grant绑定，更新后重新读取。

F13 的限定增量，复用[Wiki 基础授权](backend-wiki.md)。仅原生 Gitea 当前存在、名称受支持的 Wiki 页面；无新 UI、数据库、写操作或 OAuth scope。默认关闭，不代表完整 Wiki/F13/B 已完成。

## 开关与接口

`WEB_WIKI_HISTORY_ENABLED=false`，开启依赖 `WEB_WIKI_ENABLED=true`，不依赖也不启用 `WEB_WIKI_WRITE_ENABLED`。非精确 true/false 或依赖不满足启动失败。真实 Gitea 模式、当前登录及原精确四 scope/受支持 grant 必需，普通 read 成员可读，归档可读。

`GET /api/portal/v1/repos/:id/wiki/pages/:name/history`（自动 HEAD 无正文）返回：

```json
{"name":"Home","currentCommitSha":"40hex","complete":true,"commits":[{"sha":"40hex","message":"提交说明"}],"nonAtomic":true}
```

不接受 query、GET/HEAD 请求正文或传输正文标记；名称采用现有200字符 ASCII canonical子集，拒绝斜杠/穿越。不接收原生URL、ref、分页、用户身份或 token。响应 `no-store, private`。开关关闭503；未登录401、Demo/禁用/外部Wiki拒绝；未知单元失败关闭。原生403/404均不可读，不能变成成功的空历史。

## 完整性与预算

仅调用固定原生 `wiki/page/:name` 和 `wiki/revisions/:name?page=N`，原生为唯一来源。先读当前页面身份/最后修改SHA/commit_count，再两次完整枚举历史，最后重新读取当前页面并复核身份、凭据、仓库ID/owner/名称/可见性/归档/Wiki单元与会话。两次投影、每页count、当前页计数和首条SHA须一致；页面/历史/权限变化不得返回私有部分结果。

- 最多100提交、每次扫描最多6个原生窗口；**读到空原生页且数量精确等于count**才认为完整，不以短页当结束。
- SHA必须完整非零40位小写十六进制，全部唯一，保持原生顺序。
- message严格UTF8、最多4096字节，允许普通换行/Tab，禁止其它控制符。不截断、跳过异常条目或补造缺失来源。
- 超预算413，响应畸形502，观察间变化409；错误输出不带已读取内容。

这是当前名称下原生提供的页面提交清单，**不是历史正文、Diff、删除页恢复、重命名跨路径全沿革或逐行 Blame**。当前页不存在时先404，即使Git中保留对象也不会开放历史恢复入口。

每次成功最多2个当前页GET＋12个历史GET，另有每页/前后当前身份与仓库授权请求；不做跨请求缓存/队列或共享授权快照。单个上游调用沿用10秒超时，没有整个请求的统一deadline/取消/全站限流承诺。C需独立评估请求放大/容量，不能用本机测试当生产SLA。

两轮读取不是CAS，不能排除观察间变动又恢复的窗口；`nonAtomic:true`明确此边界。没有产品写派发或Wiki写审计，不改变仓库/原生Wiki/refs。

## 隐私与交接

只投影sha和message，不返回原生author/commiter、邮箱、头像、链接或管理字段。**提交说明是用户自填文本，可能主动包含个人信息/URL，不承诺正文脱敏**；A接入时必须按纯文本展示，不执行HTML或自动加载链接。返回前必须仍有当前原生Wiki read资格，历史访问不单独授予权限。

真实原生/产品OAuth及回归结果见[本批回执](evidence/2026-11-12-wiki-history.md)。作者验收不替代A/C非作者签收、UI或生产批准；开关未写入真实.env，未推送合main或部署。Blame worker真实隔离资源依赖、Wiki附件/历史正文/恢复/重命名及其余B缺口仍保留。
