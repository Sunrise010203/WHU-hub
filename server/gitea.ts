import type { Repository, RepositoryBrowseResponse, TreeResponse, User } from '../shared/contracts';
import { canonicalLanguage, repositoryCollege, repositoryLicenseFromTopics, visibleTopics } from '../shared/repository-catalog';
import { fileResponse, MAX_FILE_BYTES, missing, PortalError, validCommit, validPath, validRef, type Identity, type ListOptions, type RepositoryAdapter } from './domain';
import { BINARY_CHANGE_BODY_LIMIT } from '../shared/version-lifecycle';

export const OAUTH_SCOPES = ['write:user', 'write:repository', 'write:issue', 'read:organization'] as const;
export const OAUTH_SCOPE_STRING = OAUTH_SCOPES.join(' ');
export function validateScopes(scope: unknown, expected: readonly string[] = OAUTH_SCOPES): void {
  const values = typeof scope === 'string' ? scope.trim().split(/\s+/) : [];
  if (values.length !== expected.length || new Set(values).size !== expected.length || values.some(s => !expected.includes(s))) {
    throw new PortalError(502, 'UNSAFE_OAUTH_SCOPE', 'Gitea 未确认所需的协作授权范围，登录已停止。请重新授权并检查 OAuth 配置。');
  }
}
export interface GiteaConfig { giteaUrl: string; clientId: string; clientSecret: string; portalOrigin: string }
type GiteaRepo = { id: number; owner: { id?: number; login: string; type?: string }; name: string; description?: string; private: boolean; language?: string; license?: string; licenses?: string[]; created_at?: string; updated_at?: string; stars_count?: number; default_branch: string; topics?: string[]; empty?: boolean; fork?: boolean; parent?: { id: number }; archived?: boolean; has_issues?: boolean; has_projects?: boolean; has_pull_requests?: boolean; has_releases?: boolean; has_wiki?: boolean; external_wiki?: unknown; permissions?: { pull?: boolean; push?: boolean; admin?: boolean } };
interface GiteaContent { name: string; path: string; type: string; size: number; sha: string }
const encodePath = (value: string) => value.split('/').map(encodeURIComponent).join('/');
async function mapBounded<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  if (!items.length) return [];
  const results = new Array<R>(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const index = next++;
      results[index] = await fn(items[index]);
    }
  }));
  return results;
}
export class GiteaAdapter implements RepositoryAdapter {
  constructor(readonly config: GiteaConfig, private fetcher: typeof fetch = fetch) {}
  private repositoryUnavailable: (id: number) => boolean = () => false;
  setRepositoryUnavailable(check: (id: number) => boolean) { this.repositoryUnavailable = check; }
  private governanceUnavailable: (id: number, identity: Identity) => boolean = () => false;
  setGovernanceUnavailable(check: (id: number, identity: Identity) => boolean) { this.governanceUnavailable = check; }
  private address(path: string) { return `${this.config.giteaUrl}${path}`; }
  async request<T>(path: string, identity?: Identity, init: RequestInit = {}, format: 'json' | 'text' | 'bytes' = 'json'): Promise<{ data: T; headers: Headers; status: number }> {
    return this.requestUpstream<T>(path, identity, init, format);
  }
  async readPublicationPolicy(identity: Identity, requireRevisions = false, requirePrivateFork = false) {
    const { headers } = await this.requestUpstream('/api/v1/version', identity, {}, 'json', false, 16 * 1024, 2500);
    if (requireRevisions && headers.get('x-whu-publication-revisions') !== 'owner-code-v1') return null;
    if (requirePrivateFork && headers.get('x-whu-publication-fork') !== 'private-snapshot-v1') return null;
    return headers.get('x-whu-publication-policy');
  }
  async openRepositoryZip(identity: Identity, repo: Pick<Repository, 'owner' | 'name'>, commit: string, signal: AbortSignal) {
    if (!identity.accessToken) throw new PortalError(401, 'LOGIN_REQUIRED', '请先登录，再下载仓库 ZIP。');
    if ([repo.owner, repo.name].some(part => !part || part === '.' || part === '..')) throw missing();
    const path = `/api/v1/repos/${encodeURIComponent(repo.owner)}/${encodeURIComponent(repo.name)}/archive/${validCommit(commit)}.zip`;
    try {
      const response = await this.fetcher(this.address(path), {
        headers: { Authorization: `Bearer ${identity.accessToken}`, Accept: 'application/zip, application/octet-stream', 'Accept-Encoding': 'identity' },
        redirect: 'manual', signal,
      });
      if (response.status === 200) return response;
      await response.body?.cancel().catch(() => {});
      if (response.status === 401) throw new PortalError(401, 'SESSION_EXPIRED', '登录已失效，请重新登录。');
      if ([403, 404].includes(response.status)) throw missing();
      if (response.status === 429) throw new PortalError(503, 'UPSTREAM_BUSY', '代码服务暂时繁忙，请稍后重试。');
      throw new PortalError(502, 'ZIP_UNAVAILABLE', '代码服务未返回完整的仓库 ZIP。');
    } catch (error) {
      if (error instanceof PortalError) throw error;
      throw new PortalError(502, 'ZIP_UNAVAILABLE', '无法读取代码服务的仓库 ZIP，请稍后重试。');
    }
  }
  async readCodeSearchSnapshot(identity: Identity, repo: Pick<Repository, 'owner' | 'name'>, commit: string) {
    if (!/^[a-f0-9]{40}$/.test(commit)) throw new Error('Invalid fixed code search snapshot');
    const path = `/api/v1/repos/${encodeURIComponent(repo.owner)}/${encodeURIComponent(repo.name)}/git/search-snapshot/${commit}`;
    return this.requestUpstream<Uint8Array>(path, identity, {}, 'bytes', false, 16 * 1024 * 1024, 14_000);
  }
  async writeBinaryContents(identity: Identity, repo: Pick<Repository, 'owner' | 'name'>, body: string) {
    const path = `/api/v1/repos/${encodeURIComponent(repo.owner)}/${encodeURIComponent(repo.name)}/contents`;
    const { data } = await this.requestUpstream<{ commit: { sha: string } }>(path, identity,
      { method: 'POST', headers: { 'Content-Type': 'application/json' }, body }, 'json', false, BINARY_CHANGE_BODY_LIMIT, 120_000);
    return data;
  }
  // This fixed GET can return a raw404 candidate;403 and all ordinary requests still fail closed.
  async readRepositoryWatch(identity: Identity, repo: Pick<Repository, 'owner' | 'name'>) {
    return this.requestUpstream<unknown>(`/api/v1/repos/${encodeURIComponent(repo.owner)}/${encodeURIComponent(repo.name)}/subscription`, identity, {}, 'json', true);
  }
  // Fixed authenticated relationship GETs only: actual404 means absent;403 still fails closed.
  async readRepositoryStar(identity: Identity, repo: Pick<Repository, 'owner' | 'name'>) {
    return this.requestUpstream<unknown>(`/api/v1/user/starred/${encodeURIComponent(repo.owner)}/${encodeURIComponent(repo.name)}`, identity, {}, 'json', true);
  }
  async readUserFollowing(identity: Identity, login: string) {
    return this.requestUpstream<unknown>(`/api/v1/user/following/${encodeURIComponent(login)}`, identity, {}, 'json', true);
  }
  // Only this fixed profile GET preserves actual404;403 still fails closed.
  async readSocialListProfile(identity: Identity, login: string) {
    if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,99}$/.test(login)) throw new Error('Invalid social login');
    return this.requestUpstream<unknown>(`/api/v1/users/${encodeURIComponent(login)}`, identity, {}, 'json', true);
  }
  // Narrow authenticated GETs only. A raw404 index is unavailable, never proof of an empty Wiki.
  async readRepositoryWikiIndex(identity: Identity, repo: Pick<Repository, 'owner' | 'name'>, page: number, format: 'json' | 'bytes' = 'json') {
    if (!Number.isSafeInteger(page) || page < 1 || page > 6) throw new Error('Invalid Wiki page');
    return this.requestUpstream<unknown>(`/api/v1/repos/${encodeURIComponent(repo.owner)}/${encodeURIComponent(repo.name)}/wiki/pages?page=${page}&limit=50`, identity, {}, format, true);
  }
  async readRepositoryWikiPage(identity: Identity, repo: Pick<Repository, 'owner' | 'name'>, name: string, unicodeName = false) {
    if (unicodeName ? Buffer.byteLength(name) > 200 || Buffer.from(name).toString('utf8') !== name || name.normalize('NFC') !== name || !/^[\p{L}\p{N}][\p{L}\p{M}\p{N}._-]*$/u.test(name) : !/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,199}$/.test(name)) throw new Error('Invalid Wiki name');
    return this.requestUpstream<unknown>(`/api/v1/repos/${encodeURIComponent(repo.owner)}/${encodeURIComponent(repo.name)}/wiki/page/${encodeURIComponent(name)}`, identity, {}, unicodeName ? 'bytes' : 'json', true);
  }
  // Release deletion verification must distinguish actual404 from hidden403.
  // Keep this exception fixed to an authenticated GET, never arbitrary paths or writes.
  async readReleaseAfterDelete(identity: Identity, repo: Pick<Repository, 'owner' | 'name'>, id: number) {
    if (!Number.isSafeInteger(id) || id <= 0) throw new Error('Invalid Release ID');
    return this.requestUpstream<unknown>(`/api/v1/repos/${encodeURIComponent(repo.owner)}/${encodeURIComponent(repo.name)}/releases/${id}`, identity, {}, 'json', true);
  }
  // Only this fixed milestone GET preserves actual404; hidden403 is not proof of deletion.
  async readMilestoneAfterDelete(identity: Identity, repo: Pick<Repository, 'owner' | 'name'>, id: number) {
    if (!Number.isSafeInteger(id) || id <= 0) throw new Error('Invalid milestone ID');
    return this.requestUpstream<unknown>(`/api/v1/repos/${encodeURIComponent(repo.owner)}/${encodeURIComponent(repo.name)}/milestones/${id}`, identity, {}, 'json', true);
  }
  // Only actual404 from this fixed authenticated GET can prove a deleted label absent.
  async readLabelAfterDelete(identity: Identity, repo: Pick<Repository, 'owner' | 'name'>, id: number) {
    if (!Number.isSafeInteger(id) || id < 1) throw new Error('Invalid label ID');
    return this.requestUpstream<unknown>(`/api/v1/repos/${encodeURIComponent(repo.owner)}/${encodeURIComponent(repo.name)}/labels/${id}`, identity, {}, 'bytes', true);
  }
  // Only actual404 from this fixed organization-scoped GET proves absence.
  async readOrganizationLabelAfterDelete(identity: Identity, login: string, id: number) {
    if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,99}$/.test(login) || !Number.isSafeInteger(id) || id < 1) throw new Error('Invalid organization label identity');
    return this.requestUpstream<Buffer>(`/api/v1/orgs/${encodeURIComponent(login)}/labels/${id}`, identity, {}, 'bytes', true);
  }
  private async requestUpstream<T>(path: string, identity?: Identity, init: RequestInit = {}, format: 'json' | 'text' | 'bytes' = 'json', watchMissing = false, maxBytes = 4 * MAX_FILE_BYTES, timeout = 10_000): Promise<{ data: T; headers: Headers; status: number }> {
    try {
      const headers = new Headers(init.headers);
      headers.set('Accept', format === 'json' ? 'application/json' : format === 'text' ? 'text/plain' : 'application/octet-stream');
      if (identity?.accessToken) headers.set('Authorization', `Bearer ${identity.accessToken}`);
      const response = await this.fetcher(this.address(path), { ...init, headers, redirect: 'manual', signal: AbortSignal.timeout(timeout) });
      // Rejected bodies are never read; release them without masking the original status.
      if (!response.ok && !(watchMissing && response.status === 404)) await response.body?.cancel().catch(() => {});
      if (response.status >= 300 && response.status < 400) throw new PortalError(502, 'UPSTREAM_REDIRECT', '代码服务返回了意外跳转，请检查服务地址。');
      if (response.status === 401) throw new PortalError(401, 'SESSION_EXPIRED', '登录已失效，请重新登录。');
      if (response.status === 403 || (response.status === 404 && !watchMissing)) throw missing();
      if (response.status === 429) throw new PortalError(503, 'UPSTREAM_BUSY', '代码服务暂时繁忙，请稍后重试。');
      if ([405, 409].includes(response.status)) throw new PortalError(409, 'COLLABORATION_CONFLICT', '当前状态不允许此操作，可能存在冲突、检查未通过或分支保护。请刷新后检查。', response.status);
      if ([400, 422].includes(response.status)) throw new PortalError(422, 'UPSTREAM_VALIDATION', '代码服务拒绝了此操作，请检查名称、分支、成员或当前状态。');
      if (!response.ok && !(watchMissing && response.status === 404)) throw new PortalError(502, 'UPSTREAM_ERROR', '代码服务暂时无法完成请求，请稍后重试。', response.status);
      // Bound the decoded body as well as the advertised size. No arbitrary URLs or redirects are followed.
      if (Number(response.headers.get('content-length')) > maxBytes) { await response.body?.cancel(); throw new PortalError(413, 'RESPONSE_TOO_LARGE', '返回内容过大，请在代码服务中查看。'); }
      const reader = response.body?.getReader();
      let size = 0; const chunks: Uint8Array[] = [];
      if (reader) {
        while (true) {
          const chunk = await reader.read(); if (chunk.done) break;
          size += chunk.value.byteLength;
          if (size > maxBytes) { await reader.cancel(); throw new PortalError(413, 'RESPONSE_TOO_LARGE', '返回内容过大，请在代码服务中查看。'); }
          chunks.push(chunk.value);
        }
      }
      const bytes = Buffer.concat(chunks), body = bytes.toString('utf8');
      return { data: (format === 'bytes' ? bytes : format === 'text' ? body : body ? JSON.parse(body) : null) as T, headers: response.headers, status: response.status };
    } catch (error) {
      if (error instanceof PortalError) throw error;
      throw new PortalError(502, 'UPSTREAM_UNAVAILABLE', '暂时无法连接代码服务，请稍后重试。');
    }
  }
  async exchange(code: string, verifier: string, expected: readonly string[] = OAUTH_SCOPES): Promise<Identity> {
    // REQUIRE_SIGNIN_VIEW intentionally blocks anonymous API requests, including
    // /api/v1/version. Validate the returned grant, not an anonymous version probe.
    const body = new URLSearchParams({ grant_type: 'authorization_code', code, code_verifier: verifier, client_id: this.config.clientId, client_secret: this.config.clientSecret, redirect_uri: `${this.config.portalOrigin}/auth/callback` });
    const { data: token } = await this.request<{ access_token: string; expires_in: number; token_type: string; scope?: string }>('/login/oauth/access_token', undefined, { method: 'POST', body, headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
    if (!token.access_token || token.token_type?.toLowerCase() !== 'bearer' || !Number.isFinite(token.expires_in) || token.expires_in <= 0) throw new PortalError(502, 'INVALID_OAUTH_TOKEN', '代码服务返回了无效的登录凭据。');
    if (token.scope !== undefined) validateScopes(token.scope, expected);
    else {
      // Some versions omit scope in token response; introspection must affirm the actual scope.
      const credentials = Buffer.from(`${this.config.clientId}:${this.config.clientSecret}`).toString('base64');
      const { data } = await this.request<{ active: boolean; scope?: string }>('/login/oauth/introspect', undefined, { method: 'POST', headers: { Authorization: `Basic ${credentials}`, 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ token: token.access_token, token_type_hint: 'access_token' }) });
      if (data.active !== true) throw new PortalError(401, 'SESSION_EXPIRED', '授权已失效，请重新登录。');
      validateScopes(data.scope, expected);
    }
    const identity: Identity = { user: { id: 0, login: '', name: '' }, accessToken: token.access_token, tokenExpiresAt: Date.now() + token.expires_in * 1000, oauthScopes: [...expected] };
    identity.user = await this.currentUser(identity);
    return identity;
  }
  async currentUser(identity: Identity): Promise<User> {
    if (!identity.accessToken || (identity.tokenExpiresAt && identity.tokenExpiresAt <= Date.now())) throw new PortalError(401, 'SESSION_EXPIRED', '登录已失效，请重新登录。');
    let data: { id: number; login: string; full_name?: string; active?: boolean; prohibit_login?: boolean; is_admin?: boolean };
    try { ({ data } = await this.request<typeof data>('/api/v1/user', identity)); }
    catch (error) { if (error instanceof PortalError && error.status === 404) throw new PortalError(401, 'ACCOUNT_DISABLED', '账号或授权已失效，请重新登录或联系管理员。'); throw error; }
    if (!data.id || !data.login || data.active === false || data.prohibit_login === true) throw new PortalError(401, 'ACCOUNT_DISABLED', '账号无法使用，请联系管理员。');
    return { id: data.id, login: data.login, name: data.full_name || data.login, ...(data.is_admin === true && { isAdmin: true as const }) };
  }
  private mapRepo(data: GiteaRepo): Repository {
    if (!data || !data.owner || typeof data.owner.login !== 'string' || !data.owner.login || Buffer.from(data.owner.login).toString('utf8') !== data.owner.login || typeof data.name !== 'string' || !data.name || Buffer.from(data.name).toString('utf8') !== data.name) throw new PortalError(502, 'INVALID_RESPONSE', '代码服务返回了无效的项目名称或所有者。');
    if (typeof data.private !== 'boolean') throw new PortalError(502, 'INVALID_RESPONSE', '代码服务返回了无效的项目可见性。');
    const topics = Array.isArray(data.topics) ? data.topics.filter((t): t is string => typeof t === 'string') : [];
    const college = repositoryCollege(topics) ?? undefined;
    const rawLicense = (Array.isArray(data.licenses) && typeof data.licenses[0] === 'string' && data.licenses[0].trim())
      || (typeof data.license === 'string' && data.license.trim())
      || repositoryLicenseFromTopics(topics)
      || undefined;
    const language = data.empty === true ? '' : canonicalLanguage(data.language);
    return {
      id: data.id, owner: data.owner.login, name: data.name, description: data.description || '',
      visibility: data.private ? 'private' : 'campus', language, updatedAt: data.updated_at || '',
      stars: data.stars_count || 0, defaultBranch: data.default_branch || 'main',
      htmlUrl: `${this.config.giteaUrl}/${encodeURIComponent(data.owner.login)}/${encodeURIComponent(data.name)}`,
      topics,
      ...(rawLicense ? { license: rawLicense } : {}),
      ...(college ? { college } : {}),
      permissions: { read: true, write: data.permissions?.push === true, admin: data.permissions?.admin === true },
    };
  }
  async repo(identity: Identity, id: number): Promise<Repository> {
    if (this.repositoryUnavailable(id) || this.governanceUnavailable(id, identity)) throw missing();
    // Revalidate authorization on every request; no application-level permission cache.
    const { data } = await this.request<GiteaRepo>(`/api/v1/repositories/${id}`, identity);
    if (this.repositoryUnavailable(id) || this.governanceUnavailable(id, identity)) throw missing();
    if (data?.id !== id) throw new PortalError(502, 'INVALID_RESPONSE', '无法核验代码服务返回的项目身份。');
    if (data.permissions?.pull === false) throw missing();
    return { ...this.mapRepo(data), createdAt: data.created_at, empty: data.empty === true, ownerId: data.owner.id, ownerType: data.owner.type === 'User' ? 'individual' : data.owner.type === 'Organization' ? 'organization' : undefined, fork: data.fork, parentId: data.parent?.id, archived: data.archived, projectsEnabled: data.has_projects, pullsEnabled: data.has_pull_requests, releasesEnabled: data.has_releases, ...(typeof data.has_issues === 'boolean' ? { issuesEnabled: data.has_issues } : {}), ...(typeof data.has_wiki === 'boolean' ? { wikiEnabled: data.has_wiki, externalWiki: data.external_wiki !== undefined && data.external_wiki !== null } : {}) };
  }
  private async readRepoLanguages(identity: Identity, repo: Pick<Repository, 'owner' | 'name'>): Promise<string> {
    try {
      const { status, data } = await this.requestUpstream<Record<string, unknown>>(`/api/v1/repos/${encodeURIComponent(repo.owner)}/${encodeURIComponent(repo.name)}/languages`, identity, {}, 'json', true);
      if (status !== 200 || !data || typeof data !== 'object' || Array.isArray(data)) return '';
      const entries = Object.entries(data)
        .filter((pair): pair is [string, number] => typeof pair[1] === 'number' && Number.isFinite(pair[1]) && pair[1] > 0)
        .map(([name, bytes]) => [canonicalLanguage(name), bytes] as const)
        .filter(([name]) => Boolean(name));
      if (!entries.length) return '';
      entries.sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'en'));
      return entries[0][0];
    } catch (error) {
      if (error instanceof PortalError && error.status === 401) throw error;
      return '';
    }
  }
  private async readRepoTopics(identity: Identity, repo: Pick<Repository, 'owner' | 'name'>): Promise<string[] | null> {
    try {
      const { status, data } = await this.requestUpstream<{ topics?: unknown } | string[]>(`/api/v1/repos/${encodeURIComponent(repo.owner)}/${encodeURIComponent(repo.name)}/topics`, identity, {}, 'json', true);
      if (status !== 200 || !data) return null;
      const list = Array.isArray(data) ? data : (data as { topics?: unknown }).topics;
      if (!Array.isArray(list)) return null;
      return list.filter((item): item is string => typeof item === 'string');
    } catch (error) {
      if (error instanceof PortalError && error.status === 401) throw error;
      return null;
    }
  }
  async enrichRepository(identity: Identity, repo: Repository, needs: { language?: boolean; topics?: boolean }): Promise<Repository> {
    const needLang = Boolean(needs.language && !repo.empty && !repo.language);
    const needTopics = Boolean(needs.topics && repo.topics.length === 0);
    if (!needLang && !needTopics) return repo;
    const [lang, topics] = await Promise.all([
      needLang ? this.readRepoLanguages(identity, repo) : Promise.resolve(''),
      needTopics ? this.readRepoTopics(identity, repo) : Promise.resolve(null),
    ]);
    const resolvedTopics = topics ?? repo.topics;
    const college = repositoryCollege(resolvedTopics) ?? repo.college;
    const license = repo.license || repositoryLicenseFromTopics(resolvedTopics) || undefined;
    return {
      ...repo,
      language: repo.empty ? '' : (repo.language || lang),
      topics: resolvedTopics,
      ...(college ? { college } : {}),
      ...(license ? { license } : {}),
    };
  }
  async repoWithMetadata(identity: Identity, id: number): Promise<Repository> {
    const repo = await this.repo(identity, id);
    return this.enrichRepository(identity, repo, { language: true, topics: true });
  }
  async list(identity: Identity, options: ListOptions) {
    const sort = options.sort || 'updated';
    const hasMetaFilter = Boolean(options.language || options.topic || options.college);
    const buildQuery = (page: number, limit: number) => {
      const query = new URLSearchParams({ q: options.query, includeDesc: 'true', page: String(page), limit: String(limit), sort, order: sort === 'alpha' ? 'asc' : 'desc' });
      if (options.scope === 'campus') { query.set('private', 'false'); query.set('is_private', 'false'); }
      else if (options.filter !== 'starred') { query.set('uid', String(identity.user.id)); query.set('exclusive', 'false'); }
      if (options.filter === 'owned') { query.set('uid', String(identity.user.id)); query.set('exclusive', 'true'); }
      if (options.filter === 'starred') query.set('starredBy', String(identity.user.id));
      return query;
    };
    const authorize = async (itemId: number): Promise<Repository | null> => {
      try {
        const repo = await this.repo(identity, itemId);
        if (options.scope === 'campus' && repo.visibility !== 'campus') return null;
        if (options.filter === 'owned' && (repo.ownerId !== undefined ? repo.ownerId !== identity.user.id : repo.owner !== identity.user.login)) return null;
        return repo;
      } catch (error) {
        if (error instanceof PortalError && error.status === 404) return null;
        throw error;
      }
    };
    if (!hasMetaFilter) {
      const { data, headers } = await this.request<{ data: GiteaRepo[]; ok?: boolean }>(`/api/v1/repos/search?${buildQuery(options.page, options.limit)}`, identity);
      if (!Array.isArray(data.data)) throw new PortalError(502, 'INVALID_RESPONSE', '代码服务返回了无效的项目列表。');
      // Do not trust a list response as authorization for future repository/file requests.
      const checked = await mapBounded(data.data, 6, item => authorize(item.id));
      const authorized = checked.filter((repo): repo is Repository => repo !== null);
      const items = options.skipMetadataEnrichment ? authorized : await mapBounded(authorized, 6, repo => this.enrichRepository(identity, repo, { language: true, topics: true }));
      const count = Number(headers.get('x-total-count'));
      return { items, total: Number.isFinite(count) && headers.has('x-total-count') ? count : (options.page - 1) * options.limit + items.length, page: options.page, pageSize: options.limit };
    }
    const scanLimit = 50, maxPages = 10;
    const seenIds = new Set<number>();
    const rawItems: GiteaRepo[] = [];
    for (let page = 1; page <= maxPages; page++) {
      const { data, headers } = await this.request<{ data: GiteaRepo[]; ok?: boolean }>(`/api/v1/repos/search?${buildQuery(page, scanLimit)}`, identity);
      if (!Array.isArray(data.data)) throw new PortalError(502, 'INVALID_RESPONSE', '代码服务返回了无效的项目列表。');
      let repeated = false;
      for (const item of data.data) {
        if (seenIds.has(item.id)) { repeated = true; continue; }
        seenIds.add(item.id);
        rawItems.push(item);
      }
      const totalHeader = headers.get('x-total-count');
      if (repeated || data.data.length < scanLimit || (totalHeader !== null && /^\d+$/.test(totalHeader) && page * scanLimit >= Number(totalHeader))) break;
    }
    const authorized = (await mapBounded(rawItems, 6, item => authorize(item.id))).filter((repo): repo is Repository => repo !== null);
    const enriched = await mapBounded(authorized, 6, repo => this.enrichRepository(identity, repo, {
      language: Boolean(options.language || !repo.language),
      topics: Boolean(options.college || options.topic || repo.topics.length === 0),
    }));
    const targetLang = options.language ? (canonicalLanguage(options.language) || options.language.trim()).toLowerCase() : '';
    const targetTopic = options.topic ? options.topic.trim().toLocaleLowerCase() : '';
    const matched = enriched.filter(repo => {
      if (targetLang && (canonicalLanguage(repo.language) || repo.language).toLowerCase() !== targetLang) return false;
      if (options.college && repositoryCollege(repo.topics) !== options.college) return false;
      if (targetTopic && !visibleTopics(repo.topics).some(t => t.toLocaleLowerCase() === targetTopic)) return false;
      return true;
    });
    matched.sort((a, b) => sort === 'stars' ? b.stars - a.stars || a.id - b.id
      : sort === 'alpha' ? a.name.localeCompare(b.name, 'en')
        : sort === 'created' ? (Date.parse(b.createdAt || '') || 0) - (Date.parse(a.createdAt || '') || 0)
          : Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
    const items = matched.slice((options.page - 1) * options.limit, options.page * options.limit);
    return { items, total: matched.length, page: options.page, pageSize: options.limit };
  }
  private repoPath(repo: Repository) { return `/api/v1/repos/${encodeURIComponent(repo.owner)}/${encodeURIComponent(repo.name)}`; }
  private async listBranches(identity: Identity, repo: Repository, signal?: AbortSignal) {
    const result: Array<{ name: string; commit?: { id: string } }> = [];
    for (let page = 1; page <= 100; page++) {
      if (signal?.aborted) throw new PortalError(504, 'AI_CONTEXT_TIMEOUT', '项目检索超时，请缩小问题后重试。');
      const { data, headers } = await this.request<typeof result>(`${this.repoPath(repo)}/branches?page=${page}&limit=50`, identity);
      if (!Array.isArray(data) || data.length > 50 || data.some(item => typeof item?.name !== 'string')) throw new PortalError(502, 'INVALID_RESPONSE', '代码服务返回了无效的版本列表。');
      result.push(...data);
      if (data.length === 0 || !headers.get('link')?.includes('rel="next"')) return result;
    }
    throw new PortalError(422, 'TOO_MANY_BRANCHES', '分支数量过多，请在代码服务中查看。');
  }
  async branchHeads(identity: Identity, id: number, signal?: AbortSignal) {
    const repo = await this.repo(identity, id);
    const branches = await this.listBranches(identity, repo, signal);
    try {
      const heads = Object.fromEntries(branches.map(({ name, commit }) => [validRef(name), validCommit(commit?.id)]));
      if (Object.keys(heads).length !== branches.length) throw new Error('Duplicate branch');
      return heads;
    } catch { throw new PortalError(502, 'INVALID_RESPONSE', '代码服务返回了无效的分支版本。'); }
  }
  private async contents(identity: Identity, repo: Repository, commit: string, path: string) {
    const { data } = await this.request<GiteaContent[] | GiteaContent>(`${this.repoPath(repo)}/contents${path ? '/' + encodePath(path) : ''}?ref=${commit}`, identity);
    if (!Array.isArray(data)) throw missing();
    if (data.length > 5000) throw new PortalError(413, 'DIRECTORY_TOO_LARGE', '目录过大，请在代码服务中查看。');
    return data;
  }
  private async resolveTreeCommit(identity: Identity, repo: Repository, ref: string) {
    if (repo.empty) throw new PortalError(409, 'EMPTY_REPOSITORY', '项目还没有代码，请先在协作空间创建或上传文件。');
    if (/^[a-f0-9]{40}$/i.test(ref)) {
      const { data } = await this.request<{ sha: string }>(`${this.repoPath(repo)}/git/commits/${ref}`, identity);
      return validCommit(data.sha);
    }
    const { data } = await this.request<{ commit: { id: string } }>(`${this.repoPath(repo)}/branches/${encodeURIComponent(ref)}`, identity);
    return validCommit(data.commit?.id);
  }
  private treeEntries(contents: GiteaContent[]): TreeResponse['entries'] {
    return contents.map((entry): TreeResponse['entries'][number] => ({
      name: entry.name, path: entry.path,
      type: entry.type === 'dir' || entry.type === 'symlink' || entry.type === 'submodule' ? entry.type : 'file',
      size: entry.size || 0,
    })).sort((a, b) => Number(b.type === 'dir') - Number(a.type === 'dir') || a.name.localeCompare(b.name));
  }
  async tree(identity: Identity, id: number, ref: string, path: string): Promise<TreeResponse> {
    const repo = await this.repo(identity, id);
    const commitSha = await this.resolveTreeCommit(identity, repo, ref);
    const [contents, branches] = await Promise.all([this.contents(identity, repo, commitSha, path), this.listBranches(identity, repo)]);
    return { commitSha, ref, path, entries: this.treeEntries(contents), branches: branches.map(branch => branch.name) };
  }
  async browse(identity: Identity, id: number, ref: string | undefined, previewPath: string, readme: boolean): Promise<RepositoryBrowseResponse> {
    const repo = await this.repo(identity, id);
    const requestedRef = ref ?? validRef(repo.defaultBranch);
    const fixed = this.resolveTreeCommit(identity, repo, requestedRef);
    const contents = fixed.then(commit => this.contents(identity, repo, commit, ''));
    const preview = async () => {
      const commit = await fixed;
      const parent = previewPath.slice(0, Math.max(0, previewPath.lastIndexOf('/')));
      const entries = parent ? await this.contents(identity, repo, commit, parent) : await contents;
      const entry = entries.find(candidate => candidate.type === 'file' && (previewPath
        ? candidate.path === previewPath
        : candidate.name.toLowerCase() === 'readme.md'));
      if (entry) return this.readFileEntry(identity, repo, commit, entry);
    };
    const [commitSha, root, branches, initialFile] = await Promise.all([
      fixed, contents, repo.empty ? [] : this.listBranches(identity, repo),
      previewPath || readme ? preview().catch(error => {
        if (error instanceof PortalError && error.status === 401) throw error;
        // Keep the directory available when a preview fails. The regular file read reports its own error.
        return undefined;
      }) : undefined,
    ]);
    return { commitSha, ref: requestedRef, path: '', entries: this.treeEntries(root), branches: branches.map(branch => branch.name), ...(initialFile && { initialFile }) };
  }
  async file(identity: Identity, id: number, commit: string, path: string) {
    const repo = await this.repo(identity, id);
    // Validate it is a commit in this repository before resolving its tree.
    await this.request(`${this.repoPath(repo)}/git/commits/${commit}`, identity);
    const parent = path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '';
    const entries = await this.contents(identity, repo, commit, parent);
    const entry = entries.find(candidate => candidate.path === path);
    if (!entry || entry.type !== 'file') throw missing();
    return this.readFileEntry(identity, repo, commit, entry);
  }
  private async readFileEntry(identity: Identity, repo: Repository, commit: string, entry: GiteaContent) {
    const { path } = entry;
    const downloadUrl = `${repo.htmlUrl}/raw/commit/${commit}/${encodePath(path)}`;
    if (entry.size > MAX_FILE_BYTES) return fileResponse(path, commit, null, entry.size, downloadUrl);
    const { data } = await this.request<{ content: string; encoding: string; size: number }>(`${this.repoPath(repo)}/git/blobs/${validCommit(entry.sha)}`, identity);
    if (data.encoding !== 'base64' || typeof data.content !== 'string') throw new PortalError(502, 'INVALID_RESPONSE', '代码服务返回了无效的文件内容。');
    const bytes = Buffer.from(data.content, 'base64');
    return fileResponse(path, commit, bytes, Math.max(bytes.byteLength, entry.size, data.size || 0), downloadUrl);
  }
  async snapshot(identity: Identity, id: number, commit: string): Promise<import('./domain').ProjectSnapshot> {
    const repo = await this.repo(identity, id);
    const { data: version } = await this.request<{ sha: string; commit: { tree: { sha: string } } }>(`${this.repoPath(repo)}/git/commits/${validCommit(commit)}`, identity);
    if (!version || version.sha !== commit) throw new PortalError(502, 'INVALID_RESPONSE', '代码服务返回了不同的提交版本。');
    let treeSha: string;
    try { treeSha = validCommit(version.commit?.tree?.sha); }
    catch { throw new PortalError(502, 'INVALID_RESPONSE', '代码服务返回了无效的目录版本。'); }
    const { data } = await this.request<{ tree: Array<{ path: string; type: string; mode: string; sha: string; size?: number }>; truncated?: boolean; total_count?: number }>(`${this.repoPath(repo)}/git/trees/${treeSha}?recursive=true&per_page=1000&page=1`, identity);
    if (!data || !Array.isArray(data.tree)) throw new PortalError(502, 'INVALID_RESPONSE', '代码服务返回了无效的项目清单。');
    try {
      for (const entry of data.tree) {
        if (!entry || !({ tree: ['040000', '40000'], blob: ['100644', '100755', '120000'], commit: ['160000'] }[entry.type]?.includes(entry.mode)) || entry.size !== undefined && (!Number.isSafeInteger(entry.size) || entry.size < 0)) throw Error('Invalid tree entry');
        validPath(entry.path, false); validCommit(entry.sha);
      }
    } catch { throw new PortalError(502, 'INVALID_RESPONSE', '代码服务返回了无效的项目清单。'); }
    const blobs = new Map(data.tree.slice(0, 1000).filter(entry => entry.type === 'blob' && ['100644', '100755'].includes(entry.mode)).map(entry => [validPath(entry.path, false), entry]));
    return {
      entries: data.tree.slice(0, 1000).map(entry => ({ path: validPath(entry.path, false), name: entry.path.split('/').pop()!, type: (entry.mode === '120000' ? 'symlink' : entry.type === 'tree' ? 'dir' : entry.type === 'commit' ? 'submodule' : blobs.has(entry.path) ? 'file' : 'symlink') as 'file' | 'dir' | 'symlink' | 'submodule', size: entry.size || 0 })),
      truncated: data.truncated === true || (data.total_count || 0) > data.tree.length || data.tree.length > 1000,
      complete: data.truncated === false && Number.isSafeInteger(data.total_count) && data.total_count === data.tree.length && data.tree.length < 1000,
      blobId: path => blobs.get(path)?.sha,
      readBytes: async (path: string, maxBytes = MAX_FILE_BYTES) => {
        const entry = blobs.get(path);
        if (!entry) throw missing();
        const tooLarge = () => new PortalError(413, 'FILE_TOO_LARGE', `静态文件不得超过 ${maxBytes / 1024 ** 2} MiB。`);
        if ((entry.size || 0) > maxBytes) throw tooLarge();
        const blobPath = `${this.repoPath(repo)}/git/blobs/${validCommit(entry.sha)}`;
        const { data } = await this.requestUpstream<{ content: string; encoding: string; size: number }>(blobPath, identity, {}, 'json', false, 6 * Math.ceil(maxBytes / 3) + 16 * 1024)
          .catch(error => { if (error instanceof PortalError && error.code === 'RESPONSE_TOO_LARGE') throw tooLarge(); throw error; });
        if (data?.encoding !== 'base64' || typeof data.content !== 'string' || !Number.isSafeInteger(data.size) || data.size < 0) throw new PortalError(502, 'INVALID_RESPONSE', '代码服务返回了无效的文件内容。');
        if (data.size > maxBytes || data.content.length > 6 * Math.ceil(maxBytes / 3) + 16 * 1024) throw tooLarge();
        const bytes = Buffer.from(data.content, 'base64');
        if (bytes.byteLength > maxBytes) throw tooLarge();
        if (bytes.byteLength !== data.size || entry.size !== undefined && entry.size !== bytes.byteLength) throw new PortalError(502, 'INVALID_RESPONSE', '代码服务返回了不完整的文件。');
        return bytes;
      },
      readFile: async (path: string) => {
        const entry = blobs.get(path);
        if (!entry) throw missing();
        const downloadUrl = `${repo.htmlUrl}/raw/commit/${commit}/${encodePath(path)}`;
        if ((entry.size || 0) > MAX_FILE_BYTES) return fileResponse(path, commit, null, entry.size!, downloadUrl);
        const { data } = await this.request<{ content: string; encoding: string; size: number }>(`${this.repoPath(repo)}/git/blobs/${validCommit(entry.sha)}`, identity);
        if (data.encoding !== 'base64' || typeof data.content !== 'string') throw new PortalError(502, 'INVALID_RESPONSE', '代码服务返回了无效的文件内容。');
        const bytes = Buffer.from(data.content, 'base64');
        return fileResponse(path, commit, bytes, Math.max(bytes.byteLength, entry.size || 0, data.size || 0), downloadUrl);
      }
    };
  }
}
