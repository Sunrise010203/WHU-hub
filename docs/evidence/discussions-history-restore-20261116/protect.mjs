import fs from 'node:fs';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
const base='.runtime/b-completion/discussions-history-restore-20261116',sha=x=>createHash('sha256').update(x).digest('hex');
const files=execFileSync('git',['ls-files','-z'],{encoding:'utf8'}).split('\0').filter(Boolean).filter(f=>f.startsWith('docs/evidence/')||/browser.*\.json$/.test(f));
fs.writeFileSync(base+'/history.json',JSON.stringify(files.map(file=>({file,sha256:sha(fs.readFileSync(file))})),null,2));
fs.copyFileSync('docs/evidence/browser-tests.json',base+'/browser-original.json');
console.log(files.length+' protected historical files');



