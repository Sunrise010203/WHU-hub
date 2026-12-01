import Fastify, { type FastifyInstance, type FastifyRequest, type FastifyReply } from 'fastify';
import { randomUUID } from 'node:crypto';
import type { PagesSource, StaticDeployment, StaticSite } from '../shared/campus';
import { pagesAgentApi, type PagesAgentScope, type PagesAgentTarget } from '../shared/pages-agent';
import type { Repository } from '../shared/contracts';
import { CampusStore } from './campus-store';
import { campusBody, campusRepoId } from './campus-routes';
import { missing, PortalError, validCommit, validPath, validRef, type Identity, type RepositoryAdapter } from './domain';
import { GiteaAdapter } from './gitea';
import { pagesFileBytes, readStaticFiles, sizeGuidance, staticCandidates, staticDirectory, staticPath, type StaticFile } from './pages-files';
import { pagesZipBytes, readPagesPackage } from './pages-package';
import { newPagesAgentProjectName } from './pages-agent';
import { commitLocalPagesFiles, createLocalPagesProject, localPagesConflict, localPagesDirectory, verifyLocalPagesProject } from './pages-agent-project';
import { PagesPublisher, PagesPublicAccess, publishableRepository, samePublicationOwner } from './pages-service';

interface PagesConfig { origin: string; host: string; port: number }
export function loadPagesConfig(env: NodeJS.ProcessEnv, portalOrigin: string, production: boolean): PagesConfig | null {
  if (!env.PAGES_ORIGIN) return null;
  const url = new URL(env.PAGES_ORIGIN), portal = new URL(portalOrigin);
  const local = ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname);
  const hostname = url.hostname.replace(/\.$/, ''), portalHostname = portal.hostname.replace(/\.$/, '');
  const productionLocal = local || hostname === 'localhost' || hostname.endsWith('.localhost') ||
    /^127(?:\.\d+){3}$/.test(hostname) || /^\[::ffff:7f[\da-f]{2}:[\da-f]+\]$/.test(hostname);
  if (url.origin !== env.PAGES_ORIGIN || url.username || url.password || !['http:', 'https:'].includes(url.protocol) || url.origin === portal.origin || url.protocol !== 'https:' && !local || production && (url.protocol !== 'https:' || hostname === portalHostname || productionLocal)) throw new Error('PAGES_ORIGIN requires a separate HTTP(S) origin; production requires HTTPS on a different non-loopback hostname');
  const port = Number(env.PAGES_PORT || (local && url.port ? url.port : 4182));
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('PAGES_PORT must be a valid port');
  const host = env.PAGES_HOST || '127.0.0.1';
  if ((env.MODE || 'demo') === 'demo' && !['127.0.0.1', 'localhost', '::1'].includes(host)) throw new Error('Demo Pages must bind to loopback');
  return { origin: url.origin, host, port };
}
export function createPagesApp(store: CampusStore, config: PagesConfig, verify: (deployment: StaticDeployment) => Promise<void>) {
  const app = Fastify({ logger: false, bodyLimit: 1024 });
  const maxEligibilityChecks = 16;
  let eligibilityChecks = 0;
  app.addHook('onRequest', async (_request, reply) => {
    reply.header('Cache-Control', 'no-store').header('X-Content-Type-Options', 'nosniff').header('Referrer-Policy', 'no-referrer')
      .header('X-Frame-Options', 'DENY').header('Access-Control-Allow-Origin', '*')
      .header('Permissions-Policy', 'camera=(), microphone=(), geolocation=()')
      .header('Content-Security-Policy', `sandbox allow-scripts; default-src 'none'; script-src ${config.origin} https: 'unsafe-inline' 'wasm-unsafe-eval'; style-src ${config.origin} https: 'unsafe-inline'; img-src ${config.origin} https: data: blob:; font-src ${config.origin} https: data:; connect-src ${config.origin} https:; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`);
  });
  const authorized = async (repo: number, reply: FastifyReply) => {
    const active = store.active(repo), deployment = active && store.deployments(repo).find(d => d.id === active);
    if (!deployment) { reply.code(404).type('text/plain').send('站点不存在。'); return null; }
    if (eligibilityChecks >= maxEligibilityChecks) {
      reply.code(503).header('Retry-After', '1').type('text/plain').send('暂时无法核验站点公开资格。');
      return null;
    }
    eligibilityChecks++;
    try { await verify(deployment); }
    catch (error) { reply.code(error instanceof PortalError && error.status === 404 ? 404 : 503).type('text/plain').send('站点已撤下或暂时无法核验公开资格。'); return null; }
    finally { eligibilityChecks--; }
    return active;
  };
  app.get<{ Params: { repo: string; '*': string } }>('/s/:repo/*', async (request, reply) => {
    const repo = Number(request.params.repo);
    if (!Number.isSafeInteger(repo) || repo <= 0) return reply.code(404).type('text/plain').send('站点不存在。');
    const path = request.params['*'];
    try { validPath(path.endsWith('/') ? path.slice(0, -1) : path); if (path.split('/').some(part => part.startsWith('.'))) throw missing(); } catch { return reply.code(404).type('text/plain').send('文件不存在。'); }
    const active = await authorized(repo, reply); if (!active) return reply;
    if (store.active(repo) !== active) return reply.code(503).type('text/plain').send('站点版本已变化，请重新访问。');
    const candidates = !path || path.endsWith('/') ? [`${path}index.html`] : [path, `${path}.html`];
    for (const candidate of candidates) {
      try { staticPath(candidate); } catch { continue; }
      const file = store.siteFile(repo, candidate); if (file) return reply.type(file.mime).send(file.bytes);
    }
    if (path && !path.endsWith('/') && store.siteFile(repo, `${path}/index.html`)) return reply.redirect(`/s/${repo}/${path.split('/').map(encodeURIComponent).join('/')}/${request.url.includes('?') ? request.url.slice(request.url.indexOf('?')) : ''}`, 308);
    const custom = store.siteFile(repo, '404.html');
    if (custom) return reply.code(404).type('text/html; charset=utf-8').send(custom.bytes);
    return reply.code(404).type('text/plain').send('站点已撤下，或文件不存在。');
  });
  app.get<{ Params: { repo: string } }>('/s/:repo', async (request, reply) => {
    if (!/^[1-9]\d*$/.test(request.params.repo)) return reply.code(404).type('text/plain').send('站点不存在。');
    const repo = Number(request.params.repo);
    if (!Number.isSafeInteger(repo)) return reply.code(404).type('text/plain').send('站点不存在。');
    const active = await authorized(repo, reply); if (!active) return reply;
    if (store.active(repo) !== active) return reply.code(503).type('text/plain').send('站点版本已变化，请重新访问。');
    return reply.redirect(`/s/${request.params.repo}/`, 308);
  });
  app.setNotFoundHandler((_request, reply) => reply.code(404).type('text/plain').send('静态站点或文件不存在。'));
  app.setErrorHandler((_error, _request, reply) => reply.code(400).type('text/plain').send('请求无效。'));
  return app;
}
export async function pagesRoutes(app: FastifyInstance, adapter: RepositoryAdapter, store: CampusStore, options: {
  env: NodeJS.ProcessEnv; portalOrigin: string; production: boolean; listen?: boolean;
  requireUser(request: FastifyRequest): Promise<Identity>;
  access(request: FastifyRequest, id: number): Promise<{ identity: Identity; repo: Repository }>;
  agent?: {
    register(app: FastifyInstance, target: (request: FastifyRequest, id: number) => Promise<PagesAgentTarget>,
      verifyNewProject: (request: FastifyRequest) => Promise<unknown>): void;
    access(request: FastifyRequest, id: number): Promise<{ identity: Identity; repo: Repository }>;
    assert(request: FastifyRequest, scope: PagesAgentScope): void;
  };
}) {
  const config = loadPagesConfig(options.env, options.portalOrigin, options.production);
  const readToken = options.env.PAGES_READ_TOKEN || '';
  if (readToken && (/\s/.test(readToken) || readToken.length > 4096)) throw new Error('PAGES_READ_TOKEN must be a valid service account token');
  const automatic = !(adapter instanceof GiteaAdapter) || !!readToken;
  const reader = async (): Promise<Identity> => {
    if (!(adapter instanceof GiteaAdapter)) return { user: { id: 0, login: 'pages-reader', name: 'Pages' } };
    if (!readToken) throw new PortalError(503, 'PAGES_READER_REQUIRED', '公开托管及自动部署需要专用只读账号 PAGES_READ_TOKEN（read:user、read:repository），不保存个人登录令牌。');
    const identity: Identity = { user: { id: 0, login: '', name: 'Pages' }, accessToken: readToken };
    const { data } = await adapter.request<{ id: number; login: string; is_admin: boolean; active?: boolean; prohibit_login?: boolean }>('/api/v1/user', identity);
    if (data.is_admin !== false || !Number.isSafeInteger(data.id) || data.id <= 0 || typeof data.login !== 'string' || !data.login || data.active === false || data.prohibit_login === true) throw new PortalError(503, 'PAGES_READER_REQUIRED', 'Pages 必须使用有效的专用非站点管理员只读账号。');
    identity.user = { id: data.id, login: data.login, name: 'Pages' }; return identity;
  };
  const publisher = new PagesPublisher(adapter, store, reader); publisher.recover();
  const publicAccess = new PagesPublicAccess(adapter, store, reader, options.env.MAINTENANCE_MODE === 'true');
  let timer: ReturnType<typeof setInterval> | undefined, polling: Promise<void> | undefined;
  if (config && automatic && options.env.MAINTENANCE_MODE !== 'true') {
    app.addHook('onReady', async () => {
      timer = setInterval(() => { if (!polling) polling = publisher.tick().catch(() => { app.log.error('Pages update check failed.'); }).finally(() => { polling = undefined; }); }, 30_000);
      timer.unref();
    });
  }
  app.addHook('onClose', async () => { clearInterval(timer); await polling; await publisher.close(); });
  if (config) {
    const pages = createPagesApp(store, config, deployment => publicAccess.verify(deployment));
    app.addHook('onClose', async () => pages.close());
    if (options.listen !== false) app.addHook('onReady', async () => { await pages.listen({ host: config.host, port: config.port }); });
  }
  const requireConfig = () => { if (!config) throw new PortalError(503, 'PAGES_NOT_CONFIGURED', '尚未配置独立静态站点地址，请管理员设置 PAGES_ORIGIN。'); return config; };
  const manage = async (request: FastifyRequest, id: number, publishing = false, agent = false) => {
    const access = await (agent ? options.agent!.access : options.access)(request, id);
    if (!access.repo.permissions.admin) throw new PortalError(403, 'ADMIN_REQUIRED', '仅项目管理员可管理公开静态站点。');
    if (publishing) access.repo = await publishableRepository(adapter, access.identity, id);
    return access;
  };
  const site = (repo: number): StaticSite => ({ repositoryId: repo, activeId: store.active(repo), url: `${requireConfig().origin}/s/${repo}/`, deployments: store.deployments(repo), source: store.source(repo), runs: store.runs(repo) });
  const expected = (body: Record<string, unknown>) => {
    if (body.confirmPublic !== true || body.expectedActiveId !== null && (typeof body.expectedActiveId !== 'string' || !/^[a-f0-9-]{36}$/i.test(body.expectedActiveId))) throw new PortalError(400, 'PUBLIC_CONFIRM_REQUIRED', '请确认公开范围及当前发布版本。');
    return body.expectedActiveId as string | null;
  };
  const quickConfig = () => {
    requireConfig();
    if (options.env.MAINTENANCE_MODE === 'true') throw new PortalError(503, 'PAGES_MAINTENANCE', '维护期间不能发布作品。');
  };
  const fixedState = (id: number, body: Record<string, unknown>, quick = false) => {
    const previous = expected(body), revision = store.source(id)?.revision ?? null;
    if (store.active(id) !== previous) throw new PortalError(409, 'SITE_CHANGED', '站点状态已变化，请刷新后重新确认。');
    if (quick && revision !== body.expectedSourceRevision) throw new PortalError(409, 'SOURCE_CHANGED', '发布源已变化，请刷新后重新确认。');
    return { previous, revision };
  };
  const checkAgentSideEffects = (id: number, previous: string | null, allowReplace: boolean, allowPause: boolean) => {
    if (previous !== null && !allowReplace || store.source(id)?.enabled && !allowPause) throw new PortalError(409, 'PAGES_AGENT_SIDE_EFFECT', '部署指令未允许替换当前版本或暂停自动部署。');
  };
  const fixedPublish = async (request: FastifyRequest, id: number, before: Awaited<ReturnType<typeof manage>>, state: ReturnType<typeof fixedState>,
    commitSha: string | null, directory: string, { files, bytes }: { files: StaticFile[]; bytes: number }, quick = false, agent?: PagesAgentScope) => {
    if (quick) {
      const checked = await publishableRepository(adapter, await reader(), id);
      if (before.repo.ownerId !== checked.ownerId || before.repo.owner !== checked.owner || before.repo.name !== checked.name) throw missing();
    }
    const final = await manage(request, id, true, typeof agent === 'number');
    if (before.identity.user.id !== final.identity.user.id || before.repo.ownerId !== final.repo.ownerId || before.repo.owner !== final.repo.owner || before.repo.name !== final.repo.name) throw missing();
    if (quick && (request.raw.aborted || request.raw.socket?.destroyed)) throw new PortalError(400, 'PAGES_REQUEST_ABORTED', '发布连接已中断。');
    const value: StaticDeployment = { id: randomUUID(), repositoryId: id, repositoryName: `${final.repo.owner}/${final.repo.name}`, repositoryOwnerId: final.repo.ownerId ?? null, commitSha, directory, createdAt: new Date().toISOString(), fileCount: files.length, bytes };
    if (agent !== undefined) options.agent!.assert(request, agent);
    store.publish(value, files, state.previous, { mode: 'fixed', revision: state.revision, first: typeof agent === 'string' });
    return site(id);
  };
  if (options.agent) {
    const target = async (request: FastifyRequest, id: number, agent = false): Promise<PagesAgentTarget> => {
      quickConfig();
      const { repo } = await manage(request, id, true, agent);
      if (!automatic) await reader();
      if (agent) options.agent!.assert(request, id);
      const source = store.source(id);
      return { repositoryId: id, repositoryName: `${repo.owner}/${repo.name}`, activeId: store.active(id),
        sourceRevision: source?.revision ?? null, sourceEnabled: source?.enabled === true, url: `${requireConfig().origin}/s/${id}/` };
    };
    options.agent.register(app, target, async request => {
      quickConfig();
      if (!automatic) await reader();
      await options.requireUser(request);
    });
    app.get<{ Params: { id: string } }>(pagesAgentApi + '/targets/:id', request => target(request, campusRepoId(Number(request.params.id))));
    app.get<{ Params: { id: string } }>(pagesAgentApi + '/targets/:id/source', async request => {
      quickConfig();
      const id = campusRepoId(Number(request.params.id)), { identity, repo } = await manage(request, id, true);
      await reader();
      const { ref } = campusBody(request.query, ['ref']);
      const tree = await adapter.tree(identity, id, validRef(ref ?? repo.defaultBranch), '');
      const commitSha = validCommit(tree.commitSha);
      return { commitSha, defaultBranch: repo.defaultBranch, branches: tree.branches, ...staticCandidates(await adapter.snapshot(identity, id, commitSha)) };
    });
    app.get<{ Params: { id: string } }>(pagesAgentApi + '/sites/:id', request => target(request, campusRepoId(Number(request.params.id)), true));
    app.post<{ Params: { id: string } }>(pagesAgentApi + '/sites/:id/repository', { bodyLimit: 4096 }, async (request, reply) => {
      quickConfig();
      const id = campusRepoId(Number(request.params.id)), before = await manage(request, id, true, true);
      const body = campusBody(request.body, ['commitSha', 'directory', 'confirmPublic', 'expectedActiveId', 'expectedSourceRevision', 'allowReplace', 'allowPause']);
      const state = fixedState(id, body, true), commitSha = validCommit(body.commitSha), directory = staticDirectory(body.directory);
      checkAgentSideEffects(id, state.previous, body.allowReplace === true, body.allowPause === true);
      await reader();
      const bundle = await readStaticFiles(adapter, before.identity, id, commitSha, directory, true);
      return reply.code(201).send(await fixedPublish(request, id, before, state, commitSha, directory, bundle, true, id));
    });
  }
  app.get('/api/portal/v1/sites/status', async request => { await options.requireUser(request); return config ? { configured: true, origin: config.origin, automatic, pollSeconds: 30, maintenance: options.env.MAINTENANCE_MODE === 'true', publicVerification: 'per-request', readerConfigured: automatic, ...(options.agent && automatic && { agentDeploy: true }) } : { configured: false }; });
  app.get<{ Params: { id: string } }>('/api/portal/v1/sites/:id', async request => {
    const id = campusRepoId(Number(request.params.id)); await manage(request, id); return site(id);
  });
  app.post<{ Params: { id: string } }>('/api/portal/v1/sites/:id/deployments', async (request, reply) => {
    requireConfig();
    const id = campusRepoId(Number(request.params.id)), before = await manage(request, id, true);
    const body = campusBody(request.body, ['commitSha', 'directory', 'confirmPublic', 'expectedActiveId']), state = fixedState(id, body);
    const commitSha = validCommit(body.commitSha), directory = staticDirectory(body.directory);
    await reader();
    return reply.code(201).send(await fixedPublish(request, id, before, state, commitSha, directory, await readStaticFiles(adapter, before.identity, id, commitSha, directory)));
  });
  app.get<{ Params: { id: string } }>('/api/portal/v1/sites/:id/quick', async request => {
    quickConfig();
    const id = campusRepoId(Number(request.params.id)), { identity, repo } = await manage(request, id, true);
    await reader();
    const branch = await adapter.tree(identity, id, validRef(repo.defaultBranch), '');
    if (!branch.branches.includes(repo.defaultBranch)) throw new PortalError(400, 'INVALID_BRANCH', '默认分支尚未就绪，请先提交网页或从电脑发布。');
    const commitSha = validCommit(branch.commitSha);
    const candidates = staticCandidates(await adapter.snapshot(identity, id, commitSha));
    return { commitSha, ...candidates };
  });
  app.post<{ Params: { id: string } }>('/api/portal/v1/sites/:id/quick', async (request, reply) => {
    quickConfig();
    const id = campusRepoId(Number(request.params.id)), before = await manage(request, id, true);
    const body = campusBody(request.body, ['commitSha', 'directory', 'confirmPublic', 'expectedActiveId', 'expectedSourceRevision']), state = fixedState(id, body, true);
    const commitSha = validCommit(body.commitSha), directory = staticDirectory(body.directory);
    await reader();
    const bundle = await readStaticFiles(adapter, before.identity, id, commitSha, directory, true);
    return reply.code(201).send(await fixedPublish(request, id, before, state, commitSha, directory, bundle, true));
  });
  await app.register(async upload => {
    upload.addContentTypeParser('application/octet-stream', { parseAs: 'buffer' }, (_request, body, done) => done(null, body));
    const receiving = new Map<FastifyRequest, { id: number; before: Awaited<ReturnType<typeof manage>>; state: ReturnType<typeof fixedState>; processing: boolean }>();
    const localReceiving = new Map<FastifyRequest, boolean>(), localPublishing = new Set<string>();
    const release = (request: FastifyRequest) => { receiving.delete(request); localReceiving.delete(request); };
    upload.addHook('onResponse', async request => { release(request); });
    upload.addHook('onError', async request => { release(request); });
    upload.addHook('onRequestAbort', async request => { if (!receiving.get(request)?.processing && !localReceiving.get(request)) release(request); });
    const checkUpload = (request: FastifyRequest) => {
      if (request.headers['content-type'] !== 'application/octet-stream') throw new PortalError(415, 'INVALID_PAGES_UPLOAD', '请选择 HTML 或 ZIP 文件。');
      if (request.raw.aborted || request.raw.socket?.destroyed) throw new PortalError(400, 'PAGES_REQUEST_ABORTED', '发布连接已中断。');
      if (receiving.size + localReceiving.size >= 2) throw new PortalError(429, 'PAGES_UPLOAD_BUSY', '当前有其他作品正在上传，请稍后重试。');
    };
    upload.setErrorHandler((error, request, reply) => {
      if ((error as { code?: string }).code === 'FST_ERR_CTP_BODY_TOO_LARGE') {
        const message = request.routeOptions.url?.endsWith('/zip') ? 'ZIP 上传不能超过 21 MiB。' : sizeGuidance;
        return reply.code(413).send({ error: { code: 'SITE_TOO_LARGE', message } });
      }
      throw error;
    });
    for (const agent of options.agent ? [false, true] : [false]) for (const format of ['html', 'zip'] as const) {
      upload.post<{ Params: { id: string } }>(`${agent ? pagesAgentApi + '/sites/:id' : '/api/portal/v1/sites/:id/quick'}/upload/${format}`, {
        bodyLimit: format === 'html' ? pagesFileBytes : pagesZipBytes,
        preParsing: async (request, _reply, payload) => {
          quickConfig();
          const id = campusRepoId(Number(request.params.id)), before = await manage(request, id, true, agent);
          const query = campusBody(request.query, ['confirmPublic', 'expectedActiveId', 'expectedSourceRevision', ...(agent ? ['allowReplace', 'allowPause'] : [])]);
          const state = fixedState(id, { confirmPublic: query.confirmPublic === 'true',
            expectedActiveId: query.expectedActiveId === 'none' ? null : query.expectedActiveId,
            expectedSourceRevision: query.expectedSourceRevision === 'none' ? null : query.expectedSourceRevision }, true);
          if (agent) checkAgentSideEffects(id, state.previous, query.allowReplace === 'true', query.allowPause === 'true');
          await reader();
          checkUpload(request);
          receiving.set(request, { id, before, state, processing: false });
          return payload;
        },
      }, async (request, reply) => {
        const pending = receiving.get(request);
        if (!pending || !Buffer.isBuffer(request.body)) throw new PortalError(400, 'INVALID_PAGES_UPLOAD', '请选择 HTML 或 ZIP 文件。');
        pending.processing = true;
        const bundle = await readPagesPackage(format, request.body);
        return reply.code(201).send(await fixedPublish(request, pending.id, pending.before, pending.state, null, '', bundle, true, agent ? pending.id : undefined));
      });
    }
    if (options.agent) for (const format of ['html', 'zip'] as const) {
      upload.post<{ Params: { name: string } }>(`${pagesAgentApi}/projects/:name/upload/${format}`, {
        bodyLimit: format === 'html' ? pagesFileBytes : pagesZipBytes,
        preParsing: async (request, _reply, payload) => {
          quickConfig();
          const query = campusBody(request.query, ['confirmPublic']);
          if (query.confirmPublic !== 'true') throw new PortalError(400, 'PUBLIC_CONFIRM_REQUIRED', '请确认将站点公开到互联网。');
          await options.requireUser(request);
          await reader();
          options.agent!.assert(request, newPagesAgentProjectName(request.params.name));
          checkUpload(request);
          localReceiving.set(request, false);
          return payload;
        },
      }, async (request, reply) => {
        if (!localReceiving.has(request) || !Buffer.isBuffer(request.body)) throw new PortalError(400, 'INVALID_PAGES_UPLOAD', '请选择 HTML 或 ZIP 文件。');
        localReceiving.set(request, true);
        const name = newPagesAgentProjectName(request.params.name), identity = await options.requireUser(request);
        const key = `${identity.user.id}/${name}`;
        if (localPublishing.has(key)) throw new PortalError(409, 'PAGES_PROJECT_BUSY', '此项目正在部署，请先核对结果。');
        localPublishing.add(key);
        const assertWrite = () => {
          quickConfig();
          options.agent!.assert(request, name);
          if (request.raw.aborted || request.raw.socket?.destroyed) throw new PortalError(400, 'PAGES_REQUEST_ABORTED', '发布连接已中断。');
        };
        try {
          const bundle = await readPagesPackage(format, request.body);
          let id = store.agentProject(identity.user.id, name);
          if (id === undefined) {
            await options.requireUser(request); assertWrite();
            const created = await createLocalPagesProject(adapter, identity, name);
            verifyLocalPagesProject(created, identity, name);
            id = campusRepoId(created.id);
            store.rememberAgentProject(identity.user.id, name, id);
          }
          const before = await manage(request, id, true);
          verifyLocalPagesProject(before.repo, before.identity, name);
          const active = store.active(id), history = store.deployments(id);
          if (store.source(id) || !active && history.length) throw localPagesConflict();
          const commit = await commitLocalPagesFiles(adapter, before.identity, before.repo, bundle.files, !active, async () => {
            const current = await manage(request, id, true);
            verifyLocalPagesProject(current.repo, current.identity, name);
            if (current.repo.defaultBranch !== before.repo.defaultBranch || store.source(id) || store.active(id) || store.deployments(id).length) throw localPagesConflict();
            assertWrite();
          });
          if (active) {
            const previous = history.find(value => value.id === active);
            const current = await manage(request, id, true);
            verifyLocalPagesProject(current.repo, current.identity, name);
            if (!previous || previous.commitSha !== commit || previous.directory !== localPagesDirectory || store.active(id) !== active || store.source(id)) throw localPagesConflict();
            samePublicationOwner(previous, current.repo, adapter instanceof GiteaAdapter);
            assertWrite();
            return reply.code(201).send(site(id));
          }
          const state = fixedState(id, { confirmPublic: true, expectedActiveId: null, expectedSourceRevision: null }, true);
          return reply.code(201).send(await fixedPublish(request, id, before, state, commit, localPagesDirectory, bundle, true, name));
        } finally { localPublishing.delete(key); }
      });
    }
  });
  app.post<{ Params: { id: string } }>('/api/portal/v1/sites/:id/activate', async request => {
    requireConfig();
    const id = campusRepoId(Number(request.params.id)), body = campusBody(request.body, ['activeId', 'expectedActiveId', 'confirmPublic']);
    const previous = expected(body);
    if (body.activeId !== null && (typeof body.activeId !== 'string' || !/^[a-f0-9-]{36}$/i.test(body.activeId))) throw new PortalError(400, 'INVALID_DEPLOYMENT', '发布版本无效。');
    const { identity, repo } = await manage(request, id, body.activeId !== null);
    if (body.activeId !== null) {
      const deployment = store.deployments(id).find(d => d.id === body.activeId); if (!deployment) throw missing();
      samePublicationOwner(deployment, repo, adapter instanceof GiteaAdapter);
      await publicAccess.verify(deployment);
      const final = await manage(request, id, true);
      if (identity.user.id !== final.identity.user.id || repo.ownerId !== final.repo.ownerId || repo.owner !== final.repo.owner || repo.name !== final.repo.name) throw missing();
    }
    store.activate(id, body.activeId as string | null, previous); store.pauseSource(id); return site(id);
  });
  app.put<{ Params: { id: string } }>('/api/portal/v1/sites/:id/source', async request => {
    requireConfig();
    const id = campusRepoId(Number(request.params.id)), body = campusBody(request.body, ['branch', 'directory', 'expectedRevision', 'confirmPublic']);
    if (body.confirmPublic !== true) throw new PortalError(400, 'PUBLIC_CONFIRM_REQUIRED', '请确认此分支后续提交的网页将自动公开。');
    if (body.expectedRevision !== null && (typeof body.expectedRevision !== 'string' || !/^[a-f0-9-]{36}$/i.test(body.expectedRevision))) throw new PortalError(400, 'SOURCE_CHANGED', '请刷新发布源状态。');
    const { identity, repo } = await manage(request, id, true);
    const branch = validRef(body.branch), directory = staticDirectory(body.directory);
    const background = await reader(); await publishableRepository(adapter, background, id);
    const tree = await adapter.tree(identity, id, branch, '');
    if (!tree.branches.includes(branch)) throw new PortalError(400, 'INVALID_BRANCH', '请选择已有分支，不能使用标签或 SHA 代替分支。');
    const final = await manage(request, id, true);
    if (final.identity.user.id !== identity.user.id || final.repo.owner !== repo.owner || final.repo.name !== repo.name) throw missing();
    const source: PagesSource = { repositoryId: id, revision: randomUUID(), branch, directory, enabled: true, repositoryOwner: repo.owner, repositoryOwnerId: repo.ownerId ?? null,
      configuredBy: identity.user.id, updatedAt: new Date().toISOString(), checkedAt: null, lastCommitSha: null };
    store.saveSource(source, body.expectedRevision as string | null);
    if (!publisher.running(id)) await publisher.deploy(id, 'source'); return site(id);
  });
  app.post<{ Params: { id: string } }>('/api/portal/v1/sites/:id/redeploy', async request => {
    requireConfig(); const id = campusRepoId(Number(request.params.id)), body = campusBody(request.body, ['expectedRevision', 'confirmPublic']);
    await manage(request, id, true);
    const source = store.source(id);
    if (!source?.enabled || source.revision !== body.expectedRevision || body.confirmPublic !== true) throw new PortalError(409, 'SOURCE_CHANGED', '自动部署已暂停或发布源变化，请刷新后重新保存发布源。');
    await reader(); await publisher.deploy(id, 'manual'); return site(id);
  });
}
