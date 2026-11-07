import type { IssueSubscription, Repository, RepositorySubscription } from '../shared/contracts';
import { missing, PortalError, type Identity } from './domain';
import type { GiteaAdapter } from './gitea';

export const subscriptionInvalid = () => new PortalError(400, 'INVALID_SUBSCRIPTION', '订阅请求格式无效。');
const bad = () => new PortalError(502, 'INVALID_SUBSCRIPTION_RESPONSE', '代码服务未返回可验证的订阅状态。');
const unsupported = () => new PortalError(422, 'UNSUPPORTED_SUBSCRIPTION_STATE', '此订阅状态不在当前支持范围内，未转换为普通关注状态。');
const uncertain = () => new PortalError(409, 'SUBSCRIPTION_WRITE_UNCERTAIN', '订阅操作可能已经执行，结果无法确认；请重新读取核对，不要盲目重试。');
export function subscriptionFlag(env: NodeJS.ProcessEnv) {
  const value = env.WEB_SUBSCRIPTIONS_ENABLED; if (value !== undefined && !['true', 'false'].includes(value)) throw Error('WEB_SUBSCRIPTIONS_ENABLED must be true or false'); return value === 'true';
}
export function subscriptionId(value: unknown): number {
  if (typeof value !== 'string' || !/^[1-9]\d*$/.test(value) || !Number.isSafeInteger(Number(value))) throw subscriptionInvalid(); return Number(value);
}
export function subscriptionInput(value: unknown, keys: string[]) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).some(k => !keys.includes(k))) throw subscriptionInvalid(); return value as Record<string, unknown>;
}
function flags(value: any) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || typeof value.subscribed !== 'boolean' || typeof value.ignored !== 'boolean' || value.subscribed === value.ignored) throw bad();
  return { subscribed: value.subscribed as boolean, ignored: value.ignored as boolean };
}
export type SubscriptionAccess = (id: number) => Promise<{ identity: Identity; repo: Repository }>;
export type SubscriptionAudit = (event: string, repo: number, actor: number, detail: string) => void;
export class SubscriptionContext {
  private readonly actor: { id: number; login: string };
  private readonly snapshot: string;
  private readonly root: string;
  private constructor(private adapter: GiteaAdapter, private id: number, private identity: Identity, private repo: Repository, private access: SubscriptionAccess, private audit: SubscriptionAudit) {
    this.actor = { id: identity.user.id, login: identity.user.login }; this.snapshot = this.key(repo);
    this.root = `/api/v1/repos/${encodeURIComponent(repo.owner)}/${encodeURIComponent(repo.name)}`;
  }
  private key(repo: Repository) { return JSON.stringify([repo.id, repo.ownerId, repo.owner, repo.name, repo.visibility, repo.archived]); }
  private static check(id: number, identity: Identity, repo: Repository) {
    const positive = (v: unknown) => typeof v === 'number' && Number.isSafeInteger(v) && v > 0;
    const login = (v: unknown) => typeof v === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,99}$/.test(v);
    if (repo.id !== id || !repo.permissions.read) throw missing();
    if (!positive(identity.user.id) || !login(identity.user.login) || !positive(repo.ownerId) || !login(repo.owner) || typeof repo.name !== 'string' || !repo.name || Buffer.byteLength(repo.name) > 255 || /[\\/\x00-\x1f\x7f?#]/.test(repo.name) || ['.', '..'].includes(repo.name) || !['campus', 'private'].includes(repo.visibility) || typeof repo.archived !== 'boolean') throw bad();
  }
  static async open(adapter: GiteaAdapter, id: number, access: SubscriptionAccess, audit: SubscriptionAudit) {
    const { identity, repo } = await access(id); this.check(id, identity, repo); return new SubscriptionContext(adapter, id, identity, repo, access, audit);
  }
  private async refresh() {
    const { identity, repo } = await this.access(this.id); SubscriptionContext.check(this.id, identity, repo);
    if (identity.user.id !== this.actor.id || identity.user.login !== this.actor.login) throw new PortalError(401, 'SESSION_EXPIRED', '登录身份已变化，请重新登录。');
    if (this.key(repo) !== this.snapshot) throw new PortalError(409, 'SUBSCRIPTION_CONTEXT_CHANGED', '项目身份或状态已变化，请刷新。');
  }
  private async issue(number: number) {
    const r = await this.adapter.request<any>(this.root + `/issues/${number}`, this.identity);
    if (r.status !== 200 || !r.data || typeof r.data !== 'object' || Array.isArray(r.data) || r.data.number !== number) throw bad();
    if (r.data.pull_request !== undefined && r.data.pull_request !== null) throw missing();
  }
  private async state(number?: number): Promise<RepositorySubscription | IssueSubscription> {
    if (number !== undefined) {
      const r = await this.adapter.request<any>(this.root + `/issues/${number}/subscriptions/check`, this.identity); if (r.status !== 200) throw bad();
      return { subscribed: flags(r.data).subscribed };
    }
    const r = await this.adapter.readRepositoryWatch(this.identity, this.repo);
    if (r.status === 404) {
      const value = r.data as any;
      if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).length !== 2 || value.message !== 'not found' || value.url !== this.adapter.config.giteaUrl + '/api/swagger') throw bad();
      // Same native body is also used for denied repositories. Callers MUST refresh before returning.
      return { state: 'none' };
    }
    if (r.status !== 200) throw bad(); const value = flags(r.data); if (value.ignored) throw unsupported(); return { state: 'watching' };
  }
  async get(number?: number) {
    try {
      if (number !== undefined) await this.issue(number);
      const value = await this.state(number); await this.refresh(); return value;
    } catch (e) { await this.refresh(); throw e; }
  }
  async change(number: number | undefined, add: boolean) {
    if (number !== undefined) await this.issue(number);
    await this.refresh();
    const suffix = number === undefined ? '/subscription' : `/issues/${number}/subscriptions/${encodeURIComponent(this.actor.login)}`;
    try {
      const r = await this.adapter.request<any>(this.root + suffix, this.identity, { method: add ? 'PUT' : 'DELETE' });
      if (number === undefined) {
        if (r.status !== (add ? 200 : 204)) throw bad();
        if (add) { const value = flags(r.data); if (!value.subscribed || value.ignored) throw bad(); }
        else if (r.data !== null) throw bad();
      } else if (![200, 201].includes(r.status) || r.data !== null) throw bad();
    } catch (e) { if (e instanceof PortalError && [401, 404, 422, 503].includes(e.status)) throw e; throw uncertain(); }
    try {
      const value = await this.state(number);
      if (number === undefined ? (value as RepositorySubscription).state !== (add ? 'watching' : 'none') : (value as IssueSubscription).subscribed !== add) throw bad();
      await this.refresh(); this.audit(number === undefined ? 'repository_subscription.' + (add ? 'watch' : 'unwatch') : 'issue_subscription.' + (add ? 'subscribe' : 'unsubscribe'), this.id, this.actor.id, number === undefined ? '' : String(number)); return value;
    } catch { throw uncertain(); }
  }
}
