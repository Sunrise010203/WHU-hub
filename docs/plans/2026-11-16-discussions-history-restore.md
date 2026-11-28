# Independent Discussions history restoration Implementation Plan

> 基线48ed595，累计87限定子项。沿用户持续授权直接开发，brainstorming → writing-plans → executing-plans自审执行，不委派、不重复审批；只本地提交，不push/main/部署/启用、不操作真实env/库，学校SSO排除。

**Goal:** topic/reply作者明确选定旧正文版本，恢复为新的当前版本，并在同事务保留被替换的当前正文。

**Architecture:** 复用schema2和现有编辑事务、历史容量、共享space revision CAS与原生身份/权限终检；无新表/迁移/依赖/scope/UI/通知。独立默认false恢复flag依赖governance，不依赖organization/search。

## 设计与自审

- 选择“旧版本原文作为一次新编辑”，不回拨contentVersion、不改删历史、不接受客户端重传正文，避免历史丢失和伪恢复。直接覆盖旧历史或管理员冒充编辑均拒绝；完整历史恢复产品/UI仍待A/C。
- POST `/topics/:topicId/history/restore`、`/topics/:topicId/replies/:replyId/history/restore`，仅`{revision,version}`；version为正安全整数，必须是精确space/topic/kind/target的已保存历史，当前/未来/其它目标版本404。成功沿用ID-only write result，审计仅ID/revision/action/所选version。
- 只有当前目标作者有权恢复，admin仅能读他人历史不能代恢复。先检查当前可见和可写条件/作者，再查询历史，避免越权版本存在性泄漏；announcement主题作者需当前write/admin。reply按reply作者，不按topic作者。
- 隐藏topic/reply/父reply树404；锁定/关闭/归档分类或仓库拒写，admin无绕过。必须显式解除状态后再恢复，恢复不改变分类/作者/时间/ID/置顶/锁闭/隐藏/回复树/采纳。
- 完整title/body恢复，CRLF/Unicode原字节保留；相同当前内容422/no-change。版本继续递增且原历史不变，可再恢复恢复前正文；历史50/目标及32MiB/space含边界沿编辑规则，超限整回滚。无清理旧历史绕容量。
- 单SQL事务不等于原生授权/审计跨库原子。派发前token/grant/actor/repo变化不写，提交后撤权/审计失败503未知，无正文/结果泄漏，不补偿、不重试。旧二进制/schema2停机升级限制不变。

## Task1 RED和最小实现

1. 新`server/discussions-history-restore.test.ts`先证明两条缺路由404。
2. 在既有`server/discussions-governance.ts`编辑路径选取精确历史原文，共享现有作者/容量/历史保存规则，不另增转发模块；改`server/independent-discussions.ts`严格解析/事务分派，改`server/independent-discussion-routes.ts`flag/两POST/ID-only审计，改`.env.example`默认false。
3. 扩展HTTP/store/auth：作者/他人/admin/公告/所有只读隐藏状态、严格输入/CSRF/Origin/maintenance、双连接CAS/失败回滚/丢失COMMIT ACK、50历史和32MiB边界、前后身份绑定与审计、搜索立即体现恢复但不搜索history。

## Task2 真实验证与冻结回归

1. 新`scripts/verify-discussions-history-restore-portal.ts`接`--discussions-history-restore-portal`：原四scope真实OAuth，原生Issue/PR关闭时read作者HTTP创建/edit/restore及采纳父子树保留，admin拒绝，隐藏/锁闭/归档拒绝，恢复前版本仍可恢复，真实撤权前/后提交封套、离线备份/新路径恢复/关flag保留读取，原Issue/PR/refs不变及产品原生API全GET。
2. 先探索后冻结源码，串行新增专项、相关/全服务、tsc/build/工作台4、原生4及新OAuth/旧search/organization/governance/基础/batch-plan/fields/Wiki；有源码修正必须重新冻结并重跑全部最终链。

## Task3 归档与移交

保护旧证据及根browser原字节，归档RED/原日志/报告/源码指纹/SHA/文本秘密模式扫描/索引原字节/文档链接核验及自有实例清理。全部闭环才87→88一个限定子项，四台账/F13/A-C清单同步；标签/订阅/可靠通知/举报/跨仓索引/UI/运维和Wiki其它F域、非作者/生产保留PENDING，全B active。


## 执行结果

Task1–3本地作者闭环完成，冻结源码`a0d70426402d8b9fbba72403f1f69fadd3e547aa`。62专项/726相关/2736全服务、tsc/build/工作台4、原生4/新OAuth8及旧search8/organization9/governance10/基础8/batch-plan9/fields9/Wiki7均通过，788源码/3728旧证据逐字保全。[回执](../evidence/2026-11-16-discussions-history-restore.md)区分原始RED、harness误派与自有fixture停止、正确pre-freeze探索和最终冻结回归。极限容量/ACK/身份替换是专项夹具，真实OAuth只陈述实际HTTP行为。旧历史保全，恢复前正文可再恢复，治理和采纳不默默重建；仅本地提交不push/main/部署/启用。累计87→88一个限定子项，非完整F13/全B，非作者/生产PENDING。
