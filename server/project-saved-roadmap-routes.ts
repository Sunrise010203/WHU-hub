import type { FastifyInstance, FastifyRequest } from 'fastify';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import type { ProjectPortfolioRequest } from '../shared/project-portfolio';
import type { DemoAdapter } from './demo';
import { GiteaAdapter } from './gitea';
import { PortalError, type Identity } from './domain';
import { MetadataContext, metadataFlag, metadataId, metadataInput, type MetadataAccess, type MetadataAudit } from './issue-metadata';
import { parseRepositoryProject, projectsActor, readProjectsJson } from './projects-read';
import type { ProjectCustomView } from './project-custom-view';
import { projectPortfolio, projectPortfolioInput } from './project-portfolio';
import { savedViewRevision, type SavedViewScope } from './project-saved-views';
import { ProjectSavedRoadmaps, savedRoadmapBody, savedRoadmapChanged, savedRoadmapInvalid, type SavedRoadmapBinding } from './project-saved-roadmaps';

export function projectSavedRoadmapRoutes(app: FastifyInstance, adapter: GiteaAdapter | DemoAdapter, options: { customView?: ProjectCustomView; env: NodeJS.ProcessEnv; current(r: FastifyRequest): Promise<Identity>; access(r: FastifyRequest, id: number): ReturnType<MetadataAccess>; audit: MetadataAudit }) {
  const enabled = metadataFlag(options.env, 'WEB_PROJECTS_SAVED_ROADMAPS_ENABLED');
  if (enabled && options.env.WEB_PROJECTS_SAVED_VIEWS_ENABLED !== 'true') throw Error('WEB_PROJECTS_SAVED_ROADMAPS_ENABLED requires WEB_PROJECTS_SAVED_VIEWS_ENABLED=true');
  let store: ProjectSavedRoadmaps | undefined;
  if (enabled && adapter instanceof GiteaAdapter) {
    const file = options.env.PROJECT_VIEWS_DB_PATH || (options.env.NODE_ENV === 'test' ? ':memory:' : path.resolve('.runtime/project-views.sqlite'));
    if (options.env.NODE_ENV === 'production' && (!options.env.PROJECT_VIEWS_DB_PATH || file === ':memory:' || !path.isAbsolute(file))) throw Error('Production saved roadmaps require an absolute persistent PROJECT_VIEWS_DB_PATH');
    if (file !== ':memory:') mkdirSync(path.dirname(file), { recursive: true });
    store = new ProjectSavedRoadmaps(file, adapter.config.giteaUrl); app.addHook('onClose', async () => store?.close());
  }
  for (const action of ['list', 'get', 'create', 'update', 'archive', 'restore', 'apply'] as const) {
    const write = ['create', 'update', 'archive', 'restore'].includes(action), item = !['list', 'create'].includes(action);
    app.route({ method: write ? 'POST' : 'GET', url: '/api/portal/v1/repos/:id/projects/:projectId/saved-roadmaps' + (item ? '/:roadmapId' : '') + (['update', 'archive', 'restore', 'apply'].includes(action) ? '/' + action : ''), bodyLimit: 32 * 1024, handler: async r => {
      const identity = await options.current(r);
      if (!enabled) throw new PortalError(503, 'PROJECT_SAVED_ROADMAPS_DISABLED', '当前环境未开放保存路线图配置。');
      if (!(adapter instanceof GiteaAdapter) || !store) throw new PortalError(422, 'UNSUPPORTED_PROJECT', '演示环境不模拟保存路线图。');
      const bound = projectsActor(identity), actor = { id: identity.user.id, login: identity.user.login };
      const p = r.params as { id: string; projectId: string; roadmapId?: string }, repoId = metadataId(p.id), projectId = metadataId(p.projectId);
      if (item && !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(p.roadmapId!)) throw savedRoadmapInvalid();
      const q = metadataInput(r.query, action === 'list' ? ['page', 'archived'] : []), page = q.page === undefined ? 1 : metadataId(q.page);
      if (page > 10000 || q.archived !== undefined && q.archived !== 'true' && q.archived !== 'false') throw savedRoadmapInvalid();
      if (!write && (r.body !== undefined || Number(r.headers['content-length'] || 0) > 0 || r.headers['transfer-encoding'] !== undefined)) throw savedRoadmapInvalid();
      const input = action === 'create' || action === 'update' ? savedRoadmapBody(r.body, action === 'create') : undefined;
      const revision = action === 'archive' || action === 'restore' ? savedViewRevision(metadataInput(r.body, ['revision']).revision) : input?.revision;
      const access: MetadataAccess = async id => {
        if (projectsActor(identity) !== bound || projectsActor(await options.current(r)) !== bound || projectsActor(identity) !== bound) throw new PortalError(401, 'SESSION_EXPIRED', '登录身份或凭据已变化。');
        const current = await options.access(r, id);
        if (projectsActor(identity) !== bound || projectsActor(current.identity) !== bound) throw new PortalError(401, 'SESSION_EXPIRED', '登录身份或凭据已变化。');
        if (current.repo.projectsEnabled === false) throw new PortalError(422, 'PROJECT_UNIT_DISABLED', '仓库未开启Projects单元。');
        if (current.repo.projectsEnabled !== true || typeof current.repo.archived !== 'boolean') throw new PortalError(502, 'INVALID_PROJECTS_RESPONSE', '代码服务未返回明确的项目状态。');
        return { identity, repo: current.repo };
      };
      const c = await MetadataContext.open(adapter, repoId, access, options.audit, false), first = await c.refresh();
      const scope: SavedViewScope = { key: JSON.stringify([repoId, first.repo.ownerId, first.repo.owner, first.repo.name]), repoId, projectId, actor }, before = item ? store.get(scope, p.roadmapId!) : undefined;
      const sharedWrite = write && (before?.value.visibility ?? input?.visibility) === 'shared';
      const anchor = async () => { const { repo } = await c.refresh(sharedWrite); if (write && repo.archived) throw new PortalError(409, 'REPO_ARCHIVED', '归档仓库不允许修改路线图配置。'); parseRepositoryProject(await readProjectsJson(c, '/projects/' + projectId), c, projectId); await c.refresh(sharedWrite); };
      const targets = async (definition: ProjectPortfolioRequest, expected?: SavedRoadmapBinding[]) => {
        const result: SavedRoadmapBinding[] = [];
        for (let i = 0; i < definition.targets.length; i++) {
          const t = definition.targets[i], target = await MetadataContext.open(adapter, t.repositoryId, access, () => {}, false), { repo } = await target.refresh();
          const binding = { repositoryId: repo.id, projectId: t.projectId, ownerId: repo.ownerId!, owner: repo.owner, name: repo.name };
          if (expected && JSON.stringify(binding) !== JSON.stringify(expected[i])) throw new PortalError(409, 'SAVED_ROADMAP_TARGET_CHANGED', '保存路线图的目标仓库身份已变化，请显式更新配置。');
          parseRepositoryProject(await readProjectsJson(target, '/projects/' + t.projectId), target, t.projectId); await target.refresh(); result.push(binding);
        }
        return result;
      };
      const same = () => { if (store!.get(scope, before!.value.id).value.revision !== before!.value.revision) throw savedRoadmapChanged(); };
      const budget = (value: unknown) => { if (Buffer.byteLength(JSON.stringify(value)) > 256 * 1024) throw new PortalError(413, 'SAVED_ROADMAP_LIMIT', '完整路线图配置或应用响应超过容量，不会截断。'); return value; };
      await anchor();
      let committed = false;
      try {
        if (action === 'list') {
          const rows = store.candidates(scope, q.archived === 'true', page), snapshot = JSON.stringify(rows);
          for (const row of rows) await targets(row.value.definition, row.bindings);
          await anchor();
          for (const row of rows) await targets(row.value.definition, row.bindings);
          await anchor();
          if (JSON.stringify(store.candidates(scope, q.archived === 'true', page)) !== snapshot) throw savedRoadmapChanged();
          return budget({ items: rows.slice(0, 20).map(row => row.value), page, hasMore: rows.length > 20 });
        }
        if (action === 'get') { await targets(before!.value.definition, before!.bindings); await anchor(); await targets(before!.value.definition, before!.bindings); await anchor(); same(); return before!.value; }
        if (action === 'apply') {
          if (before!.value.archived) throw savedRoadmapChanged();
          if (options.env.WEB_PROJECTS_PORTFOLIO_ENABLED !== 'true') throw new PortalError(503, 'PROJECT_PORTFOLIO_DISABLED', '当前环境未开放多项目统一路线图。');
          if (!options.customView) throw new PortalError(503, 'PROJECT_CUSTOM_FIELDS_DISABLED', '实时路线图需要自定义字段读取。');
          await targets(before!.value.definition, before!.bindings);
          const roadmap = await projectPortfolio(adapter, projectPortfolioInput(before!.value.definition, options.env), options.customView, () => options.current(r), access, { authorize: async () => { await anchor(); await targets(before!.value.definition, before!.bindings); }, assertCurrent: same });
          return budget({ savedRoadmap: before!.value, roadmap });
        }
        const definition = input?.definition ?? before!.value.definition;
        const bindings = action === 'archive' ? undefined : await targets(definition, action === 'restore' ? before!.bindings : undefined);
        await anchor();
        const result = action === 'create' ? store.create(scope, input!, bindings!) : store.change(scope, p.roadmapId!, revision!, action, input ? { name: input.name, definition: input.definition, bindings: bindings! } : undefined);
        committed = true;
        options.audit('projects.saved-roadmap.' + action, repoId, actor.id, JSON.stringify({ projectId, roadmapId: result.value.id, revision: result.value.revision, visibility: result.value.visibility }));
        await anchor(); if (action !== 'archive') await targets(result.value.definition, result.bindings);
        await anchor(); if (store.get(scope, result.value.id).value.revision !== result.value.revision) throw savedRoadmapChanged();
        return action === 'archive' ? { id: result.value.id, revision: result.value.revision, archived: true } : result.value;
      } catch (error) { if (committed) throw new PortalError(409, 'SAVED_ROADMAP_WRITE_UNCERTAIN', '路线图配置可能已保存，请先只读核对目标和版本，不要盲目重试。'); throw error; }
    } });
  }
}
