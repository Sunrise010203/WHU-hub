# Discussions作者历史与可逆治理验证回执（2026-11-16）

- 基线115e055，计划18ff591；最终受测源码 **a759ab2e59ae162c37fbff85f86cd030b136f8f2**，之后仅文档与归档变更。
- [契约](../backend-discussions-governance.md) / [计划](../plans/2026-11-16-discussions-governance.md) / [摘要](discussions-governance-20261116/summary.json) / [真实运行映射](discussions-governance-20261116/runs.json) / [SHA256](discussions-governance-20261116/SHA256SUMS)。
- 冻结后42新增、562/562相关、2572/2572全服务（包含旧基础47项）、tsc/build/旧工作台4/4全过。774源码/3555旧证据逐字保全，根browser报告恢复；不是全站浏览器或非作者验收。
- 同一源码串行原生4、新真实OAuth10、旧独立基础8、逐项batch-plan9、Projects字段9、Unicode Wiki7全部completed=true，OAuth期间未重建dist。最初探索OAuth10不算最终冻结验收。

## 作者历史、治理与真实撤权

原四scope真实双身份OAuth，新私仓原3Issue/1PR/全部refs保留，关闭Issue/PR单元后实际read成员经HTTP创建schema1问题/回复/采纳关系。停止门户→离线备份→未显式允许升级时启动拒绝→明确允许后升级v2；旧五张业务表每行原字段逐项保留、revision不变、新历史为空。没有直接SQL种业务数据、迁移真实库或改真实env。

read作者可改自己topic及reply，Unicode CRLF原文逐字写入history；省略title保留，作者/创建时间/采纳绑定保持。admin不能冒充编辑，非作者不能读他人历史；实际相同内容422且零revision增长。admin锁定及作者关闭两个状态独立，旧reply/answer和新edit入口都拒绝，明确解锁/重开后恢复。

隐藏被采纳顶层reply在同事务清空答案，正常详情/计数/分页/history压制其二层子reply；连admin普通history也404，明确admin入口仍可见原树及parentHidden。恢复不自动重采纳。置顶改变目录排序，隐藏主题从普通目录和详情/history消失但明确admin可见；恢复保留原pin。并发同revision两次内容编辑仅一成功、一409，历史仅增加一条。

提交后第三次原生repo读取之前fixture真实移除成员，再实际GET404：门户返回503 DISCUSSIONS_WRITE_UNCERTAIN且只有error；owner独立回读确认编辑及唯一历史已提交、采纳保留，不重试/补偿。另一次最终history读取阶段真实撤权，404且不泄漏已加载历史。成员恢复仅隔离下一场景，不是产品自动恢复。repo归档/CSRF/Origin/HEAD/退出仍有效。

停止v2→离线备份→恢复到新路径；关闭治理时基础目录/详情/history/settings全503，隐藏内容没有因关flag暴露。重新启治理后历史、隐藏、revision及采纳保持，foreign_key_check无错；最终SQL为1space/1category/2topics/3replies/1answer/5history。最终新OAuth记录699次产品原生API请求，全部GET（fixture提供者、OAuth交换和网页HTTP不在此计数内），24条ID-only审计，无正文/历史/token/email。原Issue/PR/refs逐项保持。

## 专项边界与故障注入

- 历史每目标50条/每space32MiB、可见置顶5及取消隐藏边界、历史分页/真实total有实测，越界整拒不裁剪。
- 双SQL连接CAS，跨space/跨topic reply/回收repo ID和created_at绑定、announcement作者降级、普通作者/admin权限、分类与repo归档边界。
- 内容+history与隐藏位+采纳删除中途故障整事务回滚；实际内容/history COMMIT后ACK丢失503，独立回读只一份历史。
- 迁移中途ALTER故障列/version/history表及旧行全部回滚；**实际迁移COMMIT后再抛ACK错误**时v2和旧原文已保留，启动报结果未确认，不冒称回滚；必须离线核验后处置。
- 本版本已开v1连接被另一连接显式升级后拒绝业务读取/写入。**旧115e055二进制没有此守卫，不能滚动混跑**；真实库停机备份升级要求不能省略。
- 固定/替换identity、actor/token/grant及repo前后变化、审计失败、最终history授权撤销均保留error-only/不泄漏语义。

## 失败保留、发布与计数

最初三条产品测试缺路由404是真RED，下游断言尚未执行；原日志保留。中间core/expanded/atomic/auth日志是逐步扩展绿灯。初次OAuth10发生在最终constructor COMMIT确认丢失处理及测试加入前，只作pre-freeze探索；最终修正后重新冻结774源码并重跑所有最终链，不拿旧绿灯替代。

84→85只计一个限定业务闭环，不按状态/字段/API计数。无新UI/依赖/scope/worker/产品原生业务写。schema2真实升级必须先停所有旧/新门户连接→一致离线备份及来源/ACL核验→显式启升级flag；关闭治理不是降级，旧备份不包含升级后编辑。新专用库尚未自动纳入managed-backup，运维、非作者及生产签收PENDING。

SQL关系原子不与原生撤权或独立审计跨库原子；终检后窗口/ABA、同源重装相同ID/创建时间识别限制、全局限流/整体deadline/可靠审计和通知仍未解决。分类更名/帖子移动、搜索/订阅/通知/举报/历史恢复/UI、Wiki及其它F域仍缺；不是完整F13或全B。

7个本批隔离实例的Gitea进程和4480/4580/4180监听均核验关闭，没有强停旧服务。归档不含实际env/ini/数据库/密码/session header；文本模式扫描不是普遍秘密证明。默认关闭，仅本地提交，无push/main/部署/启用；学校SSO排除，长期B目标保持active。
