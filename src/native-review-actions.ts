import type { MeResponse } from '../shared/contracts';
import type { NativeReviewContext, ReviewThread, ReviewThreadComment, ReviewThreadMutation, ReviewSuggestion, ReviewSuggestionIntent,
  ThreadedReviewInput } from '../shared/native-review-threads';
import type { WorkflowTarget } from './workflow-write';
import { checkedComment, checkedIntent, checkedSuggestion, checkedThread, readReview, reviewFingerprint, reviewId, reviewPage, reviewQuery,
  reviewRevision, sameAnchor, sameReview, suggestionBinding, threadOnCurrentDiff, threadSnapshot } from './native-review-client';

export type ReviewAction =
  | { kind: 'create'; input: ThreadedReviewInput }
  | { kind: 'mutate'; thread: ReviewThread; input: ReviewThreadMutation; comment?: ReviewThreadComment }
  | { kind: 'suggest'; thread: ReviewThread; comment: ReviewThreadComment; replacement: string }
  | { kind: 'apply'; thread: ReviewThread; comment: ReviewThreadComment; suggestion: ReviewSuggestion }
  | { kind: 'recover'; thread: ReviewThread; intent: ReviewSuggestionIntent };

export function actionTitle(action: ReviewAction) {
  switch (action.kind) {
    case 'create': return '发布 ' + action.input.threads.length + ' 条行评论';
    case 'mutate': return { REPLY: '发布回复', EDIT: '保存评论修改', DELETE: '删除评论', RESOLVE: '标记已解决', UNRESOLVE: '重新打开线程' }[action.input.action];
    case 'suggest': return '发布替换建议';
    case 'apply': return '应用代码建议';
    case 'recover': return '核对并恢复建议发布';
  }
}

export function actionInput(root: string, action: ReviewAction) {
  if (action.kind === 'create') return { path: root, input: action.input };
  const path = root + '/' + action.thread.id;
  if (action.kind === 'mutate') return { path, input: action.input };
  if (action.kind === 'recover') return { path: path + '/suggestion-intents/' + action.intent.id + '/recover', input: {} };
  const binding = suggestionBinding(action.thread, action.comment);
  return action.kind === 'suggest' ? { path: path + '/suggestions', input: { binding, replacement: action.replacement } } :
    { path: path + '/suggestions/' + action.suggestion.id + '/apply', input: { binding } };
}

function rootText(roots: ThreadedReviewInput['threads']) {
  return roots.map(x => [x.path, x.side, x.start_line, x.end_line, x.body]);
}

export async function actionMarker(action: ReviewAction, context: NativeReviewContext): Promise<WorkflowTarget> {
  const target = { name: actionTitle(action), number: context.number, draftPullId: context.selection.pull_request_id,
    baseSha: context.base_commit_id, headSha: context.commit_id, headRepoId: context.selection.head_repo_id };
  if (action.kind === 'create') return { ...target, operation: 'create', reviewCount: action.input.threads.length,
    reference: await reviewFingerprint(rootText(action.input.threads)) };
  const thread = { ...target, reviewThreadId: action.thread.id, revision: action.thread.revision };
  if (action.kind === 'mutate') return { ...thread, operation: action.input.action,
    reviewCommentId: action.input.comment_id ?? action.input.parent_id };
  if (action.kind === 'suggest') return { ...thread, operation: 'suggest', reviewCommentId: action.comment.id, reference: await reviewFingerprint(action.replacement) };
  if (action.kind === 'apply') return { ...thread, operation: 'apply', reviewSuggestionId: action.suggestion.id };
  return { ...thread, operation: 'recover', reviewSuggestionId: action.intent.suggestion_id, reviewIntentId: action.intent.id };
}

export function validateActionReceipt(value: unknown, action: ReviewAction, context: NativeReviewContext, me: MeResponse) {
  if (action.kind === 'create') {
    const data = value as { reviewId: number; threads: ReviewThread[]; nonAtomic: boolean };
    return data?.nonAtomic === true && reviewId(data.reviewId) && Array.isArray(data.threads) &&
      data.threads.length === action.input.threads.length && data.threads.every((row, index) => {
        const t = checkedThread(row, context);
        return t.review_id === data.reviewId && threadOnCurrentDiff(t, context) && sameAnchor(t, action.input.threads[index]) &&
          (index === 0 || t.id > data.threads[index - 1].id);
      });
  }
  const t = action.thread;
  if (action.kind === 'mutate') {
    const data = value as { thread: ReviewThread; comment?: ReviewThreadComment };
    const after = checkedThread(data?.thread, context, t.id), input = action.input;
    if (after.revision !== t.revision + 1 || after.review_id !== t.review_id || after.root_comment_id !== t.root_comment_id ||
        !sameReview(after.selection, t.selection) || !sameAnchor(after, t) || after.commit_id !== t.commit_id ||
        after.base_commit_id !== t.base_commit_id || after.blob_id !== t.blob_id) return false;
    if (input.action === 'RESOLVE' || input.action === 'UNRESOLVE') {
      return !data.comment && after.resolve_doer_id === (input.action === 'RESOLVE' ? me.user!.id : 0);
    }
    const comment = checkedComment(data.comment);
    if (input.action === 'REPLY') return comment.parent_id === input.parent_id && comment.user.id === me.user!.id &&
      comment.user.login === me.user!.login && !comment.deleted && comment.body === input.body && comment.content_version === 0;
    return comment.id === action.comment?.id && comment.user.id === action.comment?.user.id &&
      comment.content_version === action.comment.content_version + 1 && comment.deleted === (input.action === 'DELETE') &&
      comment.body === (input.action === 'DELETE' ? '' : input.body);
  }
  if (action.kind === 'suggest') {
    const s = checkedSuggestion(value, t);
    return s.creator_id === me.user!.id && s.comment_id === action.comment.id && s.content_version === action.comment.content_version &&
      s.replacement === action.replacement && s.thread_revision === t.revision + 1 && !s.intent;
  }
  const i = checkedIntent(value, t, action.kind === 'apply' ? action.suggestion.id : action.intent.suggestion_id);
  if (i.state === 'PUBLISHING') return false;
  return action.kind === 'apply' ? i.publisher_id === me.user!.id && i.old_head === t.commit_id && i.thread_revision === t.revision + 1 :
    i.id === action.intent.id && i.old_head === action.intent.old_head && i.new_head === action.intent.new_head &&
      i.publisher_id === action.intent.publisher_id && i.thread_revision === action.intent.thread_revision;
}

export async function reconcileReview(root: string, context: NativeReviewContext, target: WorkflowTarget, me: MeResponse) {
  if (target.number !== context.number || target.draftPullId !== context.selection.pull_request_id || !target.headSha || !target.baseSha) throw Error('无法核验原审核目标。');
  if (target.operation === 'create') {
    if (!reviewRevision(target.reference) || !reviewId(target.reviewCount)) throw Error('缺少原评论校验记录。');
    const byReview = new Map<number, ReviewThread[]>();
    let cursor = 0;
    for (let page = 0; page < 20; page++) {
      const result = reviewPage(await readReview(root + reviewQuery(cursor, undefined, 50)), cursor, 'threads', v => checkedThread(v, context), 50);
      for (const t of result.rows) {
        if (t.commit_id !== target.headSha || t.base_commit_id !== target.baseSha || t.selection.head_repo_id !== target.headRepoId) continue;
        const group = byReview.get(t.review_id) ?? [];
        group.push(t);
        byReview.set(t.review_id, group);
      }
      if (result.next === null) break;
      if (page === 19) throw Error('审核记录超出本页核对范围，请在协作空间核对这次审核。');
      cursor = result.next;
    }
    const candidates = [...byReview.values()].filter(group => group.length === target.reviewCount);
    const matched: number[] = [];
    // Bound reconciliation reads and preserve the marker when the available evidence is ambiguous.
    if (candidates.length > 20) throw Error('匹配版本的审核较多，请在协作空间核对原审核。');
    for (const group of candidates) {
      const roots: ThreadedReviewInput['threads'] = [];
      for (const t of group) {
        const { comments } = await threadSnapshot(root, context, t.id, 0, t.revision, undefined, 1);
        const c = comments.rows[0];
        if (c.deleted || c.user.id !== me.user!.id || c.user.login !== me.user!.login) break;
        roots.push({ path: t.path, side: t.side, start_line: t.start_line, end_line: t.end_line, body: c.body });
      }
      if (roots.length === group.length && await reviewFingerprint(rootText(roots)) === target.reference) matched.push(group[0].review_id);
    }
    if (matched.length !== 1) throw Error(matched.length ? '找到多条同内容审核，请核对原记录。' : '未找到可唯一核验的原审核，请保留核对记录。');
    return '已找到与原版本、位置和正文匹配的审核 #' + matched[0] + '。';
  }
  if (!reviewId(target.reviewThreadId)) throw Error('缺少原线程编号。');
  const { thread } = await threadSnapshot(root, context, target.reviewThreadId, 0, undefined, undefined, 1);
  const path = root + '/' + thread.id;
  if (target.operation === 'apply' || target.operation === 'recover') {
    if (!reviewId(target.reviewSuggestionId)) throw Error('缺少原建议编号。');
    const raw = target.operation === 'recover' && reviewId(target.reviewIntentId) ?
      await readReview(path + '/suggestion-intents/' + target.reviewIntentId) :
      checkedSuggestion(await readReview(path + '/suggestions/' + target.reviewSuggestionId), thread).intent;
    if (!raw) throw Error('当前未找到原建议的发布回执，请保留核对记录。');
    const i = checkedIntent(raw, thread, target.reviewSuggestionId);
    if (i.old_head !== target.headSha && target.operation === 'apply' ||
        target.operation === 'recover' && i.id !== target.reviewIntentId) throw Error('发布回执与原操作不一致。');
    return '建议 #' + i.suggestion_id + ' · ' + intentStatus(i) + ' · 结果提交 ' + i.new_head.slice(0, 12) + '。';
  }
  if (target.operation === 'suggest') {
    const page = reviewPage(await readReview(path + '/suggestions' + reviewQuery(0, thread.revision, 50)), 0, 'suggestions', v => checkedSuggestion(v, thread), 50);
    const matching: number[] = [];
    for (const s of page.rows) if (s.comment_id === target.reviewCommentId && s.creator_id === me.user!.id &&
        await reviewFingerprint(s.replacement) === target.reference) matching.push(s.id);
    if (page.next || matching.length !== 1) throw Error('未找到可唯一核验的原建议，请保留核对记录。');
    return '已找到匹配建议 #' + matching[0] + '。';
  }
  if (thread.revision < (target.revision ?? 0)) throw Error('线程版本早于原操作，暂时无法核对。');
  const current = '原线程 #' + thread.id + ' 当前版次 ' + thread.revision + '，' + (thread.resolve_doer_id ? '已解决' : '未解决');
  if (!reviewId(target.reviewCommentId)) return current + '。';
  const result = await threadSnapshot(root, context, thread.id, target.reviewCommentId - 1, thread.revision, undefined, 1);
  const comment = result.comments.rows[0];
  return current + '。' + (comment?.id === target.reviewCommentId ?
    '原评论 #' + comment.id + ' 当前为' + (comment.deleted ? '已删除。' : '正文版次 ' + comment.content_version + '。') : '当前无法读取原评论。');
}

export const intentStatus = (intent: ReviewSuggestionIntent) => ({ PUBLISHING: '待核对发布', APPLIED: '已应用', REJECTED: '发布已拒绝' })[intent.state];
