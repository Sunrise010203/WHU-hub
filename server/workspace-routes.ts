import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Repository, WorkspaceRepositories, WorkspaceRepository } from '../shared/contracts';
import type { Collaboration } from './collaboration';
import type { DemoAdapter } from './demo';
import { GiteaAdapter } from './gitea';
import { PortalError, validCommit, type Identity } from './domain';
import { repositoryScenario } from './repository-policy';
import { discoveryOptions } from './discovery-options';

export function workspaceRoutes(app: FastifyInstance, adapter: GiteaAdapter | DemoAdapter, service: Collaboration, options: {
  requireUser(request: FastifyRequest): Promise<Identity>;
  access(request: FastifyRequest, id: number): Promise<{ identity: Identity; repo: Repository }>;
}) {
  app.get('/api/portal/v1/workspace/repos', async (request): Promise<WorkspaceRepositories> => {
    const identity = await options.requireUser(request), userId = identity.user.id, query = request.query as Record<string, unknown>;
    const invalid = () => new PortalError(400, 'INVALID_WORKSPACE_QUERY', '工作台分页或筛选参数无效。');
    const integer = (value: unknown, fallback: number, max: number) => {
      if (value === undefined) return fallback;
      if (typeof value !== 'string' || !/^[1-9]\d*$/.test(value) || !Number.isSafeInteger(Number(value)) || Number(value) > max) throw invalid();
      return Number(value);
    };
    if (Object.keys(query).some(key => !['scope', 'query', 'page', 'limit', 'sort', 'filter'].includes(key)) || query.scope !== undefined && (typeof query.scope !== 'string' || !['mine', 'campus'].includes(query.scope)) || query.query !== undefined && (typeof query.query !== 'string' || query.query.length > 200)) throw invalid();
    const page = await adapter.list(identity, { scope: (query.scope || 'mine') as 'mine' | 'campus', query: (query.query as string || '').trim(), page: integer(query.page, 1, 10000), limit: integer(query.limit, 12, 20), ...discoveryOptions(query) });
    const items: WorkspaceRepository[] = [];
    for (const listed of page.items) {
      const initial = await options.access(request, listed.id), repo = initial.repo;
      if (initial.identity.user.id !== userId) throw new PortalError(409, 'WORKSPACE_CHANGED', '项目权限或身份已变化，请刷新工作台。');
      if (adapter instanceof GiteaAdapter) {
        const { data } = await adapter.request<{ topics: string[] }>(`/api/v1/repos/${encodeURIComponent(repo.owner)}/${encodeURIComponent(repo.name)}/topics`, initial.identity);
        repo.topics = data.topics;
      }
      const scenario = repositoryScenario(repo.topics);
      const latestCommit = repo.empty ? null : (await service.commits(initial.identity, repo, repo.defaultBranch, 1)).items[0] || null;
      if (!repo.empty && !latestCommit) throw new PortalError(502, 'INVALID_WORKSPACE_RESPONSE', '非空项目缺少默认分支提交。');
      let sha: string | null = null;
      try { sha = latestCommit ? validCommit(latestCommit.sha) : null; }
      catch { throw new PortalError(502, 'INVALID_WORKSPACE_RESPONSE', '默认分支提交编号无效。'); }
      const collaborators = repo.permissions.admin ? (await service.members(initial.identity, repo, 1)).items.map(member => member.user) : null;
      const reviews = repo.empty || repo.pullsEnabled === false ? { items: [], page: 1, hasMore: false } : await service.list(initial.identity, repo, 'pulls', 'open', 1);
      items.push({ repository: repo, scenario, visibilityLocked: scenario === 'coursework', latestCommit,
        branch: sha ? { kind: 'branch', name: repo.defaultBranch, commitSha: sha, objectSha: sha } : null,
        collaborators, reviews: reviews as WorkspaceRepository['reviews'] });
    }
    // Recheck all cards after the last upstream read, not just each card during aggregation.
    for (const { repository: repo } of items) {
      const final = await options.access(request, repo.id);
      if (final.identity.user.id !== userId || final.repo.id !== repo.id || final.repo.owner !== repo.owner || final.repo.name !== repo.name || final.repo.visibility !== repo.visibility || final.repo.defaultBranch !== repo.defaultBranch || !final.repo.permissions.read || final.repo.permissions.admin !== repo.permissions.admin || final.repo.permissions.write !== repo.permissions.write) throw new PortalError(409, 'WORKSPACE_CHANGED', '项目权限或身份已变化，请刷新工作台。');
    }
    await options.requireUser(request);
    return { ...page, items };
  });
}
