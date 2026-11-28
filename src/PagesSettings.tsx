import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, ExternalLink, GitBranch, Globe2, RefreshCw } from 'lucide-react';
import type { MeResponse, Repository } from '../shared/contracts';
import { pagesLimits, type PagesRun, type PagesSource, type PagesStatus, type StaticSite } from '../shared/campus';
import { API, request } from './api';
import { CampusError } from './Campus';
import PagesQuickPublish from './PagesQuickPublish';
import './campus.css';

const stamp = (value: string) => new Date(value).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' });
const runLabel = { running: '部署中', succeeded: '部署成功', failed: '部署失败', cancelled: '已取消' };
function write(me: MeResponse, body: unknown, method = 'POST') { return { method, headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': me.csrfToken }, body: JSON.stringify(body) }; }

export default function PagesSettings({ me, repo }: { me: MeResponse; repo: Repository }) {
  const client = useQueryClient(), key = ['static-site', me.user!.id, repo.id];
  const status = useQuery({ queryKey: ['pages-status', me.user!.id], queryFn: ({ signal }) => request<PagesStatus>(`${API}/sites/status`, signal) });
  const site = useQuery({ queryKey: key, enabled: status.data?.configured === true,
    queryFn: ({ signal }) => request<StaticSite>(`${API}/sites/${repo.id}`, signal),
    refetchInterval: query => query.state.data?.source?.enabled || query.state.data?.runs?.some(run => run.status === 'running') ? 5000 : false });
  const [confirmed, setConfirmed] = useState(false);
  const action = useMutation({ mutationFn: (activeId: string | null | undefined) => request<StaticSite>(`${API}/sites/${repo.id}/${activeId === undefined ? 'redeploy' : 'activate'}`, undefined,
    write(me, activeId === undefined ? { expectedRevision: site.data!.source!.revision, confirmPublic: true } : { activeId, expectedActiveId: site.data!.activeId, confirmPublic: true })),
    onSuccess: value => { client.setQueryData(key, value); setConfirmed(false); }, onError: () => { void site.refetch(); setConfirmed(false); } });
  const data = site.data, latest = data?.runs?.[0], busy = action.isPending || latest?.status === 'running';
  const eligible = repo.visibility === 'campus' && !repo.archived && !repo.topics.includes('luojia-scenario-coursework');
  return <div className="pages-settings">
    <header className="pages-heading"><div><span className="campus-kicker"><Globe2 size={16} />PAGES · 项目网站</span><h2>把项目变成可以访问的网站</h2><p>从分支发布，提交后自动更新。无需单独搭建 Web 服务器。</p></div><a className="button secondary" href="/site-starter.html" download="index.html"><Download size={16} />下载 HTML 模板</a></header>
    {status.isPending && <p role="status">正在检查 Pages 配置…</p>}<CampusError error={status.error} />
    {status.error && <button className="button secondary" onClick={() => status.refetch()}>重试配置</button>}
    {status.data && !status.data.configured && <section className="campus-panel"><h3>Pages 尚未配置</h3><p>请管理员设置独立的 PAGES_ORIGIN 并重启。正式环境必须使用独立主机名与 HTTPS。</p></section>}
    {status.data?.configured && <>
      {site.isPending && <p role="status">正在读取站点…</p>}<CampusError error={site.error} />{site.error && <button className="button secondary" onClick={() => site.refetch()}>重试站点状态</button>}
      {data && <>
        <section className="campus-panel pages-live" aria-label="Pages 发布状态"><span className={`campus-state ${data.activeId ? '' : 'muted'}`}>{data.activeId ? '站点已发布' : '站点未发布 / 已撤下'}</span>
          <h3>{data.activeId ? '你的网站已上线' : '从选择发布分支开始'}</h3>
          {data.activeId && <a className="campus-site-link text-link" href={data.url} target="_blank" rel="noreferrer">{data.url}<ExternalLink size={15} /></a>}
          <p className="campus-muted">{status.data.maintenance ? '维护模式：自动检测、部署与公开访问已暂停。' : data.source?.enabled && status.data.automatic ? `自动部署已开启 · 每 ${status.data.pollSeconds || 30} 秒检测 ${data.source.branch} 分支` : '自动部署未开启或已暂停。回滚、成功发布固定版本及撤下都会暂停自动更新。'}{data.source?.checkedAt && ` · 上次检测 ${stamp(data.source.checkedAt)}`}</p>
          {latest && <p className="campus-muted">最近运行：{runLabel[latest.status]}{latest.commitSha && ` · @${latest.commitSha.slice(0, 8)}`} · {stamp(latest.startedAt)}。部署失败不会替换上一个可用版本；权限或公开范围变化将暂停并撤下。</p>}
          <button className="button secondary small" disabled={site.isFetching} onClick={() => site.refetch()}><RefreshCw size={14} />刷新状态</button>
        </section>
        {!eligible && <p className="campus-notice">私有、课程作业或归档项目不能发布。已有站点仍可在下方撤下；请勿公开作业或敏感内容。</p>}
        {!status.data.automatic && <p className="campus-notice">公开托管需要专用非管理员只读账号 PAGES_READ_TOKEN（read:user、read:repository），固定版本和回滚也需持续核验。不会保存你的个人登录令牌。</p>}
        <PagesQuickPublish me={me} repo={repo} site={data} disabled={!eligible || !status.data.automatic || status.data.maintenance === true || busy || !!site.error}
          onPublished={value => client.setQueryData(key, value)} onError={() => { void site.refetch(); }} />
        <SourceForm key={data.source?.revision || 'new'} me={me} repo={repo} source={data.source || null} disabled={!eligible || !status.data.automatic || status.data.maintenance === true || busy || !!site.error} onSaved={value => client.setQueryData(key, value)} />
        <section className="campus-panel"><h3>部署与站点管理</h3><div className="campus-actions"><button className="button secondary" disabled={!eligible || !status.data.automatic || !data.source?.enabled || busy || !!site.error} onClick={() => action.mutate(undefined)}>重新部署</button></div>
          {data.deployments.length > 0 && <><label className="campus-check"><input type="checkbox" checked={confirmed} disabled={busy} onChange={event => setConfirmed(event.target.checked)} />我确认切换或撤下站点，并暂停自动部署。恢复自动更新需要重新保存发布源。</label>{data.activeId && <button className="button secondary" disabled={busy || !confirmed || !!site.error} onClick={() => action.mutate(null)}>撤下站点</button>}<h3>发布历史</h3>{data.deployments.map(item => <article className="campus-deployment" key={item.id}><div><strong>{item.id === data.activeId ? '当前版本' : '历史版本'} · {item.commitSha ? '@' + item.commitSha.slice(0, 8) : '电脑上传'}</strong><p>{stamp(item.createdAt)} · /{item.directory || ''} · {item.fileCount} 个文件</p></div>{item.id !== data.activeId && <button className="button secondary small" disabled={!eligible || busy || !confirmed || !!site.error} onClick={() => action.mutate(item.id)}>恢复此版本</button>}</article>)}</>}
          <CampusError error={action.error} />{action.isSuccess && <p role="status" className="campus-success">站点状态已更新，请核对最新部署记录。</p>}
        </section>
        <section className="campus-panel"><h3>部署记录与日志</h3><p className="campus-muted">保留最近 20 次运行及最近 5 个成功版本。代码服务临时故障最多自动重试两次；文件不合规时，请修复后提交或手动重新部署。</p>{!data.runs?.length && <p className="campus-muted">还没有分支部署记录。</p>}{data.runs?.map(run => <RunLog run={run} key={run.id} />)}</section>
      </>}
    </>}
    <p className="campus-muted">直接托管已完成的网页，不运行 Jekyll、npm 或其他构建脚本。支持本地资源、模块、JSON 请求和 HTTPS CDN；沙箱不提供 Cookie、localStorage、Service Worker 或表单提交。站点内容面向互联网，请勿提交秘密。</p>
  </div>;
}

function SourceForm({ me, repo, source, disabled, onSaved }: { me: MeResponse; repo: Repository; source: PagesSource | null; disabled: boolean; onSaved(value: StaticSite): void }) {
  const [branch, setBranch] = useState(source?.branch || repo.defaultBranch), [directory, setDirectory] = useState(source?.directory ?? ''), [confirmed, setConfirmed] = useState(false);
  const branches = useQuery({ queryKey: ['campus-picker-branches', me.user!.id, repo.id], queryFn: ({ signal }) => request<{ items: string[] }>(`${API}/repos/${repo.id}/branches`, signal) });
  const save = useMutation({ mutationFn: () => request<StaticSite>(`${API}/sites/${repo.id}/source`, undefined, write(me, { branch, directory, expectedRevision: source?.revision || null, confirmPublic: true }, 'PUT')), onSuccess: onSaved });
  return <section className="campus-panel"><h3><GitBranch size={17} /> 构建与部署</h3><p className="campus-muted">Source · Deploy from a branch</p><form onSubmit={event => { event.preventDefault(); if (confirmed && !disabled) save.mutate(); }}><fieldset className="pages-source-fields" disabled={disabled || save.isPending}>
    <div className="pages-source-row"><label className="campus-field">发布分支<select aria-label="发布分支" value={branch} onChange={event => { setBranch(event.target.value); setConfirmed(false); }}><option value={branch}>{branch}</option>{branches.data?.items.filter(item => item !== branch).map(item => <option key={item}>{item}</option>)}</select></label><label className="campus-field">发布目录<input aria-label="发布目录" list={`pages-directories-${repo.id}`} value={directory} placeholder="留空为 /（根目录）" maxLength={2048} onChange={event => { setDirectory(event.target.value); setConfirmed(false); }} aria-describedby={`pages-requirements-${repo.id}`} /><datalist id={`pages-directories-${repo.id}`}><option value="docs" /><option value="site" /></datalist><small id={`pages-requirements-${repo.id}`}>选定目录须包含 index.html，最多 {pagesLimits.files} 个文件，单文件最多 {pagesLimits.fileMiB} MiB，合计最多 {pagesLimits.siteMiB} MiB。框架项目请先在本地构建，再选择静态产物目录。</small></label></div>
    <CampusError error={branches.error} />{branches.error && <button type="button" className="text-link" onClick={() => branches.refetch()}>重试分支</button>}
    <label className="campus-check"><input type="checkbox" checked={confirmed} onChange={event => setConfirmed(event.target.checked)} />我同意将此分支当前及后续提交中的网页自动公开到互联网，已检查不含密钥、个人数据或课程作业。</label>
    <button className="button primary" disabled={!confirmed || !branch || branches.isPending || !!branches.error}>{save.isPending ? '正在保存并部署…' : '保存并部署'}</button>
  </fieldset><CampusError error={save.error} /></form></section>;
}
function RunLog({ run }: { run: PagesRun }) {
  return <details className="pages-run"><summary><span className={`pages-run-state ${run.status}`}>{runLabel[run.status]}</span><span>{run.branch} · {run.commitSha ? `@${run.commitSha.slice(0, 8)}` : '未解析提交'}</span><time>{stamp(run.startedAt)}</time></summary><p className="campus-muted">{run.trigger === 'push' ? '检测到分支更新' : run.trigger === 'source' ? '保存发布源' : '手动重新部署'} · /{run.directory || ''}</p><pre aria-label="部署日志">{run.log.join('\n')}</pre></details>;
}
