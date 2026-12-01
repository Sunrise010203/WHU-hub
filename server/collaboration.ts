import type { Comment, Commit, DiffResponse, Discussion, Member, PageResult, PullRequest, RepoInput, Repository, RepoSettings, Review, User } from '../shared/contracts';
import { giteaLicenseTemplate, mergeRepositoryTopics, normalizeCollege, normalizeLicense, parseUserTopicsInput, repositoryCollege, repositoryLicenseFromTopics } from '../shared/repository-catalog';
import { DemoAdapter } from './demo';
import { GiteaAdapter } from './gitea';
import { MAX_FILE_BYTES, MAX_FILE_LINES, missing, PortalError, validCommit, type Identity } from './domain';
import { assertRepositoryVisibility, creationPolicy, repositoryScenario, scenarioTopic } from './repository-policy';

export type Kind = 'issues' | 'pulls';
export type ReviewEvent = 'APPROVED' | 'REQUEST_CHANGES' | 'COMMENT';
export type MergeMethod = 'merge' | 'squash' | 'rebase';
export interface Collaboration {
  create(identity: Identity, input: RepoInput): Promise<Repository>;
  settings(identity: Identity, repo: Repository, input: RepoSettings): Promise<Repository>;
  members(identity: Identity, repo: Repository, page: number): Promise<PageResult<Member>>;
  setMember(identity: Identity, repo: Repository, login: string, permission: Member['permission'] | null): Promise<void>;
  branches(identity: Identity, repo: Repository): Promise<string[]>;
  list(identity: Identity, repo: Repository, kind: Kind, state: string, page: number): Promise<PageResult<Discussion | PullRequest>>;
  detail(identity: Identity, repo: Repository, kind: Kind, number: number): Promise<Discussion | PullRequest>;
  open(identity: Identity, repo: Repository, kind: Kind, input: { title: string; body: string; base?: string; head?: string }): Promise<Discussion | PullRequest>;
  state(identity: Identity, repo: Repository, kind: Kind, number: number, state: string): Promise<Discussion | PullRequest>;
  comments(identity: Identity, repo: Repository, number: number, page: number): Promise<PageResult<Comment>>;
  comment(identity: Identity, repo: Repository, number: number, body: string): Promise<Comment>;
  diff(identity: Identity, repo: Repository, number: number, head: string, base: string): Promise<DiffResponse>;
  compare(identity: Identity, repo: Repository, from: string, to: string): Promise<DiffResponse>;
  reviews(identity: Identity, repo: Repository, number: number, page: number): Promise<PageResult<Review>>;
  review(identity: Identity, repo: Repository, number: number, event: ReviewEvent, body: string, commit: string): Promise<Review>;
  merge(identity: Identity, repo: Repository, number: number, method: MergeMethod, head: string): Promise<void>;
  commits(identity: Identity, repo: Repository, ref: string, page: number): Promise<PageResult<Commit>>;
}
const pageSize = 20;
const pageOf = <T>(items: T[], page: number): PageResult<T> => ({ items, page, hasMore: items.length === pageSize });
type UpUser = { id: number; login: string; full_name?: string };
type UpIssue = { number: number; title: string; body?: string; state: string; user: UpUser; created_at: string; updated_at: string; pull_request?: unknown };
type UpPull = UpIssue & { base: { ref: string; sha: string; repo?: { id: number }; repo_id?: number }; head: { ref: string; sha: string; repo?: { id: number }; repo_id?: number }; merged: boolean; mergeable?: boolean; closed_at?: string | null; merged_at?: string | null; merged_by?: UpUser | null };
type UpComment = { id: number; body?: string; user: UpUser; created_at?: string; submitted_at?: string; state?: string; commit_id?: string; dismissed?: boolean; stale?: boolean };
const user = (u: UpUser): User => ({ id: u.id, login: u.login, name: u.full_name || u.login });
const issue = (x: UpIssue): Discussion => ({ number: x.number, title: x.title, body: x.body || '', state: x.state === 'open' ? 'open' : 'closed', author: user(x.user), createdAt: x.created_at, updatedAt: x.updated_at });
export function mapPull(raw: unknown): PullRequest {
  const invalid = () => new PortalError(502, 'INVALID_PULL_RESPONSE', '代码服务返回了无效的 PR 身份或版本。');
  const id = (value: unknown): number => { if (typeof value !== 'number' || !Number.isSafeInteger(value) || value <= 0) throw invalid(); return value; };
  const x = raw as UpPull;
  const repoId = (ref: UpPull['base']) => { const value = id(ref?.repo?.id ?? ref?.repo_id); if (ref?.repo_id !== undefined && id(ref.repo_id) !== value) throw invalid(); return value; };
  if (!x || typeof x.title !== 'string' || x.body !== undefined && typeof x.body !== 'string' || typeof x.user?.login !== 'string' || typeof x.base?.ref !== 'string' || typeof x.head?.ref !== 'string' || !['open', 'closed'].includes(x.state) || typeof x.merged !== 'boolean') throw invalid();
  let baseSha: string, headSha: string; try { baseSha = validCommit(x.base.sha); headSha = validCommit(x.head.sha); } catch { throw invalid(); }
  id(x.number); id(x.user.id);
  return { ...issue(x), baseRepoId: repoId(x.base), headRepoId: repoId(x.head), base: x.base.ref, head: x.head.ref, baseSha, headSha, merged: x.merged, mergeable: typeof x.mergeable === 'boolean' ? x.mergeable : null,
    ...(x.state === 'closed' && x.closed_at ? { closedAt: x.closed_at } : {}),
    ...(x.merged && x.merged_at ? { mergedAt: x.merged_at } : {}),
    ...(x.merged && x.merged_by && Number.isSafeInteger(x.merged_by.id) && typeof x.merged_by.login === 'string' ? { mergedBy: user(x.merged_by) } : {}),
  };
}
export function requireSameRepoPull(pull: PullRequest, id: number): void {
  if (pull.baseRepoId !== id || pull.headRepoId !== id) throw new PortalError(422, 'UNSUPPORTED_FORK_PULL', '跨 Fork PR 的 Diff、审核、合并及 AI 上下文尚未安全适配，请使用原生代码服务。');
}
const comment = (x: UpComment): Comment => ({ id: x.id, body: x.body || '', author: user(x.user), createdAt: x.created_at || x.submitted_at || '' });
const review = (x: UpComment): Review => ({ ...comment(x), createdAt: x.submitted_at || x.created_at || '', state: x.state || '', commitSha: x.commit_id || '', ...(x.dismissed === true ? { dismissed: true } : {}), ...(x.stale === true ? { stale: true } : {}) });
const conflict = () => new PortalError(409, 'STALE_PULL', 'PR 已变化或当前不能合并，请刷新并重新检查差异与审核结果。');
function boundedDiff(text: string): DiffResponse {
  if (Buffer.byteLength(text) > MAX_FILE_BYTES || text.split('\n').length > MAX_FILE_LINES) throw new PortalError(413, 'DIFF_TOO_LARGE', '差异超过 1 MiB 或 20000 行，请在 Gitea 中查看；门户不会截断后允许确认合并。');
  return { text };
}

export class GiteaCollaboration implements Collaboration {
  constructor(private adapter: GiteaAdapter) {}
  private path(repo: Repository) { return `/api/v1/repos/${encodeURIComponent(repo.owner)}/${encodeURIComponent(repo.name)}`; }
  private async send<T>(identity: Identity, path: string, method = 'GET', data?: unknown) {
    return (await this.adapter.request<T>(path, identity, { method, ...(data === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) }) })).data;
  }
  private async checkedPull(identity: Identity, repo: Repository, raw: unknown): Promise<PullRequest> {
    const value = mapPull(raw);
    if (value.baseRepoId !== repo.id) throw new PortalError(502, 'INVALID_PULL_RESPONSE', 'PR 目标仓库身份不一致。');
    if (value.headRepoId !== repo.id) {
      const source = await this.adapter.repo(identity, value.headRepoId), target = await this.adapter.repo(identity, repo.id), latest = await this.adapter.repo(identity, value.headRepoId);
      if (!source.permissions.read || !latest.permissions.read || !target.permissions.read) throw missing();
      if (source.id !== value.headRepoId || latest.id !== source.id || source.owner !== latest.owner || source.name !== latest.name || target.id !== repo.id || target.owner !== repo.owner || target.name !== repo.name) throw conflict();
    }
    return value;
  }
  async create(identity: Identity, input: RepoInput) {
    input = creationPolicy(input);
    const name = input.name.trim(), description = input.description.trim();
    if (!name || !description) throw new PortalError(400, 'INVALID_COLLABORATION', '请填写项目名称和项目说明。');
    const license = normalizeLicense(input.license);
    if (license === null) throw new PortalError(400, 'INVALID_COLLABORATION', '所选开源许可证不受支持。');
    const college = normalizeCollege(input.college);
    if (college === null) throw new PortalError(400, 'INVALID_COLLABORATION', '所属学院无效。');
    let userTopics: string[] | undefined;
    if (input.topics !== undefined) {
      const parsed = parseUserTopicsInput(input.topics);
      if (parsed.error) throw new PortalError(400, 'INVALID_COLLABORATION', parsed.error);
      userTopics = parsed.topics;
    }
    const data = await this.send<{ id: number }>(identity, '/api/v1/user/repos', 'POST', {
      name,
      description,
      private: input.visibility === 'private',
      auto_init: true,
      default_branch: 'main',
      ...(license ? { license: giteaLicenseTemplate(license) } : {}),
    });
    const desiredTopics = mergeRepositoryTopics([], {
      ...(input.scenario !== undefined ? { scenario: input.scenario } : {}),
      ...(license ? { license } : {}),
      ...(college ? { college } : {}),
      ...(userTopics?.length ? { topics: userTopics } : {}),
    });
    if (desiredTopics.length > 0) {
      try {
        const repo = await this.adapter.repo(identity, data.id);
        await this.send(identity, this.path(repo) + '/topics', 'PUT', { topics: desiredTopics });
        const topics = await this.send<{ topics: string[] }>(identity, this.path(repo) + '/topics');
        const current = await this.adapter.repo(identity, data.id);
        const mergedTopics = Array.isArray(topics.topics) ? topics.topics : [];
        if ((input.scenario && repositoryScenario(mergedTopics) !== input.scenario) || current.visibility !== input.visibility) {
          throw new Error('Policy readback mismatch');
        }
        return {
          ...current,
          topics: mergedTopics,
          ...(repositoryCollege(mergedTopics) ? { college: repositoryCollege(mergedTopics)! } : {}),
          ...(current.license || license || repositoryLicenseFromTopics(mergedTopics)
            ? { license: current.license || license || repositoryLicenseFromTopics(mergedTopics)! }
            : {}),
        };
      } catch {
        throw new PortalError(503, 'REPOSITORY_OUTCOME_UNKNOWN', '项目可能已创建，但场景或分类设置结果待核对；请检查已有项目，不要重复创建。');
      }
    }
    return this.adapter.repo(identity, data.id);
  }
  async settings(identity: Identity, repo: Repository, input: RepoSettings) {
    const policy = await this.send<{ topics: string[] }>(identity, this.path(repo) + '/topics');
    const existingTopics = Array.isArray(policy.topics) ? policy.topics : [];
    assertRepositoryVisibility({ ...repo, topics: existingTopics }, input);
    const college = input.college !== undefined ? normalizeCollege(input.college) : undefined;
    if (college === null) throw new PortalError(400, 'INVALID_COLLABORATION', '所属学院无效。');
    let userTopics: string[] | undefined;
    if (input.topics !== undefined) {
      const parsed = parseUserTopicsInput(input.topics);
      if (parsed.error) throw new PortalError(400, 'INVALID_COLLABORATION', parsed.error);
      userTopics = parsed.topics;
    }
    await this.send(identity, this.path(repo), 'PATCH', { name: input.name, description: input.description, private: input.visibility === 'private', default_branch: input.defaultBranch });
    let nextTopics = existingTopics;
    if (college !== undefined || userTopics !== undefined) {
      const updatedTopics = mergeRepositoryTopics(existingTopics, {
        ...(college !== undefined ? { college } : {}),
        ...(userTopics !== undefined ? { topics: userTopics } : {}),
      });
      await this.send(identity, this.path(repo) + '/topics', 'PUT', { topics: updatedTopics });
      const readback = await this.send<{ topics: string[] }>(identity, this.path(repo) + '/topics');
      nextTopics = Array.isArray(readback.topics) ? readback.topics : updatedTopics;
    }
    const updated = await this.adapter.repo(identity, repo.id);
    const resolvedTopics = nextTopics.length ? nextTopics : updated.topics;
    return {
      ...updated,
      topics: resolvedTopics,
      ...(repositoryCollege(resolvedTopics) ? { college: repositoryCollege(resolvedTopics)! } : { college: undefined }),
      ...(updated.license || repositoryLicenseFromTopics(resolvedTopics)
        ? { license: updated.license || repositoryLicenseFromTopics(resolvedTopics)! }
        : {}),
    };
  }
  async members(identity: Identity, repo: Repository, page: number) {
    const data = await this.send<Array<UpUser & { permissions?: { admin?: boolean; push?: boolean } }>>(identity, `${this.path(repo)}/collaborators?page=${page}&limit=${pageSize}`);
    return pageOf(data.map(x => ({ user: user(x), owner: x.login === repo.owner, permission: (x.permissions?.admin ? 'admin' : x.permissions?.push ? 'write' : 'read') as Member['permission'] })), page);
  }
  async setMember(identity: Identity, repo: Repository, login: string, permission: Member['permission'] | null) {
    if (login.toLowerCase() === repo.owner.toLowerCase()) throw new PortalError(409, 'OWNER_IMMUTABLE', '不能修改项目所有者权限。');
    await this.send(identity, `${this.path(repo)}/collaborators/${encodeURIComponent(login)}`, permission ? 'PUT' : 'DELETE', permission ? { permission } : undefined);
  }
  async branches(identity: Identity, repo: Repository) {
    const result: string[] = [];
    for (let page = 1; page <= 100; page++) {
      const data = await this.send<Array<{ name: string }>>(identity, `${this.path(repo)}/branches?page=${page}&limit=50`);
      result.push(...data.map(x => x.name)); if (data.length < 50) return result;
    }
    throw new PortalError(422, 'TOO_MANY_BRANCHES', '分支过多，请在 Gitea 中查看。');
  }
  async list(identity: Identity, repo: Repository, kind: Kind, state: string, page: number) {
    const data = await this.send<UpPull[]>(identity, `${this.path(repo)}/${kind}?${new URLSearchParams({ state, page: String(page), limit: String(pageSize), ...(kind === 'issues' ? { type: 'issues' } : {}) })}`);
    return pageOf(await Promise.all(data.map(x => kind === 'pulls' ? this.checkedPull(identity, repo, x) : issue(x))), page);
  }
  async detail(identity: Identity, repo: Repository, kind: Kind, number: number) {
    const data = await this.send<UpPull>(identity, `${this.path(repo)}/${kind}/${number}`);
    if (kind === 'issues' && data.pull_request) throw missing();
    return kind === 'pulls' ? this.checkedPull(identity, repo, data) : issue(data);
  }
  async open(identity: Identity, repo: Repository, kind: Kind, input: { title: string; body: string; base?: string; head?: string }) {
    const data = await this.send<UpPull>(identity, `${this.path(repo)}/${kind}`, 'POST', input);
    if (kind !== 'pulls') return issue(data);
    const value = await this.checkedPull(identity, repo, data); requireSameRepoPull(value, repo.id); return value;
  }
  async openPinnedPull(identity: Identity, repo: Repository, input: { title: string; body: string; base: string; head: string; baseSha: string; headSha: string }, recheckAccess: () => Promise<void>): Promise<PullRequest> {
    const { baseSha, headSha, ...nativeInput } = input;
    const actor = { id: identity.user.id, login: identity.user.login };
    if (!repo.permissions.read) throw missing();
    if (repo.archived || repo.empty || repo.pullsEnabled === false) throw new PortalError(422, 'PINNED_PULL_UNSUPPORTED', '当前项目不支持创建 PR。');
    for (const [branch, sha] of [[input.base, baseSha], [input.head, headSha]]) {
      const current = await this.send<{ name: string; commit: { id: string } }>(identity, `${this.path(repo)}/branches/${encodeURIComponent(branch)}`);
      if (current?.name !== branch || current.commit?.id !== sha) throw conflict();
    }
    await recheckAccess();
    try {
      const pull = mapPull(await this.send<UpPull>(identity, `${this.path(repo)}/pulls`, 'POST', nativeInput));
      if (pull.baseRepoId !== repo.id || pull.headRepoId !== repo.id || pull.base !== input.base || pull.head !== input.head || pull.baseSha !== baseSha || pull.headSha !== headSha || pull.author.id !== actor.id || pull.author.login !== actor.login || pull.state !== 'open' || pull.merged) throw conflict();
      await recheckAccess();
      return pull;
    } catch {
      throw new PortalError(503, 'PULL_CREATE_OUTCOME_UNKNOWN', 'PR 可能已创建，请只读核对原仓库、分支与版本，不要重复创建。');
    }
  }
  async state(identity: Identity, repo: Repository, kind: Kind, number: number, state: string) {
    if (kind === 'pulls') requireSameRepoPull(await this.detail(identity, repo, kind, number) as PullRequest, repo.id);
    const data = await this.send<UpPull>(identity, `${this.path(repo)}/${kind}/${number}`, 'PATCH', { state });
    return kind === 'pulls' ? this.checkedPull(identity, repo, data) : issue(data);
  }
  async comments(identity: Identity, repo: Repository, number: number, page: number) {
    return pageOf((await this.send<UpComment[]>(identity, `${this.path(repo)}/issues/${number}/comments?page=${page}&limit=${pageSize}`)).map(comment), page);
  }
  async comment(identity: Identity, repo: Repository, number: number, body: string) { return comment(await this.send<UpComment>(identity, `${this.path(repo)}/issues/${number}/comments`, 'POST', { body })); }
  async diff(identity: Identity, repo: Repository, number: number, head: string, base: string) {
    const verify = async () => {
      const current = await this.detail(identity, repo, 'pulls', number) as PullRequest;
      requireSameRepoPull(current, repo.id);
      if (current.headSha !== head || current.baseSha !== base) throw conflict();
    };
    await verify();
    const { data } = await this.adapter.request<string>(`${this.path(repo)}/pulls/${number}.diff`, identity, {}, 'text');
    await verify();
    return boundedDiff(data);
  }
  async compare(identity: Identity, repo: Repository, from: string, to: string) {
    const root = this.path(repo);
    for (const sha of [from, to]) {
      const found = await this.send<{ sha: string }>(identity, `${root}/git/commits/${sha}?stat=false&verification=false&files=false`);
      if (found?.sha !== sha) throw missing();
    }
    const result = await this.adapter.request<string>(`${root}/compare/${from}..${to}?output=diff`, identity, {}, 'text');
    const contentType = result.headers.get('content-type') ?? '';
    if (result.status !== 200 || !/^text\/plain(?:;|$)/i.test(contentType) || (result.data.trim() && !result.data.startsWith('diff --git '))) {
      throw new PortalError(502, 'GITEA_COMPARISON_DIFF_UNAVAILABLE', 'Gitea 未返回可展示的提交差异。');
    }
    return boundedDiff(result.data);
  }
  async reviews(identity: Identity, repo: Repository, number: number, page: number) {
    requireSameRepoPull(await this.detail(identity, repo, 'pulls', number) as PullRequest, repo.id);
    return pageOf((await this.send<UpComment[]>(identity, `${this.path(repo)}/pulls/${number}/reviews?page=${page}&limit=${pageSize}`)).map(review), page);
  }
  async review(identity: Identity, repo: Repository, number: number, _event: ReviewEvent, _body: string, commit: string): Promise<Review> {
    const current = await this.detail(identity, repo, 'pulls', number) as PullRequest;
    requireSameRepoPull(current, repo.id);
    if (current.headSha !== commit || current.state !== 'open' || current.merged) throw conflict();
    // Native create can submit an existing PENDING review and its unseen line comments.
    // A preflight draft lookup cannot close that race; no flag may bypass this guard.
    throw new PortalError(422, 'REVIEW_DRAFT_ISOLATION_UNSUPPORTED', '原生审核创建无法隔离已有或并发草稿，门户暂不支持提交审核；可继续普通讨论，或在原生代码服务核对全部草稿后审核。');
  }
  async merge(identity: Identity, repo: Repository, number: number, method: MergeMethod, head: string) {
    const current = await this.detail(identity, repo, 'pulls', number) as PullRequest;
    requireSameRepoPull(current, repo.id);
    if (current.headSha !== head || current.state !== 'open' || current.merged || current.mergeable === false) throw conflict();
    // Gitea checks head_commit_id atomically; never force or queue a merge.
    await this.send(identity, `${this.path(repo)}/pulls/${number}/merge`, 'POST', { Do: method, head_commit_id: head, force_merge: false, merge_when_checks_succeed: false });
  }
  async commits(identity: Identity, repo: Repository, ref: string, page: number) {
    if (repo.empty) return pageOf<Commit>([], page);
    const data = await this.send<Array<{ sha: string; commit: { message: string; author: { name: string; date: string } } }>>(identity, `${this.path(repo)}/commits?${new URLSearchParams({ sha: ref, page: String(page), limit: String(pageSize) })}`);
    return pageOf(data.map(x => ({ sha: x.sha, message: x.commit.message, author: x.commit.author.name, createdAt: x.commit.author.date })), page);
  }
  async fileHistory(identity: Identity, repo: Repository, commit: string, path: string) {
    if (repo.empty) throw missing();
    const params = new URLSearchParams({ sha: commit, path, page: '1', stat: 'false', verification: 'false', files: 'false' });
    const data = await this.send<Array<{ sha: string; commit: { message: string; author: { name: string; date: string } } }>>(identity, `${this.path(repo)}/commits?${params}`);
    const invalid = () => new PortalError(502, 'INVALID_RESPONSE', '代码服务返回了无效的文件历史。');
    if (!Array.isArray(data) || data.length > 100) throw invalid();
    const seen = new Set<string>();
    const items = data.map(item => {
      const metadata = item?.commit;
      if (typeof item?.sha !== 'string' || !/^[a-f0-9]{40}$/.test(item.sha) || seen.has(item.sha) || typeof metadata?.message !== 'string' || typeof metadata.author?.name !== 'string' || typeof metadata.author.date !== 'string') throw invalid();
      seen.add(item.sha);
      return { sha: item.sha, message: metadata.message, author: metadata.author.name, createdAt: metadata.author.date };
    });
    return { commitSha: commit, path, items };
  }
}

export class DemoCollaboration implements Collaboration {
  private discussions = new Map<number, Array<{ kind: Kind; value: Discussion | PullRequest }>>();
  private notes = new Map<string, Comment[]>();
  private checks = new Map<string, Review[]>();
  private nextId = 1;
  constructor(private adapter: DemoAdapter) {}
  private key(repo: Repository, number: number) { return `${repo.id}:${number}`; }
  private page<T>(all: T[], page: number): PageResult<T> { return { items: all.slice((page - 1) * pageSize, page * pageSize), page, hasMore: all.length > page * pageSize }; }
  create(identity: Identity, input: RepoInput) { return this.adapter.createRepository(identity, input); }
  settings(identity: Identity, repo: Repository, input: RepoSettings) { return this.adapter.settings(identity, repo.id, input); }
  async members(identity: Identity, repo: Repository, page: number) { return this.page(await this.adapter.members(identity, repo.id), page); }
  setMember(identity: Identity, repo: Repository, login: string, permission: Member['permission'] | null) { return this.adapter.setMember(identity, repo.id, login, permission); }
  async branches(identity: Identity, repo: Repository) { return Object.keys(await this.adapter.branchHeads(identity, repo.id)); }
  async list(_identity: Identity, repo: Repository, kind: Kind, state: string, page: number) { return this.page((this.discussions.get(repo.id) || []).filter(x => x.kind === kind && (state === 'all' || x.value.state === state)).map(x => x.value).reverse(), page); }
  async detail(_identity: Identity, repo: Repository, kind: Kind, number: number) {
    const found = this.discussions.get(repo.id)?.find(x => x.kind === kind && x.value.number === number); if (!found) throw missing();
    return { ...found.value };
  }
  async open(identity: Identity, repo: Repository, kind: Kind, input: { title: string; body: string; base?: string; head?: string }) {
    const all = this.discussions.get(repo.id) || [], now = new Date().toISOString();
    const value: Discussion = { number: all.length + 1, title: input.title, body: input.body, state: 'open', author: { ...identity.user }, createdAt: now, updatedAt: now };
    let result: Discussion | PullRequest = value;
    if (kind === 'pulls') {
      const heads = await this.adapter.branchHeads(identity, repo.id);
      if (!heads[input.base!] || !heads[input.head!] || heads[input.base!] === heads[input.head!]) throw new PortalError(422, 'NO_DIFF', '请选择存在且具有不同提交的分支。');
      if (all.some(x => x.kind === 'pulls' && x.value.state === 'open' && (x.value as PullRequest).base === input.base && (x.value as PullRequest).head === input.head)) throw conflict();
      result = { ...value, baseRepoId: repo.id, headRepoId: repo.id, base: input.base!, head: input.head!, baseSha: heads[input.base!], headSha: heads[input.head!], merged: false, mergeable: true };
    }
    all.push({ kind, value: result }); this.discussions.set(repo.id, all); return { ...result };
  }
  async state(identity: Identity, repo: Repository, kind: Kind, number: number, state: string) {
    const value = await this.detail(identity, repo, kind, number);
    if ('merged' in value && value.merged) throw conflict();
    const found = this.discussions.get(repo.id)!.find(x => x.value.number === number)!;
    const now = new Date().toISOString();
    found.value = { ...value, state: state as Discussion['state'], updatedAt: now, ...('headSha' in value ? { closedAt: state === 'closed' ? now : undefined } : {}) }; return { ...found.value };
  }
  async comments(_identity: Identity, repo: Repository, number: number, page: number) { return this.page(this.notes.get(this.key(repo, number)) || [], page); }
  async comment(identity: Identity, repo: Repository, number: number, body: string) {
    const key = this.key(repo, number), all = this.notes.get(key) || [], value = { id: this.nextId++, body, author: { ...identity.user }, createdAt: new Date().toISOString() };
    all.push(value); this.notes.set(key, all); return value;
  }
  async diff(identity: Identity, repo: Repository, number: number, head: string, base: string) {
    const pr = await this.detail(identity, repo, 'pulls', number) as PullRequest;
    if (pr.headSha !== head || pr.baseSha !== base) throw conflict();
    return this.compare(identity, repo, base, head);
  }
  async compare(identity: Identity, repo: Repository, from: string, to: string) {
    const a = await this.adapter.snapshot(identity, repo.id, from), b = await this.adapter.snapshot(identity, repo.id, to);
    const known = (snapshot: typeof a) => new Set(snapshot.entries.filter(entry => entry.type === 'file').map(entry => entry.path));
    const left = known(a), right = known(b), paths = new Set([...left, ...right]);
    const lines: string[] = [];
    for (const path of paths) {
      const before = left.has(path) ? (await a.readFile(path)).content : '';
      const after = right.has(path) ? (await b.readFile(path)).content : '';
      if (before === after) continue;
      const fromPath = left.has(path) ? 'a/' + path : '/dev/null', toPath = right.has(path) ? 'b/' + path : '/dev/null';
      lines.push(`diff --git a/${path} b/${path}`);
      if (before === null || after === null) { lines.push(`Binary files ${fromPath} and ${toPath} differ`); continue; }
      const oldLines = before ? before.replace(/\n$/, '').split('\n') : [], newLines = after ? after.replace(/\n$/, '').split('\n') : [];
      lines.push(`--- ${fromPath}`, `+++ ${toPath}`, `@@ -${oldLines.length ? 1 : 0},${oldLines.length} +${newLines.length ? 1 : 0},${newLines.length} @@`, ...oldLines.map(x => '-' + x), ...newLines.map(x => '+' + x));
    }
    return boundedDiff(lines.join('\n'));
  }
  async reviews(_identity: Identity, repo: Repository, number: number, page: number) { return this.page(this.checks.get(this.key(repo, number)) || [], page); }
  async review(identity: Identity, repo: Repository, number: number, event: ReviewEvent, body: string, commit: string) {
    const pr = await this.detail(identity, repo, 'pulls', number) as PullRequest;
    if (pr.headSha !== commit || pr.state !== 'open' || pr.merged) throw conflict();
    if (pr.author.id === identity.user.id && event !== 'COMMENT') throw new PortalError(422, 'SELF_REVIEW', '不能批准或请求修改自己的 PR。');
    const key = this.key(repo, number), all = this.checks.get(key) || [];
    const value: Review = { id: this.nextId++, body, author: { ...identity.user }, createdAt: new Date().toISOString(), state: event, commitSha: commit };
    all.push(value); this.checks.set(key, all); return value;
  }
  async merge(identity: Identity, repo: Repository, number: number, _method: MergeMethod, head: string) {
    const pr = await this.detail(identity, repo, 'pulls', number) as PullRequest;
    const heads = await this.adapter.branchHeads(identity, repo.id);
    if (pr.headSha !== validCommit(head) || heads[pr.head] !== head || heads[pr.base] !== pr.baseSha || pr.state !== 'open' || pr.merged) throw conflict();
    await this.adapter.mergeBranch(identity, repo.id, pr.base, pr.head);
    const now = new Date().toISOString();
    this.discussions.get(repo.id)!.find(x => x.value.number === number)!.value = { ...pr, merged: true, state: 'closed', updatedAt: now, closedAt: now, mergedAt: now, mergedBy: identity.user };
  }
  async commits(identity: Identity, repo: Repository, ref: string, page: number) {
    const heads = await this.adapter.branchHeads(identity, repo.id), commit = heads[ref] || ref;
    await this.adapter.snapshot(identity, repo.id, commit);
    const documentHistory = this.adapter.documentHistory(identity, repo.id, commit);
    if (documentHistory) return this.page(documentHistory, page);
    const initial = heads.main, shas = commit === initial ? [commit] : [commit, initial];
    return this.page(shas.map((sha, index) => ({ sha, message: index === 0 && ref === 'develop' ? '更新开发分支说明（演示）' : '项目示例提交', author: repo.owner, createdAt: repo.updatedAt })), page);
  }
}
