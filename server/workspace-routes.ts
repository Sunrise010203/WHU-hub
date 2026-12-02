import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Repository, WorkspaceRepositories, WorkspaceRepository } from '../shared/contracts';
import type { Collaboration } from './collaboration';
import type { DemoAdapter } from './demo';
import { GiteaAdapter } from './gitea';
import { PortalError, validCommit, type Identity } from './domain';
import { repositoryScenario } from './repository-policy';
import { repositoryCollege, repositoryLicenseFromTopics } from '../shared/repository-catalog';
import { discoveryOptions } from './discovery-options';

// Keep card reads bounded and drain already-started work before returning any error.
async function workspaceMap<T, R>(items: T[], read: (item: T) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0, failed = false, failure: unknown;
  await Promise.all(Array.from({ length: Math.min(4, items.length) }, async () => {
    while (!failed && next < items.length) {
      const index = next++;
      try { results[index] = await read(items[index]); }
      catch (error) { if (!failed) { failed = true; failure = error; } }
    }
  }));
  if (failed) throw failure;
  return results;
}

export function workspaceRoutes(app: FastifyInstance, adapter: GiteaAdapter | DemoAdapter, service: Collaboration, options: {
  requireUser(request: FastifyRequest): Promise<Identity>;
  access(request: FastifyRequest, id: number): Promise<{ identity: Identity; repo: Repository }>;
}) {
  app.get('/api/portal/v1/workspace/repos', async (request): Promise<WorkspaceRepositories> => {
    const identity = await options.requireUser(request), userId = identity.user.id, login = identity.user.login, query = request.query as Record<string, unknown>;
    const invalid = () => new PortalError(400, 'INVALID_WORKSPACE_QUERY', '工作台分页或筛选参数无效。');
    const integer = (value: unknown, fallback: number, max: number) => {
      if (value === undefined) return fallback;
      if (typeof value !== 'string' || !/^[1-9]\d*$/.test(value) || !Number.isSafeInteger(Number(value)) || Number(value) > max) throw invalid();
      return Number(value);
    };
    if (Object.keys(query).some(key => !['scope', 'query', 'page', 'limit', 'sort', 'filter', 'language', 'topic', 'college'].includes(key)) || query.scope !== undefined && (typeof query.scope !== 'string' || !['mine', 'campus'].includes(query.scope)) || query.query !== undefined && (typeof query.query !== 'string' || query.query.length > 200)) throw invalid();
    const page = await adapter.list(identity, {
      scope: (query.scope || 'mine') as 'mine' | 'campus',
      query: (query.query as string || '').trim(),
      page: integer(query.page, 1, 10000),
      limit: integer(query.limit, 12, 20),
      ...discoveryOptions(query),
      // Cards read topics within their bounded workers. List metadata is only needed for active metadata filters.
      skipMetadataEnrichment: true,
    });
    const items = await workspaceMap<Repository, WorkspaceRepository>(page.items, async listed => {
      const initial = await options.access(request, listed.id), repo = initial.repo;
      if (initial.identity !== identity || initial.identity.user.id !== userId || initial.identity.user.login !== login) throw new PortalError(409, 'WORKSPACE_CHANGED', '项目权限或身份已变化，请刷新工作台。');
      if (adapter instanceof GiteaAdapter) {
        const [{ data }, metadata] = await Promise.all([
          adapter.request<{ topics: string[] }>(`/api/v1/repos/${encodeURIComponent(repo.owner)}/${encodeURIComponent(repo.name)}/topics`, initial.identity),
          adapter.enrichRepository(initial.identity, { ...repo, language: repo.language || listed.language }, { language: true }),
        ]);
        repo.language = metadata.language;
        if (!data || !Array.isArray(data.topics) || data.topics.some(topic => typeof topic !== 'string')) throw new PortalError(502, 'INVALID_WORKSPACE_RESPONSE', '项目分类响应无效。');
        repo.topics = data.topics;
        const college = repositoryCollege(data.topics);
        if (college) repo.college = college;
        if (!repo.license) {
          const fromTopic = repositoryLicenseFromTopics(data.topics);
          if (fromTopic) repo.license = fromTopic;
        }
      }
      const scenario = repositoryScenario(repo.topics);
      const latestCommit = repo.empty ? null : (await service.commits(initial.identity, repo, repo.defaultBranch, 1)).items[0] || null;
      if (!repo.empty && !latestCommit) throw new PortalError(502, 'INVALID_WORKSPACE_RESPONSE', '非空项目缺少默认分支提交。');
      let sha: string | null = null;
      try { sha = latestCommit ? validCommit(latestCommit.sha) : null; }
      catch { throw new PortalError(502, 'INVALID_WORKSPACE_RESPONSE', '默认分支提交编号无效。'); }
      const collaborators = repo.permissions.admin ? (await service.members(initial.identity, repo, 1)).items.map(member => member.user) : null;
      const reviews = repo.empty || repo.pullsEnabled === false ? { items: [], page: 1, hasMore: false } : await service.list(initial.identity, repo, 'pulls', 'open', 1);
      return { repository: repo, scenario, visibilityLocked: scenario === 'coursework', latestCommit,
        branch: sha ? { kind: 'branch', name: repo.defaultBranch, commitSha: sha, objectSha: sha } : null,
        collaborators, reviews: reviews as WorkspaceRepository['reviews'] };
    });
    // Recheck all cards after the last upstream read, not just each card during aggregation.
    await workspaceMap(items, async ({ repository: repo }) => {
      const final = await options.access(request, repo.id);
      if (final.identity !== identity || final.identity.user.id !== userId || final.identity.user.login !== login || final.repo.id !== repo.id || final.repo.ownerId !== repo.ownerId || final.repo.owner !== repo.owner || final.repo.name !== repo.name || final.repo.visibility !== repo.visibility || final.repo.defaultBranch !== repo.defaultBranch || final.repo.archived !== repo.archived || final.repo.empty !== repo.empty || final.repo.pullsEnabled !== repo.pullsEnabled || !final.repo.permissions.read || final.repo.permissions.admin !== repo.permissions.admin || final.repo.permissions.write !== repo.permissions.write) throw new PortalError(409, 'WORKSPACE_CHANGED', '项目权限或身份已变化，请刷新工作台。');
    });
    const finalIdentity = await options.requireUser(request);
    if (finalIdentity !== identity || finalIdentity.user.id !== userId || finalIdentity.user.login !== login) throw new PortalError(409, 'WORKSPACE_CHANGED', '项目权限或身份已变化，请刷新工作台。');
    return { ...page, items };
  });
}
