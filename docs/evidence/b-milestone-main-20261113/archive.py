import hashlib, json, pathlib, re, shutil

home = pathlib.Path(__file__).resolve().parent
root = home.parents[2]
out = root / 'docs/evidence/b-milestone-main-20261113'
out.mkdir(exist_ok=False)
results = json.loads((home / 'results.json').read_text(encoding='utf-8-sig'))
assert len(results) == 5 and all(x['exitCode'] == 0 for x in results)
proof = json.loads((home / 'byte-proof.json').read_text(encoding='utf-8'))
assert proof['sourceUnchanged'] and proof['historyMatches']
browser = json.loads((home / 'source/docs/evidence/browser-tests.json').read_text(encoding='utf-8'))
campus = json.loads((home / 'campus-report.json').read_text(encoding='utf-8'))
for report, count in [(browser, 274), (campus, 7)]:
    assert report['stats']['expected'] == count
    assert all(report['stats'][k] == 0 for k in ['unexpected', 'skipped', 'flaky'])
for name in ['install.log', 'service.log', 'build.log', 'audit.log', 'browser.log', 'campus.log', 'trial.log', 'results.json', 'byte-proof.json', 'proof.py', 'archive.py']:
    shutil.copyfile(home / name, out / name)
shutil.copyfile(home / 'source/docs/evidence/browser-tests.json', out / 'browser-report.json')
shutil.copyfile(home / 'campus-report.json', out / 'campus-report.json')
summary = {'testedSourceCommit': '56c2052441a8e0ec6e7e307aed01a30a5ffdc644', 'remoteMainBaseline': '827d9118f460c31b775137ec300060ee8570c303', 'backendHead': '2de241c', 'service': {'pass': 1052, 'fail': 0, 'skipped': 0, 'cancelled': 0}, 'buildAndTypes': 'PASS', 'npmAuditKnownVulnerabilities': 0, 'browser': browser['stats'], 'campus': campus['stats'], 'optionalTrial': {'pass': 2, 'skipped': 2, 'fail': 0, 'reason': 'No prepared trial event handler or pinned trial portal source in independent archive; did not fetch or substitute external runtime artifacts'}, 'sourceFiles': proof['sourceFiles'], 'historyFiles': proof['historyFiles'], 'sourceUnchanged': True, 'historyMatches': True, 'capabilityCount': 43, 'newCapabilityCountThisRelease': 7, 'newCapabilitiesInReleaseVerification': 0, 'newNativeOAuthRerun': False, 'deployed': False, 'flagsEnabled': False, 'nonAuthorSignoff': 'PENDING', 'production': 'NOT_ENABLED'}
(out / 'summary.json').write_text(json.dumps(summary, indent=2), encoding='utf-8')
findings = []
for file in out.iterdir():
    raw = file.read_bytes()
    value = raw.decode('utf-16') if raw.startswith((b'\xff\xfe', b'\xfe\xff')) else raw.decode('utf-8-sig')
    for pattern in [r'gh[pousr]_[A-Za-z0-9]{20,}', r'github_pat_[A-Za-z0-9_]{20,}', r'-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----', r'(?i)Bearer\s+[A-Za-z0-9._-]{24,}']:
        if re.search(pattern, value):
            findings.append({'file': file.name, 'pattern': pattern})
(out / 'credential-scan.json').write_text(json.dumps({'passed': not findings, 'findings': findings, 'scope': 'credential patterns only, not proof that arbitrary content contains no secrets'}, indent=2), encoding='utf-8')
assert not findings
sha = lambda b: hashlib.sha256(b).hexdigest()
(out / 'SHA256SUMS').write_text(''.join(sha(f.read_bytes()) + '  ' + f.name + '\n' for f in sorted(out.iterdir()) if f.name != 'SHA256SUMS'), encoding='utf-8')
print(json.dumps({k: v for k, v in summary.items() if k not in ['browser', 'campus']}))
