from pathlib import Path
import json
base=Path('.runtime/b-completion/issue-template-management-20261116')
summary=json.loads((base/'summary.json').read_text(encoding='utf-8'))
assert summary['completedBusinessCount']==94 and summary['managementGroups']==10
text='> 2026-11-16最新：[有限Issue模板与选择器配置生命周期](backend-issue-template-management.md)新增1集成限定能力，93→94子项，非94完整包/完整F08/全B。独立默认关闭、原四scope；本人当前write，完整源快照＋候选语义/管理意图revision，专用隔离Git生成单文件正常child，以精确旧head lease一次更新当前默认ref，不放宽auto-PR、不用REST文件SHA冒充分支CAS。Markdown/五类型form/config创建编辑删除、影子配置/fallback、八目录共存与100755保留、保护/并发/实际降权/推送后真实撤权未知均已验。21新专项/369相关/3026服务、类型构建/旧工作台4及八条最终冻结native/OAuth链通过，[回执](evidence/2026-11-16-issue-template-management.md)。817源码/4265旧证据逐字保全；12独立隔离目录、13次web启动含一次失败夹具只读诊断重启，均已关闭。新OAuth10组、31顺序成功＋1并发赢家＋1实际应用后未知，32成功/1未知审计，17536产品原生请求全GET，实际发布仅当前writer Git；失败与审计SHA修复RED保留。ref CAS非权限/Issue/默认分支状态原子事务，派发后不明503不重试回滚，删除留历史非擦除；受限格式/单源/小仓，无新UI/通用Git写/legacy全覆盖，仍需非作者/容量/生产签收。学校SSO排除，仅本地提交，不push/main/部署/真实配置业务库或生产feature批准，长期全B目标active；下方保留历史时点。'
for name in ['docs/backend-b-current-status.md','docs/backend-b-completion-ledger.md','docs/backend-b-remaining-roadmap.md','docs/backend-ac-handoff.md','docs/plans/2026-11-10-b-full-completion.md']:
    p=Path(name); raw=p.read_bytes(); at=raw.index(b'\n')+1
    block=text.replace('(backend-','(../backend-').replace('(evidence/','(../evidence/') if '/plans/' in name else text
    if name.endswith('backend-b-completion-ledger.md'):
        block+='\n\n新增1，93→94；三种格式、三个操作、两个端点、测试及审计修复合计同一有限管理闭环，不拆计。来源证明前置本身仍不追加计数。其它B缺口未转嫁给A/C；不能据本批宣布F08或全B完成。'
    if name.endswith('backend-b-remaining-roadmap.md'):
        block+='\n\n接续仍是实际业务缺口：模板未支持格式/legacy与完整规则、可靠Issue依赖写/子任务/重复、Discussions举报/全站通知、Wiki与其它F域；不得以重复门禁或拒绝接口充业务交付。不可原子条件与生产签收不因本批默认ref CAS解除。'
    if name.endswith('backend-ac-handoff.md'):
        block+='\n\n## 2026-11-16 有限模板/配置管理（待非作者签收）\n\n- **A：**源原文只作为数据；完整source revision→preview→确认的同一change提交。配置展示selectedPath/editedSourceSelected/fallback；明确nonAtomic/historyRetained与删除留历史。409只读重核并重新预览，503未知不自动重试/回滚/换目标。无新管理UI；旧工作台回归不冒称新UI验收。\n- **B：**[契约](backend-issue-template-management.md)与[冻结回执](evidence/2026-11-16-issue-template-management.md)交付单源有界生命周期，不是完整F08；旧auto-PR策略、原四scope和生产批准列表不扩张。service writer seam仅单测，真实发布用nonadmin OAuth Git。\n- **C：**新flag默认false依赖sources/templates，可选绝对Git路径；在真实资源复核filter/GitHTTP/保护、临时目录ACL、预算与未知核对流程。32KiB/源、50源/256KiB、完整树小于1000项和底层Git60秒/输出预算非整体HTTP deadline或生产容量签收。17536次GET是整个多轮验收总量，不是单接口预算；本轮不启用/部署/操作真实库。\n'
    p.write_bytes(raw[:at]+b'\n'+block.encode('utf-8')+b'\n\n'+raw[at:])
p=Path('docs/backend-b-current-status.md'); raw=p.read_bytes()
a='[逐项明确标题正文及多元数据计划](backend-issue-batch-plan.md) | 完整表单规则/配置管理、更多元数据类型/模板管理、'.encode('utf-8')
b='[逐项明确标题正文及多元数据计划](backend-issue-batch-plan.md)、[精确默认ref lease发布的有限模板/配置CRUD](backend-issue-template-management.md) | 完整表单规则/更多元数据类型、legacy及通用模板管理、'.encode('utf-8')
assert raw.count(a)==1
p.write_bytes(raw.replace(a,b))
print('Updated five current-status/handoff ledgers; old evidence unchanged; one limited capability93->94.')
