import type { Repository } from '../shared/contracts';
import { DemoCollaboration, GiteaCollaboration } from './collaboration';
import { DemoAdapter } from './demo';
import { PortalError, validCommit, validRef, type Identity, type RepositoryAdapter } from './domain';
import { GiteaAdapter } from './gitea';
import { pagesFileBytes, type StaticFile } from './pages-files';

export const localPagesDirectory = 'site';
export const localPagesConflict = () => new PortalError(409, 'PAGES_PROJECT_CHANGED',
  '此项目已存在或已变化，无法作为新项目继续部署。请先核对，再从「已有项目」发布。');

export async function createLocalPagesProject(adapter: RepositoryAdapter, identity: Identity, name: string) {
  const service = adapter instanceof GiteaAdapter ? new GiteaCollaboration(adapter) :
    adapter instanceof DemoAdapter ? new DemoCollaboration(adapter) : null;
  if (!service) throw new PortalError(503, 'PAGES_PROJECT_UNAVAILABLE', '当前环境不能创建项目。');
  return service.create(identity, { name, description: '通过 WHU-hub Pages 部署的静态网站。', visibility: 'campus' });
}

export function verifyLocalPagesProject(repo: Repository, identity: Identity, name: string) {
  if (repo.name !== name || repo.owner !== identity.user.login ||
      repo.ownerId !== undefined && repo.ownerId !== identity.user.id ||
      repo.visibility !== 'campus' || repo.archived || !repo.permissions.admin || !repo.permissions.write) throw localPagesConflict();
}

export async function commitLocalPagesFiles(adapter: RepositoryAdapter, identity: Identity, repo: Repository, files: StaticFile[],
  allowCommit: boolean, beforeWrite: () => Promise<void>) {
  const branch = validRef(repo.defaultBranch), prefix = localPagesDirectory + '/';
  const tree = await adapter.tree(identity, repo.id, branch, '');
  const base = validCommit(tree.commitSha);
  let commit = base;
  if (!tree.entries.some(entry => entry.path.toLowerCase() === localPagesDirectory)) {
    if (!allowCommit) throw localPagesConflict();
    await beforeWrite();
    if (adapter instanceof DemoAdapter) {
      commit = adapter.commitPagesFiles(identity, repo.id, branch, base, files);
    } else if (adapter instanceof GiteaAdapter) {
      const result = await adapter.writeBinaryContents(identity, repo, JSON.stringify({
        branch, force_push: false, message: 'Publish static website with WHU-hub Pages',
        files: files.map(file => ({ operation: 'create', path: prefix + file.path, content: file.bytes.toString('base64') })),
      }));
      commit = validCommit(result.commit?.sha);
    } else throw new PortalError(503, 'PAGES_PROJECT_UNAVAILABLE', '当前环境不能提交项目文件。');
  }
  // A prior publish failure may have left a commit. Reuse it only if it contains exactly the requested site.
  const snapshot = await adapter.snapshot(identity, repo.id, commit);
  const entries = new Map(snapshot.entries.filter(entry => entry.path.startsWith(prefix) && entry.type !== 'dir').map(entry => [entry.path, entry]));
  if (snapshot.truncated || !snapshot.complete || !snapshot.readBytes || entries.size !== files.length) throw localPagesConflict();
  for (const file of files) {
    const path = prefix + file.path, entry = entries.get(path);
    if (entry?.type !== 'file' || !(await snapshot.readBytes(path, pagesFileBytes)).equals(file.bytes)) throw localPagesConflict();
  }
  return commit;
}
