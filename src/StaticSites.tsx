import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, ExternalLink, Globe2, Sparkles } from 'lucide-react';
import { Link } from 'react-router-dom';
import type { MeResponse, RepoPage } from '../shared/contracts';
import { pagesLimits, type CodeVersion, type PagesStatus, type StaticSite } from '../shared/campus';
import { API, request } from './api';
import { CampusError } from './Campus';
import CodeVersionPicker from './CodeVersionPicker';
import './campus.css';

export default function StaticSites({ me }: { me: MeResponse }) {
  const client = useQueryClient(), [version, setVersion] = useState<CodeVersion | null>(null), [directory, setDirectory] = useState('site'), [confirmed, setConfirmed] = useState(false);
  const status = useQuery({ queryKey: ['pages-status', me.user!.id], queryFn: ({ signal }) => request<PagesStatus>(`${API}/sites/status`, signal) });
  const site = useQuery({ queryKey: ['static-site', me.user!.id, version?.repositoryId], enabled: !!version && status.data?.configured === true, queryFn: ({ signal }) => request<StaticSite>(`${API}/sites/${version!.repositoryId}`, signal) });
  const operation = useMutation({ mutationFn: (activeId: string | null | undefined) => request<StaticSite>(`${API}/sites/${version!.repositoryId}/${activeId === undefined ? 'deployments' : 'activate'}`, undefined, {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': me.csrfToken }, body: JSON.stringify({ expectedActiveId: site.data!.activeId, confirmPublic: true,
      ...(activeId === undefined ? { commitSha: version!.commitSha, directory } : { activeId }) })
  }), onSuccess: data => { client.setQueryData(['static-site', me.user!.id, data.repositoryId], data); setConfirmed(false); }, onError: () => { void site.refetch(); setConfirmed(false); } });
  const available = status.data?.configured === true && !!site.data && !site.isFetching && !site.error && !operation.isPending && confirmed;
  return <div className="campus-page"><header className="page-heading"><div><span className="campus-kicker"><Globe2 size={16} />让代码成为可以打开的作品</span><h1>静态网站托管</h1><p>选择已经准备好的网页目录，一键发布访问链接。无需单独搭建 Web 服务。</p></div><div className="campus-actions"><Link className="button primary" to="/sites/ai-deploy"><Sparkles size={16} />AI 一键部署</Link><a className="button secondary" href="/site-starter.html" download="index.html"><Download size={16} />下载起步模板</a></div></header>
    <PagesProjectPicker me={me} />
    <section className="campus-panel"><h2>三个步骤，发布你的第一张网页</h2><ol className="campus-steps"><li>下载 HTML 模板，编辑标题与内容，保存为 <code>site/index.html</code>。</li><li>创建非课程作业项目，设为“全校可见”，上传网页并保存代码提交。</li><li>选择项目和版本，目录填 <code>site</code>，核对后发布。CSS、脚本、图片使用相对路径。</li></ol><p className="campus-notice">托管链接面向任何获得链接的人，不仅限校内用户。不得包含密钥、个人数据或未获授权的内容。私有和课程作业项目禁止公开托管。</p></section>
    {status.isPending && <p role="status">正在读取托管配置…</p>}<CampusError error={status.error} />
    {status.data && !status.data.configured && <section className="campus-panel"><h2>静态托管尚未配置</h2><p>请管理员设置独立访问源 PAGES_ORIGIN 后重启。生产环境必须使用不同主机名与 HTTPS，不能在平台登录域名下直接运行用户网页。</p></section>}
    {status.data?.configured && <><section className="campus-panel"><h2>发布或更新站点</h2><p className="campus-muted">独立访问源：{status.data.origin} · 不运行构建脚本或后端程序。</p><CodeVersionPicker me={me} value={version} selectFiles={false} adminOnly disabled={operation.isPending} onChange={value => { setVersion(value); setConfirmed(false); operation.reset(); }} />
      <label className="campus-field">静态目录<input aria-label="静态目录" aria-describedby="static-site-requirements" value={directory} disabled={operation.isPending} placeholder="site（留空表示仓库根目录）" onChange={event => { setDirectory(event.target.value); setConfirmed(false); }} /><small id="static-site-requirements">目录须包含 index.html，最多 {pagesLimits.files} 个文件，单文件最多 {pagesLimits.fileMiB} MiB，合计最多 {pagesLimits.siteMiB} MiB。框架项目请先在本地构建，再选择静态产物目录。</small></label>
      {version && site.isPending && <p role="status">正在读取站点状态…</p>}<CampusError error={site.error} />
      <label className="campus-check"><input type="checkbox" checked={confirmed} disabled={!site.data || operation.isPending} onChange={event => setConfirmed(event.target.checked)} />我已检查此目录的所有文件，同意将其公开至互联网上的独立站点。更新、回滚或撤下将立即切换当前链接；发布记录中的快照不随仓库修改自动变化。</label>
      <div className="campus-actions"><button type="button" className="button primary" disabled={!available || !version} onClick={() => operation.mutate(undefined)}>{operation.isPending ? '正在处理…' : '发布所选版本'}</button>{site.data?.activeId && <button type="button" className="button secondary" disabled={!available} onClick={() => operation.mutate(null)}>撤下站点</button>}</div><CampusError error={operation.error} />{operation.isSuccess && <p role="status" className="campus-success">站点状态已更新。</p>}
    </section>{site.data && <section className="campus-panel"><h2>{site.data.activeId ? '站点已发布' : '站点未发布 / 已撤下'}</h2>{site.data.activeId && <a className="text-link campus-site-link" href={site.data.url} target="_blank" rel="noreferrer">{site.data.url}<ExternalLink size={15} /></a>}<p className="campus-muted">保留最近 5 次发布。成功发布固定版本、回滚或撤下会暂停分支自动部署；可到项目设置 → Pages 重新启用。允许本地资源、JSON 请求和 HTTPS CDN；Cookie、localStorage、表单及服务工作线程仍受沙箱限制。撤下后服务器不再提供页面，无法撤回他人已经下载的副本。</p><h3>发布历史</h3>{site.data.deployments.length === 0 && <p>还没有发布记录。</p>}{site.data.deployments.map(item => <article key={item.id} className="campus-deployment"><div><strong>{site.data!.activeId === item.id ? '当前版本' : '历史版本'} · {item.commitSha ? '@' + item.commitSha.slice(0, 8) : '电脑上传'}</strong><p>{new Date(item.createdAt).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' })} · {item.directory || '根目录'} · {item.fileCount} 个文件 · {Math.ceil(item.bytes / 1024)} KiB</p></div>{site.data!.activeId !== item.id && <button className="button secondary small" disabled={!available} onClick={() => operation.mutate(item.id)}>恢复此版本</button>}</article>)}</section>}</>}
  </div>;
}

function PagesProjectPicker({ me }: { me: MeResponse }) {
  const [page, setPage] = useState(1), [id, setId] = useState('');
  const repos = useQuery({ queryKey: ['campus-picker-repos', me.user!.id, page], queryFn: ({ signal }) => request<RepoPage>(`${API}/repos?scope=mine&page=${page}&limit=20`, signal) });
  return <section className="campus-panel"><h2>Pages · 从分支自动发布</h2><p>像 GitHub Pages 一样，在项目设置选择发布分支和根目录 / docs / site。保存后首次部署，后续提交由服务器每 30 秒检测并更新。</p><label className="campus-field">Pages 项目<select value={id} onChange={event => setId(event.target.value)}><option value="">选择你管理的项目</option>{repos.data?.items.filter(repo => repo.permissions.admin).map(repo => <option value={repo.id} key={repo.id}>{repo.owner}/{repo.name}</option>)}</select></label>{repos.isPending && <p role="status">正在读取项目…</p>}<CampusError error={repos.error} />{repos.error && <button className="text-link" onClick={() => repos.refetch()}>重试项目</button>}
    <div className="campus-actions">{id && <Link className="button primary" to={`/repo/${id}/settings/pages`}>打开项目 Pages 设置</Link>}<button className="text-link" disabled={page === 1} onClick={() => { setPage(page - 1); setId(''); }}>上一页</button><span className="campus-muted">第 {page} 页项目</span><button className="text-link" disabled={!repos.data || page * 20 >= repos.data.total} onClick={() => { setPage(page + 1); setId(''); }}>下一页</button></div><p className="campus-muted">下方保留高级固定 SHA 手动发布。若用于课程作业，请不要启用公开站点。</p>
  </section>;
}
