from pathlib import Path
import json,hashlib,re,subprocess
root=Path.cwd();out=root/'docs/evidence/project-required-20261115';home=root/'.runtime/b-completion/project-required-20261115';sha=lambda p:hashlib.sha256(p.read_bytes()).hexdigest()
history=json.loads((home/'history.json').read_text(encoding='utf-8'));assert len(history)==2987 and all(sha(root/r['file'])==r['sha256'] for r in history)
source=json.loads((home/'source-manifest.json').read_text(encoding='utf-8'));assert len(source['files'])==726 and all(sha(root/r['file'])==r['sha256'] for r in source['files'])
files=list(out.iterdir());lines=(out/'SHA256SUMS').read_text().splitlines();assert len(lines)==len(files)-1
for line in lines:
 digest,name=line.split('  ',1);assert sha(out/name)==digest,name
for p in files:
 f=p.relative_to(root).as_posix();assert subprocess.check_output(['git','show',':'+f])==p.read_bytes(),f
 assert '-text' in subprocess.check_output(['git','check-attr','text','--',f],text=True).replace('unset','-text')
names=['docs/backend-project-required.md','docs/plans/2026-11-15-project-required.md','docs/evidence/2026-11-15-project-required.md','docs/backend-ac-handoff.md','docs/backend-b-current-status.md','docs/backend-b-completion-ledger.md','docs/backend-b-remaining-roadmap.md','docs/plans/2026-11-10-b-full-completion.md','docs/backend-project-custom-fields.md','docs/backend-project-saved-views.md','docs/backend-project-membership.md','docs/backend-project-defaults.md']
links=0
for name in names:
 p=root/name;s=p.read_text(encoding='utf-8');s=s if 'project-required' in p.name else '\n'.join(l for l in s.splitlines() if 'project-required' in l)
 for link in re.findall(r'\]\(([^)]+)\)',s):
  if '://' in link or link.startswith('#'):continue
  assert (p.parent/link.split('#')[0]).resolve().exists(),(name,link);links+=1
v={'historyFiles':len(history),'historyRawBytesUnchanged':True,'sourceFiles':726,'sourceUnchanged':True,'archiveFiles':len(files),'sha256sumsVerified':True,'archiveGitIndexRawBytesEqual':True,'archiveTextAttributeUnset':True,'newOrChangedDocLinksVerified':links}
(home/'integrity-final.json').write_text(json.dumps(v,indent=2),encoding='utf-8');print(json.dumps(v))
