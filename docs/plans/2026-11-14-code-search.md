# 固定提交跨仓代码正文检索实施计划

**Goal:** 推进F12跨仓代码搜索，返回明确所选仓库固定提交的真实文本命中、路径、blob SHA与行号；不以文件名搜索或外部跳转代替正文检索。

**Architecture:** Gitea唯一事实源。独立默认false，原四scope，当前read；GET/HEAD search/code，q为区分大小写字面子串，targets为1..5个唯一repo ID和完整小写commit SHA。固定commit→完整recursive tree→全部普通blob，验证base64、字节数和Git blob SHA。文本行匹配，不执行/解释代码；symlink/submodule不跟随，二进制明确计数排除。全部所选仓预授权，每个资源GET前后及最终全部仓和固定/刷新actor-token-grant复核，零命中同样核验。无索引缓存/持久层/新scope/UI/产品写。

**Tech Stack:** TypeScript/Fastify、Node test、Gitea28.2.0、真实四scopeOAuth/Playwright。

依据用户自主执行/不再方案审批及不委派要求，brainstorming/writing-plans/executing-plans在本工作树执行，不启代理。基线4171f56，2306历史证据先快照；仅本地提交，不push/合main/部署，不改A/C前端、真实.env/业务库/旧服务/依赖，不启模型或项目执行。

## 设计取舍

1. 原生索引全文搜索：当前无获准独立索引资源/覆盖验收，不能假设已完整或以索引删除保证撤权。
2. **选用固定提交完整有界扫描**：立即提供实际跨仓正文检索及稳定行号，代价是每次读取完整所选普通文件。它是限定业务交付，不替代全站/大仓索引、符号导航或Blame。
3. 宿主clone/grep：增加凭据、文件系统与执行面，不采用；仅新fixture可用既有原生Git API准备数据。

## 1 原生门禁 → 验证固定对象协议
- 新建至少两个private repo和一个hidden repo，owner/read成员，普通UTF8/CRLF/BOM/空文件/二进制及两个提交。
- 真实commit sha/tree sha、recursive truncated=false/total_count/路径mode、blob sha/base64/size/Git哈希，旧固定提交在分支前进后不变。
- 实际跨仓外来SHA/撤权/归档行为和refs保留；无原生结果猜测，不执行仓库代码。

## 2 失败测试 → 最小产品实现
- 新shared/code-search.ts、server/code-search.ts；issue-search-routes.ts只局部加独立flag/GET，.env.example只加默认false。
- q 1..200 UTF8字节、无控制符/损坏Unicode；targets规范1..5唯一正安全整数ID:40小写hex，不接受mutable refs/extra/duplicate query/body。
- 每仓完整tree<1000条；所有所选仓合计≤100普通文件，单blob≤64KiB、合计≤1MiB（包括binary），原生单回包≤1MiB、门户完整JSON≤256KiB。超限整请求失败，不截断/跳过大文件伪造complete。
- mode严格100644/100755普通、040000目录、120000链接、160000子模块；唯一且闭合目录路径，固定tree两次一致观察。普通blob验证编码/大小/本地SHA1，严格UTF8无危险控制符才算文本；其它明确binary排除计数，不隐式跟随LFS指针。
- 测试真实正文而非path、逐行/大小写/Unicode/空行/末LF/CRLF/BOM；零命中/隐藏仓/混入错误commit、完整性/父目录/重复/容量/sha/encoding、原生错误/重定向/429、HEAD/禁body/no-store、两仓及最终撤权、独立身份对象变更，零产品写。

## 3 真链和冻结 → 可复验交付
- 新verify-code-search-gate/portal.ts及dispatcher，只新fixture写。真实owner/read原四scope跨两仓/两个提交、分支前进、归档、隐藏/实际撤权、最后一仓读取中撤销第一仓权限、真实logout，禁止旧缓存/部分命中返回。
- 冻结源，专项+全量1486+新增、类型/构建、新native/OAuth与旧comment-search/fixed-tree/工作台回归。重全量结束再原生建仓；观察超时只等待原句柄，不重启。
- 原始失败和最终成功分别归档；2306历史SHA恢复；新档案-text/SHA256SUMS、Git index原字节和链接/凭据模式核验。清理自己进程，不动旧服务。
- 契约/回执/当前F12实际矩阵/状态/路线/台账/全量原计划和A/C交接。新增1限定业务，不按仓库/模式/测试另计；未完成全站/大仓/语言索引/定义引用/行review/Discussions/Blame及其它F域，不将全B结项。
