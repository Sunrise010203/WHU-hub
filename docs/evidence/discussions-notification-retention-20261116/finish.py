from pathlib import Path
import json, hashlib, re, subprocess, shutil, sys

r = Path.cwd()
b = r / '.runtime/b-completion/discussions-notification-retention-20261116'
out = r / 'docs/evidence/discussions-notification-retention-20261116'

def read(p):
    raw = p.read_bytes()
    return (raw.decode('utf-16') if raw.startswith((b'\xff\xfe', b'\xfe\xff')) else raw.decode('utf-8-sig')).replace('\r\n', '\n')

def data(p): return json.loads(read(p))
def sha(p): return hashlib.sha256(p.read_bytes()).hexdigest()
def dump(p, v): p.write_text(json.dumps(v, ensure_ascii=False, indent=2) + '\n', encoding='utf8')

source, history = data(b / 'source-manifest.json'), data(b / 'history.json')
assert all(sha(r / x['file']) == x['sha256'] for x in source['files'])
assert all(sha(r / x['file']) == x['sha256'] for x in history)
assert (b / 'browser-original.json').read_bytes() == (r / 'docs/evidence/browser-tests.json').read_bytes()
specs = [('native-final', 'independent-discussions-native', 4), ('oauth-final', 'discussions-notification-retention-portal', 16), ('legacy-cleanup', 'discussions-notification-cleanup-portal', 13), ('legacy-notifications', 'discussions-notifications-portal', 9), ('legacy-tags', 'discussions-tags-portal', 9), ('legacy-restore', 'discussions-history-restore-portal', 8), ('legacy-search', 'discussions-search-portal', 8), ('legacy-organization', 'discussions-organization-portal', 9), ('legacy-governance', 'discussions-governance-portal', 10), ('legacy-discussions', 'independent-discussions-portal', 8), ('legacy-batch-plan', 'issue-batch-plan-portal', 9), ('legacy-custom-fields', 'project-custom-fields-portal', 9), ('legacy-wiki', 'wiki-unicode-write-portal', 7)]
runs = []
for name, report, count in specs:
    ids = re.findall(r'phase2-isolated-(\d+)', read(b / (name + '.log')))
    assert ids, name
    folder = r / '.runtime' / ('phase2-isolated-' + ids[-1])
    doc = data(folder / (report + '.json'))
    assert doc['completed'] and len(doc['checks']) == count, name
    runs.append({'name': name, 'instance': ids[-1], 'report': report, 'groups': count, 'testedSourceCommit': source['commit']})
for name, count in [('unit-frozen.log', 32), ('related-final.log', 959), ('full-services.log', 2962)]:
    text = read(b / name)
    assert re.search(r'pass\s+' + str(count) + r'\b', text) and re.search(r'fail\s+0\b', text), name
assert '4 passed' in read(b / 'workbench.log')
assert 'Frozen regression complete' in read(b / 'regression.log')
assert 'built in' in read(b / 'build-final.log') and not read(b / 'types-final.log').strip()

if sys.argv[1] == 'runs':
    ids = set()
    for p in b.glob('*.log'): ids.update(re.findall(r'phase2-isolated-(\d+)', read(p)))
    for report in (r / '.runtime').glob('phase2-isolated-*/discussions-notification-retention-portal.json'): ids.add(report.parent.name.removeprefix('phase2-isolated-'))
    ids.update(data(b / 'extra-instances.json'))
    dump(b / 'runs.json', runs)
    dump(b / 'instances.json', sorted(ids))
    print('Verified', len(runs), 'frozen runs;', len(ids), 'isolated instances')
    sys.exit()

if sys.argv[1] == 'archive':
    clean = data(b / 'cleanup.json')
    assert clean['currentBatchGiteaClosed'] and clean['testListenersClosed'] and not clean['existingServicesStopped'] and not clean['forceStoppedProcesses']
    out.mkdir(exist_ok=False)
    for p in b.glob('*.log'): shutil.copyfile(p, out / p.name)
    for name in ['source-manifest.json', 'history.json', 'browser-current.json', 'fingerprint.mjs', 'freeze.mjs', 'protect.mjs', 'verify.ps1', 'finish.py', 'cleanup.ps1', 'cleanup.json', 'runs.json', 'instances.json', 'update-docs.py', 'pre-refreeze-source-manifest.json', 'pre-refreeze-browser-current.json', 'pre-refreeze-governance-failure.json', 'extra-instances.json']:
        shutil.copyfile(b / name, out / name)
    for run in runs:
        folder = r / '.runtime' / ('phase2-isolated-' + run['instance'])
        shutil.copyfile(folder / (run['report'] + '.json'), out / (run['name'] + '.json'))
        shutil.copyfile(folder / 'report.json', out / (run['name'] + '-harness.json'))
    main = next(run for run in runs if run['name'] == 'oauth-final')
    folder = r / '.runtime' / ('phase2-isolated-' + main['instance'])
    for name in ['plan', 'notifications', 'receipt']: shutil.copyfile(folder / 'notification-retention' / (name + '.json'), out / ('retention-' + name + '.json'))
    initial = [p for p in (r / '.runtime').glob('phase2-isolated-*/discussions-notification-retention-portal.json') if p.parent != folder]
    for i, p in enumerate(sorted(initial)): shutil.copyfile(p, out / ('exploration-' + str(i + 1) + '.json'))
    doc = data(out / 'oauth-final.json'); ev = doc['evidence']; retention = ev['retention']
    assert doc['realOAuth'] and not doc['mockedResponses'] and not doc['seededBusinessRows'] and not doc['realDatabaseMigrated'] and not doc['errors']
    assert ev['actualRevocations'] == 8 and ev['quiescedPortalStops'] == 7 and all(x['method'] == 'GET' for x in doc['nativeApiRequests'])
    assert retention['selectedRows'] == 28 and retention['preview']['totalRows'] == 28 and retention['verified']['sourceGenerationMatches'] and not retention['verified']['automaticAdoption']
    for key in ['explicitlyAllStatesAndHiddenRecipients', 'realNativeRevocation', 'noOnlineAdminInboxOverride', 'candidateExplicitStartupAndResumedFanout', 'offlineRestoreAndFlagOffContinuation']: assert retention[key], key
    assert ev['sqlCounts']['notifications'] == 3 and len(ev['idOnlyAudit']) == 69
    governance = data(out / 'legacy-governance.json'); assert not governance['errors'] and governance['evidence']['quiescedPortalStops'] == 4
    summary = {'date': '2026-11-16', 'baseline': 'a0fea90', 'planCommit': 'ebc8c7a', 'testedSourceCommit': source['commit'], 'frozenSourceFiles': len(source['files']), 'historyFiles': len(history), 'historyRawBytesUnchanged': True, 'newTests': 32, 'relatedTests': 959, 'services': 2962, 'typesAndBuild': 'PASS', 'workbench': 4, 'realRuns': runs, 'newCapabilities': 1, 'capabilityCount': 92, 'fullF13OrFullBComplete': False, 'schema': 4, 'newMigration': False, 'newTables': [], 'newFlags': [], 'newScopes': False, 'newDependencies': False, 'newUi': False, 'newCommand': 'ops:discussions:retention plan/apply/verify', 'operatorAuthority': 'local protected filesystem; not online repo admin or OAuth impersonation', 'originalDatabaseOpenedReadOnly': True, 'inPlaceDeleteOrAutomaticAdoption': False, 'completeSnapshotAndIdOnlyExportBeforeCandidate': True, 'fullShaConfirmation': True, 'exactExpectedCandidateGenerationRecomputed': True, 'receiptHashesAloneTrusted': False, 'originalPathAndAllTableSourceGenerationChecked': True, 'stoppedFlagIsAttestationNotDetection': True, 'atomicFilesystemAdoptionOrRestartPrevention': False, 'privateArtifactAclVerifiedByTool': False, 'explicitReadAndAllPolicies': True, 'hiddenInaccessibleAndDisabledSpaceRowsSupported': True, 'maxRetainedRowsPerSpace': 100000, 'fullQuotaCandidateAdoptionThenFanout': 'service fixture; not OAuth or production load', 'newManagedDatabaseKey': 'DISCUSSIONS_DB_PATH', 'configuredFlagOffDatabaseIncluded': True, 'realSchema4ManagedBackupAndRestore': 'service fixture with non-native Gitea marker; not full-site native disaster recovery', 'productionFeatureApprovalExpanded': False, 'nativeAtomicWithSqlOrAudit': False, 'persistentHttpIdempotency': False, 'automaticRetentionScheduler': False, 'wholeSiteManagedBackupSignoff': 'PENDING', 'productionAclDiskLoadStopAdoptSignoff': 'PENDING', 'nonAuthorAcceptance': 'PENDING', 'pushed': False, 'merged': False, 'deployed': False, 'productionEnabled': False, 'newOAuthNativeApiRequests': len(doc['nativeApiRequests']), 'newOAuthNativeProductWrites': 0, 'actualRevocations': ev['actualRevocations'], 'quiescedPortalStops': ev['quiescedPortalStops'], 'idOnlyHttpAuditEvents': len(ev['idOnlyAudit']), 'offlineRetentionReceiptIsSeparateFromHttpAudit': True, 'realOAuthRetentionSelectedRows': 28, 'realOAuthFinalNotifications': 3, 'sqlCounts': ev['sqlCounts'], 'failuresPreserved': ['RED: missing retention module.', 'First real OAuth attempt: node:sqlite returns null-prototype rows but spread-created expected space rows are ordinary objects. All data values matched; corrected exact JSON field comparison for expected revision+1. Kept the failure log and incomplete report; no product invariant weakened.', 'First frozen regression stopped at old governance pageerror: CSS preload after portal closure while browser contexts remained alive. Asset existed; fixed login network-idle and close all contexts before every offline stop, kept error assertion. Refroze source and reran all final gates, never reused old passing gates.', 'New fault fixtures additionally assert6 candidate rows after DELETE/revision rollback versus3 after actually committed ACK loss; no dependency on newer DatabaseSync.isTransaction property.'], 'remaining': ['production ACL/disk/load/continuous stop-and-adopt and non-author signoff', 'whole-site backup review and other independent persistent stores', 'automatic retention scheduling and offboarded subscription lifecycle', 'report workflow/cross-repository discussion search/advanced organization', 'global inbox/mail/mentions/ignore/reliable cross-channel delivery', 'UI/Wiki and all remaining F-domain requirements']}
    dump(out / 'summary.json', summary)
    (out / 'README.md').write_text('# Discussions 受保护通知保留与恢复候选证据\n\n32新增专项/959相关/2962全服务、类型构建/工作台4及十三条冻结native/OAuth链全部通过。801冻结源码/4012旧证据逐字保全，累计91→92限定子项，非完整F13/全B。\n\n新真实OAuth16组含原通知/本人清理和3组离线保留验收；8次真实撤权，28条实际HTTP产生的通知在隐藏/撤权后导出和候选清理，原库不变，新路径启动并继续投递，离线恢复/flag关闭后原事件不复活。69条ID-only HTTP审计；离线操作另有明确receipt，不冒称HTTP/native审计。产品原生全GET，无页面错误。\n\n100000满额/SQL与ACK/receipt故障、篡改和伪造receipt、WAL读取/双代际、真实CLI及schema4 managed-backup恢复由service fixture证明，非OAuth/生产负载或完整原生Gitea灾难恢复。stopped是操作人声明，不是检测/维护锁；verify只比较当时的原路径全表代际，不原子换文件。\n\n归档中的retention-plan/notifications/receipt.json仅来自隔离测试fixture。没有真实env/ini/数据库/密码/session header；完整before.sqlite含私密正文，绝不随Git归档。保留RED和首轮OAuth null-prototype期望错误及修复前不完整报告，不复用探索作为最终证据。SHA和Git索引原字节校验；文本扫描不是普遍秘密安全证明。\n\n代码纳入DISCUSSIONS_DB_PATH的managed-backup覆盖，但不批准未审查生产feature flags。ACL/磁盘负载/持续停写与实际采用/全站备份/非作者签收及其它F域仍待。仅本地提交不push/main/部署/启用/真实库操作，学校SSO排除，全B目标active。\n', encoding='utf8')
    findings = []
    for p in out.iterdir():
        for pattern in [r'gh[pousr]_[A-Za-z0-9]{20,}', r'github_pat_[A-Za-z0-9_]{20,}', r'-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----', r'(?i)Bearer\s+[A-Za-z0-9._-]{24,}', r'(?i)(?:X-CSRF-Token|cookie):\s+[A-Za-z0-9_-]{20,}']:
            if re.search(pattern, read(p)): findings.append({'file': p.name, 'pattern': pattern})
    assert not findings, findings
    dump(out / 'credential-scan.json', {'passed': True, 'findings': findings, 'scope': 'Text patterns only; no universal secrecy claim. All operator JSONs are isolated fixtures, no real env/ini/DB/password/session headers.'})
    (out / 'SHA256SUMS').write_bytes(''.join(sha(p) + '  ' + p.name + '\n' for p in sorted(out.iterdir()) if p.name != 'SHA256SUMS').encode())
    print('Archived', len(list(out.iterdir())), 'files')
    sys.exit()

if sys.argv[1] == 'integrity':
    files = list(out.iterdir()); lines = read(out / 'SHA256SUMS').splitlines()
    assert len(lines) == len(files) - 1
    for line in lines:
        digest, name = line.split('  ', 1)
        assert sha(out / name) == digest, name
    for p in files:
        name = p.relative_to(r).as_posix()
        assert subprocess.check_output(['git', 'show', ':' + name]) == p.read_bytes(), name
        assert 'unset' in subprocess.check_output(['git', 'check-attr', 'text', '--', name], text=True)
    links = 0
    for name in ['docs/backend-discussions-notification-retention.md', 'docs/plans/2026-11-16-discussions-notification-retention.md', 'docs/evidence/2026-11-16-discussions-notification-retention.md', 'docs/backend-discussions-notifications.md', 'docs/backend-discussions-notification-cleanup.md', 'docs/backend-ac-handoff.md', 'docs/backend-b-current-status.md', 'docs/backend-b-completion-ledger.md', 'docs/backend-b-remaining-roadmap.md', 'docs/plans/2026-11-10-b-full-completion.md']:
        p = r / name; text = read(p)
        if 'discussions-notification-retention' not in name: text = '\n'.join(line for line in text.splitlines() if 'discussions-notification-retention' in line)
        for link in re.findall(r'\]\(([^)]+)\)', text):
            if '://' in link or link.startswith('#'): continue
            assert (p.parent / link.split('#')[0]).resolve().exists(), (name, link)
            links += 1
    result = {'frozenSourceFiles': len(source['files']), 'sourceUnchanged': True, 'historyFiles': len(history), 'historyRawBytesUnchanged': True, 'browserRestored': True, 'archiveFiles': len(files), 'sha256Verified': True, 'gitIndexRawBytesEqual': True, 'archiveTextUnset': True, 'docLinksVerified': links}
    dump(b / 'integrity.json', result); print(json.dumps(result))

