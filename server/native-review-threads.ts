import { createHash } from 'node:crypto';
import type { Repository } from '../shared/contracts';
import type { NativeReviewContext, NativeReviewPreview, NativeReviewSubmission, ReviewSelection, ReviewThread, ReviewThreadComment, ReviewThreadSnapshot, ReviewSuggestionBinding } from '../shared/native-review-threads';
import { mapPull } from './collaboration';
import { PortalError, type Identity } from './domain';
import { forkReadAuthority } from './fork-read-authority';
import type { GiteaAdapter } from './gitea';
import { bad, bool, changed, commentDTO, fields, intentDTO, invalid, responseObject as object, page, positive, selection, suggestionDTO, threadDTO, validateInput, type ReviewOperation } from './native-review-thread-contract';

type Access = (id: number) => Promise<{ identity: Identity; repo: Repository }>;
export type NativeReviewAudit = (event: string, repo: number, actor: number, head: string, detail: string) => void;
const hash = (v: unknown) => createHash('sha256').update(JSON.stringify(v)).digest('hex');
const same = (a: unknown, b: unknown) => hash(a) === hash(b);
const unsupported = () => new PortalError(422, 'NATIVE_REVIEW_UNSUPPORTED', '此操作需要准确的原生线程/建议能力及适用的PR状态，不会降级或重映射。');
const unknown = () => new PortalError(503, 'NATIVE_REVIEW_OUTCOME_UNKNOWN', '结果待核对，可能已经提交；请只读检查同一线程、建议及意图，不要重发或移动分支。');
const rootOf = (r: Repository) => `/api/v1/repos/${encodeURIComponent(r.owner)}/${encodeURIComponent(r.name)}`;
const pathOf = (op: ReviewOperation) => op.kind === 'create' ? '' : `/${op.thread}` + (op.kind === 'suggest' ? '/suggestions' : op.kind === 'apply' ? `/suggestions/${op.suggestion}/apply` : op.kind === 'recover' ? `/suggestion-intents/${op.intent}/recover` : '');

async function open(adapter: GiteaAdapter, id: number, number: number, access: Access) {
  if (![id, number].every(positive)) throw invalid();
  const authority = await forkReadAuthority(adapter, id, access, { bad, stale: changed }), identity = authority.identity;
  const target = authority.initial.repo, prPath = rootOf(target) + `/pulls/${number}`, endpoint = prPath + '/review-threads';
  const get = async (path: string) => { await authority.fresh(); const r = await adapter.request<any>(path, identity); await authority.fresh(); if (r.status !== 200) throw bad(); return r.data; };
  let stable: string | undefined;
  const load = async () => {
    const raw = await get(endpoint + '/context'), pr = mapPull(raw);
    if (!positive(raw.id) || pr.number !== number || pr.baseRepoId !== id) throw bad();
    const selected = selection({ pull_request_id: raw.id, base_repo_id: id, head_repo_id: pr.headRepoId, base_branch: pr.base, head_branch: pr.head });
    const key = hash([selected, pr.author.id, pr.author.login]); if (stable !== undefined && key !== stable) throw changed(); stable = key;
    const source = await authority.read(pr.headRepoId); if (source.id !== id) await authority.lineage(target, source);
    return { pr, source, selected };
  };
  const current = await load();
  for (const [path, expected] of [[endpoint, 'review-threads-v1'], [prPath + '/review-suggestions', 'review-suggestions-v1']]) {
    try { if ((await get(path + '/capabilities'))?.capability !== expected) throw unsupported(); }
    catch (e) { if (e instanceof PortalError && e.status === 404) throw unsupported(); throw e; }
  }
  const sourceFor = async (s: ReviewSelection) => {
    if (s.base_repo_id !== id || s.pull_request_id !== current.selected.pull_request_id) throw bad();
    const source = await authority.read(s.head_repo_id); if (source.id !== id) await authority.lineage(target, source);
  };
  const checkedThread = async (raw: unknown, expected?: number) => {
    const t = threadDTO(raw); if (expected !== undefined && t.id !== expected) throw bad(); await sourceFor(t.selection); return t;
  };
  const snapshot = async (thread: number, query: string): Promise<ReviewThreadSnapshot> => {
    const v = object(await get(endpoint + `/${thread}` + query)), t = await checkedThread(v.thread, thread), q = new URLSearchParams(query.replace(/^\?/, ''));
    const comments = page(v.comments, Number(q.get('after_id') || 0), Number(q.get('limit') || 20), commentDTO);
    if (q.has('expected_revision') && t.revision !== Number(q.get('expected_revision'))) throw changed();
    return { thread: t, comments, has_more: bool(v.has_more) };
  };
  const recheck = async (initial = current, allowHeadChange = false) => {
    const end = await load();
    if (!allowHeadChange && !same([initial.pr.baseSha, initial.pr.headSha, initial.pr.state, initial.pr.merged], [end.pr.baseSha, end.pr.headSha, end.pr.state, end.pr.merged])) throw changed();
    await authority.fresh(); return end;
  };
  return { authority, identity, target, current, endpoint, get, load, sourceFor, checkedThread, snapshot, recheck };
}
type Context = Awaited<ReturnType<typeof open>>;

export type ReviewRead = { kind: 'context' | 'capabilities' | 'threads' | 'thread' | 'suggestions' | 'suggestion' | 'intent'; thread?: number; suggestion?: number; intent?: number };
export function reviewQuery(raw: unknown, kind: ReviewRead['kind']): string {
  const keys = kind === 'threads' ? ['after_id', 'review_id', 'limit'] : ['thread', 'suggestions'].includes(kind) ? ['after_id', 'expected_revision', 'limit'] : [];
  const q = fields(raw, [], keys), params = new URLSearchParams();
  for (const k of keys) if (q[k] !== undefined) {
    const v = q[k]; if (typeof v !== 'string' || !/^(0|[1-9]\d*)$/.test(v) || !Number.isSafeInteger(Number(v)) || k === 'limit' && (Number(v) < 1 || Number(v) > 50) || k === 'expected_revision' && Number(v) < 1) throw invalid();
    params.set(k, v);
  }
  if (kind !== 'threads' && Number(q.after_id || 0) > 0 && !q.expected_revision) throw invalid();
  return params.size ? '?' + params : '';
}
async function checkIntent(c: Context, raw: unknown, thread: ReviewThread, id?: number, suggestion?: number) {
  const v = intentDTO(raw, thread.id, id, suggestion);
  if (v.source_repo_id !== thread.selection.head_repo_id) throw bad(); await c.sourceFor(thread.selection); return v;
}
export async function readNativeReview(adapter: GiteaAdapter, id: number, number: number, read: ReviewRead, rawQuery: unknown, access: Access) {
  const query = reviewQuery(rawQuery, read.kind), q = new URLSearchParams(query.replace(/^\?/, '')), c = await open(adapter, id, number, access);
  let result: unknown;
  const observed: ReviewThread[] = [];
  if (read.kind === 'context') {
    const { pr, selected } = c.current;
    result = { selection: selected, commit_id: pr.headSha, base_commit_id: pr.baseSha, number: pr.number, state: pr.state, merged: pr.merged, capability: 'review-threads-v1', suggestionsCapability: 'review-suggestions-v1', nonAtomic: true } satisfies NativeReviewContext;
  } else if (read.kind === 'capabilities') result = { capability: 'review-threads-v1', suggestionsCapability: 'review-suggestions-v1', nonAtomic: true };
  else if (read.kind === 'threads') {
    const v = object(await c.get(c.endpoint + query)), threads = page(v.threads, Number(q.get('after_id') || 0), Number(q.get('limit') || 20), threadDTO);
    for (const t of threads) { await c.sourceFor(t.selection); if (Number(q.get('review_id')) > 0 && t.review_id !== Number(q.get('review_id'))) throw bad(); }
    observed.push(...threads); result = { threads, has_more: bool(v.has_more) };
  } else {
    if (!positive(read.thread)) throw invalid();
    const snap = await c.snapshot(read.thread, read.kind === 'thread' ? query : '?limit=1'), thread = snap.thread; observed.push(thread);
    const path = c.endpoint + `/${read.thread}`;
    if (read.kind === 'thread') result = snap;
    else if (read.kind === 'intent') result = await checkIntent(c, await c.get(path + `/suggestion-intents/${read.intent}`), thread, read.intent);
    else if (read.kind === 'suggestion') {
      const v = suggestionDTO(await c.get(path + `/suggestions/${read.suggestion}`), read.thread, read.suggestion);
      if (v.intent) await checkIntent(c, v.intent, thread, undefined, v.id); result = v;
    } else {
      const v = object(await c.get(path + '/suggestions' + query));
      if (v.thread_revision !== thread.revision || q.has('expected_revision') && Number(q.get('expected_revision')) !== v.thread_revision) throw changed();
      const suggestions = page(v.suggestions, Number(q.get('after_id') || 0), Number(q.get('limit') || 20), r => suggestionDTO(r, thread.id));
      for (const s of suggestions) if (s.intent) await checkIntent(c, s.intent, thread, undefined, s.id);
      result = { thread_revision: v.thread_revision, suggestions, has_more: bool(v.has_more) };
    }
  }
  for (const t of observed) if (!same(t, (await c.snapshot(t.id, `?expected_revision=${t.revision}&limit=1`)).thread)) throw changed();
  await c.recheck(); return result;
}

async function prepare(c: Context, op: ReviewOperation, input: any) {
  const current = await c.recheck();
  let snap: ReviewThreadSnapshot | undefined, comment: ReviewThreadComment | undefined, suggestion, intent;
  if (op.kind !== 'create') snap = await c.snapshot(op.thread, '?limit=1');
  if (op.kind === 'recover') intent = await checkIntent(c, await c.get(c.endpoint + `/${op.thread}/suggestion-intents/${op.intent}`), snap!.thread, op.intent);
  else {
    if (current.pr.state !== 'open' || current.pr.merged || c.target.archived || current.source.archived || c.target.empty || current.source.empty || c.target.pullsEnabled !== true) throw unsupported();
    const selected = input.selection ?? input.binding.selection;
    if (!same(selected, current.selected)) throw changed();
    if (snap && op.kind !== 'mutate' && (!same(snap.thread.selection, selected) || snap.thread.outdated)) throw changed();
    if (op.kind === 'create') {
      if (input.commit_id !== current.pr.headSha || input.base_commit_id !== current.pr.baseSha) throw changed();
      if (input.event !== 'COMMENT' && current.pr.author.id === c.identity.user.id) throw new PortalError(403, 'SELF_REVIEW_FORBIDDEN', '不能批准或拒绝自己提交的PR。');
    } else if ((input.expected_revision ?? input.binding.expected_revision) !== snap!.thread.revision) throw changed();
    for (const [repo, branch, sha] of (op.kind === 'mutate' ? [] : [[c.target, current.pr.base, current.pr.baseSha], [current.source, current.pr.head, current.pr.headSha]]) as Array<[Repository, string, string]>) {
      const r = await c.get(rootOf(repo) + '/branches/' + encodeURIComponent(branch)); if (r?.name !== branch || r.commit?.id !== sha) throw changed();
    }
    if (op.kind !== 'create') {
      const id = input.parent_id ?? input.comment_id ?? input.binding?.comment_id;
      if (id !== undefined) {
        const page = await c.snapshot(op.thread, `?after_id=${id - 1}&expected_revision=${snap!.thread.revision}&limit=1`);
        comment = page.comments[0]; if (comment?.id !== id || comment.deleted && input.action !== 'REPLY') throw changed();
      }
      if (op.kind === 'suggest' || op.kind === 'apply') {
        const t = snap!.thread, v: ReviewSuggestionBinding = input.binding;
        if (t.side !== 'new' || v.review_id !== t.review_id || v.content_version !== comment!.content_version || v.commit_id !== t.commit_id || v.commit_id !== current.pr.headSha || v.blob_id !== t.blob_id || v.start_line !== t.start_line || v.end_line !== t.end_line) throw changed();
        if (op.kind === 'apply') {
          if (!current.source.permissions.write) throw new PortalError(403, 'SOURCE_WRITE_REQUIRED', '发布建议需要来源仓库当前代码写权限。');
          suggestion = suggestionDTO(await c.get(c.endpoint + `/${op.thread}/suggestions/${op.suggestion}`), op.thread, op.suggestion);
          if (suggestion.intent || suggestion.comment_id !== v.comment_id || suggestion.content_version !== v.content_version || suggestion.thread_revision !== v.expected_revision) throw changed();
        }
      }
    }
  }
  if (snap) await c.snapshot(snap.thread.id, `?expected_revision=${snap.thread.revision}&limit=1`);
  await c.recheck();
  return { current, snap, comment, suggestion, intent, revision: hash(['native-review-portal-v1', op, input, current.selected, current.pr.baseSha, current.pr.headSha, current.pr.state, current.pr.merged, snap?.thread, comment, suggestion, intent, c.authority.binding()]) };
}
export async function previewNativeReview(adapter: GiteaAdapter, id: number, number: number, op: ReviewOperation, raw: unknown, access: Access): Promise<NativeReviewPreview> {
  const input = validateInput(op, raw), c = await open(adapter, id, number, access), p = await prepare(c, op, input);
  return { revision: p.revision, capability: 'review-threads-v1', suggestionsCapability: 'review-suggestions-v1', nonAtomic: true };
}
export async function submitNativeReview(adapter: GiteaAdapter, id: number, number: number, op: ReviewOperation, raw: unknown, access: Access, audit: NativeReviewAudit = () => {}) {
  const v = fields(raw, ['input', 'expectedPreview', 'confirm', 'nonAtomic']) as unknown as NativeReviewSubmission<unknown>;
  if (typeof v.expectedPreview !== 'string' || !/^[a-f0-9]{64}$/.test(v.expectedPreview) || v.confirm !== true || v.nonAtomic !== true) throw invalid();
  const input: any = validateInput(op, v.input), c = await open(adapter, id, number, access), p = await prepare(c, op, input);
  if (p.revision !== v.expectedPreview) throw changed();
  const detail = JSON.stringify({ number, pullRequestId: c.current.selected.pull_request_id, operation: op, preview: p.revision });
  audit('native-review.started', id, c.identity.user.id, c.current.pr.headSha, detail);
  if ((await prepare(c, op, input)).revision !== p.revision) throw changed();
  c.authority.check();
  try {
    const r = await adapter.request<any>(c.endpoint + pathOf(op), c.identity, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input) });
    if (r.status !== (op.kind === 'create' || op.kind === 'suggest' ? 201 : 200)) throw bad();
    let result: unknown;
    if (op.kind === 'create') {
      const review = object(r.data?.review), threads = page(r.data?.threads, 0, input.threads.length, threadDTO);
      if (!positive(review.id) || review.user?.id !== c.identity.user.id || review.user?.login !== c.identity.user.login || review.body !== input.body || review.state !== input.event || review.commit_id !== input.commit_id || review.commit_bound !== true || review.comments_count !== input.threads.length || review.stale !== false || review.dismissed !== false || typeof review.official !== 'boolean' || threads.length !== input.threads.length) throw bad();
      for (let i = 0; i < threads.length; i++) {
        const t = threads[i], root = input.threads[i];
        if (t.review_id !== review.id || t.commit_id !== input.commit_id || t.base_commit_id !== input.base_commit_id || !same(t.selection, input.selection) || !same([t.path, t.side, t.start_line, t.end_line], [root.path, root.side, root.start_line, root.end_line])) throw bad();
        const got = await c.snapshot(t.id, `?expected_revision=${t.revision}&limit=1`), comment = got.comments[0];
        if (!same(t, got.thread) || comment?.id !== t.root_comment_id || comment.parent_id !== 0 || comment.user.id !== c.identity.user.id || comment.user.login !== c.identity.user.login || comment.body !== root.body || comment.deleted || comment.content_version !== 0) throw bad();
      }
      result = { reviewId: review.id, threads, nonAtomic: true };
    } else if (op.kind === 'mutate') {
      const thread = await c.checkedThread(r.data?.thread, op.thread), comment = r.data?.comment === undefined ? undefined : commentDTO(r.data.comment);
      if (thread.revision !== input.expected_revision + 1 || !same({ ...thread, revision: 0, resolve_doer_id: 0 }, { ...p.snap!.thread, revision: 0, resolve_doer_id: 0 })) throw bad();
      if (input.action === 'RESOLVE' || input.action === 'UNRESOLVE') { if (comment || thread.resolve_doer_id !== (input.action === 'RESOLVE' ? c.identity.user.id : 0)) throw bad(); }
      else {
        if (!comment) throw bad();
        if (input.action === 'REPLY') {
          if (comment.parent_id !== input.parent_id || comment.user.id !== c.identity.user.id || comment.user.login !== c.identity.user.login || comment.body !== input.body || comment.deleted || comment.content_version !== 0 || comment.id <= p.comment!.id) throw bad();
        } else if (comment.id !== input.comment_id || comment.parent_id !== p.comment!.parent_id || !same(comment.user, p.comment!.user) || comment.content_version !== p.comment!.content_version + 1 || comment.deleted !== (input.action === 'DELETE') || comment.body !== (input.action === 'DELETE' ? '' : input.body)) throw bad();
      }
      const readback = await c.snapshot(op.thread, `?expected_revision=${thread.revision}&limit=1`);
      if (!same(thread, readback.thread)) throw bad();
      if (comment) {
        const got = await c.snapshot(op.thread, `?after_id=${comment.id - 1}&expected_revision=${thread.revision}&limit=1`);
        if (!same(comment, got.comments[0])) throw bad();
      }
      result = { thread, ...(comment ? { comment } : {}) };
    } else if (op.kind === 'suggest') {
      const s = suggestionDTO(r.data, op.thread);
      if (s.creator_id !== c.identity.user.id || s.comment_id !== input.binding.comment_id || s.content_version !== input.binding.content_version || s.replacement !== input.replacement || s.thread_revision !== input.binding.expected_revision + 1 || s.intent) throw bad();
      const readback = suggestionDTO(await c.get(c.endpoint + `/${op.thread}/suggestions/${s.id}`), op.thread, s.id);
      if (!same(s, readback)) throw bad(); await c.snapshot(op.thread, `?expected_revision=${s.thread_revision}&limit=1`); result = s;
    } else {
      const receipt = await checkIntent(c, r.data, p.snap!.thread, op.kind === 'recover' ? op.intent : undefined, op.kind === 'apply' ? op.suggestion : undefined);
      if (op.kind === 'apply' && (receipt.publisher_id !== c.identity.user.id || receipt.old_head !== input.binding.commit_id || receipt.thread_revision !== input.binding.expected_revision + 1)) throw bad();
      if (op.kind === 'recover' && !same({ ...receipt, state: '' }, { ...p.intent, state: '' })) throw bad();
      const readback = await checkIntent(c, await c.get(c.endpoint + `/${op.thread}/suggestion-intents/${receipt.id}`), p.snap!.thread, receipt.id, receipt.suggestion_id);
      if (!same(receipt, readback) || receipt.state === 'PUBLISHING') throw unknown(); result = receipt;
    }
    await c.recheck(c.current, op.kind === 'apply' || op.kind === 'recover');
    audit('native-review.completed', id, c.identity.user.id, c.current.pr.headSha, detail);
    await c.recheck(c.current, op.kind === 'apply' || op.kind === 'recover'); return result;
  } catch {
    try { audit('native-review.uncertain', id, c.identity.user.id, c.current.pr.headSha, detail); } catch { /* Audit failure cannot authorize replay. */ }
    throw unknown();
  }
}
