import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { GitFork, GitPullRequest, RefreshCw } from 'lucide-react';
import type { ForkAccepted, ForkPullDiff, ForkPullReviews, ForkStatus, MeResponse, PageResult, PullRequest, RepoPage, Repository, RepositoryRef } from '../shared/contracts';
import { API, request } from './api';
import { BranchSelect, fullSha, resolveVersion } from './RepositoryRefs';
import { useWorkflowLeaveGuard, useWorkflowWrite, WorkflowRecovery } from './workflow-write';
import AssistantMarkdown from './AssistantMarkdown';
import NativeReviewDiff from './NativeReviewDiff';
import ForkSyncWorkspace from './ForkSyncWorkspace';
import './refs-forks.css';
import { ConfirmedAction, useWriteCapabilities } from './ManagementWrites';
const positive = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
function ForkMergeControl({ me, repo, pr, ready }: { me: MeResponse; repo: Repository; pr: PullRequest; ready: boolean }) {
  const caps = useWriteCapabilities(me), client = useQueryClient();
  if (!caps.data?.forkMerge || !repo.permissions.write || repo.archived || pr.merged || pr.state !== 'open') return null;
  return <ConfirmedAction me={me} repoId={repo.id} scope={`fork-merge-${pr.number}`} path={`/repos/${repo.id}/pulls/${pr.number}/fork-merge`} input={{ headRepoId: pr.headRepoId, baseSha: pr.baseSha, headSha: pr.headSha, baseBranch: pr.base, headBranch: pr.head, method: 'merge' }} ready={ready && pr.mergeable === true} label="安全合并此跨 Fork PR" description="先核对固定差异。服务端重新核验双仓库访问、完整 SHA 和必需检查，再由原生服务按来源 head 原子校验及分支保护普通合并。目标分支可能按原生策略前移；不强制合并、不排队、不删除来源分支。历史审核记录不代表当前批准。" validate={v => v?.merged === true && v.number === pr.number && v.baseRepoId === repo.id && v.headRepoId === pr.headRepoId && v.headSha === pr.headSha} read={async () => { const value = await request<PullRequest>(`${API}/repos/${repo.id}/pulls/${pr.number}`, undefined, { cache: 'no-store' }); if (value.number !== pr.number || value.baseRepoId !== repo.id || value.headRepoId !== pr.headRepoId) throw Error('PR 身份不可核验。'); return `原 PR #${value.number} 当前${value.merged ? '已合并' : value.state === 'closed' ? '已关闭，未合并' : '仍开放'}，来源提交 ${value.headSha}。`; }} after={() => { void client.invalidateQueries({ queryKey: ['collaboration', me.user!.id] }); }} />;
}
type ReadyFork = { repo: Repository; status: ForkStatus & { state: 'ready' } };
type PreparedPull = { base: RepositoryRef; head: RepositoryRef; forkId: number };
export default function ForkCollaboration({ me, repo }: { me: MeResponse; repo: Repository }) {
  const published = repo.archived && !!repo.publishedForkCommit;
  const forkVisibility = published ? 'private' : repo.visibility;
  const [params] = useSearchParams(), navigate = useNavigate(), key = `luojia:known-fork:${me.user!.id}:${repo.id}`;
  const [trackedId, setTrackedId] = useState<number | null>(() => { try { const id = Number(sessionStorage.getItem(key)); return positive(id) ? id : null; } catch { return null; } });
  const [forkIdText, setForkIdText] = useState(params.get('forkId') || (trackedId ? String(trackedId) : '')), [forkName, setForkName] = useState(`${repo.name.slice(0, 90)}-fork`), [forkConfirm, setForkConfirm] = useState(false), [ready, setReady] = useState<ReadyFork | null>(null), [status, setStatus] = useState(''), [error, setError] = useState(''), [reading, setReading] = useState(false);
  const [baseBranch, setBaseBranch] = useState(repo.defaultBranch), [headBranch, setHeadBranch] = useState(params.get('head') || ''), [title, setTitle] = useState(''), [body, setBody] = useState(''), [prepared, setPrepared] = useState<PreparedPull | null>(null), [confirm, setConfirm] = useState(false);
  const forkWrite = useWorkflowWrite(me, repo.id, 'create-fork'), pullWrite = useWorkflowWrite(me, repo.id, 'create-fork-pull'), lock = useRef(false), alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const busy = reading || forkWrite.busy || pullWrite.busy, locked = busy || !!forkWrite.pending || !!pullWrite.pending;
  useWorkflowLeaveGuard(!!(title || body) || !trackedId && forkName !== `${repo.name.slice(0, 90)}-fork`, busy);
  const reset = () => { setPrepared(null); setConfirm(false); setError(''); };
  function track(id: number) { setTrackedId(id); setForkIdText(String(id)); try { sessionStorage.setItem(key, String(id)); } catch { setStatus(`Fork #${id} 已受理，但浏览器未保存编号，请自行记下。`); } }
  async function inspect(id: number): Promise<ReadyFork | null> {
    if (!positive(id)) throw Error('请输入有效的 Fork 项目编号。');
    const value = await request<ForkStatus>(`${API}/repos/${repo.id}/forks/${id}`, undefined, { cache: 'no-store' });
    if (!value || value.sourceRepoId !== repo.id || value.forkRepoId !== id || !['pending', 'ready'].includes(value.state)) throw Error('Fork 状态返回不完整。');
    const current = await request<Repository>(`${API}/repos/${id}`, undefined, { cache: 'no-store' });
    if (current.id !== id || current.ownerId !== me.user!.id || current.owner !== me.user!.login || current.parentId !== repo.id || current.fork !== true || current.visibility !== forkVisibility || !current.permissions.read) throw Error('没有确认这是你的直接 Fork。');
    if (value.state === 'pending') { if (alive.current) setStatus(`Fork #${id} 仍在复制，请稍后主动核对状态，无需重新创建。`); return null; }
    if (!fullSha(value.headSha) || !value.defaultBranch || !current.permissions.write || current.archived || current.empty) throw Error('Fork 尚未具备可写的完整版本。');
    return { repo: current, status: value };
  }
  async function check(id = Number(forkIdText)) { if (lock.current) return; lock.current = true; setReading(true); setReady(null); reset(); try { const value = await inspect(id); if (alive.current) { track(id); setReady(value); if (value) { setStatus(`Fork #${id} 已就绪。`); if (!headBranch) setHeadBranch(value.status.defaultBranch); } } } catch (failure) { if (alive.current) setError(failure instanceof Error ? failure.message : '无法核对 Fork'); } finally { lock.current = false; if (alive.current) setReading(false); } }
  async function createFork() {
    if (!forkConfirm || locked || trackedId || forkIdText.trim() || !forkName.trim()) return;
    const name = forkName.trim();
    const input = { name, ...(published && { expectedPublishedCommit: repo.publishedForkCommit }) };
    const result = await forkWrite.run<ForkAccepted>(`/repos/${repo.id}/forks`, input, { operation: 'create-fork', name }, value => !!value && value.sourceRepoId === repo.id && positive(value.forkRepoId) && value.forkRepoId !== repo.id && value.state === 'accepted');
    setForkConfirm(false); if (result && alive.current) { track(result.forkRepoId); setStatus(`Fork #${result.forkRepoId} 已受理。`); await check(result.forkRepoId); }
  }
  async function prepare() {
    if (lock.current || locked || !ready) return;
    lock.current = true; setReading(true); reset();
    try {
      const current = await inspect(ready.repo.id); if (!current) throw Error('Fork 仍未就绪。');
      const base = await resolveVersion(repo.id, 'branch', baseBranch), head = await resolveVersion(current.repo.id, 'branch', headBranch);
      if (base.commitSha === head.commitSha) throw Error('来源和目标是同一提交，请先在 Fork 中保存修改。');
      if (alive.current) { setReady(current); setPrepared({ base, head, forkId: current.repo.id }); }
    } catch (failure) { if (alive.current) setError(failure instanceof Error ? failure.message : '无法核对来源与目标'); }
    finally { lock.current = false; if (alive.current) setReading(false); }
  }
  async function createPull() {
    if (!prepared || !confirm || locked || !title.trim()) return;
    const input = { title: title.trim(), body, baseBranch: prepared.base.name, baseSha: prepared.base.commitSha, headRepoId: prepared.forkId, headBranch: prepared.head.name, headSha: prepared.head.commitSha };
    const value = await pullWrite.run<PullRequest>(`/repos/${repo.id}/fork-pulls`, input, { operation: 'create-fork-pull', name: input.title, baseBranch: input.baseBranch, baseSha: input.baseSha, headRepoId: input.headRepoId, headBranch: input.headBranch, headSha: input.headSha }, result => !!result && positive(result.number) && result.baseRepoId === repo.id && result.headRepoId === input.headRepoId && result.base === input.baseBranch && result.head === input.headBranch && result.baseSha === input.baseSha && result.headSha === input.headSha && result.author?.id === me.user!.id && result.state === 'open' && result.merged === false);
    setPrepared(null); setConfirm(false); if (value && alive.current) navigate(`/repo/${repo.id}/pulls/${value.number}`);
  }
  if (me.mode === 'demo') return <section className="fork-page"><h2>Fork 协作</h2><p className="collab-notice">示例环境不模拟真实 Fork 或跨项目 PR。真实模式下，可复制为个人项目、保存修改，再向原项目提交审核。</p></section>;
  if (repo.fork) return <section className="fork-page"><h2>Fork 协作</h2>
    {repo.parentId && <Link className="button secondary" to={`/repo/${repo.parentId}/forks?forkId=${repo.id}`}>向原项目发起 PR</Link>}
    {repo.parentId && repo.ownerId === me.user?.id && repo.owner === me.user?.login && repo.ownerType === 'individual' && repo.permissions.read &&
      <ForkSyncWorkspace key={`${me.user.id}:${repo.id}`} me={me} fork={repo} />}
  </section>;
  if (repo.archived && !published || repo.empty) return <p className="collab-notice">{repo.archived ? '归档项目不能创建 Fork 或跨项目 PR。' : '请先初始化原项目，再使用 Fork 协作。'}</p>;
  return <section className="fork-page"><h2><GitFork size={21} />Fork 协作</h2><p className="muted">{published ? <>将已发布版本 <code>{repo.publishedForkCommit!.slice(0, 8)}</code> 复制为个人私有项目。原项目继续保持只读，更新须经发布审核。</> : '复制到个人账号，在副本中修改，再把修改发回原项目。副本保留原项目的可见范围。'}</p>
    <WorkflowRecovery write={forkWrite} after={reset} read={async target => { const list = await request<RepoPage>(`${API}/repos?${new URLSearchParams({ scope: 'mine', filter: 'owned', query: target.name || '', page: '1', limit: '12' })}`, undefined, { cache: 'no-store' }); const match = list.items.find(item => item.owner === me.user!.login && item.name === target.name && item.fork && item.parentId === repo.id); if (match) { const value = await inspect(match.id); track(match.id); setReady(value); if (value && !headBranch) setHeadBranch(value.status.defaultBranch); return `找到同名直接 Fork #${match.id}，${value ? '已就绪' : '仍在复制'}。请核对项目后再继续。`; } await request(`${API}/repos/${repo.id}`); return '本人项目的当前页未找到该 Fork；这不能确认创建失败，请在“我的项目”的完整结果中人工核对。'; }} />
    {!trackedId && !forkIdText.trim() && repo.owner !== me.user!.login && <section className="workflow-card"><h3>1 · 创建个人 Fork</h3><form className="collab-form wide" onSubmit={event => { event.preventDefault(); void createFork(); }}><fieldset className="workflow-fields" disabled={locked}><label>Fork 项目名称<input required maxLength={100} pattern="[a-zA-Z0-9][a-zA-Z0-9._-]*" value={forkName} onChange={event => { setForkName(event.target.value); setForkConfirm(false); }} /></label><label className="workflow-confirm"><input type="checkbox" checked={forkConfirm} onChange={event => setForkConfirm(event.target.checked)} />{published ? "我确认创建个人私有副本" : "我确认复制到自己的账号，保留原可见范围，不覆盖同名项目"}</label><button className="button primary" disabled={!forkConfirm || !forkName.trim()}>创建我的 Fork</button></fieldset></form></section>}
    {repo.owner === me.user!.login && <p className="collab-notice">{published ? "这是你已发布的项目。更新版本请到发布审核提交。" : "你已拥有原项目，可直接上传到新分支。"}</p>}
    <section className="workflow-card"><h3>{trackedId ? '个人 Fork' : '已有 Fork？'} </h3><div className="workflow-inline"><label>本人 Fork 项目编号<input inputMode="numeric" value={forkIdText} disabled={busy} onChange={event => { setForkIdText(event.target.value); setReady(null); reset(); }} /></label><button type="button" className="button secondary" disabled={busy || !/^[1-9]\d*$/.test(forkIdText)} onClick={() => void check()}>核对 Fork 状态</button></div><Link className="text-link" to="/projects?filter=owned">查看我的项目与已有副本</Link>{status && <p role="status">{status}</p>}{ready && <div className="fork-ready"><p><code>{ready.repo.owner}/{ready.repo.name}</code> · {ready.repo.visibility === 'private' ? '成员可见' : '全校可见'}</p><Link className="button secondary" to={`/repo/${ready.repo.id}/upload`}>{published ? "在副本中上传修改" : "2 · 在 Fork 中上传修改"}</Link><Link className="text-link" to={`/repo/${ready.repo.id}`}>{published ? "打开私有副本" : "查看 Fork 代码"}</Link>{!published && <Link className="text-link" to={`/repo/${ready.repo.id}/forks`}>同步上游</Link>}</div>}</section>
    {!published && <><WorkflowRecovery write={pullWrite} after={reset} read={async target => { const list = await request<PageResult<PullRequest>>(`${API}/repos/${repo.id}/pulls?state=all&page=1`, undefined, { cache: 'no-store' }); const matches = list.items.filter(item => item.headRepoId === target.headRepoId && item.head === target.headBranch && item.base === target.baseBranch); return matches.length ? `当前页找到审核 ${matches.map(item => '#' + item.number).join('、')}，请对照来源、目标与版本核对。` : '当前页未找到同来源/目标的审核；这不能确认创建失败，请在完整审核列表中人工核对。'; }} />
    <Link className="text-link" to={`/repo/${repo.id}/pulls?state=all`}>查看原项目的审核列表</Link>
    {ready && <section className="workflow-card"><h3><GitPullRequest size={18} />3 · 向原项目发起 PR</h3><form className="collab-form wide" onSubmit={event => { event.preventDefault(); void createPull(); }}><fieldset className="workflow-fields" disabled={locked}><div className="fork-branches"><BranchSelect me={me} repoId={repo.id} label="原项目目标分支" value={baseBranch} change={value => { setBaseBranch(value); reset(); }} /><BranchSelect key={ready.repo.id} me={me} repoId={ready.repo.id} label="本人 Fork 来源分支" value={headBranch} change={value => { setHeadBranch(value); reset(); }} /></div><label>跨项目 PR 标题<input required maxLength={200} value={title} onChange={event => { setTitle(event.target.value); setConfirm(false); }} /></label><label>跨项目 PR 说明<textarea rows={4} maxLength={10000} value={body} onChange={event => { setBody(event.target.value); setConfirm(false); }} /></label><button type="button" className="button secondary" disabled={!baseBranch || !headBranch} onClick={() => void prepare()}>核对来源与目标版本</button>{prepared && <div className="workflow-version"><p>来源 <code>#{prepared.forkId}/{prepared.head.name}</code><code>{prepared.head.commitSha}</code></p><p>目标 <code>#{repo.id}/{prepared.base.name}</code><code>{prepared.base.commitSha}</code></p><label className="workflow-confirm"><input type="checkbox" checked={confirm} onChange={event => setConfirm(event.target.checked)} />我已核对双方版本，确认创建 PR，不自动合并</label></div>}<p className="muted">创建后在审核页查看文件差异；当前页面不预览未创建 PR 的文件差异。</p><button className="button primary" disabled={!prepared || !confirm || !title.trim()}>创建跨项目 PR</button></fieldset></form></section>}</>}
    {busy && <p role="status">正在核对或创建，请勿重复操作…</p>}{(error || forkWrite.error || pullWrite.error) && <p role="alert" className="inline-error">{error || forkWrite.error || pullWrite.error}</p>}
  </section>;
}
export function CrossForkPullTools({ me, repo, pr, draftBlocked }: { me: MeResponse; repo: Repository; pr: PullRequest; draftBlocked: boolean }) {
  const [page, setPage] = useState(1), client = useQueryClient(), path = `/repos/${repo.id}/pulls/${pr.number}`, pair = new URLSearchParams({ headRepoId: String(pr.headRepoId), base: pr.baseSha, head: pr.headSha });
  const enabled = pr.state === 'open' && !pr.merged;
  const diff = useQuery({ queryKey: ['fork-diff', me.user!.id, repo.id, pr.number, pr.headRepoId, pr.baseSha, pr.headSha], enabled, retry: false, gcTime: 0, refetchOnWindowFocus: false, queryFn: async ({ signal }) => { const value = await request<ForkPullDiff>(`${API}${path}/fork-diff?${pair}`, signal, { cache: 'no-store' }); if (!value || value.number !== pr.number || value.baseRepoId !== repo.id || value.headRepoId !== pr.headRepoId || value.baseSha !== pr.baseSha || value.headSha !== pr.headSha || value.baseBranch !== pr.base || value.headBranch !== pr.head || value.comparison !== 'three-dot' || typeof value.text !== 'string') throw Error('跨 Fork 差异版本不一致，未显示内容。'); return value; } });
  const reviews = useQuery({ queryKey: ['fork-reviews', me.user!.id, repo.id, pr.number, pr.headRepoId, pr.baseSha, pr.headSha, page], enabled, retry: false, gcTime: 0, refetchOnWindowFocus: false, queryFn: async ({ signal }) => { const value = await request<ForkPullReviews>(`${API}${path}/fork-reviews?${pair}&page=${page}`, signal, { cache: 'no-store' }); const c = value?.context; if (!c || c.number !== pr.number || c.baseRepoId !== repo.id || c.headRepoId !== pr.headRepoId || c.baseSha !== pr.baseSha || c.headSha !== pr.headSha || c.baseBranch !== pr.base || c.headBranch !== pr.head || value.page !== page || !Array.isArray(value.items) || value.items.length > 20 || typeof value.hasMore !== 'boolean') throw Error('跨 Fork 审核记录版本不一致，未显示内容。'); return value; } });
  return <section className="cross-fork-tools"><div className="collab-toolbar"><h3>跨 Fork 修改审核</h3><button type="button" className="button secondary" onClick={() => { void client.invalidateQueries({ queryKey: ['collaboration', me.user!.id] }); if (enabled) { void diff.refetch(); void reviews.refetch(); } }}><RefreshCw size={14} />刷新 PR 版本</button></div><div className="workflow-version"><p>来源 <Link to={`/repo/${pr.headRepoId}?ref=${pr.headSha}`}>项目 #{pr.headRepoId} / <code>{pr.head}</code></Link><code>{pr.headSha}</code></p><p>目标 <Link to={`/repo/${repo.id}?ref=${pr.baseSha}`}>项目 #{repo.id} / <code>{pr.base}</code></Link><code>{pr.baseSha}</code></p></div><p className="collab-notice">此处读取固定双版本的差异与已提交审核记录。行级审核在接口启用时可从差异中发起。跨 Fork 合并需独立能力启用与版本确认。</p><a className="button secondary" href={`${repo.htmlUrl}/pulls/${pr.number}`} target="_blank" rel="noopener noreferrer">在 Gitea 中处理此 PR</a>
    {draftBlocked && <p className="collab-notice">草稿未送审或状态待核对，当前不能合并。</p>}
    <ForkMergeControl me={me} repo={repo} pr={pr} ready={enabled && !draftBlocked && !!diff.data && !diff.error && !diff.isFetching} />
    {!enabled && <NativeReviewDiff me={me} repo={repo} pr={pr} text="" label="跨 Fork PR 文件差异" collapsed />}
    {!enabled ? <p className="muted">当前 PR 已关闭或合并，固定差异请在 Gitea 中查看。</p> : <><section className="collab-section"><h3>文件差异</h3>{diff.isPending && <p role="status">正在读取固定版本差异…</p>}{diff.error && <p role="alert" className="inline-error">{diff.error.message}</p>}<NativeReviewDiff me={me} repo={repo} pr={pr} text={diff.isSuccess ? diff.data.text : ''} showEmpty={diff.isSuccess} label="跨 Fork PR 文件差异" /></section><section className="collab-section"><h3>审核记录（只读）</h3>{reviews.isPending ? <p role="status">正在读取跨 Fork 审核…</p> : reviews.error ? <p role="alert" className="inline-error">{reviews.error.message}</p> : <>{reviews.data.items.map(item => <article className="collab-card" key={item.id}><header>{item.author.name} · {item.state === 'APPROVED' ? '曾批准' : item.state === 'REQUEST_CHANGES' ? '曾请求修改' : '审核评论'}<small> · <code>{item.commitSha.slice(0, 12)}</code> · {new Date(item.submittedAt).toLocaleString('zh-CN')}</small></header><div className="fork-review-flags"><span>{item.headMatches ? '提交与当前来源 SHA 相同' : '审核针对其他提交'}</span>{item.stale && <span>已过时</span>}{item.dismissed && <span>已撤销</span>}{!item.official && <span>非正式审核</span>}<span>{item.commentsCount} 条行评论（请在 Gitea 中查看）</span></div><AssistantMarkdown>{item.body || '无审核说明。'}</AssistantMarkdown></article>)}{!reviews.data.items.length && <p className="muted">当前页暂无已提交审核。</p>}<div className="pagination"><button type="button" className="button secondary" disabled={page <= 1 || reviews.isFetching} onClick={() => setPage(page - 1)}>上一页跨 Fork 审核</button><span>第 {page} 页</span><button type="button" className="button secondary" disabled={!reviews.data.hasMore || page >= 10000 || reviews.isFetching} onClick={() => setPage(page + 1)}>下一页跨 Fork 审核</button></div><p className="muted">SHA 相同不等于有效批准或可合并；审核历史没有固定当时的目标分支版本。</p></>}</section></>}
  </section>;
}

