from pathlib import Path
import json
base=Path('.runtime/b-completion/discussions-reports-20261116')
summary=json.loads((base/'summary.json').read_text(encoding='utf-8'))
assert summary['completedBusinessCount']==95 and summary['reportsGroups']==11
text='> 2026-11-16最新：[Discussions私有举报与处理](backend-discussions-reports.md)新增1集成限定能力，94→95子项，非95完整包/完整F13/全B。当前read成员举报可见topic/根/二层回复，本人查询与当前admin明确私有队列分离；状态处理/结案/重开、私有备注/事件历史、真实列表与事件分页、隐藏树/跨actor隔离已验。schema5同库两表、共享revision CAS；既有1–4须全停写一致备份＋显式升级，关flag保留举报和旧订阅通知记录。66新专项/565相关/3092全服务、类型构建/工作台4、九条最终冻结真实OAuth链通过，[回执](evidence/2026-11-16-discussions-reports.md)。824源码/4367旧证据逐字保全，12独立隔离原生启动均结束；新OAuth11组含实际并发/撤权、提交后未知、私有终读降级、4→5离线迁移、v5通知retention/新路径恢复/关flag兼容；失败harness与原始日志保留。不自动治理目标或广播举报，不改正文/history/采纳/标签/订阅/通知；ID/status-only审计。默认关闭依赖governance，原四scope，无新UI/产品原生REST写。容量上限/服务夹具不是生产签收，SQL非原生权限/审计跨库原子，未知503不重试回滚；私有数据保留/擦除/完整通知及其它B缺口仍待。学校SSO排除，仅本地提交，不push/main/部署/真实配置业务库或生产feature批准，长期全B目标active；下方保留历史时点。'
for name in ['docs/backend-b-current-status.md','docs/backend-b-completion-ledger.md','docs/backend-b-remaining-roadmap.md','docs/backend-ac-handoff.md','docs/plans/2026-11-10-b-full-completion.md']:
    p=Path(name);raw=p.read_bytes();at=raw.index(b'\n')+1
    block=text.replace('(backend-','(../backend-').replace('(evidence/','(../evidence/') if '/plans/' in name else text
    if name.endswith('backend-b-completion-ledger.md'): block+='\n\n新增1，94→95；提交/本人读取/私有处理/事件历史/迁移/保留恢复合为同一限定工作流，不按端点、表或测试拆计。无新前端，不得声称完整F13或全B完成。'
    if name.endswith('backend-b-remaining-roadmap.md'): block+='\n\n当前真实业务缺口仍含Wiki历史正文/恢复/安全更名、完整模板/规则与可靠Issue依赖/子任务/重复、Discussions全站及跨通道通知/跨仓组织、其它F域及UI；通知本人清理/受保护离线保留/讨论库managed备份和本次私有举报已不再列为完全未实现，但真实资源/私有数据生命周期/非作者和生产签收仍待。'
    if name.endswith('backend-ac-handoff.md'): block+='\n\n## 2026-11-16 私有举报处理（待非作者签收）\n\n- **A：**[契约](backend-discussions-reports.md)。本人入口只展示本人提交/状态，不把admin权限当本人读取旁路；明确私有moderation入口才显示reporter与note/events。所有原文仅数据，目标隐藏后不回放正文。不广播被举报人，不把举报按钮当自动治理；无新UI交付。409重新读取，503未知禁止自动重试/回滚。\n- **B：**[冻结回执](evidence/2026-11-16-discussions-reports.md)，当前原生read/admin、精确四scope、共享revision与终检；实际HTTP提交/处理/分页/降权/未知和SQL原子故障均验，未扩张生产批准列表。\n- **C：**reportflag默认false依赖governance。现有1–4全停写/一致备份/显式升级5，禁旧二进制混跑；v5关flag保全举报并继续记录旧通知。retention generation覆盖私有两表，通知export不是举报备份。managed全库服务恢复测试与真实隔离门户离线新路径恢复分开，不冒称生产整站灾备。核对ACL/私有备份密钥、100active/10000retained/50events/32MiB限额和人工达限处理，私有擦除/归档尚缺，不承诺无限重开。\n'
    p.write_bytes(raw[:at]+b'\n'+block.encode('utf-8')+b'\n\n'+raw[at:])
p=Path('docs/backend-b-current-status.md');raw=p.read_bytes()
a='[本人订阅/同事务持久站内通知](backend-discussions-notifications.md) | Wiki历史正文/恢复/安全更名等；Discussions举报/全站及跨通道可靠通知、跨仓索引/批量移动、保留/导出/配额恢复管理、UI/备份整合及非作者/生产仍缺'.encode('utf-8')
b='[本人订阅/同事务持久站内通知](backend-discussions-notifications.md)；[本人通知清理](backend-discussions-notification-cleanup.md)；[受保护离线通知保留/导出/恢复候选及讨论库managed备份](backend-discussions-notification-retention.md)；[私有举报/本人查询/admin处理历史](backend-discussions-reports.md) | Wiki历史正文/恢复/安全更名等；Discussions全站及跨通道可靠通知、跨仓索引/批量移动、私有举报保留/擦除与配额恢复管理、UI及真实资源/整站灾备/非作者/生产仍缺'.encode('utf-8')
assert raw.count(a)==1;p.write_bytes(raw.replace(a,b))
p=Path('docs/backend-discussions-notification-retention.md');raw=p.read_bytes();at=raw.index(b'\n')+1
note='> 2026-11-16 schema5兼容更新：[私有举报工作流](backend-discussions-reports.md)新增两表后，本工具接受精确schema4十一表或schema5十三表；完整generation覆盖report/detail和私有事件/note，通知候选不得改变两表，export不含举报。讨论库managed全库备份/新路径恢复覆盖5且不主动迁移。新66专项含篡改/伪造receipt与v5备份恢复，真实OAuth停写retention/重启见[回执](evidence/2026-11-16-discussions-reports.md)。下文十一表/schema1–4为原始交付时点，不是当前排除v5；生产/ACL/非作者仍待。'
p.write_bytes(raw[:at]+b'\n'+note.encode('utf-8')+b'\n\n'+raw[at:])
p=Path('docs/backend-discussions-reports.md');raw=p.read_bytes();at=raw.index(b'\n')+1
p.write_bytes(raw[:at]+'\n冻结源码与失败保全见[本批回执](evidence/2026-11-16-discussions-reports.md)。本批仅1个集成限定能力，94→95子项；非95完整包或全B。\n\n'.encode('utf-8')+raw[at:])
print('Updated five ledgers, current F13 row and schema5 retention compatibility; historical evidence unchanged.')
