import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
const root = process.cwd(), source = path.join(root, 'docs/evidence'), home = path.join(root, '.runtime/b-completion/project-combined-filters-20261115/evidence');
function files(dir, base = dir) { return fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => e.isDirectory() ? files(path.join(dir, e.name), base) : [path.relative(base, path.join(dir, e.name))]); }
function copy(from, to, names) { for (const f of names) { fs.mkdirSync(path.dirname(path.join(to, f)), { recursive: true }); fs.copyFileSync(path.join(from, f), path.join(to, f)); } }
const hash = p => createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const action = process.argv[2];
if (action === 'before') {
  if (fs.existsSync(path.join(home, 'before.json'))) throw Error('Snapshot already exists');
  const names = files(source); copy(source, path.join(home, 'before'), names);
  fs.writeFileSync(path.join(home, 'before.json'), JSON.stringify(names.map(f => ({ file: f, sha256: hash(path.join(source, f)) })), null, 2));
  console.log('Saved original evidence:', names.length);
} else if (action === 'browser' || action === 'campus' || action === 'browser-interrupted') {
  const names = files(source); copy(source, path.join(home, action), names); console.log('Saved new evidence:', action, names.length);
} else if (action === 'restore') {
  const manifest = JSON.parse(fs.readFileSync(path.join(home, 'before.json'))); copy(path.join(home, 'before'), source, manifest.map(f => f.file));
  const matched = manifest.every(f => hash(path.join(source, f.file)) === f.sha256);
  fs.writeFileSync(path.join(home, 'restored.json'), JSON.stringify({ matched, files: manifest.length }, null, 2));
  if (!matched) throw Error('Evidence restore mismatch'); console.log('Restored and verified evidence:', manifest.length);
} else throw Error('Action required');













