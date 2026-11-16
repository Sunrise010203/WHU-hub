from pathlib import Path
import json,hashlib,re,subprocess,shutil,sys
r=Path.cwd();b=r/'.runtime/b-completion/issue-batch-plan-20261116';out=r/'docs/evidence/issue-batch-plan-20261116'
def read(p):
 v=p.read_bytes();return (v.decode('utf-16') if v.startswith((b'\xff\xfe',b'\xfe\xff')) else v.decode('utf-8-sig')).replace('\r\n','\n')
def data(p):return json.loads(read(p))
def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()
def dump(p,v):p.write_text(json.dumps(v,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
source=data(b/'source-manifest.json');history=data(b/'history.json')
assert len(source['files'])==761 and all(sha(r/x['file'])==x['sha256'] for x in source['files'])
assert len(history)==3424 and all(sha(r/x['file'])==x['sha256'] for x in history)
assert (b/'browser-original.json').read_bytes()==(r/'docs/evidence/browser-tests.json').read_bytes()
specs=[('native-final','issue-batch-plan-native',4),('oauth-final','issue-batch-plan-portal',9),('legacy-batch','issue-batch-portal',9),('legacy-content','issue-content-portal',7),('legacy-governance','issue-governance-portal',6),('legacy-form-submit','issue-form-submit-portal',5),('legacy-markdown','markdown-issue-apply-portal',8),('legacy-crlf','template-metadata-portal',11)]
runs=[]
for name,report,count in specs:
 ids=re.findall(r'phase2-isolated-(\d+)',read(b/(name+'.log')));assert ids,name
 instance=ids[-1];folder=r/'.runtime'/('phase2-isolated-'+instance);doc=data(folder/(report+'.json'));h=data(folder/'report.json');assert doc['completed'] and len(doc['checks'])==count,(name,doc.get('completed'),len(doc.get('checks',[])))
 runs.append({'name':name,'instance':instance,'report':report,'groups':count,'testedSourceCommit':source['testedSourceCommit']})
for name,count in [('unit-final.log',73),('related-final.log',367),('full-services.log',2483)]:
 s=read(b/name);assert re.search(r'pass\s+'+str(count)+r'\b',s) and re.search(r'fail\s+0\b',s),name
assert '4 passed' in read(b/'workbench.log') and 'Frozen regression complete' in read(b/'pipeline.log')
if sys.argv[1]=='runs':
 ids={'1794793315742'}
 for p in b.glob('*.log'):ids.update(re.findall(r'phase2-isolated-(\d+)',read(p)))
 dump(b/'runs.json',runs);dump(b/'instances.json',sorted(ids));print(json.dumps(runs));sys.exit()
if sys.argv[1]=='archive':
 cleanup=data(b/'cleanup.json');assert cleanup['currentBatchGiteaClosed'] and cleanup['testListenersClosed'] and not cleanup['existingServicesStopped'];out.mkdir(exist_ok=True)
 for p in b.glob('*.log'):shutil.copyfile(p,out/p.name)
 for name in ['source-manifest.json','history.json','browser-current.json','fingerprint.mjs','verify.ps1','finish.py','cleanup.ps1','cleanup.json','runs.json','instances.json','native-initial-failure.json']:shutil.copyfile(b/name,out/name)
 for run in runs:
  folder=r/'.runtime'/('phase2-isolated-'+run['instance']);shutil.copyfile(folder/(run['report']+'.json'),out/(run['name']+'.json'));shutil.copyfile(folder/'report.json',out/(run['name']+'-harness.json'))
  for screenshot in data(folder/(run['report']+'.json')).get('screenshots',[]):
   assert screenshot==Path(screenshot).name and screenshot.endswith('.png');shutil.copyfile(folder/screenshot,out/(run['name']+'-'+screenshot))
 for name,report in [('native-second','issue-batch-plan-native'),('oauth-initial','issue-batch-plan-portal')]:
  ids=re.findall(r'phase2-isolated-(\d+)',read(b/(name+'.log')));folder=r/'.runtime'/('phase2-isolated-'+ids[-1]);shutil.copyfile(folder/(report+'.json'),out/(name+'.json'));shutil.copyfile(folder/'report.json',out/(name+'-harness.json'))
 new=data(out/'oauth-final.json')
 summary={'date':'2026-11-16','baseline':'57a2961','planCommit':'cafc64b','coreCommit':'86a834c','testedSourceCommit':source['testedSourceCommit'],'sourceFiles':761,'sourceUnchanged':True,'historyFiles':3424,'historyRawBytesUnchanged':True,'newTests':34,'batchTests':73,'relatedTests':367,'services':2483,'typesAndBuild':'PASS','workbench':4,'realRuns':runs,'capabilityCount':83,'newCapabilities':1,'newUi':False,'newScope':False,'newDependencies':False,'newDatabaseOrTable':False,'nonAtomic':True,'maxSelectedIssues':20,'maxStepsPerIssue':8,'maxTotalSteps':40,'requestBodyBytes':131072,'maxIssueBodyBytes':65536,'maxWholeProjectionBytes':262144,'maxFixedResourceGets':5040,'maxNativeWrites':40,'budgetExcludesAuthorization':True,'wholeLifecycleDeadline':False,'nativeGlobalAtomicity':False,'nativeCas':False,'nonAuthorAcceptance':'PENDING','productionCapacityAcceptance':'PENDING','productionAcceptance':'PENDING','pushed':False,'merged':False,'deployed':False,'enabledInProduction':False,'newOAuthNativeRequests':len(new['nativeApiRequests']),'newOAuthProductWriteAttempts':len(new['productNativeWrites']),'earlierRuns':'native initial failure, native second pass and OAuth initial pass are pre-freeze explorations; final acceptance uses eight pinned runs','failuresPreserved':['Six initial product tests fail because the plan routes do not exist; not a claim that their downstream assertions ran','Initial native gate compares full PR embedded repository open_issues_count; closing a selected Issue legitimately reduces it 3 to 2; normalize only that field and assert both expected counts, preserve other PR fields','First core runtime tests45 pass but TypeScript rejects unknown input arrays; unify validated selection narrowing, then recheck types','Identity expansion70/71: audit assertion used callback repo index as detail; assert repo10 actor2 and actual detail at index3; no product guard changed']};dump(out/'summary.json',summary)
 findings=[];patterns=[r'gh[pousr]_[A-Za-z0-9]{20,}',r'github_pat_[A-Za-z0-9_]{20,}',r'-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----',r'(?i)Bearer\s+[A-Za-z0-9._-]{24,}',r'(?i)(?:X-CSRF-Token|cookie):\s+[A-Za-z0-9_-]{20,}']
 for p in out.iterdir():
  if p.suffix=='.png':continue
  for pattern in patterns:
   if re.search(pattern,read(p)):findings.append({'file':p.name,'pattern':pattern})
 assert not findings,findings;dump(out/'credential-scan.json',{'passed':True,'findings':findings,'scope':'Text pattern scan only, not universal secrecy proof. PNGs are synthetic fixture screenshots. No actual env, ini, DB, passwords or session headers archived.'})
 (out/'SHA256SUMS').write_bytes(''.join(sha(p)+'  '+p.name+'\n' for p in sorted(out.iterdir()) if p.name!='SHA256SUMS').encode());print('Archived',len(list(out.iterdir())));sys.exit()
if sys.argv[1]=='integrity':
 files=list(out.iterdir());lines=read(out/'SHA256SUMS').splitlines();assert len(lines)==len(files)-1
 for line in lines:digest,name=line.split('  ',1);assert sha(out/name)==digest,name
 for p in files:
  name=p.relative_to(r).as_posix();assert subprocess.check_output(['git','show',':'+name])==p.read_bytes(),name;assert 'unset' in subprocess.check_output(['git','check-attr','text','--',name],text=True)
 links=0
 for name in ['docs/backend-issue-batch-plan.md','docs/plans/2026-11-16-issue-batch-plan.md','docs/evidence/2026-11-16-issue-batch-plan.md','docs/backend-ac-handoff.md','docs/backend-b-current-status.md','docs/backend-b-completion-ledger.md','docs/backend-b-remaining-roadmap.md','docs/plans/2026-11-10-b-full-completion.md','docs/backend-issue-batch.md']:
  p=r/name;s=read(p);s=s if 'issue-batch-plan' in name else '\n'.join(l for l in s.splitlines() if 'issue-batch-plan' in l)
  for link in re.findall(r'\]\(([^)]+)\)',s):
   if '://' in link or link.startswith('#'):continue
   assert (p.parent/link.split('#')[0]).resolve().exists(),(name,link);links+=1
 result={'sourceFiles':761,'sourceUnchanged':True,'historyFiles':3424,'historyRawBytesUnchanged':True,'browserRestored':True,'archiveFiles':len(files),'sha256Verified':True,'gitIndexRawBytesEqual':True,'archiveTextUnset':True,'docLinksVerified':links};dump(b/'integrity.json',result);print(json.dumps(result))
