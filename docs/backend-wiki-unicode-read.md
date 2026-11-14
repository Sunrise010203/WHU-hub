# 受限 Unicode Wiki 名称只读后端

> 2026-11-14：后续[受限Unicode生命周期写](backend-wiki-unicode-write.md)独立默认关闭，依赖旧write及Unicode read，沿旧POST显式创建/原标题保持编辑/历史保留式删除；不是更名/历史擦除或恢复。新开关关闭仍旧ASCII策略，下文Unicode只读及旧未实现范围为原批次事实，当前累计54限定子项，F13/全B未完成。

F13 限定增量，沿用[Wiki基础](backend-wiki.md)及[有界历史](backend-wiki-history.md)，不是完整Unicode/Wiki/F13/全B。无新UI、数据库、依赖或OAuth scope，学校SSO排除。

## 开关与兼容

`WEB_WIKI_UNICODE_READ_ENABLED=false`，只接受精确true/false，开启依赖`WEB_WIKI_ENABLED=true`。不启用history/write；历史另需`WEB_WIKI_HISTORY_ENABLED=true`。真实Gitea、当前read成员、内部Wiki明确开启、原精确四scope/受支持grant；归档可读。单元关闭422、外部Wiki422，不访问外部URL；未知状态失败关闭，权限撤销404、身份/凭据变更401。沿全局会话、维护及`no-store, private`规则。

沿用GET/HEAD `/api/portal/v1/repos/:id/wiki/pages`、`/:name`、`/:name/history`，没有新路由或响应字段；拒绝query及GET/HEAD正文/传输正文标记。HEAD无正文但读取成本相同。目录仍available/complete/pages/revision/nonAtomic，页面仍page/revision/nonAtomic/historyRetainedOnDelete，历史仍name/currentCommitSha/complete/commits/nonAtomic。历史仅sha/message，不返回原生作者邮箱、URL、sidebar/footer等。

**所有POST仍采用旧ASCII策略，即使Unicode read和write都开启。** Unicode创建/编辑/删除不支持，写开启时参数400、写关闭503。混合Wiki中的旧ASCII写也可能因完整旧目录包含不支持名称而422，不绕过旧守卫。页面字段`historyRetainedOnDelete:true`仅保留旧形状，不表示该Unicode页可删除。Unicode开关关闭仍是旧名称/JSON读取策略；精确grant绑定修复对全部Wiki生效，见下文。

## 名称及编码契约

- 产品返回逻辑名称，如`中文指南`、`日本語-ガイド`、`Café`、`Σημειώσεις`，不是原生转义`sub_url`或URL。
- 有效UTF8、已为NFC；首字符Unicode字母或数字，后续仅Unicode字母/组合标记/数字及ASCII `._-`，最多**200 UTF8字节**。不自动将NFD归一化，不接受空格、斜杠、反斜杠、百分号、控制/双向控制符、emoji、下划线开头的保留页等。这不是完整Unicode页名支持。
- 原生Gitea `sub_url`实际已百分号编码。新模式严格解码一次，再要求`encodeURIComponent(decoded) === nativeSubUrl`精确回环；拒绝小写十六进制百分号编码/过度转义等别名、双编码、未转义的原生Unicode。
- A仅保存返回的逻辑name，组装URL路径时`encodeURIComponent(name)`**一次**。不要把原生escaped文本或编码后的name再编码。日文标题的空格由原生转成短横线；门户不自行推测标题到名称映射。
- 名称碰撞仍按JS `toLowerCase()`检测，不是完整Unicode casefold，不承诺NFKC/同形字防混淆。UI按文本显示，不把title/name插入原始HTML。

新模式对目录/页面/历史原生JSON使用bytes并严格验证UTF8，坏字节不替换成U+FFFD后继续。正文仍规范base64、有效UTF8、最多32768字节，CRLF保真；title最多1024字节、历史message最多4096字节及原有控制符约束不变。目录/页面的全目录检查遇不支持名整单422，不过滤后返回残缺清单；历史仅检查所选页及其历史，不枚举其它页。坏上游502、超限413、两轮变化409，不能显示假空/截断结果。

## 快照、授权与预算

仍最多100页/每页100条提交历史，20条窗口最多6次且需真实空页及总数一致；两轮完整目录/历史、选中页一致性及返回前身份/仓库/单元检查，不是事务或原子快照。

修复既有Wiki actor摘要未绑定**精确受支持grant集合**：初始与刷新身份均纳入排序后scope，scope顺序不重要，支持的四scope切换到另一个支持的五scope也视为变化。所有Wiki revision因此变化，更新后必须重新读取，不沿用旧revision。旧ASCII写在派发前变化401且不写；派发后变化仍未知503、可能已应用一个前缀，不自动重试/反向恢复。该守卫修复包含在本批，不额外计能力数，不宣称原子撤权/ABA保护。

固定Wiki资源GET上限：目录12（两轮各6），正文25（前后各完整目录12加正文1），历史14（选中页前后各1加两轮各6）；另有多次身份/仓库核验。HEAD同成本，无整体deadline/取消、全站并发速率、容量或原子授权保证，末次复核后变化/ABA及名称混淆风险仍在；非作者及C独立预算/生产签收前保持关闭。

## 验证与未完成

[本批回执](evidence/2026-11-13-wiki-unicode-read.md)：新18＋旧Wiki22/历史11＝51专项、服务1203及类型构建；冻结后全新原生4/真实四scope双context OAuth6，旧Wiki生命周期OAuth8/历史OAuth4另复验，既有工作台4兼容。原生五页/历史到2，不将服务100/101边界、坏UTF8或grant时序夹具说成全部真实OAuth注入。

无新Unicode UI、全浏览器/课程重跑、非作者或生产签收。Unicode写/完整名称、附件、[更名NO_GO](backend-wiki-rename.md)、[历史正文/恢复NO_GO](backend-wiki-revision.md)、独立Discussions/问答/分类/治理仍缺；不使用原生URL跳转、Git双写/补偿冒充实现。本批仅本地提交，不push/合main/部署；累计52个限定能力/修复子项，非52完整包，无冻结剩余总数/百分比。
