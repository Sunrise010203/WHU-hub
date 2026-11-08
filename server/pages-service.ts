import { randomUUID } from 'node:crypto';
import type { PagesRun, PagesSource, StaticDeployment } from '../shared/campus';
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
    if (!Array.isArray(data?.topics)) throw new PortalError(502, 'INVALID_RESPONSE', '无法核验项目分类。');
    repo = { ...repo, topics: data.topics };
  }
  if (repo.visibility !== 'campus' || repositoryScenario(repo.topics) === 'coursework' || repo.archived) throw new PortalError(403, 'SITE_VISIBILITY', '私有、课程作业或已归档项目不可公开托管。请使用单独的校内分享项目。');
  return repo;
}
function sameOwner(source: PagesSource, repo: Repository) {
  if (source.repositoryOwnerId !== null ? source.repositoryOwnerId !== repo.ownerId : source.repositoryOwner !== repo.owner) throw new PortalError(403, 'SITE_OWNER_CHANGED', '项目所有者已变化，请重新确认发布授权。');
}
const failureMessage = (error: unknown) => {
  const code = error instanceof PortalError ? error.code : '';
  if (['SITE_VISIBILITY', 'SITE_OWNER_CHANGED', 'NOT_FOUND', 'SESSION_EXPIRED'].includes(code)) return '项目不可访问、权限/所有者或公开范围发生变化；已暂停自动部署并撤下站点，请管理员重新检查。';
  if (code === 'INDEX_REQUIRED') return '发布目录缺少 index.html，请检查分支及目录。';
  if (['UNSAFE_STATIC_FILE', 'UNSAFE_STATIC_DIRECTORY'].includes(code)) return '目录包含不支持或敏感文件；请只提交已导出的网页资源。';
  if (code === 'SITE_TOO_LARGE' || code === 'FILE_TOO_LARGE') return '网页文件数量或大小超过上限（200 文件、单文件 1 MiB、合计 5 MiB）。';
  return '读取或发布失败，请检查分支、目录和 Pages 只读服务账号；旧公开版本保持不变。';
};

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
    let checkingProject = true;
    try {
      const identity = await this.reader(), repo = await publishableRepository(this.adapter, identity, id); sameOwner(source, repo);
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
      this.store.checked(source, commitSha);
      if (trigger === 'push' && source.lastCommitSha === commitSha) return;
      run.commitSha = commitSha; run.log.push(`固定提交 ${commitSha}，读取 /${source.directory || ''}。`); this.store.saveRun(run);
      const { files, bytes } = await readStaticFiles(this.adapter, identity, id, commitSha, source.directory);
      checkingProject = true;
      const final = await publishableRepository(this.adapter, identity, id); sameOwner(source, final);
      checkingProject = false;
      if (this.store.source(id)?.revision !== source.revision || !this.store.source(id)?.enabled) throw new PortalError(409, 'SOURCE_CHANGED', '发布源已变化。');
      const deployment: StaticDeployment = { id: randomUUID(), repositoryId: id, repositoryName: `${final.owner}/${final.name}`, commitSha, directory: source.directory, createdAt: new Date().toISOString(), fileCount: files.length, bytes };
      this.store.publish(deployment, files, previous, source.revision); run.deploymentId = deployment.id;
      this.finish(run, 'succeeded', `已校验 ${files.length} 个文件（${bytes} 字节），原子切换完成。未执行任何构建脚本。`);
    } catch (error) {
      const code = error instanceof PortalError ? error.code : '';
      if (['SOURCE_CHANGED', 'SITE_CHANGED'].includes(code) || this.store.source(id)?.revision !== source.revision) return this.finish(run, 'cancelled', '发布源或当前站点已被其他操作改变，本次部署取消，未覆盖现有版本。');
      const withdraw = ['SITE_VISIBILITY', 'SITE_OWNER_CHANGED'].includes(code) || checkingProject && ['NOT_FOUND', 'SESSION_EXPIRED'].includes(code);
      if (withdraw) { this.store.pauseSource(id); this.store.activate(id, null, this.store.active(id)); }
      this.store.checked(source, run.commitSha);
      this.finish(run, 'failed', !withdraw && ['NOT_FOUND', 'SESSION_EXPIRED'].includes(code) ? '无法读取分支或网页文件；请检查发布源。旧公开版本保持不变。' : failureMessage(error));
    }
  }
}
