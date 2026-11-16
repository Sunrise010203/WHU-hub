# 2026-11-14 Projects跨字段布尔组合与排除筛选回执

基线`9f884b9`，分支`codex/b-project-logic-20261114`，计划提交`5f8be0d`；冻结源码 **`fb577e4e072f3f2d746d79df91cb805ba43949ca`**。[契约](../backend-project-logic.md)、[计划](../plans/2026-11-14-project-logic.md)、[汇总](project-logic-20261114/summary.json)。新增**1限定业务，66→67**，不按运算符/叶字段/测试计数，不是完整F09或全B。仅本地提交，无push/合main/部署/生产启用，学校SSO排除。

## 范围核对与实际修改

本轮先核对CRLF frontmatter。现有`issue-templates.ts`和此前原始证据证明问题位于Gitea原生解析，不是可直接放宽的门户校验。本批没有实现临时YAML子集、从正文猜元数据或静默改Git换行，也没有修复/新增计数；完整CRLF语义继续未交付。随后按总计划推进当前F09明确保留的跨字段布尔组合与排除。

现有view在新默认false开关WEB_PROJECTS_VIEW_LOGIC_ENABLED下接受where JSON。all/any/not树、元数据集合any/all/none和kind/state/column/title叶，可否定任意子树；与原basic/多值组AND，规范AST回显，排序仍全局显示。关闭时where仍400，省略where旧形状不变。只扩展现有一个端点，没有新HTTP路由、scope/UI/数据库/索引/依赖或原生写。

全部友好元数据先经原完整看板/list/当前别名/双轮观察及跨卡一致性校验，再做纯逻辑求值；逻辑短路不短路数据验证。沿原固定派发及独立刷新actor/token/精确grant、所有观察到的类型单元、仓库与会话终检；条件不能替代授权。原四scope、普通当前read、归档/closed可读；无目录GET，原身份/仓库复核保留。

## 测试和诊断记录

| 阶段 | 原始证据与结论 |
|---|---|
| 原生先探 | [native-first.json](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/project-logic-20261114/native-first.json)：3组，独立读取22卡与当前别名，native where被忽略，类型条件不筛Issue，归档/关闭Pull残留列表及真实撤权分别记录 |
| 最初先红 | [tests-red.log](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/project-logic-20261114/tests-red.log)：62项28失败/34通过。**34个通过源于旧view将where当未知query一律400**，并非表达式schema/重复键校验已实现；不能拿这些通过冒充新解析器验收 |
| 首次实现 | [tests-first.log](project-logic-20261114/tests-first.log)：62/62，合法表达式现在真实200，非法表达式进入新解析器后仍400；非匹配畸形字段/预算/末段单元与撤权也执行完整读取而非未知query短路 |
| 首次类型诊断 | [types-first.log](project-logic-20261114/types-first.log)：TS2339，复合field联合类型的反分支不能证明有value。将集合叶按其独有op字段分支，保留完整判别类型，无any断言/压制诊断；[types-second.log](project-logic-20261114/types-second.log)成功且空 |
| 全Projects专项 | [specialized-first.log](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/project-logic-20261114/specialized-first.log)、[specialized-final.log](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/project-logic-20261114/specialized-final.log)：258/258＝196旧＋62新 |
| 冻结全量 | [services-final.log](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/project-logic-20261114/services-final.log)：1676/1676＝1614旧＋62新；[types-final.log](project-logic-20261114/types-final.log)空且成功、[build-final.log](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/project-logic-20261114/build-final.log)通过，均在冻结源后 |
| 工作台 | [browser-final.log](project-logic-20261114/browser-final.log)4通过，[独立保存报告](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/project-logic-20261114/browser-tests.json)；是既有UI回归，非新表达式构造器或非作者签收 |

62项包含：跨组OR/嵌套AND-NOT、NOT none/双NOT/De Morgan、集合all和单里程碑all、标量/title字面值/未知ID、既有条件AND与规范echo；未知/额外字段、重复JSON键（包括转义等价键）、错误类型/空组/空ids/重复ID/危险Unicode、精确深度6/50节点/4096 UTF8字节与下一单位拒绝；对象状title字符串不影响JSON键检测、不被执行；HEAD同固定GET、全未筛预算/含AST的最终256KiB边界、未命中畸形元数据和末段单元/撤权/logout整请求拒绝。既有view专项另保留分离身份、精确grant/凭据等回归，不把它们重复算新增。

## 真实原生和OAuth

[冻结native](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/project-logic-20261114/native-final.json)3组；[首轮OAuth](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/project-logic-20261114/oauth-first.json)与[冻结OAuth](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/project-logic-20261114/oauth-final.json)各7组，真实owner/普通read、原四scope、零mock响应/直写业务行。产品解析器没有充当native门禁或OAuth期望集合的oracle。

1. 不传where的22卡view与原生独立字段oracle一致、无where字段回显；旧filter不开也不受新开关影响。全量集合/空分派/里程碑/closed Issue/PR分别验证布尔期望，包含跨字段OR、嵌套NOT、排除复合式、双NOT及旧条件AND/规范ids。
2. 逻辑请求和无where view固定资源GET路径、状态和次序相同，22卡各66。没有where传给native、没有新增个人/元数据目录请求；身份/仓库复核另计，66不是全部网络调用。
3. 真实首列list200后，fixture实际PATCH标签名；即使查询只看PR且无匹配，仍409。新读看到`<i>logic change</i>`不可信纯文本，不执行HTML。
4. 真实closed Project/归档仓可NOT筛Issue。双轮第4次Project GET后分别关闭未命中Issue/PR单元，最终422；同末段真实撤销read，完整请求404、后续404，独立owner仍22卡。恢复read后继续。
5. 严格JSON重复键/重复where/body/HEAD和旧board拒where实际验证；375px工作台无横向溢出/pageerror。真实logout后401，owner仍可读，refs/原生列和卡片顺序保留。
6. 两次新OAuth产品原生API请求全部GET，零产品原生写/Projects写审计；fixture建仓/Git/元数据/单元/权限写另计，不能称整批零写。

旧链真实OAuth：[view 7组](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/project-logic-20261114/legacy-view.json)、[metadata filter 6组](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/project-logic-20261114/legacy-metadata.json)、[基础filter 5组](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/project-logic-20261114/legacy-filter.json)通过，均不启logic。所有旧Project/列/placement等服务测试已包含258专项与1676全量；本批未修改写帮助器，不冒称又跑了一次新的placement OAuth。

## 限制和交接

where最多4096 UTF8字节（含JSON空白）、深度6/节点50、每组1..10子项、叶集合1..10不同安全正ID，schema/超限400。仅允许既有七类字段，不支持用户脚本、正则、持久保存视图或自定义字段；HTTP代理/服务器自身URL/头部限额另适用。

全部未筛投影及最终JSON各≤256KiB，包含规范AST；20列/总100卡、labels200/assignees50与原字段容量保持，超限拒绝不截断。固定资源GET保守最多448另频繁授权，native adapter仍4MiB字节上限；zero-match/HEAD不便宜。无整体deadline/CAS/原子快照/ABA或原子撤权/生产容量并发签收。

A需新逻辑构造/解释、安全文本显示及覆盖/排除/空集合提示；C需独立预算、运行/并发和非作者/生产评审。自定义字段/保存视图/未分配成员、删除/卡片排序NO_GO/批量/跨仓/迭代/路线图/自动化、新UI、CRLF模板及其它F域和全B继续未完成。

## 完整性

[676源码manifest](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/project-logic-20261114/source-manifest.json)绑定冻结源，交付前SHA复核不变；[2404历史证据](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/project-logic-20261114/history-before.json)在工作台产物另存后[逐字恢复](project-logic-20261114/history-restored.json)。旧档案不改写，原始红/类型诊断及成功分别存档。

新archive使用-text/[SHA256SUMS](project-logic-20261114/SHA256SUMS)，Git index原字节核验，[凭据文本模式扫描](project-logic-20261114/credential-scan.json)无命中；截图不作文本扫描，不是普遍无秘密保证。[清理记录](project-logic-20261114/cleanup.json)核验本批7个隔离Gitea子进程及4580/4480/4288监听关闭，无停止旧服务。当前F09矩阵/状态/路线/台账/原计划指针及A-C待办同步，不自签完整B或非作者/生产签收。

2026-11-15恢复任务后，先检查暂停前七条最终报告均已完成，再复核676源码与2404历史证据和进程/监听；没有因等待句柄失效而重启或把旧报告冒称今日重跑。

本批48个archive文件加本回执共49个新增证据文件；下一轮历史证据基线2453。
