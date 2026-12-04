import { useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { MeResponse, PageResult, PullRequest, Repository, Review } from '../shared/contracts';
import type { IsolatedReviewContext, IsolatedReviewInput, IsolatedReviewPreview, IsolatedReviewResult } from '../shared/isolated-pull-review';
import { API, post, request } from './api';
import { useWorkflowWrite, WorkflowRecovery } from './workflow-write';

export default function PullDecisionForm({ me, repo, pr }: { me: MeResponse; repo: Repository; pr: PullRequest }) {
  const path = `/repos/${repo.id}/pulls/${pr.number}`, endpoint = path + '/isolated-review';
  const [event, setEvent] = useState<IsolatedReviewInput['event']>('COMMENT'), [body, setBody] = useState('');
  const [preview, setPreview] = useState<{ revision: string; input: IsolatedReviewInput } | null>(null);
  const [reading, setReading] = useState(false), [error, setError] = useState(''), [saved, setSaved] = useState(false);
  const lock = useRef(false);
  const client = useQueryClient(), write = useWorkflowWrite(me, repo.id, 'isolated-review-' + pr.number);
  const context = useQuery({ queryKey: ['collaboration', me.user!.id, endpoint, pr.headSha, pr.baseSha],
    queryFn: ({ signal }) => request<IsolatedReviewContext>(API + endpoint + '/context', signal), retry: false });
  const current = context.data;
  const ready = current?.number === pr.number && current.baseRepoId === repo.id && current.headRepoId === pr.headRepoId && current.baseSha === pr.baseSha && current.headSha === pr.headSha && current.capability === 'isolated-review-v2';
  const refresh = () => { void client.invalidateQueries({ queryKey: ['collaboration', me.user!.id] }); };
  async function prepare() {
    if (!ready || lock.current || write.pending) return;
    lock.current = true; setReading(true); setError(''); setSaved(false);
    const input: IsolatedReviewInput = {
      pullRequestId: current.pullRequestId, headRepoId: current.headRepoId, baseBranch: current.baseBranch, headBranch: current.headBranch,
      baseSha: current.baseSha, headSha: current.headSha, event, body: body.trim(), comments: [],
    };
    try {
      const value = await post<IsolatedReviewPreview>(API + endpoint + '/preview', me.csrfToken, input);
      if (value.number !== pr.number || value.baseRepoId !== repo.id || value.pullRequestId !== input.pullRequestId || !/^[a-f0-9]{64}$/.test(value.revision)) throw Error('审核预览与当前版本不符，请重新读取。');
      setPreview({ revision: value.revision, input });
    } catch (failure) { setError(failure instanceof Error ? failure.message : '无法预览审核。'); }
    finally { lock.current = false; setReading(false); }
  }
  async function submit() {
    if (!preview || !ready) return;
    const value = await write.run<IsolatedReviewResult>(endpoint, { ...preview.input, expectedRevision: preview.revision, confirm: true, nonAtomic: true },
      { operation: 'review', number: pr.number, headSha: pr.headSha, name: '#' + pr.number + ' · ' + pr.headSha.slice(0, 8) },
      result => result.submitted === true && result.number === pr.number && result.baseRepoId === repo.id && result.headRepoId === pr.headRepoId && result.pullRequestId === preview.input.pullRequestId && result.headSha === pr.headSha && result.event === preview.input.event && result.commitBound === true && result.commentsCount === 0);
    setPreview(null);
    if (value) { setBody(''); setSaved(true); refresh(); }
  }
  return <div className="pull-decision">
    {context.isPending ? <p role="status">正在核对审核权限和版本…</p> : !ready && <p className="muted">{context.error?.message || '审核版本已变化，请刷新当前记录。'} <button type="button" className="text-link" onClick={() => void context.refetch()}>重新读取</button></p>}
    {ready && <form className="collab-form wide" onSubmit={e => { e.preventDefault(); if (preview) void submit(); else void prepare(); }}>
      <fieldset className="workflow-fields" disabled={reading || write.busy || !!write.pending}>
        <label>审核结论<select aria-label="审核结论" value={event} disabled={!!preview} onChange={e => { setEvent(e.target.value as typeof event); setSaved(false); }}>
          <option value="COMMENT">仅评论</option>{pr.author.id !== me.user!.id && <><option value="APPROVED">批准</option><option value="REQUEST_CHANGES">要求修改</option></>}
        </select></label>
        <label>审核意见<textarea maxLength={10000} rows={4} value={body} readOnly={!!preview} onChange={e => { setBody(e.target.value); setSaved(false); }} required={event !== 'APPROVED'} /></label>
        {preview && <p className="collab-notice">意见将记入审核 #{pr.number} 的版本 <code>{pr.headSha.slice(0, 12)}</code>。</p>}
        <div className="collab-actions"><button className="button primary" disabled={event !== 'APPROVED' && !body.trim()}>{reading || write.busy ? '请稍候…' : preview ? '确认提交审核意见' : '核对审核意见'}</button>{preview && <button type="button" className="button secondary" onClick={() => setPreview(null)}>继续编辑</button>}</div>
      </fieldset>
    </form>}
    {(error || write.error) && <p className="inline-error" role="alert">{error || write.error}</p>}
    {saved && <p className="collab-notice" role="status">审核意见已记录。</p>}
    <WorkflowRecovery write={write} noun="审核" after={refresh} read={async target => {
      const values = await request<PageResult<Review>>(API + path + '/reviews?page=1');
      const count = values.items.filter(item => item.author.id === me.user!.id && item.commitSha === target.headSha).length;
      return `此版本的首页记录中有 ${count} 条你的意见。请核对时间和内容${values.hasMore ? '，并在审核进度查看后续记录' : ''}。`;
    }} />
  </div>;
}
