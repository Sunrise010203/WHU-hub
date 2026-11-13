import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
const root = 'docs/evidence/b-milestone-main-20261113', rev = process.argv[2] || ':', sha = b => createHash('sha256').update(b).digest('hex');
const files = fs.readdirSync(root), checks = files.map(file => { const name = root + '/' + file; return { file, match: sha(fs.readFileSync(name)) === sha(execFileSync('git', ['show', (rev === ':' ? ':' : rev + ':') + name], { maxBuffer: 30 * 1024 * 1024 })) }; });
const sums = fs.readFileSync(root + '/SHA256SUMS', 'utf8').trim().split(/\r?\n/).map(line => { const [sum, file] = line.split('  '); return sha(fs.readFileSync(root + '/' + file)) === sum; });
if (checks.some(x => !x.match) || sums.some(x => !x)) throw Error('Raw Git bytes or SHA256SUMS mismatch');
console.log(JSON.stringify({ revision: rev, files: files.length, rawGitBytesMatch: true, sha256ManifestMatches: true }));
