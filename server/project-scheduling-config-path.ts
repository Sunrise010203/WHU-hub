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
  return privateDatabasePath(env, staticRoots, 'PROJECT_SCHEDULING_DB_PATH');
}
export function privateDatabasePath(env: NodeJS.ProcessEnv, staticRoots: string[], variable: string, sidecars = ['-wal', '-shm'], transientOwnSidecars = false): string {
  const file = env[variable];
  if (!file || !path.isAbsolute(file) || /[\x00-\x1f]/.test(file) || process.platform === 'win32' && file.slice(path.parse(file).root.length).includes(':')) throw Error(`Private storage requires explicit absolute persistent ${variable}`);
  const target = resolved(file);
  const files = (base: string) => [base, ...sidecars.map(side => base + side)];
  for (const file of files(target)) for (const root of ['public', 'dist', ...staticRoots]) {
    const rel = path.relative(resolved(root), resolved(file, transientOwnSidecars && file !== target));
    if (!rel || rel !== '..' && !rel.startsWith('..' + path.sep) && !path.isAbsolute(rel)) throw Error(`${variable} database must not be publicly served`);
  }
  const defaults = { PROJECT_FIELDS_DB_PATH: '.runtime/project-fields.sqlite', PROJECT_VIEWS_DB_PATH: '.runtime/project-views.sqlite', CAMPUS_DB_PATH: '.runtime/campus.sqlite', ORGANIZATION_DB_PATH: '.runtime/organization-invitations.sqlite' };
  const others = Object.entries({ ...defaults, ...env }).filter(([name, value]) => name !== variable && name.endsWith('_DB_PATH') && value && value !== ':memory:').map(([, value]) => value!);
  for (const other of others) for (const a of files(target)) for (const b of files(other)) {
    if (path.relative(resolved(a, transientOwnSidecars && a !== target), resolved(b, b !== other)) === '') throw Error(`${variable} requires a distinct dedicated database and sidecars`);
  }
  for (const p of files(target)) {
    const s = statSync(p, { throwIfNoEntry: false });
    if (s && (!s.isFile() || s.nlink !== 1)) throw Error(`${variable} requires dedicated regular files without hardlinks`);
  }
  return target;
}
