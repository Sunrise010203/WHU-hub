# 2026-11-14 Project标准元数据筛选回执

基线`42867e2`，分支`codex/b-project-metadata-filters-20261114`，冻结源码`7e89124b291237ed69301ac21a3006bdc6c5c95d`。仅作者本地隔离验证，无push/合main/部署/生产启用；[契约](../backend-project-metadata-filters.md)、[计划](../plans/2026-11-14-project-metadata-filters.md)、[汇总/运行实例](project-metadata-filters-20261114/summary.json)。新增**1限定能力，59→60**，不是60完整包或F09/全B完成。

## 交付

- 新独立默认false `WEB_PROJECTS_METADATA_FILTERS_ENABLED`依赖基础filter/read。既有filter GET/HEAD新增labelId/assigneeId/milestoneId，正整数或精确none、组间及旧条件AND；不请求不增加filters字段/额外元数据解析。
- 仅复用现有列卡片/当前Issue alias响应，元数据ID集合在同一双轮观察中核验，基础card parser仍强制先执行，不能绕过仓库身份、单元、严格bytes、完整性和当前授权。旧board接口与默认泛型消费者无新字段，旧filter未请求新条件保持最小卡片输出。
- 全部原卡片labels显式数组≤200、plural assignees显式数组或合法null≤50、milestone明确null或正整数ID；重复/不安全/缺失/矛盾旧singular assignee502，超限413，集合顺序规范不造成伪冲突。内部metadata不返回、无用户资料/目录额外读取。
- 非匹配卡片元数据变化仍拒绝整项；全部原卡片对应单元和实际派发/独立刷新凭据最后复核。未知ID自然零命中，不用目录存在性探测补位。
- 固定资源GET未增加：真实22卡片基础/新条件均66，请求路径/query/status序列一致。保守旧上界448另多次授权/仓库复核；仍非原子/ABA/最后窗口，无整体deadline/容量签收。

## 红绿和冻结验证

| 检查 | 实际证据 |
|---|---|
| 先红 | [red.log](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/project-metadata-filters-20261114/red.log)：13项中12失败、1通过；已被旧接口拒绝的非法query一项原本就通过，不伪称13全红 |
| 首绿 | [green-first.log](project-metadata-filters-20261114/green-first.log)：40=13新+基础filter16+旧read11，通过 |
| 专项初轮 | [specialized-first.log](project-metadata-filters-20261114/specialized-first.log)：122=13新+109旧，通过 |
| 冻结专项 | [specialized-frozen.log](project-metadata-filters-20261114/specialized-frozen.log)：122全过 |
| 完整服务 | [services-frozen.log](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/project-metadata-filters-20261114/services-frozen.log)：1349全过，基线1336+13 |
| 类型/构建 | [types-first.log](project-metadata-filters-20261114/types-first.log)、[types-2.log](project-metadata-filters-20261114/types-2.log)、[冻结类型](project-metadata-filters-20261114/types-frozen.log)为空且命令成功；[构建](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/project-metadata-filters-20261114/build-frozen.log)成功，无依赖更新 |
| 原生初轮 | [native-first.json](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/project-metadata-filters-20261114/native-first.json)：3组通过；在产品实现之前核验原生metadata与复数分派 |
| OAuth初轮 | [oauth-first.json](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/project-metadata-filters-20261114/oauth-first.json)：6组通过 |
| 冻结原生 | [native-frozen.json](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/project-metadata-filters-20261114/native-frozen.json)：3组通过 |
| 冻结OAuth | [oauth-frozen.json](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/project-metadata-filters-20261114/oauth-frozen.json)：6组通过 |
| 旧兼容 | [基础filter OAuth5](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/project-metadata-filters-20261114/legacy-filter.json)、[看板读取OAuth4](project-metadata-filters-20261114/legacy-read.json)、[放置OAuth4](project-metadata-filters-20261114/legacy-placement.json)，均通过 |
| 旧工作台 | [browser-frozen.log](project-metadata-filters-20261114/browser-frozen.log)：4通过，不是新元数据筛选UI验收 |

## 实际发现与诚实边界

1. 原生空形状labels=[]、assignees=null、milestone=null，22张混合Issue/PR卡片在列清单与当前alias的标准metadata一致；关闭里程碑仍真实附着。原生忽略labelId/assigneeId/milestoneId query，不能以200当筛选成功。
2. 初轮原生复数分派probe明确201，owner和**只读member**均进入plural assignees；随后双负责人纳入冻结夹具，当前member.permissions.write=false且两者真实OAuth匹配。初轮第一张board卡片当时仅分派owner的证据保留，不改写为已用最终夹具。
3. owner/read member原四scope`write:user write:repository write:issue read:organization`。三轴ID/none、交叉AND、旧kind/state/q/columnId、未知ID/空列/覆盖数和最小无metadata输出真实验证，无新scope或候选目录，不新增他人资料读取。
4. 实际第一轮原生列响应返回后，独立fixture API给未命中Issue新增标签；产品整个视图409，fresh read观察到新增关系，不重试/回滚。**该OAuth同时改变了updatedAt**（前后原值在报告），不能独自证明“时间戳不变仍拒绝”。同时间戳关系变化、两轮各自自洽但metadata不同的拒绝由专项夹具独立覆盖，不冒称真实利用。
5. 最后第4次Project详情真实200后，fixture API撤销member；即使未知label ID零匹配，整个视图404。owner仍读，重新赋read后fresh读取真实当前关系；不承诺撤权/再授权保持原assignees。关闭Issue/PR/Projects各单元，未命中条件仍422；归档可读。
6. 新metadata筛选OAuth产品原生写0、Project写审计0、refs保持。fixture创建/设置/撤权均走独立API，不mock回包/直写业务行。旧放置兼容另执行4次既有产品写，不能把整个回归批次都称零原生写。

## 保全、清理及未完成范围

[source-manifest.json](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/project-metadata-filters-20261114/source-manifest.json)635源文件冻结后不变；[history-before.json](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/project-metadata-filters-20261114/history-before.json)1936历史证据在浏览器前备份，覆盖后的本轮browser报告另存，旧文件恢复后[1936项SHA相同](project-metadata-filters-20261114/history-restored.json)。原始红/绿/原生/OAuth/类型/构建日志、报告、截图逐字归档，不覆盖历史失败；[SHA256SUMS](project-metadata-filters-20261114/SHA256SUMS)及Git index字节核验。

[凭据模式扫描](project-metadata-filters-20261114/credential-scan.json)文字无命中，PNG不在自动模式扫描范围，不是通用无秘密保证。[cleanup](project-metadata-filters-20261114/cleanup.json)确认本批实例/4580/4581/4480/4481/4288监听已关闭，旧服务/真实.env/业务库未改，未push/合main/部署。新开关关闭只停新条件，旧基础filter可用。

多值/布尔逻辑、元数据友好投影/ID选择器新UI、自定义字段/保存视图、迭代/路线图/自动化/卡片原生排序写/批量/跨仓/Project与列删除、其余F域和全B仍未完成；A/C新UI/非作者/容量/生产待签，不自签、不缩小原目标。学校SSO排除。
