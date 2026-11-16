# Independent Discussions search/filter/sort Implementation Plan

> 基线43c0cd2，累计86。继续用户授权方案，brainstorming → writing-plans → executing-plans自审，不再方案审批、不委派。只隔离验证/本地提交，不push/main/部署/启用、不改真实env/库；学校SSO排除。

**Goal:** 独立讨论完整可见集合内的标题/当前正文/可见回复搜索、组合筛选与稳定排序，正常和明确admin治理入口严格隔离隐藏及历史。

**Architecture:** schema2同步SQL读快照，复用原生actor/token/grant/repo与最终revision封套，无持久索引/缓存/新schema/依赖/scope/UI。先元数据筛选，再对完整候选文本做明确容量门禁，再计算真实total与分页，禁止只扫一页冒称全量。

## ADR与可验证约束

1. 不包装旧Issue搜索，不下载全论坛到浏览器，也不为最多1000topic/100reply每topic的新领域立即引入跨库索引一致性。选择单库读快照＋参数绑定SQL＋deterministic JS Unicode toLowerCase/includes UDF；不声称完整Unicode casefold、分词、语义/相关度排名。
2. 独立默认false `WEB_INDEPENDENT_DISCUSSIONS_SEARCH_ENABLED` 依赖治理，不依赖organization。GET `/search` 普通read；GET `/moderation/search` 仅当前admin且明确包含隐藏。schema1不支持，v2关治理仍全fail closed；旧目录/detail/query规则不变。
3. 允许query：q/categoryId/kind/author/answered/locked/closed/pinned/archived/sort/page。q可省略（仅筛选浏览）；提供时trim后非空1..128 UTF16/≤512UTF8、无控制字符/非法Unicode。字面连续子串，双方toLowerCase；百分号/下划线/反斜杠/引号不是SQL通配符或表达式。title/body/任意可见reply命中只返回该topic一次。
4. categoryId严格UUID；kind三种；author是正整数canonical字符串的topic作者ID（不按reply作者）；answered为yes/no且只匹配question，未指定为所有kind；locked/closed/pinned/category archived为true/false字符串。全部AND，合法矛盾为真实空集合；不存在/其它space分类过滤同样空，不泄漏其存在。未知key/重复数组/非法类型/page整拒。
5. sort默认newest，也支持oldest/most-replies。按created和本地rowid稳定次序，most-replies按当前可见回复数降序再newest；搜索不强制置顶抢序，pin可筛。20/页、真实total、page1..10000、页外为空；响应仅revision及topics摘要分页，没有正文/snippet/匹配隐藏ID/历史。
6. 普通入口连admin也排除hidden topic、hidden reply及hidden父reply的子树；匹配/total/replyCount/answerId/排序和容量门禁全部用同一可见集合。明确admin可搜隐藏当前内容；两个入口都不搜索仅作者/admin可读的历史原文。隐藏采纳不计正常answered；topic移动/改名/内容编辑/恢复后直接当前真相读取，无旧缓存。
7. 有q时，元数据筛后的完整候选title/body/可见reply正文UTF8合计最多32MiB；超过413整拒，不裁剪、不返回部分total。无q不扫描正文。此门禁避免合法最大空间约3GiB正文同步lower/includes；仍不是整体deadline/全局限流或生产容量保证，SQLite元数据扫描仍有成本。归档repo/分类允许read，关闭space409；空space无写副作用。
8. 单读快照＋末端授权和revision复核；期间编辑/隐藏/移动等导致revision变化409/error-only，不返回已加载摘要或total；撤权404/身份变化409无泄漏。无读审计/业务写/revision增长，不把本地快照等同原生授权跨库原子。

## Task1 RED、实现、扩展

- 新 `server/discussions-search.test.ts` 先缺路由404，验证真正标题/正文/二层回复与私有历史/隐藏隔离。
- 新 `server/discussions-search.ts` typed query/容量/SQL；改 `server/independent-discussions.ts` 严格解析与search snapshot、现路由两GET与flag、shared摘要结果类型、`.env.example`。不改旧目录或授权封套。
- 扩展store覆盖Unicode字面/重复topic/所有筛选/32MiB边界/分页/排序/双连接快照和无写；HTTP与独立identity/token/grant/repo/末revision变化、权限、HEAD、query/body/CSRF无写边界。

## Task2 真实OAuth和冻结回归

- 新 `scripts/verify-discussions-search-portal.ts` 接 `--discussions-search-portal`：真实四scope双身份，HTTP创建/编辑/历史、根/子回复、隐藏父树/主题、采纳与分类移动；普通read搜索/筛选/排序/分页、明确admin隐藏搜索、真实最终撤权/撤权后owner独立回读、终检前真实提交隐藏导致409不泄漏；flag-off/重启/离线恢复且原Issue/PR/refs保留，产品原生API全GET。
- 冻结源码后串行新专项、相关/全服务、tsc/build/工作台4、新OAuth和旧organization/governance/基础/batch-plan/fields/Wiki。失败留原日志，修复后重新冻结重跑；旧证据和browser根报告逐字保全。

## Task3 归档及移交

- 契约/回执、日志/manifest/SHA/秘密模式扫描/索引原字节/文档链接及自有进程监听清理核验，本地提交。
- 完成验证归档后86→87一个限定业务闭环，不按过滤字段/路由计。四台账/F13矩阵/A-C清单更新；标签/订阅/可靠通知/举报/历史恢复/UI/运维及Wiki和其它F域仍缺，全B active，非作者/生产PENDING。


## 执行结果

Task1–3作者验证及本地归档闭环完成：最终冻结 **3614880218f730431552d4b4d3d3eb3ea1e08c22**；45新专项/664相关/2674全服务、tsc/build/工作台4通过，原生4/新真实OAuth8/旧organization9/governance10/基础8/batch-plan9/fields9/Wiki7串行全部completed=true，784源码/3669历史证据逐字保全，根browser原报告恢复。[回执](../evidence/2026-11-16-discussions-search.md)与[契约](../backend-discussions-search.md)。

初始2条缺路由404 RED原日志保留，初次真实OAuth8只作pre-freeze探索；最终全部重新跑，不复用初次绿灯。完整文本32MiB精确边界/加1整拒、元数据缩小/隐藏预算、Unicode字面、所有组合/稳定分页、多SQL连接WAL一致快照、无表/revision/audit增长，以及固定/替换身份/token/grant/repo前后变化均验。

真实普通read与明确admin隐藏搜索、私有历史零命中、21条实际HTTP分页、终检前真实HTTP隐藏后409丢弃已加载结果、普通/晋升admin明确隐藏搜索终读撤权各一次404，owner独立回读、离线恢复与关flag保留旧读取均通过。仅隔离schema2，无新迁移/索引表、真实库/env操作。

86→87一个限定业务闭环，非完整F13/全B；标签/订阅/可靠通知/举报/历史恢复/UI、跨仓索引、Wiki及其它F域、managed-backup整合/非作者/生产仍PENDING。32MiB门禁不是整体deadline/全局限流或生产容量签收；本地快照不与原生授权跨库原子。仅本地提交不push/main/部署/启用，学校SSO排除，全B目标active。
