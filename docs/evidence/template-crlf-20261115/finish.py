from pathlib import Path
import hashlib,json,re,shutil,subprocess,sys
r=Path.cwd();b=r/'.runtime/b-completion/template-crlf-20261115';out=r/'docs/evidence/template-crlf-20261115'
def read(p):
 v=p.read_bytes();return (v.decode('utf-16') if v.startswith((b'\xff\xfe',b'\xfe\xff')) else v.decode('utf-8-sig')).replace('\r\n','\n')
def data(p):return json.loads(read(p))
def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()
def dump(p,v):p.write_text(json.dumps(v,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
source=data(b/'source-manifest.json');history=data(b/'history.json')
assert len(source['files'])==757 and all(sha(r/x['file'])==x['sha256'] for x in source['files'])
assert len(history)==3321 and all(sha(r/x['file'])==x['sha256'] for x in history)
assert (b/'browser-original.json').read_bytes()==(r/'docs/evidence/browser-tests.json').read_bytes()
specs=[('native-final','template-crlf-native',3),('oauth-final','template-metadata-portal',11),('legacy-templates','issue-templates-portal',4),('legacy-forms','issue-forms-portal',5),('legacy-markdown','markdown-issue-apply-portal',8),('legacy-metadata','template-metadata-portal',7),('legacy-config','issue-template-config-portal',6)]
runs=[]
for name,report,count in specs:
 ids=re.findall(r'phase2-isolated-(\d+)',read(b/(name+'.log')));assert ids,name
 instance=ids[-1];folder=r/'.runtime'/('phase2-isolated-'+instance);doc=data(folder/(report+'.json'));h=data(folder/'report.json')
 assert doc['completed'] and len(doc['checks'])==count,(name,doc.get('completed'),len(doc.get('checks',[])))
 runs.append({'name':name,'instance':instance,'report':report,'groups':count,'testedSourceCommit':source['testedSourceCommit']})
for name,count in [('related-final.log',187),('full-services.log',2449)]:
 s=read(b/name);assert re.search(r'pass\s+'+str(count)+r'\b',s) and re.search(r'fail\s+0\b',s),name
assert re.search(r'4 passed',read(b/'workbench.log'))
if sys.argv[1]=='runs':
 ids={'1794747714313'}
 for p in [*b.glob('*.log'),*(b/'pre-verifier-update').glob('*.log')]:ids.update(re.findall(r'phase2-isolated-(\d+)',read(p)))
 dump(b/'runs.json',runs);dump(b/'instances.json',sorted(ids));print(json.dumps(runs));sys.exit()
if sys.argv[1]=='archive':
 cleanup=data(b/'cleanup.json');assert cleanup['currentBatchGiteaClosed'] and cleanup['testListenersClosed'] and not cleanup['existingServicesStopped']
 out.mkdir(exist_ok=True)
 for p in b.glob('*.log'):shutil.copyfile(p,out/p.name)
 for name in ['source-manifest.json','history.json','browser-current.json','fingerprint.mjs','verify.ps1','finish.py','cleanup.ps1','cleanup.json','runs.json','instances.json','dependency-audit.json','first-freeze-source-manifest.json','first-freeze-browser-current.json','first-freeze-stop.json']:shutil.copyfile(b/name,out/name)
 shutil.copytree(b/'pre-verifier-update',out/'pre-verifier-update',dirs_exist_ok=True)
 for run in runs:
  folder=r/'.runtime'/('phase2-isolated-'+run['instance']);shutil.copyfile(folder/(run['report']+'.json'),out/(run['name']+'.json'));shutil.copyfile(folder/'report.json',out/(run['name']+'-harness.json'))
 previous=[]
 for p in [*b.glob('*.log'),*(b/'pre-verifier-update').glob('*.log')]:
  ids=re.findall(r'phase2-isolated-(\d+)',read(p))
  if not ids or (p.parent==b and p.stem in {x['name'] for x in runs}):continue
  folder=r/'.runtime'/('phase2-isolated-'+ids[-1]);prefix=('pre-verifier-' if p.parent!=b else '')+p.stem
  for report in folder.glob('*.json'):
   if report.name!='report.json' and not report.name.endswith(('-portal.json','-native.json')):continue
   name=prefix+'-'+report.name;shutil.copyfile(report,out/name);previous.append({'name':name,'instance':ids[-1],'completed':data(report).get('completed'),'groups':len(data(report).get('checks',[])),'sourceAttribution':'1fe2a6f' if prefix.startswith('first-freeze') else 'aebaa42' if prefix.startswith('pre-verifier') else 'pre-freeze exploratory; not final acceptance'})
 new=data(out/'oauth-final.json')
 summary={'date':'2026-11-15','archiveDate':'2026-11-16','baseline':'aa68aae','planCommit':'8e58765','initialSourceCommit':'1fe2a6f','productFixCommit':'aebaa42','testedSourceCommit':source['testedSourceCommit'],'sourceFiles':757,'sourceUnchanged':True,'historyFiles':3321,'historyRawBytesUnchanged':True,'newServiceTestsRelativeToBaseline':38,'relatedTests':187,'services':2449,'typesAndBuild':'PASS','workbench':4,'realRuns':runs,'earlierReports':previous,'capabilityCount':82,'newCapabilities':0,'repair':'bounded CRLF Markdown frontmatter with complete native source proof; not full F08','newUi':False,'newScope':False,'newDatabaseOrTable':False,'newProductionDependency':'yaml@2.9.1','auditVulnerabilities':data(b/'dependency-audit.json')['metadata']['vulnerabilities']['total'],'candidateSourceReadsInNewOAuth':new['candidateSourceReads'],'maxExtraSourceGetsPerCatalog':100,'sourceGetBudgetExcludesAuthorizationAndRepeatedPreviewSubmitReads':True,'sourceRevisionIsNotCAS':True,'nativeGlobalAtomicity':False,'wholeLifecycleDeadline':False,'nonAuthorAcceptance':'PENDING','productionCapacityAcceptance':'PENDING','productionAcceptance':'PENDING','pushed':False,'merged':False,'deployed':False,'enabledInProduction':False,'failuresPreserved':['Initial missing-module red is one file failure, not seventeen executed failing assertions','Integration red: two new failures and three existing guards pass','First related: 164/165; old unparsed fallback expectation updated for repaired semantics','LF outer template plus CRLF body example exposes actual double-parse product bug; first green version is superseded','First freeze halted on source SHA mismatch after counterexample was added','Source-proof fixture first: 60/61 due to rows=null fixture find; fixture corrected','Legacy Markdown: four groups complete then old unparsed-content assertion fails; strengthened native-vs-portal/source-unchanged assertions, all final frozen chains rerun']};dump(out/'summary.json',summary)
 findings=[]
 patterns=[r'gh[pousr]_[A-Za-z0-9]{20,}',r'github_pat_[A-Za-z0-9_]{20,}',r'-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----',r'(?i)Bearer\s+[A-Za-z0-9._-]{24,}',r'(?i)(?:X-CSRF-Token|cookie):\s+[A-Za-z0-9_-]{20,}']
 for p in out.rglob('*'):
  if p.is_file():
   for pattern in patterns:
    if re.search(pattern,read(p)):findings.append({'file':p.relative_to(out).as_posix(),'pattern':pattern})
 assert not findings,findings
 dump(out/'credential-scan.json',{'passed':True,'findings':findings,'scope':'Text pattern scan only, not universal secrecy proof. No actual environment, DB, ini, passwords or session headers archived.'})
 (out/'SHA256SUMS').write_bytes(''.join(sha(p)+'  '+p.relative_to(out).as_posix()+'\n' for p in sorted(out.rglob('*')) if p.is_file() and p.name!='SHA256SUMS').encode());print('Archived',sum(p.is_file() for p in out.rglob('*')));sys.exit()
if sys.argv[1]=='integrity':
 files=[p for p in out.rglob('*') if p.is_file()];lines=read(out/'SHA256SUMS').splitlines();assert len(lines)==len(files)-1
 for line in lines:digest,name=line.split('  ',1);assert sha(out/name)==digest,name
 for p in files:
  name=p.relative_to(r).as_posix();assert subprocess.check_output(['git','show',':'+name])==p.read_bytes(),name;assert 'unset' in subprocess.check_output(['git','check-attr','text','--',name],text=True)
 links=0
 for name in ['docs/backend-template-crlf.md','docs/plans/2026-11-15-template-crlf.md','docs/evidence/2026-11-15-template-crlf.md','docs/backend-ac-handoff.md','docs/backend-b-current-status.md','docs/backend-b-completion-ledger.md','docs/backend-b-remaining-roadmap.md','docs/plans/2026-11-10-b-full-completion.md','docs/backend-template-description.md','docs/backend-issue-templates.md','docs/backend-template-metadata.md','docs/backend-markdown-issue-apply.md']:
  p=r/name;s=read(p);s=s if 'template-crlf' in name else '\n'.join(l for l in s.splitlines() if 'template-crlf' in l)
  for link in re.findall(r'\]\(([^)]+)\)',s):
   if '://' in link or link.startswith('#'):continue
   assert (p.parent/link.split('#')[0]).resolve().exists(),(name,link);links+=1
 result={'sourceFiles':757,'sourceUnchanged':True,'historyFiles':3321,'historyRawBytesUnchanged':True,'browserRestored':True,'archiveFiles':len(files),'sha256Verified':True,'gitIndexRawBytesEqual':True,'archiveTextUnset':True,'docLinksVerified':links};dump(b/'integrity.json',result);print(json.dumps(result))
