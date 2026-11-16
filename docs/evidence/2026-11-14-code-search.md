# 2026-11-14 固定提交跨仓代码正文检索回执

基线 `4171f56`，分支 `codex/b-code-search-20261114`；计划提交 `0c6a1ca`，冻结源码 **`9a2dfda758e7110893a48c1b1110728339a04314`**。[契约](../backend-code-search.md)、[计划](../plans/2026-11-14-code-search.md)、[运行汇总](code-search-20261114/summary.json)。**新增1限定业务，64→65**，不是按仓库、HTTP方法、编码或测试计数；不是完整F12或全B完成。仅本地提交，不push/合main/部署/启用生产。

## 业务交付

独立默认false的 `WEB_CODE_SEARCH_ENABLED`，GET/HEAD `/search/code`，明确1..5个仓库及固定commit。完整有界recursive目录、全部普通blob字节/size/base64/GitSHA校验，在真实文本上做区分大小写字面逐行匹配，返回仓库/path/commitSha/blobSha/行号和行文本。文件名命中不是正文命中，不拿原生URL跳转代替检索。

当前read成员即可，原四scope、不启旧搜索或任何写/Blame；所有仓先授权，每资源前后及最终全仓/会话/实际派发与独立刷新actor-token-grant核验。归档可读；隐藏或外来SHA/中途撤权整请求失败，无先前仓库部分匹配。无索引/缓存/表/依赖/新UI或真实环境配置修改，不运行代码。

scannedFiles/Bytes含普通binary和空文件；binary定义及链接/子模块排除计数明确，不跟随外部目标。大文件/不完整目录/超预算不静默跳过。BOM保留、CRLF/CR/LF行分隔符不进入text，末LF不虚构空行；一行多次匹配只返回一行，不声称occurrence数。

## 测试、失败与冻结

| 阶段 | 原始证据 |
|---|---|
| 原生先探 | [native-first.json](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/code-search-20261114/native-first.json)：3组，真实两仓固定commit/tree/blob、UTF8/BOM/CRLF/空/binary、分支前进、外来SHA/归档/撤权和refs不变 |
| 最初先红 | [tests-red.log](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/code-search-20261114/tests-red.log)：44项、41失败、3通过。三个通过只是缺路由404恰好满足拒绝断言，**不是已有产品权限守卫被真实执行**，不把它们算完整安全验收 |
| 初次实现测试 | [tests-first.log](code-search-20261114/tests-first.log)：44项、43过/1失败。revoke-first fixture把原生 `/user` 也误当仓10撤权而导致ACCOUNT_DISABLED401，修正fixture只拒仓库/对象路径，产品不改成401冒充仓库404 |
| 初次类型诊断 | [types-first.log](code-search-20261114/types-first.log)：TS7034/TS7005，原生脚本repos数组缺显式类型；补Repository[]，不压制诊断 |
| 独立身份回归 | [tests-second.log](code-search-20261114/tests-second.log)：59/59；新增15项固定/刷新/初始分离对象、token/grant/actor及最终观察验证；支持grant顺序变化但不支持凭据变化隐藏在独立副本后 |
| 复查先红 | [tests-review-red.log](code-search-20261114/tests-review-red.log)：2项均失败。原生type=`__proto__`曾内部500而非502；最后文本命中后binaryFiles 9→10可能把最终JSON增加1字节越过256KiB，曾200而非413 |
| 修复和追加 | 严格type分支替代原型属性查表，最终返回前再次核整个JSON；另加入固定SHA相同但第二次完整目录mode变化拒409。三个新review测试包含两个先红和一个后加绿，不声称62项全都最初先红 |
| 专项 | [specialized-first.log](code-search-20261114/specialized-first.log)、[specialized-final.log](code-search-20261114/specialized-final.log)：112＝62新＋50旧（评论搜索39/固定树11）通过 |
| 冻结全量 | [services-final.log](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/code-search-20261114/services-final.log)：1548＝1486旧＋62新通过；[types-final.log](code-search-20261114/types-final.log)空且命令成功、[build-final.log](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/code-search-20261114/build-final.log)通过。均在9a2dfda，前几次通过的类型空日志亦保留 |
| 工作台 | [browser-final.log](code-search-20261114/browser-final.log)：4通过，[新报告](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/code-search-20261114/browser-tests.json)另存；不是新检索UI或非作者验收 |

## 真实原生和 OAuth 联调

[最终native](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/code-search-20261114/native-final.json)重新3组通过；[首轮OAuth](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/code-search-20261114/oauth-first.json)、[最终冻结OAuth](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/code-search-20261114/oauth-final.json)均8组，真实owner/普通read成员、原四scope，零mock响应/直写业务行。最终OAuth在源码冻结后实跑，首轮结果不替代最终验证。

1. 两个private仓库的正文匹配，第一文件行1/3、第二仓Unicode路径行2；路径带needle但正文无needle不会返回，binary中ASCII关键词也不会返回。真实夹具另有两个原生README，scannedFiles=7/textFiles=6/binaryFiles=1。目录完整/sha/base64/size及Git blob SHA1真实核对。
2. fixture在登录前真实推进第一仓分支。旧固定commit仍返回原行，新commit不再命中该文件；不回退到main当前正文。case/Unicode/零命中/HEAD和非法query均实跑。
3. 一个hidden仓使整个选择在读取任何私有Git对象前404；把第一仓commit混入第二仓则原生404，门户无files，不泄漏此前仓匹配。
4. 归档仓仍可检索已授权固定对象。最后一仓blob真实200之后，由独立fixture修改首仓可见性，整个结果409；真实撤销首仓read后整体404，后续同session仍404，而独立owner仍成功。
5. 最后一仓blob读取中真实logout，pending和后续请求均401，无私有files；owner仍可读。两仓refs与基线相同，前端pageerror为空。
6. 两次新OAuth每次产品原生API调用**全部GET、零写**，只固定commit/tree/blob与身份/仓库；没有branches/contents查找或任意原生URL。原生/fixture另有新建仓库、Git文件提交、可见性、成员权限等写，不能称整批零写。

链接/子模块不跟随、固定SHA下mode变化、畸形目录/回包/错误/容量和分离身份由专项合成协议测试覆盖；真实native夹具没有链接/子模块，不伪称这两类原生夹具已联调。二进制按完整已核验blob分类，不把坏UTF8修复后搜索。

旧链：[会话评论搜索7组](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/code-search-20261114/legacy-comments.json)、[固定树6组](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/code-search-20261114/legacy-fixed-tree.json)通过，均不打开新开关。固定树旧链的500/truncated/count及时序暂停明确是注入故障，实际撤权/rename/logout是真实fixture写；不混称全部原生自然失败，也不把旧只读回归当作新能力。

## 限制和交接

每仓完整目录<1000条、全部所选普通文件≤100（含binary）、单文件64KiB、总字节1MiB、解析前原生JSON1MiB、门户完整JSON256KiB。底层adapter仍有4MiB流读硬上限，不承诺传输仅接收1MiB。SHA/size验证不取外部LFS对象；指针只按仓中存储文本处理。

R仓/F文件最多4R+F固定资源GET，最坏120，另有频繁授权/仓库复核；HEAD/零命中不便宜。无总体deadline、全局并发/容量签收、原子撤权/ABA保证，已下载文本不可撤回。A需固定提交选择/覆盖提示/行导航和安全转义；新UI/非作者/容量/生产仍待签。

全站/大仓/跨ref代码索引、符号定义引用、完整Blame、行review/Discussions等其它搜索和F域仍缺，不以本次限定扫描替换原范围。学校SSO排除，全B保持未完成。

## 完整性

[665源码manifest](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/code-search-20261114/source-manifest.json)绑定最终提交，交付前SHA复核不变。[2306历史证据](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/code-search-20261114/history-before.json)在工作台产物另存后[逐字恢复](code-search-20261114/history-restored.json)。失败日志不抹除，不把3个最初404通过改写成守卫成功。

新archive使用-text、[SHA256SUMS](code-search-20261114/SHA256SUMS)、[文字凭据模式扫描](code-search-20261114/credential-scan.json)及Git index原字节核验；模式扫描不是普遍无秘密保证。[清理记录](code-search-20261114/cleanup.json)核验本批6个Gitea子进程和4580/4480/4288监听均关闭，未停止旧服务。当前F12实际矩阵/状态/路线/台账/原计划指针及A/C交接同步，不自签完整B或生产。

本批44个archive文件加本回执共45个新增证据文件；下一轮历史证据基线2351。所有原始红/失败日志与成功报告分别保存，未覆盖旧档案。
