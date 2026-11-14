# Cross-repository authored comment search implementation plan

**Goal:** 推进F12真实评论内容检索，不把标题/正文搜索当评论搜索或宣称完整F12；完整B目标仍保留。

**Architecture:** 先验证Gitea当前native q范围、完整仓库评论集合、普通Issue/PR会话评论与system/review边界及当前权限。若原生无真实评论搜索，不用native标题命中预筛选；在显式选择的有界仓库全集枚举评论与当前归属讨论，严格完整性、两轮观察与最终授权后按正文真实匹配。索引/代码搜索另保留，不新增后台索引/执行服务或共享依赖。

**Assumptions:** 自主连续执行，不再重复方案审批、不委派；排除学校SSO、仅本地提交，不push/合main/部署/启用。不改A/C前端、真实.env/旧业务库/服务，不扩scope、不可逆操作或执行项目/模型代码。基线81ea351累计62限定子项；历史证据2143份。

## 1. 原生门禁

- 新建scripts/verify-comment-search-gate.ts，verify-collaboration.ts独立native-only模式；新私有可读/隐藏三仓、普通open/closed Issue与PR和真正会话评论，原四scope。
- 记录实际Swagger搜索/仓库评论分页/单评论读取schema及回包；独特关键词只存在评论正文，对比旧native Issue/PR q，不能误称是正文命中。
- 核验repo级comments是否混系统/行review、评论issue_url/当前归属、是否过滤q、分页空终页、最新编辑、Issue/PR单元关闭及实际撤权。只读阶段保留refs/Issue集合，不跟随任意回包URL。

## 2. 固定契约后先红实现

- 根据门禁选择真实原生索引或完整有界枚举，不以空标题搜索掩盖漏检。独立默认关闭、原四scope，新GET/HEAD search/comments，无写/缓存/新UI/执行。
- 显式仓库选择、完整评论集合、不匹配和空结果也不绕过当前身份/仓库/讨论单元核验；不跟随issue_url或分页链接、不返回来源不明/跨仓部分结果。
- 对实际支持的普通Issue/PR会话评论定义匹配/状态/排序及响应，严格UTF8/JSON/容量/分页、完整双轮及末段复核；变化/撤权整体拒绝。精确固定/独立刷新actor/token/grant绑定。
- 测试输入/边界/假阳性/隐藏/单元/迟变/身份分离/无写，保留先红与失败；旧search输出/filters不变。

## 3. 验证及交接

- 冻结源码后，全服务基线1395＋新项、类型/构建、冻结native/真实四scope OAuth、旧Issue/PR/filters搜索与工作台兼容；先构建再浏览器，全服务CPU与native建仓不并行。
- 2143历史证据先SHA快照，覆盖输出另存后逐字恢复；所有失败原始日志、source SHA、raw归档/-text/SHA256SUMS、Git index逐字/凭据模式/本批进程清理。
- 更新契约、回执、当前状态/剩余路线/累计台账/A-C交接。明确完整有界范围与非原子/ABA/成本，不冒称全站索引、代码/行review/Discussions/全部F12、新UI/非作者/生产或全B完成；若无可核验路径，留NO_GO证据并继续其它真实缺口，不凑计数。

## 门禁后固定契约与取舍

原生q确实命中Issue评论，仅返回讨论而非评论ID/匹配范围；首样本PR仅评论词未命中，尚不能据此断言全部native索引不支持PR或异步索引永不完成。repo级comments的q被忽略；它真实返回普通Issue/PR会话评论，不含关闭事件。Issue为issue_url网页路径，PR为pull_request_url网页路径，另一字段为空；单元关闭按kind过滤集合，单评论跨仓ID404。

不采用“native讨论命中直接当评论命中”（错误类型/存在假阳性/不足以证明正文匹配）、不新增索引服务（需额外运行资源/迁移/最终授权设计）。采用选定仓库的完整有界正文检索，真实推进跨仓评论用户任务，但不替代全站索引/全规模搜索要求。

- GET/HEAD search/comments：q为1..200 UTF8字节trim后精确区分大小写字面子串，repos必填1..5不同正整数逗号列表，kind=issues|pulls|all、state=open|closed|all均默认all。无page/limit/其它filter。独立WEB_COMMENT_SEARCH_ENABLED=false，不依赖或启用旧search/write。
- 返回comments完整匹配数组、repositories选定ID、scannedComments（原生全部返回会话评论，包括不匹配kind/state/q）、complete=true/nonAtomic=true。每hit固定repository/id/discussion{id,number,kind,title,state,merged仅PR}/author{id,login}/body/createdAt/updatedAt；无原生URL/邮箱/附件/HTML渲染。按updatedAt降序、id降序。
- ≤100原生评论总计（含不匹配与非所选kind），每仓20条分页直到实际空页，不以短页/原生count推完整。单评论body≤32768 UTF8字节、完整响应≤262144字节；原生bytes回包≤1048576字节。任何容量413而非截断/隐式分页；各限制同时生效。
- 所选kind的对应unit须每仓当前true，all要求两unit都true，避免native静默隐藏单元后假完整。归档可读；选择一个关闭单元的仓库则422，即使零匹配。其它非所选kind不返回，但原生行仍须严格解析且计容量。
- 只接受精确配置native网页根+当前owner/name+issues|pulls正整数路径；仅据此验证归属/生成固定API路径，绝不fetch回包URL。每条所选kind评论固定ID重读并比对，每个当前issue alias核验id/number/kind/repo/title/state；PR无需额外源仓权限，因为不返回Diff/源码或其它跨仓数据。
- 两轮完整catalog+评论详情+unique讨论详情，再第三完整catalog及全部讨论详情，投影均一致；每固定GET前后核验current/fixed实际派发/独立refresh actor/token/exact grant与仓库/units，最后所有context及身份复核，空结果同样执行。最多542固定资源GET另多次身份/仓库核验，非原子/ABA/最终窗口、无整体deadline或生产容量承诺，不自动轮询。
- author须当前返回正整数ID/有效login；非法/无可绑定作者等源数据整请求502，不丢弃。body允许CR/LF/tab，禁其它控制与畸形Unicode；时间严格原生RFC3339秒及可选小数/合法offset，输出UTC、指纹仍绑定原时间精度。资产/inline review/system/import身份补全不在本轮完成范围，不能冒称完整F12。

## 执行记录

21项先红；首轮15失败/6通过，早期502不能当最终守卫覆盖；实际将native网页URL错误拼成/repos网页根，修正为当前owner/name；次轮19通过/2失败为测试计数的可选回调没有触发自增，修复测试。追加3容量/错误/迟变和15独立身份测试，共39通过。已有alias测试补两个混淆样例先重现200/预期502失败，最小修正同repo/number混kind及跨key讨论ID重复；最终仍39项，不另计测试或能力。

后续native样本PR q已命中，不把初样本PR0当NO_GO。新门禁另有全新PR显式COMMENT review+line，独立review-comments可见但仓库comment目录不包含它们；产品不开放review提交。产品采用真实完整有界会话目录，不是因为臆测原生索引全不可用。
