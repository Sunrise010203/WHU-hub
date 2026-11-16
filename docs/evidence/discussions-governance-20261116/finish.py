from pathlib import Path
import json, hashlib, re, subprocess, shutil, sys
r=Path.cwd(); b=r/'.runtime/b-completion/discussions-governance-20261116'; out=r/'docs/evidence/discussions-governance-20261116'
def read(p):
    v=p.read_bytes(); return (v.decode('utf-16') if v.startswith((b'\xff\xfe',b'\xfe\xff')) else v.decode('utf-8-sig')).replace('\r\n','\n')
def data(p): return json.loads(read(p))
def sha(p): return hashlib.sha256(p.read_bytes()).hexdigest()
def dump(p,v): p.write_text(json.dumps(v,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
source=data(b/'source-manifest.json'); history=data(b/'history.json')
assert all(sha(r/x['file'])==x['sha256'] for x in source['files'])
assert all(sha(r/x['file'])==x['sha256'] for x in history)
assert (b/'browser-original.json').read_bytes()==(r/'docs/evidence/browser-tests.json').read_bytes()
specs=[('native-final','independent-discussions-native',4),('oauth-final','discussions-governance-portal',10),('legacy-discussions','independent-discussions-portal',8),('legacy-batch-plan','issue-batch-plan-portal',9),('legacy-custom-fields','project-custom-fields-portal',9),('legacy-wiki','wiki-unicode-write-portal',7)]
runs=[]
for name,report,count in specs:
    ids=re.findall(r'phase2-isolated-(\d+)',read(b/(name+'.log'))); assert ids,name
    folder=r/'.runtime'/('phase2-isolated-'+ids[-1]); doc=data(folder/(report+'.json')); assert doc['completed'],name
    assert len(doc['checks'])==count,(name,len(doc['checks']))
    runs.append({'name':name,'instance':ids[-1],'report':report,'groups':len(doc['checks']),'testedSourceCommit':source['commit']})
for name,count in [('unit-frozen.log',42),('related-final.log',562),('full-services.log',2572)]:
    s=read(b/name); assert re.search(r'pass\s+'+str(count)+r'\b',s) and re.search(r'fail\s+0\b',s),name
assert '4 passed' in read(b/'workbench.log') and 'Frozen regression complete' in read(b/'regression.log')
if sys.argv[1]=='runs':
    ids=set()
    for p in b.glob('*.log'): ids.update(re.findall(r'phase2-isolated-(\d+)',read(p)))
    dump(b/'runs.json',runs); dump(b/'instances.json',sorted(ids)); print(json.dumps(runs)); sys.exit()
if sys.argv[1]=='archive':
    cleanup=data(b/'cleanup.json'); assert cleanup['currentBatchGiteaClosed'] and cleanup['testListenersClosed'] and not cleanup['existingServicesStopped']; out.mkdir(exist_ok=True)
    for p in b.glob('*.log'): shutil.copyfile(p,out/p.name)
    for name in ['source-manifest.json','history.json','browser-current.json','fingerprint.mjs','freeze.mjs','protect.mjs','verify.ps1','finish.py','cleanup.ps1','cleanup.json','runs.json','instances.json']: shutil.copyfile(b/name,out/name)
    for run in runs:
        folder=r/'.runtime'/('phase2-isolated-'+run['instance']); shutil.copyfile(folder/(run['report']+'.json'),out/(run['name']+'.json')); shutil.copyfile(folder/'report.json',out/(run['name']+'-harness.json'))
    shutil.copyfile(r/'.runtime/phase2-isolated-1794798885304/discussions-governance-portal.json',out/'oauth-initial.json')
    new=data(out/'oauth-final.json')
    assert new['realOAuth'] and not new['mockedResponses'] and not new['realDatabaseMigrated']
    assert all(x['method']=='GET' for x in new['nativeApiRequests'])
    assert new['evidence']['actualRevocations']==2 and new['evidence']['explicitOfflineUpgrade'] and new['evidence']['offlineV2Restore']
    summary={'date':'2026-11-16','baseline':'115e055','planCommit':'18ff591','testedSourceCommit':source['commit'],'sourceFiles':len(source['files']),'historyFiles':len(history),'rawBytesUnchanged':True,'newTests':42,'relatedTests':562,'services':2572,'typesAndBuild':'PASS','workbench':4,'realRuns':runs,'capabilityCount':85,'newCapabilities':1,'newUi':False,'newScope':False,'newDependencies':False,'schema':2,'explicitOfflineUpgradeOnly':True,'oldBinaryRollingUpgradeSafe':False,'governanceOffV2FailClosed':True,'schemaCommitAckLossRequiresOfflineInspection':True,'localSqlAtomicity':True,'nativeAuthorizationAtomicWithSql':False,'nativeCas':False,'reliableAuditDelivery':False,'globalRateLimitOrDeadline':False,'nonAuthorAcceptance':'PENDING','productionAcceptance':'PENDING','managedBackupIntegration':'PENDING','pushed':False,'merged':False,'deployed':False,'enabledInProduction':False,'newOAuthNativeApiRequests':len(new['nativeApiRequests']),'newOAuthNativeProductWrites':0,'realRevocations':new['evidence']['actualRevocations'],'offlineV2Restore':new['evidence']['offlineV2Restore'],'sqlCounts':new['evidence']['sqlCounts'],'idOnlyAuditEvents':len(new['evidence']['idOnlyAudit']),'remainingF13':['category rename/topic move','search/tags/subscriptions/reliable notifications','report workflow/history restoration','UI/operations/non-author/production','remaining Wiki capabilities'],'failuresPreserved':['Initial three missing-route404 RED tests; downstream assertions were not executed'],'preFreezeExploration':'oauth-initial passed ten groups before final constructor schema COMMIT acknowledgement-loss correction; not final acceptance','migrationAckLossTest':'Actual migration COMMIT followed by thrown acknowledgement; schema2 and original content persist; no rollback claim'}
    dump(out/'summary.json',summary)
    (out/'README.md').write_text('# Discussions 作者历史与可逆治理证据\n\n受测源码见source-manifest.json，冻结后六条native/OAuth链见runs.json。初始RED与pre-freeze OAuth不是最终验收。契约与回执见上级backend-discussions-governance.md及2026-11-16-discussions-governance.md。只计一个限定闭环84→85，不代表完整F13、全B或非作者/生产签收。\n\n774源码/3555旧证据逐字保全；日志/JSON按原字节保存，SHA256SUMS不含自身。没有实际env/ini/数据库/密码/session header归档；文本模式扫描不是普遍秘密证明。schema2必须停全部旧进程并离线备份后显式升级，不能旧二进制滚动混跑；关闭治理后v2业务503，新库managed-backup集成待C。仅本地提交，无push/main/部署/启用。\n',encoding='utf8')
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
    for name in ['docs/backend-discussions-governance.md','docs/plans/2026-11-16-discussions-governance.md','docs/evidence/2026-11-16-discussions-governance.md','docs/backend-ac-handoff.md','docs/backend-b-current-status.md','docs/backend-b-completion-ledger.md','docs/backend-b-remaining-roadmap.md','docs/plans/2026-11-10-b-full-completion.md']:
        p=r/name; s=read(p); s=s if '2026-11-16-discussions-governance' in name or name=='docs/backend-discussions-governance.md' else '\n'.join(l for l in s.splitlines() if 'discussions-governance' in l)
        for link in re.findall(r'\]\(([^)]+)\)',s):
            if '://' in link or link.startswith('#'): continue
            assert (p.parent/link.split('#')[0]).resolve().exists(),(name,link); links+=1
    result={'sourceFiles':len(source['files']),'sourceUnchanged':True,'historyFiles':len(history),'historyRawBytesUnchanged':True,'browserRestored':True,'archiveFiles':len(files),'sha256Verified':True,'gitIndexRawBytesEqual':True,'archiveTextUnset':True,'docLinksVerified':links}; dump(b/'integrity.json',result); print(json.dumps(result))
