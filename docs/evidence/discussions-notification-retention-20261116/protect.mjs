import {execFileSync} from 'node:child_process';
import {readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const files=execFileSync('git',['ls-files','-z']).toString().split('\0').filter(Boolean);
const rows=files.map(file=>({file,sha256:createHash('sha256').update(readFileSync(file)).digest('hex')}));
writeFileSync('.runtime/b-completion/discussions-notification-retention-20261116/baseline.json',JSON.stringify({commit:execFileSync('git',['rev-parse','HEAD']).toString().trim(),files:rows},null,2));
console.log(rows.length+' tracked files fingerprinted');

