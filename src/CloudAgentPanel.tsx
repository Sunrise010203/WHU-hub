import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery } from '@tanstack/react-query';
import type { AgentTask, MeResponse, Repository } from '../shared/contracts';
import { API, ApiFailure, post, request } from './api';

const descriptions = {
  queued: '排队中', running: '处理中', proposal: '提案已生成', failed: '处理失败', cancelled: '已取消',
  publishing: '正在发布', reconciling: '正在核对发布回执', uncertain: '发布待核对（不会重发）',
  published: '原生草稿 PR 已确认',
  reviewed: '审查评论已确认', 'no-findings': '未发布：没有可核验的审查建议',
};
const reasons: Record<string, string> = {
  VERIFICATION_NOT_REQUESTED: '未请求隔离测试。', VERIFIER_UNAVAILABLE: '隔离验证不可用，未执行本机测试。',
  DRAFT_PUBLICATION_UNAVAILABLE: '隔离测试通过，未获得自动发布条件；只保留提案。',
  VERIFICATION_FAILED: '隔离测试未通过。', NO_USABLE_EVIDENCE: '没有可用的文本行证据。',
  REVIEW_WRITE_UNCONFIRMED: '请在 PR 审查记录核对；系统不会重新提交。',
  DRAFT_WRITE_UNCONFIRMED: '请在代码服务核对任务分支和草稿 PR；系统不会重新提交。',
  CLOUD_AGENT_CHANGED: '仓库、策略或选定版本发生变化，任务未继续。',
};
interface Job {
  id: string; number: number; kind: 'issue' | 'review'; state: keyof typeof descriptions; reason?: string;
  baseSha: string; headSha?: string; reviewId?: number; pullNumber?: number;
  proposal?: Pick<AgentTask, 'summary' | 'changes' | 'digest' | 'verification'>;
}
interface Status {
  policy: { revision: number; issues: boolean; reviews: boolean; drafts: boolean }; mayDelegate: boolean; isolatedVerification: boolean;
  mayConfigure?: boolean; issueReady?: boolean; reviewReady?: boolean; draftReady?: boolean; draftPublication: boolean; items: Job[];
}
interface Preview { preview: string; baseSha: string; issueVersion: string; tests: string[]; modelOrigin: string; verifierOrigin: string | null; draftPublication: boolean }
const rootFor = (repo: number) => API + '/repos/' + repo + '/cloud-agent';
function useCloud(me: MeResponse, repo: Repository) {
  return useQuery({
    queryKey: ['cloud-agent', me.user!.id, repo.id],
    queryFn: ({ signal }) => request<Status>(rootFor(repo.id), signal),
    enabled: !!me.collaborationFeatures?.cloudAgent && repo.permissions.write && !repo.archived,
    retry: false,
  });
}
export function CloudIssueLink({ me, repo, number }: { me: MeResponse; repo: Repository; number: number }) {
  const state = useCloud(me, repo);
  return state.data?.mayDelegate ? <Link className="button secondary" to={'/repo/' + repo.id + '/agent?cloudIssue=' + number + '#cloud-agent'}>云端委派此 Issue</Link> : null;
}
export default function CloudAgentPanel({ me, repo }: { me: MeResponse; repo: Repository }) {
  const [query] = useSearchParams(), [issue, setIssue] = useState(query.get('cloudIssue') || ''), [base, setBase] = useState(repo.defaultBranch);
  const [instruction, setInstruction] = useState(''), [paths, setPaths] = useState(''), [verify, setVerify] = useState(false);
  const [publishDraft, setPublishDraft] = useState(false);
  const [selected, setSelected] = useState<string | null>(null), [confirm, setConfirm] = useState(false);
  const root = rootFor(repo.id), status = useCloud(me, repo);
  const selection = { number: Number(issue), base, instruction, paths: paths.split('\n').map(p => p.trim()).filter(Boolean), verify, publish: verify && publishDraft };
  const selectionKey = JSON.stringify(selection);
  const mutate = useMutation({ mutationFn: ({ path, payload }: { path: string; payload: unknown }) => post<Status['policy'] | Job>(root + path, me.csrfToken, payload),
    onSuccess: result => { if ('id' in result) setSelected(result.id); setConfirm(false); void status.refetch(); if (selected) void job.refetch(); } });
  const preview = useMutation({ mutationFn: async (input: typeof selection) => ({
    selection: JSON.stringify(input), value: await post<Preview>(root + '/issue-preview', me.csrfToken, input),
  }), onMutate: () => setConfirm(false) });
  const approved = preview.data?.selection === selectionKey ? preview.data.value : undefined;
  const job = useQuery({
    queryKey: ['cloud-agent-task', me.user!.id, repo.id, selected], enabled: !!selected && !!status.data,
    queryFn: ({ signal }) => request<Job>(root + '/tasks/' + selected, signal),
    refetchInterval: q => q.state.data && ['queued', 'running', 'publishing', 'reconciling'].includes(q.state.data.state) ? 2000 : false,
  });
  const data = status.data, item = job.data, error = status.error || mutate.error || preview.error || job.error;
  if (!data && (!error || error instanceof ApiFailure && error.status === 404)) return null;
  return <section id="cloud-agent" className="collab-section">
    <h2>云端任务</h2>
    <p className="collab-notice">提交后由服务端处理，可以关闭编辑器或网页。Issue 委派默认只留提案；单独授权且隔离测试通过后才可创建草稿 PR。自动审查只发评论，不批准、不合并。</p>
    {data?.mayConfigure && <details className="collab-card">
      <summary>仓库自动化设置</summary>
      <p>启用后，服务端可为已确认的 Issue 任务或同仓 PR 向已配置模型发送允许的文本。两项独立关闭或启用。</p>
      <form key={data.policy.revision} className="collab-form" onSubmit={e => {
        e.preventDefault();
        const form = new FormData(e.currentTarget);
        mutate.mutate({ path: '/policy', payload: { revision: data.policy.revision,
          issues: data.issueReady ? form.has('issues') : false, reviews: data.reviewReady ? form.has('reviews') : false,
          drafts: !!data.draftReady && form.has('issues') && form.has('drafts'), consent: true } });
      }}>
        <label className="collab-checkbox"><input type="checkbox" name="issues" defaultChecked={data.policy.issues} disabled={!data.issueReady} />开放 Issue 云端委派{!data.issueReady && '（服务未配置）'}</label>
        <label className="collab-checkbox"><input type="checkbox" name="drafts" defaultChecked={data.policy.drafts} disabled={!data.draftReady} />允许 Issue 委派创建原生草稿 PR{!data.draftReady && '（仅支持配置隔离测试和发布机器人的私有仓库）'}</label>
        <label className="collab-checkbox"><input type="checkbox" name="reviews" defaultChecked={data.policy.reviews} disabled={!data.reviewReady} />启用同仓 PR 自动审查{!data.reviewReady && (repo.visibility !== 'private' ? '（仅支持私有仓库）' : '（服务未配置）')}</label>
        <label className="collab-checkbox"><input type="checkbox" required />确认策略及模型外发范围</label>
        <button className="button secondary" disabled={mutate.isPending}>保存仓库策略</button>
      </form>
    </details>}
    {data?.mayDelegate && <form className="collab-form wide" onSubmit={e => { e.preventDefault(); preview.mutate(selection); }}>
      <label>Issue 编号<input type="number" required min="1" value={issue} onChange={e => setIssue(e.target.value)} /></label>
      <label>目标分支<input required maxLength={256} value={base} onChange={e => setBase(e.target.value)} /></label>
      <label>任务说明<textarea required maxLength={2000} value={instruction} onChange={e => setInstruction(e.target.value)} /></label>
      <label>允许修改的文件（每行一个，最多 8 个）<textarea required value={paths} onChange={e => setPaths(e.target.value)} /></label>
      {data.isolatedVerification && <label className="collab-checkbox"><input type="checkbox" checked={verify} onChange={e => setVerify(e.target.checked)} />执行此仓库获准的隔离测试</label>}
      {data.draftPublication && verify && <label className="collab-checkbox"><input type="checkbox" checked={publishDraft} onChange={e => setPublishDraft(e.target.checked)} />隔离测试通过后，允许创建独立任务分支和草稿 PR</label>}
      <button className="button secondary" disabled={preview.isPending || mutate.isPending}>预览委派</button>
    </form>}
    {approved && <div className="collab-form wide" key={approved.preview}>
      <p>Issue #{issue} · <code>{base}</code> · 基线 <code>{approved.baseSha}</code></p>
      <p>模型：{approved.modelOrigin}（任务、Issue 摘要和所选安全文本）</p>
      {approved.verifierOrigin && <p>隔离服务：{approved.verifierOrigin}（经过敏感路径和凭据检查的文本快照） · 测试：{approved.tests.join('、')}</p>}
      {selection.publish && !approved.draftPublication && <p>当前范围或代码服务不支持自动草稿发布，本次只保留提案。</p>}
      <label className="collab-checkbox"><input type="checkbox" checked={confirm} onChange={e => setConfirm(e.target.checked)} />
        {approved.draftPublication ? '同意以上数据范围及所选测试，并授权通过后创建任务分支和草稿 PR，不修改目标分支' : '同意以上数据范围及所选测试；不授权自动发布'}
      </label>
      <button className="button primary" disabled={!confirm || mutate.isPending} onClick={() => mutate.mutate({ path: '/issues', payload: { selection, preview: approved.preview, confirm: true } })}>确认并排队</button>
    </div>}
    {data && <div className="collab-section">
      <h3>任务记录</h3>
      <button className="button secondary" onClick={() => { void status.refetch(); if (selected) void job.refetch(); }}>刷新</button>
      {!data.items.length && <p className="muted">暂无云端任务。</p>}
      <ul>{data.items.map(v => <li key={v.id}><button className="button secondary" onClick={() => setSelected(v.id)}>{v.kind === 'issue' ? 'Issue' : 'PR'} #{v.number} · {descriptions[v.id === item?.id ? item.state : v.state]}</button></li>)}</ul>
    </div>}
    {item && <section className="collab-card" aria-live="polite">
      <h3>{descriptions[item.state]}</h3>
      <p>基线 <code>{item.baseSha}</code>{item.headSha && <> · PR 版本 <code>{item.headSha}</code></>}</p>
      {item.reason && <p>{reasons[item.reason] || (item.state === 'failed' ? '当前任务未完成，请核对仓库权限、版本及服务配置。' : item.reason)}</p>}
      {item.kind === 'review' && <Link to={'/repo/' + repo.id + '/pulls/' + item.number}>查看 PR #{item.number} 的审查记录</Link>}
      {item.pullNumber && <Link to={'/repo/' + repo.id + '/pulls/' + item.pullNumber}>查看草稿 PR #{item.pullNumber}</Link>}
      {item.proposal && <>
        <p>{item.proposal.summary}</p>
        {item.proposal.verification && <p>{item.proposal.verification.message}</p>}
        {item.proposal.changes.map(change => <details key={change.path}><summary>{change.path}</summary>
          <div className="agent-diff"><div><h4>修改前</h4><pre>{change.before ?? '（新增文件）'}</pre></div><div><h4>修改后</h4><pre>{change.after ?? '（删除文件）'}</pre></div></div>
        </details>)}
      </>}
      {item.kind === 'issue' && ['queued', 'running'].includes(item.state) && <button className="button secondary" disabled={mutate.isPending} onClick={() => mutate.mutate({ path: '/tasks/' + item.id + '/cancel', payload: {} })}>取消任务</button>}
    </section>}
    {error && <p className="inline-error" role="alert">{error.message}</p>}
  </section>;
}
