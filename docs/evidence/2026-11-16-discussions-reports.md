# Discussions 私有举报与处理闭环验收（2026-11-16）

冻结源码 **`9e33594`**；[契约](../backend-discussions-reports.md)、[计划](../plans/2026-11-16-discussions-reports.md)。本批新增 **1 个集成限定能力，94→95子项**，提交/本人查询/私有处理/事件历史/迁移/保留恢复不拆计。不是95完整包、完整F13或全B；学校SSO排除，长期全B目标active。

仅本地提交；无push/main/部署/生产启用、真实配置或业务库操作。无新UI，不自签A/C非作者、真实资源或生产审批。

## 最终冻结验证

| 检查 | 原始结果 |
|---|---|
| 新专项 | [unit-frozen.log](discussions-reports-20261116/unit-frozen.log)：66通过 |
| 相关回归 | [related-final.log](discussions-reports-20261116/related-final.log)：565通过，含全Discussions、retention/managed备份、app和runtime |
| 全服务 | [full-services.log](discussions-reports-20261116/full-services.log)：3092通过 |
| 类型/构建 | [types-final.log](discussions-reports-20261116/types-final.log)、[build-final.log](discussions-reports-20261116/build-final.log)：通过，保留原警告 |
| 旧工作台 | [workbench.log](discussions-reports-20261116/workbench.log)：4通过，不是新举报UI验收 |
| 新真实OAuth | [reports-final](discussions-reports-20261116/reports-final-discussions-reports-portal.json)：11组，三角色均精确原四scope，无mock响应/预填业务行 |
| 旧通知保留/通知 | [retention-final](discussions-reports-20261116/retention-final-discussions-notification-retention-portal.json)、[notifications-final](discussions-reports-20261116/notifications-final-discussions-notifications-portal.json) |
| 旧标签/恢复/搜索 | [tags-final](discussions-reports-20261116/tags-final-discussions-tags-portal.json)、[history-final](discussions-reports-20261116/history-final-discussions-history-restore-portal.json)、[search-final](discussions-reports-20261116/search-final-discussions-search-portal.json) |
| 旧组织/治理/基础 | [organization-final](discussions-reports-20261116/organization-final-discussions-organization-portal.json)、[governance-final](discussions-reports-20261116/governance-final-discussions-governance-portal.json)、[base-final](discussions-reports-20261116/base-final-independent-discussions-portal.json) |

九条最终真实链串行，逐链重新检查冻结字节；见[regression.log](discussions-reports-20261116/regression.log)、[runs](discussions-reports-20261116/runs.json)与[summary](discussions-reports-20261116/summary.json)。开发成功结果不代替最终冻结验收。

## 新真实业务链

- owner/admin、普通read成员、另一read成员均走真实原生OAuth；fixture owner原生写只用于建仓/Issue/PR/角色/单元开关，与产品SQL举报写分开。产品原生REST请求全部GET，次数见summary，不是单接口预算或容量承诺。
- 开始flag关闭，在schema4通过真实HTTP创建分类、主题、根/二层回复、原文历史、采纳、标签、订阅及持久事件；关闭全部浏览器context与门户后备份。未声明升级先拒绝，再显式4→5；旧十张业务表逐字段不变，origin版本明确改变。
- 真实举报三层目标；提交记录本人可查，peer与owner普通本人详情404。只有明确admin私有队列才读reporter和处理事件；不存/回放目标原文快照，普通DTO和本人详情不返回私有note/events。
- reviewing/结案/重开/dismissed与非法迁移/no-op；当前原生成员实际提升admin后处理他人举报，再降read即失去队列资格。终态后重新提交可行，已有新active时旧举报重开409且无部分写。
- 实际24条本人举报、25条moderation列表及26次事件历史跨20条分页，真实total/过滤/稳定版本顺序；不是预填业务表。
- 同旧revision对两个不同目标实际并发提交，恰好一200一409；四种本人/私有读取在终轮native await期间实际HTTP迁移状态，丢弃已加载载荷409，无隐私数据。
- 隐藏父回复后的根/二层、隐藏主题均不能提交，即使owner也404；原reporter仍能查自己提交数据，不回放目标正文。可见锁闭/归档分类目标仍可举报；归档repo写409。
- 实际原生precommit撤权404无写；postcommit撤权503未知，owner独立确认恰好一条举报。实际admin提交处理后的终轮降read503，owner确认恰好一个事件/私有note；已加载私有详情终轮降权409、本人详情终轮撤权404，均只有error。不重试、补偿或回滚。
- 单独举报/处理/重开不改正文、回复树、历史、采纳、标签、订阅或通知行。显式隐藏已采纳回复会按旧治理清除采纳；验收明确恢复后才比较旧业务，不将治理副作用归给举报。
- schema5全停写后做通知retention，完整generation保全两张私有表，metadata导出不含举报；candidate复制至新路径，关闭reportflag启动，举报入口503但旧订阅仍随新回复记录。再停写重开flag和真实OAuth，举报/私有事件完全保留且通知继续送达。
- CSRF/Origin/严格字段query/HEAD/logout/无页面异常；原Issue/PR/ref不变；readOnly安全库核对ID/status-only审计，不含reason/detail/note。仅归档虚构fixture记录，不复制SQLite或凭据。

新最终链有1642次产品原生REST请求，全为GET；最终29条举报、87条事件及87条report-create/report-state审计。其中两次已提交但HTTP返回未知（一次举报、一次处理），不能把87条审计称作87个成功HTTP响应，也不另记成业务能力。

## 确定性边界和故障测试

66新专项还覆盖SQL各插入/共享revision失败全回滚、COMMIT已应用但ACK丢失仅一次、audit失败/身份对象/token/grant/actor/admin/incarnation变更、真实双SQLite连接CAS、schema1/2/3显式升级与部分DDL回滚、旧连接失效、flag off v5旧通知继续记录。

100active/50events精确边界及10000retained/32MiB聚合容量为**服务fixture**，后两者含直接SQL构造，不声称真实HTTP大规模或生产容量验收。私有note修改但不更新revision使retention失效；候选私有表修改后伪造receipt文件摘要仍拒绝。原managed整库备份/新路径恢复v5为确定性服务测试，和真实门户停写复制/重启证据分开，均非生产整站原生灾备认证。

## 开发失败保全

- [store-red](discussions-reports-20261116/store-red.log)、[http-red](discussions-reports-20261116/http-red.log)：旧代码缺少举报能力，后续green和扩展测试日志全部保留。
- [OAuth首轮失败](discussions-reports-20261116/oauth-development-1.log)、[部分报告](discussions-reports-20261116/oauth-development-1-discussions-reports-portal.json)：安全/并发/实际撤权已过，但harness错误期待显式隐藏/恢复后采纳自动复原。既有治理正确清除采纳；fixture补明确重新采纳，再验证举报单独不改业务。未放宽产品规则。
- [第二轮失败](discussions-reports-20261116/oauth-development-2.log)、[部分报告](discussions-reports-20261116/oauth-development-2-discussions-reports-portal.json)：举报单独保全检查已过，retention fixture使用未来cutoff被原policy正确拒绝。改为当前时间，不放宽policy。
- [第三轮开发通过](discussions-reports-20261116/oauth-development-3.log)，再提交冻结，重新运行全部最终链。失败不自动重试业务、不写补偿；每轮新建隔离原生实例，原始失败日志不覆盖。
- [首次索引检查](discussions-reports-20261116/index-initial.log)捕获普通git add遗漏了被ignore的原始日志；只对本批允许的证据目录显式加入后，重新核对全部摘要和索引原字节通过，没有用缺日志的索引交付。

## 保全、清理与剩余边界

[源码清单](discussions-reports-20261116/source-manifest.json)824文件与[旧证据清单](discussions-reports-20261116/history.json)4367文件逐字不变，旧浏览器报告跑后恢复，新报告另存。12独立隔离原生启动全部结束，未停止他人服务；见[cleanup](discussions-reports-20261116/cleanup.json)。

[integrity](discussions-reports-20261116/integrity.json)、[SHA256SUMS](discussions-reports-20261116/SHA256SUMS)、Git `-text`及索引原字节核对保护档案。PowerShell日志可能UTF16LE，保留原字节，secret模式扫描先解码；零模式命中不是普遍无秘密证明。只允许JSON/log/本批脚本，不复制数据库、env、ini、session或真实业务资料。

当前100active/10000retained/50events/32MiB限额不自动淘汰；50事件达限后连结案也不能继续，私有归档/保留/擦除/配额恢复仍待。原生授权与SQL/审计不跨系统原子，终轮观察后仍有窗口；无整体HTTP deadline/全局限流/生产容量保证。无新UI、全站/跨通道通知、跨仓索引/批量组织、完整Wiki及其它F域；A/C非作者、ACL/备份保护与生产签收未由本批解除。
