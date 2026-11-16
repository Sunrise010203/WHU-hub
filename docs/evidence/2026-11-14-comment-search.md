# 2026-11-14 所选仓库会话评论正文检索回执

基线`81ea351`，分支`codex/b-comment-search-20261114`，冻结源码`4ac10844eab41929ff0415ecd150c96cc7605d4a`。新增**1限定业务，62→63**，不是63完整包或F12/全B完成。[契约](../backend-comment-search.md)、[计划](../plans/2026-11-14-comment-search.md)、[汇总/运行实例](comment-search-20261114/summary.json)。仅作者本地隔离验证，不push/合main/部署/生产启用。

## 交付

- 新严格默认false开关 `WEB_COMMENT_SEARCH_ENABLED`，独立GET/HEAD search/comments，原四scope/当前read，不启旧Issue/PR搜索、filters或写。显式repos 1..5、body字面区分大小写q、Issue/PR kind与当前state，返回真实comment ID/正文/作者最小字段/归属讨论及UTC时间，不透传原生URL/用户邮箱/附件对象；body仍是作者原文，可能含URL等，不执行/自动加载。
- 完整所选仓库会话目录至实际空页；≤100源评论含非匹配项，超限整体413。两轮目录+单评论重读+unique讨论alias，再第三目录和讨论及最后所有仓库/身份核验。≤542固定资源GET另多次授权，无索引服务、业务库/依赖/新UI或真实.env改变。
- 固定实际派发/初始current/独立刷新actor/token/exact grant、仓库身份/visibility/archive/所选units均复核；同repo/number混kind或跨key讨论ID重复502，变化409/撤权404，无假空/部分旧正文。归档可读，all两unit须true，即使无匹配也不绕过。

## 测试与原始失败

| 检查 | 原始证据 |
|---|---|
| 初始先红 | [tests-red.log](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/comment-search-20261114/tests-red.log)：21项全失败，未有路由；不是39项全红 |
| 首轮失败 | [tests-first.log](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/comment-search-20261114/tests-first.log)：15失败/6通过，网页URL误拼成/repos网页根，不能把这些早期502断言通过当最终守卫证明 |
| 第二轮失败 | [tests-second.log](comment-search-20261114/tests-second.log)：19通过/2失败，测试hook可选回调未触发计数自增，修正测试，不删断言 |
| 首绿/追加 | [tests-third.log](comment-search-20261114/tests-third.log)：追加3容量/上游错误/迟变与15身份分离测试，总39通过 |
| 归属再红 | [tests-alias-red.log](comment-search-20261114/tests-alias-red.log)：既有alias测试添加混kind样例实际200/预期502失败；修正缓存key复用核验，另测跨key native讨论ID重复；[最终新专项39](comment-search-20261114/tests-green.log)通过，不另计新能力/测试 |
| 综合专项 | [specialized-first.log](comment-search-20261114/specialized-first.log)、[specialized-frozen.log](comment-search-20261114/specialized-frozen.log)：76＝39新＋37旧Issue/PR/filters，通过 |
| 全服务 | [services-frozen.log](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/comment-search-20261114/services-frozen.log)：1434＝1395＋39，通过 |
| 类型 | first/second/third/fourth及[types-frozen.log](comment-search-20261114/types-frozen.log)均为空且命令成功，无忽略类型诊断 |
| 构建 | [build-first.log](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/comment-search-20261114/build-first.log)、[build-frozen.log](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/comment-search-20261114/build-frozen.log)通过；构建先于浏览器，CPU全服务完成后再跑冻结原生建仓 |
| 原生初探 | [native-first.json](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/comment-search-20261114/native-first.json)：3组，关键词仅在评论，Issue native q命中、早期PR样本0；不由这一瞬间推断原生PR索引NO_GO |
| 补充原生 | [native-inline.json](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/comment-search-20261114/native-inline.json)：3组，后续PR q已命中；新建PR显式review summary+line、独立line路径确认存在，而会话目录仍2/1/0三行 |
| 冻结原生 | [native-frozen.json](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/comment-search-20261114/native-frozen.json)：3组，普通/closed/PR会话、raw分页与q忽略、归属、关闭事件/line排除、当前编辑、单元及真实撤权 |
| 新OAuth | [oauth-first.json](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/comment-search-20261114/oauth-first.json)、[oauth-frozen.json](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/comment-search-20261114/oauth-frozen.json)：每次7组，真实owner/read原四scope，无mock响应或直写业务行 |
| 旧OAuth | [Issue4](comment-search-20261114/legacy-issues.json)、[PR4](comment-search-20261114/legacy-pulls.json)、[filters5](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/comment-search-20261114/legacy-filters.json)全部通过，新开关未启用；原路径和输出不变 |
| 工作台 | [browser-frozen.log](comment-search-20261114/browser-frozen.log)：4通过，旧Issue脚本另有已加载375px工作台截图；都不是新评论搜索UI签收 |

## 实际行为、范围及原生写入核算

1. 原生q实际命中评论词，但只给讨论，不给具体comment ID或完整匹配范围；仓库comments的q不筛选。后续native PR q命中，早期0可能时序相关，未证明具体原因，也未证明原生索引永远缺失。完整有界枚举为了明确所选仓库的字面正文匹配，不是基于臆造native缺陷。
2. 仓库原生目录给真实普通Issue/closed/PR会话评论；关闭系统事件不出现。独立native fixture提交的review正文/line comment存在但不在该会话目录；不以此开放已知危险的产品review提交，也不提交其它人的pending draft。全站/行review/Discussions检索仍缺。
3. 原生Issue和PR归属URL互斥，单评论跨仓ID404。门户仅按当前规范root解析验证，不follow回包URL；两个kind同number混淆与不同key复用native讨论ID均拒绝。
4. 三私库两可读一隐藏，实际read成员搜索四条命中（含closed与PR）及五条源目录记录；owner可读隐藏仓，read成员选择隐藏仓整请求404。q无命中仍完整核验、scannedComments=5。state/kind来自当前归属讨论，不靠title/URL片段猜测。
5. 真正单评论200响应后独立fixture编辑body，门户409、fresh请求只看到新正文；实际alias200后fixture关闭讨论，门户409、fresh closed过滤准确。最后第三目录的真实200后撤销另一个早期仓库read，门户404且没有部分匹配/旧正文；owner仍可读。
6. 归档允许；所选单元关闭即使no-hit也422，未选kind单元可关闭而对应kind检索仍可用；不把native自动过滤关闭单元后的少行目录冒充混合完整结果。
7. **新接口产品零原生写**，两次新OAuth只有GET/HEAD、原四scope；旧三条搜索兼容也只读。fixture另有仓库/Git/Issue/评论创建与编辑、关闭/重开、权限变更，以及native门禁的显式review写；不能把整个批次称零写。refs/讨论ID集合在读取/fixture非Git编辑期间保持，集合按ID排序核对，不把正常列表排序变化误作丢失。
8. 非原子/ABA/最终核验后窗口仍在，无CAS、持久幂等、整体deadline、索引/并发速率或生产容量签收；所选仓库完整有界返回不能替代全站索引/全部F12完成。

## 完整性与交接

[source-manifest.json](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/comment-search-20261114/source-manifest.json)651源码冻结后SHA不变；[history-before.json](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/comment-search-20261114/history-before.json)2143历史证据覆盖输出另存后[逐字恢复](comment-search-20261114/history-restored.json)。本轮53个原始归档文件加本回执，所有失败、八次隔离报告/标签及旧工作台截图保留。

[SHA256SUMS](comment-search-20261114/SHA256SUMS)、`-text`、显式force暂存本批被忽略log与Git index原始字节核验保全归档；[文字凭据扫描](comment-search-20261114/credential-scan.json)无命中，PNG不在自动模式扫描范围，不是普遍无秘密保证。[清理](comment-search-20261114/cleanup.json)确认八个本批Gitea子进程及4580/4480/4288监听关闭，未停止已有服务、改真实业务库或启用生产。

已同步当前F12范围、剩余路线、累计台账、全量原计划当前指引和A/C交接。更大/全站评论索引、代码/行review/Discussions搜索、定义引用/Blame真实资源、国际化/高级匹配、新UI/非作者/容量/生产及全部其它F域仍未完成；学校SSO排除，不缩减完整B目标。
