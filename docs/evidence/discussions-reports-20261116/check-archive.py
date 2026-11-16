from pathlib import Path
import hashlib,json,re,subprocess
out=Path('docs/evidence/discussions-reports-20261116')
rows=(out/'SHA256SUMS').read_text(encoding='utf-8').splitlines()
listed=set()
for row in rows:
    expected,name=row.split('  ',1);assert Path(name).name==name
    p=out/name;raw=p.read_bytes();assert hashlib.sha256(raw).hexdigest()==expected,name
    indexed=subprocess.check_output(['git','show',':'+p.as_posix()]);assert indexed==raw,name
    listed.add(name)
assert listed=={p.name for p in out.iterdir() if p.is_file() and p.name!='SHA256SUMS'}
indexsum=subprocess.check_output(['git','show',':'+(out/'SHA256SUMS').as_posix()]);assert indexsum==(out/'SHA256SUMS').read_bytes()
diff=subprocess.check_output(['git','diff','--cached','--unified=0','--','*.md']).decode('utf-8')
file=None;count=0
for line in diff.splitlines():
    if line.startswith('+++ b/'): file=Path(line[6:]);continue
    if not line.startswith('+') or line.startswith('+++') or file is None:continue
    for link in re.findall(r'\]\(([^)]+)\)',line[1:]):
        if '://' in link or link.startswith('#'):continue
        target=(file.parent/link.split('#')[0]).resolve();assert target.exists(),(str(file),link);count+=1
subprocess.check_call(['git','diff','--cached','--check'])
print(json.dumps({'archiveHashesAndIndexedBytes':len(listed),'checksumIndexBytes':True,'addedMarkdownLinks':count,'diffCheck':True}))
