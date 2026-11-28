from pathlib import Path
import json,hashlib,re,subprocess,shutil,sys
r=Path.cwd(); b=r/'.runtime/b-completion/discussions-foundation-20261116'; out=r/'docs/evidence/discussions-foundation-20261116'
def read(p):
 v=p.read_bytes(); return (v.decode('utf-16') if v.startswith((b'\xff\xfe',b'\xfe\xff')) else v.decode('utf-8-sig')).replace('\r\n','\n')
def data(p): return json.loads(read(p))
def sha(p): return hashlib.sha256(p.read_bytes()).hexdigest()
def dump(p,v): p.write_text(json.dumps(v,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
source=data(b/'source-manifest.json'); history=data(b/'history.json')
assert all(sha(r/x['file'])==x['sha256'] for x in source['files'])
assert all(sha(r/x['file'])==x['sha256'] for x in history)
assert (b/'browser-original.json').read_bytes()==(r/'docs/evidence/browser-tests.json').read_bytes()
specs=[('native-final','independent-discussions-native',4),('oauth-final','independent-discussions-portal',8),('legacy-batch-plan','issue-batch-plan-portal',9),('legacy-custom-fields','project-custom-fields-portal',9),('legacy-wiki','wiki-unicode-write-portal',None)]
runs=[]
for name,report,count in specs:
 ids=re.findall(r'phase2-isolated-(\d+)',read(b/(name+'.log'))); assert ids,name
 folder=r/'.runtime'/('phase2-isolated-'+ids[-1]); doc=data(folder/(report+'.json')); assert doc['completed'],name
 if count is not None: assert len(doc['checks'])==count,(name,len(doc['checks']))
 runs.append({'name':name,'instance':ids[-1],'report':report,'groups':len(doc['checks']),'testedSourceCommit':source['commit']})
for name,count in [('unit-final.log',47),('related-final.log',520),('full-services.log',2530)]:
 s=read(b/name); assert re.search(r'pass\s+'+str(count)+r'\b',s) and re.search(r'fail\s+0\b',s),name
assert '4 passed' in read(b/'workbench.log') and 'Frozen regression complete' in read(b/'pipeline.log')
if sys.argv[1]=='runs':
 ids={'1794796544693'}
 for p in b.glob('*.log'): ids.update(re.findall(r'phase2-isolated-(\d+)',read(p)))
 dump(b/'runs.json',runs); dump(b/'instances.json',sorted(ids)); print(json.dumps(runs)); sys.exit()
if sys.argv[1]=='archive':
 cleanup=data(b/'cleanup.json'); assert cleanup['currentBatchGiteaClosed'] and cleanup['testListenersClosed'] and not cleanup['existingServicesStopped']; out.mkdir(exist_ok=True)
 for p in b.glob('*.log'): shutil.copyfile(p,out/p.name)
 for name in ['source-manifest.json','history.json','browser-current.json','fingerprint.mjs','freeze.mjs','protect.mjs','verify.ps1','finish.py','cleanup.ps1','cleanup.json','runs.json','instances.json']: shutil.copyfile(b/name,out/name)
 for run in runs:
  folder=r/'.runtime'/('phase2-isolated-'+run['instance']); shutil.copyfile(folder/(run['report']+'.json'),out/(run['name']+'.json')); shutil.copyfile(folder/'report.json',out/(run['name']+'-harness.json'))
 for name,instance,report in [('native-initial','1794795542501','independent-discussions-native'),('oauth-initial-failure','1794796544693','independent-discussions-portal'),('oauth-second','1794796634272','independent-discussions-portal')]:
  shutil.copyfile(r/'.runtime'/('phase2-isolated-'+instance)/(report+'.json'),out/(name+'.json'))
 new=data(out/'oauth-final.json')
 summary={'date':'2026-11-16','baseline':'dbdbdc6','planCommit':'f067b4d','testedSourceCommit':source['commit'],'sourceFiles':len(source['files']),'historyFiles':len(history),'rawBytesUnchanged':True,'newTests':47,'relatedTests':520,'services':2530,'typesAndBuild':'PASS','workbench':4,'realRuns':runs,'capabilityCount':84,'newCapabilities':1,'newUi':False,'newScope':False,'newDependencies':False,'newDedicatedSqliteSchema':1,'newTables':6,'localSqlAtomicity':True,'nativeAuthorizationAtomicWithSql':False,'nativeCas':False,'reliableAuditDelivery':False,'globalRateLimitOrDeadline':False,'nonAuthorAcceptance':'PENDING','productionAcceptance':'PENDING','managedBackupIntegration':'PENDING','pushed':False,'merged':False,'deployed':False,'enabledInProduction':False,'newOAuthNativeApiRequests':len(new['nativeApiRequests']),'newOAuthNativeProductWrites':sum(x['method']!='GET' for x in new['nativeApiRequests']),'realRevocations':new['evidence']['actualRevocations'],'offlineBackupRestore':new['evidence']['offlineRestore'],'sqlCounts':new['evidence']['sqlCounts'],'idOnlyAuditEvents':len(new['evidence']['idOnlyAudit']),'nativeInstalledVersion':'28.2.0','independentCoreOnly':True,'remainingF13':['author editing/history','pin/lock/close/hide/restore moderation','category rename/topic move','search/subscriptions/reliable notifications','UI/non-author/production','remaining Wiki capabilities'],'failuresPreserved':['Three initial API tests fail at missing routes 404; downstream assertions were not executed','Core runtime3 pass but TypeScript discriminated union for archive|restore is not narrowed; split variants, retain behavior','Expanded29/31: test cleanup hook removed directories before SQLite close hooks on Windows; register cleanup last, preserve product checks','First real OAuth502: installed native created_at contains +08:00; strict Z-only parser rejected it. Add valid offset/same-instant and invalid calendar tests, normalize exact RFC3339 to UTC; no numeric/time fallback','Pre-freeze Demo test used nonexistent sunrise fixture account, fixed only test account to lin; no product guard relaxed'],'isolationCorrection':'Initial production-path negative tests used inherited campus default during app initialization; existing campus.sqlite last-write remained 2026-11-11, no business commands were executed. Tests now explicitly use memory campus/security stores. No claim of pre-test byte fingerprint for that DB.'}; dump(out/'summary.json',summary)
 (out/'README.md').write_text('# 独立 Discussions 基础证据\n\n受测源码见 source-manifest.json，所有最终native/OAuth运行见runs.json。初始探测/失败均非最终验收。功能和边界见上级2026-11-16-independent-discussions.md及后端契约；仅本地提交，不代表A/C签收、完整F13或生产启用。\n\n所有日志及JSON保留原字节；SHA256SUMS不含自身。没有实际env/ini/数据库/密码/session header归档；文本模式扫描不是普遍秘密证明。769份源码/3494份旧证据由独立manifest核验。新SQLite库需要C单独纳入备份范围。\n',encoding='utf8')
 findings=[]; patterns=[r'gh[pousr]_[A-Za-z0-9]{20,}',r'github_pat_[A-Za-z0-9_]{20,}',r'-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----',r'(?i)Bearer\s+[A-Za-z0-9._-]{24,}',r'(?i)(?:X-CSRF-Token|cookie):\s+[A-Za-z0-9_-]{20,}']
 for p in out.iterdir():
  for pattern in patterns:
   if re.search(pattern,read(p)): findings.append({'file':p.name,'pattern':pattern})
 assert not findings,findings; dump(out/'credential-scan.json',{'passed':True,'findings':findings,'scope':'Text pattern scan only, not universal secrecy proof. No actual env/ini/DB/password/session headers archived.'})
 (out/'SHA256SUMS').write_bytes(''.join(sha(p)+'  '+p.name+'\n' for p in sorted(out.iterdir()) if p.name!='SHA256SUMS').encode()); print('Archived',len(list(out.iterdir())));sys.exit()
if sys.argv[1]=='integrity':
 files=list(out.iterdir()); lines=read(out/'SHA256SUMS').splitlines(); assert len(lines)==len(files)-1
 for line in lines:
  digest,name=line.split('  ',1); assert sha(out/name)==digest,name
 for p in files:
  name=p.relative_to(r).as_posix(); assert subprocess.check_output(['git','show',':'+name])==p.read_bytes(),name; assert 'unset' in subprocess.check_output(['git','check-attr','text','--',name],text=True)
 links=0
 for name in ['docs/backend-independent-discussions.md','docs/plans/2026-11-16-independent-discussions.md','docs/evidence/2026-11-16-independent-discussions.md','docs/backend-ac-handoff.md','docs/backend-b-current-status.md','docs/backend-b-completion-ledger.md','docs/backend-b-remaining-roadmap.md','docs/plans/2026-11-10-b-full-completion.md']:
  p=r/name; s=read(p); s=s if 'independent-discussions' in name else '\n'.join(l for l in s.splitlines() if 'independent-discussions' in l)
  for link in re.findall(r'\]\(([^)]+)\)',s):
   if '://' in link or link.startswith('#'): continue
   assert (p.parent/link.split('#')[0]).resolve().exists(),(name,link); links+=1
 result={'sourceFiles':len(source['files']),'sourceUnchanged':True,'historyFiles':len(history),'historyRawBytesUnchanged':True,'browserRestored':True,'archiveFiles':len(files),'sha256Verified':True,'gitIndexRawBytesEqual':True,'archiveTextUnset':True,'docLinksVerified':links}; dump(b/'integrity.json',result);print(json.dumps(result))
