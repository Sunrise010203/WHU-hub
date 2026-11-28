import { randomUUID } from 'node:crypto';
import { pagesLimits, type PagesRun, type PagesSource, type StaticDeployment } from '../shared/campus';
import type { Repository } from '../shared/contracts';
import { CampusStore } from './campus-store';
import { PortalError, validCommit, type Identity, type RepositoryAdapter } from './domain';
import { GiteaAdapter } from './gitea';
import { readStaticFiles } from './pages-files';
import { repositoryScenario } from './repository-policy';

export async function publishableRepository(adapter: RepositoryAdapter, identity: Identity, id: number) {
  let repo = await adapter.repo(identity, id);
  if (adapter instanceof GiteaAdapter) {
    const { data } = await adapter.request<{ topics: string[] }>(`/api/v1/repos/${encodeURIComponent(repo.owner)}/${encodeURIComponent(repo.name)}/topics`, identity);
    if (!Array.isArray(data?.topics) || data.topics.some(t => typeof t !== 'string')) throw new PortalError(502, 'INVALID_RESPONSE', '无法核验项目分类。');
    const final = await adapter.repo(identity, id);
    if (repo.ownerId !== final.ownerId || repo.owner !== final.owner || repo.name !== final.name) throw new PortalError(403, 'SITE_OWNER_CHANGED', '项目归属或名称已变化，请重新确认发布授权。');
    if (final.id !== id || !Number.isSafeInteger(final.ownerId) || Number(final.ownerId) <= 0 || typeof final.archived !== 'boolean') throw new PortalError(502, 'INVALID_RESPONSE', '无法核验项目身份和归档状态。');
    repo = { ...final, topics: data.topics };
  }
  if (repo.visibility !== 'campus' || repositoryScenario(repo.topics) === 'coursework' || repo.archived) throw new PortalError(403, 'SITE_VISIBILITY', '私有、课程作业或已归档项目不可公开托管。请使用单独的校内分享项目。');
  return repo;
}
function sameOwner(source: PagesSource, repo: Repository) {
  if (source.repositoryOwnerId !== null ? source.repositoryOwnerId !== repo.ownerId : source.repositoryOwner !== repo.owner) throw new PortalError(403, 'SITE_OWNER_CHANGED', '项目所有者已变化，请重新确认发布授权。');
}

export function samePublicationOwner(deployment: StaticDeployment, repo: Repository, native: boolean) {
  if (!Object.hasOwn(deployment, 'repositoryOwnerId') || native && (!Number.isSafeInteger(deployment.repositoryOwnerId) || Number(deployment.repositoryOwnerId) <= 0)) throw new PortalError(403, 'SITE_AUTHORIZATION_REQUIRED', '旧发布缺少可靠的所有者授权绑定，请管理员重新发布。');
  if (deployment.repositoryId !== repo.id || deployment.repositoryName !== `${repo.owner}/${repo.name}` || deployment.repositoryOwnerId !== null && deployment.repositoryOwnerId !== repo.ownerId) throw new PortalError(403, 'SITE_OWNER_CHANGED', '项目归属或名称已变化，请重新确认发布授权。');
}

// Public authorization is independent of deployment polling, source.enabled and previous successful reads.
export class PagesPublicAccess {
  constructor(private adapter: RepositoryAdapter, private store: CampusStore, private reader: () => Promise<Identity>, private maintenance = false) {}
  async verify(deployment: StaticDeployment) {
    if (this.maintenance) throw new PortalError(503, 'PAGES_ELIGIBILITY_UNAVAILABLE', '维护期间暂停公开静态内容。');
    try {
      if (!Object.hasOwn(deployment, 'repositoryOwnerId')) throw new PortalError(403, 'SITE_AUTHORIZATION_REQUIRED', '旧发布需要重新授权。');
      const repo = await publishableRepository(this.adapter, await this.reader(), deployment.repositoryId);
      samePublicationOwner(deployment, repo, this.adapter instanceof GiteaAdapter);
    } catch (error) {
      const definitive = error instanceof PortalError && ['SITE_VISIBILITY', 'SITE_OWNER_CHANGED', 'SITE_AUTHORIZATION_REQUIRED', 'NOT_FOUND', 'SESSION_EXPIRED', 'ACCOUNT_DISABLED'].includes(error.code);
      if (definitive) {
        // A stale check may revoke only the version it inspected, never a concurrently republished site.
        if (this.store.active(deployment.repositoryId) === deployment.id) {
          this.store.activate(deployment.repositoryId, null, deployment.id); this.store.pauseSource(deployment.repositoryId);
        }
        throw new PortalError(404, 'SITE_WITHDRAWN', '站点已撤下，或公开资格已失效。');
      }
      // Preserve artifacts/active on transient failures, but do not serve any of their bytes.
      throw new PortalError(503, 'PAGES_ELIGIBILITY_UNAVAILABLE', '暂时无法核验站点公开资格。');
    }
  }
}
const failureMessage = (error: unknown) => {
  const code = error instanceof PortalError ? error.code : '';
  if (['SITE_VISIBILITY', 'SITE_OWNER_CHANGED', 'SITE_AUTHORIZATION_REQUIRED', 'NOT_FOUND', 'SESSION_EXPIRED'].includes(code)) return '项目不可访问、权限/所有者或公开授权发生变化；已暂停自动部署并撤下站点，请管理员重新检查。';
  if (code === 'INDEX_REQUIRED') return '发布目录缺少 index.html，请检查所选分支和目录。';
  if (['UNSAFE_STATIC_FILE', 'UNSAFE_STATIC_DIRECTORY'].includes(code)) return '目录包含不支持或敏感文件；请只提交已导出的网页资源。';
  if (code === 'SITE_TOO_LARGE' || code === 'FILE_TOO_LARGE') return `无法读取完整发布目录，或资源超限（${pagesLimits.files} 个文件、单文件 ${pagesLimits.fileMiB} MiB、合计 ${pagesLimits.siteMiB} MiB）。请检查所选分支和目录，或删减静态资源。`;
  return '读取或发布失败，请检查分支、目录和 Pages 只读服务账号；旧公开版本保持不变。';
};
const retryMinutes = [1, 5];

export class PagesPublisher {
  private work = new Map<number, Promise<void>>();
  constructor(private adapter: RepositoryAdapter, private store: CampusStore, private reader: () => Promise<Identity>) {}
  recover() {
    for (const source of this.store.sources()) for (const run of this.store.runs(source.repositoryId)) if (run.status === 'running') {
      this.finish(run, 'failed', '上次部署因服务重启而中断；旧版本未被替换。可手动重新部署。');
    }
  }
  async tick() { for (const source of this.store.sources()) if (source.enabled && !this.work.has(source.repositoryId)) await this.deploy(source.repositoryId, 'push'); }
  async close() { await Promise.allSettled(this.work.values()); }
  running(id: number) { return this.work.has(id); }
  deploy(id: number, trigger: PagesRun['trigger']) {
    if (this.work.has(id)) throw new PortalError(409, 'DEPLOYMENT_RUNNING', '该项目正在部署，请稍后查看结果。');
    const work = this.run(id, trigger); this.work.set(id, work);
    return work.finally(() => this.work.delete(id));
  }
  private finish(run: PagesRun, status: PagesRun['status'], message: string) {
    run.status = status; run.finishedAt = new Date().toISOString(); run.log.push(message); this.store.saveRun(run);
  }
  private async run(id: number, trigger: PagesRun['trigger']) {
    const source = this.store.source(id); if (!source?.enabled) return;
    const previous = this.store.active(id);
    const run: PagesRun = { id: randomUUID(), repositoryId: id, sourceRevision: source.revision, branch: source.branch, directory: source.directory,
      commitSha: null, trigger, status: 'running', startedAt: new Date().toISOString(), finishedAt: null, deploymentId: null, log: ['检查已授权的公开项目与发布分支。'] };
    let checkingProject = true, retriesUsed = 0;
    try {
      const identity = await this.reader(), repo = await publishableRepository(this.adapter, identity, id); sameOwner(source, repo);
      if (this.adapter instanceof GiteaAdapter && (!Number.isSafeInteger(source.repositoryOwnerId) || Number(source.repositoryOwnerId) <= 0)) throw new PortalError(403, 'SITE_AUTHORIZATION_REQUIRED', '旧发布源需要重新授权。');
      checkingProject = false;
      let commitSha: string;
      if (this.adapter instanceof GiteaAdapter) {
        const { data } = await this.adapter.request<{ commit: { id: string } }>(`/api/v1/repos/${encodeURIComponent(repo.owner)}/${encodeURIComponent(repo.name)}/branches/${encodeURIComponent(source.branch)}`, identity);
        commitSha = validCommit(data.commit?.id);
      } else {
        const tree = await this.adapter.tree(identity, id, source.branch, '');
        if (!tree.branches.includes(source.branch)) throw new PortalError(400, 'INVALID_BRANCH', '请选择已有分支。');
        commitSha = validCommit(tree.commitSha);
      }
      const scheduled = source.retry?.commitSha === commitSha ? source.retry : undefined;
      if (trigger === 'push' && source.lastCommitSha === commitSha && (!scheduled || Date.now() < scheduled.notBefore)) {
        this.store.checked(source, commitSha, scheduled);
        return;
      }
      if (!this.store.checked(source, commitSha, undefined)) throw new PortalError(409, 'SOURCE_CHANGED', '发布源已变化。');
      if (trigger === 'push' && scheduled) retriesUsed = scheduled.retriesUsed + 1;
      run.commitSha = commitSha;
      if (retriesUsed) run.log.push(`开始第 ${retriesUsed} 次自动重试。`);
      run.log.push(`固定提交 ${commitSha}，读取 /${source.directory || ''}。`); this.store.saveRun(run);
      const { files, bytes } = await readStaticFiles(this.adapter, identity, id, commitSha, source.directory);
      checkingProject = true;
      const final = await publishableRepository(this.adapter, identity, id); sameOwner(source, final);
      checkingProject = false;
      if (this.store.source(id)?.revision !== source.revision || !this.store.source(id)?.enabled) throw new PortalError(409, 'SOURCE_CHANGED', '发布源已变化。');
      const deployment: StaticDeployment = { id: randomUUID(), repositoryId: id, repositoryName: `${final.owner}/${final.name}`, repositoryOwnerId: final.ownerId ?? null, commitSha, directory: source.directory, createdAt: new Date().toISOString(), fileCount: files.length, bytes };
      this.store.publish(deployment, files, previous, { mode: 'branch', revision: source.revision }); run.deploymentId = deployment.id;
      this.finish(run, 'succeeded', `已校验 ${files.length} 个文件（${bytes} 字节），原子切换完成。未执行任何构建脚本。`);
    } catch (error) {
      const code = error instanceof PortalError ? error.code : '';
      if (['SOURCE_CHANGED', 'SITE_CHANGED'].includes(code) || this.store.source(id)?.revision !== source.revision) return this.finish(run, 'cancelled', '发布源或当前站点已被其他操作改变，本次部署取消，未覆盖现有版本。');
      const withdraw = ['SITE_VISIBILITY', 'SITE_OWNER_CHANGED', 'SITE_AUTHORIZATION_REQUIRED'].includes(code) || checkingProject && ['NOT_FOUND', 'SESSION_EXPIRED'].includes(code);
      let message = !withdraw && ['NOT_FOUND', 'SESSION_EXPIRED'].includes(code) ? '无法读取分支或网页文件；请检查发布源。旧公开版本保持不变。' : failureMessage(error);
      if (withdraw) {
        this.store.pauseSource(id); this.store.activate(id, null, this.store.active(id));
      } else {
        let retry = run.commitSha ? undefined : source.retry;
        if (trigger !== 'manual' && run.commitSha && ['UPSTREAM_BUSY', 'UPSTREAM_UNAVAILABLE'].includes(code)) {
          const minutes = retryMinutes[retriesUsed];
          if (minutes) {
            retry = { commitSha: run.commitSha, retriesUsed, notBefore: Date.now() + minutes * 60_000 };
            message += ` 已安排第 ${retriesUsed + 1} 次自动重试，最早 ${minutes} 分钟后执行。`;
          } else message += ' 自动重试已达上限，可手动重新部署。';
        }
        this.store.checked(source, run.commitSha ?? source.lastCommitSha, retry);
      }
      this.finish(run, 'failed', message);
    }
  }
}
