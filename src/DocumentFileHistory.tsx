import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Clock3, Download, FileDiff, FileText } from 'lucide-react';
import type { Commit, FileResponse } from '../shared/contracts';
import { API, ApiFailure, request } from './api';
import { documentPdfPreview } from './document-types';

const date = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Shanghai' });
export default function DocumentFileHistory({ repoId, userId, path, commit, compareUrl }: {
  repoId: number; userId: number; path: string; commit: string; compareUrl: (selected: string) => string;
}) {
  const [open, setOpen] = useState(false);
  const [selected, select] = useState('');
  const params = (sha: string) => new URLSearchParams({ commit: sha, path });
  const prefix = `${API}/repos/${repoId}`;
  const history = useQuery({
    queryKey: ['document-history', userId, repoId, commit, path],
    enabled: open, gcTime: 0, refetchOnMount: 'always',
    queryFn: ({ signal }) => request<{ commitSha: string; path: string; items: Commit[] }>(`${prefix}/file-history?${params(commit)}`, signal),
  });
  const items = history.isSuccess && history.data.commitSha === commit && history.data.path === path ? history.data.items : [];
  const file = useQuery({
    queryKey: ['document-download', userId, repoId, path, selected],
    enabled: open && items.some(item => item.sha === selected), gcTime: 0, refetchOnMount: 'always',
    queryFn: ({ signal }) => request<FileResponse>(`${prefix}/file?${params(selected)}`, signal),
  });
  const chosen = items.find(item => item.sha === selected);
  const pdf = file.data && documentPdfPreview(repoId, file.data);
  return <section className="ac-file-history">
    <button type="button" className="button secondary" aria-expanded={open} onClick={() => { setOpen(!open); select(''); }}>
      <Clock3 aria-hidden="true" size={20} />历史版本
    </button>
    {open && <div className="ac-history-body">
      {history.isPending || history.isFetching ? <p role="status">正在读取版本…</p> : history.isError ?
        <p role="alert">无法读取版本。 <button className="text-link" onClick={() => void history.refetch()}>重试</button></p> :
        items.length ? <>
          <p className="ac-muted">显示此路径的近期版本，改名之前的记录可能不在这里。</p>
          <ol className="ac-history-list">{items.map((item, index) => <li key={item.sha}>
            <button type="button" className="ac-history-row" aria-pressed={selected === item.sha} onClick={() => select(item.sha)}>
              <strong>{index === 0 ? '本版文件' : `历史版本 ${items.length - index}`}</strong>
              <span>{item.author} · {Number.isFinite(Date.parse(item.createdAt)) ? date.format(new Date(item.createdAt)) : '时间未知'}</span>
              <span>{item.message}</span>
            </button>
          </li>)}</ol>
        </> : <p>此文件暂无可显示的版本记录。</p>}
      {chosen && !history.isFetching && (file.isFetching ? <p role="status">正在核对下载版本…</p> : file.isError ?
        <p role="alert">{file.error instanceof ApiFailure && file.error.status === 404 ? '该版本没有可下载的同名文件，或你已失去访问权限。' : '暂时无法获取下载地址。'}</p> :
        file.data?.commitSha === chosen.sha && file.data.path === path && <>
          <div className="ac-history-actions">
            <a className="button secondary" href={file.data.downloadUrl} download>
              <Download size={20} aria-hidden="true" />下载所选版本
            </a>
            {pdf && <a className="button secondary" href={pdf}
              target="_blank" rel="noopener noreferrer"><FileText size={20} aria-hidden="true" />打开所选 PDF</a>}
            {/\.(docx|pptx)$/i.test(path) && chosen.sha !== commit && <Link className="button secondary" to={compareUrl(chosen.sha)}>
              <FileDiff size={20} aria-hidden="true" />与当前版本对比
            </Link>}
          </div>
        </>)}
    </div>}
  </section>;
}
