from pathlib import Path
import json,re,hashlib,subprocess
root=Path.cwd();out=root/'docs/evidence/project-iterations-20261115';home=root/'.runtime/b-completion/project-iterations-20261115'
hash=lambda b:hashlib.sha256(b).hexdigest()
manifest=json.loads((home/'evidence/before.json').read_text(encoding='utf-8-sig'))
assert len(manifest)==2714 and all(hash((root/'docs/evidence'/r['file']).read_bytes())==r['sha256'] for r in manifest)
source=json.loads((home/'source-manifest.json').read_text(encoding='utf-8-sig'))
assert len(source['files'])==710 and all(hash((root/r['file']).read_bytes())==r['sha256'] for r in source['files'])
files=list(out.iterdir());assert all(p.is_file() for p in files)
lines=(out/'SHA256SUMS').read_text(encoding='utf-8').splitlines(); assert len(lines)==len(files)-1
for line in lines:
 digest,name=line.split('  ',1); assert hash((out/name).read_bytes())==digest,name
for p in files:
 f=p.relative_to(root).as_posix(); assert subprocess.check_output(['git','show',':'+f])==p.read_bytes(),f
 assert '-text' in subprocess.check_output(['git','check-attr','text','--',f],text=True).replace('unset','-text')
newdocs=['docs/backend-project-iterations.md','docs/evidence/2026-11-15-project-iterations.md','docs/plans/2026-11-15-project-iterations.md']
changed=['docs/backend-ac-handoff.md','docs/backend-b-current-status.md','docs/backend-b-remaining-roadmap.md','docs/backend-b-completion-ledger.md','docs/plans/2026-11-10-b-full-completion.md','docs/backend-project-saved-views.md','docs/backend-project-custom-fields.md','docs/backend-project-combined-filters.md','docs/backend-project-multi-select.md']
links=0
for name in newdocs+changed:
 p=root/name; content=p.read_text(encoding='utf-8'); content=content if name in newdocs else '\n'.join(l for l in content.splitlines() if 'project-iterations' in l)
 for target in re.findall(r'\]\(([^)]+)\)',content):
  if '://' in target or target.startswith('#'): continue
  assert (p.parent/target.split('#')[0]).resolve().exists(),(name,target);links+=1
v={'historyFiles':len(manifest),'historyRawBytesUnchanged':True,'sourceFiles':len(source['files']),'sourceUnchanged':True,'archiveFiles':len(files),'sha256sumsVerified':True,'archiveGitIndexRawBytesEqual':True,'archiveTextAttributeUnset':True,'newOrChangedDocLinksVerified':links}
(home/'integrity-final.json').write_text(json.dumps(v,indent=2),encoding='utf-8');print(json.dumps(v))
