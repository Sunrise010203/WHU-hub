import type { AutomationHook, BranchProtection, CheckState, CheckSummary, CommitCheck, MergeGate, ProtectionInput, Repository } from '../shared/contracts';
import type { DemoAdapter } from './demo';
import { PortalError, validCommit, type Identity } from './domain';
import { fingerprint, redact } from './ai-collaboration';
import { GiteaAdapter } from './gitea';

const conflict = () => new PortalError(409, 'PROTECTION_CHANGED', '分支保护已变化，请刷新规则后再操作。');
const state = (value: string): CheckState => ['success', 'failure', 'error', 'pending'].includes(value) ? value as CheckState : 'unknown';
function safeTarget(value: string) {
  try { const url = new URL(value); return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password && !redact(value).redactions ? url.href : undefined; } catch { return undefined; }
}
type RawRule = Record<string, any>;
export class SecurityService {
  private demoChecks = new Map<string, CommitCheck[]>();
  private demoRules = new Map<number, BranchProtection[]>();
  constructor(readonly adapter: DemoAdapter | GiteaAdapter, readonly portalOrigin: string) {}
  private root(repo: Repository) { return `/api/v1/repos/${encodeURIComponent(repo.owner)}/${encodeURIComponent(repo.name)}`; }
  private async send<T>(identity: Identity, repo: Repository, path: string, method = 'GET', body?: unknown) {
    if (!(this.adapter instanceof GiteaAdapter)) throw new Error('Gitea required');
    return (await this.adapter.request<T>(this.root(repo) + path, identity, { method, ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) })).data;
  }
  async checks(identity: Identity, repo: Repository, sha: string): Promise<CheckSummary> {
    validCommit(sha);
    if (!(this.adapter instanceof GiteaAdapter)) {
      const checks = this.demoChecks.get(`${repo.id}:${sha}`) || [];
      return { commitSha: sha, checks, state: !checks.length ? 'unknown' : checks.some(c => c.state !== 'success') ? checks.find(c => c.state !== 'success')!.state : 'success', limited: false };
    }
    const data = await this.send<{ sha: string; state: string; total_count: number; statuses: Array<{ id: number; context: string; status: string; description: string; creator?: { login: string }; updated_at: string; target_url?: string }> | null }>(identity, repo, `/commits/${sha}/status?limit=100&page=1`);
    // Gitea returns a nil slice as null when this exact commit has no statuses.
    // Only normalize that explicit zero-count response; missing checks never pass.
    const statuses = data.statuses === null && data.total_count === 0 ? [] : data.statuses;
    if (validCommit(data.sha) !== sha || !Array.isArray(statuses) || !Number.isSafeInteger(data.total_count) || data.total_count < statuses.length) throw new PortalError(502, 'INVALID_CHECKS', '检查状态与请求提交不一致。');
    const seen = new Set<string>(), checks: CommitCheck[] = [];
    for (const value of [...statuses].sort((a, b) => b.id - a.id)) {
      if (seen.has(value.context)) continue; seen.add(value.context);
      const target = safeTarget(value.target_url || '');
      checks.push({ context: value.context, state: state(value.status), description: redact(value.description || '').text.slice(0, 500), creator: value.creator?.login || '', updatedAt: value.updated_at, ...(target ? { targetUrl: target } : {}) });
    }
    return { commitSha: sha, state: checks.length ? state(data.state) : 'unknown', checks, limited: data.total_count > statuses.length };
  }
  async publish(identity: Identity, repo: Repository, sha: string, context: string, value: CheckState) {
    if (!['luojia/secrets', 'luojia/dependencies'].includes(context) || !['pending', 'success', 'failure', 'error'].includes(value)) throw new Error('Invalid scanner status');
    if (this.adapter instanceof GiteaAdapter) {
      const label = context === 'luojia/secrets' ? '静态凭据检查' : '锁定依赖检查';
      const result = { pending: '等待中', success: '通过', failure: '未通过', error: '无法完成' }[value as 'pending' | 'success' | 'failure' | 'error'];
      await this.send(identity, repo, `/statuses/${validCommit(sha)}`, 'POST', { context, state: value, description: `${label}：${result}；查看门户安全检查报告`, target_url: `${this.portalOrigin}/repo/${repo.id}/security?commit=${sha}` });
    } else {
      const key = `${repo.id}:${sha}`, checks = this.demoChecks.get(key) || [];
      this.demoChecks.set(key, [{ context, state: value, creator: identity.user.login, updatedAt: new Date().toISOString(), description: '演示静态扫描，不是真实 Gitea CI。' }, ...checks.filter(c => c.context !== context)]);
    }
  }
  private mapRule(raw: RawRule): BranchProtection {
    return { branch: raw.rule_name || raw.branch_name, contexts: raw.enable_status_check ? raw.status_check_contexts || [] : [], approvals: raw.required_approvals || 0, revision: fingerprint(raw),
      advanced: !!(raw.enable_bypass_allowlist || raw.enable_force_push_allowlist || raw.enable_push_whitelist || raw.enable_merge_whitelist || raw.enable_approvals_whitelist || raw.require_signed_commits || raw.block_on_codeowner_reviews || raw.block_on_official_review_requests || raw.block_on_outdated_branch || raw.ignore_stale_approvals || raw.protected_file_patterns || raw.unprotected_file_patterns),
      enforced: raw.block_admin_merge_override === true && raw.enable_push === false && raw.enable_force_push !== true && !raw.enable_bypass_allowlist && !raw.enable_force_push_allowlist };
  }
  async protections(identity: Identity, repo: Repository): Promise<BranchProtection[]> {
    if (!(this.adapter instanceof GiteaAdapter)) return this.demoRules.get(repo.id) || [];
    const values = await this.send<RawRule[]>(identity, repo, '/branch_protections');
    if (!Array.isArray(values) || values.length > 100) throw new PortalError(422, 'PROTECTION_LIMIT', '保护规则过多或响应格式不支持，请在 Gitea 中检查。');
    return values.map(raw => this.mapRule(raw));
  }
  async protect(identity: Identity, repo: Repository, input: ProtectionInput, remove = false) {
    const existing = (await this.protections(identity, repo)).find(rule => rule.branch === input.branch);
    if ((existing?.revision || null) !== input.expected || existing?.advanced) throw conflict();
    if (remove && !existing) throw conflict();
    if (this.adapter instanceof GiteaAdapter) {
      const fields = { rule_name: input.branch, enable_push: false, enable_force_push: false, enable_status_check: true, status_check_contexts: input.contexts, required_approvals: input.approvals, dismiss_stale_approvals: true, block_on_rejected_reviews: true, block_admin_merge_override: true };
      await this.send(identity, repo, `/branch_protections${existing ? '/' + encodeURIComponent(input.branch) : ''}`, remove ? 'DELETE' : existing ? 'PATCH' : 'POST', remove ? undefined : fields);
    } else {
      const rest = (this.demoRules.get(repo.id) || []).filter(rule => rule.branch !== input.branch);
      if (!remove) rest.push({ branch: input.branch, contexts: input.contexts, approvals: input.approvals, revision: fingerprint(input), advanced: false, enforced: true });
      this.demoRules.set(repo.id, rest);
    }
  }
  async gate(identity: Identity, repo: Repository, sha: string, branch: string): Promise<MergeGate> {
    const summary = await this.checks(identity, repo, sha), warnings: string[] = [];
    let required: string[] = [], protectedBranch = false;
    if (this.adapter instanceof GiteaAdapter) {
      const data = await this.send<{ protected: boolean; enable_status_check: boolean; status_check_contexts: string[] }>(identity, repo, `/branches/${encodeURIComponent(branch)}`);
      protectedBranch = data.protected; required = data.enable_status_check ? data.status_check_contexts || [] : [];
    } else {
      const rule = (this.demoRules.get(repo.id) || []).find(rule => rule.branch === branch);
      protectedBranch = !!rule; required = rule?.contexts || [];
    }
    if (!protectedBranch) warnings.push('目标分支尚未设置保护，检查不构成强制合并门禁。');
    if (summary.limited) warnings.push('检查超过当前读取上限，保守阻止合并。');
    if (required.some(context => /[*?\[\]]/.test(context))) warnings.push('原生规则包含通配检查，门户保守按未满足处理，请到 Gitea 核对。');
    const missing = required.filter(context => !summary.checks.some(check => check.context === context && check.state === 'success'));
    return { commitSha: sha, summary, required, missing, blocked: missing.length > 0 || summary.limited, warnings };
  }
  receiver(id: number) { return `${this.portalOrigin}/hooks/gitea/${id}`; }
  async hooks(identity: Identity, repo: Repository): Promise<AutomationHook[]> {
    if (!(this.adapter instanceof GiteaAdapter)) return [];
    const values = await this.send<Array<{ id: number; active: boolean; type: string; config: { url?: string }; events: string[] }>>(identity, repo, '/hooks?limit=100&page=1');
    if (values.length >= 100) throw new PortalError(422, 'HOOK_LIMIT', 'Webhook 数量超过门户上限，请到 Gitea 管理。');
    return values.map(value => ({ id: value.id, active: value.active, managed: value.type === 'gitea' && value.config.url === this.receiver(repo.id), events: value.events }));
  }
  async installHook(identity: Identity, repo: Repository, secret: string) {
    if ((await this.hooks(identity, repo)).some(hook => hook.managed)) throw new PortalError(409, 'HOOK_EXISTS', '扫描 Webhook 已存在，请不要重复安装。');
    await this.send(identity, repo, '/hooks', 'POST', { type: 'gitea', name: 'Luojia static security', active: true, events: ['push', 'pull_request'], config: { url: this.receiver(repo.id), content_type: 'json', secret, http_method: 'POST' } });
  }
  async deleteHook(identity: Identity, repo: Repository, id: number) {
    if (!(await this.hooks(identity, repo)).some(hook => hook.id === id && hook.managed)) throw new PortalError(403, 'HOOK_NOT_MANAGED', '只能通过门户删除本平台的扫描 Webhook。');
    await this.send(identity, repo, `/hooks/${id}`, 'DELETE');
  }
}
