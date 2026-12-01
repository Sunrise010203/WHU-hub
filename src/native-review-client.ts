import type { PullRequest } from '../shared/contracts';
import type { NativeReviewContext, NativeReviewPreview, ReviewSelection, ReviewSuggestion, ReviewSuggestionIntent, ReviewThread,
  ReviewThreadComment, ReviewThreadSnapshot, ReviewSuggestionBinding } from '../shared/native-review-threads';
import { API, ApiFailure, request } from './api';
import type { ReviewAnchor } from './review-diff';

const invalid = () => Error('代码服务返回的审核数据与当前选择不一致。');
const sha = (v: unknown): v is string => typeof v === 'string' && /^[a-f0-9]{40}$/.test(v);
export const reviewRevision = (v: unknown): v is string => typeof v === 'string' && /^[a-f0-9]{64}$/.test(v);
export const reviewId = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v > 0;
const natural = (v: unknown) => reviewId(v) || v === 0;
const object = (v: unknown): Record<string, unknown> => {
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw invalid();
  return v as Record<string, unknown>;
};
export function reviewText(v: unknown): v is string {
  return typeof v === 'string' && !v.includes('\0') && new TextEncoder().encode(v).length <= 65536;
}
export const sameReview = (a: ReviewSelection, b: ReviewSelection) => a.pull_request_id === b.pull_request_id &&
  a.base_repo_id === b.base_repo_id && a.head_repo_id === b.head_repo_id && a.base_branch === b.base_branch && a.head_branch === b.head_branch;

function selection(value: unknown): ReviewSelection {
  const row = object(value) as unknown as ReviewSelection;
  if (!reviewId(row.pull_request_id) || !reviewId(row.base_repo_id) || !reviewId(row.head_repo_id) ||
      !row.base_branch || typeof row.base_branch !== 'string' || !row.head_branch || typeof row.head_branch !== 'string') throw invalid();
  return row;
}
function capabilities(value: Partial<NativeReviewPreview>) {
  return value.capability === 'review-threads-v1' && value.suggestionsCapability === 'review-suggestions-v1' && value.nonAtomic === true;
}
export function checkReviewPreview(value: unknown): NativeReviewPreview {
  const proof = object(value) as unknown as NativeReviewPreview;
  if (!capabilities(proof) || !reviewRevision(proof.revision)) throw invalid();
  return proof;
}
export function checkReviewContext(value: unknown, pr: PullRequest): NativeReviewContext {
  const data = object(value) as unknown as NativeReviewContext, selected = selection(data.selection);
  if (!capabilities(data) || data.number !== pr.number || data.state !== pr.state || data.merged !== pr.merged ||
      selected.base_repo_id !== pr.baseRepoId || selected.head_repo_id !== pr.headRepoId ||
      selected.base_branch !== pr.base || selected.head_branch !== pr.head ||
      !sha(data.commit_id) || !sha(data.base_commit_id) || data.commit_id !== pr.headSha || data.base_commit_id !== pr.baseSha) throw invalid();
  return data;
}
export const sameAnchor = (a: ReviewAnchor, b: ReviewAnchor) => a.path === b.path && a.side === b.side &&
    a.start_line === b.start_line && a.end_line === b.end_line;

export function checkedThread(value: unknown, context: NativeReviewContext, id?: number): ReviewThread {
  const t = object(value) as unknown as ReviewThread, s = selection(t.selection);
  if (![t.id, t.review_id, t.root_comment_id, t.revision, t.start_line, t.end_line].every(reviewId) || id !== undefined && t.id !== id ||
      s.pull_request_id !== context.selection.pull_request_id || s.base_repo_id !== context.selection.base_repo_id ||
      t.start_line > t.end_line || ![t.commit_id, t.base_commit_id, t.merge_base_id, t.blob_id].every(sha) ||
      !reviewText(t.path) || !t.path || !['old', 'new'].includes(t.side) || !natural(t.resolve_doer_id) ||
      typeof t.outdated !== 'boolean' || !reviewText(t.outdated_reason)) throw invalid();
  return t;
}
export function checkedComment(value: unknown): ReviewThreadComment {
  const c = object(value) as unknown as ReviewThreadComment;
  if (!reviewId(c.id) || !natural(c.parent_id) || c.parent_id >= c.id || !reviewId(c.user?.id) ||
      typeof c.user.login !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/.test(c.user.login) ||
      !reviewText(c.body) || !natural(c.content_version) || typeof c.deleted !== 'boolean' || c.deleted && c.body !== '' ||
      ![c.created_at, c.updated_at].every(stamp => typeof stamp === 'string' && Number.isFinite(Date.parse(stamp)))) throw invalid();
  return c;
}
export function checkedIntent(value: unknown, thread: ReviewThread, suggestionId?: number): ReviewSuggestionIntent {
  const i = object(value) as unknown as ReviewSuggestionIntent;
  if (![i.id, i.thread_id, i.suggestion_id, i.source_repo_id, i.publisher_id, i.thread_revision].every(reviewId) ||
      i.thread_id !== thread.id || i.source_repo_id !== thread.selection.head_repo_id ||
      suggestionId !== undefined && i.suggestion_id !== suggestionId ||
      !sha(i.old_head) || !sha(i.new_head) || !['PUBLISHING', 'APPLIED', 'REJECTED'].includes(i.state)) throw invalid();
  return i;
}
export function checkedSuggestion(value: unknown, thread: ReviewThread): ReviewSuggestion {
  const s = object(value) as unknown as ReviewSuggestion;
  if (![s.id, s.comment_id, s.thread_revision, s.creator_id].every(reviewId) || !natural(s.content_version) ||
      s.thread_id !== thread.id || !reviewText(s.replacement)) throw invalid();
  if (s.intent) checkedIntent(s.intent, thread, s.id);
  return s;
}
export const threadOnCurrentDiff = (t: ReviewThread, c: NativeReviewContext) => !t.outdated &&
  sameReview(t.selection, c.selection) && t.commit_id === c.commit_id && t.base_commit_id === c.base_commit_id;

export function suggestionBinding(thread: ReviewThread, comment: ReviewThreadComment): ReviewSuggestionBinding {
  return { selection: thread.selection, expected_revision: thread.revision, review_id: thread.review_id, comment_id: comment.id,
    content_version: comment.content_version, commit_id: thread.commit_id, blob_id: thread.blob_id, start_line: thread.start_line, end_line: thread.end_line };
}

export const readReview = <T>(path: string, signal?: AbortSignal) => request<T>(API + path, signal, { cache: 'no-store' });
export const unavailableReview = (e: unknown) => e instanceof ApiFailure &&
  (['NATIVE_REVIEWS_DISABLED', 'NATIVE_REVIEW_UNSUPPORTED'].includes(e.code || '') || e.status === 404);

export const reviewPageSize = 20;
export function reviewPage<T extends { id: number }>(value: unknown, cursor: number, key: string, decode: (value: unknown) => T, limit = reviewPageSize) {
  const page = object(value), items = page[key], more = page.has_more;
  if (!Array.isArray(items) || items.length > limit || typeof more !== 'boolean' || !items.length && more) throw invalid();
  const rows = items.map(decode);
  if (rows.some((row, index) => row.id <= (index ? rows[index - 1].id : cursor))) throw invalid();
  return { rows, next: more ? rows.at(-1)!.id : null };
}
export function reviewQuery(cursor: number, revision?: number, limit = reviewPageSize) {
  return '?' + new URLSearchParams({ limit: String(limit), ...(cursor ? { after_id: String(cursor) } : {}),
    ...(revision === undefined ? {} : { expected_revision: String(revision) }) });
}
export async function threadSnapshot(root: string, context: NativeReviewContext, id: number, cursor: number, revision?: number, signal?: AbortSignal, limit = reviewPageSize) {
  const snap = await readReview<ReviewThreadSnapshot>(root + '/' + id + reviewQuery(cursor, revision, limit), signal);
  const thread = checkedThread(snap?.thread, context, id);
  const comments = reviewPage(snap, cursor, 'comments', checkedComment, limit);
  if (revision !== undefined && thread.revision !== revision ||
      !cursor && (comments.rows[0]?.id !== thread.root_comment_id || comments.rows[0].parent_id !== 0)) throw invalid();
  return { thread, comments };
}
export async function reviewFingerprint(value: unknown) {
  const bytes = new TextEncoder().encode(JSON.stringify(value));
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), byte => byte.toString(16).padStart(2, '0')).join('');
}
