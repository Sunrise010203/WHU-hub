# 2026-11-14 Issue模板有效配置只读回执

基线`0a91fa7`，分支`codex/b-issue-template-config-20261114`，初始源码`b956b144f339be49a7c5b7b1a5e118de433c0e66`，诊断修正后最终冻结源码`e82cee30902f8b3525add10a979ef0142b5691bd`。新增**1限定读取能力，61→62**，不是62完整包或F08/全B完成。[契约](../backend-issue-template-config.md)、[计划](../plans/2026-11-14-issue-template-config.md)、[汇总/全部实例](issue-template-config-20261114/summary.json)。仅作者本地隔离验证，不push/合main/部署/生产启用。

## 交付及关键边界

- `WEB_ISSUE_TEMPLATE_CONFIG_ENABLED=false`严格布尔、依赖templates；GET/HEAD issue-template-config，原四scope/当前read、归档可读、Issue单元true，无query/正文、no-store/private，不启forms/提交/写。没有A/C前端、业务表、依赖或真实.env修改。
- 两轮原生validate/config/validate，共6固定资源GET，另当前仓库/分支/单元及固定派发和独立刷新actor/token/exact grant核验；返回blankIssuesEnabled/contactLinks/opaque revision/complete/nonAtomic，整个有界列表保留顺序重复。坏源、危险链接、迟变、撤权不返回默认/部分配置或旧私有内容。
- 联系URL只作为不可信数据，显式HTTP(S)协议/无userinfo/控制/空格/反斜杠等；没有任何外链请求/自动导航/代码执行。允许作者内网链接作为数据，不把协议通过当域名可信或点击安全证明。
- 原生blank=false仍允许REST普通Issue创建，**选择器设置不是授权**；本次不更改旧普通/表单/元数据创建权利。坏配置读取200默认true/[]但validate=false；原生validate允许javascript及未知源字段。门户只能证明收到的有效配置，不是严格源树审计。

## 测试与原始失败

| 检查 | 原始证据 |
|---|---|
| 初始先红 | [tests-red.log](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/issue-template-config-20261114/tests-red.log)：19项全失败，路由尚不存在 |
| 中间失败/首绿 | [first](issue-template-config-20261114/tests-first.log)、[second](issue-template-config-20261114/tests-second.log)、[green](issue-template-config-20261114/tests-green.log)：首次夹具可选回调使read计数不增、Demo缺完整CSRF登录；修复测试，追加13独立身份测试后32全过 |
| 类型 | [首次失败](issue-template-config-20261114/types-first.log)为测试readonly.reverse/headers类型，未忽略；second/third/fourth/frozen及[最终类型](issue-template-config-20261114/types-final.log)为空且命令成功 |
| 诊断补红 | [tests-diagnostic-red.log](issue-template-config-20261114/tests-diagnostic-red.log)：既有测试加入多行诊断后1失败，实际502/预期422；允许诊断CR/LF/tab但不回显，修正后同32项及全套通过，不另计新能力/测试 |
| 最终专项 | [specialized-second.log](issue-template-config-20261114/specialized-second.log)：136＝32新＋104旧，最终源码同字节；早期85及136日志也保留 |
| 全服务 | [services-final.log](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/issue-template-config-20261114/services-final.log)：1395＝1363＋32；首冻结1395日志保留 |
| 构建 | first/frozen及[build-final.log](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/issue-template-config-20261114/build-final.log)均通过，最终构建早于最后浏览器 |
| 原生初探/修正 | [native-first.json](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/issue-template-config-20261114/native-first.json)初探3组，chooser筛选器遗漏外链，不能据此称原生未显示联系入口；[native-chooser.json](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/issue-template-config-20261114/native-chooser.json)补精确href筛选及断言，3组通过，没有跟随链接 |
| 最终原生 | [native-final.json](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/issue-template-config-20261114/native-final.json)：3组，配置默认/坏源/危险URL/未知字段/两扩展名/chooser及普通API写/归档/单元/撤权；原生CLI不是产品OAuth验收 |
| 新接口最终OAuth | [oauth-final.json](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/issue-template-config-20261114/oauth-final.json)：真实owner/read、原四scope、6组，无mock响应/直写业务行；首轮及首冻结6组也保留 |
| 旧OAuth最终兼容 | [templates4](issue-template-config-20261114/legacy-templates-final.json)、[forms5](issue-template-config-20261114/legacy-forms-final.json)、[presentation7](issue-template-config-20261114/legacy-presentation-final.json)，新config开关未开启；此前同三条成功记录也保留 |
| 旧工作台 | [browser-final.log](issue-template-config-20261114/browser-final.log)：4通过；早期4通过日志保留，没有新增config UI验收 |

最终源码修正后，重新跑完整服务/类型构建、原生/新OAuth/三条旧OAuth及工作台；没有拿第一冻结报告替代最终源码验收。全服务CPU检查完成后再建原生仓库。所有13次隔离实例/运行分组及原生harness标签见summary，不覆盖原失败。

## 实际行为和写入核算

1. 缺config两路径200且valid=true、true/[]；实际config.yaml false+contact，原生chooser有三个模板入口及外链，没有普通空白入口。读取与校验路径都只有owner/repo参数；没有借外链扩大资源访问。
2. 原生普通Issue创建在blank=false后成功，门禁真实造一条synthetic Issue说明其不是权限。坏YAML、错误bool类型读取回退默认，但validate=false；危险协议validate=true；未知源字段被丢弃且validate=true。yaml/yml同时存在时本fixture返回yaml，仅该fixture结论，不推断其它目录或组织fallback。
3. 原生归档/Issue关闭后两个配置路径仍200；门户独立拒绝单元关闭。真实私库read成员撤销后原生均404，owner仍可读。
4. 新OAuth真实Git编辑改变有效配置；第二固定GET的实际200后fixture编辑，门户409，fresh请求看到新配置。最后一次真实native200后实际关闭Issue单元422、撤read权限404，均不泄漏旧联系数据。
5. **新config产品零原生API写**，首轮/首冻结/最终均只GET/HEAD；OAuth令牌交换不是业务写，fixture另有创建仓库/文件/配置编辑/授权变更。原生门禁另有上述普通Issue创建。旧presentation每次兼容回归另有4次产品POST（2完成、2未知，保留可能创建结果不重试补偿），跑了两次，不能称整个批次零写。
6. 原生资源读取本身保留refs和Issue集合；fixture编辑refs单列，产品不写Git。六次GET仍非原子，ABA/原生忽略源内容/最终核验后窗口不可保证；无CAS/持久幂等/整体deadline/并发速率或生产容量签收。
7. 旧templates移动截图验证其既有已加载工作台，旧presentation的375px截图仍仅加载壳层；都不是新配置UI签收，不能扩大新UI完成范围。新config OAuth未新增截图或前端。

## 完整性及交接

[source-manifest.json](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/issue-template-config-20261114/source-manifest.json)记录最终645源码SHA不变；首源码manifest-v1一并保留，两次source commit的诊断修正明确区分。[history-before.json](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/issue-template-config-20261114/history-before.json)2064历史证据在覆盖输出另存后[逐字恢复](issue-template-config-20261114/history-restored.json)。本轮78个原始归档文件加本回执，保留先红、所有中间失败、13次报告与旧截图。

[SHA256SUMS](issue-template-config-20261114/SHA256SUMS)、`-text`属性与Git index原始字节核验保全归档；[索引初检复现](issue-template-config-20261114/index-red.log)保留忽略规则使新log未暂存的问题，显式force暂存本批归档后逐字通过，不改旧忽略规则；[文字凭据扫描](issue-template-config-20261114/credential-scan.json)无命中，PNG不在自动模式扫描范围，不是普遍无秘密证明。[清理](issue-template-config-20261114/cleanup.json)确认13个本批Gitea子进程及4580/4480/4288监听均已关闭，未停止现有服务、改真实业务库或启用生产。

已同步当前状态、剩余路线、累计台账与A/C交接。完整配置写管理/源树审计/表单条件规则、CRLF frontmatter、可靠依赖写/子任务/重复/批量/高级Issue、其它F01–F27域、新UI/非作者/容量/生产及全B仍缺；贡献热力图NO_GO也未因此解决。学校SSO排除，原总目标不缩减。
