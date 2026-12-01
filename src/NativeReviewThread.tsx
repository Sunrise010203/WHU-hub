import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { MeResponse } from '../shared/contracts';
import type { NativeReviewContext, ReviewSuggestion, ReviewThread as Thread, ReviewThreadComment, ReviewThreadMutation } from '../shared/native-review-threads';
import AssistantMarkdown from './AssistantMarkdown';
import type { ReviewAction } from './native-review-actions';
import { intentStatus } from './native-review-actions';
import { checkedSuggestion, readReview, reviewPage, reviewQuery, reviewText, sameReview, threadOnCurrentDiff, threadSnapshot } from './native-review-client';

type Editor = { action: 'REPLY' | 'EDIT' | 'suggest'; comment: ReviewThreadComment; text: string };
type Cursor = { after: number; revision?: number };
const first: Cursor = { after: 0 };
const fail = (error: unknown) => error instanceof Error ? error.message : '暂时无法读取审核记录。';
const previewLabel = { REPLY: '核对回复', EDIT: '核对评论修改', suggest: '核对替换建议' };

export default function NativeReviewThread({ root, context, me, item, controls, canApply, locked, changed, completed, stage }: {
  root: string; context: NativeReviewContext; me: MeResponse; item: Thread; controls: boolean; canApply: boolean; locked: boolean;
  changed: number; completed: number; stage: (operation: ReviewAction) => void;
}) {
  const [position, setPosition] = useState<{ cursor: Cursor; epoch: number }>({ cursor: first, epoch: changed });
  const [suggestionPosition, setSuggestionPosition] = useState<{ cursor: Cursor; epoch: number }>({ cursor: first, epoch: changed });
  const { cursor } = position.epoch === changed ? position : { cursor: first };
  const suggestionCursor = suggestionPosition.epoch === changed ? suggestionPosition.cursor : first;
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [editor, setEditor] = useState<Editor>();
  useEffect(() => { if (completed) setEditor(undefined); }, [completed]);
  const details = useQuery({
    queryKey: ['native-review', me.user?.id, root, 'thread', item.id, context.commit_id, changed, cursor.after, cursor.revision],
    queryFn: ({ signal }) => threadSnapshot(root, context, item.id, cursor.after, cursor.revision, signal),
    retry: false, gcTime: 0, refetchOnWindowFocus: false,
  });
  const thread = details.data?.thread;
  const suggestions = useQuery({
    queryKey: ['native-review', me.user?.id, root, 'suggestions', item.id, thread?.revision, changed, suggestionCursor.after],
    queryFn: async ({ signal }) => {
      if (!thread) throw Error('请先读取当前线程。');
      const value = await readReview<{ thread_revision: number }>(root + '/' + item.id + '/suggestions' +
        reviewQuery(suggestionCursor.after, suggestionCursor.revision ?? thread.revision), signal);
      if (value?.thread_revision !== thread.revision) throw Error('建议对应的线程已变化，请返回第一页重新读取。');
      return reviewPage(value, suggestionCursor.after, 'suggestions', v => checkedSuggestion(v, thread));
    },
    enabled: showSuggestions && !!thread && !details.error, retry: false, gcTime: 0, refetchOnWindowFocus: false,
  });
  const editable = controls && !locked && !!thread && sameReview(thread.selection, context.selection) && !details.isFetching && !details.error;
  const canSuggest = editable && thread!.side === 'new' && threadOnCurrentDiff(thread!, context);

  function mutation(action: ReviewThreadMutation['action'], comment?: ReviewThreadComment, body?: string) {
    if (!editable || !thread) return;
    const input: ReviewThreadMutation = { selection: context.selection, expected_revision: thread.revision, action,
      ...(action === 'REPLY' ? { parent_id: comment?.id, body } : action === 'EDIT' ? { comment_id: comment?.id, body } :
        action === 'DELETE' ? { comment_id: comment?.id } : {}) };
    stage({ kind: 'mutate', thread, input, comment });
  }
  function submitEditor() {
    if (!editor || !editable || !thread || !reviewText(editor.text) || editor.action !== 'suggest' && !editor.text.trim()) return;
    if (editor.action === 'suggest') {
      if (canSuggest) stage({ kind: 'suggest', thread, comment: editor.comment, replacement: editor.text });
    } else mutation(editor.action, editor.comment, editor.text);
  }
  const activeEditor = editor && details.data?.comments.rows.some(comment => comment.id === editor.comment.id && comment.content_version === editor.comment.content_version);
  const suggestionIsCurrent = (s: ReviewSuggestion, c: ReviewThreadComment) => canSuggest && s.comment_id === c.id &&
    !c.deleted && s.content_version === c.content_version && s.thread_revision === thread?.revision && !s.intent;

  return <div className="native-thread-body">
    {details.isPending && <p role="status">正在读取评论…</p>}
    {details.error && <p className="inline-error" role="alert">{fail(details.error)} <button type="button" className="text-link" onClick={() => {
      setPosition({ cursor: first, epoch: changed });
      if (!cursor.after) void details.refetch();
    }}>重新读取第一页</button></p>}
    {thread && details.isSuccess && <>
      {editable && <button type="button" className="button secondary small" onClick={() => mutation(thread.resolve_doer_id ? 'UNRESOLVE' : 'RESOLVE')}>
        {thread.resolve_doer_id ? '重新打开线程' : '标记已解决'}
      </button>}
      {details.data.comments.rows.map(comment => <article key={comment.id} className="native-line-comment">
        <header><strong>@{comment.user.login}</strong><time dateTime={comment.created_at}>{new Date(comment.created_at).toLocaleString('zh-CN')}</time>
          {comment.parent_id > 0 && <span>回复 #{comment.parent_id}</span>}</header>
        {comment.deleted ? <p className="muted">这条评论已删除。</p> : <AssistantMarkdown>{comment.body}</AssistantMarkdown>}
        {!comment.deleted && editable && <div className="collab-actions">
          <button type="button" className="text-link" onClick={() => setEditor({ action: 'REPLY', comment, text: '' })}>回复</button>
          {comment.user.id === me.user!.id && <>
            <button type="button" className="text-link" onClick={() => setEditor({ action: 'EDIT', comment, text: comment.body })}>编辑</button>
            <button type="button" className="text-link" onClick={() => mutation('DELETE', comment)}>删除</button>
          </>}
          {canSuggest && <button type="button" className="text-link" onClick={() => setEditor({ action: 'suggest', comment, text: '' })}>提议替换代码</button>}
        </div>}
      </article>)}
      {activeEditor && <div className="native-review-editor">
        <label>{editor.action === 'suggest' ? '替换内容' : editor.action === 'EDIT' ? '修改评论' : '回复内容'}
          <textarea value={editor.text} rows={4} maxLength={65536} disabled={locked} onChange={event => setEditor({ ...editor, text: event.target.value })} />
        </label>
        {editor.action === 'suggest' && <p className="muted">留空会建议删除所选行。</p>}
        <div className="collab-actions">
          <button type="button" className="button secondary" disabled={!editable || !reviewText(editor.text) ||
            editor.action === 'suggest' && !canSuggest || editor.action !== 'suggest' && !editor.text.trim()} onClick={submitEditor}>{previewLabel[editor.action]}</button>
          <button type="button" className="text-link" disabled={locked} onClick={() => setEditor(undefined)}>取消</button>
        </div>
      </div>}
      {(cursor.after > 0 || details.data.comments.next !== null) && <div className="collab-actions">
        {cursor.after > 0 && <button type="button" className="text-link" onClick={() => setPosition({ cursor: first, epoch: changed })}>返回第一批评论</button>}
        {details.data.comments.next !== null && <button type="button" className="text-link" onClick={() =>
          setPosition({ cursor: { after: details.data.comments.next!, revision: thread.revision }, epoch: changed })}>下一批评论</button>}
      </div>}
      <details open={showSuggestions} onToggle={event => setShowSuggestions(event.currentTarget.open)}>
        <summary>代码建议</summary>
        {showSuggestions && <div className="native-suggestions">
          {suggestions.isPending && <p role="status">正在读取代码建议…</p>}
          {suggestions.error && <p className="inline-error" role="alert">{fail(suggestions.error)} <button type="button" className="text-link" onClick={() => {
            setSuggestionPosition({ cursor: first, epoch: changed });
            if (!suggestionCursor.after) void suggestions.refetch();
          }}>重新读取建议</button></p>}
          {suggestions.isSuccess && !suggestions.data.rows.length && <p className="muted">当前暂无代码建议。</p>}
          {suggestions.isSuccess && suggestions.data.rows.map(s => <article key={s.id} className="native-suggestion">
            <p><strong>建议 #{s.id}</strong> · 评论 #{s.comment_id}</p>
            {s.replacement ? <pre><code>{s.replacement}</code></pre> : <p>删除所选行</p>}
            {s.intent ? <>
              <p>{intentStatus(s.intent)} · 结果提交 <code>{s.intent.new_head.slice(0, 12)}</code></p>
              {s.intent.state === 'PUBLISHING' && !locked && <button type="button" className="button secondary small" onClick={() =>
                stage({ kind: 'recover', thread, intent: s.intent! })}>核对发布状态</button>}
            </> : (() => {
              const comment = details.data.comments.rows.find(c => c.id === s.comment_id);
              return comment && canApply && suggestionIsCurrent(s, comment) ?
                <button type="button" className="button secondary small" onClick={() => stage({ kind: 'apply', thread, comment, suggestion: s })}>核对并应用建议</button> :
                <p className="muted">应用时需要来源分支写入权限，以及本页有效的原评论和版本。</p>;
            })()}
          </article>)}
          {suggestions.isSuccess && (suggestions.data.next !== null || suggestionCursor.after > 0) && <div className="collab-actions">
            {suggestionCursor.after > 0 && <button type="button" className="text-link" onClick={() => setSuggestionPosition({ cursor: first, epoch: changed })}>返回第一批建议</button>}
            {suggestions.data.next !== null && <button type="button" className="text-link" onClick={() =>
              setSuggestionPosition({ cursor: { after: suggestions.data.next!, revision: thread.revision }, epoch: changed })}>下一批建议</button>}
          </div>}
        </div>}
      </details>
    </>}
  </div>;
}
