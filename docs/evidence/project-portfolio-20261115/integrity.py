from pathlib import Path
import json,hashlib,re,subprocess
root=Path.cwd();home=root/'.runtime/b-completion/project-portfolio-20261115';out=root/'docs/evidence/project-portfolio-20261115';sha=lambda p:hashlib.sha256(p.read_bytes()).hexdigest()
def data(p):return json.loads(p.read_text(encoding='utf-8-sig'))
history=data(home/'history.json');source=data(home/'source-manifest.json')
assert len(history)==3039 and all(sha(root/r['file'])==r['sha256'] for r in history)
assert len(source['files'])==732 and all(sha(root/r['file'])==r['sha256'] for r in source['files'])
assert (home/'browser-original.json').read_bytes()==(root/'docs/evidence/browser-tests.json').read_bytes()
files=list(out.iterdir());lines=(out/'SHA256SUMS').read_text().splitlines();assert len(lines)==len(files)-1
for line in lines:
 digest,name=line.split('  ',1);assert sha(out/name)==digest,name
for p in files:
 name=p.relative_to(root).as_posix();assert subprocess.check_output(['git','show',':'+name])==p.read_bytes(),name
 assert '-text' in subprocess.check_output(['git','check-attr','text','--',name],text=True).replace('unset','-text')
names=['docs/backend-project-portfolio.md','docs/plans/2026-11-15-project-portfolio.md','docs/evidence/2026-11-15-project-portfolio.md','docs/backend-ac-handoff.md','docs/backend-b-current-status.md','docs/backend-b-completion-ledger.md','docs/backend-b-remaining-roadmap.md','docs/plans/2026-11-10-b-full-completion.md']+['docs/backend-project-'+x+'.md' for x in ['roadmap','custom-fields','membership','recurring','required','saved-views']]
links=0
for name in names:
 p=root/name;s=p.read_text(encoding='utf-8-sig');s=s if 'project-portfolio' in p.name else '\n'.join(l for l in s.splitlines() if 'project-portfolio' in l)
 for link in re.findall(r'\]\(([^)]+)\)',s):
  if '://' in link or link.startswith('#'):continue
  assert (p.parent/link.split('#')[0]).resolve().exists(),(name,link);links+=1
v={'historyFiles':3039,'historyRawBytesUnchanged':True,'sourceFiles':732,'sourceUnchanged':True,'rootBrowserReportRestored':True,'archiveFiles':len(files),'sha256sumsVerified':True,'archiveGitIndexRawBytesEqual':True,'archiveTextAttributeUnset':True,'newOrChangedDocLinksVerified':links}
(home/'integrity-final.json').write_text(json.dumps(v,indent=2),encoding='utf-8');print(json.dumps(v))
