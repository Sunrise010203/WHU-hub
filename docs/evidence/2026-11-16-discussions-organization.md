# Discussions分类更名与帖子移动验证回执（2026-11-16）

- 基线953491f，计划11c917e；最终受测源码 **b068799a4df6786f6eaf1b81165781a8032117fe**，后续仅文档/归档变更。
- [契约](../backend-discussions-organization.md) / [计划](../plans/2026-11-16-discussions-organization.md) / [摘要](discussions-organization-20261116/summary.json) / [真实运行映射](discussions-organization-20261116/runs.json) / [SHA256](discussions-organization-20261116/SHA256SUMS)。
- 冻结后57新增、619/619相关、2629/2629全服务（含旧基础47、治理42）、tsc/build/旧工作台4/4全过。779源码/3612历史证据逐字保全，根browser报告恢复；不是全站浏览器/非作者验收。
- 同一源码串行原生4、新真实OAuth9、旧治理10/基础8/逐项batch-plan9/Projects字段9/Unicode Wiki7均completed=true。OAuth期间未重建dist，首次探索不算最终冻结验收。

## 真实业务与撤权

原四scope双身份OAuth，新私仓关闭原生Issue/PR单元后实际read作者经HTTP创建schema2主题/顶层和二层回复/采纳及精确Unicode CRLF正文历史；当前admin更名分类，UUID/kind/archive/顺序/帖子绑定不变，reader403、同名422、冲突409。归档原分类仍可admin更名，并从归档来源移动至有效问答分类，原topic/reply/采纳/历史/版本逐字段保持。

移动到普通讨论时已有采纳，clearAnswer=false明确409且整份详情/revision不变；true移动并清除关系，但原回答和子树仍在。移回question不自动重采纳，多余true拒绝。重新采纳后将pinned/hidden/locked/closed主题移动到announcement，四治理状态完整保持，普通读取仍404；明确admin详情仍含原树。显式解除隐藏/锁闭后，当前read主题作者编辑公告403，但改自己的reply成功；移回question后作者正文编辑恢复。

归档目标拒绝、同分类422、旧revision409；同revision并发更名仅一200、一409。fixture实际将成员晋升admin，独立原生读取确认admin=true后允许移动；在SQL提交后第三次repo检查之前真实撤权，实际原生GET404，门户503 DISCUSSIONS_WRITE_UNCERTAIN且只有error。owner独立回读已移动到目标分类、revision+1、原历史完整且不重复，没有重试/补偿。另一次最终详情读取阶段真实撤权，404且不泄漏已加载私有正文。fixture恢复read仅隔离后续场景。

repo归档/CSRF/Origin/正常详情HEAD/退出守卫实测。停止全部本测试门户连接→离线备份→新专用路径恢复，关闭organization后两新路由503但改名/移动/历史和旧API读取保持；隐藏主题即使已移动仍不可从普通入口读，明确admin可核对。重新开启后原值不变、schema仍2且FK无错。原3Issue/1PR/全部refs逐项保持，未改原生业务内容。

最终新OAuth产品原生API请求711次，全GET（fixture提供者/OAuth交换/网页HTTP不在此计数内），33条ID-only审计，无新旧分类名/标题/正文/历史/token/email；SQL为1space/4categories/2topics/2replies/0answers/3history。

## 专项、失败保全与范围

- 所有九种源/目标kind组合、同kind采纳保留、跨kind精确确认和移回不自动采纳；归档/隐藏/锁闭/pin、announcement作者即时权限，跨space/回收ID、schema1拒绝、容量/非法输入。
- 双连接revision CAS；名称+唯一键更新后故障回滚，移动后答案删除故障回滚；实际移动COMMIT后ACK丢失返回未知，关系与revision仅提交一次。名称/分类变化零正文version/history增长。
- 两新动作各覆盖提交前/后token、grant、actor、identity替换、admin和repo绑定变化、审计失败。提交前拒绝零写，提交后503无正文/元数据泄漏，独立回读正确。
- 最初2条缺路由404是真RED，下游未执行。首次扩展56/57因Fastify inject未知HEAD路由带404 JSON而测试错误期望空串；修正后56/57因无Origin/CSRF匿名POST先403而非401；只修精确既有守卫预期，未改产品权限或放宽业务断言。两原日志保留。提交前检查的新测试EOF多空行已清理，随后冻结全部源码完整重跑。

85→86仅一个限定闭环，不按动作/API计数。复用schema2无新迁移/库/依赖/scope/UI/worker/产品原生写；学校SSO排除。本地SQL原子不与原生撤权/独立审计跨库原子，终检后窗口/ABA及同源重装ID/创建时间限制仍在；无可靠审计/通知、全局限流或整体deadline/生产容量保证。

真实v1→v2仍须停全部旧/新门户→一致备份→显式升级，不能旧二进制滚动混跑，关治理v2全部业务503。organization关flag只关闭新动作、不回滚重分类。managed-backup整合/ACL/多实例/容量与非作者/生产签收PENDING，未迁移真实库或改真实env。

8个本批隔离实例Gitea与4480/4580/4180监听均核验关闭，未强停旧服务。归档无实际env/ini/数据库/密码/session header；文本模式扫描不是普遍秘密证明。仅本地提交不push/main/部署/启用。搜索/标签/订阅/可靠通知/举报/历史恢复、跨仓/批量移动/分类kind原地变更、UI、Wiki及其它F域仍缺，非完整F13或全B；长期B目标active。
