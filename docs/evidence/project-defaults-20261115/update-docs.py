from pathlib import Path
import json
root=Path.cwd();out=root/'docs/evidence/project-defaults-20261115';v=json.loads((out/'summary.json').read_text(encoding='utf-8'));assert v['capabilityCount']==77 and v['services']==2151 and len(v['realOAuthRuns'])==8
note='> 2026-11-15最新：[Projects有类型默认值与显式初始化](backend-project-defaults.md)新增1限定能力，累计77子项（非77完整包/默认值自动化/必填/F09/全B）。独立默认关闭依赖fields+membership；七可写类型稳定默认配置、null清配置、显式单个真实成员只补缺失值，保留既有0/文本/集合，读取/原生加入/移回不自动写库。活动默认引用生命周期先验、完整候选公式/256KiB预算及SQL CAS、写后完整授权终检；关闭不丢配置/实际值，无新库/scope/原生写/UI。37新专项、2151服务/747 Projects与列专项、类型构建、冻结真实OAuth7及旧formulas6/fields9/multi9/iterations9/recurring6/membership7/saved7和工作台4通过，[回执](evidence/2026-11-15-project-defaults.md)保留fixture/容量失败与中断重跑。723源码/2933历史证据逐字保全。自动新成员初始化/可靠事件/批量、必填、燃尽/自动分配/通用自动化、跨Project规划/依赖/路线图配置、真实无列验收/管理写及其它F域仍缺；非原子/无整体deadline/生产容量承诺，新写完整前后读取仍需C签收。仅本地提交，不push/合main/部署/启用，学校SSO排除，非作者/生产PENDING，全B保持active，下方保留历史时点。'
for name in ['backend-b-current-status.md','backend-b-completion-ledger.md','backend-b-remaining-roadmap.md','plans/2026-11-10-b-full-completion.md']:
 p=root/'docs'/name;s=p.read_text(encoding='utf-8');a,b=s.split('\n',1);extra='\n\n新增1，76→77；配置与初始化合计一个限定能力，不按七类型、端点或测试拆计。自动化初始化和必填仍未交付，不据本批宣布完整F09或全B结项。学校SSO排除。' if 'ledger' in name else '';scoped=note.replace('(backend-project-defaults.md)','(../backend-project-defaults.md)').replace('(evidence/2026-11-15-project-defaults.md)','(../evidence/2026-11-15-project-defaults.md)') if name.startswith('plans/') else note;p.write_text(a+'\n\n'+scoped+extra+'\n'+b,encoding='utf-8')
p=root/'docs/backend-ac-handoff.md';s=p.read_text(encoding='utf-8');a,b=s.split('\n',1);section='''
## 2026-11-15 有类型默认值与显式初始化（待非作者签收）

- **A：** [契约](backend-project-defaults.md)；defaultValue配置和实际卡片值分开，不展示读时fallback冒充实际值。两个新POST严格CAS，默认配置null删除、初始化只补缺失、既有0不可覆盖；GET/原生加入/移回不自动初始化。PR用Issue alias，清空不自动补回，未知409必须先只读核对，不能自动重发。无新UI，工作台4不能代签。
- **C：** WEB_PROJECTS_DEFAULTS_ENABLED默认false依赖fields+membership，沿原字段SQLite/WAL/备份与scope。两新写均完整前后读取/候选预算，整链观测34209个原生请求包含登录和大量权限复核，不是单次预算；118固定GET只是一次22成员基础读另授权，不能当新写总开销。请求放大/延迟/并发/限流/取消/deadline/恢复需独立签收；无worker/新scope/库/原生写，新JSON属性不保证旧二进制降级。
- **B：** [回执](evidence/2026-11-15-project-defaults.md)；真实SQL提交后撤writer时两个新入口均未知409，实际结果保留只读核对、不重试。自动新成员/批量/必填/燃尽/通用自动化和其它F域继续，不代签非作者/生产，不把业务差距转交A/C。

''';p.write_text(a+'\n'+section+note+'\n'+b,encoding='utf-8')
for name in ['backend-project-custom-fields.md','backend-project-saved-views.md','backend-project-membership.md']:
 p=root/'docs'/name;s=p.read_text(encoding='utf-8');a,b=s.split('\n',1);p.write_text(a+'\n\n> 2026-11-15后续：[默认值配置与显式初始化](backend-project-defaults.md)已联通字段schema/实际卡片值/实时公式和保存查询；读/原生加入/移回不隐式初始化，学校SSO排除、仅本地提交。自动化初始化/必填仍缺，以下保持历史验收时点。\n'+b,encoding='utf-8')
p=root/'docs/backend-project-defaults.md';p.write_text(p.read_text(encoding='utf-8')+'\n## 本批作者验证\n\n37专项、2151全服务、747 Projects与列、类型/构建及旧工作台4通过；新真实四scope OAuth7组、旧七链通过。[回执](evidence/2026-11-15-project-defaults.md)保留全部失败和原始记录。累计仅76→77一个限定能力。A/C非作者、新UI及生产仍PENDING。\n',encoding='utf-8')
receipt=f'''# Projects默认值配置与显式初始化作者验收回执

2026-11-15，基线be939e8，计划f0da145，冻结受测源码`{v['testedSourceCommit']}`，分支codex/b-project-defaults-20261115。[契约](../backend-project-defaults.md)、[计划](../plans/2026-11-15-project-defaults.md)、[机器摘要](project-defaults-20261115/summary.json)。仅本地提交，无push/合main/部署/启用，不改实际.env、业务库、旧服务或运行模型/用户代码。

## 业务与计数

七种可写字段的有类型默认配置与单个当前真实成员显式缺失值初始化：实际持久化、保留既有值、只读无fallback/无隐式写；生命周期、完整成员候选公式/预算、SQL CAS、当前原生权限及提交后终检。真实Issue及PR Issue alias已验证；初始化后的公式结果不持久化。配置变化不追溯，空值需显式再次初始化；无缺失的成功请求仍revision加1，不是幂等重放。

新增1限定能力，76→77，不按类型/接口/用例拆数；**自动加入/移回初始化、可靠事件、批量及必填未交付**，不是完整F09/全B。学校SSO排除，F01–F27全部其它差距保留。

## 测试及保留失败

| 记录 | 实际结果/说明 |
| --- | --- |
| [初始红](project-defaults-20261115/red.log) | 35全红，缺路由 |
| [首次尝试](project-defaults-20261115/first.log) | 仍35全红；编辑脚本Python本机locale解码失败，改用明确UTF8执行，不冒称产品实现已生效 |
| [首版](project-defaults-20261115/green.log) | 26/35；8处fixture误把cell结果当schema取fields，另1公式常量fixture错误期待没有派生值；修测试oracle，不放宽产品 |
| [纠正fixture](project-defaults-20261115/green-corrected.log) | 35/35 |
| [扩展](project-defaults-20261115/expanded.log)、[容量调试](project-defaults-20261115/budget-debug.log) | 36/37及0/1，合法最大title仍247961字节，未超预算；加第二个合法共享label真正接近容量，不放宽256KiB |
| [最终专项](project-defaults-20261115/green-final.log) | 37/37，默认配置和初始化超限均不增长SQL revision；另含两个入口提交后revoke/unit/logout各3种未知回执 |
| [全服务](project-defaults-20261115/service.log) | 2151/2151 |
| [Projects与列](project-defaults-20261115/projects.log) | 747/747 |
| [类型](project-defaults-20261115/types-final.log)、[构建](project-defaults-20261115/build.log) | PASS |
| [旧工作台](project-defaults-20261115/browser.log) | 4/4，不是新UI验收；root旧报告原字节恢复 |

一次Projects命令误与service短暂重叠，发现后中断；[部分日志](project-defaults-20261115/projects-interrupted.log)及[重叠但通过的service](project-defaults-20261115/service-overlap.log)保留、不计最终验收。随后Projects/类型/构建、最终service/工作台串行完成，OAuth期间未重建dist。

## 全新真实OAuth

[新7组](project-defaults-20261115/oauth.json)：原四scope、read不能配置/初始化，七有类型默认值实际落SQL；Issue与PR alias、保留0/文本/集合、read/view/saved apply不改SQL、公式不存结果；配置非追溯/清空不补、选项引用归档拒绝、CAS/真实读中配置变化及最后撤权；观察SQL revision实际增长后才在后续原生GET撤writer，两个新POST均未知409，恢复read只读证实已提交、不重试；移出404/移回休眠保留、关闭/重启保留、HEAD/CSRF/退出。无mock/业务SQL种值、新UI或产品原生写。整链记录34209次原生请求，含登录及权限复核，不是单请求预算。

旧链：[formulas6](project-defaults-20261115/legacy-formulas.json)、[fields9](project-defaults-20261115/legacy-fields.json)、[multi9](project-defaults-20261115/legacy-multi.json)、[iterations9](project-defaults-20261115/legacy-iterations.json)、[recurring6](project-defaults-20261115/legacy-recurring.json)、[membership7](project-defaults-20261115/legacy-membership.json)、[saved7](project-defaults-20261115/legacy-saved.json)均为独立新实例、冻结同源码。真实原生无列状态未构造，不冒称已验收；该分支仍仅fixture。

## 保全与未签收

723选定源码冻结前后SHA一致，2933历史证据逐字保全；归档{len(list(out.iterdir()))}文件附[SHA256SUMS](project-defaults-20261115/SHA256SUMS)、原字节-text/raw Git index核验及[凭据模式扫描](project-defaults-20261115/credential-scan.json)。只关闭本批8个隔离Gitea实例及4580/4480/4288监听，旧服务未动，见[清理记录](project-defaults-20261115/cleanup.json)。不提交实际.env、业务库、OAuth secrets、session headers。

本机运行时Node26.10.0，不能代签其它Node/生产环境。新写需完整前后读取，固定基础118 GET不是总开销；原生/权限/字段SQL/审计非分布式事务，无原子撤权、ABA解决、整体deadline或生产请求/并发/容量保证。C性能/备份恢复、A新UI、A/C非作者及生产PENDING。新JSON属性不保证旧二进制降级。自动初始化/必填/燃尽/通用自动化、跨Project规划/依赖/路线图配置、其它F域及全B保持未完成，长期goal仍active。
'''
(root/'docs/evidence/2026-11-15-project-defaults.md').write_text(receipt,encoding='utf-8')
print('Updated contract, receipt, four scope entries and A/C handoff; capability77, full B active')
