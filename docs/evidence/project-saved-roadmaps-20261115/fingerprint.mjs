import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
const home = '.runtime/b-completion/project-saved-roadmaps-20261115', sha = b => createHash('sha256').update(b).digest('hex');
if (process.argv[2] === 'check') {
  const manifest = JSON.parse(fs.readFileSync(home + '/source-manifest.json'));
  if (manifest.files.some(x => sha(fs.readFileSync(x.file)) !== x.sha256)) throw Error('Source bytes changed');
  console.log(JSON.stringify({ files: manifest.files.length, sourceUnchanged: true }));
} else {
  const names = execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8' }).split('\0').filter(Boolean).filter(f => /^(server|shared|scripts|ops|src|tests)\//.test(f) || /^(package(-lock)?\.json|tsconfig.*\.json|vite\.config\.ts|playwright.*\.config\.ts|\.env\.example)$/.test(f));
  fs.writeFileSync(home + '/source-manifest.json', JSON.stringify({ testedSourceCommit: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(), files: names.map(file => ({ file, sha256: sha(fs.readFileSync(file)) })) }, null, 2));
  console.log(JSON.stringify({ files: names.length }));
}









