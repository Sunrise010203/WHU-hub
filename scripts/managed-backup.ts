import { lstat, readdir, readFile, writeFile } from 'node:fs/promises';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { parse } from 'dotenv';
import { databaseInventory } from '../ops/runtime-policy';
import { createBackup, restoreBackup } from './offline-backup';

export interface BackupPlan {
  version: 1;
  environmentFile: string;
  externalDatabase: 'none' | 'postgresql' | 'mysql';
  sources: { portal: string; gitea: string; config: string; keys: string; external?: string };
}
const inside = (parent: string, child: string) => {
  const value = relative(resolve(parent), resolve(child));
  return !!value && value !== '..' && !value.startsWith('..' + sep) && !isAbsolute(value);
};
function strictObject(value: unknown, fields: string[]) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).some(key => !fields.includes(key))) throw Error('Invalid backup plan');
}
export function parseBackupPlan(value: unknown): BackupPlan {
  strictObject(value, ['version', 'environmentFile', 'externalDatabase', 'sources']);
  const plan = value as BackupPlan;
  strictObject(plan.sources, ['portal', 'gitea', 'config', 'keys', 'external']);
  if (plan.version !== 1 || typeof plan.environmentFile !== 'string' || !isAbsolute(plan.environmentFile) || !['none', 'postgresql', 'mysql'].includes(plan.externalDatabase)) throw Error('Invalid backup plan');
  for (const key of ['portal', 'gitea', 'config', 'keys'] as const) if (typeof plan.sources[key] !== 'string' || !isAbsolute(plan.sources[key])) throw Error('Missing absolute backup source');
  if (plan.sources.external !== undefined && (typeof plan.sources.external !== 'string' || !isAbsolute(plan.sources.external))) throw Error('Invalid external snapshot source');
  if (plan.externalDatabase !== 'none' && !plan.sources.external) throw Error('External database requires a separately prepared consistent snapshot');
  if (!inside(plan.sources.config, plan.environmentFile)) throw Error('Environment file must be included in protected config source');
  return plan;
}
async function regular(file: string, maxBytes = Infinity) {
  for (let cursor = resolve(file); ; cursor = resolve(cursor, '..')) {
    if ((await lstat(cursor)).isSymbolicLink()) throw Error('Linked backup path is forbidden');
    if (resolve(cursor, '..') === cursor) break;
  }
  const item = await lstat(file);
  if (!item.isFile() || item.isSymbolicLink() || item.size > maxBytes) throw Error('Required backup file is missing, linked or oversized');
  return item;
}
export async function inspectBackupPlan(raw: unknown) {
  const plan = parseBackupPlan(raw);
  await regular(plan.environmentFile, 1024 * 1024);
  const env = parse(await readFile(plan.environmentFile));
  const databases = databaseInventory(env);
  for (const item of databases) await regular(join(plan.sources.portal, ...item.relative.split('/')));
  for (const [label, directory] of Object.entries(plan.sources)) {
    const item = await lstat(directory);
    if (!item.isDirectory() || item.isSymbolicLink() || !(await readdir(directory)).length) throw Error('Backup sources must be nonempty real directories');
    // Also validate non-overlap before creating a destination, including key roots.
    for (const [other, path] of Object.entries(plan.sources)) if (label !== other && (resolve(path) === resolve(directory) || inside(path, directory) || inside(directory, path))) throw Error('Backup sources overlap');
  }
  const environmentFile = 'config/' + relative(plan.sources.config, plan.environmentFile).split(sep).join('/');
  return { plan, databases, environmentFile };
}
export async function createManagedBackup(raw: unknown, output: string, stopped: boolean) {
  if (!stopped) throw Error('All writers must be stopped explicitly');
  const { plan, databases, environmentFile } = await inspectBackupPlan(raw);
  const result = await createBackup(plan.sources, output, true);
  const file = join(output, 'manifest.json'), manifest = JSON.parse(await readFile(file, 'utf8'));
  manifest.managed = { version: 1, environmentFile, externalDatabase: plan.externalDatabase, databases: databases.map(({ key, relative }) => ({ key, relative })) };
  await writeFile(file, JSON.stringify(manifest, null, 2), { mode: 0o600 });
  return { ...result, databases: databases.map(item => item.key), externalDatabase: plan.externalDatabase };
}
export async function restoreManagedBackup(input: string, output: string) {
  if (!isAbsolute(input) || !isAbsolute(output)) throw Error('Restore paths must be absolute');
  await regular(join(input, 'manifest.json'), 64 * 1024 * 1024);
  const manifest = JSON.parse(await readFile(join(input, 'manifest.json'), 'utf8'));
  const coverage = manifest.managed;
  const safe = (value: unknown): value is string => typeof value === 'string' && !!value && !/[\\:\x00-\x1f\x7f]/.test(value) && value.split('/').every(p => p !== '' && p !== '.' && p !== '..');
  if (!coverage || coverage.version !== 1 || !safe(coverage.environmentFile) || !coverage.environmentFile.startsWith('config/') || !Array.isArray(coverage.databases) || !Array.isArray(manifest.files) || !['none', 'postgresql', 'mysql'].includes(coverage.externalDatabase)) throw Error('Missing managed backup coverage');
  const names = new Set(manifest.files.map((f: { path: string }) => f.path));
  if (!names.has(coverage.environmentFile) || !['portal', 'gitea', 'config', 'keys'].every(label => manifest.sources?.includes(label)) || coverage.externalDatabase !== 'none' && !manifest.sources?.includes('external')) throw Error('Required backup source missing');
  await regular(join(input, ...coverage.environmentFile.split('/')), 1024 * 1024);
  const expected = databaseInventory(parse(await readFile(join(input, ...coverage.environmentFile.split('/')))));
  const expectedSet = expected.map(({ key, relative }) => `${key}:${relative}`).sort();
  if (coverage.databases.some((item: { key: string; relative: string }) => !item || !safe(item.relative) || typeof item.key !== 'string') || JSON.stringify(expectedSet) !== JSON.stringify(coverage.databases.map((item: { key: string; relative: string }) => `${item.key}:${item.relative}`).sort()) || expected.some(item => !names.has('portal/' + item.relative))) throw Error('Incomplete database coverage');
  // The existing restore verifies EVERY hash and path before creating a new tree.
  const result = await restoreBackup(input, output);
  for (const item of expected) {
    const db = new DatabaseSync(join(output, 'portal', ...item.relative.split('/')), { readOnly: true });
    try { if (Object.values(db.prepare('PRAGMA quick_check(1)').get()!)[0] !== 'ok') throw Error('Restored database integrity failure'); }
    finally { db.close(); }
  }
  return { ...result, databases: expected.map(item => item.key), sqliteQuickCheck: 'PASS', externalDatabase: coverage.externalDatabase };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const [operation, ...args] = process.argv.slice(2), options: Record<string, string | boolean> = {};
    for (let i = 0; i < args.length; i++) {
      const key = args[i];
      if (!['--plan', '--output', '--input', '--stopped', '--dry-run'].includes(key) || Object.hasOwn(options, key)) throw Error('Invalid argument');
      if (key === '--stopped' || key === '--dry-run') options[key] = true;
      else { const value = args[++i]; if (!value || value.startsWith('--')) throw Error('Missing argument'); options[key] = value; }
    }
    if (operation === 'backup') {
      if (typeof options['--plan'] !== 'string' || options['--input']) throw Error('Invalid backup arguments');
      const plan = JSON.parse(await readFile(options['--plan'], 'utf8'));
      if (options['--dry-run']) { const info = await inspectBackupPlan(plan); console.log(JSON.stringify({ ok: true, dryRun: true, databases: info.databases.map(d => d.key), sources: Object.keys(info.plan.sources), externalDatabase: info.plan.externalDatabase })); }
      else { if (typeof options['--output'] !== 'string') throw Error('Missing output'); console.log(JSON.stringify({ ok: true, ...await createManagedBackup(plan, options['--output'], options['--stopped'] === true) })); }
    } else if (operation === 'restore') {
      if (typeof options['--input'] !== 'string' || typeof options['--output'] !== 'string' || options['--plan'] || options['--dry-run'] || options['--stopped']) throw Error('Invalid restore arguments');
      console.log(JSON.stringify({ ok: true, ...await restoreManagedBackup(options['--input'], options['--output']) }));
    } else throw Error('Expected backup or restore');
  } catch { console.error('Managed backup/restore refused: check explicit plan, stopped writers, protected sources, complete stores and fresh destination. No configuration values are logged.'); process.exitCode = 1; }
}
