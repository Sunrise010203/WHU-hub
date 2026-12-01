import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Circle, Clock3, GitMerge, GitPullRequest, RotateCcw } from 'lucide-react';
import type { AutoPrState, Comment, MeResponse, PageResult, PullRequest, Repository, Review } from '../shared/contracts';
import { API, request } from './api';
import AssistantMarkdown from './AssistantMarkdown';
import type { DiscussionWrite } from './discussion-write';

const conclusions: Record<string, string> = { APPROVED: '批准', REQUEST_CHANGES: '要求修改', COMMENT: '审核留言' };
const isDecision = (review: Review) => review.state === 'APPROVED' || review.state === 'REQUEST_CHANGES';
const revisionNote = (head: string) => `已更新送审内容，请复审本次提交。\n\n版本：\`${head}\``;
export function pullDecisions(items: Review[], head: string) {
  const latest = new Map<string, Review>();
  for (const item of [...items].sort((first, second) => first.createdAt.localeCompare(second.createdAt) || first.id - second.id)) {
    if (isDecision(item)) latest.set(`${item.author.id}:${item.commitSha}`, item);
  }
  const decisions = [...latest.values()].sort((first, second) => second.createdAt.localeCompare(first.createdAt) || second.id - first.id);
  return {
    approved: decisions.some(item => item.commitSha === head && !item.dismissed && !item.stale && item.state === 'APPROVED'),
    rejected: decisions.find(item => item.commitSha === head && !item.dismissed && !item.stale && item.state === 'REQUEST_CHANGES'),
    priorRejection: decisions.find(item => /^[a-f0-9]{40}$/.test(item.commitSha) && item.commitSha !== head && !item.dismissed && item.state === 'REQUEST_CHANGES'),
  };
}

export function usePullReviewHistory(me: MeResponse, repo: Repository, pr: PullRequest) {
  return useQuery({ queryKey: ['collaboration', me.user!.id, 'review-progress', repo.id, pr.number, pr.headSha], queryFn: async ({ signal }) => {
    const items: Review[] = [];
    for (let page = 1; page <= 10; page++) {
      const result = await request<PageResult<Review>>(`${API}/repos/${repo.id}/pulls/${pr.number}/reviews?page=${page}`, signal);
      items.push(...result.items);
      if (!result.hasMore) return { items, complete: true };
    }
    return { items, complete: false };
  } });
}

function Time({ value }: { value?: string }) {
  if (!value || !Number.isFinite(Date.parse(value))) return null;
  return <time dateTime={value}>{new Date(value).toLocaleString('zh-CN')}</time>;
}

export default function PullReviewProgress({ me, repo, pr, documents, history, operation }: {
  me: MeResponse; repo: Repository; pr: PullRequest; documents: boolean;
  history: ReturnType<typeof usePullReviewHistory>; operation: DiscussionWrite;
}) {
  const [savedNote, setSavedNote] = useState<{ head: string; comment: Comment } | null>(null);
  const client = useQueryClient();
  const items = history.data?.items ?? [], { approved, rejected, priorRejection } = pullDecisions(items, pr.headSha);
  const author = pr.author.id === me.user!.id;
  const canRevise = author && repo.permissions.write && !pr.merged && !repo.archived;
  const oldRejection = !rejected && !!priorRejection;
  const target = documents ? '采用新版' : '合并到目标分支';
  const status = pr.merged ? (documents ? '已采用新版' : '已合并到 ' + pr.base) : pr.state === 'closed' ? '审核已关闭' :
    history.isError || !history.data?.complete ? '待核对审核结论' : rejected ? '需要修改' : approved ? '已有批准，等待'+target : oldRejection ? '新版等待复审' : '等待审核';
  const auto = useQuery({ queryKey: ['collaboration', me.user!.id, 'review-auto-target', repo.id, pr.number, pr.headSha], queryFn: ({ signal }) => request<AutoPrState>(`${API}/repos/${repo.id}/auto-pr`, signal),
    enabled: !!rejected && canRevise && documents && me.mode === 'gitea', retry: false });
  const sameAuto = auto.data?.pull?.number === pr.number && auto.data.draftSha === pr.headSha && auto.data.appendSupported;
  const reviewUrl = repo.htmlUrl ? `${repo.htmlUrl.replace(/\/$/, '')}/pulls/${pr.number}` : '';
  const uploadUrl = `/repo/${repo.id}/upload?${new URLSearchParams({ view: 'documents', revisionOf: String(pr.number) })}`;
  const snapshotUrl = `/repo/${repo.id}?${new URLSearchParams({ ref: pr.headSha, view: documents ? 'documents' : 'code' })}`;
  const note = revisionNote(pr.headSha);
  const canNote = canRevise && oldRejection && !approved && pr.state === 'open' && history.data?.complete === true;
  const hasRevisionHistory = items.some(item => item.state === 'REQUEST_CHANGES');
  const noteHistory = useQuery({ queryKey: ['review-resubmission-note', me.user!.id, repo.id, pr.number, pr.headSha], enabled: hasRevisionHistory, retry: false,
    queryFn: async ({ signal }) => {
      const items = new Map<number, { head: string; comment: Comment }>();
      for (let page = 1; page <= 10; page++) {
        const result = await request<PageResult<Comment>>(`${API}/repos/${repo.id}/pulls/${pr.number}/comments?page=${page}`, signal);
        for (const comment of result.items) {
          const head = comment.body.match(/[a-f0-9]{40}(?=`$)/)?.[0];
          if (head && comment.author.id === pr.author.id && comment.body === revisionNote(head)) items.set(comment.id, { head, comment });
        }
        if (!result.hasMore) return { items: [...items.values()], complete: true };
      }
      return { items: [...items.values()], complete: false };
    } });
  const noteItems = noteHistory.data?.items ?? [];
  const revisionEvents = savedNote && !noteItems.some(item => item.comment.id === savedNote.comment.id) ? [...noteItems, savedNote] : noteItems;
  const noteRecord = revisionEvents.find(item => item.head === pr.headSha)?.comment;
  const entries = [
    ...items.map(review => ({ kind: 'review' as const, date: review.createdAt, id: review.id, review })),
    ...revisionEvents.map(({ head, comment }) => ({ kind: 'revision' as const, date: comment.createdAt, id: comment.id, head, comment })),
  ].sort((first, second) => first.date.localeCompare(second.date) || first.id - second.id);
  return <section className="review-progress" aria-label="审核进度">
    <div className="review-progress-summary"><div><h3>审核进度</h3><span className="review-current" data-kind={pr.merged ? 'done' : rejected ? 'changes' : 'pending'} aria-live="polite">{pr.merged ? <Check size={15} /> : rejected ? <RotateCcw size={15} /> : <Clock3 size={15} />}{status}</span></div><div><Link to={snapshotUrl} className="text-link">查看送审版本 <code>{pr.headSha.slice(0, 8)}</code></Link><button type="button" className="text-link" disabled={history.isFetching || operation.busy} onClick={() => { void client.invalidateQueries({ queryKey: ['collaboration', me.user!.id, `/repos/${repo.id}/pulls/${pr.number}`] }); void history.refetch(); if (canNote) void noteHistory.refetch(); }}>刷新审核进度</button></div></div>
    {rejected && !pr.merged && <div className="review-next"><strong>最新修改意见 · {rejected.author.name}</strong><Time value={rejected.createdAt} /><div className="collab-markdown"><AssistantMarkdown>{rejected.body || '审核记录没有附上说明，请向审核人确认。'}</AssistantMarkdown></div>
      {canRevise && <><p>{pr.state === 'closed' ? '先重新打开原审核，再将修改提交到原来的来源分支。' : '按意见修改文件，将新版提交到原来的来源分支，原审核记录会保留。'}</p>
        <div className="collab-actions">{sameAuto && <Link className="button primary" to={uploadUrl}>上传修订并重新送审</Link>}{reviewUrl && <a className="button secondary" href={reviewUrl} target="_blank" rel="noreferrer">在协作空间更新原分支</a>}</div>
        {me.mode === 'demo' && <p className="muted">真实修订需要连接 Gitea。</p>}
      </>}
    </div>}
    {canNote && <div className="review-next"><strong>新版已进入原审核</strong><p>核对当前版本后，可以把复审说明留在原审核讨论中。</p>
      {noteHistory.isError || noteHistory.data?.complete === false && !noteRecord ? <p className="muted">暂时无法确认此版本是否已有复审说明，请先核对原讨论。</p>
        : <button type="button" className="button secondary" disabled={operation.locked || noteHistory.isFetching || !!noteRecord} onClick={() => void operation.run('comment', { body: note }, value => { if ('id' in value) setSavedNote({ head: pr.headSha, comment: value }); void noteHistory.refetch(); })}>{noteRecord ? '已留下复审说明' : '提交复审说明'}</button>}
    </div>}
    {history.isError ? <p className="inline-error" role="alert">读取审核记录失败。 <button type="button" className="text-link" onClick={() => void history.refetch()}>重新读取</button></p> : history.isPending ? <p role="status">正在读取审核记录…</p> : null}
    {documents && !pr.merged && pr.state === 'open' && !rejected && !oldRejection && <p className="muted">这次修改仍在审核中，尚未替换当前版本。</p>}
    {documents && pr.merged && <p className="muted">这次修改已采用，仍可从项目版本查看旧文件。</p>}
    <ol className="review-timeline" aria-label="审核时间线">
      <li><GitPullRequest size={16} aria-hidden="true" /><div><strong>提交审核 · {pr.author.name}</strong><Time value={pr.createdAt} /></div></li>
      {entries.map(entry => {
        if (entry.kind === 'revision') return <li key={'revision-' + entry.id}><RotateCcw size={15} aria-hidden="true" /><div><strong>提交复审说明 · {entry.comment.author.name}</strong><Time value={entry.date} /><small>送审版本 <code>{entry.head.slice(0, 8)}</code></small></div></li>;
        const item = entry.review;
        return <li key={'review-' + entry.id}><Circle size={13} aria-hidden="true" /><div><strong>{conclusions[item.state] || '审核记录'} · {item.author.name}</strong><Time value={item.createdAt} />{item.commitSha && <small><code>{item.commitSha.slice(0, 8)}</code>{item.dismissed ? ' · 已撤销' : item.stale || item.commitSha !== pr.headSha ? ' · 早期版本' : ' · 当前版本'}</small>}{item.body && item.id !== rejected?.id && <div className="collab-markdown"><AssistantMarkdown>{item.body}</AssistantMarkdown></div>}</div></li>;
      })}
      {pr.merged ? <li><GitMerge size={16} aria-hidden="true" /><div><strong>{documents ? '新版采用完成' : '合并完成'}{pr.mergedBy ? ` · ${pr.mergedBy.name}` : ''}</strong><Time value={pr.mergedAt} /></div></li> : pr.state === 'closed' ? <li><Circle size={13} aria-hidden="true" /><div><strong>审核已关闭</strong><Time value={pr.closedAt} /></div></li> : !rejected && <li><Clock3 size={15} aria-hidden="true" /><div><strong>{oldRejection && !approved ? '新版已送审' : status}</strong>{oldRejection && <small>送审版本 <code>{pr.headSha.slice(0, 8)}</code></small>}</div></li>}
    </ol>
    {history.data?.complete && !items.length && <p className="muted">暂无审核记录。</p>}
    {history.data && !history.data.complete && <p className="muted">这里只显示已读取的前 200 条记录。{reviewUrl && <a href={reviewUrl} target="_blank" rel="noreferrer">在协作空间查看完整记录</a>}</p>}
  </section>;
}
