from pathlib import Path
import json

r = Path.cwd()
out = r / 'docs/evidence/discussions-notification-cleanup-20261116'
s = json.loads((out / 'summary.json').read_text(encoding='utf8'))
assert s['services'] == 2930 and s['capabilityCount'] == 91 and len(s['realRuns']) == 12
commit = s['testedSourceCommit']

def prepend_after_title(name, text):
    p = r / name
    raw = p.read_bytes()
    content = raw.decode('utf-8-sig')
    assert '## 2026-11-16 Discussions 本人显式通知清理' not in content
    first, rest = content.split('\n', 1)
    newline = '\r\n' if b'\r\n' in raw else '\n'
    value = first.rstrip('\r') + '\n\n' + text.rstrip() + '\n' + rest.replace('\r\n', '\n')
    p.write_bytes(value.replace('\n', newline).encode('utf8'))

latest = '> 2026-11-16最新：[Discussions本人显式通知清理](backend-discussions-notification-cleanup.md)新增1限定闭环，90→91子项，非91完整包/完整F13/全B。当前read一次明确选择1–100个本人可见通知ID，整批预验、同SQL事务DELETE与共享revision CAS仅+1；任一隐藏topic/reply/父树、他人、别仓或不存在则整批404，admin不能代删。已读/未读均须明确选择，不自动淘汰、不删正文/history/订阅或共享事件其他收件人副本；不可撤销，重复/并发需重新只读核对，提交后未知503不盲重试。29新专项、920相关/2930服务、类型构建/工作台4及十二条冻结native/OAuth链通过，[回执](evidence/2026-11-16-discussions-notification-cleanup.md)。799冻结源码/3937旧证据保全；exact100选择/100000满额清理后继续投递由service fixture验证，新真实OAuth13组含七次真实撤权（清理新增两次）、实际HTTP并发409及离线新路径恢复/关flag保留删除结果，产品原生1496次全GET、64条ID-only审计、无页面错误。复用schema4/原默认关闭flag，无新迁移/依赖/scope/UI。只是本人可见记录的部分配额恢复；隐藏/失权/离校收件人管理、自动保留/导出/运维全量恢复、跨仓检索/举报/全站跨通道通知/UI/备份整合、Wiki及其它F域与非作者/生产仍缺，容量运维门禁不解除。学校SSO排除，仅本地提交不push/main/部署/启用/真实库操作，全B目标active；下方保留历史时点。'
for name in ['docs/backend-b-current-status.md', 'docs/backend-b-completion-ledger.md', 'docs/backend-b-remaining-roadmap.md']:
    prepend_after_title(name, latest)
prepend_after_title('docs/plans/2026-11-10-b-full-completion.md', latest.replace('(backend-', '(../backend-').replace('(evidence/', '(../evidence/'))

handoff = '''## 2026-11-16 Discussions 本人显式通知清理（待非作者签收）

- **A：** [契约](backend-discussions-notification-cleanup.md)新增POST `notifications/delete`，仅 `{revision,notificationIds}`，1–100个明确不同UUID。本人read可选已读/未读，全部当前可见才删除；任一隐藏树/他人/别仓/不存在整批404，admin不能代删。不自动淘汰，删除副本不可撤销，不删正文/history/订阅/其他收件人副本。需要用户明确选择确认、成功后刷新分页/计数；409重新读，503未知先由本人重新获权核对，不自动重试/补偿。无新UI或非作者签收结论。
- **C：** schema4/原notifications默认false flag复用，无新迁移/表/依赖/scope。已有1/2/3升级仍须全停机一致备份和显式升级；关API flag不停止已有订阅事件投递，却会关清理API。本人清理N行释放N保留行，100000满额仍对需新增消息的整笔业务413拒绝。只支持本人可见记录，hidden/失权/离校收件人、导出/自动保留/全量配额恢复及managed-backup自动覆盖仍缺，**不解除生产启用容量门禁**。恢复清理前旧备份可重现旧通知，不是去重保证。无原生授权/SQL/审计跨库原子、持久HTTP幂等/全局限流/deadline。
- **证据：** [回执](evidence/2026-11-16-discussions-notification-cleanup.md)：29新专项/920相关/2930全服务、类型构建/工作台4与十二条冻结native/OAuth链通过；新真实OAuth13组（原通知9+清理4），1496次产品原生全GET、64条ID-only审计、七次真实撤权（清理新增两次）、新路径恢复和关flag保留删除。exact100/100000容量、SQL失败/COMMIT ACK/双连接由service fixture验证，非OAuth/生产负载。799冻结源码/3937旧证据保全，90→91一个限定子项；非完整F13/全B/非作者或生产签收。未push/main/部署/启用或操作真实库。
'''
prepend_after_title('docs/backend-ac-handoff.md', handoff)
prepend_after_title('docs/backend-discussions-notifications.md', '> 2026-11-16后续：[本人显式通知清理扩展](backend-discussions-notification-cleanup.md)新增独立POST，明确选择1–100条本人当前可见通知后事务删除，admin不能代删；无自动保留/运维全量恢复。下文“四入口/无删除”是本页原始90子项验收范围，当前扩展以新契约和[回执](evidence/2026-11-16-discussions-notification-cleanup.md)为准，生产容量门禁仍保留。')

for name, replacement in [
    ('docs/backend-b-remaining-roadmap.md', '| F13 知识讨论 | Wiki历史正文/恢复/安全更名；独立讨论基础/治理/组织/搜索/作者恢复/标签/订阅持久通知及[本人显式通知清理](backend-discussions-notification-cleanup.md)已有后端，仍需举报/跨仓索引/批量移动/全站与跨通道可靠通知/UI | schema4旧库升级须全停机一致备份和显式许可；本人清理仅部分配额恢复，隐藏/失权/离校收件人、自动保留/导出/运维全量恢复、备份整合/非作者/生产仍待，满额整拒原业务的生产门禁不解除 |'),
    ('docs/plans/2026-11-10-b-full-completion.md', '| F13 | 受限Wiki；独立讨论基础/治理/组织/搜索/作者恢复/标签/订阅持久通知及[本人显式通知清理](../backend-discussions-notification-cleanup.md) | Wiki历史正文/恢复/安全更名；举报/跨仓索引/批量移动/全站跨通道可靠通知；隐藏或不可访问收件人的保留/导出/运维全量配额恢复、UI/备份整合 | IN_PROGRESS：默认关闭；本人清理仅部分容量恢复，不解除生产门禁；SQL非原生授权/审计跨库原子，非作者/生产PENDING |')]:
    p = r / name
    raw = p.read_bytes()
    newline = '\r\n' if b'\r\n' in raw else '\n'
    text = raw.decode('utf-8-sig').replace('\r\n', '\n')
    lines = text.splitlines()
    assert sum(line.startswith('| F13 ') or line.startswith('| F13 |') for line in lines) == 1
    p.write_bytes(('\n'.join(replacement if line.startswith('| F13 ') else line for line in lines) + '\n').replace('\n', newline).encode('utf8'))

plan = r / 'docs/plans/2026-11-16-discussions-notification-cleanup.md'
with plan.open('a', encoding='utf8', newline='') as f:
    f.write('\n## Execution result\n\nFrozen `' + commit + '`:29 new/920 related/2930 services,types/build/workbench4 and all12 native/OAuth chains passed;799 frozen sources/3937 historical evidence bytes retained. [Receipt](../evidence/2026-11-16-discussions-notification-cleanup.md). New OAuth13 groups includes7 actual revocations (2 cleanup),1496 native product GETs/zero writes,64 ID-only audits,no page errors,offline new-path restore/flag-off preserved deletion. Capacity100000/recovery and100-selection/SQL fault/ACK/two-connection boundaries are service fixtures,not production load/OAuth claims. Original RED/type/fixture failures preserved. Count90→91 ONE limited capability,not fullF13/B. Only personal visible-row quota recovery;administrative retention/export/hidden or inaccessible recipient recovery/UI/managed backups/non-author/production and all remaining F-domain gaps stay pending. Local commits only,no push/main/deployment/enablement/real database operations;school SSO excluded;goal active.\n')

receipt = f'''# Discussions 本人显式通知清理验收回执（2026-11-16）

## 结论与边界

- 基线 `62594ba`，计划 `635bad1`；最终冻结受测源码 `{commit}`，新增29专项/920相关/2930服务、TypeScript/构建与工作台4全部通过。累计 **90→91 个限定后端子项**，不是91完整包、完整F13、全B或非作者/生产签收。
- [契约](../backend-discussions-notification-cleanup.md) / [计划](../plans/2026-11-16-discussions-notification-cleanup.md) / [原始归档](discussions-notification-cleanup-20261116/README.md)。所有最终验收从冻结源码重新执行，探索不代替最终绿灯；799份冻结源码与3937份旧证据逐字节保全。
- 十二条冻结链全部通过：原生4、新清理OAuth13、旧通知9、标签9、恢复8、搜索8、组织9、治理10、基础8、batch-plan9、fields9、Wiki7。见 [runs](discussions-notification-cleanup-20261116/runs.json) 和 [摘要](discussions-notification-cleanup-20261116/summary.json)。工作台是既有页面回归，无新通知 UI。

## 已验证的业务与安全

1. 当前read本人明确选择1–100个不同UUID；整批验证所有当前可见行才删除，shared revision仅+1。未读也必须明确选择，没有自动淘汰。其他收件人的同事件ID副本/原文/历史/订阅保持，旧事件不回填。删除不可撤销。
2. 他人/别仓/不存在/隐藏topic、reply或父树任一失败，整批404无部分删除；admin无旁路。严格输入与Origin/CSRF、会话退出、maintenance、仓库归档/no-store/Vary-Cookie均验证。
3. exact100真实通知分页选择；100000满额SQL fixture中原业务413回滚，清理本人2行后新事件可向两收件人事务投递并回满100000，其他记录不淘汰。第二次DELETE失败与revision失败整回滚，真实COMMIT后丢ACK报告未知而实际删除保留。两SQLite连接共享CAS；停机备份恢复/flag关闭不复活删除、仍保留其它副本并记录后续事件。
4. 新真实OAuth13组包含原通知9组及清理4组：实际read/unread两行清理、真实admin隐藏与混合集合拒绝、清理提交前/后真实撤权、实际HTTP新事件竞争409、停机备份/新路径恢复/flag关闭持久删除。七次实际原生撤权中清理新增两次；提交后未知由本人恢复授权核对，不让admin代看私人状态。产品原生API **1496次，全GET**；64条ID-only审计，页面错误为空，原生Issue/PR/refs保全。
5. 完整旧链单独执行；schema4无新迁移/表/flag/依赖/scope。全程仅隔离实例，不停止旧服务、不强停其它进程；实例关闭与端口核验见[清理记录](discussions-notification-cleanup-20261116/cleanup.json)。

## 原始失败保留

- RED：旧store动作400和缺失路由404；初版TypeScript因对`input.action`的predicate不能缩窄整个union失败，改用现有显式discriminant分支。
- 新夹具初版在100回复之后再加第101条触发原有上限，并遗漏原生仓库created_at；改为后续topic-edit通知、补齐真实仓库绑定，未放宽产品限制。
- 匿名/退出后POST初版期望401，实际既有CSRF门禁先拒绝403；保留403并单独断言退出后GET401。完整失败日志随归档保留，没有把失败改写为成功。

## 不能据此宣称完成

本人可见通知删除只是**部分容量恢复**。隐藏、失权或离校收件人记录仍不能代删；自动保留/导出/运维全量配额恢复未交付，不解除满额阻塞原业务的生产门禁。无撤销/持久HTTP幂等/跨库原子授权或审计/全局限流/deadline/生产负载保证。关flag仍投递但不能清理；恢复清理前旧备份可恢复旧记录。

举报、跨仓索引/高级组织、全站与跨通道可靠通知、UI/managed-backup自动整合、Wiki与其余F域、非作者与生产签收继续待办。学校SSO排除；仅本地提交，未push/main/部署/生产启用/操作真实库，全B目标active。

## 证据完整性

原始日志/JSON及[SHA256SUMS](discussions-notification-cleanup-20261116/SHA256SUMS)保留；旧证据和浏览器报告原字节复核、归档Git索引原字节与文档链接校验。无真实env/ini/数据库/密码/session header归档；文本秘密模式扫描通过不是普遍秘密安全保证。
'''
(r / 'docs/evidence/2026-11-16-discussions-notification-cleanup.md').write_text(receipt, encoding='utf8')
print('Updated contract cross-reference, four ledgers, F13 matrices, plan and evidence receipt')
