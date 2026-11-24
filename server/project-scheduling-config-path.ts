import { existsSync, lstatSync, realpathSync, statSync } from 'node:fs';
import path from 'node:path';

function resolved(file: string, transientSidecar = false): string {
  const absolute = path.resolve(file); let parent = absolute;
  if (transientSidecar) {
    // SQLite can unlink/recreate a regular peer sidecar at any time; its generated filename needs only a canonical parent. Links still require full resolution.
    const entry = lstatSync(absolute, { throwIfNoEntry: false });
    if (!entry || entry.isFile()) return path.join(resolved(path.dirname(absolute)), path.basename(absolute));
  }
  while (!existsSync(parent)) { const next = path.dirname(parent); if (next === parent) throw Error('Cannot resolve scheduling database path'); parent = next; }
  return path.resolve(realpathSync(parent), path.relative(parent, absolute));
}
export function projectSchedulingDatabasePath(env: NodeJS.ProcessEnv, staticRoots: string[]): string {
  const file = env.PROJECT_SCHEDULING_DB_PATH;
  if (!file || !path.isAbsolute(file) || /[\x00-\x1f]/.test(file) || process.platform === 'win32' && file.slice(path.parse(file).root.length).includes(':')) throw Error('Scheduling configurations require explicit absolute persistent PROJECT_SCHEDULING_DB_PATH');
  const target = resolved(file);
  for (const file of [target, target + '-wal', target + '-shm']) for (const root of ['public', 'dist', ...staticRoots]) {
    const rel = path.relative(resolved(root), resolved(file));
    if (!rel || rel !== '..' && !rel.startsWith('..' + path.sep) && !path.isAbsolute(rel)) throw Error('Scheduling database must not be publicly served');
  }
  const defaults = { PROJECT_FIELDS_DB_PATH: '.runtime/project-fields.sqlite', PROJECT_VIEWS_DB_PATH: '.runtime/project-views.sqlite', CAMPUS_DB_PATH: '.runtime/campus.sqlite', ORGANIZATION_DB_PATH: '.runtime/organization-invitations.sqlite' };
  const others = Object.entries({ ...defaults, ...env }).filter(([name, value]) => name !== 'PROJECT_SCHEDULING_DB_PATH' && name.endsWith('_DB_PATH') && value && value !== ':memory:').map(([, value]) => value!);
  for (const other of others) for (const a of [target, target + '-wal', target + '-shm']) for (const b of [other, other + '-wal', other + '-shm']) {
    if (path.relative(resolved(a), resolved(b, b !== other)) === '') throw Error('Scheduling configurations require a distinct dedicated database and sidecars');
  }
  for (const p of [target, target + '-wal', target + '-shm']) if (existsSync(p)) { const s = statSync(p); if (!s.isFile() || s.nlink !== 1) throw Error('Scheduling configurations require dedicated regular files without hardlinks'); }
  return target;
}
