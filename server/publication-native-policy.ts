import { createHash, randomUUID } from 'node:crypto';
import { existsSync, lstatSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { PortalError, type Identity } from './domain';
import { GiteaAdapter } from './gitea';
import type { PublicationReviewStore } from './publication-review-store';

const maxBytes = 2 * 1024 * 1024;
export function publicationNativePolicy(path: string, database: string, roots: string[], store: PublicationReviewStore, adapter: GiteaAdapter, service: Identity, requireRevisions = false) {
  if (!isAbsolute(path) || !lstatSync(dirname(path)).isDirectory()) throw Error('Publication policy directory must be provisioned before startup');
  const canonicalPath = join(realpathSync(dirname(path)), basename(path));
  const canonicalDatabase = database === ':memory:' ? database : realpathSync(database);
  if ([canonicalDatabase, canonicalDatabase + '-wal', canonicalDatabase + '-shm'].includes(canonicalPath)) {
    throw Error('Publication policy requires an independent absolute path');
  }
  for (const root of roots) {
    const fromRoot = relative(existsSync(root) ? realpathSync(root) : resolve(root), canonicalPath);
    if (!fromRoot || !fromRoot.startsWith('..') && !isAbsolute(fromRoot)) throw Error('Publication policy must not be publicly served');
  }
  function synchronize() {
    const data = JSON.stringify({ version: 1, repositories: store.nativeRules() });
    if (Buffer.byteLength(data) > maxBytes) throw Error('Publication policy exceeds the native read limit');
    const existing = lstatSync(path, { throwIfNoEntry: false });
    if (existing && (!existing.isFile() || existing.nlink !== 1 || existing.size > maxBytes)) throw Error('Unsafe publication policy file');
    if (!existing || readFileSync(path, 'utf8') !== data) {
      const temporary = path + '.' + randomUUID();
      try {
        writeFileSync(temporary, data, { mode: 0o640, flag: 'wx', flush: true });
        renameSync(temporary, path);
      } finally { rmSync(temporary, { force: true }); }
    }
    return 'v1:' + createHash('sha256').update(data).digest('hex');
  }
  synchronize();
  return {
    async certify(requirePrivateFork = false) {
      const expected = synchronize();
      if (await adapter.readPublicationPolicy(service, requireRevisions, requirePrivateFork) !== expected) {
        throw new PortalError(503, 'PUBLICATION_NATIVE_POLICY_UNVERIFIED', '代码服务尚未确认当前发布权限策略，请联系管理员。');
      }
    },
    synchronize,
  };
}
