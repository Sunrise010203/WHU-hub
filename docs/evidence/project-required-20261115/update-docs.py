from pathlib import Path
import json
root=Path.cwd();out=root/'docs/evidence/project-required-20261115';v=json.loads((out/'summary.json').read_text(encoding='utf-8'));assert v['capabilityCount']==78 and v['services']==2188 and len(v['realOAuthRuns'])==9
note='> 2026-11-15最新：[Projects必填约束与真实缺失状态](backend-project-required.md)新增1限定能力，累计78子项（非78完整包/全局原生强制/F09/全B）。独立默认关闭依赖fields+membership；七可写类型规则沿字段SQL CAS，启用/恢复完整当前成员门禁，普通patch/默认初始化强制目标全部活动必填，0及合法历史值有效；混合写缺失整笔回滚。原生新增/移回可产生缺失，view/card实时UUID与筛选前覆盖统计、saved apply联通，不读时填值/不存验证结果；归档保留规则且可显式解除后恢复。37专项、2188服务/784 Projects与列、类型构建、冻结真实OAuth7及旧defaults7/formulas6/fields9/multi9/iterations9/recurring6/membership7/saved7和工作台4通过，[回执](evidence/2026-11-15-project-required.md)保留容量fixture origin拒绝及纠正。726源码/2987历史证据原字节保全；无新库/scope/原生产品写/UI。全局原生管理写联动、可靠事件/自动默认初始化/批量、燃尽/自动分配/通用自动化、跨Project规划/依赖/路线图配置、真实无列验收/管理写及其它F域仍缺；非原子/无整体deadline/生产容量承诺，完整前后读取请求预算需C签收。仅本地提交，不push/合main/部署/启用，学校SSO排除，非作者/生产PENDING，全B保持active，下方保留历史时点。'
for name in ['backend-b-current-status.md','backend-b-completion-ledger.md','backend-b-remaining-roadmap.md','plans/2026-11-10-b-full-completion.md']:
 p=root/'docs'/name;s=p.read_text(encoding='utf-8');a,b=s.split('\n',1);extra='\n\n新增1，77→78；规则管理/值写约束/缺失状态合计一个限定能力，不按七类型、统计字段或测试拆数。原生全局约束与可靠自动化仍未交付，非完整F09/全B；学校SSO排除。' if 'ledger' in name else '';scoped=note.replace('(backend-project-required.md)','(../backend-project-required.md)').replace('(evidence/2026-11-15-project-required.md)','(../evidence/2026-11-15-project-required.md)') if name.startswith('plans/') else note;p.write_text(a+'\n\n'+scoped+extra+'\n'+b,encoding='utf-8')
p=root/'docs/backend-ac-handoff.md';s=p.read_text(encoding='utf-8');a,b=s.split('\n',1);section=f'''
## 2026-11-15 必填约束与真实缺失状态（待非作者签收）

- **A：** [契约](backend-project-required.md)；required是门户真实写规则，不是UI星号或原生全局事务。缺失UUID数组与0区分，requiredValidation为筛选前覆盖统计，不是matched计数；placed模式不是完整成员。默认配置不算实际值，清空/遗漏混合写409整笔不生效；其它成员缺失仍可逐卡修复。归档必填无法恢复时可先显式required:false解除；未知409先只读核对，不自动重发。无新UI，工作台4不能代签。
- **C：** WEB_PROJECTS_REQUIRED_ENABLED默认false依赖fields+membership，活动规则在关flag时view/cell/apply和值写503防降级；schema/保存定义可读。沿原字段SQLite/WAL/备份/scope，无worker/新库/scope/原生产品写。新规则及涉及必填schema写完整前后读取，整链{v['newOAuthObservedNativeRequests']}原生请求含登录/权限复核，不是单请求预算；118固定GET也只是22成员基础读另授权。并发/限流/延迟/deadline/恢复/容量需独立签收，新JSON属性不保证旧二进制降级。
- **B：** [回执](evidence/2026-11-15-project-required.md)；规则/值patch/默认初始化真实SQL提交后撤writer均未知409；规则提交后真实加入缺失成员亦未知并保留规则、只读显式缺失，不能宣称全局原子合规。原生全局写联动/可靠自动化、燃尽/其它F域继续，不代签生产或非作者、不将业务差距转交A/C。

''';p.write_text(a+'\n'+section+note+'\n'+b,encoding='utf-8')
for name in ['backend-project-custom-fields.md','backend-project-saved-views.md','backend-project-membership.md','backend-project-defaults.md']:
 p=root/'docs'/name;s=p.read_text(encoding='utf-8');a,b=s.split('\n',1);p.write_text(a+'\n\n> 2026-11-15后续：[必填约束与真实缺失状态](backend-project-required.md)接通规则管理、实际patch/初始化强制、完整启用恢复门禁和实时保存查询；不是原生全局强制或自动初始化。学校SSO排除、仅本地提交，以下保留原验收时点。\n'+b,encoding='utf-8')
p=root/'docs/backend-project-required.md';p.write_text(p.read_text(encoding='utf-8')+'\n## 本批作者验证\n\n37专项、2188全服务、784 Projects与列、类型/构建及工作台4通过；新真实四scope OAuth7组和旧八链通过。[回执](evidence/2026-11-15-project-required.md)保留初始失败与fixture origin纠正。累计77→78一个限定能力，A/C非作者/新UI/生产PENDING。\n',encoding='utf-8')
receipt=f'''# Projects必填约束与真实缺失状态作者验收回执

2026-11-15，基线b8fc17a，计划d0bb0e1，冻结源码`{v['testedSourceCommit']}`，分支codex/b-project-required-20261115。[契约](../backend-project-required.md)、[计划](../plans/2026-11-15-project-required.md)、[机器摘要](project-required-20261115/summary.json)。仅本地提交，无push/合main/部署/启用，不改实际.env、业务库、旧服务，不执行模型/用户代码。

## 交付与真实边界

七可写类型required:true规则、严格CAS启用/解除/归档恢复；完整当前成员启用/恢复门禁，默认配置不是实际值；patch/initialize-defaults强制目标卡全部活动必填，null/[]/遗漏及混合写缺失整笔回滚，0/合法历史值不误判。真实原生新增缺失可读，筛选前覆盖统计/卡片缺失UUID和实时saved apply，不存验证状态/公式、不读时初始化、不因其它成员缺失封死逐卡修复。归档字段允许明确required:false解除后恢复，设计时已排除恢复死路。

新增1限定能力77→78，不按字段类型/接口/统计拆数。**原生全局原子强制、可靠事件/自动初始化、批量未交付**；不以门户局部强制冒称原生不可绕过，不是完整F09/全B。学校SSO排除，其它F01–F27差距保留。

## 串行冻结验证与失败

| 记录 | 实际结果 |
| --- | --- |
| [初始红](project-required-20261115/red.log) | 30/30失败，缺required路由 |
| [首版](project-required-20261115/first.log) | 30/30通过 |
| [扩展](project-required-20261115/expanded.log) | 36/37；容量unit fixture猜错独立store的Gitea origin，被现有origin绑定正确拒绝。改为只读获取该新fixture实际origin，无产品放宽/限额变更 |
| [最终专项](project-required-20261115/green-final.log) | 37/37，合法近256KiB view因required投影增量使候选413，SQL revision/实际值不变；各类型/归档历史、影子body、完整未分配/PR成员门禁、混合patch及初始化回滚、覆盖统计/逐卡修复、CAS/关闭重启/权限、3入口×撤权/单元/退出、提交后新成员未知均覆盖 |
| [全服务](project-required-20261115/service.log) | 2188/2188 |
| [Projects与列](project-required-20261115/projects.log) | 784/784 |
| [类型](project-required-20261115/types-final.log)、[构建](project-required-20261115/build.log) | PASS |
| [工作台](project-required-20261115/browser.log) | 4/4，不是新UI验收，root历史报告原字节恢复 |

CPU重测试、类型/构建/工作台及真实OAuth串行，OAuth时未重建dist。没有拿旧报告当当前源码验收。

## 真实四scope OAuth

[新7组](project-required-20261115/oauth.json)：全新空字段SQL、真实read/writer、七类型实际默认初始化与必填激活；初始只保留真实Issue/PR两成员，原生其余Issue仍真实存在，用于后续加入/移出/恢复。不是业务SQL种值或mock。验证默认不是实际数据、完整启用检查、0/循环0、PR Issue alias、writer边界、拒必填清空及整笔回滚；真实成员新增缺失/零命中统计、逐卡修复/保存查询、只读SQL前后相等/不存状态或公式；真实CAS/读中规则变化/末段撤权。

观察SQL revision**实际增长**后才在后续原生GET撤writer：规则、普通patch、默认初始化三个入口均未知409，恢复read后只读证明各实际提交，不重试。另在已提交required启用后实际原生加入缺失成员，返回未知409，规则保留、view显式缺失；这正证明不是全局原生事务。归档必填恢复失败后显式解除/恢复/填写/重新启用链通过，关闭flag不绕过规则，重启/HEAD/CSRF/退出通过，原refs不变、产品原生零写。

新链记录{v['newOAuthObservedNativeRequests']}次原生请求含登录/大量权限复核，不是单请求预算。fixture独立真实成员/权限写不算产品零写；不称整个批次没有原生变更。真实无列原生状态仍未构造，该分支仍只有unit fixture，不冒称真实签收。

旧八链：[defaults7](project-required-20261115/legacy-defaults.json)、[formulas6](project-required-20261115/legacy-formulas.json)、[fields9](project-required-20261115/legacy-fields.json)、[multi9](project-required-20261115/legacy-multi.json)、[iterations9](project-required-20261115/legacy-iterations.json)、[recurring6](project-required-20261115/legacy-recurring.json)、[membership7](project-required-20261115/legacy-membership.json)、[saved7](project-required-20261115/legacy-saved.json)各在独立新实例、同一冻结源码通过，保留旧22成员覆盖，不将新两成员链冒称容量测试。

## 保全、清理与待签收

726选定源码冻结前后SHA不变，2987历史证据逐字保全，归档{len(list(out.iterdir()))}文件附[SHA256SUMS](project-required-20261115/SHA256SUMS)、-text/raw Git index核验与[凭据模式扫描](project-required-20261115/credential-scan.json)。只核验关闭本批9隔离Gitea实例和4580/4480/4288监听，旧服务未动，见[清理](project-required-20261115/cleanup.json)；不提交实际.env、业务库、OAuth secrets或session headers。

Node26.10.0本机通过不代签其它Node/生产。完整22成员基础118固定GET另授权、新schema写前后读取，并非低价单SQL；原生/权限/字段SQL/审计非分布式事务，无原子读取/撤权、ABA解决、整体deadline或生产容量承诺。最终观察后仍可变化，不把启用门禁称作永久全员合规。C性能/限流/恢复，A新UI及A-C非作者/生产PENDING。全局原生联动/可靠自动化/燃尽/跨Project规划/其它F域及全B仍未完成，长期goal active。
'''
(root/'docs/evidence/2026-11-15-project-required.md').write_text(receipt,encoding='utf-8')
print('Contract, receipt, ledger/current/full remaining scope and A/C handoff updated; capability78, full B active')
