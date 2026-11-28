from pathlib import Path
import json, hashlib, re, subprocess, shutil, sys
r=Path.cwd(); b=r/'.runtime/b-completion/discussions-history-restore-20261116'; out=r/'docs/evidence/discussions-history-restore-20261116'
def read(p):
    v=p.read_bytes(); return (v.decode('utf-16') if v.startswith((b'\xff\xfe',b'\xfe\xff')) else v.decode('utf-8-sig')).replace('\r\n','\n')
def data(p): return json.loads(read(p))
def sha(p): return hashlib.sha256(p.read_bytes()).hexdigest()
def dump(p,v): p.write_text(json.dumps(v,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
source=data(b/'source-manifest.json'); history=data(b/'history.json')
assert all(sha(r/x['file'])==x['sha256'] for x in source['files'])
assert all(sha(r/x['file'])==x['sha256'] for x in history)
assert (b/'browser-original.json').read_bytes()==(r/'docs/evidence/browser-tests.json').read_bytes()
specs=[('native-final','independent-discussions-native',4),('oauth-final','discussions-history-restore-portal',8),('legacy-search','discussions-search-portal',8),('legacy-organization','discussions-organization-portal',9),('legacy-governance','discussions-governance-portal',10),('legacy-discussions','independent-discussions-portal',8),('legacy-batch-plan','issue-batch-plan-portal',9),('legacy-custom-fields','project-custom-fields-portal',9),('legacy-wiki','wiki-unicode-write-portal',7)]
runs=[]
for name,report,count in specs:
    ids=re.findall(r'phase2-isolated-(\d+)',read(b/(name+'.log'))); assert ids,name
    folder=r/'.runtime'/('phase2-isolated-'+ids[-1]); doc=data(folder/(report+'.json')); assert doc['completed'],name
    assert len(doc['checks'])==count,(name,len(doc['checks']))
    runs.append({'name':name,'instance':ids[-1],'report':report,'groups':len(doc['checks']),'testedSourceCommit':source['commit']})
for name,count in [('unit-frozen.log',62),('related-final.log',726),('full-services.log',2736)]:
    s=read(b/name); assert re.search(r'pass\s+'+str(count)+r'\b',s) and re.search(r'fail\s+0\b',s),name
assert '4 passed' in read(b/'workbench.log') and 'Frozen regression complete' in read(b/'regression.log')
mis=data(b/'harness-misdispatch.json')
if sys.argv[1]=='runs':
    ids={str(mis['instanceId'])}
    for p in b.glob('*.log'): ids.update(re.findall(r'phase2-isolated-(\d+)',read(p)))
    dump(b/'runs.json',runs); dump(b/'instances.json',sorted(ids)); print(json.dumps(runs)); sys.exit()
if sys.argv[1]=='archive':
    cleanup=data(b/'cleanup.json'); assert cleanup['currentBatchGiteaClosed'] and cleanup['testListenersClosed'] and not cleanup['existingServicesStopped']; assert cleanup['forceStoppedProcesses']==[mis['ownTestFixtureProcessId']]; out.mkdir(exist_ok=True)
    for p in b.glob('*.log'): shutil.copyfile(p,out/p.name)
    for name in ['source-manifest.json','history.json','browser-current.json','fingerprint.mjs','freeze.mjs','protect.mjs','verify.ps1','finish.py','cleanup.ps1','cleanup.json','runs.json','instances.json','harness-misdispatch.json']: shutil.copyfile(b/name,out/name)
    for run in runs:
        folder=r/'.runtime'/('phase2-isolated-'+run['instance']); shutil.copyfile(folder/(run['report']+'.json'),out/(run['name']+'.json')); shutil.copyfile(folder/'report.json',out/(run['name']+'-harness.json'))
    initial=re.findall(r'phase2-isolated-(\d+)',read(b/'oauth-initial.log'))[-1]; shutil.copyfile(r/'.runtime'/('phase2-isolated-'+initial)/'discussions-history-restore-portal.json',out/'oauth-initial.json')
    new=data(out/'oauth-final.json'); ev=new['evidence']
    assert new['realOAuth'] and not new['mockedResponses'] and not new['realDatabaseMigrated'] and not new['seededBusinessRows']
    assert all(x['method']=='GET' for x in new['nativeApiRequests'])
    assert ev['actualRevocations']==2 and ev['newVersionPreservesHistory'] and ev['realPreAndPostcommitRevoke'] and ev['actualAnnouncementDowngrade'] and ev['offlineRestore'] and ev['allNativeFixturesPreserved']
    summary={'date':'2026-11-16','baseline':'48ed595','planCommit':'bd541bb','testedSourceCommit':source['commit'],'sourceFiles':len(source['files']),'historyFiles':len(history),'rawBytesUnchanged':True,'newTests':62,'relatedTests':726,'services':2736,'typesAndBuild':'PASS','workbench':4,'realRuns':runs,'capabilityCount':88,'newCapabilities':1,'newUi':False,'newScope':False,'newDependencies':False,'newSchema':False,'schema':2,'authorOnlyTopicAndReplyHistoryRestore':True,'restoreCreatesNewContentVersion':True,'priorHistoryUntouched':True,'replacedCurrentSavedAtomically':True,'adminMayNotImpersonateAuthor':True,'governanceAndRelationshipsPreserved':True,'historyLimitPerTarget':50,'historyBytesPerSpace':33554432,'nativeAuthorizationAtomicWithSql':False,'nativeCas':False,'globalRateLimitOrDeadline':False,'nonAuthorAcceptance':'PENDING','productionAcceptance':'PENDING','managedBackupIntegration':'PENDING','pushed':False,'merged':False,'deployed':False,'enabledInProduction':False,'newOAuthNativeApiRequests':len(new['nativeApiRequests']),'newOAuthNativeProductWrites':0,'realRevocations':ev['actualRevocations'],'offlineRestore':ev['offlineRestore'],'sqlCounts':ev['sqlCounts'],'idOnlyAuditEvents':len(ev['idOnlyAudit']),'restoreAuditEvents':ev['restoreAuditEvents'],'remainingF13':['tags/subscriptions/reliable notifications/report workflow','cross-repository search/full-site index/advanced organization','UI/operations/non-author/production','remaining Wiki capabilities'],'failuresPreserved':['Initial two missing-route404 RED tests; downstream assertions not executed','Pre-freeze harness patch command failed; PowerShell continued into unrecognized-flag default isolated verification. Only its verified own Gitea fixture was stopped. This is not feature acceptance and original log is retained.'],'ownFixtureStop':mis,'preFreezeExploration':'Corrected harness ran oauth-initial eight groups before freeze; all nine final chains rerun on frozen source, not reused as final acceptance'}
    dump(out/'summary.json',summary)
    (out/'README.md').write_text('# 独立 Discussions 作者历史恢复证据\n\n受测源码见source-manifest.json；冻结后九条native/OAuth链见runs.json，原始RED/探索/验证日志不覆盖。只计一个限定闭环87→88，不代表完整F13/全B或非作者/生产签收。\n\n788源码/3728旧证据逐字保全，日志与JSON原字节归档；SHA256SUMS不含自身。无真实env/ini/数据库/密码/session header归档；文本扫描不是普遍秘密证明。复用schema2，恢复以新版本保存，被替换当前正文与旧历史保全。无新迁移/依赖/scope/UI/产品原生写。managed-backup整合/生产容量仍待C，仅本地提交无push/main/部署/启用。\n\n初次harness补丁失败后PowerShell继续，尚未接入的新flag落入不相关默认隔离链。确认其自身fixture身份后停止一个Gitea子进程，相关原日志/说明保留，不计功能验证。未停止任何旧服务；纠正harness后新OAuth探索及所有最终链完整通过。容量和ACK/身份替换故障注入是专项SQL/服务夹具，不冒称真实OAuth制造这些极限。\n',encoding='utf8')
    findings=[]; patterns=[r'gh[pousr]_[A-Za-z0-9]{20,}',r'github_pat_[A-Za-z0-9_]{20,}',r'-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----',r'(?i)Bearer\s+[A-Za-z0-9._-]{24,}',r'(?i)(?:X-CSRF-Token|cookie):\s+[A-Za-z0-9_-]{20,}']
    for p in out.iterdir():
        for pattern in patterns:
            if re.search(pattern,read(p)): findings.append({'file':p.name,'pattern':pattern})
    assert not findings,findings
    dump(out/'credential-scan.json',{'passed':True,'findings':findings,'scope':'Text pattern scan only, not universal secrecy proof. No actual env/ini/DB/password/session headers archived.'})
    (out/'SHA256SUMS').write_bytes(''.join(sha(p)+'  '+p.name+'\n' for p in sorted(out.iterdir()) if p.name!='SHA256SUMS').encode()); print('Archived',len(list(out.iterdir()))); sys.exit()
if sys.argv[1]=='integrity':
    files=list(out.iterdir()); lines=read(out/'SHA256SUMS').splitlines(); assert len(lines)==len(files)-1
    for line in lines:
        digest,name=line.split('  ',1); assert sha(out/name)==digest,name
    for p in files:
        name=p.relative_to(r).as_posix(); assert subprocess.check_output(['git','show',':'+name])==p.read_bytes(),name
        assert 'unset' in subprocess.check_output(['git','check-attr','text','--',name],text=True)
    links=0
    for name in ['docs/backend-discussions-history-restore.md','docs/plans/2026-11-16-discussions-history-restore.md','docs/evidence/2026-11-16-discussions-history-restore.md','docs/backend-ac-handoff.md','docs/backend-b-current-status.md','docs/backend-b-completion-ledger.md','docs/backend-b-remaining-roadmap.md','docs/plans/2026-11-10-b-full-completion.md']:
        p=r/name; s=read(p); s=s if '2026-11-16-discussions-history-restore' in name or name=='docs/backend-discussions-history-restore.md' else '\n'.join(l for l in s.splitlines() if 'discussions-history-restore' in l)
        for link in re.findall(r'\]\(([^)]+)\)',s):
            if '://' in link or link.startswith('#'): continue
            assert (p.parent/link.split('#')[0]).resolve().exists(),(name,link); links+=1
    result={'sourceFiles':len(source['files']),'sourceUnchanged':True,'historyFiles':len(history),'historyRawBytesUnchanged':True,'browserRestored':True,'archiveFiles':len(files),'sha256Verified':True,'gitIndexRawBytesEqual':True,'archiveTextUnset':True,'docLinksVerified':links}; dump(b/'integrity.json',result); print(json.dumps(result))
