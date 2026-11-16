# Discussions 分类更名与帖子移动契约（2026-11-16）

在[独立讨论基础](backend-independent-discussions.md)和[作者历史/可逆治理](backend-discussions-governance.md)上补分类组织能力。不是删除重建、原生Issue换名或完整F13；没有新schema/表/依赖/scope/UI/worker/产品原生业务写。学校SSO排除。

## 开关与兼容

`WEB_INDEPENDENT_DISCUSSIONS_ORGANIZATION_ENABLED=false`，必须同时开启基础与治理。值只接受严格布尔字符串；缺省关闭，配置依赖不完整拒绝启动。只在既有schema2上运行，不添加schema3，不隐式升级v1。

关闭organization只使本批两新路由503 `DISCUSSIONS_ORGANIZATION_DISABLED`，既有更名/移动结果、正文历史及治理状态仍按当前数据读取，旧讨论API不受此开关阻断。关闭governance对v2仍**全部讨论业务503 fail closed**；它不是降级或回滚开关。真实v1→v2仍必须停止全部旧/新门户连接并一致备份，再显式允许升级，不能旧二进制滚动混跑。本批不迁移真实库/改真实env/启用生产。

## API

前缀 `/api/portal/v1/repos/:id/discussions`：

| 方法/后缀 | JSON输入 | 成功结果 |
|---|---|---|
| POST `/categories/:categoryId/name` | `{revision,name}` | `{revision,categoryId}` |
| POST `/topics/:topicId/category` | `{revision,categoryId,clearAnswer:boolean}` | `{revision,topicId,categoryId}` |

两个操作均仅当前repo admin。原主题作者、write或read成员没有移动/改名权限；升级为真实admin后才可用。repo归档拒绝全部写。需要登录、CSRF/Origin与当前原生授权；仅POST，不为新路径提供GET/HEAD业务读取或隐式更新。沿用严格v4 UUID、未知字段/query拒绝、64KiB请求和private no-store规则。

### 分类更名

- 只修改原分类的name/name_key，UUID、kind、archive、排序、所有帖子绑定不变。admin可以更名归档分类，不隐式恢复或转换kind。
- 名称trim后1..80 UTF-16 code units、最多320 UTF8 bytes；拒绝空白/控制字符/非法Unicode。沿用创建的大小写不敏感唯一规则，包含归档分类，不增加额外Unicode折叠规则。
- 自己的精确同名422 `DISCUSSIONS_NO_CHANGE`；只变大小写允许。与别的分类重名409 `DISCUSSIONS_CHANGED`，不通过覆盖/合并解决冲突。

### 同仓帖子移动与跨kind

- 原topic行UPDATE到同space已有目标分类，不删除重建，不跨仓复制。目标必须未归档；admin可从归档来源移出。源/目标绑定用当前repo ID/created_at及space检查，不信任前端分类列表或单个UUID。
- admin可以组织hidden/locked/closed主题；移动**不会**取消隐藏、解锁、重开或取消pin。普通入口仍过滤隐藏树，admin仍须明确moderation路径读取隐藏内容。归档repo优先禁止写。
- 同分类422；目标归档409；不存在/跨space/repo ID回收后的旧引用404。所有失败在事务提交前整拒，无revision或关系部分增长。
- `clearAnswer` 必填且严格布尔，不是通用删除指令：
  - 当前有采纳、目标不是question：必须true，移动与清除采纳在**同一SQL事务**；否则409 `DISCUSSIONS_ANSWER_CONFIRMATION_REQUIRED`。
  - 其它情况必须false（包括question→question保留采纳、没有采纳或移入question）；多余true同样409，要求调用者重新核对实际状态。
- 清除的是采纳关系，不删除原回答/子回复/历史；移回question不自动重新采纳。所有kind组合都支持，不以只允许同kind代替完整重分类。
- 原topic ID/作者/createdAt/标题正文/contentVersion、reply ID/parent/作者/原文、既有history及治理位保持。新分类kind规则立即适用：移入announcement后只有read的主题作者不能编辑主题，但仍可回复、编辑自己的回复；移回普通分类后按现有作者规则处理。

## 事务、授权与失败语义

复用每space共享revision `BEGIN IMMEDIATE` CAS，成功仅revision+1；分类元数据变化不增加正文contentVersion/history。精确同名/同分类、冲突、错误清除确认零变化。双连接及同revision HTTP并发只一成功，其它409；不能把一次成功当可自动重放。

继续初始/提交前/返回前原生身份、repo与精确actor/token/grant绑定及最终revision核验。提交后撤权或审计失败、COMMIT确认丢失503 `DISCUSSIONS_WRITE_UNCERTAIN`，只有error，**可能已生效**；先只读核对，不盲目重试、不补偿、不声称回滚。审计仅动作、repo/actor/目标ID、revision、clearAnswer，不含新旧分类名、标题、正文或历史。

移动与采纳清除、名称与唯一键/revision在本地单库原子，但**不与原生撤权或独立审计库形成跨库原子**。原生观察后窗口/ABA、同源重装相同ID/创建时间识别限制仍在。没有可靠审计投递、全局限流/整体deadline或生产容量保证。

## A/C 与剩余范围

- **A：** 提交前读取当前revision和目标分类；保留稳定UUID链接。对离开问答且已有采纳的情形明确告知“取消采纳，不删除回复”，取得用户确认后才发送true；不能自动true重试409。目标kind改变后的按钮/权限必须按当前分类重算。503未知不能展示“已回滚”。当前只交付后端，UI/非作者验收待完成。
- **C：** 复用schema2及专用SQLite、WAL/离线备份规则，无新库或迁移。停止全部连接后备份→新路径恢复→核验origin/version/FK及业务链；不能复制仍写入中的单主文件。organization关flag保留数据不是回滚。现有managed-backup仍未自动整合专用库，生产ACL/多写者/容量/停机和备份签收PENDING。
- 验证以[回执](evidence/2026-11-16-discussions-organization.md)及[计划](plans/2026-11-16-discussions-organization.md)为准；仅本地提交，不push/main/部署/启用。
- 仍缺分类kind原地变更、跨仓/批量移动、搜索/标签/订阅/可靠通知/举报、历史恢复、UI与运维整合；Wiki及其它F01–F27缺口仍保留，不代表完整F13或全B。
