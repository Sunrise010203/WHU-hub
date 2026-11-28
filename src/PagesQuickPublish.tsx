import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import type { MeResponse, Repository } from '../shared/contracts';
import { pagesLimits, type PagesQuickSource, type StaticSite } from '../shared/campus';
import { API, post, request } from './api';
import { CampusError } from './Campus';

const sizes = `最多 ${pagesLimits.files} 个文件，单文件 ${pagesLimits.fileMiB} MiB，合计 ${pagesLimits.siteMiB} MiB。`;
const prompt = '做一个能用键盘和手机触屏玩的网页小游戏。请给我一个能直接打开的 index.html；如果要分文件，把资源和入口一起放进 ZIP，用相对路径引用。不要依赖后端、浏览器持久存储或服务器构建。如果用了 Vite，请给我构建完成的 dist。不要放密钥、个人信息或课程作业。';
function CopyText({ value, label }: { value: string; label: string }) {
  const [message, setMessage] = useState('');
  return <><button type="button" className="button secondary small" onClick={async () => {
    try { await navigator.clipboard.writeText(value); setMessage('已复制。'); }
    catch { setMessage('无法自动复制，请选中上方文字手动复制。'); }
  }}>{label}</button>{message && <span role="status">{message}</span>}</>;
}
function PagesShare({ url }: { url: string }) {
  return <div className="campus-actions pages-share">
    <a className="text-link campus-site-link" href={url} target="_blank" rel="noreferrer">{url}</a>
    <a className="button secondary small" href={url} target="_blank" rel="noreferrer">打开试玩</a>
    <CopyText value={url} label="复制链接" />
  </div>;
}
function Tutorial() {
  return <details className="pages-tutorial"><summary>第一次发布小游戏？</summary>
    <p><strong>从项目：</strong>① 提交带 index.html 的网页目录（框架项目先构建）。② 选择「从项目发布」并核对目录。③ 确认公开并发布，复制链接。</p>
    <p><strong>从电脑：</strong>① 准备独立 HTML，或把入口和资源一起打成 ZIP。② 选择「从电脑发布」并上传文件。③ 确认公开并发布，复制链接。</p>
    <p className="campus-muted">{sizes} 找不到入口：检查 index.html 是否在发布目录或 ZIP 的唯一顶层文件夹内。包太大：压缩图片或删减资源。图片未出现：把资源放进包里，用 ./assets/… 这样的相对路径。</p>
    <p>{prompt}</p><CopyText value={prompt} label="复制 AI 提示词" />
  </details>;
}
export default function PagesQuickPublish({ me, repo, site, disabled, onPublished, onError }: {
  me: MeResponse; repo: Repository; site: StaticSite; disabled: boolean;
  onPublished: (site: StaticSite) => void; onError: () => void;
}) {
  const [mode, setMode] = useState<'repo' | 'upload'>('repo');
  const [selected, setSelected] = useState<string>();
  const [file, setFile] = useState<File>();
  const [confirmation, setConfirmation] = useState<string>();
  const endpoint = `${API}/sites/${repo.id}/quick`;
  const preview = useQuery({
    queryKey: ['pages-quick', me.user!.id, repo.id], enabled: mode === 'repo' && !disabled,
    queryFn: ({ signal }) => request<PagesQuickSource>(endpoint, signal),
    refetchOnWindowFocus: false, refetchOnReconnect: false,
  });
  const directories = preview.data?.directories || [];
  const directory = directories.length === 1 ? directories[0] : selected !== undefined && directories.includes(selected) ? selected : undefined;
  const format = file && (/\.html?$/i.test(file.name) ? 'html' : /\.zip$/i.test(file.name) ? 'zip' : undefined);
  const fileError = file && (!format ? '请选择 HTML 或 ZIP 文件。' : !file.size ? '文件为空，请重新选择。' :
    file.size > (format === 'html' ? pagesLimits.fileMiB : pagesLimits.siteMiB + 1) * 1024 ** 2 ? '上传文件过大，请删减资源后重试。' : undefined);
  const ready = mode === 'repo' ? directory !== undefined && !preview.isFetching && !preview.error : !!file && !fileError;
  const state = { confirmPublic: true, expectedActiveId: site.activeId, expectedSourceRevision: site.source?.revision ?? null };
  const confirmationKey = JSON.stringify([mode, state.expectedActiveId, state.expectedSourceRevision, preview.data?.commitSha, directory]);
  const publish = useMutation({
    mutationFn: () => {
      if (mode === 'repo') return post<StaticSite>(endpoint, me.csrfToken, { ...state, commitSha: preview.data!.commitSha, directory });
      const query = new URLSearchParams({ confirmPublic: 'true', expectedActiveId: state.expectedActiveId ?? 'none', expectedSourceRevision: state.expectedSourceRevision ?? 'none' });
      return request<StaticSite>(`${endpoint}/upload/${format}?${query}`, undefined, {
        method: 'POST', headers: { 'Content-Type': 'application/octet-stream', 'X-CSRF-Token': me.csrfToken }, body: file,
      });
    },
    onSuccess: value => { setConfirmation(undefined); onPublished(value); },
    onError: () => { setConfirmation(undefined); onError(); },
  });
  const reset = () => { setConfirmation(undefined); publish.reset(); };
  return <section className="campus-panel" aria-label="快捷发布小游戏">
    <h3>快捷发布小游戏</h3>
    <p>选好游戏，发布后分享链接。同学不用登录就能打开试玩。</p>
    <form onSubmit={event => { event.preventDefault(); if (!disabled && !publish.isPending && ready && confirmation === confirmationKey) publish.mutate(); }}>
      <fieldset className="pages-source-fields" disabled={disabled || publish.isPending}>
        <div className="campus-actions" role="group" aria-label="游戏来源">
          {(['repo', 'upload'] as const).map(value => <button key={value} type="button" aria-pressed={mode === value}
            className={mode === value ? 'button primary' : 'button secondary'}
            onClick={() => { if (mode !== value) { setMode(value); setFile(undefined); setSelected(undefined); reset(); } }}>{value === 'repo' ? '从项目发布' : '从电脑发布'}</button>)}
        </div>
        {mode === 'repo' ? <>
          {preview.isFetching && <p role="status">正在查找可发布的游戏目录…</p>}
          <CampusError error={preview.error} />
          {directories.length === 1 && <p>将发布目录 <strong>{directory || '仓库根目录'}</strong></p>}
          {directories.length > 1 && <label className="campus-field">游戏目录<select value={directory ?? '/'} onChange={event => { setSelected(event.target.value); reset(); }}>
            <option disabled value="/">请选择游戏目录</option>{directories.map(value => <option key={value} value={value}>{value || '仓库根目录'}</option>)}
          </select></label>}
          {!preview.isFetching && preview.data?.guidance && <p className="campus-notice">{preview.data.guidance}</p>}
          <button type="button" className="button secondary small" disabled={preview.isFetching} onClick={() => { reset(); void preview.refetch(); }}>重新查找目录</button>
        </> : <label className="campus-field">游戏文件（HTML 或 ZIP）
          <input type="file" accept=".html,.htm,.zip" onChange={event => { setFile(event.target.files?.[0]); reset(); }} />
          {file && <small>将发布：{file.name}</small>}
        </label>}
        {fileError && <p role="alert">{fileError}</p>}
        <p className="campus-muted">发布到 {repo.owner}/{repo.name}。{sizes}</p>
        {site.source?.enabled && <p className="campus-notice">当前自动部署已开启。本次发布成功后会暂停；失败不影响原配置。</p>}
        <label className="campus-check"><input type="checkbox" disabled={!ready} checked={confirmation === confirmationKey} onChange={event => setConfirmation(event.target.checked ? confirmationKey : undefined)} />
          我确认将所选内容公开到互联网，已检查不含密钥、个人信息或课程作业。</label>
        <div className="campus-actions"><button type="submit" className="button primary" disabled={!ready || confirmation !== confirmationKey}>{publish.isPending ? '正在发布…' : '发布并生成链接'}</button></div>
      </fieldset>
    </form>
    <CampusError error={publish.error} />
    {publish.isSuccess && publish.data.activeId === site.activeId && <p role="status" className="campus-success">发布成功，试玩链接已准备好。</p>}
    {site.activeId && <PagesShare key={site.activeId} url={site.url} />}
    <Tutorial />
  </section>;
}
