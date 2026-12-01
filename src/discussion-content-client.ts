import type { Discussion, DiscussionContentSnapshot, PullRequest, Repository } from '../shared/contracts';
import type { NativeIssueContentSnapshot } from '../shared/native-issue-content';
import { API, ApiFailure, request } from './api';

export type DiscussionText = Pick<Discussion, 'title' | 'body'>;
export type ContentRoute = 'native-content' | 'content' | 'fork-content';
export type ContentSnapshot =
  | { route: 'native-content'; value: NativeIssueContentSnapshot }
  | { route: 'content' | 'fork-content'; value: DiscussionContentSnapshot };

const unexpected = () => Error('返回的编辑版本或讨论身份与当前记录不一致。');
const positive = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v > 0;
const sha = (v: unknown): v is string => typeof v === 'string' && /^[a-f0-9]{40}$/.test(v);
export const contentDigest = (v: unknown): v is string => typeof v === 'string' && /^[a-f0-9]{64}$/.test(v);
const bytes = (s: string) => new TextEncoder().encode(s).length;
const controls = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/;
const titleControls = /[\x00-\x1f\x7f-\x9f]/;
export const isPull = (item: Discussion | PullRequest): item is PullRequest => 'headSha' in item;

export function textIssue(title: string, body: string) {
  if (!title.trim() || titleControls.test(title) || bytes(title) > 200) return '标题须为单行，长度为 1–200 字节。';
  if (bytes(body) > 32768 || controls.test(body)) return '正文须为有效文本且不超过 32 KiB。';
  return '';
}

export const contentIdentity = (item: Discussion | PullRequest) =>
  [item.number, item.author.id, item.author.login, item.createdAt, ...(isPull(item) ? [item.baseRepoId, item.headRepoId] : [])];
export const sameIdentity = (a: Discussion | PullRequest, b: Discussion | PullRequest) =>
  JSON.stringify(contentIdentity(a)) === JSON.stringify(contentIdentity(b));

export function sameReviewVersion(a: Discussion | PullRequest, b: Discussion | PullRequest) {
  if (!isPull(a)) return !isPull(b);
  return isPull(b) && a.base === b.base && a.head === b.head && a.baseSha === b.baseSha && a.headSha === b.headSha && a.merged === b.merged;
}

function validContent(value: unknown, repo: Repository, current: Discussion | PullRequest): Discussion | PullRequest {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw unexpected();
  const item = value as Discussion | PullRequest;
  if (!positive(item.number) || typeof item.title !== 'string' || typeof item.body !== 'string' ||
      bytes(item.title) > 1024 || bytes(item.body) > 65536 || titleControls.test(item.title) || controls.test(item.body) ||
      !['open', 'closed'].includes(item.state) || !positive(item.author?.id) || typeof item.author.login !== 'string' ||
      typeof item.author.name !== 'string' || ![item.createdAt, item.updatedAt].every(s => typeof s === 'string' && Number.isFinite(Date.parse(s))) ||
      !sameIdentity(item, current)) throw unexpected();
  if (isPull(item) && (item.baseRepoId !== repo.id || !positive(item.headRepoId) ||
      typeof item.base !== 'string' || !item.base || typeof item.head !== 'string' || !item.head ||
      !sha(item.baseSha) || !sha(item.headSha) || typeof item.merged !== 'boolean' ||
      item.mergeable !== null && typeof item.mergeable !== 'boolean')) throw unexpected();
  return item;
}

export function decodeContent(route: ContentRoute, raw: unknown, repo: Repository, current: Discussion | PullRequest): ContentSnapshot {
  const v = raw as Partial<NativeIssueContentSnapshot> | null;
  if (v?.nonAtomic !== true || !contentDigest(v.revision)) throw unexpected();
  validContent(v.discussion, repo, current);
  if (route === 'native-content') {
    if (v.capability !== 'issue-text-cas-v1' || !positive(v.nativeId) || !Number.isInteger(v.contentVersion) ||
        v.contentVersion! < 0 || v.contentVersion! > 2147483647 || typeof v.canEdit !== 'boolean') throw unexpected();
    return { route, value: v as NativeIssueContentSnapshot };
  }
  return { route, value: v as DiscussionContentSnapshot };
}

export const readContent = async (path: string, route: ContentRoute, repo: Repository, current: Discussion | PullRequest) =>
  decodeContent(route, await request(API + path + '/' + route, undefined, { cache: 'no-store' }), repo, current);

export const unsupportedNativeContent = (e: unknown) => e instanceof ApiFailure &&
  (e.status === 503 && e.code === 'NATIVE_ISSUE_TEXT_DISABLED' || e.status === 422 && e.code === 'NATIVE_ISSUE_TEXT_UNSUPPORTED');
export const legacyContentRoute = (d: Discussion | PullRequest): ContentRoute =>
  isPull(d) && d.baseRepoId !== d.headRepoId ? 'fork-content' : 'content';

export function editPayload(snapshot: ContentSnapshot, draft: DiscussionText) {
  return { ...draft, expectedRevision: snapshot.value.revision, confirm: true, nonAtomic: true,
    ...(snapshot.route === 'native-content' ? { contentVersion: snapshot.value.contentVersion } : {}) };
}

export function validateContentReceipt(raw: unknown, snapshot: ContentSnapshot, draft: DiscussionText, repo: Repository) {
  const next = decodeContent(snapshot.route, raw, repo, snapshot.value.discussion);
  const before = snapshot.value.discussion, after = next.value.discussion;
  if (after.title !== draft.title || after.body !== draft.body || after.state !== before.state ||
      !sameReviewVersion(after, before) || next.value.revision === snapshot.value.revision ||
      snapshot.route === 'native-content' && (next.route !== 'native-content' || next.value.nativeId !== snapshot.value.nativeId ||
        next.value.contentVersion !== snapshot.value.contentVersion + 1)) throw unexpected();
  return next;
}

export async function contentFingerprint(value: unknown) {
  const sum = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(value)));
  return Array.from(new Uint8Array(sum), byte => byte.toString(16).padStart(2, '0')).join('');
}
