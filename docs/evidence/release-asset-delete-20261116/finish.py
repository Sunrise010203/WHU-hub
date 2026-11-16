from pathlib import Path
import hashlib, json, re, shutil, subprocess, sys

r = Path.cwd()
b = r / '.runtime/b-completion/release-asset-delete-20261116'
out = r / 'docs/evidence/release-asset-delete-20261116'
def read(p):
    raw = p.read_bytes()
    return (raw.decode('utf-16') if raw.startswith((b'\xff\xfe', b'\xfe\xff')) else raw.decode('utf-8-sig')).replace('\r\n', '\n')
def data(p): return json.loads(read(p))
def sha(p): return hashlib.sha256(p.read_bytes()).hexdigest()
def dump(p, d): p.write_bytes((json.dumps(d, ensure_ascii=False, indent=2) + '\n').encode('utf8'))
source, history = data(b / 'source-manifest.json'), data(b / 'history.json')
assert all(sha(r / x['file']) == x['sha256'] for x in source['files'])
assert all(sha(r / x['file']) == x['sha256'] for x in history)
assert (b / 'browser-original.json').read_bytes() == (r / 'docs/evidence/browser-tests.json').read_bytes()
specs = [('native-delete', 'release-asset-delete-native', 4), ('native-exit', 'organization-self-exit-native', 6), ('oauth-final', 'release-asset-delete-portal', 6), ('legacy-rename', 'release-asset-rename-portal', 4), ('legacy-upload', 'release-asset-upload-portal', 4), ('legacy-assets', 'release-assets-portal', 4), ('legacy-management', 'management-portal-report', 7), ('legacy-organizations', 'portal-organizations-report', 9)]
runs = []
for name, report, count in specs:
    ids = re.findall(r'phase2-isolated-(\d+)', read(b / (name + '.log')))
    assert ids, name
    folder = r / '.runtime' / ('phase2-isolated-' + ids[-1])
    d = data(folder / (report + '.json'))
    assert d.get('completed', d.get('complete')) and len(d.get('checks', d.get('steps'))) == count, name
    if 'errors' in d: assert not d['errors'], name
    runs.append({'name': name, 'instance': ids[-1], 'report': report, 'groups': count, 'testedSourceCommit': source['commit']})
for name, count in [('unit-frozen.log', 18), ('related-final.log', 181), ('full-services.log', 2980)]:
    text = read(b / name)
    assert re.search(r'pass\s+' + str(count) + r'\b', text) and re.search(r'fail\s+0\b', text), name
assert '4 passed' in read(b / 'workbench.log')
assert 'Frozen regression complete' in read(b / 'regression.log')
assert 'built in' in read(b / 'build-final.log') and not read(b / 'types-final.log').strip()
if sys.argv[1] == 'runs':
    ids = set()
    for p in b.glob('*.log'): ids.update(re.findall(r'phase2-isolated-(\d+)', read(p)))
    for p in (r / '.runtime/b-completion/organization-self-exit-20261116').glob('*.log'): ids.update(re.findall(r'phase2-isolated-(\d+)', read(p)))
    for report in ['organization-self-exit-native', 'release-asset-delete-native', 'release-asset-delete-portal']:
        for p in (r / '.runtime').glob('phase2-isolated-*/' + report + '.json'): ids.add(p.parent.name.removeprefix('phase2-isolated-'))
    ids.update(data(b / 'extra-instances.json'))
    dump(b / 'runs.json', runs); dump(b / 'instances.json', sorted(ids))
    print('Verified', len(runs), 'frozen runs;', len(ids), 'isolated instances')
    sys.exit()
if sys.argv[1] == 'archive':
    clean = data(b / 'cleanup.json')
    assert clean['currentBatchGiteaClosed'] and clean['testListenersClosed'] and not clean['existingServicesStopped'] and not clean['forceStoppedProcesses']
    out.mkdir(exist_ok=False)
    for p in b.glob('*.log'): shutil.copyfile(p, out / p.name)
    for p in (r / '.runtime/b-completion/organization-self-exit-20261116').glob('*.log'): shutil.copyfile(p, out / ('self-exit-' + p.name))
    for name in ['source-manifest.json', 'history.json', 'browser-current.json', 'fingerprint.mjs', 'freeze.mjs', 'protect.mjs', 'verify.ps1', 'finish.py', 'cleanup.ps1', 'cleanup.json', 'runs.json', 'instances.json', 'update-docs.py']:
        shutil.copyfile(b / name, out / name)
    for name in ['pre-refreeze-source-manifest.json', 'pre-refreeze-browser-current.json', 'pre-refreeze-organizations-failure.json', 'pre-refreeze-organizations-native-failure.json', 'extra-instances.json']:
        shutil.copyfile(b / name, out / name)
    for run in runs:
        folder = r / '.runtime' / ('phase2-isolated-' + run['instance'])
        shutil.copyfile(folder / (run['report'] + '.json'), out / (run['name'] + '.json'))
        shutil.copyfile(folder / 'report.json', out / (run['name'] + '-harness.json'))
        for name in ['management-report.json', 'organization-capabilities.json']:
            if (folder / name).exists(): shutil.copyfile(folder / name, out / name)
    final_ids = {x['instance'] for x in runs}
    for report in ['organization-self-exit-native', 'release-asset-delete-native', 'release-asset-delete-portal']:
        for p in (r / '.runtime').glob('phase2-isolated-*/' + report + '.json'):
            if p.parent.name.removeprefix('phase2-isolated-') not in final_ids: shutil.copyfile(p, out / (p.parent.name + '-' + p.name))
    d = data(out / 'oauth-final.json'); e = d['evidence']; native = d['nativeApiRequests']
    assert d['realOAuth'] and not d['mockedResponses'] and not d['seededBusinessRows'] and not d['errors']
    assert e['actualRevocations'] == 3 and e['preflightRevocationNoDelete'] and e['uncertainIndependentlyVerified'] and e['finalPublishedAssets'] == 19
    assert e['managementAndDeleteReadNoBytes'] and e['releasePeersIssuePullRefsPreserved'] and len(e['idOnlyAudit']) == 2
    assert len([x for x in native if x['method'] == 'DELETE']) == 3
    assert all(x['method'] in ['GET', 'DELETE'] for x in native) and not any(x['path'].startswith('/attachments/') for x in native)
    exit = data(out / 'native-exit.json'); assert exit['evidence']['decision'] == {'memberTeam': 'NO_GO', 'memberOrganization': 'NO_GO'}
    assert exit['evidence']['additionalOwner']['org'] == 204
    m = data(out / 'management-report.json'); assert m['scope'] == 'NATIVE_AND_REAL_PORTAL_OAUTH' and len(m['checks']) == 13
    s = {'date': '2026-11-16', 'baseline': 'd7c134b', 'testedSourceCommit': source['commit'], 'frozenSourceFiles': len(source['files']), 'historyFiles': len(history), 'historyRawBytesUnchanged': True, 'newTests': 18, 'relatedTests': 181, 'services': 2980, 'typesAndBuild': 'PASS', 'workbench': 4, 'realRuns': runs, 'newCapabilities': 1, 'capabilityCount': 93, 'fullF18OrFullBComplete': False, 'defaultOffFlag': 'WEB_RELEASE_ASSET_DELETE_ENABLED', 'newScopes': False, 'newDatabase': False, 'newDependencies': False, 'newUi': False, 'nativeCas': False, 'secureErasure': False, 'persistentHttpIdempotency': False, 'automaticRetryOrCompensation': False, 'boundTargetIntentActorTokenGrantSnapshot': True, 'explicitIrreversibleNonAtomicConsent': True, 'newOAuthNativeRequests': len(native), 'productNativeDeletes': 3, 'acknowledgedAuditedDeletes': 2, 'actualRevocations': 3, 'unknownDeletedId': e['unknownDeletedId'], 'productByteReads': 0, 'maxDirectoryRows': 100, 'finalPublishedAssets': 19, 'organizationOrdinaryMemberSelfExit': 'NATIVE_API_NO_GO; incomplete, not counted', 'ownerSelfExitObserved': 'second owner204; last owner500 with membership preserved in fixture, not production safety guarantee', 'productionFeatureApprovalExpanded': False, 'nonAuthorAcceptance': 'PENDING', 'productionCapacityAndRecovery': 'PENDING', 'pushed': False, 'merged': False, 'deployed': False, 'productionEnabled': False, 'failuresPreserved': ['Delete missing exports/routes RED.', 'Self-exit initial native probe used product adapter that intentionally maps403 to private404, losing raw status; corrected fixed-origin bounded native HTTP, product mapping unchanged.', 'First OAuth PR preservation oracle compared entire nested repositories. Native repository open_pr_counter and updated_at changed as valid fixture/attachment side effects. Corrected to exact PR content IDs and both-end repo identities/ref/SHA, plus all refs unchanged. Failure log and incomplete report retained.'], 'remaining': ['attachment replacement/large files/resume/complete publishing isolation/signing/scanning', 'ordinary-member self-exit and full F14 lifecycle; equivalent native routes/upstream options not exhausted', 'new UI/non-author/production signoff and all remaining F-domain requirements']}
    s['failuresPreserved'].append('First frozen old-organization regression expected no POST org route (404), but approved default-off management was already delivered. Corrected explicit503 ORGANIZATION_WRITE_DISABLED for org creation, kept404 for absent top-level teams and strengthened zero native write assertion. Kept original failure and reran every final gate after new source freeze.')
    dump(out / 'summary.json', s)
    (out / 'README.md').write_bytes(('# Release attachment deletion and organization self-exit investigation\n\n18 new /181 related /2980 services, types/build/workbench4 and eight frozen native/OAuth chains passed.805 source files and4113 old evidence files retained byte-for-byte.92→93 ONE accepted deletion capability, not fullF18/B.\n\nNew real exact-four-scope OAuth6 groups:2 acknowledged audited DELETEs plus1 actually committed DELETE returning uncertain503 after real native revocation;3 real revocations, preflight revoke with zero DELETE, independent owner readback, all peer metadata/Release/tag/Issue/PR/ref invariants preserved. No mocked business responses or SQL membership/business seeds. Product deletion reads no bytes; separate fixture checks peer opaque bytes and target UUID404. Not secure erasure or native CAS.\n\nSelf-exit native6-group probe: ordinary member403 for both team and organization despite existing write grant; last owner500 with owner retained; second owner204. No ordinary self-exit delivered, no owner impersonation, no increment for NO_GO. Native scoped PAT is not OAuth product acceptance.\n\nKeep missing-module/route RED, initial native403 mapping mistake and first OAuth nested repository counter/timestamp oracle failure, including incomplete reports. Production ACL/load/recovery/non-author signing remains pending. Archives contain only fictional JSON/logs/scripts/manifests, no SQLite/env/ini/password/session headers. Text secret-pattern scan is not universal secrecy proof. No push/main/deployment/real config or DB changes;school SSO excluded;whole B active.\n').encode('utf8'))
    with (out / 'README.md').open('ab') as f: f.write(b'\nFirst frozen legacy-organization regression incorrectly expected404 for a now-delivered default-off org creation route. Corrected explicit503 error code and zero-native-write proof, kept404 for absent top-level teams; all final gates refrozen and rerun. Failure reports and old manifest/logs retained.\n')
    findings = []
    for p in out.iterdir():
        for pattern in [r'gh[pousr]_[A-Za-z0-9]{20,}', r'github_pat_[A-Za-z0-9_]{20,}', r'-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----', r'(?i)Bearer\s+[A-Za-z0-9._-]{24,}', r'(?i)(?:X-CSRF-Token|cookie):\s+[A-Za-z0-9_-]{20,}']:
            if re.search(pattern, read(p)): findings.append({'file': p.name, 'pattern': pattern})
    assert not findings, findings
    dump(out / 'credential-scan.json', {'passed': True, 'findings': findings, 'scope': 'Text patterns only; fictional fixtures, no universal secrecy claim.'})
    (out / 'SHA256SUMS').write_bytes(''.join(sha(p) + '  ' + p.name + '\n' for p in sorted(out.iterdir()) if p.name != 'SHA256SUMS').encode())
    print('Archived', len(list(out.iterdir())), 'files')
    sys.exit()
if sys.argv[1] == 'integrity':
    files = list(out.iterdir()); lines = read(out / 'SHA256SUMS').splitlines(); assert len(lines) == len(files) - 1
    for line in lines:
        digest, name = line.split('  ', 1); assert sha(out / name) == digest, name
    for p in files:
        name = p.relative_to(r).as_posix(); assert subprocess.check_output(['git', 'show', ':' + name]) == p.read_bytes(), name
        assert 'unset' in subprocess.check_output(['git', 'check-attr', 'text', '--', name], text=True)
    links = 0
    for name in ['docs/backend-release-asset-delete.md', 'docs/backend-organization-self-exit.md', 'docs/plans/2026-11-16-release-asset-delete.md', 'docs/plans/2026-11-16-organization-self-exit.md', 'docs/evidence/2026-11-16-release-asset-delete.md', 'docs/backend-release-asset-upload.md', 'docs/backend-release-asset-rename.md', 'docs/backend-ac-handoff.md', 'docs/backend-b-current-status.md', 'docs/backend-b-completion-ledger.md', 'docs/backend-b-remaining-roadmap.md', 'docs/plans/2026-11-10-b-full-completion.md']:
        p = r / name; text = read(p)
        if not any(x in name for x in ['asset-delete', 'self-exit']): text = '\n'.join(line for line in text.splitlines() if 'asset-delete' in line or 'self-exit' in line)
        for link in re.findall(r'\]\(([^)]+)\)', text):
            if '://' in link or link.startswith('#'): continue
            assert (p.parent / link.split('#')[0]).resolve().exists(), (name, link); links += 1
    result = {'sourceUnchanged': True, 'frozenSourceFiles': len(source['files']), 'historyRawBytesUnchanged': True, 'historyFiles': len(history), 'browserRestored': True, 'archiveFiles': len(files), 'sha256Verified': True, 'gitIndexRawBytesEqual': True, 'archiveTextUnset': True, 'docLinksVerified': links}
    dump(b / 'integrity.json', result); print(json.dumps(result))
