import type { ReviewSelection, ReviewThread, ReviewThreadComment, ReviewSuggestion, ReviewSuggestionIntent, ThreadedReviewInput, ReviewThreadMutation, ReviewSuggestionBinding } from '../shared/native-review-threads';
import { PortalError, validCommit, validPath } from './domain';
import { newName } from './refs';

export const invalid = () => new PortalError(400, 'INVALID_NATIVE_REVIEW', '请核对明确选择、固定锚点、版本、载荷及确认。');
export const changed = () => new PortalError(409, 'NATIVE_REVIEW_CHANGED', '审核版本或当前授权已变化，请重新读取并明确预览确认。');
export const bad = () => new PortalError(502, 'INVALID_NATIVE_REVIEW_RESPONSE', '代码服务未返回准确的原生线程契约。');
export const positive = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v > 0;
const natural = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;
export function object(v: unknown): Record<string, any> { if (!v || typeof v !== 'object' || Array.isArray(v)) throw invalid(); return v; }
function responseValue<T>(read: () => T): T { try { return read(); } catch { throw bad(); } }
export const responseObject = (v: unknown) => responseValue(() => object(v));
export function fields(raw: unknown, required: string[], optional: string[] = []) {
  const v = object(raw); if (required.some(k => !Object.hasOwn(v, k)) || Object.keys(v).some(k => !required.includes(k) && !optional.includes(k))) throw invalid(); return v;
}
export function text(v: unknown): string {
  if (typeof v !== 'string' || v.includes('\0') || Buffer.byteLength(v) > 65536 || Buffer.from(v).toString('utf8') !== v) throw invalid(); return v;
}
export function selection(raw: unknown): ReviewSelection {
  const v = fields(raw, ['pull_request_id', 'base_repo_id', 'head_repo_id', 'base_branch', 'head_branch']);
  if (![v.pull_request_id, v.base_repo_id, v.head_repo_id].every(positive)) throw invalid();
  return { pull_request_id: v.pull_request_id, base_repo_id: v.base_repo_id, head_repo_id: v.head_repo_id, base_branch: newName(v.base_branch), head_branch: newName(v.head_branch) };
}
function range(v: Record<string, any>) { if (!positive(v.start_line) || !positive(v.end_line) || v.start_line > v.end_line) throw invalid(); return { start_line: v.start_line, end_line: v.end_line }; }
export type ReviewOperation = { kind: 'create' } | { kind: 'mutate' | 'suggest'; thread: number } | { kind: 'apply'; thread: number; suggestion: number } | { kind: 'recover'; thread: number; intent: number };
export function validateInput(op: ReviewOperation, raw: unknown): ThreadedReviewInput | ReviewThreadMutation | { binding: ReviewSuggestionBinding; replacement?: string } | Record<string, never> {
  if (op.kind === 'recover') { fields(raw, []); return {}; }
  if (op.kind === 'create') {
    const v = fields(raw, ['selection', 'event', 'body', 'commit_id', 'base_commit_id', 'threads']);
    if (!['COMMENT', 'APPROVED', 'REQUEST_CHANGES'].includes(v.event) || !Array.isArray(v.threads) || v.threads.length < 1 || v.threads.length > 100) throw invalid();
    return { selection: selection(v.selection), event: v.event, body: text(v.body), commit_id: validCommit(v.commit_id), base_commit_id: validCommit(v.base_commit_id), threads: v.threads.map(raw => {
      const t = fields(raw, ['path', 'side', 'start_line', 'end_line', 'body']); if (!['old', 'new'].includes(t.side) || !text(t.body).trim() || text(t.path).includes(':')) throw invalid();
      return { path: validPath(text(t.path), false), side: t.side, ...range(t), body: t.body };
    }) };
  }
  if (op.kind === 'mutate') {
    const v = object(raw), extra = v.action === 'REPLY' ? ['parent_id', 'body'] : v.action === 'EDIT' ? ['comment_id', 'body'] : v.action === 'DELETE' ? ['comment_id'] : [];
    fields(v, ['selection', 'expected_revision', 'action', ...extra]);
    if (!['REPLY', 'EDIT', 'DELETE', 'RESOLVE', 'UNRESOLVE'].includes(v.action) || !positive(v.expected_revision) || extra.filter(k => k.endsWith('_id')).some(k => !positive(v[k])) || extra.includes('body') && !text(v.body).trim()) throw invalid();
    return { selection: selection(v.selection), expected_revision: v.expected_revision, action: v.action, ...Object.fromEntries(extra.map(k => [k, v[k]])) };
  }
  const v = fields(raw, op.kind === 'suggest' ? ['binding', 'replacement'] : ['binding']);
  const x = fields(v.binding, ['selection', 'expected_revision', 'review_id', 'comment_id', 'content_version', 'commit_id', 'blob_id', 'start_line', 'end_line']);
  if (![x.expected_revision, x.review_id, x.comment_id].every(positive) || !natural(x.content_version)) throw invalid();
  const binding: ReviewSuggestionBinding = { selection: selection(x.selection), expected_revision: x.expected_revision, review_id: x.review_id, comment_id: x.comment_id, content_version: x.content_version, commit_id: validCommit(x.commit_id), blob_id: validCommit(x.blob_id), ...range(x) };
  return { binding, ...(op.kind === 'suggest' ? { replacement: text(v.replacement) } : {}) };
}
// Output whitelists prevent future native fields (including private intent data) escaping the portal.
export function threadDTO(raw: unknown): ReviewThread {
  try {
    const v = object(raw); if (![v.id, v.review_id, v.root_comment_id, v.revision].every(positive) || !natural(v.resolve_doer_id) || typeof v.outdated !== 'boolean' || !['old', 'new'].includes(v.side)) throw bad();
    return { id: v.id, review_id: v.review_id, root_comment_id: v.root_comment_id, revision: v.revision, selection: selection(v.selection), commit_id: validCommit(v.commit_id), base_commit_id: validCommit(v.base_commit_id), merge_base_id: validCommit(v.merge_base_id), blob_id: validCommit(v.blob_id), path: validPath(text(v.path), false), side: v.side, ...range(v), resolve_doer_id: v.resolve_doer_id, outdated: v.outdated, outdated_reason: text(v.outdated_reason) };
  } catch { throw bad(); }
}
export function commentDTO(raw: unknown): ReviewThreadComment {
  const v = responseObject(raw);
  if (!positive(v.id) || !natural(v.parent_id) || !positive(v.user?.id) || typeof v.user.login !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/.test(v.user.login) || !natural(v.content_version) || typeof v.deleted !== 'boolean' || v.deleted && v.body !== '' || ![v.created_at, v.updated_at].every(x => typeof x === 'string' && x.length <= 40 && Number.isFinite(Date.parse(x)))) throw bad();
  return { id: v.id, parent_id: v.parent_id, user: { id: v.user.id, login: v.user.login }, body: responseValue(() => text(v.body)), content_version: v.content_version, deleted: v.deleted, created_at: v.created_at, updated_at: v.updated_at };
}
export function intentDTO(raw: unknown, thread: number, id?: number, suggestion?: number): ReviewSuggestionIntent {
  const v = responseObject(raw);
  if (![v.id, v.thread_id, v.suggestion_id, v.source_repo_id, v.publisher_id, v.thread_revision].every(positive) || v.thread_id !== thread || id !== undefined && v.id !== id || suggestion !== undefined && v.suggestion_id !== suggestion || !['PUBLISHING', 'APPLIED', 'REJECTED'].includes(v.state)) throw bad();
  return responseValue(() => ({ id: v.id, thread_id: thread, suggestion_id: v.suggestion_id, source_repo_id: v.source_repo_id, publisher_id: v.publisher_id, thread_revision: v.thread_revision, old_head: validCommit(v.old_head), new_head: validCommit(v.new_head), state: v.state }));
}
export function suggestionDTO(raw: unknown, thread: number, id?: number): ReviewSuggestion {
  const v = responseObject(raw); if (![v.id, v.thread_id, v.comment_id, v.thread_revision, v.creator_id].every(positive) || !natural(v.content_version) || v.thread_id !== thread || id !== undefined && v.id !== id) throw bad();
  return { id: v.id, thread_id: thread, comment_id: v.comment_id, content_version: v.content_version, thread_revision: v.thread_revision, creator_id: v.creator_id, replacement: responseValue(() => text(v.replacement)), ...(v.intent != null ? { intent: intentDTO(v.intent, thread, undefined, v.id) } : {}) };
}
export function page<T extends { id: number }>(raw: unknown, after: number, limit: number, convert: (v: unknown) => T): T[] {
  if (!Array.isArray(raw) || raw.length > limit) throw bad(); const items = raw.map(convert);
  if (items.some((v, i) => v.id <= (i ? items[i - 1].id : after))) throw bad(); return items;
}
export function bool(v: unknown): boolean { if (typeof v !== 'boolean') throw bad(); return v; }

// Scoped parser: JSON.parse alone silently accepts repeated nested keys.
export function parseNativeReviewJSON(raw: string): unknown {
  let value: unknown; try { value = JSON.parse(raw); } catch { throw invalid(); }
  const stack: Array<{ keys?: Set<string>; key: boolean }> = [];
  for (const token of raw.match(/"(?:[^"\\]|\\.)*"|[{}\[\]:,]|true|false|null|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/g) ?? []) {
    if (token === '{' || token === '[') { if (stack.length >= 32) throw invalid(); stack.push({ keys: token === '{' ? new Set() : undefined, key: token === '{' }); }
    else if (token === '}' || token === ']') stack.pop();
    else if (token === ',') { if (stack.at(-1)?.keys) stack.at(-1)!.key = true; }
    else if (token.startsWith('"') && stack.at(-1)?.key) { const s = stack.at(-1)!, key = JSON.parse(token); if (s.keys!.has(key)) throw invalid(); s.keys!.add(key); s.key = false; }
  }
  return value;
}
