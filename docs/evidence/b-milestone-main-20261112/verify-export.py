import hashlib
import json
import pathlib
import zipfile

root = pathlib.Path.cwd()
run = root / '.runtime/b-completion/milestone-main-20261112'
source = run / 'source-zip'
prefixes = ('ops/', 'server/', 'src/', 'shared/', 'scripts/', 'tests/')
configs = {'package.json', 'package-lock.json', '.env.example', 'tsconfig.json', 'vite.config.ts'}
sha = lambda data: hashlib.sha256(data).hexdigest()
with zipfile.ZipFile(run / 'source.zip') as archive:
    files = [name for name in archive.namelist() if not name.endswith('/') and
             (name.startswith(prefixes) or name in configs or name.startswith('playwright'))]
    for name in files:
        assert archive.read(name) == (source / name).read_bytes(), name
    manifests = [name for name in archive.namelist() if name.startswith('docs/evidence/') and name.endswith('/SHA256SUMS')]
    count = 0
    for manifest in manifests:
        for line in archive.read(manifest).decode('utf-8-sig').splitlines():
            if not line.strip():
                continue
            digest, name = line.split('  ', 1)
            name = str(pathlib.PurePosixPath(manifest).parent / name)
            assert sha(archive.read(name)) == digest, name + ' archived'
            assert sha((root / name).read_bytes()) == digest, name + ' workspace'
            count += 1
result = {'sourceCommit': (run / 'source-commit.txt').read_text(encoding='utf-8-sig').strip(),
          'exportedSourceFilesUnchanged': len(files), 'historicalChecksumManifests': len(manifests),
          'historicalContentFilesMatchGitAndWorkspace': count,
          'realEnvCopied': (source / '.env').exists(),
          'dependenciesAreLocalDirectory': not (source / 'node_modules').is_symlink()}
assert not result['realEnvCopied']
(run / 'source-check.json').write_text(json.dumps(result, indent=2) + '\n', encoding='utf-8')
print(json.dumps(result))
