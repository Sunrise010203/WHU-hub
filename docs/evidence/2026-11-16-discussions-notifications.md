# 独立 Discussions 本人订阅与持久站内通知验收（2026-11-16）

作者本地证据，不替代A/C非作者、UI、运维或生产签收。[契约](../backend-discussions-notifications.md) / [计划](../plans/2026-11-16-discussions-notifications.md) / [原始归档](discussions-notifications-20261116/README.md)。基线6231ef4，计划1ea2845，冻结源码`ae75daa28f2ae4c4e2f7fcaa01d13fbcf7483183`。89→90 **一个集成限定后端闭环**，不是90完整包/F13/全B；学校SSO排除，长期目标active。

## 实际范围

- 当前read本人显式topic订阅/取消，自己的仓库级持久收件箱和单条read/unread。无代用户或admin覆盖、订阅者枚举、自动作者订阅、旧活动回填、邮件/全站收件箱/UI。默认false新flag依赖基础＋governance，不依赖tags/search/组织/恢复；无新scope/依赖/产品原生API写。
- schema4在原讨论库加subscriptions与recipient通知两表及索引；通知与回复/作者编辑恢复/history/采纳/分类或标签移动/公开置顶锁闭、共享revision同SQL事务，自己操作不发给自己。没有拿成功审计回调当可靠消息源，也没有正文/标题/旧历史/login/email/token快照。隐藏/解除隐藏治理、目录元数据和偏好不产生通知；其它未接入事件不伪报覆盖。
- 共享revision/no-op422；本人20分页/真实total/当前可见unreadTotal、eventRevision倒序，读时隐藏topic/reply/父树连admin也抑制，标记资格与计数同一可见集合。取消保留既往通知，重订阅只收后续，恢复可见后原普通事件可重现且已读状态保留。
- 100订阅/topic、10000/space、100000保留recipient行，已读也计容量；超限413连原业务及history整回滚，不截断/驱逐消息。**满额会阻止需要生成通知的原讨论变更，关入口flag也不解除这一限制。**保留/导出/配额恢复管理未交付，生产启用前须补运维方案。

## 冻结后验证

| 验证 | 通过 |
| --- | --- |
| 新HTTP/store/auth专项 | 65/65 |
| 相关服务 | 891/891 |
| 全服务 | 2901/2901 |
| TypeScript / build | PASS / PASS |
| 工作台既有UI | 4/4 |
| 原生身份/权限探测 | 4组 |
| 新订阅/通知真实OAuth | 9组 |
| 旧tags/restore/search/组织/治理/基础 | 9 / 8 / 8 / 9 / 10 / 8组 |
| 旧batch-plan / fields / Unicode Wiki | 9 / 9 / 7组 |
| 源码 / 旧证据原字节保全 | 798 / 3869份 |

十一条native/OAuth链串行同一冻结源码，每链后指纹检查；过程中不重建dist，根browser报告原字节恢复。归档原日志/JSON/SHA256SUMS、文本秘密模式扫描、Git索引原字节/链接核验；模式扫描不是普遍秘密安全证明。首次pre-freeze探索不替代最终完整冻结回归。

## 实际OAuth/迁移与故障夹具分开

最终新实例`.runtime/phase2-isolated-1794816213375`，completed=true，原四scope真实owner/member会话。关闭原生Issue/PR单元仍通过HTTP建立实际schema3分类/topic、原采纳根及二层回复、作者编辑history和tag绑定，停止所有本批门户/关闭浏览器context后复制一致离线v3备份，实际拒绝缺少显式许可的升级，再单进程显式升级4。八张旧业务表逐行相同，SHA `f6e1474b70eb7999bb44225489f9bac4c4bfe79a85f1b38c8aa4ee0db183c79c` 前后一致；原文版本/history/采纳/标签/space revision没有迁移伪增。没有迁移真实库。

read成员订阅本人且没有旧事件回填，owner本人仍未订阅；真实HTTP创建21条新回复事件，20/1/页外空真实total21/unread21且完整去重、事件revision严格倒序。owner的空收件箱不能标记member ID；member标记读/未读及同态422。真实隐藏根reply连child事件/未读一起消失，真实提升member为原生admin后隐藏topic仍total0/unread0且本人订阅/标记404，明确恢复可见后原普通活动再出现，没有隐藏操作事件。

取消/重订阅无回填、作者自编辑不通知自己但owner明确订阅后收到编辑及恢复；锁定/关闭/归档分类时本人订阅修改保持原治理与正文。最后原生授权观察前由另一owner会话实际HTTP提交新回复，原收件箱读取409/error-only丢弃旧事件和计数。

五次真实原生成员撤权：订阅提交前404无变化；取消订阅提交后503未知且本人重新获权只读确认已取消；member回复提交后503未知而独立owner只读确认新增一个回复和一条自己收件箱记录；member标记已读提交后503未知且本人重新获权确认该行已读；通知终读撤权404不返回任何已加载事件/计数。不自动重试/补偿；没有冒充admin能读取member偏好或已读状态。

实际产品原生API **1091次，全GET**；fixture原生成员/设置写、OAuth交换/网页HTTP不在此计数。原3Issue/1PR及全部refs逐项保留。最终SQL行数：{"spaces": 1, "categories": 1, "topics": 1, "replies": 27, "answers": 1, "history": 3, "tags": 1, "topic_tags": 1, "subscriptions": 2, "notifications": 30}。ID-only审计**57条**，仅ID/revision/action/明确布尔，无name/title/body/history/login/email/token。最终页面errors为空，4次门户停止前先关闭全部浏览器context，每次login等待networkidle，未忽略页面错误。

schema4全停机备份→新路径恢复，关新API flag四入口503，既有正文/history/tag元数据保持。此时owner旧回复入口仍真实提交，重开新API后member恰好多一条事件/未读，订阅保留、正文history与tag原样；关闭入口不丢既有订阅的业务事件。手工备份恢复不是managed-backup自动整合签收。

专项另外证明：每个约定topic动作一次fan-out、无订阅/自操作/目录/隐藏治理事件；真实两个SQLite连接共享订阅/回复/标记CAS，共同事件id按recipient独立read；消息第2个收件人INSERT失败连第1行/回复/space revision回滚，原文编辑/history和通知INSERT失败一起回滚，偏好INSERT/DELETE/read UPDATE失败同样回滚。实际COMMIT后ACK丢失仍恰好一个回复及每recipient一行、503未知。100/10000/100000精确边界与+1整拒包含已读行，不驱逐旧行；10000/100000极限数据为显式SQL容量fixture，不冒充真实OAuth创建或生产负载。

1/2/3→4迁移旧列值保全、无隐式升级、原旧连接读写均fail closed、关governance全拒、新路径恢复及flag关闭继续记录；迁移DDL失败真实回滚，实际COMMIT后ACK丢失保留4且报告unconfirmed。前后actor/token/grant/replacement identity/repo绑定/native-await变化、审计失败均不泄漏。收件箱/本人状态终检期间并发读标记/隐藏topic/reply/父树导致409丢弃已加载内容。

## 原始失败、清理与未完成范围

保留两条缺路由404 RED。实现后首次第一条绿灯测试错误地在主动自回复后仍期待replyCount不变，失败记录保留；修正为先精确比较订阅操作前后topic不变，再断言自回复只增加replyCount1，未削弱“不改正文/history”不变量。首次派发脚本补丁误找else-if而该路线是首if，assert在源码写入/验证器启动之前中止；正确定位首if并检查每步退出码后才启动实际OAuth，没有误派隔离实例。最终冻结新65及全部十一链不复用探索绿灯。

本批12个隔离实例与4480/4580/4180测试监听全部关闭，无强停进程/旧服务，无真实env/库改动、push/main/部署或启用。

SQLite原子不与原生授权/审计跨库原子；原生ABA、最终观察后窗口、同源重装相同ID/created_at及无持久HTTP幂等/全局限流/整体deadline限制仍在。无滚动混跑/在线降级。生产容量/保留导出/配额恢复、managed-backup自动覆盖/ACL/UI/非作者/生产签收仍PENDING；举报、跨仓讨论索引、全站/邮件/提及/忽略与可靠跨通道投递、Wiki历史正文/恢复/安全更名和其它F域全部继续保留，不能据此宣称全B完成。
