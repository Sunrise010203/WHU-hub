# 跨仓库原生会话评论正文检索

F12的一个新增后端业务：在**明确选定的仓库集合**中检索真实Issue/PR会话评论，而不是返回标题/正文搜索命中后冒充评论。不是全站索引、所有评论类型或完整F12。[计划](plans/2026-11-14-comment-search.md)。

## 开关与请求

`WEB_COMMENT_SEARCH_ENABLED=false`，严格true/false，独立于旧Issue/PR搜索/filters，不隐式开启它们或写入，不增加原四OAuth scope。只改.env.example，真实环境保持关闭。

`GET/HEAD /api/portal/v1/search/comments?q=...&repos=10,11&kind=all&state=all`

- q必填，原输入≤200 UTF8字节、trim后非空；有效Unicode且无控制字符。按trim后的**区分大小写字面子串**检索原评论body，不解析正则、布尔、搜索语法，不匹配讨论标题/正文、用户名或HTML渲染文本。
- repos必填，1..5不同正安全整数的逗号列表，无空白/前导零，保留调用者顺序；这是显式限定范围，不代表所有可读/所有公开仓库。
- kind仅issues/pulls/all，默认all；state仅open/closed/all，默认all。PR merged只按closed筛选并额外返回merged=true，不把merged等同于未合并关闭。
- 不接受page/limit/ref/actor/native URL或旧搜索其它筛选。GET/HEAD无正文/transfer-encoding；HEAD无响应body，`Cache-Control: no-store, private`。
- 当前登录401、关闭503、已登录Demo422。每个选择的仓库当前read，归档允许；所选kind对应单元必须明确true，all须Issue和PR单元都true。关闭422、未知502，即使零评论/零匹配也不省略该仓库或返回假空；未选kind单元无需开启。

## 响应和范围

```json
{
  "comments": [{
    "repository": {"id":10,"owner":"owner","name":"repo"},
    "id":31,
    "discussion": {"id":20,"number":1,"kind":"issues","title":"A task","state":"open"},
    "author": {"id":2,"login":"member"},
    "body":"Authored needle text",
    "createdAt":"2026-11-14T00:00:00.000Z",
    "updatedAt":"2026-11-14T00:00:00.000Z"
  }],
  "repositories":[10,11],
  "scannedComments":4,
  "complete":true,
  "nonAtomic":true
}
```

PR discussion额外带merged:boolean；Issue不带。UTC更新时间降序、相同时comment ID降序；保留完整body原文（含CRLF、中文、HTML/Markdown形状文本），不转HTML、不执行、不请求body中的链接/图片。scannedComments是原生实际返回的完整有界目录计数，含非匹配q/state/kind的行；不是全站评论总数或其它关闭单元的历史总数。

不透传原生html_url/issue_url/pull_request_url、用户邮箱/个人资料或附件对象；**body本身可能包含作者写入的URL、邮箱或其它信息**，不对正文作秘密过滤/安全认证。A须安全文本展示，不能当HTML执行或自动加载外部资源，退出/换身份/失败清掉旧私有数据。没有开发或验收新搜索UI。

complete仅指所选仓库、所选类型和当前原生会话comment目录范围内的完整匹配集合，不是全部F12、所有可读仓库、全站/全文索引或原子快照。关闭事件、提交review正文与行review不属于这个目录的已核验会话类型；不提供这些范围的伪命中/恢复/写入。迁移后无有效原生作者绑定等不支持源数据整请求失败，不静默丢行。

## 完整性、当前权限与容量

1. 先打开并验证全部选择的仓库，包括最终没有匹配的仓库。原生仓库comments按固定20条分页，直到**实际空页**，不凭短页/X-Total-Count/搜索标题索引推断完整，不跟随分页链接。
2. 每行严格验证ID、作者、body、RFC3339时间和唯一归属；只接受精确配置原生网页根+当前owner/name+issues|pulls正整数路径，另一种URL必须为空。它们只用于验证并生成固定API路径，不作为fetch目标，也不返回给客户端。原生评论ID跨仓404不能替代门户自己的归属验证。
3. 两轮完整目录；每轮所选kind评论按固定`/issues/comments/:id`重读比对，每个unique讨论按固定`/issues/:number`当前alias核验id/number/repo/kind/title/state/merged。相同repo/number不能混Issue/PR，不同讨论key不能复用同一native讨论ID。
4. 最后第三完整目录和全部所选kind讨论核验，两轮/最后指纹必须相同；最后重新核验全部仓库和身份。非匹配正文也纳入目录比较，不能在筛选后绕过源变化检查。
5. 每个资源GET前后同时绑定初始current对象、实际固定派发身份与独立refresh返回的actor/token/精确支持grant，并复核当前仓库身份/owner/name/visibility/archive/对应单元。撤权404、凭据变化401/不支持grant403、变化409，整体失败，不返回部分命中/旧正文。

限制同时生效：≤5仓、≤100原生返回评论（含不匹配和非所选kind）；每仓最多6页且必须实际空页。单body≤32768、单原生bytes回包≤1048576、完整门户响应≤262144 UTF8字节；正文允许CR/LF/tab，禁止其它控制/坏Unicode，作者login安全ASCII、标题非空≤1024。超过413不截断/隐式分页，畸形结构/编码/分页重复等502。时间输出UTC毫秒，比较指纹仍包含原始时间小数精度和body；排序按实际返回的UTC时间/id。

最多**542固定资源GET**（3轮完整目录≤42、2轮评论详情≤200、3轮unique讨论≤300），另有频繁的身份与仓库核验，不是总HTTP预算或生产容量承诺。没有整体deadline、全站并发速率/索引SLA，不自动轮询；归档/撤权/正文变化检查仍非原子，有ABA、两次检查之间和最终核验后窗口，无CAS/持久幂等/原子隐私保证。

## 原生门禁事实

全新隔离Gitea 28.2.0、原四scope：三私有仓（两可读一隐藏）、普通open/closed Issue和PR、真实会话评论。关键词只在评论中，native q**确实能命中Issue及后续样本PR**，但返回的是讨论，不是具体评论ID；早期首样本PR未命中，后续已命中，不能把一瞬间样本推导成原生永不支持PR评论或索引NO_GO。本实现选完整目录是为了明确范围的字面正文匹配/当前详情核验，不是宣称原生没有评论索引。

repo comments的q未过滤，2/1/0页给出三条会话评论；关闭事件不出现。后续门禁在全新PR显式提交一条review summary及一条line comment，独立review-comments路径可读，而同一会话目录仍仅三条；这只是fixture原生核验，不开放已知NO_GO的门户审核提交，也不提交其它人的pending drafts。

Issue网页issue_url与PR网页pull_request_url互斥、原生单评论跨仓ID404。单元关闭会按kind隐藏目录行，不能因此将混合检索当完整；门户独立要求所选单元true。原生归档可读、真实read撤权后目录及单评论均404。产品完全只读；fixture仓库/Issue/评论/review/权限编辑单列，不把它们说成产品写。

[回执](evidence/2026-11-14-comment-search.md)。新增1限定业务，累计63个能力/修复子项，不是63完整包或F12/全B完成。更大/全站索引、跨仓代码搜索、行review/真正Discussions搜索、定义引用/Blame真实资源、国际化匹配/高级条件、新UI/非作者/容量/生产及其它F域继续保留；学校SSO排除。仅本地提交，不push/合main/部署/启用。
