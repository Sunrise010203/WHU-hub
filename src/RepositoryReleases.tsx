import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Package, RefreshCw } from 'lucide-react';
import type { MeResponse, PageResult, Repository, RepositoryRef, RepositoryRelease } from '../shared/contracts';
import { API, ApiFailure, request } from './api';
import { checkedPage, positiveId, usePrivateRead } from './admin-reads';
import { resolveVersion } from './RepositoryRefs';
import { validRelease } from './release-client';
import ReleaseOperations, { releaseManagementScope } from './ReleaseOperations';
export { validRelease } from './release-client';
import { useWorkflowLeaveGuard, useWorkflowWrite, WorkflowRecovery } from './workflow-write';
import AssistantMarkdown from './AssistantMarkdown';
import './refs-forks.css';
import './release-admin.css';
import { ConfirmedAction, useWriteCapabilities } from './ManagementWrites';
import { releaseObservation } from '../shared/management';
export function AdminPages({ page, hasMore, change, label }: { page: number; hasMore: boolean; change: (n: number) => void; label: string }) { return <div className="pagination"><button type="button" className="button secondary" disabled={page <= 1} onClick={() => change(page - 1)}>上一页{label}</button><span>第 {page} 页</span><button type="button" className="button secondary" disabled={!hasMore || page >= 10000} onClick={() => change(page + 1)}>下一页{label}</button></div>; }
export function AdminError({ error, retry }: { error: unknown; retry: () => void }) { return <div className="admin-empty" role="alert"><p>{error instanceof Error ? error.message : '无法读取，请重新核对。'}</p><button type="button" className="button secondary" onClick={retry}>重新读取</button></div>; }
const detail = (v: RepositoryRelease) => { if (!validRelease(v)) throw Error('版本信息不完整，未显示。'); return v; };
type Props = { me: MeResponse; repo: Repository };
export default function RepositoryReleases({ me, repo, rest }: Props & { rest: string }) {
  if (me.mode === 'demo') return <section className="admin-page"><h2>版本发布 · Release</h2><p className="collab-notice">示例环境不模拟真实 Release。真实环境可读取已发布版本；有写入权限时可基于已有标签创建草稿。</p></section>;
  if (repo.releasesEnabled === false) return <p className="collab-notice">此项目未开启版本发布单元，请在代码服务中核对项目设置。</p>;
  if (rest === 'new') return repo.permissions.write && !repo.archived && !repo.empty ? <CreateRelease me={me} repo={repo} /> : <p role="alert">{repo.archived ? '归档项目可读取版本，不能创建草稿。' : '创建草稿需要非空项目的写入权限。'}</p>;
  if (rest) return /^[1-9]\d*$/.test(rest) && positiveId(Number(rest)) ? <ReleaseDetail me={me} repo={repo} id={Number(rest)} /> : <p role="alert">版本编号无效。</p>;
  return <ReleaseList me={me} repo={repo} />;
}
function ReleaseList({ me, repo }: Props) {
  const [params, setParams] = useSearchParams(), view = params.get('view') === 'drafts' ? 'drafts' : 'published', raw = params.get('page') || '1', page = /^[1-9]\d*$/.test(raw) && Number(raw) <= 10000 ? Number(raw) : 1;
  const allowed = view !== 'drafts' || repo.permissions.write;
  const read = usePrivateRead<PageResult<RepositoryRelease>>(me, `/repos/${repo.id}/releases?view=${view}&page=${page}`, v => checkedPage(v, page, item => validRelease(item) && item.draft === (view === 'drafts'), item => item.id), allowed);
  return <section className="admin-page"><div className="collab-toolbar"><h2><Package size={21} />版本发布 <small>Release</small></h2>{repo.permissions.write && !repo.archived && !repo.empty && <Link className="button primary" to={`/repo/${repo.id}/releases/new`}>新建版本草稿</Link>}</div><p className="muted">草稿只供项目写入成员核对；创建草稿不会发布版本、创建标签或上传附件。</p><div className="admin-filter"><div className="ref-tabs"><button type="button" aria-pressed={view === 'published'} onClick={() => setParams({ view: 'published' })}>已发布版本</button>{repo.permissions.write && <button type="button" aria-pressed={view === 'drafts'} onClick={() => setParams({ view: 'drafts' })}>版本草稿</button>}</div><button type="button" className="button secondary" onClick={read.refresh} disabled={read.loading}><RefreshCw size={15} />刷新版本发布</button></div>
    {!allowed ? <p role="alert">版本草稿需要项目写入权限。</p> : read.loading ? <p role="status">正在读取版本发布…</p> : read.error ? <AdminError error={read.error} retry={read.refresh} /> : read.data && <><ul className="release-list">{read.data.items.map(item => <li key={item.id}><div><Link className="release-name" to={`/repo/${repo.id}/releases/${item.id}`}>{item.name || item.tag.name}</Link><span className="release-badge">{item.draft ? '草稿' : item.prerelease ? '预发布' : '已发布'}</span></div><small><code>{item.tag.name}</code> · <code>{item.tag.commitSha.slice(0, 12)}</code> · {item.author.name || item.author.login}</small></li>)}</ul>{!read.data.items.length && <p className="admin-empty">此页暂无{view === 'drafts' ? '版本草稿' : '已发布版本'}。</p>}<AdminPages page={page} hasMore={read.data.hasMore} label="版本发布" change={n => setParams({ view, page: String(n) })} /></>}
  </section>;
}
function ReleaseDetail({ me, repo, id }: Props & { id: number }) {
  const read = usePrivateRead<RepositoryRelease>(me, '/repos/' + repo.id + '/releases/' + id, value => {
    detail(value);
    if (value.id !== id || value.draft && !repo.permissions.write) throw Error('此版本不可读取。');
    return value;
  });
  const [latest, setLatest] = useState<RepositoryRelease>();
  const release = read.data && (latest ?? read.data);
  const refresh = () => { setLatest(undefined); read.refresh(); };

  return <section className="admin-page">
    <div className="collab-toolbar"><Link to={'/repo/' + repo.id + '/releases'}>← 返回版本发布</Link>
      <button type="button" className="button secondary" onClick={refresh}>重新核对版本</button></div>
    {read.loading ? <p role="status">正在读取版本详情…</p> : read.error ?
      <><AdminError error={read.error} retry={refresh} />
        {repo.permissions.write && read.error instanceof ApiFailure && read.error.status === 404 &&
          <DeletedReleaseRecovery me={me} repo={repo} id={id} />}</> : release && <>
      <h2>{release.name || release.tag.name} <span className="release-badge">{release.draft ? '草稿 · 未发布' : release.prerelease ? '预发布' : '已发布'}</span></h2>
      <div className="workflow-version">标签 <code>{release.tag.name}</code>
        <p>标签对象 <code>{release.tag.objectSha}</code></p><p>提交 <code>{release.tag.commitSha}</code></p>
        <Link to={'/repo/' + repo.id + '?' + new URLSearchParams({ ref: release.tag.commitSha, branch: release.tag.name, kind: 'tag' })}>查看此提交代码</Link>
      </div>
      <p className="admin-footnote">SHA 为本次核验观察值；标签之后可能变化，重新打开会再次核对。</p>
      <article className="collab-card"><AssistantMarkdown>{release.body || '暂无版本说明。'}</AssistantMarkdown></article>
      <p className="muted">作者 {release.author.name || release.author.login} · {release.prerelease ? '标记为预发布' : '常规版本'}</p>
      <ReleaseOperations me={me} repo={repo} release={release} edited={setLatest}>
        <PublishRelease me={me} repo={repo} release={release} />
      </ReleaseOperations>
      <a href={repo.htmlUrl + '/releases'} target="_blank" rel="noreferrer" className="button secondary">在 Gitea 中查看版本与附件</a>
    </>}
  </section>;
}

function DeletedReleaseRecovery({ me, repo, id }: Props & { id: number }) {
  const write = useWorkflowWrite(me, repo.id, releaseManagementScope(id), '版本管理');
  if (write.pending?.target.operation !== 'delete-release') return null;
  return <WorkflowRecovery write={write} noun="版本管理" read={async target => {
    if (target.number !== id || !target.reference) throw Error('原版本记录无法匹配。');
    const current = await request<Repository>(API + '/repos/' + repo.id, undefined, { cache: 'no-store' });
    if (current.id !== repo.id || !current.permissions?.write) throw Error('当前权限不足，无法核对删除。');
    try {
      const result = detail(await request<RepositoryRelease>(API + '/repos/' + repo.id + '/releases/' + id, undefined, { cache: 'no-store' }));
      if (result.id !== id || result.tag.name !== target.reference) throw Error('无法匹配原版本。');
      return '原版本仍可读取，标签为 ' + result.tag.name + '。请重新打开版本核对内容。';
    } catch (error) {
      if (!(error instanceof ApiFailure) || error.status !== 404) throw error;
      return '当前账号可访问仓库，原版本详情返回 404。请结合版本列表核对。';
    }
  }} />;
}
function PublishRelease({ me, repo, release }: Props & { release: RepositoryRelease }) {
  const capabilities = useWriteCapabilities(me);
  if (!release.draft || !repo.permissions.write || repo.archived || !capabilities.data?.releasePublish) return null;
  return <ConfirmedAction me={me} repoId={repo.id} scope={`release-publish-${release.id}`} path={`/repos/${repo.id}/releases/${release.id}/publish`} input={{ expected: releaseObservation(release) }} label="正式发布此版本" description="发布会公开给有权读取项目的成员，包括原生已有附件。服务器会重新核对草稿和标签，但无法锁定并发修改，并非不可变发布快照。" validate={v => validRelease(v) && v.id === release.id && !v.draft && releaseObservation(v) === releaseObservation({ ...release, draft: false })} read={async () => { const value = detail(await request<RepositoryRelease>(`${API}/repos/${repo.id}/releases/${release.id}`, undefined, { cache: 'no-store' })); if (value.id !== release.id) throw Error('版本编号不一致。'); return `版本 #${value.id} 当前为${value.draft ? '草稿' : '已发布'}，标签 ${value.tag.name}，提交 ${value.tag.commitSha}。`; }} after={() => window.location.reload()} />;
}
function CreateRelease({ me, repo }: Props) {
  const navigate = useNavigate(), [tagName, setTagName] = useState(''), [name, setName] = useState(''), [body, setBody] = useState(''), [prerelease, setPrerelease] = useState(false), [tag, setTag] = useState<RepositoryRef | null>(null), [confirmed, setConfirmed] = useState(false), [reading, setReading] = useState(false), [error, setError] = useState('');
  const alive = useRef(true); useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const lock = useRef(false), write = useWorkflowWrite(me, repo.id, 'release-draft');
  useWorkflowLeaveGuard(!!(tagName || name || body), write.busy || reading);
  const reset = () => { setTag(null); setConfirmed(false); setError(''); };
  async function prepare() { if (lock.current || write.pending || !tagName.trim()) return; lock.current = true; setReading(true); reset(); try { setTag(await resolveVersion(repo.id, 'tag', tagName.trim())); } catch (e) { setError(e instanceof Error ? e.message : '无法核对标签。'); } finally { lock.current = false; setReading(false); } }
  async function create() { if (!tag || !confirmed || write.busy || write.pending || !name.trim() || lock.current) return; const input = { tagName: tag.name, tagObjectSha: tag.objectSha, commitSha: tag.commitSha, name: name.trim(), body, prerelease }; const value = await write.run<RepositoryRelease>(`/repos/${repo.id}/releases`, input, { operation: 'release-draft', name: tag.name, baseSha: tag.objectSha, headSha: tag.commitSha }, v => validRelease(v) && v.draft && v.tag.name === input.tagName && v.tag.objectSha === input.tagObjectSha && v.tag.commitSha === input.commitSha && v.name === input.name && v.body === body && v.prerelease === prerelease && v.author.id === me.user!.id && v.author.login === me.user!.login); setTag(null); setConfirmed(false); if (value && alive.current) navigate(`/repo/${repo.id}/releases/${value.id}`); }
  const validText = new TextEncoder().encode(name.trim()).length <= 256 && new TextEncoder().encode(body).length <= 32768;
  return <section className="admin-page"><Link to={`/repo/${repo.id}/releases`}>← 返回版本发布</Link><h2>新建版本草稿</h2><p className="muted">先选择项目中已存在的标签，再核对标签对象与提交。此操作只保存未发布草稿。</p><WorkflowRecovery write={write} read={async target => { const value = await request<PageResult<RepositoryRelease>>(`${API}/repos/${repo.id}/releases?view=drafts&page=1`, undefined, { cache: 'no-store' }); checkedPage(value, 1, validRelease, v => v.id); const found = value.items.filter(v => v.draft && v.tag.name === target.name); return found.length ? `当前第一页找到同标签草稿 ${found.map(v => '#' + v.id).join('、')}。请进入草稿列表人工核对；此读取不会再次创建。` : '当前第一页未找到同标签草稿，这不能证明之前未创建。请打开版本草稿列表翻页核对。'; }} />{write.pending && <Link to={`/repo/${repo.id}/releases?view=drafts`} className="text-link">打开完整草稿列表核对</Link>}
    <fieldset disabled={write.busy || !!write.pending || reading} className="collab-form admin-fieldset"><label>已有标签名称<input value={tagName} onChange={e => { setTagName(e.target.value); reset(); }} placeholder="v1.0.0" /></label><Link to={`/repo/${repo.id}/refs?kind=tag`} className="text-link">浏览或创建项目标签</Link><label>版本名称<input maxLength={256} value={name} onChange={e => { setName(e.target.value); setConfirmed(false); }} /></label><label>版本说明<textarea rows={6} value={body} onChange={e => { setBody(e.target.value); setConfirmed(false); }} /></label><label className="workflow-confirm"><input type="checkbox" checked={prerelease} onChange={e => { setPrerelease(e.target.checked); setConfirmed(false); }} />标记为预发布</label><button type="button" className="button secondary" disabled={!tagName.trim()} onClick={() => void prepare()}>核对标签版本</button>{tag && <div className="workflow-version"><code>{tag.name}</code><p>标签对象 <code>{tag.objectSha}</code></p><p>提交 <code>{tag.commitSha}</code></p><label className="workflow-confirm"><input type="checkbox" checked={confirmed} onChange={e => setConfirmed(e.target.checked)} />我确认基于以上标签版本创建未发布草稿</label></div>}<button type="button" className="button primary" disabled={!tag || !confirmed || !name.trim() || !validText} onClick={() => void create()}>保存版本草稿</button></fieldset>{!validText && <p role="alert">版本名称最多 256 字节，说明最多 32 KiB。</p>}{(error || write.error) && <p role="alert" className="inline-error">{error || write.error}</p>}{(reading || write.busy) && <p role="status">{reading ? '正在核对已有标签…' : '正在创建草稿，请勿重复提交…'}</p>}
  </section>;
}

