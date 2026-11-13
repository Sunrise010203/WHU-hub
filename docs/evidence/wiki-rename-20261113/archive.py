import hashlib, json, pathlib, re, shutil

home = pathlib.Path(__file__).resolve().parent
root = home.parents[2]
out = root / 'docs/evidence/wiki-rename-20261113'
out.mkdir(exist_ok=False)
sha = lambda b: hashlib.sha256(b).hexdigest()
text = lambda p: p.read_bytes().decode('utf-16') if p.read_bytes().startswith((b'\xff\xfe', b'\xfe\xff')) else p.read_text(encoding='utf-8-sig')
for name in ['native-1.log', 'native-2.log', 'native-final.log', 'native-frozen.log', 'red.log', 'specialized.log', 'service.log', 'build.log', 'service-frozen.log', 'build-frozen.log', 'source-manifest.json', 'fingerprint.mjs', 'proposed-contract-red.test.txt', 'cleanup.json', 'archive.py']:
    shutil.copyfile(home / name, out / name)
native_instances = [('1794544453342', 'native-first-failed.json'), ('1794544666513', 'native-collision-failed.json'), ('1794544783758', 'native-discovery.json')]
for instance, name in native_instances:
    shutil.copyfile(root / ('.runtime/phase2-isolated-' + instance + '/wiki-rename-native.json'), out / name)
frozen_instance = re.search(r'phase2-isolated-\d+', text(home / 'native-frozen.log')).group()
shutil.copyfile(root / ('.runtime/' + frozen_instance + '/wiki-rename-native.json'), out / 'native-gate.json')
shutil.copyfile(root / ('.runtime/' + frozen_instance + '/report.json'), out / 'native-harness.json')
native = json.loads((out / 'native-gate.json').read_text(encoding='utf-8'))
assert native['completed'] and native['decision'] == 'NO_GO' and len(native['checks']) == 4
assert native['observations']['collision']['status'] == 200 and native['observations']['sourceAfterCollision']['status'] == 404
for name in ['service.log', 'service-frozen.log']:
    log = text(home / name)
    assert re.search(r'tests 1054', log) and re.search(r'pass 1054', log) and re.search(r'fail 0', log) and re.search(r'skipped 0', log)
for name in ['build.log', 'build-frozen.log']:
    assert 'built in' in text(home / name)
source = json.loads((home / 'source-manifest.json').read_text(encoding='utf-8'))
assert all(sha((root / f['file']).read_bytes()) == f['sha256'] for f in source['files'])
history = []
for manifest in sorted((root / 'docs/evidence').rglob('SHA256SUMS')):
    if manifest.parent == out:
        continue
    for line in manifest.read_text(encoding='utf-8-sig').splitlines():
        digest, filename = line.split('  ', 1)
        entry = manifest.parent / filename
        history.append({'file': entry.relative_to(root).as_posix(), 'sha256': digest, 'matches': sha(entry.read_bytes()) == digest})
assert all(item['matches'] for item in history)
(out / 'history-proof.json').write_bytes(json.dumps({'files': len(history), 'unchanged': True, 'checks': history}, indent=2).encode())
summary = {'baseline': 'f70dd1aa3a0d141b3c2805f872a685d031c133e3', 'testedSourceCommit': source['testedSourceCommit'], 'decision': 'NO_GO', 'scope': 'NATIVE_ONLY', 'nativeGroups': 4, 'frozenInstance': frozen_instance, 'productImplemented': False, 'safetyRegressionTestsAdded': 2, 'specialized': {'pass': 35, 'fail': 0}, 'service': {'pass': 1054, 'fail': 0, 'skipped': 0, 'cancelled': 0}, 'typesAndBuild': 'PASS', 'proposedContractInitial': {'tests': 13, 'pass': 1, 'fail': 12, 'productImplemented': False, 'notRegisteredInCurrentTestSuite': True}, 'sourceFiles': len(source['files']), 'sourceUnchanged': True, 'historyFiles': len(history), 'historyUnchanged': True, 'browserRerun': False, 'oauthRerun': False, 'priorMergedMainBrowser': {'pass': 274}, 'priorMergedMainCampus': {'pass': 7}, 'capabilityCount': 43, 'capabilitiesAdded': 0, 'flagsAddedOrEnabled': False, 'pushed': False, 'mergedNewBatch': False, 'deployed': False}
(out / 'summary.json').write_bytes(json.dumps(summary, indent=2).encode())
findings = []
for file in out.iterdir():
    value = text(file)
    for pattern in [r'gh[pousr]_[A-Za-z0-9]{20,}', r'github_pat_[A-Za-z0-9_]{20,}', r'-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----', r'(?i)Bearer\s+[A-Za-z0-9._-]{24,}']:
        if re.search(pattern, value):
            findings.append({'file': file.name, 'pattern': pattern})
(out / 'credential-scan.json').write_bytes(json.dumps({'passed': not findings, 'findings': findings, 'scope': 'credential patterns, not a general secrecy guarantee'}, indent=2).encode())
assert not findings
(out / 'SHA256SUMS').write_bytes(''.join(sha(f.read_bytes()) + '  ' + f.name + '\n' for f in sorted(out.iterdir()) if f.name != 'SHA256SUMS').encode())
print(json.dumps(summary))
