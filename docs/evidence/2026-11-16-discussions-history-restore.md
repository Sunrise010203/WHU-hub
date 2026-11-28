# 独立 Discussions 作者历史恢复验收（2026-11-16）

作者本地证据，不替代A/C非作者、UI/运维/生产签收。[契约](../backend-discussions-history-restore.md) / [计划](../plans/2026-11-16-discussions-history-restore.md) / [归档](discussions-history-restore-20261116/README.md)。基线48ed595，计划bd541bb，受测冻结源码`a0d70426402d8b9fbba72403f1f69fadd3e547aa`。87→88 **一个限定业务闭环**，不按接口/测试/状态数计包，非完整F13或全B，学校SSO排除，长期目标active。

## 实际变更

- 两POST恢复作者自己的topic完整title/body或根/二层reply正文，只有明确revision/version，不接受重传旧正文。独立默认关闭恢复flag依赖governance，不依赖organization/search；schema2无新表/迁移/依赖/scope/UI/产品原生写。
- 复用既有编辑事务，选定旧版本→保存被替换当前→新contentVersion→共享space revision CAS，旧历史保全；恢复前正文可再恢复。同内容422，无history/revision/audit增长；当前/未来/其它目标版本404。
- 当前作者边界含admin不得冒充、reply作者不是topic作者、公告当前write；隐藏topic/reply/父reply子树404，锁闭/分类或repo归档拒写。恢复不撤销治理、不动ID/作者/分类/时间/回复树/采纳，已隐藏清除的采纳不自动恢复。
- 历史50/目标及32MiB/space含边界，超限整体回滚，不删旧历史绕限。派发前真实撤权无写，提交后真实撤权503/error-only未知，owner独立只读确认恰好一次恢复，不补偿/重试。

## 冻结后验证

| 验证 | 结果 |
| --- | --- |
| 新HTTP/store/auth专项 | 62/62 |
| 相关服务 | 726/726 |
| 全服务 | 2736/2736 |
| `npx tsc --noEmit` / `npm run build` | PASS / PASS |
| 工作台旧UI | 4/4 |
| 原生讨论身份/权限探测 | 4组 |
| 新历史恢复真实OAuth | 8组 |
| 旧搜索/组织/治理/基础 | 8 / 9 / 10 / 8组 |
| 旧Issue batch-plan / Projects fields / Unicode Wiki | 9 / 9 / 7组 |
| 源码 / 旧证据原字节保护 | 788 / 3728份，全相同 |

最终九条链同一冻结源码串行执行，每链后源码/历史fingerprint通过，不在OAuth期间重建dist；根browser报告原字节恢复。每份原日志/JSON见归档，SHA256SUMS、文本秘密模式扫描、Git索引原字节和文档链接核验随归档完成。build的既有打包提示不等于新前端交付。

## 真实OAuth与专项夹具严格分开

最终新OAuth实例`.runtime/phase2-isolated-1794803863931`，completed=true，原四scope真实双身份真实HTTP创建/编辑/恢复，原生Issue/PR关闭仍可用。作者/管理员权限拒绝、主题/采纳根/二层子回复完整恢复及旧历史保留、恢复前正文再恢复、同时同revision一胜一409、搜索只查当前都已实测。逐项锁闭/隐藏父树/归档拒绝，隐藏清采纳后恢复正文不再采纳；真实公告write→read降权拒绝主题恢复，回复作者仍可恢复，重新write后恢复成功。

终读前两次真实原生撤成员分别发生在commit前和commit后，前者404且独立owner确认正文/history/revision未变，后者503未知而owner确认新版本已提交且仅保存一个被替换当前。新OAuth产品原生API请求 **716次，全GET**；fixture提供者修改/OAuth交换/网页HTTP不在此计数。原有3Issue/1PR及全部refs逐项不变。

最终SQL：{"spaces": 1, "categories": 2, "topics": 2, "replies": 3, "answers": 1, "history": 18}。**39条**ID-only审计，其中恢复13条，只ID/revision/action/选定version等，不含title/body/token/email。应用关闭后一致离线备份→新路径恢复，恢复flag关闭两入口503但当前详情及history原样可读，重新开启后继续恢复成功。手工离线备份验证不冒充managed-backup自动整合。

专项SQL/服务夹具另证：50历史精确边界、32MiB精确边界和+1字节整拒，完整历史和当前/revision一起保全；其它space/topic/reply版本隔离、schema1不隐式升级、双实际SQLite连接CAS、历史INSERT/当前UPDATE/revision UPDATE失败整回滚、实际COMMIT后故障注入ACK丢失保持未知。62专项含前/后token/grant/actor/identity替换/admin/repo绑定变化、native await后current再次变更、审计失败，均error-only不泄漏。极限容量由**显式SQL夹具**构造，不冒称OAuth创建或真实生产负载。

## 失败、清理与未解决边界

初始两条HTTP缺路由404 RED保留；实现后62专项通过，没有隐去初始RED。首次真实脚本接线的Python补丁查找失败，而外层PowerShell未在该步检查退出码，导致新flag尚未接入时误落入无关默认隔离验证。确认commandline和父验证器身份后，只停止其自身Gitea fixture PID 19520，原日志终止在上游不可达；这不是历史恢复验收，也不作为产品失败或成功。原日志与`harness-misdispatch.json`保留。纠正接线后pre-freeze新OAuth8组通过，最终再冻结重跑全部九条链，不复用探索绿灯。

本批11个隔离实例进程和4480/4580/4180监听均关闭；上述一个自有误派fixture强停有记录，没有停止旧服务、没有改真实env/库、没有部署/启用或push/main。

本地SQL与原生授权/审计仍非跨库原子；最终观察后窗口、原生ABA及同源重装相同ID/created_at识别限制仍在。没有全局限流/deadline/生产容量证明。标签/订阅/可靠通知/举报/跨仓索引/高级组织/UI/备份整合，Wiki历史正文/恢复/安全更名及其它F01–F27缺口，A/C非作者/生产仍PENDING；本批不是全B完成。
