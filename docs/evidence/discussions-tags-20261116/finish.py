from pathlib import Path
import json, hashlib, re, subprocess, shutil, sys
r=Path.cwd(); b=r/'.runtime/b-completion/discussions-tags-20261116'; out=r/'docs/evidence/discussions-tags-20261116'
def read(p):
    v=p.read_bytes(); return (v.decode('utf-16') if v.startswith((b'\xff\xfe',b'\xfe\xff')) else v.decode('utf-8-sig')).replace('\r\n','\n')
def data(p): return json.loads(read(p))
def sha(p): return hashlib.sha256(p.read_bytes()).hexdigest()
def dump(p,v): p.write_text(json.dumps(v,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
source=data(b/'source-manifest.json'); history=data(b/'history.json')
assert all(sha(r/x['file'])==x['sha256'] for x in source['files'])
assert all(sha(r/x['file'])==x['sha256'] for x in history)
assert (b/'browser-original.json').read_bytes()==(r/'docs/evidence/browser-tests.json').read_bytes()
specs=[('native-final','independent-discussions-native',4),('oauth-final','discussions-tags-portal',9),('legacy-restore','discussions-history-restore-portal',8),('legacy-search','discussions-search-portal',8),('legacy-organization','discussions-organization-portal',9),('legacy-governance','discussions-governance-portal',10),('legacy-discussions','independent-discussions-portal',8),('legacy-batch-plan','issue-batch-plan-portal',9),('legacy-custom-fields','project-custom-fields-portal',9),('legacy-wiki','wiki-unicode-write-portal',7)]
runs=[]
for name,report,count in specs:
    ids=re.findall(r'phase2-isolated-(\d+)',read(b/(name+'.log'))); assert ids,name
    folder=r/'.runtime'/('phase2-isolated-'+ids[-1]); doc=data(folder/(report+'.json')); assert doc['completed'],name
    assert len(doc['checks'])==count,(name,len(doc['checks']))
    runs.append({'name':name,'instance':ids[-1],'report':report,'groups':len(doc['checks']),'testedSourceCommit':source['commit']})
for name,count in [('unit-frozen.log',100),('related-final.log',826),('full-services.log',2836)]:
    s=read(b/name); assert re.search(r'pass\s+'+str(count)+r'\b',s) and re.search(r'fail\s+0\b',s),name
assert '4 passed' in read(b/'workbench.log') and 'Frozen regression complete' in read(b/'regression.log')
if sys.argv[1]=='runs':
    ids={data(b/'attempt1-failure.json')['instance'].removeprefix('phase2-isolated-')}
    for p in b.glob('*.log'): ids.update(re.findall(r'phase2-isolated-(\d+)',read(p)))
    dump(b/'runs.json',runs); dump(b/'instances.json',sorted(ids)); print(json.dumps(runs)); sys.exit()
if sys.argv[1]=='archive':
    cleanup=data(b/'cleanup.json'); assert cleanup['currentBatchGiteaClosed'] and cleanup['testListenersClosed'] and not cleanup['existingServicesStopped'] and not cleanup['forceStoppedProcesses']; out.mkdir(exist_ok=True)
    for p in b.glob('*.log'): shutil.copyfile(p,out/p.name)
    for name in ['source-manifest.json','history.json','browser-current.json','fingerprint.mjs','freeze.mjs','protect.mjs','verify.ps1','finish.py','cleanup.ps1','cleanup.json','runs.json','instances.json','attempt1-failure.json','attempt1-oauth.json','attempt1-source-manifest.json','attempt1-browser-current.json']: shutil.copyfile(b/name,out/name)
    for run in runs:
        folder=r/'.runtime'/('phase2-isolated-'+run['instance']); shutil.copyfile(folder/(run['report']+'.json'),out/(run['name']+'.json')); shutil.copyfile(folder/'report.json',out/(run['name']+'-harness.json'))
    initial=re.findall(r'phase2-isolated-(\d+)',read(b/'oauth-initial.log'))[-1]; shutil.copyfile(r/'.runtime'/('phase2-isolated-'+initial)/'discussions-tags-portal.json',out/'oauth-initial.json')
    new=data(out/'oauth-final.json'); ev=new['evidence']
    assert not new['errors'] and ev['quiescedPortalStops'] >= 4
    assert new['realOAuth'] and not new['mockedResponses'] and not new['realDatabaseMigrated'] and not new['seededBusinessRows'] and new['isolatedSchema2To3Migration']
    assert all(x['method']=='GET' for x in new['nativeApiRequests'])
    assert ev['actualRevocations']==4 and ev['offlineExplicitMigration'] and ev['v2OldRowsSha256']['before']==ev['v2OldRowsSha256']['after'] and ev['lifecycleAndHistoryPreserved'] and ev['realPaginationAndHiddenIsolation'] and ev['actualConcurrentRename'] and ev['realPreAndPostcommitRevoke'] and ev['offlineRestoreAndFlagOff'] and ev['allNativeFixturesPreserved']
    summary={'date':'2026-11-16','baseline':'73f571f','planCommit':'1e7a8e2','productImplementationCommit':'4c081d4','browserLifecycleFixCommit':'c6d7caa','testedSourceCommit':source['commit'],'sourceFiles':len(source['files']),'historyFiles':len(history),'rawBytesUnchanged':True,'newTests':100,'relatedTests':826,'services':2836,'typesAndBuild':'PASS','workbench':4,'realRuns':runs,'capabilityCount':89,'newCapabilities':1,'newUi':False,'newScope':False,'newDependencies':False,'newSchema':True,'schema':3,'newTables':['discussion_tags','discussion_topic_tags'],'explicitOfflineUpgradeRequiredForExistingV1V2':True,'v2OldRowsSha256':ev['v2OldRowsSha256'],'v1OldValuesPreservedByServiceFixture':True,'staleV2ConnectionsFailClosed':True,'rollingUpgradeSupported':False,'tagFlagOffNewBinaryPreservesReadMetadataAndOldWrites':True,'governanceOffV3FailsClosed':True,'adminTaxonomyAndAuthorOrAdminClassification':True,'completeAndFilterBeforeTextBudget':True,'maxTagsIncludingArchivedPerSpace':100,'maxTagsPerTopic':10,'tagNamePartOfFullText':False,'contentVersionAndHistoryUnaffectedByTagOperations':True,'nativeAuthorizationAtomicWithSql':False,'nativeCas':False,'globalRateLimitOrDeadline':False,'nonAuthorAcceptance':'PENDING','productionAcceptance':'PENDING','managedBackupIntegration':'PENDING','pushed':False,'merged':False,'deployed':False,'enabledInProduction':False,'newOAuthNativeApiRequests':len(new['nativeApiRequests']),'newOAuthNativeProductWrites':0,'realRevocations':ev['actualRevocations'],'realConcurrentRenameBeforeFinalRead':ev['actualConcurrentRename'],'offlineRestoreAndFlagOff':ev['offlineRestoreAndFlagOff'],'sqlCounts':ev['sqlCounts'],'idOnlyAuditEvents':len(ev['idOnlyAudit']),'tagAuditEvents':ev['tagAuditEvents'],'quiescedPortalStops':ev['quiescedPortalStops'],'firstFrozenAttempt':data(b/'attempt1-failure.json'),'firstFrozenPassesReusedAsAcceptance':False,'remainingF13':['subscriptions/reliable notifications/report workflow','cross-repository search/full-site index/advanced organization','UI/operations/non-author/production','remaining Wiki capabilities'],'failuresPreserved':['Two initial missing-route404 RED tests','First store run had two Windows EPERM cleanup-hook-order failures after functional checks; callbacks reordered to close all SQLite handles before removing new test directories. Original failed fixture directories remain ignored under .runtime, not packaged.','Old unsupported-schema99 test rejected but with incorrect shape-error classification due to >=2 history-table inference; inference now explicitly recognizes 2/3. No old assertion was weakened.'],'firstFrozenFailure':'All eight tag business groups passed but a browser CSS preload error failed the final assertion. Asset exists in build. Browser contexts now close before test app stops and every login waits networkidle; errors assertion not weakened. All tests and ten chains rerun on c6d7caa, no first-attempt green reused.','preFreezeExploration':'oauth-initial passed nine groups; final frozen verifier strengthens flag-off search to require exact total1 and exact persisted tags, with no optional fallback. All ten final chains rerun on frozen source.'}
    dump(out/'summary.json',summary)
    (out/'README.md').write_text('# 独立 Discussions schema3 标签与组合筛选证据\n\n受测源码见source-manifest.json；冻结后十条native/OAuth链见runs.json。100专项/826相关/2836服务、类型构建/工作台4和所有最终链全部通过。只计一个限定闭环88→89，不代表完整F13/全B或非作者/生产签收。\n\n793源码/3790旧证据逐字保全，日志与JSON原字节归档，SHA256SUMS不含自身。无真实env/ini/数据库/密码/session header归档；文本扫描不是普遍秘密证明。新schema3两表，已有v1/v2必须全停机一致备份和显式升级，不支持旧二进制滚动混跑；关tags后本版本仍理解3并保留标签投影和旧业务写，关governance仍全部fail closed。\n\n保留原始RED、两个Windows fixture清理顺序失败、未知schema99错误分类回归失败及修正后日志；首冻结CSS预加载错误原日志/报告/源码manifest完整保留，断言不削弱，浏览器context先关闭、login等networkidle后重新冻结全套重跑。容量/ACK/DDL失败注入是专项SQL/服务夹具，不冒称OAuth。新真实OAuth由实际v2 HTTP业务数据停机备份/显式升级3，逐项旧行保全、标签生命周期/21条实际分页/组合筛选/最终HTTP更名冲突/四次真实撤权/新路径恢复与flag关闭兼容均通过。初次探索不代替最终冻结证明。仅本地提交不push/main/部署/启用；managed-backup/生产容量与非作者仍待C。\n',encoding='utf8')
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
    for name in ['docs/backend-discussions-tags.md','docs/plans/2026-11-16-discussions-tags.md','docs/evidence/2026-11-16-discussions-tags.md','docs/backend-ac-handoff.md','docs/backend-b-current-status.md','docs/backend-b-completion-ledger.md','docs/backend-b-remaining-roadmap.md','docs/plans/2026-11-10-b-full-completion.md']:
        p=r/name; s=read(p); s=s if '2026-11-16-discussions-tags' in name or name=='docs/backend-discussions-tags.md' else '\n'.join(l for l in s.splitlines() if 'discussions-tags' in l)
        for link in re.findall(r'\]\(([^)]+)\)',s):
            if '://' in link or link.startswith('#'): continue
            assert (p.parent/link.split('#')[0]).resolve().exists(),(name,link); links+=1
    result={'sourceFiles':len(source['files']),'sourceUnchanged':True,'historyFiles':len(history),'historyRawBytesUnchanged':True,'browserRestored':True,'archiveFiles':len(files),'sha256Verified':True,'gitIndexRawBytesEqual':True,'archiveTextUnset':True,'docLinksVerified':links}; dump(b/'integrity.json',result); print(json.dumps(result))
