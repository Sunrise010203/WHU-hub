import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router-dom';
import type { MeResponse, Repository } from '../shared/contracts';
import type { WikiIndex, WikiPageSnapshot, WikiPageHistory } from '../shared/wiki';
import type { WikiHistoricalBody } from '../shared/wiki-history-body';
import AssistantMarkdown from './AssistantMarkdown';
import { API, ApiFailure, request } from './api';
import { observeWikiChange, WikiConfirm, WikiEditor, type WikiChange } from './WikiWrite';
import { useWorkflowLeaveGuard, useWorkflowWrite, WorkflowRecovery } from './workflow-write';
import './repository-wiki.css';

function useWikiRead<T>(userId: number, path: string, enabled = true) {
  return useQuery({ queryKey: ['wiki', userId, path], queryFn: ({ signal }) => request<T>(API + path, signal, { cache: 'no-store' }), enabled, gcTime: 0, retry: false });
}

function WikiReadError({ error, retry }: { error: unknown; retry: () => void }) {
  const disabled = error instanceof ApiFailure && error.code === 'WIKI_DISABLED';
  return <p className="inline-error" role="alert">{disabled ? '当前环境未开放此 Wiki 功能。' : '暂时无法读取 Wiki。请检查登录状态和项目权限。'}{' '}
    {!disabled && <button className="text-link" onClick={retry}>重新读取</button>}</p>;
}

function WikiBody({ text }: { text: string }) {
  return text ? <div className="collab-markdown wiki-body"><AssistantMarkdown>{text}</AssistantMarkdown></div> : <p className="muted">这一页还没有正文。</p>;
}

export default function RepositoryWiki({ me, repo }: { me: MeResponse; repo: Repository }) {
  const [params] = useSearchParams();
  const [creating, setCreating] = useState(false);
  const [message, setMessage] = useState<WikiChange>();
  const client = useQueryClient();
  const userId = me.user!.id;
  const available = me.mode === 'gitea' && repo.permissions.read && repo.wikiEnabled !== false && !repo.externalWiki;
  const writable = available && repo.permissions.write && !repo.archived;
  const base = `/repos/${repo.id}/wiki/pages`;
  const index = useWikiRead<WikiIndex>(userId, base, available);
  const write = useWorkflowWrite(me, repo.id, 'wiki-page');
  useWorkflowLeaveGuard(false, write.busy);
  const pages = index.data?.pages ?? [];
  const requested = params.get('page');
  const active = requested ? pages.find(page => page.name === requested) : pages.find(page => page.name === 'Home') ?? pages[0];
  const refresh = () => void client.invalidateQueries({ predicate: ({ queryKey: key }) => key[0] === 'wiki' && key[1] === userId && (key[2] === base || typeof key[2] === 'string' && key[2].startsWith(`${base}/`)) });
  const saved = (change: WikiChange) => { setMessage(change); refresh(); };

  return <section className="repository-wiki">
    <div className="collab-toolbar wiki-toolbar"><h2>项目 Wiki</h2>{writable && index.data && !index.error && !creating &&
      <button type="button" className="button primary" disabled={write.busy || !!write.pending} onClick={() => { setMessage(undefined); setCreating(true); }}>新建页面</button>}</div>
    {available && <WorkflowRecovery noun="Wiki 修改" write={write} read={target => observeWikiChange(base, target)} after={refresh} />}
    {available && write.error && <p className="inline-error" role="alert">{write.error}</p>}
    {available && message && <p className="collab-notice" role="status">{message.label}{!message.deleted && message.page !== active?.name && <>{' '}<Link to={`?${new URLSearchParams({ page: message.page })}`}>打开页面</Link></>}</p>}
    {!available ? <p className="collab-notice">{me.mode === 'demo' ? '连接真实项目后才可浏览 Wiki。' : repo.externalWiki ? '此项目使用外部 Wiki。' : '此项目的 Wiki 不可访问。'}</p>
      : index.error ? <WikiReadError error={index.error} retry={() => void index.refetch()} />
      : index.isPending ? <p role="status">正在读取 Wiki 目录…</p>
      : creating && writable ? <WikiEditor write={write} path={base} index={index.data} refresh={async () => (await index.refetch({ throwOnError: true })).data} onSuccess={saved} close={() => setCreating(false)} />
      : !index.data.available ? <p className="collab-notice">暂时无法读取 Wiki 目录。</p>
      : !pages.length ? <p className="muted">项目还没有 Wiki 页面。</p>
      : <div className="wiki-layout">
        <nav className="wiki-page-list" aria-label="Wiki 页面目录">
          <ul>{pages.map(page => <li key={page.name}>
            <Link to={`?${new URLSearchParams({ page: page.name })}`} aria-current={active?.name === page.name ? 'page' : undefined}>{page.title}</Link>
          </li>)}</ul>
        </nav>
        {active ? <WikiArticle key={active.name} userId={userId} path={`${base}/${encodeURIComponent(active.name)}`} write={write} writable={writable} onSuccess={saved} onStart={() => setMessage(undefined)} />
          : <p className="collab-notice">此页不在当前 Wiki 目录中。请从目录选择页面。</p>}
      </div>}
  </section>;
}

type ArticleActions = { write: ReturnType<typeof useWorkflowWrite>; writable: boolean; onSuccess: (change: WikiChange) => void; onStart: () => void };

function WikiArticle({ userId, path, write, writable, onSuccess, onStart }: { userId: number; path: string } & ArticleActions) {
  const current = useWikiRead<WikiPageSnapshot>(userId, path);
  const [history, setHistory] = useState(false);
  const [operation, setOperation] = useState<'edit' | 'delete' | null>(null);
  if (current.error) return <WikiReadError error={current.error} retry={() => void current.refetch()} />;
  if (current.isPending) return <p role="status">正在读取 Wiki 正文…</p>;
  const page = current.data.page;
  const blocked = write.busy || !!write.pending;
  const selected = writable && operation;
  return <article className="collab-card wiki-article">
    <header className="wiki-article-bar"><div><h3>{page.title}</h3><code title={page.commitSha}>{page.commitSha.slice(0, 8)}</code></div>
      <div className="collab-actions">
        {writable && !selected && !history && <>
          <button type="button" className="button secondary small" disabled={blocked} onClick={() => { onStart(); setOperation('edit'); }}>编辑正文</button>
          <button type="button" className="button secondary small" disabled={blocked} onClick={() => { onStart(); setOperation('delete'); }}>删除页面</button>
        </>}
        {!selected && <button type="button" className="button secondary small" disabled={write.busy} aria-expanded={history} onClick={() => setHistory(value => !value)}>{history ? '关闭历史' : '查看历史'}</button>}
      </div>
    </header>
    {selected === 'edit' ? <WikiEditor write={write} path={path} current={current.data} refresh={async () => (await current.refetch({ throwOnError: true })).data} onSuccess={onSuccess} close={() => setOperation(null)} /> : <WikiBody text={page.body} />}
    {selected === 'delete' && <WikiConfirm key={current.data.revision} operation="delete" write={write} path={`${path}/delete`} page={current.data} onSuccess={onSuccess} close={() => setOperation(null)} />}
    {history && <WikiHistory key={page.commitSha} userId={userId} path={`${path}/history`} currentCommit={page.commitSha} currentBody={page.body} refreshPage={() => void current.refetch()} write={write} writable={writable} onSuccess={onSuccess} onStart={onStart} />}
  </article>;
}

function WikiHistory({ userId, path, currentCommit, currentBody, refreshPage, write, writable, onSuccess, onStart }: { userId: number; path: string; currentCommit: string; currentBody: string; refreshPage: () => void } & ArticleActions) {
  const history = useWikiRead<WikiPageHistory>(userId, path);
  const [selected, setSelected] = useState('');
  const [restoring, setRestoring] = useState(false);
  const revision = useWikiRead<WikiHistoricalBody>(userId, `${path}/${encodeURIComponent(selected)}`, Boolean(selected));
  const changed = history.data && history.data.currentCommitSha !== currentCommit || revision.data && revision.data.currentCommitSha !== currentCommit;
  if (changed) return <p className="inline-error" role="alert">此页已有新版本。<button className="text-link" onClick={refreshPage}>重新读取当前页</button></p>;
  return <section className="collab-section">
    <h3>页面历史</h3>
    {history.error ? <WikiReadError error={history.error} retry={() => void history.refetch()} /> : history.isPending ? <p role="status">正在读取历史…</p>
      : <ul className="wiki-history-list">{history.data.commits.map(commit => <li key={commit.sha}>
        <button type="button" className="text-link" disabled={write.busy} aria-pressed={selected === commit.sha} onClick={() => { setSelected(commit.sha); setRestoring(false); }}>
          <code>{commit.sha.slice(0, 8)}</code> {commit.message}
        </button>
      </li>)}</ul>}
    {selected && <div className="wiki-history-body">
      <h4>历史版本 <code>{selected.slice(0, 8)}</code></h4>
      {revision.error ? <WikiReadError error={revision.error} retry={() => void revision.refetch()} /> : revision.isPending ? <p role="status">正在读取历史正文…</p>
        : <><WikiBody text={revision.data.body} />{writable && currentBody !== revision.data.body && (restoring
          ? <WikiConfirm key={revision.data.revision} operation="restore" write={write} path={`${path}/restore`} page={revision.data} onSuccess={onSuccess} close={() => setRestoring(false)} />
          : <button type="button" className="button secondary small" disabled={write.busy || !!write.pending} onClick={() => { onStart(); setRestoring(true); }}>使用此历史版本</button>)}</>}
    </div>}
  </section>;
}
