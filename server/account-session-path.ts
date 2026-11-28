import { lstatSync } from 'node:fs';
import { writeFlag } from './management-auth';
import { privateDatabasePath } from './project-scheduling-config-path';

export function portalSessionDatabasePath(env: NodeJS.ProcessEnv, staticRoots: string[]) {
  const file = env.PORTAL_SESSION_DB_PATH;
  if (!file) throw Error('Shared portal sessions require explicit absolute persistent PORTAL_SESSION_DB_PATH');
  for (const name of [file, file + '-wal', file + '-shm', file + '-journal']) {
    if (lstatSync(name, { throwIfNoEntry: false })?.isSymbolicLink()) throw Error('Portal session files must not be symbolic links');
  }
  return privateDatabasePath(env, staticRoots, 'PORTAL_SESSION_DB_PATH', ['-wal', '-shm', '-journal']);
}
export function portalSessionConfig(env: NodeJS.ProcessEnv, mode: 'demo' | 'gitea', staticRoots: string[]) {
  const enabled = writeFlag(env, 'WEB_ACCOUNT_SHARED_SESSIONS_ENABLED');
  if (enabled && mode !== 'gitea') throw Error('Shared portal sessions require Gitea mode');
  const file = enabled || env.PORTAL_SESSION_DB_PATH !== undefined ? portalSessionDatabasePath(env, staticRoots) : undefined;
  return { enabled, file };
}
