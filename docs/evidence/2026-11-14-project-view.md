# 2026-11-14 Projects多值筛选与元数据行视图回执

基线`bf5c13b`，分支`codex/b-project-view-20261114`，计划提交`2951b99`；冻结源码 **`5f5f9837180dfa544213a25ad262e636de8e8e67`**。[契约](../backend-project-view.md)、[计划](../plans/2026-11-14-project-view.md)、[运行汇总](project-view-20261114/summary.json)。新增**1限定业务，65→66**；不按展示字段、筛选模式、HTTP方法或测试计数，不是完整F09或全B。仅本地提交，不push/合main/部署/生产启用；学校SSO排除。

## 本次结果

独立默认false的WEB_PROJECTS_VIEW_ENABLED仅依赖read，新GET/HEAD `/projects/:projectId/view`。标签/负责人最多10个ID组内any/all或none、里程碑多值，组间及基础条件AND；cards扁平行、全部列元数据保留、全局展示排序，投影标签ID/名称/颜色、负责人ID/login、里程碑ID/标题/状态。旧board/filter/singular metadata形状与独立开关不变。

普通当前read、原四scope即可，归档仓和closed Project可读。复用完整list/当前Issue别名/双轮看板，所有卡片（包括不命中类型）先验证。友好字段纳入digest，同ID跨卡属性矛盾拒绝，所有实际观察到的卡片单元最终复核；同时绑定固定派发与独立刷新actor/token/精确grant。无新原生写/目录GET/表/索引/新UI；保留原身份复核。不是完整Project成员或未分配卡片账本。

## 测试与真实失败记录

| 阶段 | 结果/证据 |
|---|---|
| 原生先探 | [native-first.json](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/project-view-20261114/native-first.json)，3组：真实22张Issue/PR卡片与别名友好字段一致，标签颜色原生无#、普通Issue pull_request显式null、空assignees原生null；原生多值query被忽略，不能委托其筛选 |
| 最初先红 | [tests-red.log](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/project-view-20261114/tests-red.log)：60项，58失败、2通过。一个是旧接口兼容测试真实通过；另一个late revoked仅因缺端点404碰巧满足，**不是新接口撤权守卫已执行**。动态导入服务测试缺模块，其余新端点尚未实现；不声称66项全部先红 |
| 首次实现 | [tests-first.log](project-view-20261114/tests-first.log)：60项59过/1失败。超长login按文本容量返回413，测试误期望502；将此用例归入容量测试，未放宽产品验证。不是产品越权或把错误改成成功 |
| 首次类型诊断 | [types-first.log](project-view-20261114/types-first.log)：5个TS7023，测试对象中的赋值箭头函数缺显式void返回类型；补注解，不压制诊断 |
| 追加覆盖 | [tests-second.log](project-view-20261114/tests-second.log)：63/63。增加3个最终独立刷新Project/Issue/PR单元拒绝；之后另补3项十ID上限、原生200标签/50负责人可接受、精确grant profile检查，共66新测试 |
| 读取链专项 | [specialized-first.log](project-view-20261114/specialized-first.log)、[冻结专项](project-view-20261114/specialized-final.log)：122/122＝66新＋56旧read/filter/metadata/placement |
| 全Projects专项 | [specialized-all-projects.log](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/project-view-20261114/specialized-all-projects.log)：196/196＝66新＋130旧，包括Project/列/绑定等各既有测试 |
| 冻结全量 | [services-final.log](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/project-view-20261114/services-final.log)：1614/1614＝1548旧＋66新；[types-final.log](project-view-20261114/types-final.log)空且成功，[build-final.log](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/project-view-20261114/build-final.log)通过。源码冻结后运行，无依赖变更 |
| 工作台 | [browser-final.log](project-view-20261114/browser-final.log)4通过，[独立保存报告](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/project-view-20261114/browser-tests.json)。是既有工作台回归，不是新表格UI或非作者验收 |

专项包含：合法any/all/none与组间AND、规范化/重复与非法输入、全局稳定排序、空列与零命中覆盖；所有友好属性别名变化在ID/updatedAt不变时仍409；跨卡属性/login冲突、畸形字段/UTF8/控制字符、标签200/负责人50及文本上限、未筛整体预算、最终JSON精确256KiB与增加filter后413、固定/独立刷新凭据变化、最终单元/撤权/注销/异常。合成异常不冒充原生自然产生。

## 冻结原生与真实OAuth

[最终native](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/project-view-20261114/native-final.json)再次3组；[首轮OAuth](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/project-view-20261114/oauth-first.json)及[冻结OAuth](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/project-view-20261114/oauth-final.json)各7组。真实owner/普通只读成员、原四scope、零mock响应/直写业务行。独立fixture建仓和写元数据，不把fixture写混称产品零写。

1. 真实22卡逐行与独立native字段oracle核对。负责人复数双值、双标签、open/closed里程碑、原生空值、不可信标签`<b>需求</b>`，只输出允许字段；不含email/body/头像/原生URL。旧board摘要仍保留。
2. 多值any/all/none、组合基本条件、未知ID零行、规范filters和全局title排序实际执行。原生筛选参数不派发；新view在旧filter关闭时可独立使用。
3. 同夹具新view与基础board固定资源GET路径/状态/次序相同，**每次66**，没有新增个人资料或元数据目录请求。身份/仓库复核另计，不把66称全部网络请求。
4. 首列list原生200后，fixture真实PATCH标签名称；即使查询只关心PR且没有匹配，也整请求409。下一次新读展示`<i>changed</i>`纯文本；不执行HTML。
5. 真实closed Project及归档仓可读。双轮第4次Project GET之后，分别关闭未匹配Issue/PR/Projects单元，最终422；同一末段真实撤销成员read，整请求404、后续同会话404，独立owner仍有22卡。恢复read后继续；没有私有部分行。
6. HTTP HEAD、旧路径query拒绝、重复/非法CSV与body实际验证；375px旧工作台无横向溢出、pageerror为空。真实logout后401，owner仍可读，refs/原生卡片/列顺序不变。
7. 两次新OAuth产品原生API调用全部GET，零产品原生写/Projects写审计。fixture的仓库/Projects/标签/成员/单元修改另计。

旧链独立运行：[metadata filter 6组](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/project-view-20261114/legacy-metadata.json)、[基础filter 5组](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/project-view-20261114/legacy-filter.json)、[卡片placement 4组](project-view-20261114/legacy-placement.json)通过，不启新view。placement是已有写链，不能称整个回归批次零产品写。

## 限制与交接

原有20列/总100卡/limit20实际空页；labels200、assignees50。完整未筛投影和最终JSON均≤256KiB，超限拒绝不截断。底层adapter仍4MiB原生字节上限，没有1MiB传输承诺；保守最多448固定资源GET另频繁授权，HEAD/零匹配也昂贵，无请求整体deadline/并发和生产容量签收。

读取前及后续/最终点复核，不声称逐资源立即后置复核、原子快照/CAS/ABA或撤权隔离。名称/login为授权任务上下文的不可信文本；A需安全转义及新表格/选择器/覆盖提示，不能据负责人推出公开profile许可。C需独立预算/容量与非作者/生产评审。

任意布尔/排除、自定义字段、保存视图、未分配成员、Project/列删除、卡片排序NO_GO/批量/跨仓、迭代/路线图/自动化、完整UI、其它F域及全B均保留未交付；不以本次行投影替代完整高级Projects范围。

## 完整性

[671源码manifest](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/project-view-20261114/source-manifest.json)绑定冻结提交，归档时SHA复核不变。[2351历史证据](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/project-view-20261114/history-before.json)在工作台产物另存后[逐字恢复](project-view-20261114/history-restored.json)；原始失败和成功日志分别保存，不覆盖旧档案。

新archive使用-text、[SHA256SUMS](project-view-20261114/SHA256SUMS)、[凭据文本模式扫描](project-view-20261114/credential-scan.json)和Git index原字节核对；二进制截图不作文本模式扫描，不宣称普遍无秘密。[清理记录](project-view-20261114/cleanup.json)确认本批7个隔离Gitea子进程及4580/4480/4288监听关闭，无停止旧服务。契约/当前F09矩阵/状态/路线/台账/原计划指针/A-C待办同步，不自签非作者/生产或完整B。

本批52个archive文件加本回执共53个新增证据文件；下一轮历史证据基线2404。完整性核验脚本与原始失败日志均保留。
