import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { chmod, copyFile, lstat, mkdir, readdir, readFile, realpath, stat, writeFile } from 'node:fs/promises';
import { constants } from 'node:fs';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';

type Entry = { path: string; size: number; sha256: string; mode: number };
type Manifest = { version: 1; createdAt: string; sources: string[]; directories: string[]; files: Entry[] };
const within = (parent: string, child: string) => { const p = relative(parent, child); return p === '' || !p.startsWith(`..${sep}`) && p !== '..' && !isAbsolute(p); };
function safeRelative(path: unknown): asserts path is string {
  if (typeof path !== 'string' || !path || path.length > 2048 || path.startsWith('/') || /[\\:\x00-\x1f\x7f]/.test(path) || path.split('/').some(p => !p || p === '.' || p === '..' || /[. ]$/.test(p) || /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(p))) throw new Error('Unsafe backup path');
}
async function hash(path: string) { const digest = createHash('sha256'); for await (const chunk of createReadStream(path)) digest.update(chunk); return digest.digest('hex'); }
async function absent(path: string) { try { await lstat(path); } catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return; throw error; } throw new Error('Destination must not exist; never overwrite data'); }
async function plainDirectory(path: string) {
  const info = await lstat(path); if (!info.isDirectory() || info.isSymbolicLink()) throw new Error('Directory must be real, not a symbolic link');
  // Also reject links/junctions in ancestors, not just the final component.
  let cursor = resolve(path);
  for (;;) { const item = await lstat(cursor); if (item.isSymbolicLink()) throw new Error('Linked ancestor is forbidden'); const parent = dirname(cursor); if (parent === cursor) break; cursor = parent; }
  return realpath(path);
}
async function freshDestination(path: string) { if (!isAbsolute(path)) throw new Error('Destination must be absolute'); path = resolve(path); await absent(path); return join(await plainDirectory(dirname(path)), basename(path)); }
async function inventory(root: string, prefix: string, directories: string[], files: { path: string; source: string; size: number; mode: number; modified: number }[]) {
  const rootInfo = await lstat(root); if (!rootInfo.isDirectory() || rootInfo.isSymbolicLink()) throw new Error('Linked/non-directory source is forbidden');
  directories.push(prefix);
  for (const entry of await readdir(root, { withFileTypes: true })) {
    const path = `${prefix}/${entry.name}`; safeRelative(path);
    const source = join(root, entry.name), info = await lstat(source);
    if (info.isSymbolicLink() || !info.isDirectory() && !info.isFile()) throw new Error('Links/devices/sockets are not supported');
    if (info.isDirectory()) await inventory(source, path, directories, files);
    else files.push({ path, source, size: info.size, mode: info.mode & 0o777, modified: info.mtimeMs });
    if (files.length + directories.length > 200_000) throw new Error('Backup exceeds 200000 entries');
  }
}
export async function createBackup(sources: Record<string, string>, output: string, stopped: boolean) {
  if (stopped !== true) throw new Error('Stop portal, Gitea, workers and database writers first; explicit --stopped confirmation is required');
  const destination = await freshDestination(output), names = Object.keys(sources);
  if (!names.length || names.length > 10 || names.some(n => !/^[a-z][a-z0-9_-]{0,30}$/.test(n))) throw new Error('Provide 1–10 named source directories');
  const directories: string[] = [], files: { path: string; source: string; size: number; mode: number; modified: number }[] = [];
  const roots: string[] = [];
  for (const name of names) {
    if (!isAbsolute(sources[name])) throw new Error('Source must be absolute');
    const root = await plainDirectory(sources[name]);
    if (within(root, destination) || within(destination, root) || roots.some(other => within(other, root) || within(root, other))) throw new Error('Sources and destination must not overlap');
    roots.push(root); await inventory(root, name, directories, files);
  }
  await mkdir(destination, { mode: 0o700 });
  for (const directory of directories) await mkdir(join(destination, directory), { mode: 0o700 });
  const manifest: Manifest = { version: 1, createdAt: new Date().toISOString(), sources: names, directories, files: [] };
  for (const file of files) {
    // Offline source is required. Metadata changes abort; failed runs remain incomplete, never auto-delete.
    const before = await lstat(file.source); if (!before.isFile() || before.isSymbolicLink() || before.size !== file.size || before.mtimeMs !== file.modified) throw new Error('Source changed during offline backup');
    const target = join(destination, file.path); await copyFile(file.source, target, constants.COPYFILE_EXCL); await chmod(target, 0o600);
    const after = await lstat(file.source); if (!after.isFile() || after.size !== file.size || after.mtimeMs !== file.modified || after.ino !== before.ino) throw new Error('Source changed during offline backup');
    manifest.files.push({ path: file.path, size: file.size, mode: file.mode, sha256: await hash(target) });
  }
  await writeFile(join(destination, 'manifest.json'), JSON.stringify(manifest, null, 2), { flag: 'wx', mode: 0o600 });
  return { files: files.length, directories: directories.length };
}
export async function restoreBackup(input: string, output: string) {
  if (!isAbsolute(input)) throw new Error('Backup must be absolute');
  const root = await plainDirectory(input), destination = await freshDestination(output);
  if (within(root, destination) || within(destination, root)) throw new Error('Backup and restore destination must not overlap');
  const manifestPath = join(root, 'manifest.json'), info = await lstat(manifestPath);
  if (!info.isFile() || info.isSymbolicLink() || info.size > 64 * 1024 * 1024) throw new Error('Invalid manifest');
  const manifest = JSON.parse(await readFile(manifestPath, 'utf8')) as Manifest;
  if (manifest.version !== 1 || !Array.isArray(manifest.files) || !Array.isArray(manifest.directories) || !Array.isArray(manifest.sources) || manifest.files.length + manifest.directories.length > 200_000 || !manifest.sources.length || manifest.sources.some(n => !/^[a-z][a-z0-9_-]{0,30}$/.test(n))) throw new Error('Invalid manifest');
  const seen = new Set<string>();
  for (const path of [...manifest.directories, ...manifest.files.map(f => f.path)]) {
    safeRelative(path); if (!manifest.sources.includes(path.split('/')[0]) || seen.has(path.toLowerCase())) throw new Error('Duplicate/unknown backup path'); seen.add(path.toLowerCase());
  }
  const directories: string[] = [], actual: { path: string; source: string; size: number; mode: number; modified: number }[] = [];
  for (const source of manifest.sources) await inventory(join(root, source), source, directories, actual);
  if (directories.sort().join('\0') !== [...manifest.directories].sort().join('\0') || actual.map(f => f.path).sort().join('\0') !== manifest.files.map(f => f.path).sort().join('\0')) throw new Error('Manifest inventory mismatch');
  for (const file of manifest.files) {
    if (!Number.isSafeInteger(file.size) || file.size < 0 || !/^[a-f0-9]{64}$/.test(file.sha256) || !Number.isInteger(file.mode) || file.mode < 0 || file.mode > 0o777 || (await stat(join(root, file.path))).size !== file.size || await hash(join(root, file.path)) !== file.sha256) throw new Error('Backup checksum/metadata mismatch');
  }
  // No destination is created until every file has passed verification.
  await mkdir(destination, { mode: 0o700 });
  for (const path of [...manifest.directories].sort((a, b) => a.split('/').length - b.split('/').length)) await mkdir(join(destination, path), { mode: 0o700 });
  for (const file of manifest.files) { const target = join(destination, file.path); await copyFile(join(root, file.path), target, constants.COPYFILE_EXCL); await chmod(target, file.mode & 0o700 || 0o600); if (await hash(target) !== file.sha256) throw new Error('Restore verification failed'); }
  return { files: manifest.files.length, directories: manifest.directories.length };
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const [operation, ...args] = process.argv.slice(2), sources: Record<string, string> = {}; let input = '', output = '', stopped = false;
    for (let i = 0; i < args.length; i++) {
      if (args[i] === '--stopped') stopped = true;
      else if (args[i] === '--output') output = args[++i];
      else if (args[i] === '--input') input = args[++i];
      else if (args[i] === '--source') { const value = args[++i], index = value.indexOf('='); if (index < 1 || Object.hasOwn(sources, value.slice(0, index))) throw new Error('Invalid source'); sources[value.slice(0, index)] = value.slice(index + 1); }
      else throw new Error('Unknown argument');
    }
    const result = operation === 'backup' ? await createBackup(sources, output, stopped) : operation === 'restore' ? await restoreBackup(input, output) : (() => { throw new Error('Expected backup or restore'); })();
    console.log(JSON.stringify({ ok: true, ...result }));
  } catch { console.error('Backup/restore failed. Check stopped writers, fresh absolute paths, manifest integrity and permissions. No existing destination is overwritten.'); process.exitCode = 1; }
}
