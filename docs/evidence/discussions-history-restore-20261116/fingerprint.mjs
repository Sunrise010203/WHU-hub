import fs from 'node:fs';
import {createHash} from 'node:crypto';
const base='.runtime/b-completion/discussions-history-restore-20261116',sha=x=>createHash('sha256').update(x).digest('hex');
for(const name of ['source-manifest.json','history.json']){const doc=JSON.parse(fs.readFileSync(base+'/'+name));const files=doc.files??doc;for(const row of files)if(sha(fs.readFileSync(row.file))!==row.sha256)throw Error('Changed '+row.file);console.log(name+': '+files.length+' unchanged');}
if(!fs.readFileSync(base+'/browser-original.json').equals(fs.readFileSync('docs/evidence/browser-tests.json')))throw Error('Browser report not restored');



