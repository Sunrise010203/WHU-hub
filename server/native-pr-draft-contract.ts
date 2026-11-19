import type { DraftCreateInput, DraftSelection, DraftTransition, NativeDraftState } from '../shared/native-pr-drafts';
import { PortalError } from './domain';
import { newName } from './refs';

export const capability = 'independent-pr-draft-v1' as const;
export const invalid = () => new PortalError(400, 'INVALID_NATIVE_PR_DRAFT', '请核对草稿选择、完整版本、载荷与明确确认。');
export const changed = () => new PortalError(409, 'NATIVE_PR_DRAFT_CHANGED', '草稿状态、分支或授权已变化，请重新读取并预览确认。');
export const bad = () => new PortalError(502, 'INVALID_NATIVE_PR_DRAFT_RESPONSE', '代码服务未返回准确的原生草稿证明。');
export const positive = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v > 0;
const natural = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;
export function object(v: unknown): Record<string, any> { if (!v || typeof v !== 'object' || Array.isArray(v)) throw invalid(); return v; }
export function fields(raw: unknown, required: string[]) {
  const v = object(raw); if (required.some(k => !Object.hasOwn(v, k)) || Object.keys(v).some(k => !required.includes(k))) throw invalid(); return v;
}
export function digest(v: unknown): string { if (typeof v !== 'string' || !/^[a-f0-9]{64}$/.test(v)) throw invalid(); return v; }
export function sha(v: unknown): string { if (typeof v !== 'string' || !/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(v)) throw invalid(); return v; }
export function branch(v: unknown): string {
  try { const name = newName(v); if (/^[a-f0-9]{64}$/i.test(name)) throw invalid(); return name; } catch { throw invalid(); }
}
export function selection(raw: unknown): DraftSelection {
  const v = fields(raw, ['pull_request_id', 'base_repo_id', 'head_repo_id', 'base_branch', 'head_branch']);
  if (![v.pull_request_id, v.base_repo_id, v.head_repo_id].every(positive)) throw invalid();
  return { pull_request_id: v.pull_request_id, base_repo_id: v.base_repo_id, head_repo_id: v.head_repo_id, base_branch: branch(v.base_branch), head_branch: branch(v.head_branch) };
}
function heads(head: unknown, base: unknown) {
  const head_commit_id = sha(head), base_commit_id = sha(base); if (head_commit_id.length !== base_commit_id.length) throw invalid(); return { head_commit_id, base_commit_id };
}
export function transitionInput(raw: unknown): DraftTransition {
  const v = fields(raw, ['selection', 'expected_context_id', 'expected_draft', 'expected_revision', 'draft', 'head_commit_id', 'base_commit_id']);
  if (typeof v.expected_draft !== 'boolean' || typeof v.draft !== 'boolean' || v.draft === v.expected_draft || !natural(v.expected_revision) || v.expected_revision >= Number.MAX_SAFE_INTEGER) throw invalid();
  return { selection: selection(v.selection), expected_context_id: digest(v.expected_context_id), expected_draft: v.expected_draft, expected_revision: v.expected_revision, draft: v.draft, ...heads(v.head_commit_id, v.base_commit_id) };
}
export function createInput(raw: unknown): DraftCreateInput {
  const v = fields(raw, ['headRepoId', 'baseBranch', 'headBranch', 'baseSha', 'headSha', 'title', 'body', 'draft']);
  if (!positive(v.headRepoId) || v.draft !== true || typeof v.title !== 'string' || !v.title.trim() || v.title.length > 200 || /[\x00-\x1f\x7f]/.test(v.title) || typeof v.body !== 'string' || Buffer.byteLength(v.body) > 65536 || v.body.includes('\0') || [v.title, v.body].some(s => Buffer.from(s).toString('utf8') !== s)) throw invalid();
  const h = heads(v.headSha, v.baseSha);
  return { headRepoId: v.headRepoId, baseBranch: branch(v.baseBranch), headBranch: branch(v.headBranch), baseSha: h.base_commit_id, headSha: h.head_commit_id, title: v.title, body: v.body, draft: true };
}
export interface DraftRepository {
  id: number; owner_id: number; owner_name: string; name: string; created_unix: number; is_fork: boolean; fork_id: number; is_private: boolean; is_archived: boolean;
}
export function stateDTO(raw: unknown): { state: NativeDraftState; repositories: DraftRepository[] } {
  try {
    const v = object(raw), selected = selection(v.selection);
    if (v.capability !== capability || ![v.issue_id, v.index].every(positive) || !natural(v.draft_revision)) throw bad();
    const flags = ['draft', 'legacy_wip', 'merge_blocked', 'merge_intent_pending', 'is_closed', 'has_merged', 'can_transition'];
    if (flags.some(k => typeof v[k] !== 'boolean') || v.merge_blocked !== (v.draft || v.legacy_wip) || v.can_transition && (v.is_closed || v.has_merged || v.merge_intent_pending)) throw bad();
    if (!Array.isArray(v.repositories) || v.repositories.length < 1 || v.repositories.length > 128) throw bad();
    const repositories: DraftRepository[] = v.repositories.map((raw: unknown) => {
      const r = object(raw);
      if (![r.id, r.owner_id].every(positive) || !natural(r.fork_id) || typeof r.created_unix !== 'number' || !Number.isSafeInteger(r.created_unix) || typeof r.owner_name !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/.test(r.owner_name) || typeof r.name !== 'string' || !r.name || Buffer.byteLength(r.name) > 255 || Buffer.from(r.name).toString('utf8') !== r.name || /[\\/\x00-\x1f\x7f-\x9f?#]/.test(r.name) || ['.', '..'].includes(r.name) || ['is_fork', 'is_private', 'is_archived'].some(k => typeof r[k] !== 'boolean') || r.is_fork !== (r.fork_id > 0)) throw bad();
      return { id: r.id, owner_id: r.owner_id, owner_name: r.owner_name, name: r.name, created_unix: r.created_unix, is_fork: r.is_fork, fork_id: r.fork_id, is_private: r.is_private, is_archived: r.is_archived };
    });
    if (repositories.some((r, i) => i > 0 && r.id <= repositories[i - 1].id) || v.can_transition && repositories.some(r => r.is_archived)) throw bad();
    const state: NativeDraftState = { capability, selection: selected, issue_id: v.issue_id, index: v.index, context_id: digest(v.context_id), draft: v.draft, draft_revision: v.draft_revision, legacy_wip: v.legacy_wip, merge_blocked: v.merge_blocked, merge_intent_pending: v.merge_intent_pending, is_closed: v.is_closed, has_merged: v.has_merged, can_transition: v.can_transition, ...heads(v.head_commit_id, v.base_commit_id) };
    return { state, repositories };
  } catch { throw bad(); }
}
