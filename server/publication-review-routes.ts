import { mkdirSync } from 'node:fs';
import { dirname, isAbsolute, relative, resolve } from 'node:path';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { GovernanceAccount, GovernanceRepository, PublicationQueueItem, PublicationReview, PublicationStage } from '../shared/publication-review';
import type { Repository } from '../shared/contracts';
import { missing, PortalError, validCommit, validPath, type Identity } from './domain';
import { GiteaAdapter } from './gitea';
import { PublicationReviewStore, publicationChanged, type PublicationDiscovery } from './publication-review-store';
import { publicationNativePolicy } from './publication-native-policy';
import { withPublicationUpdate } from './publication-git';
import { repositoryScenario } from './repository-policy';

const root = '/api/portal/v1';
const invalid = () => new PortalError(400, 'INVALID_GOVERNANCE_REQUEST', '请核对操作内容和编号。');
const forbidden = () => new PortalError(403, 'GOVERNANCE_ROLE_REQUIRED', '当前账号无权执行此操作。');
const originalAuthorRequired = () => new PortalError(409, 'PUBLICATION_ORIGINAL_AUTHOR_REQUIRED', '首次发布记录缺少原创者，请联系管理员核实并登记。');
const positive = (value: unknown) => {
  const id = Number(value);
  if (typeof value !== 'string' && typeof value !== 'number' || !/^[1-9]\d*$/.test(String(value)) || !Number.isSafeInteger(id)) throw invalid();
  return id;
};
const routeId = (request: FastifyRequest, field = 'id') => positive((request.params as Record<string, string>)[field]);
const page = (request: FastifyRequest) => Math.min(positive((request.query as { page?: string }).page ?? '1'), 10000);
function inputs(request: FastifyRequest, keys: string[]) {
  const value = request.body;
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).some(key => !keys.includes(key))) throw invalid();
  return value as Record<string, unknown>;
}
function comment(value: unknown, required: boolean) {
  if (value === undefined && !required) return '';
  if (typeof value !== 'string' || value.length > 2000 || value.includes('\0') || required && !value.trim()) throw invalid();
  return value.trim();
}
const actor = ({ user }: Identity) => ({ id: user.id, login: user.login });
const repoName = (repo: Repository) => `${repo.owner}/${repo.name}`;
const repoPath = (repo: Repository) => `/api/v1/repos/${encodeURIComponent(repo.owner)}/${encodeURIComponent(repo.name)}`;
type NativeAccount = { id: number; login: string; active: boolean; prohibit_login: boolean; is_admin: boolean; source_id: number; login_name?: string };
function account(value: NativeAccount): GovernanceAccount {
  if (!value || !Number.isSafeInteger(value.id) || value.id < 1 || typeof value.login !== 'string' || !value.login ||
      typeof value.active !== 'boolean' || typeof value.prohibit_login !== 'boolean' || typeof value.is_admin !== 'boolean') throw publicationChanged();
  return { id: value.id, login: value.login, active: value.active, prohibited: value.prohibit_login, admin: value.is_admin };
}

export function publicationReviewRoutes(app: FastifyInstance, adapter: GiteaAdapter, options: {
  env: NodeJS.ProcessEnv;
  staticRoot?: string | false;
  current(request: FastifyRequest): Promise<Identity>;
  revoke(user: number): void;
}) {
  const { env } = options;
  const reviewEnabled = env.WEB_PUBLICATION_REVIEW_ENABLED === 'true';
  const adminEnabled = env.WEB_PLATFORM_ADMIN_ENABLED === 'true';
  const nativeGuard = env.PUBLICATION_NATIVE_GUARD_VERIFIED === 'true';
  const multistage = env.WEB_PUBLICATION_MULTISTAGE_ENABLED === 'true';
  const reviewers = new Set((env.CAMPUS_REVIEWER_LOGINS ?? '').split(',').map(login => login.trim().toLowerCase()).filter(Boolean));
  const legacyReviewer = (identity: Identity) => identity.user.isAdmin === true || reviewers.has(identity.user.login.toLowerCase());
  const file = env.PUBLICATION_REVIEW_DB_PATH;
  const policyPath = env.PUBLICATION_NATIVE_POLICY_PATH;
  if ((reviewEnabled || adminEnabled) && (!file || !nativeGuard || !env.PUBLICATION_GITEA_ADMIN_TOKEN?.trim() || env.NODE_ENV !== 'test' && !policyPath)) {
    throw Error('Publication governance requires verified native enforcement, protected SQLite storage and a Gitea service credential');
  }
  if (multistage && (!reviewEnabled || !policyPath)) throw Error('Multistage publication requires enabled native publication review');
  const assignments = new Map<number, PublicationStage>();
  if (multistage) for (const [stage, key] of [
    ['youth_league', 'PUBLICATION_YOUTH_LEAGUE_REVIEWER_IDS'],
    ['party_committee', 'PUBLICATION_PARTY_COMMITTEE_REVIEWER_IDS'],
    ['smart_campus', 'PUBLICATION_SMART_CAMPUS_REVIEWER_IDS'],
  ] as const) {
    const raw = env[key];
    if (!raw) throw Error('Missing stage reviewer configuration: ' + key);
    for (const value of raw.split(',')) {
      const id = positive(value.trim());
      if (assignments.has(id)) throw Error('Assign the three publication stages to separate accounts');
      assignments.set(id, stage);
    }
  }
  if (!file) return { roles: (identity: Identity) => ({ isAdmin: identity.user.isAdmin === true, isReviewer: legacyReviewer(identity) }),
    reviewEnabled, adminEnabled, accountSuspended: (_id: number) => false, publicationLocked: (_id: number) => false,
    verifyNative: undefined, discovery: undefined, publishedForkCommit: undefined, withPublishedFork: undefined };
  if (file !== ':memory:' || env.NODE_ENV !== 'test') {
    if (!isAbsolute(file)) throw Error('PUBLICATION_REVIEW_DB_PATH must be absolute');
    for (const dir of ['public', 'dist', ...(options.staticRoot ? [options.staticRoot] : [])]) {
      const path = relative(resolve(dir), resolve(file));
      if (!path || !path.startsWith('..') && !isAbsolute(path)) throw Error('Publication database must not be publicly served');
    }
    mkdirSync(dirname(file), { recursive: true });
  }
  const store = new PublicationReviewStore(file);
  try {
    if (multistage) store.migrateOpenReviews();
    else if (reviewEnabled && store.hasMultistageReviews()) throw Error('Existing multistage publication records require multistage review');
  } catch (error) {
    store.close();
    throw error;
  }
  const assignedStage = (identity: Identity) => assignments.get(identity.user.id);
  const roles = (identity: Identity) => ({
    isAdmin: identity.user.isAdmin === true,
    isReviewer: multistage ? identity.user.isAdmin === true || !!assignedStage(identity) || store.hasOriginalReview(identity.user.id) : legacyReviewer(identity),
    ...(multistage && { publicationReviewerStage: assignedStage(identity) }),
  });
  const discovery: PublicationDiscovery | undefined = reviewEnabled ? store : undefined;
  const publicationLocked = (id: number) => ['pending', 'approved', 'publishing', 'published'].includes(store.latest(id)?.status ?? '')
    || !!store.published(id) || !!store.pendingSource(id);
  app.addHook('onClose', async () => store.close());
  const service: Identity = { user: { id: 0, login: '', name: '' }, accessToken: env.PUBLICATION_GITEA_ADMIN_TOKEN };
  const policy = policyPath ? publicationNativePolicy(policyPath, file, ['public', 'dist', ...(options.staticRoot ? [options.staticRoot] : [])], store, adapter, service, multistage) : undefined;
  adapter.setGovernanceUnavailable((id, identity) => {
    if (identity === service) return false;
    if (store.suspension(id)) return true;
    // An unresolved publication attempt never opens the portal to other readers.
    const latest = store.latest(id);
    const active = latest ?? store.pendingSource(id);
    const source = store.restrictedSource(id);
    return !!active && active.status !== 'published' && !active.source && active.applicant.id !== identity.user.id
      || !!source && source.applicant.id !== identity.user.id;
  });
  const busy = new Set<string>();
  async function exclusive<T>(key: string, action: () => Promise<T>) {
    if (busy.has(key)) throw publicationChanged();
    busy.add(key);
    try { return await action(); } finally { busy.delete(key); }
  }
  const native = async <T>(path: string, method = 'GET', body?: object) => (await adapter.request<T>(path, service, {
    method, ...(body && { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
  })).data;
  const reviewUser = async (r: FastifyRequest) => {
    const identity = await options.current(r);
    if (!roles(identity).isReviewer) throw forbidden();
    return identity;
  };
  const admin = async (r: FastifyRequest) => {
    const identity = await options.current(r);
    if (!roles(identity).isAdmin) throw forbidden();
    return identity;
  };
  const currentReview = (r: FastifyRequest) => {
    const repoId = routeId(r), latest = store.latest(repoId);
    if (!latest || latest.id !== routeId(r, 'reviewId') || store.suspension(repoId)) throw missing();
    return latest;
  };
  function canAct(identity: Identity, review: PublicationReview, stage = review.workflow?.stage) {
    if (!stage) return legacyReviewer(identity) && review.applicant.id !== identity.user.id;
    const original = review.workflow?.originalAuthorId ?? store.originalAuthor(review.repoId);
    if (stage === 'original_author') return !!review.source && original === identity.user.id;
    return assignedStage(identity) === stage && review.applicant.id !== identity.user.id && original !== identity.user.id;
  }
  function requireStage(identity: Identity, review: PublicationReview, stage = review.workflow?.stage) {
    if (stage === 'original_author' && !(review.workflow?.originalAuthorId ?? store.originalAuthor(review.repoId))) throw originalAuthorRequired();
    if (!canAct(identity, review, stage)) throw forbidden();
  }
  function actions(identity: Identity, review: PublicationReview): PublicationQueueItem['actions'] {
    if (!review.workflow) return undefined;
    const decide = review.status === 'pending' && canAct(identity, review);
    const publish = ['approved', 'publishing'].includes(review.status) && canAct(identity, review, 'smart_campus');
    return { decide, publish, snapshot: decide || publish };
  }
  const targetOwner = (review: PublicationReview) => review.workflow?.targetOwnerId ?? review.applicant.id;
  const reviewOwner = (identity: Identity, repo: Repository) => repo.ownerId === identity.user.id && repo.permissions.admin;
  const canSubmitRevision = (identity: Identity, repo: Repository, rejected?: PublicationReview) =>
    reviewOwner(identity, repo) || !!rejected?.workflow && rejected.status === 'rejected' &&
      rejected.applicant.id === identity.user.id && repo.ownerId === identity.user.id && repo.permissions.write;
  const eligible = (repo: Repository) => repo.ownerType === 'individual' && repo.visibility === 'private' && !repo.archived &&
    !repo.empty && !repo.fork && repositoryScenario(repo.topics) !== 'coursework';
  async function requireCandidate(repo: Repository, branch: string, commit: string) {
    const [heads, tags, members, topics] = await Promise.all([
      adapter.branchHeads(service, repo.id),
      native<unknown[]>(repoPath(repo) + '/tags?limit=1'),
      native<unknown[]>(repoPath(repo) + '/collaborators?limit=1'),
      native<{ topics: string[] }>(repoPath(repo) + '/topics'),
    ]);
    if (repo.defaultBranch !== branch || Object.keys(heads).length !== 1 || heads[branch] !== commit ||
        !Array.isArray(tags) || tags.length || !Array.isArray(members) || members.length ||
        repositoryScenario(topics.topics) === 'coursework') {
      throw new PortalError(409, 'PUBLICATION_CANDIDATE_CHANGED', '请确认候选仍为默认分支的指定提交，并移除其他分支、标签及直接协作者。');
    }
  }
  function publishedForkCommit(repo: Repository) {
    const published = store.published(repo.id);
    if (reviewEnabled && policy && published && !store.suspension(repo.id) && store.latest(repo.id)?.status !== 'publishing' &&
        repo.permissions.read && repo.archived && !repo.empty && !repo.fork && repo.visibility === 'campus' &&
        repo.defaultBranch === published.branch && repoName(repo) === published.repository && repo.ownerId === targetOwner(published)) {
      return published.commit;
    }
  }
  async function withPublishedFork<T>(id: number, create: (commit?: string) => Promise<T>) {
    if (!store.published(id)) {
      if (store.latest(id)?.status === 'publishing') throw publicationChanged();
      return create();
    }
    return exclusive(`repo:${id}`, async () => {
      const repo = await adapter.repo(service, id);
      const commit = publishedForkCommit(repo);
      if (!commit || !policy) throw publicationChanged();
      await policy.certify(true);
      await requireCandidate(repo, repo.defaultBranch, commit);
      return create(commit);
    });
  }
  async function verifiedRepo(repo: Repository) {
    const current = await adapter.repo(service, repo.id);
    if (current.ownerId !== repo.ownerId || repoName(current) !== repoName(repo)) throw publicationChanged();
    return current;
  }
  async function sourceFor(review: PublicationReview) {
    const sourceId = review.source?.repoId ?? review.repoId;
    if (store.suspension(sourceId)) throw missing();
    const source = await adapter.repo(service, sourceId);
    if (repoName(source) !== (review.source?.repository ?? review.repository) || source.ownerId !== review.applicant.id) throw publicationChanged();
    return source;
  }
  async function requireReviewCandidate(review: PublicationReview) {
    const source = await sourceFor(review);
    if (!eligible(source)) throw publicationChanged();
    await requireCandidate(source, review.source?.branch ?? review.branch, review.commit);
    await verifyNativeCandidate(source, review.commit);
    return source;
  }
  async function verifyNativeCandidate(source: Repository, commit: string) {
    if (!policy) return;
    const result = await native<{ commit: string }>(`${repoPath(source)}/publication-candidate?commit=${commit}`);
    if (result.commit !== commit) throw publicationChanged();
  }
  async function publishUpdate(r: FastifyRequest, review: PublicationReview, target: Repository, identity: Identity) {
    if (!policy || !service.accessToken || !review.source || target.visibility !== 'campus' || target.defaultBranch !== review.branch) throw publicationChanged();
    const source = await requireReviewCandidate(review);
    const base = review.source.baseCommit;
    const head = async () => (await adapter.branchHeads(service, target.id))[review.branch];
    const current = await head();
    if (current === base) {
      await withPublicationUpdate(adapter.config.giteaUrl, service.accessToken, source, target, review.commit, base, async push => {
        requireStage(await reviewUser(r), review, review.workflow && 'smart_campus');
        await policy.certify();
        if (review.status === 'approved') {
          if (!target.archived) throw publicationChanged();
          review = store.transition(review, 'publishing', actor(identity));
        }
        const before = await verifiedRepo(target);
        if (before.visibility !== 'campus' || before.defaultBranch !== review.branch || await head() !== base) throw publicationChanged();
        if (before.archived) await native(repoPath(target), 'PATCH', { archived: false });
        await push();
      });
    } else if (current !== review.commit || review.status !== 'publishing') throw publicationChanged();
    if (await head() !== review.commit) throw publicationChanged();
    const after = await verifiedRepo(target);
    if (!after.archived) await native(repoPath(target), 'PATCH', { archived: true });
    if (!(await verifiedRepo(target)).archived || await head() !== review.commit) throw publicationChanged();
    const result = store.transition(review, 'published', actor(identity));
    await policy.certify();
    return result;
  }
  const reviewRoot = root + '/repos/:id/publish-reviews';
  if (reviewEnabled) {
    app.get(reviewRoot, async r => {
      const identity = await options.current(r), id = routeId(r), latest = store.latest(id);
      const repo = await adapter.repo(identity, id);
      if (latest?.applicant.id !== identity.user.id && !reviewOwner(identity, repo) &&
          !(multistage && repo.visibility === 'campus' && repo.ownerId === identity.user.id)) throw missing();
      const lastPublished = store.published(id);
      const currentActions = latest && actions(identity, latest);
      return {
        ...store.history(id),
        ...(currentActions && { currentActions }),
        canSubmit: !lastPublished && !store.restrictedSource(id) && eligible(repo) && (!latest || latest.status === 'rejected'),
        canSubmitUpdate: !!policy && !!lastPublished && repo.ownerId === identity.user.id && repo.visibility === 'campus'
          && (latest?.status === 'published' || latest?.status === 'rejected'),
      };
    });
    app.post(reviewRoot, async r => {
      const identity = await options.current(r), id = routeId(r);
      const { commit, sourceRepoId } = inputs(r, ['commit', 'sourceRepoId']);
      return exclusive(`repo:${id}`, async () => {
        await policy?.certify();
        const repo = await adapter.repo(identity, id);
        if (sourceRepoId !== undefined) {
          const sourceId = positive(sourceRepoId), lastPublished = store.published(id);
          if (!policy || sourceId === id || commit !== undefined || !lastPublished || repo.ownerId !== identity.user.id ||
              repo.visibility !== 'campus' || !repo.archived) throw publicationChanged();
          const originalAuthorId = multistage ? store.originalAuthor(id) : undefined;
          if (multistage && !originalAuthorId) throw originalAuthorRequired();
          const source = await adapter.repo(identity, sourceId);
          if (!eligible(source) || !canSubmitRevision(identity, source, store.restrictedSource(sourceId))) throw forbidden();
          const sha = validCommit((await adapter.branchHeads(service, sourceId))[source.defaultBranch]);
          await requireCandidate(source, source.defaultBranch, sha);
          if ((await adapter.branchHeads(service, id))[repo.defaultBranch] !== lastPublished.commit || sha === lastPublished.commit ||
              multistage && store.latest(id)?.status === 'rejected' && store.latest(id)?.commit === sha) throw publicationChanged();
          const current = await options.current(r), currentRepo = await adapter.repo(current, id);
          if (current.user.id !== identity.user.id || currentRepo.ownerId !== identity.user.id) throw publicationChanged();
          const result = store.submit({
            repoId: id, repository: repoName(repo), applicant: actor(identity), branch: repo.defaultBranch, commit: sha,
            source: { repoId: sourceId, repository: repoName(source), branch: source.defaultBranch, baseCommit: lastPublished.commit },
            ...(multistage && { workflow: { stage: 'youth_league', originalAuthorId, targetOwnerId: repo.ownerId } }),
          });
          await policy.certify();
          return result;
        }
        const sha = validCommit(commit);
        if (multistage && store.latest(id)?.status === 'rejected' && store.latest(id)?.commit === sha) throw publicationChanged();
        if (store.restrictedSource(id)) throw publicationChanged();
        if (!canSubmitRevision(identity, repo, store.latest(id))) throw forbidden();
        if (!eligible(repo)) throw publicationChanged();
        await requireCandidate(repo, repo.defaultBranch, sha);
        const current = await verifiedRepo(repo);
        if (!eligible(current) || current.defaultBranch !== repo.defaultBranch) throw publicationChanged();
        await options.current(r);
        const submitted = store.submit({ repoId: id, repository: repoName(repo), applicant: actor(identity), branch: repo.defaultBranch, commit: sha,
          ...(multistage && { workflow: { stage: 'youth_league' } }) });
        await policy?.certify();
        return submitted;
      });
    });
    app.get(root + '/publication-reviews', async r => {
      const identity = await reviewUser(r);
      const before = (r.query as { before?: string }).before;
      const rows = store.queue(before === undefined ? Number.MAX_SAFE_INTEGER : positive(before));
      const items: PublicationQueueItem[] = [];
      for (const row of rows) {
        const allowed = actions(identity, row);
        if (!store.suspension(row.repoId) && (allowed ? allowed.snapshot : canAct(identity, row))) items.push({ ...row, ...(allowed && { actions: allowed }) });
      }
      return { items, next: rows.length === 30 ? rows.at(-1)!.id : null };
    });
    app.get(root + '/publication-reviews/repositories/:id', async r => {
      const identity = await reviewUser(r), id = routeId(r);
      const history = store.history(id);
      if (!history.reviews.length) throw missing();
      if (multistage && (store.suspension(id) || !canAct(identity, history.reviews[0]) &&
          !history.events.some(event => event.stage && event.decision && event.actor.id === identity.user.id))) throw missing();
      return { ...history, canSubmit: false };
    });
    if (multistage && adminEnabled) app.post(root + '/publication-reviews/repositories/:id/original-author', async r => {
      const identity = await admin(r), id = routeId(r);
      const input = inputs(r, ['userId', 'login', 'reason']);
      const userId = positive(input.userId), reason = comment(input.reason, true);
      if (typeof input.login !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,99}$/.test(input.login)) throw invalid();
      return exclusive(`repo:${id}`, async () => {
        const repo = await adapter.repo(service, id);
        if (repo.visibility !== 'campus' || store.suspension(id)) throw publicationChanged();
        const users = await native<NativeAccount[]>('/api/v1/admin/users?' + new URLSearchParams({ q: input.login as string, limit: '30' }));
        const found = users.find(user => user.id === userId && user.login === input.login);
        if (!found) throw publicationChanged();
        const user = account(found);
        if (!user.active || user.prohibited) throw publicationChanged();
        if ((await admin(r)).user.id !== identity.user.id) throw forbidden();
        store.confirmOriginalAuthor(id, userId, actor(identity), reason);
        return { userId };
      });
    });
    app.get(reviewRoot + '/:reviewId/snapshot', async r => {
      const identity = await reviewUser(r), review = currentReview(r);
      if (!['pending', 'approved', 'publishing'].includes(review.status)) throw forbidden();
      requireStage(identity, review);
      const query = r.query as { path?: string; file?: string };
      const source = await sourceFor(review);
      const result = query.file === undefined ? await adapter.tree(service, source.id, review.commit, validPath(query.path ?? ''))
        : await adapter.file(service, source.id, review.commit, validPath(query.file, false));
      const currentIdentity = await reviewUser(r), latest = currentReview(r);
      if (latest.status !== review.status || latest.workflow?.stage !== review.workflow?.stage || result.commitSha !== review.commit) throw publicationChanged();
      requireStage(currentIdentity, latest);
      // Service-identity native links are never delegated to the browser.
      return 'downloadUrl' in result ? { ...result, downloadUrl: '' } : { ...result, branches: [] };
    });
    app.post(reviewRoot + '/:reviewId/decision', async r => {
      const identity = await reviewUser(r), id = routeId(r);
      const input = inputs(r, ['decision', 'comment', 'stage', 'commit']);
      if (input.decision !== 'approved' && input.decision !== 'rejected') throw invalid();
      const decision = input.decision;
      return exclusive(`repo:${id}`, async () => {
        const review = currentReview(r);
        if (review.workflow) {
          if (review.status !== 'pending' || input.stage !== review.workflow.stage || validCommit(input.commit) !== review.commit) throw publicationChanged();
          requireStage(identity, review);
          const note = comment(input.comment, decision === 'rejected');
          if (decision === 'approved') await requireReviewCandidate(review);
          requireStage(await reviewUser(r), currentReview(r));
          const result = store.decideStage(review, decision, actor(identity), note);
          await policy?.certify();
          return result;
        }
        if (input.stage !== undefined || input.commit !== undefined) throw invalid();
        requireStage(identity, review);
        if (review.status !== 'pending' && !(decision === 'rejected' && review.status === 'approved')) throw publicationChanged();
        const note = comment(input.comment, decision === 'rejected');
        if (decision === 'approved') {
          await requireReviewCandidate(review);
          await reviewUser(r);
        }
        const result = store.transition(review, decision, actor(identity), note);
        await policy?.certify();
        return result;
      });
    });
    app.post(reviewRoot + '/:reviewId/publish', async r => {
      const identity = await reviewUser(r), id = routeId(r);
      const input = inputs(r, ['commit']);
      return exclusive(`repo:${id}`, async () => {
        await policy?.certify();
        let review: PublicationReview = currentReview(r);
        requireStage(identity, review, review.workflow && 'smart_campus');
        if (review.workflow ? validCommit(input.commit) !== review.commit : input.commit !== undefined) throw publicationChanged();
        if (review.status === 'published') return review;
        if (review.status !== 'approved' && review.status !== 'publishing') throw publicationChanged();
        let repo = await adapter.repo(service, id);
        if (repoName(repo) !== review.repository || repo.ownerId !== targetOwner(review)) throw publicationChanged();
        if (review.source) return publishUpdate(r, review, repo, identity);
        if (review.status === 'approved' && !eligible(repo)) throw publicationChanged();
        if (repo.visibility === 'campus' && !repo.archived) throw publicationChanged();
        if (repo.visibility === 'private') {
          await requireCandidate(repo, review.branch, review.commit);
          await verifyNativeCandidate(repo, review.commit);
          requireStage(await reviewUser(r), review, review.workflow && 'smart_campus');
          if (review.status === 'approved') review = store.transition(review, 'publishing', actor(identity));
          if (!repo.archived) await native(repoPath(repo), 'PATCH', { archived: true });
          repo = await verifiedRepo(repo);
          if (!repo.archived || repo.visibility !== 'private') throw publicationChanged();
          await requireCandidate(repo, review.branch, review.commit);
          await verifyNativeCandidate(repo, review.commit);
          requireStage(await reviewUser(r), review, review.workflow && 'smart_campus');
          await native(repoPath(repo), 'PATCH', { private: false });
        }
        const published = await verifiedRepo(repo);
        if (published.visibility !== 'campus' || !published.archived) throw publicationChanged();
        await requireCandidate(published, review.branch, review.commit);
        const result = store.transition(review, 'published', actor(identity));
        await policy?.certify();
        return result;
      });
    });
  }
  if (adminEnabled) {
    app.get(root + '/admin/users', async r => {
      await admin(r);
      const result = await native<NativeAccount[]>(`/api/v1/admin/users?page=${page(r)}&limit=30`);
      return { items: result.map(account), hasMore: result.length === 30 };
    });
    const accountById = async (id: number, login: string) => {
      const params = new URLSearchParams({ q: login, limit: '50' });
      const candidates = await native<NativeAccount[]>(`/api/v1/admin/users?${params}`);
      const user = candidates.find(candidate => candidate.id === id && candidate.login === login);
      if (!user) throw missing();
      if (account(user).admin) throw forbidden();
      if (!Number.isSafeInteger(user.source_id) || user.source_id < 0) throw publicationChanged();
      return user;
    };
    app.post(root + '/admin/users/:id/status', async r => {
      const identity = await admin(r), id = routeId(r), data = inputs(r, ['login', 'disabled', 'reason']);
      if (typeof data.login !== 'string' || !data.login || data.login.length > 100 || typeof data.disabled !== 'boolean') throw invalid();
      const login = data.login, disabled = data.disabled, reason = comment(data.reason, true);
      return exclusive(`user:${id}`, async () => {
        if (id === identity.user.id) throw forbidden();
        const user = await accountById(id, login);
        if (!disabled && !store.accountSuspended(id) || disabled && !store.accountSuspended(id) && (!user.active || user.prohibit_login)) throw publicationChanged();
        await admin(r);
        store.transaction(() => {
          if (disabled) store.saveAccountSuspension(id, true);
          store.audit(disabled ? 'account.disable.requested' : 'account.enable.requested', id, actor(identity), reason);
        });
        if (disabled) options.revoke(id);
        const result = await native<NativeAccount>(`/api/v1/admin/users/${encodeURIComponent(login)}`, 'PATCH', {
          source_id: user.source_id, login_name: user.login_name ?? '', prohibit_login: disabled,
        });
        const verified = account(result);
        if (verified.id !== id || verified.login !== login || verified.prohibited !== disabled) throw publicationChanged();
        store.transaction(() => {
          if (!disabled) store.saveAccountSuspension(id, false);
          store.audit(disabled ? 'account.disabled' : 'account.enabled', id, actor(identity), reason);
        });
        return verified;
      });
    });
    const project = (repo: Repository): GovernanceRepository => {
      const state = store.suspension(repo.id);
      return {
        id: repo.id, name: repoName(repo), visibility: repo.visibility, archived: repo.archived === true,
        suspended: !!state, suspensionState: state?.state ?? null,
        ...(multistage && !state && repo.visibility === 'campus' && !!store.published(repo.id) && !store.originalAuthor(repo.id)
          && { originalAuthorMissing: true }),
      };
    };
    app.get(root + '/admin/repositories', async r => {
      await admin(r);
      const query = r.query as { q?: unknown };
      if (query.q !== undefined && (typeof query.q !== 'string' || query.q.length > 100)) throw invalid();
      const params = new URLSearchParams({ q: String(query.q ?? '').trim(), private: 'true', page: String(page(r)), limit: '20' });
      const result = await native<{ data: Array<{ id: number; name: string; full_name?: string }> }>(`/api/v1/repos/search?${params}`);
      return { items: result.data.map(item => ({ id: positive(item.id), name: item.full_name || item.name })), hasMore: result.data.length === 20 };
    });
    app.get(root + '/admin/repositories/:id', async r => {
      await admin(r);
      return project(await adapter.repo(service, routeId(r)));
    });
    app.post(root + '/admin/repositories/:id/status', async r => {
      const identity = await admin(r), id = routeId(r), data = inputs(r, ['suspended', 'reason']);
      if (typeof data.suspended !== 'boolean') throw invalid();
      const desired = data.suspended, reason = comment(data.reason, true);
      return exclusive(`repo:${id}`, async () => {
        await policy?.certify();
        const repo = await adapter.repo(service, id), prior = store.suspension(id);
        if (store.latest(id)?.status === 'publishing' || !desired && !prior) throw publicationChanged();
        const previous = prior ?? { repoId: id, private: repo.visibility === 'private', archived: repo.archived === true };
        await admin(r);
        store.transaction(() => {
          store.saveSuspension(id, { ...previous, state: desired ? 'suspending' : 'restoring' });
          store.audit(desired ? 'repository.suspend.requested' : 'repository.restore.requested', id, actor(identity), reason);
        });
        await policy?.certify();
        const target = { private: desired || previous.private, archived: desired || previous.archived };
        await native(repoPath(repo), 'PATCH', target);
        const result = await verifiedRepo(repo);
        if ((result.visibility === 'private') !== target.private || result.archived !== target.archived) throw publicationChanged();
        store.transaction(() => {
          store.saveSuspension(id, desired ? { ...previous, state: 'suspended' } : null);
          store.audit(desired ? 'repository.suspended' : 'repository.restored', id, actor(identity), reason);
        });
        await policy?.certify();
        return project(result);
      });
    });
  }
  return {
    roles, reviewEnabled, adminEnabled, accountSuspended: (id: number) => store.accountSuspended(id), publicationLocked, discovery,
    publishedForkCommit, withPublishedFork,
    verifyNative: reviewEnabled || adminEnabled ? policy?.certify : undefined,
  };
}
