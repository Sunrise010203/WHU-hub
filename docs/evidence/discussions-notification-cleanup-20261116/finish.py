from pathlib import Path
import json, hashlib, re, subprocess, shutil, sys

r = Path.cwd()
b = r / '.runtime/b-completion/discussions-notification-cleanup-20261116'
out = r / 'docs/evidence/discussions-notification-cleanup-20261116'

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
specs = [('native-final', 'independent-discussions-native', 4), ('oauth-final', 'discussions-notification-cleanup-portal', 13), ('legacy-notifications', 'discussions-notifications-portal', 9), ('legacy-tags', 'discussions-tags-portal', 9), ('legacy-restore', 'discussions-history-restore-portal', 8), ('legacy-search', 'discussions-search-portal', 8), ('legacy-organization', 'discussions-organization-portal', 9), ('legacy-governance', 'discussions-governance-portal', 10), ('legacy-discussions', 'independent-discussions-portal', 8), ('legacy-batch-plan', 'issue-batch-plan-portal', 9), ('legacy-custom-fields', 'project-custom-fields-portal', 9), ('legacy-wiki', 'wiki-unicode-write-portal', 7)]
runs = []
for name, report, count in specs:
    ids = re.findall(r'phase2-isolated-(\d+)', read(b / (name + '.log')))
    assert ids, name
    folder = r / '.runtime' / ('phase2-isolated-' + ids[-1])
    doc = data(folder / (report + '.json'))
    assert doc['completed'] and len(doc['checks']) == count, name
    runs.append({'name': name, 'instance': ids[-1], 'report': report, 'groups': count, 'testedSourceCommit': source['commit']})
for name, count in [('unit-frozen.log', 29), ('related-final.log', 920), ('full-services.log', 2930)]:
    text = read(b / name)
    assert re.search(r'pass\s+' + str(count) + r'\b', text) and re.search(r'fail\s+0\b', text), name
assert '4 passed' in read(b / 'workbench.log')
assert data(b / 'regression-result.json')['exit_code'] == 0
assert 'Frozen regression complete' in data(b / 'regression-result.json')['output']
assert 'built in' in read(b / 'build-final.log') and not read(b / 'types-final.log').strip()

if sys.argv[1] == 'runs':
    ids = set()
    for p in b.glob('*.log'): ids.update(re.findall(r'phase2-isolated-(\d+)', read(p)))
    dump(b / 'runs.json', runs)
    dump(b / 'instances.json', sorted(ids))
    print('Verified', len(runs), 'frozen runs;', len(ids), 'isolated instances')
    sys.exit()

if sys.argv[1] == 'archive':
    clean = data(b / 'cleanup.json')
    assert clean['currentBatchGiteaClosed'] and clean['testListenersClosed'] and not clean['existingServicesStopped'] and not clean['forceStoppedProcesses']
    out.mkdir(exist_ok=False)
    for p in b.glob('*.log'): shutil.copyfile(p, out / p.name)
    for name in ['source-manifest.json', 'history.json', 'browser-current.json', 'fingerprint.mjs', 'freeze.mjs', 'protect.mjs', 'verify.ps1', 'finish.py', 'cleanup.ps1', 'cleanup.json', 'runs.json', 'instances.json', 'regression-result.json', 'update-docs.py']:
        shutil.copyfile(b / name, out / name)
    for run in runs:
        folder = r / '.runtime' / ('phase2-isolated-' + run['instance'])
        shutil.copyfile(folder / (run['report'] + '.json'), out / (run['name'] + '.json'))
        shutil.copyfile(folder / 'report.json', out / (run['name'] + '-harness.json'))
    initial = re.findall(r'phase2-isolated-(\d+)', read(b / 'oauth-initial.log'))[-1]
    shutil.copyfile(r / '.runtime' / ('phase2-isolated-' + initial) / 'discussions-notification-cleanup-portal.json', out / 'oauth-initial.json')
    doc = data(out / 'oauth-final.json')
    ev = doc['evidence']
    assert doc['realOAuth'] and not doc['mockedResponses'] and not doc['seededBusinessRows'] and not doc['realDatabaseMigrated'] and not doc['errors']
    assert ev['actualRevocations'] == 7 and ev['quiescedPortalStops'] == 4
    assert all(x['method'] == 'GET' for x in doc['nativeApiRequests'])
    for field in ['cleanupHiddenAdminNoBypass', 'realCleanupPrePostRevocations', 'cleanupConcurrentEventConflict', 'cleanupOfflineRestorePreservedDeletion', 'offlineRestoreAndFlagOffDelivery', 'allNativeFixturesPreserved']:
        assert ev[field], field
    assert len(ev['explicitReadUnreadCleanup']) == 2 and len(ev['cleanupRemovedIds']) == 3
    summary = {'date': '2026-11-16', 'baseline': '62594ba', 'planCommit': '635bad1', 'testedSourceCommit': source['commit'], 'frozenSourceFiles': len(source['files']), 'historyFiles': len(history), 'historyRawBytesUnchanged': True, 'newTests': 29, 'relatedTests': 920, 'services': 2930, 'typesAndBuild': 'PASS', 'workbench': 4, 'realRuns': runs, 'newCapabilities': 1, 'capabilityCount': 91, 'fullF13OrFullBComplete': False, 'schema': 4, 'newMigration': False, 'newTables': [], 'newFlags': [], 'newScopes': False, 'newDependencies': False, 'newUi': False, 'onlyOwnCurrentlyVisibleSelectedRows': True, 'maxSelectedIds': 100, 'adminCanImpersonateRecipient': False, 'atomicSelectionAndDeletionAndRevision': True, 'contentHistorySubscriptionAndOtherCopiesPreserved': True, 'automaticPruning': False, 'undo': False, 'readAndUnreadExplicitSelectionAllowed': True, 'maxRetainedRowsPerSpace': 100000, 'exactFullQuotaCleanupThenNewFanout': 'service SQL fixture; not OAuth or production load', 'nativeAtomicWithSqlOrAudit': False, 'persistentHttpIdempotency': False, 'globalRateLimitOrDeadline': False, 'administrativeRetentionExportAndQuotaRecovery': 'PENDING; hidden/inaccessible/offboarded recipient rows not manageable through this API', 'managedBackupIntegration': 'PENDING', 'nonAuthorAcceptance': 'PENDING', 'productionAcceptance': 'PENDING', 'pushed': False, 'merged': False, 'deployed': False, 'productionEnabled': False, 'newOAuthNativeApiRequests': len(doc['nativeApiRequests']), 'newOAuthNativeProductWrites': 0, 'actualRevocations': ev['actualRevocations'], 'cleanupRealPrePostRevoke': True, 'cleanupConcurrentActualEventConflict': True, 'cleanupOfflineRestorePreservedDeletion': True, 'sqlCounts': ev['sqlCounts'], 'idOnlyAuditEvents': len(ev['idOnlyAudit']), 'quiescedPortalStops': ev['quiescedPortalStops'], 'failuresPreserved': ['Initial RED: unknown store action400 and missing POST route404.', 'Initial TypeScript check: predicate on input.action did not narrow containing union; used explicit discriminants instead.', 'Expanded fixtures initially tried reply101 beyond the existing100-reply/topic limit and omitted required native created_at. Corrected to subsequent topic-edit notification and supplied valid repository binding; product limits unchanged.', 'Anonymous/logout POST fixtures initially expected401 but middleware correctly rejects missing/stale CSRF403 before identity. Kept403 and separately asserted authenticated GET becomes401 after logout.'], 'remaining': ['administrative retention/export/full quota recovery and production operational gate', 'reports workflow/cross-repository discussions search/advanced organization', 'global inbox/mail/mentions/ignore/reliable cross-channel delivery', 'UI/managed backups/non-author and production signoff', 'Wiki historical content/restore and all remaining F-domain tasks']}
    dump(out / 'summary.json', summary)
    (out / 'README.md').write_text('# Discussions 本人显式通知清理证据\n\n新增29专项、920相关、2930全服务、类型构建与工作台4通过；十二条冻结 native/OAuth 链见 runs.json。799份冻结源码和3937份旧证据完整保全。累计90→91个限定子项，非完整F13/全B。\n\nRED、类型失败与夹具错误日志均原样保留；初次探索不代替冻结最终验收。exact100/100000容量、SQL回滚、COMMIT ACK与双连接由service fixture证明，不冒称OAuth/生产负载。新真实OAuth13组包括原通知9组与4组清理扩展：实际read/unread选择、本人/真实admin隐藏隔离、七次真实撤权（清理新增两次）、HTTP并发409、停机备份新路径恢复/关flag仍投递，页面错误为空、产品原生API全部GET。\n\n本人选择清理是不可撤销的通知副本删除，不是自动淘汰或运维保留闭环；hidden/失权/离校收件人记录仍缺管理，导出/完整配额恢复/UI/managed-backup/非作者与生产仍PENDING。schema4无新迁移/开关/依赖/scope/UI。仅本地提交，不push/main/部署/启用或操作真实库；全B目标active。\n\n不归档实际env/ini/数据库/密码/session headers。所有文件SHA和Git原字节校验；文本秘密模式扫描不是普遍秘密安全保证。\n', encoding='utf8')
    findings = []
    for p in out.iterdir():
        for pattern in [r'gh[pousr]_[A-Za-z0-9]{20,}', r'github_pat_[A-Za-z0-9_]{20,}', r'-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----', r'(?i)Bearer\s+[A-Za-z0-9._-]{24,}', r'(?i)(?:X-CSRF-Token|cookie):\s+[A-Za-z0-9_-]{20,}']:
            if re.search(pattern, read(p)): findings.append({'file': p.name, 'pattern': pattern})
    assert not findings, findings
    dump(out / 'credential-scan.json', {'passed': True, 'findings': findings, 'scope': 'Text patterns only; no universal secrecy claim. No actual env/ini/DB/password/session headers archived.'})
    (out / 'SHA256SUMS').write_bytes(''.join(sha(p) + '  ' + p.name + '\n' for p in sorted(out.iterdir()) if p.name != 'SHA256SUMS').encode())
    print('Archived', len(list(out.iterdir())), 'files')
    sys.exit()

if sys.argv[1] == 'integrity':
    files = list(out.iterdir())
    lines = read(out / 'SHA256SUMS').splitlines()
    assert len(lines) == len(files) - 1
    for line in lines:
        digest, name = line.split('  ', 1)
        assert sha(out / name) == digest, name
    for p in files:
        name = p.relative_to(r).as_posix()
        assert subprocess.check_output(['git', 'show', ':' + name]) == p.read_bytes(), name
        assert 'unset' in subprocess.check_output(['git', 'check-attr', 'text', '--', name], text=True)
    links = 0
    for name in ['docs/backend-discussions-notification-cleanup.md', 'docs/plans/2026-11-16-discussions-notification-cleanup.md', 'docs/evidence/2026-11-16-discussions-notification-cleanup.md', 'docs/backend-discussions-notifications.md', 'docs/backend-ac-handoff.md', 'docs/backend-b-current-status.md', 'docs/backend-b-completion-ledger.md', 'docs/backend-b-remaining-roadmap.md', 'docs/plans/2026-11-10-b-full-completion.md']:
        p = r / name
        text = read(p)
        if 'discussions-notification-cleanup' not in name: text = '\n'.join(line for line in text.splitlines() if 'discussions-notification-cleanup' in line)
        for link in re.findall(r'\]\(([^)]+)\)', text):
            if '://' in link or link.startswith('#'): continue
            assert (p.parent / link.split('#')[0]).resolve().exists(), (name, link)
            links += 1
    result = {'frozenSourceFiles': len(source['files']), 'sourceUnchanged': True, 'historyFiles': len(history), 'historyRawBytesUnchanged': True, 'browserRestored': True, 'archiveFiles': len(files), 'sha256Verified': True, 'gitIndexRawBytesEqual': True, 'archiveTextUnset': True, 'docLinksVerified': links}
    dump(b / 'integrity.json', result)
    print(json.dumps(result))
