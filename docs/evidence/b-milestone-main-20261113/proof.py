import hashlib, json, pathlib, zipfile

home = pathlib.Path(__file__).resolve().parent
root = home.parents[2]
source = home / 'source'
sha = lambda b: hashlib.sha256(b).hexdigest()
with zipfile.ZipFile(home / 'source.zip') as archive:
    names = archive.namelist()
    selected = [n for n in names if not n.endswith('/') and (n.startswith(('server/', 'shared/', 'scripts/', 'src/', 'ops/', 'tests/')) or '/' not in n)]
    checks = [{'file': n, 'sha256': sha(archive.read(n)), 'match': archive.read(n) == (source / n).read_bytes()} for n in selected]
    history = []
    for n in names:
        if n.startswith('docs/evidence/') and n.endswith('/SHA256SUMS'):
            for line in archive.read(n).decode().splitlines():
                digest, filename = line.split('  ', 1)
                entry = str(pathlib.PurePosixPath(n).parent / filename)
                history.append({'file': entry, 'sha256': digest, 'archiveMatches': sha(archive.read(entry)) == digest, 'exportMatches': sha((source / entry).read_bytes()) == digest, 'workspaceMatches': sha((root / entry).read_bytes()) == digest})
result = {'sourceFiles': len(checks), 'sourceUnchanged': all(x['match'] for x in checks), 'historyFiles': len(history), 'historyMatches': all(x['archiveMatches'] and x['exportMatches'] and x['workspaceMatches'] for x in history), 'source': checks, 'history': history}
(home / 'byte-proof.json').write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding='utf-8')
print(json.dumps({k: v for k, v in result.items() if k not in ('source', 'history')}))
if not result['sourceUnchanged'] or not result['historyMatches']:
    raise SystemExit('Source or historical evidence changed')
