import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Discussion, Member, RepoInput, RepoSettings, Repository, PullRequest } from '../shared/contracts';
import { DemoAdapter } from './demo';
import { GiteaAdapter } from './gitea';
import { DemoCollaboration, GiteaCollaboration, requireSameRepoPull, type Kind, type MergeMethod, type ReviewEvent } from './collaboration';
import { missing, PortalError, validCommit, validPath, validRef, type Identity } from './domain';
import { creationPolicy } from './repository-policy';
import { normalizeCollege, normalizeLicense, parseUserTopicsInput } from '../shared/repository-catalog';
import { newName } from './refs';

const invalid = (message = '请求内容无效，请检查必填项、长度或分支。') => new PortalError(400, 'INVALID_COLLABORATION', message);
function text(value: unknown, max: number, empty = false): string {
  if (typeof value !== 'string' || value.length > max || (!empty && !value.trim()) || /\x00/.test(value)) throw invalid();
  return value.trim();
}
function body(request: FastifyRequest, keys: string[]): Record<string, unknown> {
  const value = request.body;
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).some(key => !keys.includes(key))) throw invalid();
  return value as Record<string, unknown>;
}
function number(value: unknown, max = Number.MAX_SAFE_INTEGER) {
  if (typeof value !== 'string' || !/^[1-9]\d*$/.test(value) || !Number.isSafeInteger(Number(value)) || Number(value) > max) throw invalid();
  return Number(value);
}
function repoInput(value: Record<string, unknown>, requireDescription: boolean): RepoInput {
  const name = text(value.name, 100);
  const rawDescription = value.description ?? '';
  if (typeof rawDescription !== 'string' || rawDescription.length > 2000 || /\x00/.test(rawDescription)) throw invalid();
  const description = rawDescription.trim();
  if (requireDescription && !description) throw invalid('请填写项目名称和项目说明。');
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(name) || name.endsWith('.git') || !['private', 'campus'].includes(String(value.visibility))) throw invalid();
  let college: string | undefined;
  if (Object.hasOwn(value, 'college')) {
    const normalized = normalizeCollege(value.college);
    if (normalized === null) throw invalid('所属学院无效。');
    college = normalized;
  }
  let topics: string[] | undefined;
  if (Object.hasOwn(value, 'topics')) {
    if (!Array.isArray(value.topics) || value.topics.some(item => typeof item !== 'string')) throw invalid('主题标签格式无效。');
    const parsed = parseUserTopicsInput(value.topics);
    if (parsed.error) throw invalid(parsed.error);
    topics = parsed.topics;
  }
  return {
    name,
    description,
    visibility: value.visibility as RepoInput['visibility'],
    ...(college !== undefined ? { college } : {}),
    ...(topics !== undefined ? { topics } : {}),
  };
}
export function collaborationRoutes(app: FastifyInstance, adapter: DemoAdapter | GiteaAdapter, requireUser: (request: FastifyRequest) => Promise<Identity>, mergeGuard?: (identity: Identity, repo: Repository, sha: string, branch: string) => Promise<void>, verifySession?: (request: FastifyRequest) => Promise<void>, observeContribution?: (kind: Kind, repo: Repository, identity: Identity) => Promise<((item: Discussion) => Promise<void>) | undefined>, publicationRequired = false) {
  const service = adapter instanceof GiteaAdapter ? new GiteaCollaboration(adapter) : new DemoCollaboration(adapter);
  const root = '/api/portal/v1/repos', writes = { bodyLimit: 48 * 1024 };
  const params = (request: FastifyRequest) => request.params as Record<string, string>;
  const query = (request: FastifyRequest) => request.query as Record<string, string>;
  const page = (request: FastifyRequest) => number(query(request).page ?? '1', 10000);
  async function access(request: FastifyRequest, role?: 'write' | 'admin') {
    const identity = await requireUser(request), repo = await adapter.repo(identity, number(params(request).id));
    if (role && !repo.permissions[role]) throw new PortalError(403, 'INSUFFICIENT_PERMISSION', '此操作需要项目写入或管理员权限。');
    return { identity, repo };
  }
  app.post(root, writes, async request => {
    const identity = await requireUser(request), value = body(request, ['name', 'description', 'visibility', 'scenario', 'license', 'college', 'topics']);
    const license = Object.hasOwn(value, 'license') ? normalizeLicense(value.license) : '';
    if (license === null) throw invalid('开源许可证无效。');
    const input = creationPolicy({
      ...repoInput(value, true),
      ...(license && { license }),
      ...(Object.hasOwn(value, 'scenario') ? { scenario: value.scenario as RepoInput['scenario'] } : {}),
    });
    return service.create(identity, publicationRequired ? { ...input, visibility: 'private' } : input);
  });
  app.patch(`${root}/:id/settings`, writes, async request => {
    const { identity, repo } = await access(request, 'admin'), value = body(request, ['name', 'description', 'visibility', 'defaultBranch', 'college', 'topics']);
    const input: RepoSettings = { ...repoInput(value, false), defaultBranch: validRef(value.defaultBranch) };
    if (publicationRequired && repo.visibility === 'private' && input.visibility === 'campus') throw new PortalError(409, 'PUBLICATION_REVIEW_REQUIRED', '请在项目的发布审核中申请全校可见。');
    return service.settings(identity, repo, input);
  });
  app.get(`${root}/:id/branches`, async request => { const { identity, repo } = await access(request); return { items: await service.branches(identity, repo) }; });
  app.get(`${root}/:id/members`, async request => { const { identity, repo } = await access(request, 'admin'); return service.members(identity, repo, page(request)); });
  for (const method of ['PUT', 'DELETE'] as const) app.route({ method, url: `${root}/:id/members/:login`, ...writes, handler: async request => {
    const { identity, repo } = await access(request, 'admin'), login = text(params(request).login, 100);
    if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(login)) throw invalid();
    let permission: Member['permission'] | null = null;
    if (method === 'PUT') {
      const value = body(request, ['permission']);
      if (!['read', 'write', 'admin'].includes(String(value.permission))) throw invalid();
      permission = value.permission as Member['permission'];
    }
    await service.setMember(identity, repo, login, permission); return { ok: true };
  } });
  for (const kind of ['issues', 'pulls'] as Kind[]) {
    const path = `${root}/:id/${kind}`;
    app.get(path, async request => {
      const { identity, repo } = await access(request), state = query(request).state || 'open';
      if (!['open', 'closed', 'all'].includes(state)) throw invalid();
      const result = await service.list(identity, repo, kind, state, page(request));
      if (result.items.some(item => 'headRepoId' in item && item.headRepoId !== (item as PullRequest).baseRepoId)) await verifySession?.(request);
      return result;
    });
    app.post(path, writes, async request => {
      const { identity, repo } = await access(request, kind === 'pulls' ? 'write' : undefined);
      const value = body(request, kind === 'pulls' ? ['title', 'body', 'base', 'head', 'baseSha', 'headSha'] : ['title', 'body']);
      const input = { title: text(value.title, 200), body: text(value.body ?? '', 10000, true), ...(kind === 'pulls' ? { base: validRef(value.base), head: validRef(value.head) } : {}) };
      if (kind === 'pulls' && input.base === input.head) throw invalid();
      if (kind === 'pulls' && (Object.hasOwn(value, 'baseSha') || Object.hasOwn(value, 'headSha'))) {
        const base = newName(value.base), head = newName(value.head), baseSha = validCommit(value.baseSha), headSha = validCommit(value.headSha);
        if (baseSha === headSha || Object.keys(query(request)).length) throw invalid();
        if (!(service instanceof GiteaCollaboration)) throw new PortalError(422, 'PINNED_PULL_UNSUPPORTED', '演示环境不创建固定版本的真实 PR。');
        const actor = { id: identity.user.id, login: identity.user.login };
        const record = await observeContribution?.(kind, repo, identity);
        const pull = await service.openPinnedPull(identity, repo, { title: input.title, body: input.body, base, head, baseSha, headSha }, async () => {
          const latest = await access(request, 'write'), current = await requireUser(request);
          if (latest.identity !== identity || current !== identity || current.user.id !== actor.id || current.user.login !== actor.login) throw new PortalError(401, 'SESSION_EXPIRED', '登录已失效，请重新登录。');
          if (!latest.repo.permissions.read || latest.repo.id !== repo.id || latest.repo.ownerId !== repo.ownerId || latest.repo.owner !== repo.owner || latest.repo.name !== repo.name || latest.repo.visibility !== repo.visibility) throw missing();
          if (latest.repo.archived || latest.repo.empty || latest.repo.pullsEnabled === false) throw new PortalError(422, 'PINNED_PULL_UNSUPPORTED', '当前项目不支持创建 PR。');
        });
        await record?.(pull);
        return pull;
      }
      const record = await observeContribution?.(kind, repo, identity);
      if (observeContribution) await verifySession?.(request);
      const item = await service.open(identity, repo, kind, input);
      await record?.(item);
      return item;
    });
    app.get(`${path}/:number`, async request => {
      const { identity, repo } = await access(request), item = await service.detail(identity, repo, kind, number(params(request).number));
      if ('headRepoId' in item && item.headRepoId !== (item as PullRequest).baseRepoId) await verifySession?.(request);
      return item;
    });
    app.patch(`${path}/:number`, writes, async request => {
      const { identity, repo } = await access(request), index = number(params(request).number), value = body(request, ['state']);
      if (!['open', 'closed'].includes(String(value.state))) throw invalid();
      const item = await service.detail(identity, repo, kind, index);
      if (!repo.permissions.write && item.author.id !== identity.user.id) throw new PortalError(403, 'INSUFFICIENT_PERMISSION', '只有作者或项目写入成员可以更改状态。');
      return service.state(identity, repo, kind, index, value.state as string);
    });
    app.get(`${path}/:number/comments`, async request => {
      const { identity, repo } = await access(request), index = number(params(request).number);
      await service.detail(identity, repo, kind, index); return service.comments(identity, repo, index, page(request));
    });
    app.post(`${path}/:number/comments`, writes, async request => {
      const { identity, repo } = await access(request), index = number(params(request).number), value = body(request, ['body']);
      await service.detail(identity, repo, kind, index); return service.comment(identity, repo, index, text(value.body, 10000));
    });
  }
  app.get(`${root}/:id/pulls/:number/diff`, async request => { const { identity, repo } = await access(request); return service.diff(identity, repo, number(params(request).number), validCommit(query(request).head), validCommit(query(request).base)); });
  app.get(`${root}/:id/pulls/:number/reviews`, async request => {
    const { identity, repo } = await access(request), index = number(params(request).number);
    await service.detail(identity, repo, 'pulls', index); return service.reviews(identity, repo, index, page(request));
  });
  app.post(`${root}/:id/pulls/:number/reviews`, writes, async request => {
    const { identity, repo } = await access(request), value = body(request, ['event', 'body', 'commit']);
    if (!['APPROVED', 'REQUEST_CHANGES', 'COMMENT'].includes(String(value.event))) throw invalid();
    return service.review(identity, repo, number(params(request).number), value.event as ReviewEvent, text(value.body ?? '', 10000, value.event === 'APPROVED'), validCommit(value.commit));
  });
  app.post(`${root}/:id/pulls/:number/merge`, writes, async request => {
    const { identity, repo } = await access(request, 'write'), value = body(request, ['method', 'head']);
    if (!['merge', 'squash', 'rebase'].includes(String(value.method))) throw invalid();
    const pull = await service.detail(identity, repo, 'pulls', number(params(request).number)) as PullRequest;
    requireSameRepoPull(pull, repo.id);
    if (mergeGuard) await mergeGuard(identity, repo, validCommit(value.head), pull.base);
    await service.merge(identity, repo, number(params(request).number), value.method as MergeMethod, validCommit(value.head));
    return { ok: true };
  });
  app.get(`${root}/:id/commit-comparison`, async request => {
    const args = query(request);
    if (Object.keys(args).some(key => key !== 'from' && key !== 'to')) throw invalid();
    const from = validCommit(args.from), to = validCommit(args.to);
    if (from === to) throw invalid();
    const { identity, repo } = await access(request);
    if (!repo.permissions.read) throw missing();
    const result = await service.compare(identity, repo, from, to);
    const latest = await access(request);
    if (latest.repo.id !== repo.id || latest.repo.owner !== repo.owner || latest.repo.name !== repo.name || latest.repo.visibility !== repo.visibility || !latest.repo.permissions.read) throw missing();
    await verifySession?.(request);
    return result;
  });
  app.get(`${root}/:id/commits`, async request => {
    const { identity, repo } = await access(request); return service.commits(identity, repo, validRef(query(request).ref || repo.defaultBranch), page(request));
  });
  app.get(`${root}/:id/file-history`, async request => {
    const args = query(request);
    if (Object.keys(args).some(key => key !== 'commit' && key !== 'path')) throw invalid();
    const commit = validCommit(args.commit), path = validPath(args.path, false);
    if (/[:*?\[\]]/.test(path)) throw invalid();
    const { identity, repo } = await access(request);
    if (!(service instanceof GiteaCollaboration)) throw new PortalError(422, 'FILE_HISTORY_UNSUPPORTED', '演示环境不提供真实文件历史。');
    if (repo.id !== number(params(request).id) || !repo.permissions.read) throw missing();
    const actor = { id: identity.user.id, login: identity.user.login };
    const result = await service.fileHistory(identity, repo, commit, path);
    const latest = await access(request);
    if (!latest.repo.permissions.read || latest.repo.id !== repo.id || latest.repo.ownerId !== repo.ownerId || latest.repo.owner !== repo.owner || latest.repo.name !== repo.name || latest.repo.visibility !== repo.visibility) throw missing();
    const current = await requireUser(request);
    if (latest.identity !== identity || current !== identity || current.user.id !== actor.id || current.user.login !== actor.login) throw new PortalError(401, 'SESSION_EXPIRED', '登录已失效，请重新登录。');
    return result;
  });
  return service;
}
