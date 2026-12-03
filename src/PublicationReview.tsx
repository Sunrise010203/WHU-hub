import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { API, post, request } from './api';
import type { FileResponse, MeResponse, Repository, TreeResponse } from '../shared/contracts';
import { publicationStages, publicationStageLabels, type GovernanceAccount, type GovernanceRepository, type PublicationEvent,
  type PublicationHistory, type PublicationQueueItem, type PublicationReview, type PublicationStatus } from '../shared/publication-review';
import './publication-review.css';

const labels: Record<PublicationStatus, string> = { pending: '待审核', rejected: '已驳回', approved: '已通过', publishing: '待核对发布结果', published: '已公开发布' };
const historyPath = (id: number) => `${API}/repos/${id}/publish-reviews`;
const date = (value: string) => new Date(value).toLocaleString('zh-CN');
const errorText = (error: unknown) => error instanceof Error && <p className="inline-error" role="alert">{error.message}</p>;
const phaseLabel = (review: PublicationReview) => review.workflow && review.status === 'pending' ? publicationStageLabels[review.workflow.stage] : labels[review.status];

function PublicationTimeline({ review, events }: { review: PublicationReview; events: PublicationEvent[] }) {
  const workflow = review.workflow;
  if (!workflow) return null;
  const submitted = events.find(event => event.status === 'pending' && !event.decision);
  const published = events.find(event => event.status === 'published');
  return <ol className="publication-timeline" aria-label="发布审核进度">
    <li data-state="done">
      <div><strong>提交申请</strong><span>已提交</span></div>
      {submitted && <small>{submitted.actor.login} · <time dateTime={submitted.at}>{date(submitted.at)}</time></small>}
    </li>
    {publicationStages(!!review.source).map(stage => {
      const event = events.find(item => item.stage === stage && item.decision);
      const current = review.status === 'pending' && workflow.stage === stage;
      const state = event?.decision === 'rejected' ? 'rejected' : event ? 'done' : current ? 'current' : 'waiting';
      return <li key={stage} data-state={state} aria-current={current ? 'step' : undefined}>
        <div><strong>{publicationStageLabels[stage]}</strong><span>{state === 'rejected' ? '已驳回' : state === 'done' ? '已通过' : current ? '当前环节' : '待开始'}</span></div>
        {event && <small>{event.actor.login} · <time dateTime={event.at}>{date(event.at)}</time></small>}
        {event?.comment && <p>{event.comment}</p>}
      </li>;
    })}
    <li data-state={published ? 'done' : review.status === 'approved' || review.status === 'publishing' ? 'current' : 'waiting'}
      aria-current={['approved', 'publishing'].includes(review.status) ? 'step' : undefined}>
      <div><strong>校内发布</strong><span>{published ? '已发布' : review.status === 'publishing' ? '待核对发布结果' : review.status === 'approved' ? '等待发布' : '未发布'}</span></div>
      {published && <small>{published.actor.login} · <time dateTime={published.at}>{date(published.at)}</time></small>}
    </li>
  </ol>;
}

function ReviewHistory({ history }: { history: PublicationHistory }) {
  if (!history.reviews.length) return <p>暂无审核记录。</p>;
  return <div className="collab-list publication-ledger">
    {history.reviews.map((review, index) => <details key={review.id}>
      <summary>第 {history.reviews.length - index} 轮 · {phaseLabel(review)}</summary>
      <code>{review.commit}</code>
      <ul>{history.events.filter(event => event.reviewId === review.id).map((event, index) => <li key={`${event.at}:${index}`}>
        {event.stage && event.decision ? `${publicationStageLabels[event.stage]} · ${labels[event.decision]}` :
          event.stage ? '进入多级审核' : labels[event.status]} · {event.actor.login} · {date(event.at)} {event.comment && `· ${event.comment}`}
      </li>)}</ul>
    </details>)}
  </div>;
}

export function PublicationReviewPage({ me, repo }: { me: MeResponse; repo: Repository }) {
  const [sourceId, setSourceId] = useState('');
  const client = useQueryClient();
  const key = ['publication-history', me.user!.id, repo.id];
  const path = historyPath(repo.id);
  const history = useQuery({ queryKey: key, queryFn: ({ signal }) => request<PublicationHistory>(path, signal) });
  const head = useQuery({
    queryKey: ['publication-head', me.user!.id, repo.id, repo.defaultBranch],
    queryFn: ({ signal }) => request<TreeResponse>(`${API}/repos/${repo.id}/tree?ref=${encodeURIComponent(repo.defaultBranch)}`, signal),
    enabled: history.data?.canSubmit === true,
  });
  const submit = useMutation({
    mutationFn: (body: { commit: string } | { sourceRepoId: string }) => post(path, me.csrfToken, body),
    onSuccess: () => { setSourceId(''); return client.invalidateQueries({ queryKey: key }); },
  });
  const latest = history.data?.reviews[0];
  const events = history.data?.events ?? [];
  const submitted = events.find(event => event.reviewId === latest?.id && event.status === 'pending');
  const recorded = (status: PublicationStatus) => events.find(event => event.reviewId === latest?.id && event.status === status);
  const decision = recorded('rejected') ?? recorded('approved');
  const published = recorded('published');
  return <section>
    <h2>发布审核</h2>
    {latest?.source ? <p>审核期间，校内用户继续读取已发布版本。</p>
      : !latest && me.collaborationFeatures?.publicationMultistage
        ? <p>提交默认分支后，依次由分团委、分党委和智慧校园部审核。</p>
        : <p>提交默认分支的代码申请校内发布。审核人员会按提交编号查看候选版本。</p>}
    {history.isPending && <p role="status">正在加载审核记录…</p>}
    {errorText(history.error)}
    {latest?.workflow ? <div className="publication-progress">
      <div className="publication-progress-heading"><h3>{latest.source ? '分支更新进度' : '首次发布进度'}</h3><code title={latest.commit}>{latest.commit.slice(0, 12)}</code></div>
      <PublicationTimeline review={latest} events={events.filter(event => event.reviewId === latest.id)} />
    </div> : history.data && <ol aria-label="发布审核进度">
      <li>提交申请 {submitted ? `· ${submitted.actor.login} · ${date(submitted.at)}` : '· 未提交'}</li>
      <li>待审核 {submitted && !decision ? '· 当前阶段' : submitted ? '· 已受理' : ''}</li>
      <li>审核决定 {decision && `· ${labels[decision.status]} · ${decision.actor.login} · ${date(decision.at)}`}</li>
      <li>公开发布 {published ? `· ${published.actor.login} · ${date(published.at)}` : latest?.status === 'publishing' ? '· 待核对发布结果' : '· 未发布'}</li>
    </ol>}
    {!latest?.workflow && decision?.status === 'rejected' && <p className="collab-notice">驳回意见：{decision.comment}</p>}
    {latest && history.data?.currentActions?.decide && latest.workflow?.stage === 'original_author' &&
      <ReviewDecision key={latest.id} me={me} review={{ ...latest, actions: history.data.currentActions }} embedded />}
    {history.data?.canSubmit && <div className="collab-form">
      <p>请确认仓库只有默认分支，未添加标签或直接协作者。审核覆盖该提交可达的代码历史。</p>
      {head.data && <p>候选版本 <code>{head.data.commitSha}</code></p>}
      {errorText(head.error)}{errorText(submit.error)}
      <button type="button" className="button primary" disabled={!head.data || submit.isPending}
        onClick={() => head.data && submit.mutate({ commit: head.data.commitSha })}>{latest?.status === 'rejected' ? '修改后重新提交' : '提交发布申请'}</button>
    </div>}
    {history.data?.canSubmitUpdate && <form className="collab-form" onSubmit={event => {
      event.preventDefault();
      submit.mutate({ sourceRepoId: sourceId });
    }}>
      <h3>申请更新已发布版本</h3>
      <p>在你拥有的私有候选仓库中基于当前已发布版本提交更新，保留同一段 Git 历史。审核期间，校内用户仍可读取已发布版本。</p>
      <label>私有候选仓库编号<input required inputMode="numeric" pattern="[1-9][0-9]*" value={sourceId} onChange={event => setSourceId(event.target.value)} /></label>
      {errorText(submit.error)}
      <button className="button primary" disabled={submit.isPending}>{latest?.status === 'rejected' ? '修改后重新提交更新' : '提交更新申请'}</button>
    </form>}
    {history.data && <><h3>审核台账</h3><ReviewHistory history={history.data} /></>}
  </section>;
}

function ReviewSnapshot({ me, review }: { me: MeResponse; review: PublicationReview }) {
  const [directory, setDirectory] = useState('');
  const [file, setFile] = useState('');
  const root = `${historyPath(review.repoId)}/${review.id}/snapshot`;
  const tree = useQuery({
    queryKey: ['publication-tree', me.user!.id, review.id, directory],
    queryFn: ({ signal }) => request<TreeResponse>(`${root}?${new URLSearchParams({ path: directory })}`, signal),
  });
  const preview = useQuery({
    queryKey: ['publication-file', me.user!.id, review.id, file],
    queryFn: ({ signal }) => request<FileResponse>(`${root}?${new URLSearchParams({ file })}`, signal),
    enabled: !!file,
  });
  return <section aria-label="候选代码快照">
    <h3>代码快照</h3>
    <p><code>{review.branch} / {review.commit}</code></p>
    {directory && <button type="button" className="button secondary" onClick={() => { setDirectory(directory.split('/').slice(0, -1).join('/')); setFile(''); }}>返回上一级</button>}
    {tree.isPending && <p role="status">正在读取目录…</p>}{errorText(tree.error)}
    <ul>{tree.data?.entries.map(item => <li key={item.path}>
      <button type="button" className="button secondary" disabled={item.type !== 'dir' && item.type !== 'file'} onClick={() => {
        if (item.type === 'dir') { setDirectory(item.path); setFile(''); }
        else setFile(item.path);
      }}>{item.name}{item.type === 'dir' && '/'}</button>
    </li>)}</ul>
    {file && <><h4>{file}</h4>{preview.isPending && <p role="status">正在读取文件…</p>}{errorText(preview.error)}
      {preview.data && (preview.data.content === null ? <p>此文件无法在线预览。</p> : <pre style={{ overflow: 'auto', maxHeight: '35vh' }}>{preview.data.content}</pre>)}</>}
  </section>;
}

function ReviewDecision({ me, review, embedded = false }: { me: MeResponse; review: PublicationQueueItem; embedded?: boolean }) {
  const [note, setNote] = useState('');
  const [snapshot, setSnapshot] = useState(false);
  const client = useQueryClient();
  const action = useMutation({
    mutationFn: (decision: 'approved' | 'rejected' | 'publish') => {
      const path = `${historyPath(review.repoId)}/${review.id}`;
      const workflow = review.workflow;
      return decision === 'publish'
        ? post(`${path}/publish`, me.csrfToken, workflow ? { commit: review.commit } : {})
        : post(`${path}/decision`, me.csrfToken, { decision, comment: note, ...(workflow && { stage: workflow.stage, commit: review.commit }) });
    },
    onSuccess: () => Promise.all([
      client.invalidateQueries({ queryKey: ['publication-queue'] }),
      client.invalidateQueries({ queryKey: ['publication-history'] }),
      client.invalidateQueries({ queryKey: ['repo'] }),
      client.invalidateQueries({ queryKey: ['repos'] }),
    ]),
  });
  const canDecide = review.actions?.decide ?? review.status === 'pending';
  const canReject = review.actions?.decide ?? review.status !== 'publishing';
  const canPublish = review.actions?.publish ?? ['approved', 'publishing'].includes(review.status);
  return <article className="collab-form publication-review-task">
    {embedded ? <h3>处理原创者审核</h3> : <><h2>{review.repository}</h2><p>申请人 {review.applicant.login} · {phaseLabel(review)}</p></>}
    {review.source && <p>私有候选 <code>{review.source.repository}/{review.source.branch}</code> · 已发布基准 <code>{review.source.baseCommit}</code></p>}
    {(review.actions?.snapshot ?? true) && <button type="button" className="button secondary" aria-expanded={snapshot} onClick={() => setSnapshot(!snapshot)}>{snapshot ? '收起代码快照' : '查看代码快照'}</button>}
    {snapshot && (review.actions?.snapshot ?? true) && <ReviewSnapshot me={me} review={review} />}
    {(canDecide || canReject) && <form onSubmit={event => { event.preventDefault(); if (!action.isPending && canReject && note.trim()) action.mutate('rejected'); }}>
      <label>审核意见<textarea value={note} maxLength={2000} onChange={event => setNote(event.target.value)} /></label>
      <div className="publication-decision-actions">
        {canDecide && <button type="button" className="button primary" disabled={action.isPending} onClick={() => action.mutate('approved')}>{review.workflow?.stage === 'smart_campus' ? '终审通过' : review.workflow ? '通过本环节' : '审核通过'}</button>}
        {canReject && <button type="submit" className="button secondary" disabled={action.isPending || !note.trim()}>驳回并提交意见</button>}
      </div>
    </form>}
    {canPublish && <button type="button" className="button primary" disabled={action.isPending} onClick={() => action.mutate('publish')}>{review.status === 'publishing' ? '核对并继续发布' : '公开发布审核版本'}</button>}
    {errorText(action.error)}
  </article>;
}

export function PublicationQueue({ me }: { me: MeResponse }) {
  const [pages, setPages] = useState<number[]>([]);
  const [repoInput, setRepoInput] = useState('');
  const [repoId, setRepoId] = useState('');
  const before = pages.at(-1);
  const enabled = me.collaborationFeatures?.publicationReview === true && me.roles?.isReviewer === true;
  const queue = useQuery({
    queryKey: ['publication-queue', me.user!.id, before],
    queryFn: ({ signal }) => request<{ items: PublicationQueueItem[]; next: number | null }>(`${API}/publication-reviews${before ? `?before=${before}` : ''}`, signal),
    enabled,
  });
  const history = useQuery({
    queryKey: ['publication-history', me.user!.id, 'reviewer', repoId],
    queryFn: ({ signal }) => request<PublicationHistory>(`${API}/publication-reviews/repositories/${repoId}`, signal),
    enabled: enabled && !!repoId,
  });
  if (!enabled) return <p role="alert">此页面需要发布审核权限。</p>;
  return <section className="collaboration">
    <Link to="/reviews" className="back-link">← 返回同伴修改审核</Link>
    <div className="page-heading"><h1>发布审核工作台</h1>{me.roles?.publicationReviewerStage && <p>{publicationStageLabels[me.roles.publicationReviewerStage]}</p>}</div>
    {queue.isPending && <p role="status">正在加载审核队列…</p>}{errorText(queue.error)}
    {queue.data?.items.length === 0 && <p>本页暂无待处理项目。</p>}
    {queue.data?.items.map(review => <ReviewDecision key={`${review.id}:${review.workflow?.stage}:${review.status}`} me={me} review={review} />)}
    {pages.length > 0 && <button type="button" className="button secondary" onClick={() => setPages(pages.slice(0, -1))}>上一页</button>}
    {queue.data?.next && <button type="button" className="button secondary" onClick={() => setPages([...pages, queue.data!.next!])}>下一页</button>}
    <section>
      <h2>仓库审核台账</h2>
      <form className="collab-form" onSubmit={event => { event.preventDefault(); setRepoId(repoInput); }}>
        <label>项目编号<input required inputMode="numeric" pattern="[1-9][0-9]*" value={repoInput} onChange={event => setRepoInput(event.target.value)} /></label>
        <button className="button secondary">查询审核记录</button>
      </form>
      {errorText(history.error)}
      {history.data && <ReviewHistory history={history.data} />}
    </section>
  </section>;
}

export function PlatformAdministration({ me }: { me: MeResponse }) {
  const [page, setPage] = useState(1);
  const [repoInput, setRepoInput] = useState('');
  const [repoId, setRepoId] = useState('');
  const [repoSearch, setRepoSearch] = useState('');
  const [repoPage, setRepoPage] = useState(1);
  const [user, setUser] = useState<GovernanceAccount>();
  const [reason, setReason] = useState('');
  const [repoReason, setRepoReason] = useState('');
  const enabled = me.collaborationFeatures?.platformAdministration === true && me.roles?.isAdmin === true;
  const client = useQueryClient();
  const accountKey = ['governance-users', me.user!.id, page];
  const repoKey = ['governance-repo', me.user!.id, repoId];
  const users = useQuery({ queryKey: accountKey, queryFn: ({ signal }) => request<{ items: GovernanceAccount[]; hasMore: boolean }>(`${API}/admin/users?page=${page}`, signal), enabled });
  const repositories = useQuery({
    queryKey: ['governance-repositories', me.user!.id, repoPage, repoSearch],
    queryFn: ({ signal }) => request<{ items: Pick<GovernanceRepository, 'id' | 'name'>[]; hasMore: boolean }>(
      `${API}/admin/repositories?${new URLSearchParams({ page: String(repoPage), q: repoSearch })}`, signal),
    enabled,
  });
  const project = useQuery({ queryKey: repoKey, queryFn: ({ signal }) => request<GovernanceRepository>(`${API}/admin/repositories/${repoId}`, signal), enabled: enabled && !!repoId });
  const accountAction = useMutation({
    mutationFn: (target: GovernanceAccount) => post<GovernanceAccount>(`${API}/admin/users/${target.id}/status`, me.csrfToken, { login: target.login, disabled: !target.prohibited, reason }),
    onSuccess: () => { setUser(undefined); setReason(''); return client.invalidateQueries({ queryKey: accountKey }); },
  });
  const repoAction = useMutation({
    mutationFn: (target: GovernanceRepository) => post<GovernanceRepository>(`${API}/admin/repositories/${target.id}/status`, me.csrfToken, { suspended: !target.suspended || target.suspensionState === 'suspending', reason: repoReason }),
    onSuccess: () => { setRepoReason(''); return client.invalidateQueries({ queryKey: repoKey }); },
  });
  if (!enabled) return <p role="alert">此页面仅限平台管理员访问。</p>;
  return <section className="collaboration">
    <div className="page-heading"><h1>平台管理后台</h1></div>
    <section>
      <h2>账号管理</h2>
      {users.isPending && <p role="status">正在加载账号…</p>}{errorText(users.error)}
      <ul>{users.data?.items.map(item => <li key={item.id}>{item.login} · {item.admin ? '管理员' : !item.active ? '未激活' : item.prohibited ? '已禁用' : '正常'} {' '}
        {!item.admin && item.active && <button type="button" className="button secondary" onClick={() => { setUser(item); setReason(''); }}>{item.prohibited ? '启用' : '禁用'}</button>}
      </li>)}</ul>
      {page > 1 && <button type="button" className="button secondary" onClick={() => setPage(page - 1)}>上一页</button>}
      {users.data?.hasMore && <button type="button" className="button secondary" onClick={() => setPage(page + 1)}>下一页</button>}
      {user && <form className="collab-form" onSubmit={event => { event.preventDefault(); accountAction.mutate(user); }}>
        <label>处理 {user.login} 的原因<textarea required maxLength={2000} value={reason} onChange={event => setReason(event.target.value)} /></label>
        <button className="button primary" disabled={!reason.trim() || accountAction.isPending}>{user.prohibited ? '确认启用账号' : '确认禁用账号'}</button>
      </form>}{errorText(accountAction.error)}
    </section>
    <section>
      <h2>仓库管理</h2>
      <form className="collab-form" onSubmit={event => {
        event.preventDefault();
        setRepoReason('');
        if (/^[1-9]\d*$/.test(repoInput)) setRepoId(repoInput);
        else { setRepoSearch(repoInput.trim()); setRepoPage(1); }
      }}>
        <label>项目名称或编号<input maxLength={100} value={repoInput} onChange={event => setRepoInput(event.target.value)} /></label>
        <button className="button secondary">查询项目</button>
      </form>
      {errorText(repositories.error)}
      {repositories.isPending && <p role="status">正在加载项目…</p>}
      {repositories.data?.items.length === 0 && <p>没有找到项目。</p>}
      <ul>{repositories.data?.items.map(item => <li key={item.id}>
        <button type="button" className="button secondary" onClick={() => { setRepoId(String(item.id)); setRepoReason(''); }}>{item.name} · #{item.id}</button>
      </li>)}</ul>
      {repoPage > 1 && <button type="button" className="button secondary" onClick={() => setRepoPage(repoPage - 1)}>上一页</button>}
      {repositories.data?.hasMore && <button type="button" className="button secondary" onClick={() => setRepoPage(repoPage + 1)}>下一页</button>}
      {errorText(project.error)}
      {project.data && <form className="collab-form" onSubmit={event => { event.preventDefault(); repoAction.mutate(project.data); }}>
        <h3>{project.data.name}</h3><p>{project.data.suspended ? '已下架或正在核对处置结果' : project.data.visibility === 'private' ? '成员可见' : '全校可见'}</p>
        <label>处理原因<textarea required maxLength={2000} value={repoReason} onChange={event => setRepoReason(event.target.value)} /></label>
        <button className="button primary" disabled={!repoReason.trim() || repoAction.isPending}>{project.data.suspensionState === 'suspending' ? '核对并完成下架' : project.data.suspended ? '确认恢复项目' : '确认下架项目'}</button>
      </form>}{errorText(repoAction.error)}
      {project.data?.originalAuthorMissing && <ConfirmOriginalAuthor key={project.data.id} repoId={project.data.id} me={me}
        onSaved={() => client.invalidateQueries({ queryKey: repoKey })} />}
    </section>
  </section>;
}

function ConfirmOriginalAuthor({ repoId, me, onSaved }: { repoId: number; me: MeResponse; onSaved: () => Promise<unknown> }) {
  const [userId, setUserId] = useState('');
  const [login, setLogin] = useState('');
  const [reason, setReason] = useState('');
  const save = useMutation({
    mutationFn: () => post(`${API}/publication-reviews/repositories/${repoId}/original-author`, me.csrfToken,
      { userId, login: login.trim(), reason: reason.trim() }),
    onSuccess: onSaved,
  });
  return <form className="collab-form" onSubmit={event => { event.preventDefault(); if (!save.isPending) save.mutate(); }}>
    <h3>确认历史仓库原创者</h3>
    <label>Gitea 账号编号<input required inputMode="numeric" pattern="[1-9][0-9]*" value={userId} onChange={event => setUserId(event.target.value)} /></label>
    <label>Gitea 账号名<input required maxLength={100} value={login} onChange={event => setLogin(event.target.value)} /></label>
    <label>核实依据<textarea required maxLength={2000} value={reason} onChange={event => setReason(event.target.value)} /></label>
    <button className="button primary" disabled={save.isPending || !login.trim() || !reason.trim()}>登记原创者</button>
    {errorText(save.error)}
  </form>;
}
