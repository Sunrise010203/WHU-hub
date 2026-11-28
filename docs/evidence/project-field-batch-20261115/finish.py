from pathlib import Path
import json,hashlib,re,subprocess,shutil,sys
r=Path.cwd();b=r/'.runtime/b-completion/project-field-batch-20261115';out=r/'docs/evidence/project-field-batch-20261115'
def read(p):
 v=p.read_bytes();return (v.decode('utf-16') if v.startswith((b'\xff\xfe',b'\xfe\xff')) else v.decode('utf-8-sig')).replace('\r\n','\n')
def data(p):return json.loads(read(p))
def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()
def dump(p,v):p.write_text(json.dumps(v,ensure_ascii=False,indent=2),encoding='utf-8')
def original(name):return subprocess.check_output(['git','show','HEAD:'+name]).decode('utf-8').replace('\r\n','\n')
source=data(b/'source-manifest.json');history=data(b/'history.json');initial=data(b/'source-manifest-initial.json')
assert len(source['files'])==754 and all(sha(r/x['file'])==x['sha256'] for x in source['files'])
assert len(history)==3253 and all(sha(r/x['file'])==x['sha256'] for x in history)
assert (b/'browser-original.json').read_bytes()==(r/'docs/evidence/browser-tests.json').read_bytes()
previous={x['file']:x['sha256'] for x in initial['files']};changed=[x['file'] for x in source['files'] if previous[x['file']]!=x['sha256']];assert changed==['scripts/verify-project-field-batch-portal.ts'],changed
specs=[('initial-oauth','project-field-batch-portal',7),('oauth','project-field-batch-portal',7),('legacy-fields','project-custom-fields-portal',9),('legacy-membership','project-membership-portal',7),('legacy-required','project-required-portal',7),('legacy-formulas','project-formulas-portal',6),('legacy-saved','project-saved-views-portal',7),('legacy-portfolio','project-portfolio-portal',6),('legacy-planning','project-planning-portal',8)]
runs=[]
for name,report,n in specs:
 instance=re.search(r'phase2-isolated-(\d+)',read(b/(name+'.log'))).group(1);v=data(r/'.runtime'/('phase2-isolated-'+instance)/(report+'.json'));assert v['completed'] and len(v['checks'])==n and not v.get('errors'),name
 runs.append({'name':name,'report':report,'instance':instance,'checks':n,'completed':True,'testedSourceCommit':source['testedSourceCommit'] if name=='oauth' else initial['testedSourceCommit']})
if sys.argv[1]=='runs':dump(b/'runs.json',runs);sys.exit()
new=data(r/'.runtime'/('phase2-isolated-'+runs[1]['instance'])/'project-field-batch-portal.json')
for key in ['actualNonAdminWriter','actualIssuePullBatch','singleRevision','liveFormula','actualManualIteration','actualRecurringIteration','actualMultiSelect','actualRollbackLateInvalid','actualNonmemberRejected','actualStaleRejected','actualTwenty','twentyOneRejected','savedQueryLive','actualRequiredRollback','actualFormulaReadOnly','actualCommittedDowngrade','readOnlyAllCardsReconciled','noAutomaticReplay','actualCommittedMembershipRemoval','noPartialReturn','dormantValuesResumed','strictHttp','flagOffLegacyWorks','restartPreserved','refsPreserved']:assert new['evidence'][key],key
assert new['realOAuth'] and not new['mockedResponses'] and not new['seededBusinessRows'] and not new['newUi'] and not new['newDatabase'] and not new['productionEnabled'] and new['evidence']['productNativeWrites']==0 and all(x['method']=='GET' for x in new['nativeRequests'])
assert new['exactScopes']==['write:user','write:repository','write:issue','read:organization']
for label,total,passed in [('red',28,8),('first',28,27),('green',28,28),('expanded',38,38),('expanded-final',43,39),('unit-green',43,43),('unit-final',55,55),('related',617,617),('full-services',2411,2411),('full-projects',1007,1007)]:
 for key,n in [('tests',total),('pass',passed),('fail',total-passed)]:assert re.search(r'\b'+key+' '+str(n)+r'\b',read(b/(label+'.log'))),(label,key)
assert not read(b/'types-final.log').strip() and 'built in' in read(b/'build.log') and '4 passed' in read(b/'workbench.log')
if sys.argv[1]=='docs':
 headline='> 2026-11-15最新：[Projects多卡片字段批量事务](backend-project-field-batch.md)新增1限定能力，累计82子项（非82完整包/F09/全B）。同Project1..20个明确当前Issue/PR成员各自typed patch，一笔现有SQLite字段document事务/共享revision CAS仅+1，后项非法/必填/公式/未筛候选256KiB失败整批ROLLBACK；写后任一目标失权/移出/字段变化409未知不返回部分值、不补偿重试。55新专项、617相关、2411服务/1007 Projects与列、类型构建/工作台4通过；新真实OAuth7及7旧链全部通过，初始与扩展手动/循环迭代和多选实测各保留。754源码/3253历史证据逐字保全；无新库/表/scope/原生产品写/UI，独立默认关闭依赖字段及完整成员。[回执](evidence/2026-11-15-project-field-batch.md)区分本地事务原子与nonAtomic原生授权关系，原生ABA/最终观察窗口/整体deadline和生产容量仍缺；[真实无列探测](backend-project-unassigned.md)三条路线未通过、不计能力，不冒称无列管理已交付。原生列成员批量/可靠事件与自动化、递归规划/资源日历/可靠依赖写、其它Projects及F域仍缺。仅本地提交不push/main/部署/启用，学校SSO排除，非作者/生产PENDING，长期全B目标active。下方保留历史时点。'
 for name in ['docs/backend-b-current-status.md','docs/backend-b-completion-ledger.md','docs/backend-b-remaining-roadmap.md','docs/plans/2026-11-10-b-full-completion.md']:
  s=original(name);assert '累计82子项' not in s;head,tail=s.split('\n',1);note=headline
  if '/plans/' in name:note=note.replace('](backend-','](../backend-').replace('](evidence/','](../evidence/')
  if name=='docs/backend-b-current-status.md':
   lines=tail.split('\n')
   for i,line in enumerate(lines):
    if line.startswith('| F09 Projects |'):
     cells=line.split('|');cells[2]=cells[2].rstrip()+'、[同Project多卡片字段批量事务](backend-project-field-batch.md) ';cells[3]=cells[3].replace('/批量/跨仓','/原生列成员批量/跨仓');lines[i]='|'.join(cells)
   tail='\n'.join(lines)
  (r/name).write_text(head+'\n\n'+note+'\n'+tail,encoding='utf-8')
 note='> 2026-11-15后续：[同Project多卡片字段批量事务](backend-project-field-batch.md)已有限交付，一次本地document CAS/事务、全目标当前成员及完整候选校验；55新专项与真实OAuth7/受影响旧链通过。只保证本地字段事务原子，写后失权/成员变化仍可能已提交；不是原生批量/跨仓事务/自动化。[回执](evidence/2026-11-15-project-field-batch.md)，默认关闭，无新UI/表/scope/原生产品写。以下保留原契约及历史事实。'
 for name in ['docs/backend-project-custom-fields.md','docs/backend-project-membership.md','docs/backend-project-saved-views.md']:
  head,tail=original(name).split('\n',1);(r/name).write_text(head+'\n\n'+note+'\n'+tail,encoding='utf-8')
 name='docs/backend-ac-handoff.md';head,tail=original(name).split('\n',1)
 note=f'''## 2026-11-15 同Project多卡片字段批量事务（待非作者签收）

- **A：** [契约](backend-project-field-batch.md)。用户明确1..20个讨论number/各自patch与confirm；同一schema revision。响应按请求顺序，仅所选当前值。atomic仅local-field-document，nonAtomic仍true，不可包装为跨原生平台事务。写后409未知不能显示全失败后逐卡重试；仍授权时只读核对全部卡片，退出/失权清理旧值。新UI/非作者PENDING。
- **C：** 原字段库同一JSON document/表/事务，无迁移/新库或scope；单卡/schema/batch共享CAS与原库恢复点，不在运行库复制SQL。完整原生成员与候选预算、写后完整重读有请求放大；新真实链{len(new['nativeRequests'])}次原生请求含登录，全部GET，非单接口预算。没有整体deadline/限流/生产容量签收，SQLite本地COMMIT不涵盖原生成员/权限/审计，未知不补偿。
- **范围：** 81→82仅一个字段值批量能力；原生列/成员/排序批量与自动化仍缺。[真实无列三路线探测](backend-project-unassigned.md)未通过、不计完成，不能关闭无列管理缺口。全F01–F27不缩减，学校SSO排除，仅本地提交不push/main/部署/启用。[回执](evidence/2026-11-15-project-field-batch.md)。
''';(r/name).write_text(head+'\n\n'+note+'\n'+tail,encoding='utf-8')
 receipt=f'''# Projects多卡片字段批量事务验证回执（2026-11-15）

- 基线1f3a63b（前置无列探测不计数），计划9443817，初始源码77c0cea；最终冻结 **{source['testedSourceCommit']}**。
- [契约](../backend-project-field-batch.md) / [计划](../plans/2026-11-15-project-field-batch.md) / [摘要](project-field-batch-20261115/summary.json) / [SHA256](project-field-batch-20261115/SHA256SUMS)。
- 55新专项、617相关、2411/2411全服务、1007/1007 Projects与列、tsc/build、工作台4/4。754冻结源码/3253历史证据逐字保全，根browser原报告恢复。
- 初始真实OAuth7组；覆盖审查后扩展手动迭代、自动循环迭代和多选的实际批量赋值并重新冻结，最终新OAuth7组全部通过。扩展只改新验证脚本，全部其它753源码SHA与77c0cea一致；最终重新跑55/617/2411/1007/类型构建/工作台4。7条旧链在77c0cea下串行通过：fields9、membership7、required7、formulas6、saved7、portfolio6、planning8；机器runs保留各自实际testedSourceCommit，不伪称旧链重跑在最终harness版本。

## 实际业务验证

全新私仓22真实Project成员，普通read不能批量，非admin writer真实Issue/PR（含closed讨论）各自patch一次revision仅+1，实时数值公式正确；日期/手动迭代稳定UUID/循环真实index/多选UUID集合均用门户API建立并实际批量赋值，重启保留。20个当前成员一次成功，21个整拒；末项非法日期/非成员/旧revision/必填清空/公式赋值均不改变较早目标或document revision。真实保存查询实时反映后续批量变化，而非缓存第一次结果。

在实际SQL提交后原生Project读取时将writer降为read，返回409 PROJECT_FIELD_WRITE_UNCERTAIN且仅error；read-only逐卡核对证明两项全部已提交。恢复write后旧revision仍409，不自动重放。另一实际提交后将最后目标移出Project，整批响应同样未知不返回较早值；仍授权的首项证明已提交，移出目标404，恢复原生成员后休眠值按原身份恢复。正确CSRF/Origin、无query/未知keys、退出后的旧CSRF403及刷新匿名401；新flag关闭但旧单卡仍能写，重启后字段值/保存定义/refs保持。新整链{len(new['nativeRequests'])}次原生请求（含登录/授权）全部GET，非单接口预算，无新scope/原生产品写或SQL种业务值。

单元另覆盖两个真实SQLite连接CAS与重启、最后patch失败/candidate异常整批ROLLBACK、并发单卡与批量只一胜、required/默认不自动补值、全部活动类型flag guard、合法小请求但完整未筛候选256KiB超限在事务内回滚、实际与独立刷新actor/token/grant提交前后变化拒绝。无列Issue/PR仅单元fixture覆盖，不冒充真实无列构造或管理验收。

## 保留失败与覆盖审查

初始28项8过20失败：缺方法的assert.throws和缺路由的404预期有8个假阳性，不算授权/回滚已证明。实现后27/28：precommit hook误用endsWith('/issues')，把列issues读也计入，计数8而预期2；改为完整目录精确路径并额外断言PROJECT_MEMBERSHIP_CHANGED及SQL revision未变，28全过，不改产品保护。扩展38全过；再扩展43时39过4个Windows清理hook失败（第二app的SQLite仍开着即rm），调整只清理本测试临时目录前的app关闭注册顺序后43全过。最终增加12个独立dispatch/refreshed actor/token/grant用例，55全过。原日志均保留；真实链覆盖审查补三种实际类型后另冻结并全量重跑，不拿初始未覆盖链冒充。

## 计数与未完成

81→82一个限定业务能力，不按类型/批量数量/API/探测拆计。前置[无列三路线探测](../backend-project-unassigned.md)零新增能力，原生无列管理仍缺。没有原生列/成员/排序批量、跨仓事务、可靠事件/自动初始化/自动分配/燃尽/通用自动化；递归规划/资源日历/可靠依赖写及其它F域仍缺。SQLite原子性不消除原生ABA/最终观察窗口/原子撤权，无整体deadline/生产容量承诺，A/C非作者与生产PENDING。学校SSO排除，仅本地提交不push/main/部署/启用，长期全B目标active。
''';(r/'docs/evidence/2026-11-15-project-field-batch.md').write_text(receipt,encoding='utf-8');print('Verified docs and ledger updated');sys.exit()
if sys.argv[1]=='archive':
 cleanup=data(b/'cleanup.json');assert cleanup['currentBatchGiteaClosed'] and cleanup['testListenersClosed'] and not cleanup['existingServicesStopped'] and len(cleanup['currentBatchInstances'])==10
 out.mkdir(exist_ok=False)
 for p in b.glob('*.log'):shutil.copyfile(p,out/p.name)
 for name in ['source-manifest.json','source-manifest-initial.json','history.json','browser-current.json','fingerprint.mjs','verify.ps1','verify-final.ps1','extend-typed.py','finish.py','cleanup.ps1','cleanup.json','runs.json']:shutil.copyfile(b/name,out/name)
 for run in runs:
  folder=r/'.runtime'/('phase2-isolated-'+run['instance']);shutil.copyfile(folder/(run['report']+'.json'),out/(run['name']+'.json'));shutil.copyfile(folder/'report.json',out/(run['name']+'-harness.json'))
 summary={'date':'2026-11-15','baseline':'1f3a63b','planCommit':'9443817','initialSourceCommit':initial['testedSourceCommit'],'testedSourceCommit':source['testedSourceCommit'],'sourceFiles':754,'sourceUnchanged':True,'priorSourceDifference':changed,'nonHarnessSourcesIdenticalToPrior':True,'historyFiles':3253,'historyRawBytesUnchanged':True,'newTests':55,'relatedTests':617,'services':2411,'projectsAndColumns':1007,'typesAndBuild':'PASS','workbench':4,'realRuns':runs,'newCapabilities':1,'capabilityCount':82,'unassignedExplorationNewCapabilities':0,'newUi':False,'newScope':False,'newDatabaseOrTable':False,'productNativeWrites':0,'atomic':'local-field-document','nativeGlobalAtomicity':False,'nativeAbaOrFinalWindowSolved':False,'wholeLifecycleDeadline':False,'maxCardsPerBatch':20,'maxFieldsPerCard':20,'maxBodyBytes':32768,'maxWholeProjectionBytes':262144,'nonAuthorAcceptance':'PENDING','productionCapacityAcceptance':'PENDING','productionAcceptance':'PENDING','pushed':False,'merged':False,'deployed':False,'enabledInProduction':False,'newOAuthNativeRequests':len(new['nativeRequests']),'failuresPreserved':['Initial28:8false-positive passes20failures','First implementation27/28:hook counts column routes; precise repository directory path and stronger unchanged SQL proof fixes fixture','Expanded43:39pass4Windows cleanup hook failures; close second app before removing own temp directory','Initial OAuth passed7 but lacked three direct typed bulk observations. Extended only new verifier; re-froze and reran full tests/build/browser/new OAuth. Old unaffected chains preserve actual prior source attribution.']};dump(out/'summary.json',summary)
 findings=[]
 for p in out.iterdir():
  for pattern in [r'gh[pousr]_[A-Za-z0-9]{20,}',r'github_pat_[A-Za-z0-9_]{20,}',r'-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----',r'(?i)Bearer\s+[A-Za-z0-9._-]{24,}',r'(?i)(?:X-CSRF-Token|cookie):\s+[A-Za-z0-9_-]{20,}']:
   if re.search(pattern,read(p)):findings.append({'file':p.name,'pattern':pattern})
 assert not findings;dump(out/'credential-scan.json',{'passed':True,'findings':findings,'scope':'Text pattern scan only, not universal secrecy proof; no real env, business DB or session headers archived.'})
 (out/'SHA256SUMS').write_bytes(''.join(sha(p)+'  '+p.name+'\n' for p in sorted(out.iterdir()) if p.name!='SHA256SUMS').encode());print('Archived',len(list(out.iterdir())));sys.exit()
if sys.argv[1]=='integrity':
 files=list(out.iterdir());lines=read(out/'SHA256SUMS').splitlines();assert len(lines)==len(files)-1
 for line in lines:digest,name=line.split('  ',1);assert sha(out/name)==digest,name
 for p in files:
  name=p.relative_to(r).as_posix();assert subprocess.check_output(['git','show',':'+name])==p.read_bytes(),name;assert 'unset' in subprocess.check_output(['git','check-attr','text','--',name],text=True)
 links=0
 for name in ['docs/backend-project-field-batch.md','docs/plans/2026-11-15-project-field-batch.md','docs/evidence/2026-11-15-project-field-batch.md','docs/backend-ac-handoff.md','docs/backend-b-current-status.md','docs/backend-b-completion-ledger.md','docs/backend-b-remaining-roadmap.md','docs/plans/2026-11-10-b-full-completion.md','docs/backend-project-custom-fields.md','docs/backend-project-membership.md','docs/backend-project-saved-views.md']:
  p=r/name;s=read(p);s=s if 'field-batch' in name else '\n'.join(l for l in s.splitlines() if 'field-batch' in l)
  for link in re.findall(r'\]\(([^)]+)\)',s):
   if '://' in link or link.startswith('#'):continue
   assert (p.parent/link.split('#')[0]).resolve().exists(),(name,link);links+=1
 result={'sourceFiles':754,'sourceUnchanged':True,'historyFiles':3253,'historyRawBytesUnchanged':True,'browserRestored':True,'archiveFiles':len(files),'sha256Verified':True,'gitIndexRawBytesEqual':True,'archiveTextUnset':True,'docLinksVerified':links};dump(b/'integrity.json',result);print(json.dumps(result))
