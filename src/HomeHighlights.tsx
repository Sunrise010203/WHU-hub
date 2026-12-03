import { useId } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowUpRight, Download, History, LoaderCircle, RefreshCw, Star } from 'lucide-react';
import { Link } from 'react-router-dom';
import type { HighlightRepository, HomeHighlights as Highlights } from '../shared/home-highlights';
import { API, request } from './api';
import './home-highlights.css';

const date = new Intl.DateTimeFormat('zh-CN', { month: 'long', day: 'numeric', timeZone: 'Asia/Shanghai' });
const number = new Intl.NumberFormat('zh-CN');
type Row = HighlightRepository & { label: string; approvedAt?: string };

function List({ title, note, empty, rows, Icon }: {
  title: string; note: string; empty: string; rows: Row[]; Icon: typeof Star;
}) {
  const heading = useId();
  return <section className="home-highlights-list" aria-labelledby={heading}>
    <header><h3 id={heading}><Icon size={17} aria-hidden="true" />{title}</h3><p>{note}</p></header>
    {rows.length ? <ol>{rows.map((row, index) => <li key={row.id}>
      <Link to={`/repo/${row.id}?${new URLSearchParams({ view: 'code', ref: row.commit })}`}>
        <span className="home-highlights-rank" aria-hidden="true">{String(index + 1).padStart(2, '0')}</span>
        <span className="home-highlights-repo"><strong>{row.name}</strong><span>{row.owner}</span></span>
        {row.approvedAt ? <time dateTime={row.approvedAt}>{row.label}</time> : <span className="home-highlights-value">{row.label}</span>}
        <ArrowUpRight size={14} aria-hidden="true" />
      </Link>
    </li>)}</ol> : <p className="home-highlights-empty">{empty}</p>}
  </section>;
}

export default function HomeHighlights({ userId }: { userId: number }) {
  const title = useId();
  const result = useQuery({
    queryKey: ['home-highlights', userId],
    queryFn: ({ signal }) => request<Highlights>(API + '/discovery/home-highlights', signal),
    refetchOnMount: 'always',
  });
  const loading = result.isPending || (result.isFetching && !result.isFetchedAfterMount);
  const { data, error } = result;
  return <section className="home-highlights" aria-labelledby={title}>
    <header className="home-highlights-header">
      <div><h2 id={title}>校内仓库推荐与排行</h2><p>仅展示当前可读的已发布校内仓库</p></div>
      {data && !error && <button type="button" className="text-link" aria-label="刷新推荐与排行" disabled={result.isFetching} onClick={() => void result.refetch()}>
        <RefreshCw size={15} className={result.isFetching ? 'spin' : ''} aria-hidden="true" />刷新
      </button>}
    </header>
    {loading ? <p className="home-highlights-state" role="status"><LoaderCircle size={16} className="spin" aria-hidden="true" />正在读取推荐与排行…</p> :
      error ? <div className="home-highlights-state" role="alert">{error.message}<button type="button" className="text-link" disabled={result.isFetching} onClick={() => void result.refetch()}>重试</button></div> :
      data && <div className="home-highlights-grid">
        <List title="近期推荐" note="按终审通过时间排序" empty="暂无近期推荐仓库。" Icon={History}
          rows={data.recommended.map(row => ({ ...row, label: date.format(new Date(row.approvedAt)) }))} />
        <List title="仓库收藏榜" note="按 Gitea Star 数排序" empty="暂无仓库收藏记录。" Icon={Star}
          rows={data.mostStarred.map(row => ({ ...row, label: number.format(row.stars) + ' 个收藏' }))} />
        <List title="仓库下载榜" note="仅计门户完整提供的仓库 ZIP，不含 Git clone" empty="暂无仓库 ZIP 下载记录。" Icon={Download}
          rows={data.mostDownloaded.map(row => ({ ...row, label: number.format(row.downloads) + ' 次' }))} />
      </div>}
  </section>;
}
