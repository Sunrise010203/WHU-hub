import { createHash } from 'node:crypto';
import type { Repository } from '../shared/contracts';
import type { CodeownerProtection, CodeownerProtectionChange } from '../shared/advanced-protection';
import type { GiteaAdapter } from './gitea';
import { missing, PortalError, validCommit, type Identity } from './domain';
import { newName } from './refs';
import { writeFlag } from './management-auth';

type Access = (id: number) => Promise<{ identity: Identity; repo: Repository }>;
export type ProtectionAudit = (event: string, repo: number, actor: number, head: string, branch: string) => void;
const invalid = () => new PortalError(400, 'INVALID_CODEOWNER_PROTECTION', '请核对精确分支、完整SHA、规则版本和明确确认。');
const bad = () => new PortalError(502, 'INVALID_PROTECTION_RESPONSE', '代码服务未返回完整有效的保护规则。');
const unsupported = () => new PortalError(422, 'UNSUPPORTED_CODEOWNER_PROTECTION', '仅支持具有.gitea/CODEOWNERS文本及单一精确保守规则的非Fork仓库。');
const stale = () => new PortalError(409, 'STALE_CODEOWNER_PROTECTION', '仓库、分支、CODEOWNERS或保护规则已变化，请刷新后确认。');
const root = (r: Repository) => `/api/v1/repos/${encodeURIComponent(r.owner)}/${encodeURIComponent(r.name)}`;
const repoKey = (r: Repository) => JSON.stringify([r.id, r.ownerId, r.owner, r.name, r.visibility, r.fork, r.archived, r.empty, r.pullsEnabled]);
const hash = (v: unknown) => createHash('sha256').update(JSON.stringify(v)).digest('hex');
export function protectionId(v: unknown): number {
  if (typeof v !== 'string' || !/^[1-9]\d*$/.test(v) || !Number.isSafeInteger(Number(v))) throw invalid(); return Number(v);
}
function fields(v: unknown, keys: string[]) {
  if (!v || typeof v !== 'object' || Array.isArray(v) || Object.keys(v).length !== keys.length || Object.keys(v).some(k => !keys.includes(k))) throw invalid(); return v as Record<string, unknown>;
}
function branchName(v: unknown): string { try { return newName(v); } catch { throw invalid(); } }
export function advancedProtectionFlags(env: NodeJS.ProcessEnv) {
  const read = writeFlag(env, 'WEB_CODEOWNER_PROTECTION_ENABLED'), write = writeFlag(env, 'WEB_CODEOWNER_PROTECTION_WRITE_ENABLED');
  if (write && !read) throw Error('WEB_CODEOWNER_PROTECTION_WRITE_ENABLED requires WEB_CODEOWNER_PROTECTION_ENABLED=true'); return { read, write };
}
export function validateCodeownerChange(raw: unknown): CodeownerProtectionChange {
  const v = fields(raw, ['branch', 'head', 'codeOwnerReviews', 'expectedRevision', 'nonAtomic', 'confirm']);
  if (typeof v.codeOwnerReviews !== 'boolean' || typeof v.expectedRevision !== 'string' || !/^[a-f0-9]{64}$/.test(v.expectedRevision) || v.nonAtomic !== true || v.confirm !== true) throw invalid();
  try { return { ...v, branch: branchName(v.branch), head: validCommit(v.head) } as unknown as CodeownerProtectionChange; } catch { throw invalid(); }
}
const bools = ['enable_push', 'enable_push_whitelist', 'push_whitelist_deploy_keys', 'enable_force_push', 'enable_force_push_allowlist', 'force_push_allowlist_deploy_keys', 'enable_merge_whitelist', 'enable_bypass_allowlist', 'enable_status_check', 'enable_approvals_whitelist', 'block_on_rejected_reviews', 'block_on_official_review_requests', 'block_on_codeowner_reviews', 'block_on_outdated_branch', 'dismiss_stale_approvals', 'ignore_stale_approvals', 'require_signed_commits', 'block_admin_merge_override'];
const lists = ['push_whitelist_usernames', 'push_whitelist_teams', 'force_push_allowlist_usernames', 'force_push_allowlist_teams', 'merge_whitelist_usernames', 'merge_whitelist_teams', 'bypass_allowlist_usernames', 'bypass_allowlist_teams', 'approvals_whitelist_username', 'approvals_whitelist_teams'];
const keys = [...bools, ...lists, 'branch_name', 'rule_name', 'priority', 'status_check_contexts', 'required_approvals', 'protected_file_patterns', 'unprotected_file_patterns', 'created_at', 'updated_at'].sort();
function normalize(raw: any, branch: string): Record<string, any> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || Object.keys(raw).length !== keys.length || Object.keys(raw).some(k => !keys.includes(k))) throw bad();
  if (bools.some(k => typeof raw[k] !== 'boolean') || lists.some(k => !Array.isArray(raw[k]))) throw bad();
  if (raw.rule_name !== branch || raw.branch_name !== branch) throw unsupported();
  if (!Number.isSafeInteger(raw.priority) || raw.priority < 0 || !Number.isSafeInteger(raw.required_approvals) || raw.required_approvals < 0 || raw.required_approvals > 6) throw bad();
  for (const k of ['created_at', 'updated_at']) if (typeof raw[k] !== 'string' || raw[k].length > 40 || !/^\d{4}-\d\d-\d\dT/.test(raw[k]) || !Number.isFinite(Date.parse(raw[k]))) throw bad();
  const disabled = ['enable_push', 'enable_push_whitelist', 'push_whitelist_deploy_keys', 'enable_force_push', 'enable_force_push_allowlist', 'force_push_allowlist_deploy_keys', 'enable_merge_whitelist', 'enable_bypass_allowlist', 'enable_approvals_whitelist', 'ignore_stale_approvals'];
  if (disabled.some(k => raw[k]) || lists.some(k => raw[k].length) || raw.block_admin_merge_override !== true || raw.dismiss_stale_approvals !== true || raw.block_on_rejected_reviews !== true || raw.protected_file_patterns !== '' || raw.unprotected_file_patterns !== '') throw unsupported();
  const contexts = raw.status_check_contexts === null && !raw.enable_status_check ? [] : raw.status_check_contexts;
  if (!Array.isArray(contexts) || contexts.length > 20 || new Set(contexts).size !== contexts.length || contexts.some(c => typeof c !== 'string' || !c.trim() || c.length > 100 || /[\x00-\x1f\x7f*?\[\]]/.test(c))) throw bad();
  return Object.fromEntries(keys.map(k => [k, k === 'status_check_contexts' ? [...contexts].sort() : raw[k]]));
}

async function open(adapter: GiteaAdapter, id: number, branch: string, access: Access) {
  if (!Number.isSafeInteger(id) || id <= 0) throw invalid();
  const first = await access(id), identity = first.identity, actorId = identity.user.id, login = identity.user.login;
  const authorize = async () => {
    const c = await access(id), r = c.repo;
    if (c.identity.user.id !== actorId || c.identity.user.login !== login || r.id !== id || !r.permissions.read) throw missing();
    if (!r.permissions.admin) throw new PortalError(403, 'INSUFFICIENT_PERMISSION', '读取和管理CODEOWNERS保护需要仓库管理员权限。');
    if (r.fork !== false || r.archived !== false || r.empty !== false || r.pullsEnabled !== true) throw unsupported();
    if (repoKey(r) !== repoKey(first.repo)) throw stale(); return r;
  };
  const send = async (suffix: string) => { const r = await adapter.request<any>(suffix, identity); if (r.status !== 200) throw bad(); return r.data; };
  const state = async () => {
    const repo = await authorize(), base = root(repo), branchPath = base + '/branches/' + encodeURIComponent(branch), rulePath = base + '/branch_protections/' + encodeURIComponent(branch);
    const b = await send(branchPath); let head: string;
    try { head = validCommit(b?.commit?.id); } catch { throw bad(); }
    if (b?.name !== branch || b.protected !== true) throw unsupported();
    // Native returns the whole list and ignores pagination. Single-rule restriction excludes overlap/precedence ambiguity.
    const rules = await send(base + '/branch_protections'); if (!Array.isArray(rules)) throw bad(); if (rules.length !== 1) throw unsupported();
    const policy = normalize(rules[0], branch), direct = normalize(await send(rulePath), branch); if (hash(policy) !== hash(direct)) throw stale();
    const file = await adapter.file(identity, id, head, '.gitea/CODEOWNERS');
    if (file.commitSha !== head || file.path !== '.gitea/CODEOWNERS' || file.content === null || file.binary || file.truncated || file.size > 65536 || Buffer.byteLength(file.content) > 65536 || !file.content.trim() || file.content.includes('\0')) throw unsupported();
    const latestRules = await send(base + '/branch_protections'); if (!Array.isArray(latestRules) || latestRules.length !== 1 || hash(normalize(latestRules[0], branch)) !== hash(policy)) throw stale();
    const last = await send(branchPath); if (last?.name !== branch || last.protected !== true || last.commit?.id !== head) throw stale(); await authorize();
    const view = { repoId: id, branch, head, codeOwnerReviews: policy.block_on_codeowner_reviews as boolean, requireSignedCommits: policy.require_signed_commits as boolean,
      codeowners: { path: '.gitea/CODEOWNERS' as const, commitSha: head, content: file.content },
      safeguards: { approvals: policy.required_approvals as number, contexts: policy.status_check_contexts as string[], statusChecks: policy.enable_status_check as boolean, dismissStaleApprovals: true as const, blockRejectedReviews: true as const, blockOfficialRequests: policy.block_on_official_review_requests as boolean, blockOutdatedBranch: policy.block_on_outdated_branch as boolean, directPush: false as const, forcePush: false as const, adminBypass: false as const } };
    return { view: { ...view, revision: hash([view, policy]) } satisfies CodeownerProtection, policy, repo };
  };
  return { identity, actorId, state };
}
export async function readCodeownerProtection(adapter: GiteaAdapter, id: number, raw: unknown, access: Access): Promise<CodeownerProtection> {
  const v = fields(raw, ['branch']); return (await (await open(adapter, id, branchName(v.branch), access)).state()).view;
}
export async function changeCodeownerProtection(adapter: GiteaAdapter, id: number, raw: unknown, access: Access, audit?: ProtectionAudit): Promise<CodeownerProtection> {
  const v = validateCodeownerChange(raw), ctx = await open(adapter, id, v.branch, access), before = await ctx.state();
  if (before.view.revision !== v.expectedRevision || before.view.head !== v.head || before.view.codeOwnerReviews === v.codeOwnerReviews) throw stale();
  if ((await ctx.state()).view.revision !== before.view.revision) throw stale(); // Preflight, not CAS.
  const note = (event: string) => audit?.(`codeowner-protection.${event}`, id, ctx.actorId, v.head, v.branch);
  note('started');
  try {
    const r = await adapter.request<unknown>(root(before.repo) + '/branch_protections/' + encodeURIComponent(v.branch), ctx.identity, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ block_on_codeowner_reviews: v.codeOwnerReviews }) });
    if (r.status !== 200) throw bad();
    const after = await ctx.state(), expected = { ...before.policy, block_on_codeowner_reviews: v.codeOwnerReviews, updated_at: after.policy.updated_at };
    if (after.view.head !== v.head || after.view.codeowners.content !== before.view.codeowners.content || hash(after.policy) !== hash(expected)) throw stale();
    note('completed'); return after.view;
  } catch {
    try { note('uncertain'); } catch { /* Preserve unknown outcome if audit is unavailable. */ }
    throw new PortalError(503, 'WRITE_OUTCOME_UNKNOWN', '保护规则可能已改变，请只读核对同一仓库及分支；不要自动重发或回滚。');
  }
}
