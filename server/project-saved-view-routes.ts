import type { ProjectCustomView } from './project-custom-view';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import type { DemoAdapter } from './demo';
import { GiteaAdapter } from './gitea';
import { PortalError, type Identity } from './domain';
import { MetadataContext, metadataFlag, metadataId, metadataInput, type MetadataAccess, type MetadataAudit } from './issue-metadata';
import { parseRepositoryProject, projectsActor, readProjectsJson } from './projects-read';
import { projectView } from './project-view';
import { ProjectSavedViews, savedViewBody, savedViewConflict, savedViewInvalid, savedViewRevision, type SavedViewScope } from './project-saved-views';

export function projectSavedViewRoutes(app: FastifyInstance, adapter: GiteaAdapter | DemoAdapter, options: { customView?: ProjectCustomView; env: NodeJS.ProcessEnv; current(r: FastifyRequest): Promise<Identity>; access(r: FastifyRequest, id: number): ReturnType<MetadataAccess>; audit: MetadataAudit }) {
  const enabled = metadataFlag(options.env, 'WEB_PROJECTS_SAVED_VIEWS_ENABLED');
  if (enabled && options.env.WEB_PROJECTS_VIEW_LOGIC_ENABLED !== 'true') throw Error('WEB_PROJECTS_SAVED_VIEWS_ENABLED requires WEB_PROJECTS_VIEW_LOGIC_ENABLED=true');
  let store: ProjectSavedViews | undefined;
  if (enabled && adapter instanceof GiteaAdapter) {
    const file = options.env.PROJECT_VIEWS_DB_PATH || (options.env.NODE_ENV === 'test' ? ':memory:' : path.resolve('.runtime/project-views.sqlite'));
    if (options.env.NODE_ENV === 'production' && (!options.env.PROJECT_VIEWS_DB_PATH || file === ':memory:' || !path.isAbsolute(file))) throw Error('Production saved views require an absolute persistent PROJECT_VIEWS_DB_PATH');
    if (file !== ':memory:') mkdirSync(path.dirname(file), { recursive: true });
    store = new ProjectSavedViews(file, adapter.config.giteaUrl); app.addHook('onClose', async () => store?.close());
  }
  for (const action of ['list', 'get', 'create', 'update', 'archive', 'restore', 'apply'] as const) {
    const write = ['create', 'update', 'archive', 'restore'].includes(action), item = !['list', 'create'].includes(action);
    app.route({ method: write ? 'POST' : 'GET', url: '/api/portal/v1/repos/:id/projects/:projectId/saved-views' + (item ? '/:viewId' : '') + (['update', 'archive', 'restore', 'apply'].includes(action) ? '/' + action : ''), bodyLimit: 16 * 1024, handler: async request => {
      const identity = await options.current(request);
      if (!enabled) throw new PortalError(503, 'PROJECTS_SAVED_VIEWS_DISABLED', '当前环境未开放Projects保存视图。');
      if (!(adapter instanceof GiteaAdapter) || !store) throw new PortalError(422, 'UNSUPPORTED_PROJECT', '演示环境不模拟持久保存视图。');
      const bound = projectsActor(identity), actor = { id: identity.user.id, login: identity.user.login };
      const p = request.params as { id: string; projectId: string; viewId?: string }, repoId = metadataId(p.id), projectId = metadataId(p.projectId);
      if (item && !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(p.viewId!)) throw savedViewInvalid();
      const q = metadataInput(request.query, action === 'list' ? ['page', 'archived'] : []), page = q.page === undefined ? 1 : metadataId(q.page);
      if (page > 10000 || q.archived !== undefined && q.archived !== 'true' && q.archived !== 'false') throw savedViewInvalid();
      if (!write && (request.body !== undefined || Number(request.headers['content-length'] || 0) > 0 || request.headers['transfer-encoding'] !== undefined)) throw savedViewInvalid();
      const input = action === 'create' || action === 'update' ? savedViewBody(request.body, action === 'create', !!options.customView, options.env.WEB_PROJECTS_COMBINED_FILTERS_ENABLED === 'true', options.env.WEB_PROJECTS_MEMBERSHIP_ENABLED === 'true', options.env.WEB_PROJECTS_MULTI_SELECT_ENABLED === 'true', (options.env.WEB_PROJECTS_ITERATIONS_ENABLED === 'true' || options.env.WEB_PROJECTS_RECURRING_ENABLED === 'true')) : undefined;
      const revision = action === 'archive' || action === 'restore' ? savedViewRevision(metadataInput(request.body, ['revision']).revision) : input?.revision;
      const access = async () => {
        if (projectsActor(identity) !== bound) throw new PortalError(401, 'SESSION_EXPIRED', '登录身份或凭据已变化，请重新登录。');
        const current = await options.access(request, repoId);
        if (projectsActor(identity) !== bound || projectsActor(current.identity) !== bound) throw new PortalError(401, 'SESSION_EXPIRED', '登录身份或凭据已变化，请重新登录。');
        if (current.repo.projectsEnabled === false) throw new PortalError(422, 'PROJECT_UNIT_DISABLED', '仓库未开启Projects单元。');
        if (current.repo.projectsEnabled !== true || typeof current.repo.archived !== 'boolean') throw new PortalError(502, 'INVALID_PROJECTS_RESPONSE', '代码服务未返回明确的Project单元状态。');
        return { identity, repo: current.repo };
      };
      const c = await MetadataContext.open(adapter, repoId, access, options.audit, false), first = await c.refresh();
      const scope: SavedViewScope = { key: JSON.stringify([repoId, first.repo.ownerId, first.repo.owner, first.repo.name]), repoId, projectId, actor };
      const before = item ? store.get(scope, p.viewId!) : undefined;
      const sharedWrite = write && (before?.visibility ?? input?.visibility) === 'shared';
      const check = async () => {
        const { repo } = await c.refresh(sharedWrite);
        if (write && repo.archived) throw new PortalError(409, 'REPO_ARCHIVED', '归档仓库不允许修改保存视图。');
        parseRepositoryProject(await readProjectsJson(c, '/projects/' + projectId), c, projectId);
        await c.refresh(sharedWrite);
      };
      await check();
      let result: unknown, committed = false;
      try {
        if (action === 'list') result = store.list(scope, q.archived === 'true', page);
        else if (action === 'get') result = before;
        else if (action === 'apply') {
          if (before!.archived) throw savedViewConflict();
          if (before!.filters.includeUnassigned && options.env.WEB_PROJECTS_MEMBERSHIP_ENABLED !== 'true') throw new PortalError(503, 'PROJECT_MEMBERSHIP_DISABLED', '保存查询需要当前环境开放Projects完整成员读取。');
          if (!options.customView && (before!.filters.customWhere || before!.filters.customSort || before!.filters.combinedWhere)) throw new PortalError(503, 'PROJECT_CUSTOM_FIELDS_DISABLED', '保存查询需要当前环境开放Projects自定义字段。');
          if (before!.filters.combinedWhere && options.env.WEB_PROJECTS_COMBINED_FILTERS_ENABLED !== 'true') throw new PortalError(503, 'PROJECT_COMBINED_FILTERS_DISABLED', '保存查询需要当前环境开放Projects混合字段查询。');
          const view = await (options.customView ?? projectView)(c, projectId, before!.filters);
          // Do not label a result with a revision replaced while native reads were in flight.
          if (store.get(scope, before!.id).revision !== before!.revision) throw savedViewConflict();
          result = { savedView: before, view };
        } else {
          const value = action === 'create' ? store.create(scope, input!) : store.change(scope, p.viewId!, revision!, action, input);
          committed = true; result = value;
          options.audit('projects.saved-view.' + action, repoId, actor.id, JSON.stringify({ projectId, viewId: value.id, revision: value.revision, visibility: value.visibility }));
        }
        // apply already ends with full native/unit authorization; do not open a new native-read window afterward.
        if (action !== 'apply') await check();
        return result;
      } catch (error) {
        if (committed) throw new PortalError(409, 'SAVED_VIEW_WRITE_UNCERTAIN', '保存视图操作可能已经生效，请先只读核对目标及版本，不要盲目重试。');
        throw error;
      }
    } });
  }
}
