import fs from 'node:fs';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
const base='.runtime/b-completion/issue-template-management-20261116',sha=x=>createHash('sha256').update(x).digest('hex');
const files=execFileSync('git',['ls-files','-z'],{encoding:'utf8'}).split('\0').filter(Boolean).filter(f=>/^(server|shared|src|scripts|tests|ops)\//.test(f)||/^(package(?:-lock)?\.json|tsconfig\.json|vite\.config\.ts|playwright.*\.ts|\.env\.example)$/.test(f));
fs.writeFileSync(base+'/source-manifest.json',JSON.stringify({commit:execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim(),files:files.map(file=>({file,sha256:sha(fs.readFileSync(file))}))},null,2));
const before=JSON.parse(fs.readFileSync(base+'/baseline.json')).files.filter(r=>r.file.startsWith('docs/evidence/')||/browser.*\.json$/.test(r.file));
fs.writeFileSync(base+'/history.json',JSON.stringify(before,null,2)); console.log('Frozen '+files.length+' sources; '+before.length+' protected evidence');


