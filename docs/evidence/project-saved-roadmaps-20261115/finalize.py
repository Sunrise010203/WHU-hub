from pathlib import Path
import json,hashlib,re,subprocess,shutil,sys
root=Path.cwd();batch=root/'.runtime/b-completion/project-saved-roadmaps-20261115';out=root/'docs/evidence/project-saved-roadmaps-20261115'
def read(p):
 b=p.read_bytes();return b.decode('utf-16') if b.startswith((b'\xff\xfe',b'\xfe\xff')) else b.decode('utf-8-sig')
def original(p):return subprocess.check_output(['git','show','HEAD:'+p.relative_to(root).as_posix()]).decode('utf-8-sig').replace('\r\n','\n')
def data(p):return json.loads(read(p))
def dump(p,v):p.write_text(json.dumps(v,ensure_ascii=False,indent=2),encoding='utf-8')
def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()
source=data(batch/'source-manifest.json');history=data(batch/'history.json')
assert len(source['files'])==739 and all(sha(root/x['file'])==x['sha256'] for x in source['files'])
assert len(history)==3109 and all(sha(root/x['file'])==x['sha256'] for x in history)
assert (batch/'browser-original.json').read_bytes()==(root/'docs/evidence/browser-tests.json').read_bytes()
specs=[('oauth','project-saved-roadmaps-portal',8),('legacy-portfolio','project-portfolio-portal',6),('legacy-roadmap','project-roadmap-portal',7),('legacy-recurring','project-recurring-portal',6),('legacy-membership','project-membership-portal',7),('legacy-fields','project-custom-fields-portal',9),('legacy-mixed','project-combined-filters-portal',7),('legacy-saved','project-saved-views-portal',7),('legacy-formulas','project-formulas-portal',6),('legacy-defaults','project-defaults-portal',7),('legacy-required','project-required-portal',7)]
runs=[]
for label,report,n in specs:
 instance=re.search(r'phase2-isolated-(\d+)',read(batch/(label+'.log'))).group(1)
 v=data(root/'.runtime'/('phase2-isolated-'+instance)/(report+'.json'))
 assert v['completed'] and len(v['checks'])==n and not v.get('errors'),label
 runs.append({'name':label,'report':report,'instance':instance,'checks':n,'completed':True})
if sys.argv[1]=='runs':dump(batch/'runs.json',runs);sys.exit()
new=data(root/'.runtime'/('phase2-isolated-'+runs[0]['instance'])/'project-saved-roadmaps-portal.json')
for k in ['personalIsolation','currentSharedWriter','realReadActor','noStoredResults','liveFieldAndMembership','duplicateIssueKept','casArchiveRestore','noncreatorWriter','revocationNoReplay','lostTargetRepair','archiveMinimalReceipt','actualFinalFieldProof','actualFinalDefinitionProof','actualLateRevoke','actualCommittedDowngrade','strictHttp','oldSavedViewBytesPreserved','archivedAnchorPolicy','portfolioOffRepair','newFlagOffIndependent','restartExactDefinitions','refsPreserved']:assert new['evidence'][k],k
assert new['realOAuth'] and not new['mockedResponses'] and not new['seededBusinessRows'] and not new['newUi'] and not new['productionEnabled'] and not new['productionCapacityAccepted']
assert new['exactScopes']==['write:user','write:repository','write:issue','read:organization'] and all(x['method']=='GET' for x in new['nativeRequests']) and new['evidence']['productNativeWrites']==0
for name,total,passed in [('unit-red.log',23,0),('unit-first.log',23,23),('unit-expanded.log',36,36),('unit-and-regressions.log',154,154),('unit-final.log',50,49),('unit-fixed-second.log',50,50),('unit-regressions-final.log',157,157),('full-services.log',2292,2292),('full-projects.log',888,888)]:
 for kind,n in [('tests',total),('pass',passed),('fail',total-passed)]:assert re.search(r'\b'+kind+' '+str(n)+r'\b',read(batch/name)),(name,kind)
assert not read(batch/'types-pre-freeze.log').strip() and 'built in' in read(batch/'build.log') and '4 passed' in read(batch/'workbench.log')
if sys.argv[1]=='docs':
 headline='> 2026-11-15最新：[保存统一路线图配置](backend-project-saved-roadmaps.md)新增1限定能力，累计80子项（非80完整包/完整跨项目规划/F09/全B）。明确anchor的个人/共享配置沿同一配置库加性表，旧saved-view行不改；固定UTC窗口/1..5目标及完整已知查询，所有目标当前read/原生归属/安全绑定，失权get/list整请求拒绝不回放；显式完整新定义可修复，归档只最小回执。SQL容量与revision/状态CAS、写后实际降权409未知不伪回滚；apply真实portfolio末段授权后同步字段及定义证明，非快照缓存。50新专项、2292服务/888 Projects与列、类型构建/工作台4，新真实OAuth8及10旧链通过，[回执](evidence/2026-11-15-project-saved-roadmaps.md)。739源码/3109历史证据逐字保全，根browser报告恢复；独立默认关闭依赖saved-views，portfolio关闭定义仍可修复但apply503，无新库/scope/原生写/UI。两轮非全局原子/ABA和最终观察后窗口仍在，无整体deadline/生产容量签收；依赖关键路径/全站发现、可靠事件/自动初始化/批量/燃尽/自动分配/通用自动化、真实无列验收/管理写及其它F域仍缺。仅本地提交不push/合main/部署/启用，学校SSO排除，A/C非作者与生产PENDING，全B保持active，下方保留历史时点。'
 for name in ['docs/backend-b-current-status.md','docs/backend-b-completion-ledger.md','docs/backend-b-remaining-roadmap.md','docs/plans/2026-11-10-b-full-completion.md']:
  p=root/name;s=original(p);assert '累计80子项' not in s;head,tail=s.split('\n',1);addition=headline
  if '/plans/' in name:addition=addition.replace('](backend-','](../backend-').replace('](evidence/','](../evidence/')
  p.write_text(head+'\n\n'+addition+'\n'+tail,encoding='utf-8')
 note='> 2026-11-15后续：[保存统一路线图配置](backend-project-saved-roadmaps.md)已接通个人/共享定义、显式修复/最小归档及真实live apply，独立默认关闭；50专项/真实OAuth8及相关旧链通过，见[回执](evidence/2026-11-15-project-saved-roadmaps.md)。无新UI/原生写/结果缓存，不是完整跨项目规划/F09/全B，依赖关键路径、全局原子/最终观察后窗口及非作者/生产容量签收仍缺。以下保留原契约及历史时点。'
 for name in ['portfolio','saved-views','roadmap']:
  p=root/('docs/backend-project-'+name+'.md');head,tail=original(p).split('\n',1);p.write_text(head+'\n\n'+note+'\n'+tail,encoding='utf-8')
 p=root/'docs/backend-ac-handoff.md';head,tail=original(p).split('\n',1)
 addition=f'''## 2026-11-15 保存统一路线图配置（待非作者签收）

- **A：** [契约](backend-project-saved-roadmaps.md)。anchor个人/共享及目标read是不同权限；失权列表不是空列表，失败不可回放旧条件。update是完整新定义修复，archive仅回执，restore需所有旧目标。固定窗口不滚动，不按同名字段猜测；apply实时非原子，409未知须只读核对、不盲重试。无新UI，50专项与真实OAuth8不替代独立验收。
- **C：** WEB_PROJECTS_SAVED_ROADMAPS_ENABLED默认false，依赖saved-views而非强依赖portfolio；关闭portfolio仍保留管理定义但apply503。同PROJECT_VIEWS_DB_PATH加性表/原origin/schemaVersion1，旧行字节不改；原四scope，无新库/worker/索引/原生产品写。新增完整目标与配置终检增加GET与授权成本，本批真实整链{len(new['nativeRequests'])}次原生请求含登录、全部GET，非单接口预算。100域内配置/24KiB定义/256KiB包装为拒绝边界，非生产并发/延迟签收；仍无整体deadline/原子撤权，需独立容量与恢复签收。
- **范围：** 79→80仅一个限定能力，不拆CRUD计数；依赖关键路径、全站发现、可靠事件/自动化及其它F域/全B仍未完成。学校SSO排除，仅本地提交、不push/合main/部署/启用。[回执](evidence/2026-11-15-project-saved-roadmaps.md)。
'''
 p.write_text(head+'\n\n'+addition+'\n'+tail,encoding='utf-8')
 receipt=f'''# 保存统一路线图配置验证回执（2026-11-15）

- 基线 e7a2708；计划 d848c1f；冻结源码 **{source['testedSourceCommit']}**；分支 codex/b-saved-roadmaps-20261115。
- [契约](../backend-project-saved-roadmaps.md) / [计划](../plans/2026-11-15-project-saved-roadmaps.md) / [机器摘要](project-saved-roadmaps-20261115/summary.json) / [SHA256](project-saved-roadmaps-20261115/SHA256SUMS)。
- 新50专项，相关157专项；服务2292/2292，Projects与列888/888；tsc/build、既有工作台4/4。739份冻结源码/3109份历史证据逐字保全；根browser-tests原字节恢复。
- 新真实四scope OAuth8组；另10条独立旧链：portfolio6、roadmap7、recurring6、membership7、fields9、mixed7、saved7、formulas6、defaults7、required7。所有重测试串行，OAuth期间不重建dist；仅本批实例/测试监听关闭，不停止旧服务。

## 真实能力证据

两个私仓/三个Project、同Issue跨Project独立值、日期/手动/循环迭代及真实PR Issue alias；普通read个人创建、个人隔离、共享read与当前非创建者writer管理。定义通过门户API保存，业务SQL仅只读观察，未种值或mock响应。真实字段/成员变更立即反映，读取前后配置行不变，无cards/groups/bars结果持久化。SQL CAS竞争一200一409、归档最小回执及恢复；撤第二仓read后get/list/apply不回放条件，无卡片扫描，仍可最小归档或完整新目标显式修复。

末段anchor Project GET时通过真实门户API修改先前字段，最后目标GET时实际更新保存定义，分别409拒绝；末轮真实撤首仓read拒绝。只读观测实际SQL提交后降共享writer为read，返回SAVED_ROADMAP_WRITE_UNCERTAIN，恢复只读核对发现revision已递增，不伪回滚。portfolio关闭仍可修复定义、apply503；新开关关闭不影响旧portfolio和saved-view，重启保留精确查询、定义及值。旧saved-view完整行和origin版本前后相同。全部{len(new['nativeRequests'])}次产品原生请求GET（含登录/授权，非单接口预算），refs不变；无新UI/库/scope。

单元另验证100域内容量/共享跨创建者合计、21候选整页授权和SQL页变化、32KiB HTTP与24KiB规范定义、UTF8名称边界、各字段/组合查询flag关闭不丢语法、origin/schema/持久路径，以及直接portfolio仍合法而最终保存配置包装超256KiB整拒。真实小样本不等于生产容量或非作者签收。

## 保留失败

初始23/23红（路由尚未存在），首版23绿、扩展36绿；初次tsc三处类型问题精准修正。扩至50项时49绿1红：过大定义测试把合法/api/v1/user身份核验误当业务读取；只改断言为允许身份GET、仍禁止Project/卡片读取，不放宽产品认证。一次PowerShell内联Python引号失败没有修改文件，使用精准补丁修正并保留失败日志；最终50/50与157/157通过。所有初始失败日志归档，不倒填全绿。文档归档初次diff检查发现Windows换行转换把旧CRLF再次翻译；改从HEAD原始文档只插入新段落，保留失败检查日志，复核旧段落不变及diff检查通过，未改产品源码。

## 未交付与计数

79→80只计一个配置生命周期+live apply限定能力，不按CRUD/API/目标/测试拆计；不是完整跨项目规划/F09/全B。默认关闭，仅本地提交，不push/合main/部署/启用。原生ABA/最终观察后窗口和原子撤权未解决，无整体deadline/生产并发容量承诺；A/C非作者和生产PENDING。依赖关键路径、全站发现/索引、燃尽/自动分配/可靠事件/自动初始化/批量/通用自动化、真实无列验收/管理写及其它F域仍缺；学校SSO排除，长期全B目标active。
'''
 (root/'docs/evidence/2026-11-15-project-saved-roadmaps.md').write_text(receipt,encoding='utf-8');print('Updated verified authoritative entries and handoff');sys.exit()
if sys.argv[1]=='archive':
 cleanup=data(batch/'cleanup.json');assert cleanup['currentBatchGiteaClosed'] and cleanup['testListenersClosed'] and not cleanup['existingServicesStopped'] and len(cleanup['currentBatchInstances'])==11
 out.mkdir(exist_ok=False)
 for p in batch.glob('*.log'):shutil.copyfile(p,out/p.name)
 for name in ['source-manifest.json','history.json','browser-current.json','fingerprint.mjs','finalize.py','runs.json','legacy.ps1','cleanup.ps1','cleanup.json']:shutil.copyfile(batch/name,out/name)
 for run in runs:
  folder=root/'.runtime'/('phase2-isolated-'+run['instance']);shutil.copyfile(folder/(run['report']+'.json'),out/(run['name']+'.json'));shutil.copyfile(folder/'report.json',out/(run['name']+'-harness.json'))
 summary={'date':'2026-11-15','baseline':'e7a2708','planCommit':'d848c1f','testedSourceCommit':source['testedSourceCommit'],'branch':'codex/b-saved-roadmaps-20261115','sourceFiles':739,'sourceUnchanged':True,'historyFiles':3109,'historyRawBytesUnchanged':True,'newTests':50,'services':2292,'allProjectsAndColumns':888,'relatedTests':157,'typesAndBuild':'PASS','workbenchBrowser':4,'realOAuthRuns':runs,'newCapabilities':1,'capabilityCount':80,'newProductNativeWrites':0,'newScopes':False,'newDatabase':False,'newUi':False,'maxDefinitionsPerPersonalOrSharedDomain':100,'maxDefinitionBytes':24576,'maxHttpBodyBytes':32768,'maxResponseBytes':262144,'globalNativeAtomicity':False,'nativeAbaOrFinalObservationWindowSolved':False,'synchronousFinalLocalSqlAndDefinitionRevisionProofs':True,'noOverallDeadline':True,'nonAuthorAcceptance':'PENDING','productionCapacityAcceptance':'PENDING','productionAcceptance':'PENDING','pushed':False,'merged':False,'deployed':False,'productionEnabled':False,'newOAuthObservedNativeRequests':len(new['nativeRequests']),'findings':['Initial23/23red; implementation23green then36green. First TypeScript3 errors corrected.','Expanded50:49green1red: fixture incorrectly forbade legitimate identity GET before oversized normalized definition rejection; allowed identity only, product authentication unchanged.','PowerShell inline Python quoting failure did not edit files; precise patch applied. Retained failed logs. Final50green and157related green.','Initial document check found duplicated CR from Windows newline translation; rebuilt only added paragraphs from original HEAD documents and verified old content unchanged. Product source unaffected; retained failed and corrected diff-check logs.']}
 dump(out/'summary.json',summary)
 findings=[]
 for p in out.iterdir():
  for pattern in [r'gh[pousr]_[A-Za-z0-9]{20,}',r'github_pat_[A-Za-z0-9_]{20,}',r'-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----',r'(?i)Bearer\s+[A-Za-z0-9._-]{24,}',r'(?i)(?:X-CSRF-Token|cookie):\s+[A-Za-z0-9_-]{20,}']:
   if re.search(pattern,read(p)):findings.append({'file':p.name,'pattern':pattern})
 assert not findings,findings;dump(out/'credential-scan.json',{'passed':True,'findings':findings,'scope':'Text pattern scan, not universal secrecy guarantee; no .env, credentials, business DB or session headers archived.'})
 (out/'SHA256SUMS').write_bytes(''.join(sha(p)+'  '+p.name+'\n' for p in sorted(out.iterdir()) if p.name!='SHA256SUMS').encode());print('Archived files:',len(list(out.iterdir())));sys.exit()
if sys.argv[1]=='integrity':
 files=list(out.iterdir());lines=read(out/'SHA256SUMS').splitlines();assert len(lines)==len(files)-1
 for line in lines:
  digest,name=line.split('  ',1);assert sha(out/name)==digest,name
 for p in files:
  name=p.relative_to(root).as_posix();assert subprocess.check_output(['git','show',':'+name])==p.read_bytes(),name
  assert '-text' in subprocess.check_output(['git','check-attr','text','--',name],text=True).replace('unset','-text')
 names=['docs/backend-project-saved-roadmaps.md','docs/plans/2026-11-15-project-saved-roadmaps.md','docs/evidence/2026-11-15-project-saved-roadmaps.md','docs/backend-ac-handoff.md','docs/backend-b-current-status.md','docs/backend-b-completion-ledger.md','docs/backend-b-remaining-roadmap.md','docs/plans/2026-11-10-b-full-completion.md']+['docs/backend-project-'+x+'.md' for x in ['portfolio','saved-views','roadmap']]
 links=0
 for name in names:
  p=root/name;s=read(p);s=s if 'saved-roadmaps' in p.name else '\n'.join(l for l in s.splitlines() if 'saved-roadmaps' in l)
  for link in re.findall(r'\]\(([^)]+)\)',s):
   if '://' in link or link.startswith('#'):continue
   assert (p.parent/link.split('#')[0]).resolve().exists(),(name,link);links+=1
 dump(batch/'integrity-final.json',{'historyFiles':3109,'historyRawBytesUnchanged':True,'sourceFiles':739,'sourceUnchanged':True,'rootBrowserReportRestored':True,'archiveFiles':len(files),'sha256sumsVerified':True,'archiveGitIndexRawBytesEqual':True,'archiveTextAttributeUnset':True,'newOrChangedDocLinksVerified':links});print(read(batch/'integrity-final.json'))
