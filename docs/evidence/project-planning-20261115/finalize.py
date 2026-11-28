from pathlib import Path
import json,hashlib,re,subprocess,shutil,sys
root=Path.cwd();batch=root/'.runtime/b-completion/project-planning-20261115';out=root/'docs/evidence/project-planning-20261115'
def read(p):
 b=p.read_bytes();return (b.decode('utf-16') if b.startswith((b'\xff\xfe',b'\xfe\xff')) else b.decode('utf-8-sig')).replace('\r\n','\n')
def original(p):return subprocess.check_output(['git','show','HEAD:'+p.relative_to(root).as_posix()]).decode('utf-8-sig').replace('\r\n','\n')
def data(p):return json.loads(read(p))
def dump(p,v):p.write_text(json.dumps(v,ensure_ascii=False,indent=2),encoding='utf-8')
def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()
source=data(batch/'source-manifest.json');history=data(batch/'history.json')
assert len(source['files'])==749 and all(sha(root/x['file'])==x['sha256'] for x in source['files'])
assert len(history)==3176 and all(sha(root/x['file'])==x['sha256'] for x in history)
assert (batch/'browser-original.json').read_bytes()==(root/'docs/evidence/browser-tests.json').read_bytes()
specs=[('native-initial','project-planning-native',4),('native-frozen-initial','project-planning-native',4),('native','project-planning-native',4),('oauth','project-planning-portal',8),('legacy-portfolio','project-portfolio-portal',6),('legacy-saved-roadmaps','project-saved-roadmaps-portal',8),('legacy-roadmap','project-roadmap-portal',7),('legacy-fields','project-custom-fields-portal',9),('legacy-issue-governance','issue-governance-portal',6)]
runs=[]
for label,report,n in specs:
 instance=re.search(r'phase2-isolated-(\d+)',read(batch/(label+'.log'))).group(1)
 v=data(root/'.runtime'/('phase2-isolated-'+instance)/(report+'.json'))
 assert v['completed'] and len(v['checks'])==n and not v.get('errors'),label
 runs.append({'name':label,'report':report,'instance':instance,'checks':n,'completed':True,'testedSourceCommit':None if label=='native-initial' else (data(batch/'source-manifest-initial.json')['testedSourceCommit'] if label=='native-frozen-initial' else source['testedSourceCommit'])})
failed=data(batch/'failed-runs.json')
assert len(failed)==1 and failed[0]['instance']=='1794740651147'
failure=data(root/'.runtime'/('phase2-isolated-'+failed[0]['instance'])/'project-planning-portal.json')
assert not failure['completed'] and len(failure['checks'])==6
assert '409 !== 404' in read(batch/'oauth-failed.log')
if sys.argv[1]=='runs':dump(batch/'runs.json',runs);sys.exit()
native=data(root/'.runtime'/('phase2-isolated-'+runs[2]['instance'])/'project-planning-native.json');observations=native['observations']
assert observations['issueDependsOnPullStatus']==201 and observations['pullDependsOnIssueStatus']==201 and observations['revokedTarget']['targetStatus']==404 and 0 in observations['revokedTarget']['returnedIds'] and observations['sameIssueTwoProjects'] and observations['refsPreserved']
new=data(root/'.runtime'/('phase2-isolated-'+runs[3]['instance'])/'project-planning-portal.json')
for k in ['duplicatePlansExplicit','realReadActor','actualCpmChain','threeScheduleSources','noGraphSqlWrites','zeroMatchCompleteGraph','liveDependencyChange','liveMissingPlan','actualBoundary','actualNativeSelfCycle','unselectedAndRedactedDenied','actualLaterRelationChange','actualFinalSqlProof','actualFinalEarlierMembership','actualThirdRoundEdgeChange','actualFinalRevoke','actualFinalUnit','strictHttp','flagOffIndependent','restartSqlPreserved','refsPreserved']:assert new['evidence'][k],k
assert new['evidence']['revokedInFlightStatus']==409 and new['evidence']['revokedNextRequestStatus']==404 and new['evidence']['revokedReverseProjection'][-1]=={'status':200,'ids':[]}
assert new['evidence']['observedGraphRounds']==3 and new['realOAuth'] and not new['mockedResponses'] and not new['seededBusinessRows'] and not new['newUi'] and not new['productionEnabled'] and not new['productionCapacityAccepted']
assert new['exactScopes']==['write:user','write:repository','write:issue','read:organization'] and all(x['method']=='GET' for x in new['nativeRequests']) and new['evidence']['productNativeWrites']==0
for name,total,passed in [('analysis-red.log',1,0),('analysis-first.log',26,26),('http-red.log',21,2),('unit-first.log',47,47),('unit-expanded.log',64,63),('unit-green.log',64,64),('related-final.log',183,183),('full-services.log',2356,2356),('full-projects.log',952,952)]:
 for kind,n in [('tests',total),('pass',passed),('fail',total-passed)]:assert re.search(r'\b'+kind+' '+str(n)+r'\b',read(batch/name)),(name,kind)
assert not read(batch/'types-retry.log').strip() and not read(batch/'types-harness.log').strip() and 'built in' in read(batch/'build.log') and '4 passed' in read(batch/'workbench.log')
if sys.argv[1]=='docs':
 headline='> 2026-11-15最新：[跨项目原生依赖与计划关键路径](backend-project-planning.md)新增1限定能力，累计81子项（非81完整包/完整跨项目规划/F09/全B）。原生dependencies/blocks为唯一关系源，真实同仓/跨仓Issue与PR alias；完整所选成员加直接边界端点、同Issue去重但保留每Project计划。完整一致闭合DAG给UTC日工期/释放下限/前后推导/总时差与全部关键项边，缺失/冲突/边界/自环周期明确诊断不伪造路径；零命中不藏完整图。三轮关系与每轮末端点/成员强制重读，末段全Project复核后同步字段证明；200节点/1000边/每方向100与完整包装256KiB整拒。64新专项、183相关、2356服务/952 Projects与列、类型构建/工作台4；冻结native4、新OAuth8及旧portfolio6/saved-roadmaps8/roadmap7/fields9/Issue治理6通过，[回执](evidence/2026-11-15-project-planning.md)保留63/64失败与产品成员终检修正、首次OAuth撤权预期404但实际409的失败及精确修正。749源码/3176历史证据逐字保全，根browser恢复；默认关闭依赖portfolio，无新库/scope/原生产品写/UI。三轮非全局原子，ABA/最终观察后窗口仍在，无整体deadline/生产容量签收；递归闭包/资源日历/可靠依赖写/自动排程、可靠事件/自动初始化/批量/燃尽/自动分配/通用自动化、其它Projects/F域仍缺。仅本地提交不push/合main/部署/启用，学校SSO排除，A/C非作者与生产PENDING，全B继续active，下方保留历史时点。'
 for name in ['docs/backend-b-current-status.md','docs/backend-b-completion-ledger.md','docs/backend-b-remaining-roadmap.md','docs/plans/2026-11-10-b-full-completion.md']:
  p=root/name;s=original(p);assert '累计81子项' not in s;head,tail=s.split('\n',1);addition=headline
  if '/plans/' in name:addition=addition.replace('](backend-','](../backend-').replace('](evidence/','](../evidence/')
  if name=='docs/backend-b-current-status.md':
   lines=tail.split('\n')
   for i,l in enumerate(lines):
    if l.startswith('| F09 Projects |'):
     cells=l.split('|');cells[2]=cells[2].rstrip()+'、[有类型默认值与显式初始化](backend-project-defaults.md)、[必填约束与真实缺失](backend-project-required.md)、[多Project实时统一路线图](backend-project-portfolio.md)、[个人/共享统一路线图配置](backend-project-saved-roadmaps.md)、[原生直接依赖图与计划关键路径](backend-project-planning.md) '
     cells[3]=cells[3].replace('跨Project统一路线图/依赖关键路径/路线图配置保存/','完整跨项目规划/递归依赖闭包/资源日历与可靠依赖写/').replace('字段尚无默认值/必填','默认值与必填已限定交付（原生全局强制与自动初始化仍缺）');lines[i]='|'.join(cells)
   tail='\n'.join(lines)
  p.write_text(head+'\n\n'+addition+'\n'+tail,encoding='utf-8')
 note='> 2026-11-15后续：[跨项目原生依赖与计划关键路径](backend-project-planning.md)已接通完整所选成员/直接边界关系与闭合一致计划DAG分析；64专项、新真实OAuth8及受影响旧链通过，见[回执](evidence/2026-11-15-project-planning.md)。独立默认关闭，无新关系库/原生产品写/UI；不是全站递归闭包/可靠依赖写/资源日历或完整F09/全B，原子性及非作者/生产容量仍缺。以下保留原契约和历史时点。'
 for name in ['docs/backend-project-portfolio.md','docs/backend-project-roadmap.md','docs/backend-issue-governance.md']:
  p=root/name;head,tail=original(p).split('\n',1);p.write_text(head+'\n\n'+note+'\n'+tail,encoding='utf-8')
 p=root/'docs/backend-ac-handoff.md';head,tail=original(p).split('\n',1)
 addition=f'''## 2026-11-15 跨项目原生依赖与计划关键路径（待非作者签收）

- **A：** [契约](backend-project-planning.md)。图不受展示过滤裁剪，matched只是出现标志。边为前置→后续；同Issue去重工期但保留各Project计划，缺失/冲突/边界/周期时图仍完整、分析unavailable，不画假关键路径。ready为UTC整日finish-to-start零lag的当前计划网络，planned start为release下限；含等待的network duration不等于任一链工期之和。返回所有关键边，不是实际完工预测/自动排程。新UI/非作者签收仍缺。
- **C：** 新WEB_PROJECTS_PLANNING_ENABLED默认false依赖portfolio；原四scope，无新库/关系缓存/原生产品写。原生隐藏关系可200返回id0占位，不能跳过后假称完整；不在显式已选仓库范围422。200节点/1000边/每方向100/完整包装256KiB只是拒绝边界。三轮关系与每轮末端点重读加原完整视图及授权开销，本批真实整链{len(new['nativeRequests'])}次原生请求含登录、全部GET，非单请求预算；无整体deadline/生产并发容量签收，需独立限流/恢复/运行验收。最终SQL证明不等于原生关系CAS/原子撤权。
- **范围：** 80→81只计一个限定能力，不拆图/CPM/API计数。递归全闭包、资源日历/资源平衡、可靠依赖写/自动排程、其它Projects与F域/全B仍缺。学校SSO排除，仅本地提交不push/main/部署/启用。[回执](evidence/2026-11-15-project-planning.md)。
''';p.write_text(head+'\n\n'+addition+'\n'+tail,encoding='utf-8')
 receipt=f'''# 跨项目原生依赖图与关键路径验证回执（2026-11-15）

- 基线34d0202；计划f784c22；冻结源码 **{source['testedSourceCommit']}**，分支codex/b-project-planning-20261115。
- [契约](../backend-project-planning.md) / [计划](../plans/2026-11-15-project-planning.md) / [机器摘要](project-planning-20261115/summary.json) / [SHA256](project-planning-20261115/SHA256SUMS)。
- 新64专项、相关183；全服务2356/2356、Projects与列952/952；tsc/build、工作台4/4。749冻结源码/3176历史证据逐字保全，根browser报告恢复。
- 初始native4、首轮冻结native4与最终冻结native4；新真实四scopeOAuth8；旧portfolio6、saved-roadmaps8、roadmap7、fields9、Issue治理6，全串行、独立隔离实例。OAuth期间不重建dist，测试实例与监听结束，旧服务不动。

## 实际能力证据

原生跨私仓前置/反向、PR参与关系和Issue alias、真正limit/page空页、同Issue两Project、归档及Issue/PR单元关闭；撤目标read后原生仍200返回id0占位而endpoint404，产品独立端点授权/结构门禁不透传或丢项。原生PR两方向添加均201，产品仅只读，不开放已知危险依赖写。

真实两私仓/三个Project，用门户API设置日期/循环/手动迭代值，同Issue重复计划不一致先诊断，不挑有利值。显式修正后原生跨仓Issue→Issue→PR真实七日关键链，UTC闰日、工期/最早最晚/延迟及全部关键边一致。零命中仍保留完整图；实际删除/恢复原生边、清空/恢复迭代值立即改变分析。实际Project外边界、自依赖、未选私仓及隐藏占位各按契约展示诊断或整拒，不伪造闭合网络。无业务SQL种值或mock响应。

后仓关系读取中实际删首仓边，零命中也409；第三轮关系期间实际改首仓字段、移出成员、删边、撤read或关PR单元均拒绝。特别是成员变更使用新每轮末端点/归属重读覆盖，SQL变化由最后同步证明拒绝。配置SQL读取前后不变，关闭新flag仍旧portfolio可用，重启保留值与原结果，refs不变。新整链{len(new['nativeRequests'])}次原生请求含登录/授权，全部GET，不是单接口请求预算。无新UI/库/scope/原生产品写。

单元另覆盖分叉汇合/等长关键分支/释放等待/非关键浮时、早年/闰日/日期溢出、真正SCC而非误标下游、100/101每向关系、200/201节点、1000/1001边、完整portfolio合法但组合包装越界、固定/独立刷新actor-token-grant末段变化。真实小样本不冒充生产容量或非作者验收。

## 保留失败与修复

分析模块未实现时1个测试文件因缺模块红；实现后26分析专项通过。HTTP最初21项中19失败、2通过（当时无路由，两个预期404的用例被缺路由误满足，不能算授权已验证），首版合计47/47。补边界/容量/身份至64项时63过1失败：第三轮后仓读中首仓成员移除被轮内详情缓存掩盖，错误返回200；这是产品缺陷，不放宽断言。新增每轮结束对所有已观察端点及所选Project归属强制重读，仍在最后字段SQL证明前，64/64和相关183通过。全部初始红、63/64及最终成功原日志保留。最终重跑相关命令曾误写saved-roadmap授权测试文件名，仅运行172项；该原日志以related-incomplete保留，修正为实际单数文件名后183项全过，未以172冒称183。

首轮真实OAuth在第7组撤read时预期404但实际409，前6组通过，未伪称全链完成。请求记录末尾是仍可读后仓blocks列表200，未到首仓重新授权；重跑额外采集原生列表ID证明撤权前包含首仓Issue、撤权后为空，故正反向一致性先拒绝409，只含error。保持产品实现及已有单元404授权门禁不变；真实脚本将该在途预期由404改为精确409，并新增撤权后的独立请求404验证、同样只含error，恢复read后继续关PR单元/HTTP/重启检查。冻结源码更新仅真实验证脚本；初始manifest、失败OAuth日志与6组报告保留（外层成功report未生成，不伪造补齐）；最终冻结重新完成64/183/2356/952、类型构建/工作台4、native4、新OAuth8和5条旧链，不沿用旧manifest冒称未变。

## 范围与计数

80→81只一个直接依赖图+计划关键路径限定能力，非完整跨项目规划/F09/全B。三轮不是全局事务，原生ABA/最后观察后窗口/原子撤权未解决，无整体deadline/生产并发容量承诺；A/C非作者/生产PENDING。全站递归闭包、资源日历/可靠依赖写/自动排程、其它Projects及F域仍缺。学校SSO排除，仅本地提交、未push/合main/部署/启用，长期全B目标active。
''';(root/'docs/evidence/2026-11-15-project-planning.md').write_text(receipt,encoding='utf-8');print('Updated verified scope, current F09 matrix and A/C handoff');sys.exit()
if sys.argv[1]=='archive':
 cleanup=data(batch/'cleanup.json');assert cleanup['currentBatchGiteaClosed'] and cleanup['testListenersClosed'] and not cleanup['existingServicesStopped'] and len(cleanup['currentBatchInstances'])==len(runs)+len(failed)
 out.mkdir(exist_ok=False)
 for p in batch.glob('*.log'):shutil.copyfile(p,out/p.name)
 for name in ['source-manifest.json','source-manifest-initial.json','failed-runs.json','regress-retry.ps1','real-retry.ps1','history.json','browser-current.json','fingerprint.mjs','finalize.py','runs.json','real.ps1','cleanup.ps1','cleanup.json']:shutil.copyfile(batch/name,out/name)
 for run in runs+failed:
  folder=root/'.runtime'/('phase2-isolated-'+run['instance']);shutil.copyfile(folder/(run['report']+'.json'),out/(run['name']+'.json'))
  if run['completed']:shutil.copyfile(folder/'report.json',out/(run['name']+'-harness.json'))
  else:assert not (folder/'report.json').exists()
 summary={'date':'2026-11-15','baseline':'34d0202','planCommit':'f784c22','testedSourceCommit':source['testedSourceCommit'],'branch':'codex/b-project-planning-20261115','sourceFiles':749,'sourceUnchanged':True,'historyFiles':3176,'historyRawBytesUnchanged':True,'newTests':64,'relatedTests':183,'services':2356,'allProjectsAndColumns':952,'typesAndBuild':'PASS','workbenchBrowser':4,'realRuns':runs,'failedRuns':failed,'priorSourceCommit':data(batch/'source-manifest-initial.json')['testedSourceCommit'],'newCapabilities':1,'capabilityCount':81,'newProductNativeWrites':0,'newScopes':False,'newDatabase':False,'newUi':False,'maxMemberRelationships':100,'maxGraphNodes':200,'maxDirectedEdges':1000,'maxRelationsPerDirection':100,'maxCompleteEnvelopeBytes':262144,'globalNativeAtomicity':False,'nativeAbaOrFinalObservationWindowSolved':False,'synchronousFinalLocalSqlRevisionProofs':True,'noOverallDeadline':True,'graphScope':'selected-project-members-and-direct-relations','recursiveClosure':False,'nonAuthorAcceptance':'PENDING','productionCapacityAcceptance':'PENDING','productionAcceptance':'PENDING','pushed':False,'merged':False,'deployed':False,'productionEnabled':False,'newOAuthObservedNativeRequests':len(new['nativeRequests']),'revocationRejection':{'inFlightStatus':new['evidence']['revokedInFlightStatus'],'subsequentRequestStatus':new['evidence']['revokedNextRequestStatus'],'reverseProjection':new['evidence']['revokedReverseProjection'],'graphReturned':False},'findings':['Analysis first red: missing module causes1file failure; then26analysis passed. HTTP initially21tests:19fail2pass because missing route accidentally satisfies two404-only expectations, not authorization proof; first implemented combined47/47green.','Expanded64:63pass1fail. Actual third-round earlier membership removal incorrectly returned200 due to cached endpoint details. Product fixed with fresh endpoint and membership verification at every round end, before synchronous field revision proofs. Final64green and183related green.','First OAuth run stopped after6groups: expected404, actual409. Subsequent instrumented native blocks projection proves reverse edge disappears before source refresh. Exact409 error-only plus next independent request404 error-only verified; no product authorization guard weakened.', 'Native read after target revoke returns200 with id0 placeholder while target endpoint404. Product never drops malformed redacted relationships or trusts list as authorization.']};dump(out/'summary.json',summary)
 findings=[]
 for p in out.iterdir():
  for pattern in [r'gh[pousr]_[A-Za-z0-9]{20,}',r'github_pat_[A-Za-z0-9_]{20,}',r'-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----',r'(?i)Bearer\s+[A-Za-z0-9._-]{24,}',r'(?i)(?:X-CSRF-Token|cookie):\s+[A-Za-z0-9_-]{20,}']:
   if re.search(pattern,read(p)):findings.append({'file':p.name,'pattern':pattern})
 assert not findings,findings;dump(out/'credential-scan.json',{'passed':True,'findings':findings,'scope':'Text credential pattern scan, not universal secrecy guarantee; no real .env, business DB or session headers archived.'})
 (out/'SHA256SUMS').write_bytes(''.join(sha(p)+'  '+p.name+'\n' for p in sorted(out.iterdir()) if p.name!='SHA256SUMS').encode());print('Archived files:',len(list(out.iterdir())));sys.exit()
if sys.argv[1]=='integrity':
 files=list(out.iterdir());lines=read(out/'SHA256SUMS').splitlines();assert len(lines)==len(files)-1
 for line in lines:
  digest,name=line.split('  ',1);assert sha(out/name)==digest,name
 for p in files:
  name=p.relative_to(root).as_posix();assert subprocess.check_output(['git','show',':'+name])==p.read_bytes(),name
  assert '-text' in subprocess.check_output(['git','check-attr','text','--',name],text=True).replace('unset','-text')
 names=['docs/backend-project-planning.md','docs/plans/2026-11-15-project-planning.md','docs/evidence/2026-11-15-project-planning.md','docs/backend-ac-handoff.md','docs/backend-b-current-status.md','docs/backend-b-completion-ledger.md','docs/backend-b-remaining-roadmap.md','docs/plans/2026-11-10-b-full-completion.md','docs/backend-project-portfolio.md','docs/backend-project-roadmap.md','docs/backend-issue-governance.md'];links=0
 for name in names:
  p=root/name;s=read(p);s=s if 'project-planning' in p.name else '\n'.join(l for l in s.splitlines() if 'project-planning' in l)
  for link in re.findall(r'\]\(([^)]+)\)',s):
   if '://' in link or link.startswith('#'):continue
   assert (p.parent/link.split('#')[0]).resolve().exists(),(name,link);links+=1
 dump(batch/'integrity-final.json',{'historyFiles':3176,'historyRawBytesUnchanged':True,'sourceFiles':749,'sourceUnchanged':True,'rootBrowserReportRestored':True,'archiveFiles':len(files),'sha256sumsVerified':True,'archiveGitIndexRawBytesEqual':True,'archiveTextAttributeUnset':True,'newOrChangedDocLinksVerified':links});print(read(batch/'integrity-final.json'))
