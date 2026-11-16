# Discussions 受保护通知保留/导出/恢复候选回执（2026-11-16）

## 范围与结论

- 基线 `a0fea90`、计划 `ebc8c7a`，冻结受测源码 `bcf50607cad67447dee81f9d690a94be768b2348`。**32新专项、959相关、2962服务、TypeScript/构建与工作台4全部通过**。累计91→92个限定后端子项，非92完整包/完整F13/全B、非作者或生产签收。
- [契约](../backend-discussions-notification-retention.md) / [计划](../plans/2026-11-16-discussions-notification-retention.md) / [原始归档](discussions-notification-retention-20261116/README.md)。801份冻结源码、4012份旧证据逐字节保全，浏览器旧报告原字节恢复；探索不代替最终冻结验收。
- 十三条冻结链：原生4、新保留OAuth16、旧本人清理13、通知9、标签9、恢复8、搜索8、组织9、治理10、基础8、batch-plan9、fields9、Wiki7。[runs](discussions-notification-retention-20261116/runs.json) / [summary](discussions-notification-retention-20261116/summary.json)。

## 交付与实际验证

1. `ops:discussions:retention plan/apply/verify`：原库readOnly→一致完整before.sqlite与选中ID-only导出→全SHA确认→独立候选事务清理/revision仅+1→核对精确推导结果和原路径十一表代际。支持隐藏/失权/停用空间，严格 `< before`、read或明确all（含未读）；不扩张线上admin身份，不删正文/history/tags/answers/subscriptions/别仓。禁止原库自动DELETE/覆盖/改名/切配置。
2. 100000满额service fixture：包含没有当前身份会话的recipient4，完整候选清理后显式新路径启动，既有订阅继续给两收件人投递。严格cutoff/read/all、跨仓保全、错源路径、原库其它表/别仓变化、篡改候选并重算receipt摘要、零选择、重放、未知schema/FK/trigger、链接与硬链接、SQL/ACK/receipt失败全部验证。失败候选不得采用，不擅删现场；源库保持原状。
3. 真实CLI子进程的plan/apply/verify、参数失败与退出码；实际schema4数据通过managed-backup/restore到新路径后正文、订阅及清理状态保持。DISCUSSIONS_DB_PATH进入公共数据库清单：配置就覆盖，flag关闭也保留；基础启用则要求持久库，沿用路径/sidecar碰撞与SHA/quick_check。**没有批准此前未审查的生产flags；不是完整原生Gitea灾备验收。**
4. 新真实OAuth16组，原四scope、没有SQL业务种子：实际HTTP业务先隐藏主题、实际原生撤销收件人权限，关闭全部portal/context，再对28条实际通知导出/候选/verify；源库SHA不变、正文历史等旧行保全。显式候选新路径启动、重新授权本人读取、恢复可见性后继续双向真实投递；再停机备份新路径恢复，flag关闭期间旧业务仍投递，重开无旧事件复活。最终通知3条/回复31条、订阅2条；8次真实撤权、1704次产品原生API全GET、69条ID-only HTTP审计，页面错误为空、原生Issue/PR/refs保全。
5. 离线操作有独立[plan](discussions-notification-retention-20261116/retention-plan.json) / [选中元数据](discussions-notification-retention-20261116/retention-notifications.json) / [receipt](discussions-notification-retention-20261116/retention-receipt.json)，均仅来自隔离fixture；不冒称原生/HTTP审计。进程/端口与无强停旧服务见[清理回执](discussions-notification-retention-20261116/cleanup.json)。

## 原始失败与安全边界

- RED是缺失保留模块。首轮OAuth在旧space行保全断言遇到node:sqlite null-prototype对象与spread生成普通对象的原型差异；数据字段完全一致。改为完整JSON字段比较核验revision+1，没有放宽产品数据不变量。失败日志和completed=false探索报告保留。首轮冻结回归另在旧governance链捕获停止portal时浏览器仍预载CSS的页面错误；资产存在，修正login等待networkidle及每次停机先关闭全部context，保留原pageerror断言。原冻结日志/manifest与失败报告均保留，最终所有门禁基于重新冻结源码全部重跑，未复用旧绿灯。
- `--stopped`只是操作者声明，不检测进程或防重启。WAL单测刻意保留活跃但未提交写者，证明一致快照不包含未提交值，**不将它伪称停写检测**。verify仅证明当时原路径完整逻辑代际匹配，不提供原子文件切换或持续维护锁；C须停全部讨论写者直到采用/放弃。
- 受保护目录0700/文件0600不是Windows ACL/自定义静态根/特权路径交换防护证明。完整before.sqlite含私密正文，禁止提交Git或公开；归档只有隔离测试JSON与日志/摘要，没有数据库/env/ini/密码/session header。文本秘密模式扫描通过不是普遍秘密安全保证。
- 摘要是审核一致性，不是操作人/文件系统所有者的数字签名；候选实际投用后新的业务写会使旧receipt不再匹配“当前库”。回退旧快照会恢复旧通知；失败或过期必须新目录重新规划，不盲重放/自动补偿。

## 仍未完成

实际生产ACL/磁盘与负载、连续停写和真实采用窗口、完整站点原生灾备与其它新域持久库覆盖、非作者与生产签收仍待；没有自动淘汰调度/订阅身份清退、全站/邮件/跨通道投递或新UI。举报/跨仓检索/高级组织、Wiki与其它F域继续开发。学校SSO排除；仅本地提交，不push/main/部署/启用/真实库操作；全B目标保持active。

原字节/SHA、Git索引及文档链接复核见[SHA256SUMS](discussions-notification-retention-20261116/SHA256SUMS)与归档校验脚本。
