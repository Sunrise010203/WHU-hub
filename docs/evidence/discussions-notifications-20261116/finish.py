from pathlib import Path
import json, hashlib, re, subprocess, shutil, sys
r=Path.cwd(); b=r/'.runtime/b-completion/discussions-notifications-20261116'; out=r/'docs/evidence/discussions-notifications-20261116'

def read(p):
    v=p.read_bytes(); return (v.decode('utf-16') if v.startswith((b'\xff\xfe',b'\xfe\xff')) else v.decode('utf-8-sig')).replace('\r\n','\n')
def data(p): return json.loads(read(p))
def sha(p): return hashlib.sha256(p.read_bytes()).hexdigest()
def dump(p,v): p.write_text(json.dumps(v,ensure_ascii=False,indent=2)+'\n',encoding='utf8')

source=data(b/'source-manifest.json'); history=data(b/'history.json')
assert all(sha(r/x['file'])==x['sha256'] for x in source['files'])
assert all(sha(r/x['file'])==x['sha256'] for x in history)
assert (b/'browser-original.json').read_bytes()==(r/'docs/evidence/browser-tests.json').read_bytes()
specs=[('native-final','independent-discussions-native',4),('oauth-final','discussions-notifications-portal',9),('legacy-tags','discussions-tags-portal',9),('legacy-restore','discussions-history-restore-portal',8),('legacy-search','discussions-search-portal',8),('legacy-organization','discussions-organization-portal',9),('legacy-governance','discussions-governance-portal',10),('legacy-discussions','independent-discussions-portal',8),('legacy-batch-plan','issue-batch-plan-portal',9),('legacy-custom-fields','project-custom-fields-portal',9),('legacy-wiki','wiki-unicode-write-portal',7)]
runs=[]
for name,report,count in specs:
    ids=re.findall(r'phase2-isolated-(\d+)',read(b/(name+'.log'))); assert ids,name
    folder=r/'.runtime'/('phase2-isolated-'+ids[-1]); doc=data(folder/(report+'.json')); assert doc['completed'],name
    assert len(doc['checks'])==count,(name,len(doc['checks']))
    runs.append({'name':name,'instance':ids[-1],'report':report,'groups':len(doc['checks']),'testedSourceCommit':source['commit']})
for name,count in [('unit-frozen.log',65),('related-final.log',891),('full-services.log',2901)]:
    s=read(b/name); assert re.search(r'pass\s+'+str(count)+r'\b',s) and re.search(r'fail\s+0\b',s),name
assert '4 passed' in read(b/'workbench.log') and 'Frozen regression complete' in read(b/'regression.log')
assert 'built in' in read(b/'build-final.log') and not read(b/'types-final.log').strip()

if sys.argv[1]=='runs':
    ids=set()
    for p in b.glob('*.log'): ids.update(re.findall(r'phase2-isolated-(\d+)',read(p)))
    dump(b/'runs.json',runs); dump(b/'instances.json',sorted(ids)); print(json.dumps(runs)); sys.exit()

if sys.argv[1]=='archive':
    cleanup=data(b/'cleanup.json'); assert cleanup['currentBatchGiteaClosed'] and cleanup['testListenersClosed'] and not cleanup['existingServicesStopped'] and not cleanup['forceStoppedProcesses']; out.mkdir(exist_ok=True)
    for p in b.glob('*.log'): shutil.copyfile(p,out/p.name)
    for name in ['source-manifest.json','history.json','browser-current.json','fingerprint.mjs','freeze.mjs','protect.mjs','verify.ps1','finish.py','cleanup.ps1','cleanup.json','runs.json','instances.json']: shutil.copyfile(b/name,out/name)
    for run in runs:
        folder=r/'.runtime'/('phase2-isolated-'+run['instance']); shutil.copyfile(folder/(run['report']+'.json'),out/(run['name']+'.json')); shutil.copyfile(folder/'report.json',out/(run['name']+'-harness.json'))
    initial=re.findall(r'phase2-isolated-(\d+)',read(b/'oauth-initial.log'))[-1]; shutil.copyfile(r/'.runtime'/('phase2-isolated-'+initial)/'discussions-notifications-portal.json',out/'oauth-initial.json')
    new=data(out/'oauth-final.json'); ev=new['evidence']
    assert not new['errors'] and ev['quiescedPortalStops']==4
    assert new['realOAuth'] and not new['mockedResponses'] and not new['realDatabaseMigrated'] and not new['seededBusinessRows'] and new['isolatedSchema3To4Migration']
    assert all(x['method']=='GET' for x in new['nativeApiRequests'])
    assert ev['actualRevocations']==5 and ev['offlineExplicitMigration'] and ev['v3OldRowsSha256']['before']==ev['v3OldRowsSha256']['after']
    for field in ['noAutoSubscribeOrBackfill','realPaginationReadStateAndRecipientIsolation','currentHiddenVisibilityAndActualAdmin','unsubResubSelfAndPreferences','actualConcurrentEvent','ownerIndependentlyVerifiedBusinessAndDelivery','realPrePostAndReadRevocations','offlineRestoreAndFlagOffDelivery','allNativeFixturesPreserved']: assert ev[field],field
    summary={'date':'2026-11-16','baseline':'6231ef4','planCommit':'1ea2845','testedSourceCommit':source['commit'],'sourceFiles':len(source['files']),'historyFiles':len(history),'rawBytesUnchanged':True,'newTests':65,'relatedTests':891,'services':2901,'typesAndBuild':'PASS','workbench':4,'realRuns':runs,'capabilityCount':90,'newCapabilities':1,'newUi':False,'newScope':False,'newDependencies':False,'schema':4,'newTables':['discussion_subscriptions','discussion_notifications'],'explicitOfflineUpgradeRequiredForExistingV1V2V3':True,'v3OldRowsSha256':ev['v3OldRowsSha256'],'olderValuesPreservedAndStaleConnectionsFailClosedByServiceFixture':True,'rollingUpgradeSupported':False,'apiFlagOffContinuesExistingSubscriptionDelivery':True,'governanceOffV4FailsClosed':True,'businessAndRecipientRowsCommitTogether':True,'onlyOwnSubscriptionsAndReadState':True,'noAdminInboxOverride':True,'noImplicitAuthorSubscriptionOrBackfill':True,'hiddenTopicReplyParentSuppressionIncludesCounts':True,'eventTextSnapshots':False,'maxSubscribersPerTopic':100,'maxSubscriptionsPerSpace':10000,'maxRetainedRecipientRowsPerSpace':100000,'quotaOverflowRejectsWholeBusinessTransaction':True,'readRowsCountAgainstQuota':True,'retentionExportAndQuotaRecoveryManagement':'PENDING','nativeAuthorizationAtomicWithSql':False,'httpPersistentIdempotency':False,'globalRateLimitOrDeadline':False,'nonAuthorAcceptance':'PENDING','productionAcceptance':'PENDING','managedBackupIntegration':'PENDING','pushed':False,'merged':False,'deployed':False,'enabledInProduction':False,'newOAuthNativeApiRequests':len(new['nativeApiRequests']),'newOAuthNativeProductWrites':0,'realRevocations':ev['actualRevocations'],'actualConcurrentEvent':True,'offlineRestoreAndFlagOffDelivery':True,'sqlCounts':ev['sqlCounts'],'idOnlyAuditEvents':len(ev['idOnlyAudit']),'quiescedPortalStops':ev['quiescedPortalStops'],'preFreezeExplorationNotReusedAsFinalEvidence':True,'failuresPreserved':['Two missing-route404 initial RED tests','Initial first green run had one incorrect fixture expectation: after an intentional self reply, topic.replyCount naturally increased. Added exact pre-reply subscription-only invariance assertion, then expected only replyCount+1 after the self reply. No product assertion weakened.','First dispatch patch asserted an else-if anchor but this branch was first if; patch aborted before writing or launching any verifier. Corrected the exact first-if anchor and checked exit codes before actual OAuth launch.'],'remainingF13':['report workflow','cross-repository discussions search/full-site index/advanced organization','global inbox/mail/mentions/ignore and reliable cross-channel delivery','retention/export/quota recovery, UI/managed backups/non-author/production','remaining Wiki historical content/restore/safe rename capabilities']}
    dump(out/'summary.json',summary)
    (out/'README.md').write_text('# 独立 Discussions 本人订阅与持久站内通知证据\n\n冻结受测源码见source-manifest.json；十一条native/OAuth链见runs.json。65专项/891相关/2901全服务、类型构建/工作台4及全部最终链通过，只计89→90一个集成后端闭环，不是90完整包/完整F13/全B或非作者/生产签收。\n\n798源码/3869旧证据逐字保全，原始日志/JSON和SHA256SUMS随Git。没有真实env/ini/数据库/密码/session header归档；文本模式扫描不保证普遍秘密安全。schema4两新表，现有1/2/3须全停机一致备份和显式升级，不能旧二进制滚动混跑；关入口flag后schema4仍为已存在订阅同事务记录事件，不是停止通知或降级。\n\n保留原始RED、初始测试replyCount假设失败及修正日志；派发脚本首if查找断言在任何源码写入/验证器启动前中止，无误派实例。容量/SQL失败/实际COMMIT ACK丢失和迁移失败由专项fixture证明，不能冒称OAuth或生产负载。实际v3 HTTP数据停机备份→4升级旧行保全、21条实际回复通知分页、本人状态/他人隔离、真实admin隐藏树/计数、终检前真实事件冲突、五次真实撤权、业务与通知owner独立核对及本人状态重新获权核对、新路径恢复/flag关闭持续通知均实际OAuth通过。首次探索不代替最终冻结回归。\n\n100/10000/100000是明确容量非生产SLA，已读也占容量；达到通知上限会整笔拒绝需要新增通知的原业务，不丢消息。保留/导出/配额恢复管理仍缺，C完成运维前不可据此生产启用。没有UI/邮件/跨通道投递/全局收件箱/managed-backup自动整合签收；仅本地提交不push/main/部署或真实库操作。\n',encoding='utf8')
    findings=[]; patterns=[r'gh[pousr]_[A-Za-z0-9]{20,}',r'github_pat_[A-Za-z0-9_]{20,}',r'-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----',r'(?i)Bearer\s+[A-Za-z0-9._-]{24,}',r'(?i)(?:X-CSRF-Token|cookie):\s+[A-Za-z0-9_-]{20,}']
    for p in out.iterdir():
        for pattern in patterns:
            if re.search(pattern,read(p)): findings.append({'file':p.name,'pattern':pattern})
    assert not findings,findings
    dump(out/'credential-scan.json',{'passed':True,'findings':findings,'scope':'Text pattern scan only; no universal secrecy claim. No actual env/ini/DB/password/session headers archived.'})
    (out/'SHA256SUMS').write_bytes(''.join(sha(p)+'  '+p.name+'\n' for p in sorted(out.iterdir()) if p.name!='SHA256SUMS').encode()); print('Archived',len(list(out.iterdir()))); sys.exit()

if sys.argv[1]=='integrity':
    files=list(out.iterdir()); lines=read(out/'SHA256SUMS').splitlines(); assert len(lines)==len(files)-1
    for line in lines:
        digest,name=line.split('  ',1); assert sha(out/name)==digest,name
    for p in files:
        name=p.relative_to(r).as_posix(); assert subprocess.check_output(['git','show',':'+name])==p.read_bytes(),name
        assert 'unset' in subprocess.check_output(['git','check-attr','text','--',name],text=True)
    links=0
    for name in ['docs/backend-discussions-notifications.md','docs/plans/2026-11-16-discussions-notifications.md','docs/evidence/2026-11-16-discussions-notifications.md','docs/backend-ac-handoff.md','docs/backend-b-current-status.md','docs/backend-b-completion-ledger.md','docs/backend-b-remaining-roadmap.md','docs/plans/2026-11-10-b-full-completion.md']:
        p=r/name; s=read(p); s=s if '2026-11-16-discussions-notifications' in name or name=='docs/backend-discussions-notifications.md' else '\n'.join(l for l in s.splitlines() if 'discussions-notifications' in l)
        for link in re.findall(r'\]\(([^)]+)\)',s):
            if '://' in link or link.startswith('#'): continue
            assert (p.parent/link.split('#')[0]).resolve().exists(),(name,link); links+=1
    result={'sourceFiles':len(source['files']),'sourceUnchanged':True,'historyFiles':len(history),'historyRawBytesUnchanged':True,'browserRestored':True,'archiveFiles':len(files),'sha256Verified':True,'gitIndexRawBytesEqual':True,'archiveTextUnset':True,'docLinksVerified':links}; dump(b/'integrity.json',result); print(json.dumps(result))
