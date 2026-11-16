# 独立Discussions搜索/筛选/排序验证回执（2026-11-16）

- 基线43c0cd2，计划2e5e814；最终受测源码 **3614880218f730431552d4b4d3d3eb3ea1e08c22**，后续仅文档/归档变更。
- [契约](../backend-discussions-search.md) / [计划](../plans/2026-11-16-discussions-search.md) / [摘要](discussions-search-20261116/summary.json) / [真实运行映射](discussions-search-20261116/runs.json) / [SHA256](discussions-search-20261116/SHA256SUMS)。
- 冻结后45新增/664相关/2674全服务、tsc/build/旧工作台4/4全部通过。784源码/3669旧证据逐字保全，根browser报告恢复；不是全站浏览器或非作者签收。
- 同一源码串行原生4、新真实OAuth8、旧组织9/治理10/基础8/逐项batch-plan9/Projects字段9/Unicode Wiki7均completed=true，OAuth期间不重建dist。初次探索不代替冻结后验收。

## 真正独立的搜索与隐私证据

原四scope真实双身份OAuth，关闭原生Issue/PR单元后read作者经HTTP创建独立topic、正文版本历史、根及二层回复和采纳。Unicode ÉCOLE/中文/emoji、正文百分号/下划线/反斜杠及根/子reply内容大小写字面匹配，重复命中只一topic；只返回摘要，不含body/snippet/reply命中ID。作者可以单独读旧history，但正常搜索（包括admin）和明确admin搜索均零命中旧HISTORY-ONLY-SECRET。

category/kind/topic作者/answered/pin/lock/close/category archived组合真实过滤；answered=no仅返回未采纳question，普通讨论/公告不算。归档分类/repo可搜。隐藏被采纳root后，其子reply的文本命中、计数/排序及答案全部从正常搜索消失；正常admin也不豁免。明确admin可搜隐藏当前树，reader403。隐藏整个topic同样不出普通total，恢复后按当前状态可搜。

正文编辑后旧当前词不再命中、旧历史也不回退；移动分类后类别/kind筛选立即变化，更名保留UUID过滤。经HTTP实际创建21个Page主题，newest/oldest顺序、20/页、第二页1条及页外空集合/真实total均验，most-replies按可见回复数。没有SQL种入这些业务行。

普通搜索最终第三次原生repo GET之前fixture真实撤权，实际原生404后门户404/error-only，不返回已加载title/total/revision；owner独立搜索仍读到真实数据。另一次真实将成员晋升admin后，明确隐藏搜索已加载HIDDEN-ONLY正文对应摘要，终读再真实撤权404无泄漏。恢复成员read仅为后续隔离，不是产品自动补偿。

第三次原生授权前另外通过owner真实门户HTTP提交hide，当前请求SQL已经读到结果，最终revision检查409 DISCUSSIONS_CHANGED且只有error，不返回过时摘要或total；owner正常搜索0、明确治理搜索1，随后显式恢复。不是只模拟revision字段。

正常HEAD/private头/退出、关search两新入口503但旧详情保留；停止全部本测试门户连接→一致离线备份→新路径恢复后重新开启search，普通/隐藏/历史隔离和结果逐项保持，schema仍2、FK无错。原3Issue/1PR/全部refs逐项保全。

最终新OAuth产品原生API请求1032次，全GET（fixture提供者/OAuth交换/网页HTTP不在此计数内）；53条ID-only审计来自创建/编辑/治理等显式写，search审计0，无查询词/正文/历史/token/email。SQL为1space/3categories/26topics/3replies/0answers/2history。

## 专项、容量与故障边界

- q/重复query/UUID/作者数值/布尔与枚举/page严格校验、合法矛盾与foreign category空结果；UTF8/Unicode、字面表达式、无q浏览、无正文返回、旧catalog query不放宽。
- 32MiB完整候选文本包含边界可搜；加1字节即使零命中也413，metadata缩小后可搜，隐藏回复字节按正常/明确admin范围分别计。该极限用11topic/1013reply的**显式规范化SQL容量fixture**，各单体与每topic数量仍合法，不声称OAuth创建。不是先搜一页再伪报完整。
- 41条分页与created同时间rowid稳定排序、pin不抢搜索序。schema/total_changes/revision/audit无增长，未开启空间不创建行，schema1拒绝。
- WAL两个SQL连接在预算与total之间真实提交hide，当前读快照保持旧一致集合和旧revision，后续搜索新集合；HTTP层终revision必须整拒。另有最终授权期间实际edit/hide/rename/move四类HTTP写引发409。
- 正常/明确admin入口各覆盖读前/后token/grant/actor/替换identity/admin/repo绑定变化，均error-only无摘要/total；末原生await后current identity再核验。

初始2条缺路由404是真RED，下游断言未执行，原日志保留。其后新专项/类型/首次真实OAuth均通过；初次只作pre-freeze探索，最终冻结后所有验证重新执行。

## 发布、计数与未完成范围

86→87只计一个限定闭环，不按字段/排序/路由数计。复用schema2，无新索引表/迁移/依赖/scope/UI/worker/产品原生业务写；默认关闭，不push/main/部署/启用，未操作真实库/env。真实旧库升级仍需全停机一致备份，不能旧二进制滚动混跑；关闭治理v2全503，关闭search不是数据回滚。

32MiB只是同步完整候选扫描门禁，不是整体deadline/全局限流/生产读负载保证；部署方还需保护URL查询日志。单库快照不和原生授权跨库原子，终检后窗口/ABA、同源重装同ID/创建时间识别限制仍在。managed-backup整合/ACL/多实例/容量与非作者/生产PENDING。

9个本批隔离实例Gitea和4480/4580/4180监听均核验关闭，未强停旧服务。归档无实际env/ini/数据库/密码/session header；文本模式扫描不是普遍秘密证明。标签/订阅/可靠通知/举报/历史恢复/跨仓索引/UI、Wiki及其它F域仍缺，非完整F13或全B；学校SSO排除，全B目标active。
