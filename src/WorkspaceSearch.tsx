import { useState, type FormEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Code2, Folder, GitPullRequest, MessageCircle, MessageSquare, Search } from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import type { MeResponse } from '../shared/contracts';
import { useDisplayMode } from './DisplayMode';
import { resolveVersion } from './RepositoryRefs';
import { repositoryScopes, SearchChoice, SearchPages, SearchScopePicker, type SelectedSearchRepo } from './SearchScopePicker';
import {
  validKeyword, validSearchSha, workspaceSearch, workspaceSearchError,
  type DiscussionState, type RepositoryScope, type SearchKind, type SearchRequest, type SearchResponse,
} from './search-workspace-api';
import './workspace-search.css';

const kinds = [
  { id: 'projects', label: '项目', icon: Folder },
  { id: 'code', label: '代码', icon: Code2 },
  { id: 'issues', label: '问题讨论', codeLabel: 'Issue', icon: MessageSquare },
  { id: 'pulls', label: '修改审核', codeLabel: 'PR', icon: GitPullRequest },
  { id: 'comments', label: '评论', icon: MessageCircle },
] as const;

type Submission = Exclude<SearchRequest, { kind: 'code' }> | { kind: 'code'; q: string; selected: SelectedSearchRepo[] };
type DiscussionFilters = { owner: string; created_by: string; created: boolean; assigned: boolean; labels: string; milestones: string; since: string; before: string };
const defaultFilters: DiscussionFilters = { owner: '', created_by: '', created: false, assigned: false, labels: '', milestones: '', since: '', before: '' };

function prepareFilters(filters: DiscussionFilters, login: string) {
  const result: Record<string, string> = {};
  for (const key of ['owner', 'created_by'] as const) {
    const value = filters[key].trim();
    if (value && !/^[a-z0-9][a-z0-9._-]{0,99}$/i.test(value)) throw Error('仓库所有者和作者需填写有效的账号名。');
    if (value) result[key] = value;
  }
  if (filters.created && result.created_by && result.created_by.toLowerCase() !== login.toLowerCase()) throw Error('“由我创建”与所填作者冲突。');
  if (filters.created) result.created = 'true';
  if (filters.assigned) result.assigned = 'true';
  for (const key of ['labels', 'milestones'] as const) {
    if (!filters[key].trim()) continue;
    const values = filters[key].split(/[,，]/).map(value => value.trim());
    if (values.length > 5 || new Set(values).size !== values.length || values.some(value => !value || new TextEncoder().encode(value).length > 100 || /[\x00-\x1f\x7f-\x9f]/.test(value))) {
      throw Error('标签和里程碑各可填写最多 5 个不同的名称，请用逗号分隔。');
    }
    result[key] = values.join(',');
  }
  for (const key of ['since', 'before'] as const) {
    const date = filters[key];
    if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) throw Error('请输入有效的更新日期。');
    if (date) result[key] = date + (key === 'since' ? 'T00:00:00Z' : 'T23:59:59Z');
  }
  if (result.since && result.before && result.since >= result.before) throw Error('结束日期应当天或晚于起始日期。');
  return result;
}

export default function WorkspaceSearch({ me }: { me: MeResponse }) {
  const [params, setParams] = useSearchParams();
  const [keyword, setKeyword] = useState('');
  const mode = useDisplayMode().mode;
  const kind = kinds.find(item => item.id === params.get('type')) ?? kinds[0];
  return <section className="workspace-search">
    <h1>搜索工作区</h1>
    <nav className="workspace-search-tabs" aria-label="搜索类型">
      {kinds.map(item => <button type="button" key={item.id} aria-pressed={kind.id === item.id} onClick={() => {
        if (kind.id !== item.id) setParams(item.id === 'projects' ? {} : { type: item.id }, { replace: true });
      }}><item.icon size={16} aria-hidden="true" />{mode === 'professional' && 'codeLabel' in item ? item.codeLabel : item.label}</button>)}
    </nav>
    <SearchForm key={kind.id} me={me} kind={kind.id} keyword={keyword} setKeyword={setKeyword} />
  </section>;
}

function SearchForm({ me, kind, keyword, setKeyword }: {
  me: MeResponse;
  kind: SearchKind;
  keyword: string;
  setKeyword: (value: string) => void;
}) {
  const [selected, setSelected] = useState<SelectedSearchRepo[]>([]);
  const [scope, setScope] = useState<RepositoryScope>('mine');
  const [state, setState] = useState<DiscussionState>('all');
  const [discussion, setDiscussion] = useState<'all' | 'issues' | 'pulls'>('all');
  const [filters, setFilters] = useState(defaultFilters);
  const [inputError, setInputError] = useState('');
  const [submitted, setSubmitted] = useState<{ attempt: number; input: Submission } | null>(null);
  const user = me.user!;
  const result = useQuery({
    queryKey: ['workspace-search', user.id, submitted],
    enabled: !!submitted,
    queryFn: async ({ signal }) => {
      const draft = submitted!.input;
      if (draft.kind !== 'code') return workspaceSearch(draft, signal);
      const targets = await Promise.all(draft.selected.map(async item => ({
        repositoryId: item.repo.id,
        commitSha: item.kind === 'commit' ? item.ref : (await resolveVersion(item.repo.id, item.kind, item.ref, signal)).commitSha,
      })));
      if (!targets.every(target => validSearchSha(target.commitSha))) throw Error('无法核对所选版本，请检查分支、标签或提交。');
      return workspaceSearch({ kind: 'code', q: draft.q, targets }, signal);
    },
    retry: false, gcTime: 0, refetchOnWindowFocus: false, refetchOnReconnect: false,
  });
  const needsScope = kind === 'code' || kind === 'comments';
  const pagedDiscussion = kind === 'issues' || kind === 'pulls';
  const submit = (input: Submission) => setSubmitted(previous => ({ input, attempt: (previous?.attempt ?? 0) + 1 }));
  const setFilter = <K extends keyof DiscussionFilters>(key: K, value: DiscussionFilters[K]) => setFilters(prev => ({ ...prev, [key]: value }));

  function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setInputError('');
    const q = kind === 'code' ? keyword : keyword.trim();
    try {
      if (!validKeyword(q)) throw Error('请输入关键词，长度最多 200 字节。');
      if (needsScope && !selected.length) throw Error('请先选择至少一个项目。');
      switch (kind) {
        case 'projects': submit({ kind, q, scope, page: 1 }); break;
        case 'code':
          if (selected.some(item => !item.ref || (item.kind === 'commit' && !validSearchSha(item.ref)))) throw Error('请填写分支名、标签名或完整的 40 位小写提交 SHA。');
          submit({ kind, q, selected });
          break;
        case 'comments': submit({ kind, q, state, discussion, repos: selected.map(item => item.repo.id) }); break;
        default: submit({ kind, q, state, page: 1, filters: prepareFilters(filters, user.login) });
      }
    } catch (error) {
      setInputError(error instanceof Error ? error.message : '请核对输入后重试。');
    }
  }

  function turnPage(page: number) {
    if (submitted && 'page' in submitted.input) submit({ ...submitted.input, page });
  }

  return <>
    {needsScope && <SearchScopePicker userId={user.id} code={kind === 'code'} selected={selected} change={setSelected} />}
    <form className="workspace-search-form" role="search" aria-label="搜索内容" onSubmit={search}>
      <div className="workspace-search-controls">
        <label className="workspace-search-keyword">关键词<input type="search" value={keyword} placeholder={kind === 'code' ? '输入要查找的代码片段' : '输入要查找的内容'} onChange={event => { setKeyword(event.target.value); setInputError(''); }} /></label>
        {kind === 'projects' && <SearchChoice label="项目范围" value={scope} options={repositoryScopes} change={setScope} />}
        {(kind === 'comments' || pagedDiscussion) && <SearchChoice label="状态" value={state} change={setState}
          options={[{ value: 'all', label: '全部状态' }, { value: 'open', label: '进行中' }, { value: 'closed', label: '已关闭' }]} />}
        {kind === 'comments' && <SearchChoice label="评论来自" value={discussion} change={setDiscussion}
          options={[{ value: 'all', label: '全部讨论' }, { value: 'issues', label: '问题讨论' }, { value: 'pulls', label: '修改审核' }]} />}
        <button className="button primary" disabled={result.isFetching}><Search size={16} /> 搜索</button>
      </div>
      {pagedDiscussion && <details className="workspace-search-advanced">
        <summary>高级筛选 {Object.values(filters).filter(Boolean).length > 0 && <span>· 已填写 {Object.values(filters).filter(Boolean).length} 项</span>}</summary>
        <div className="workspace-search-filter-grid">
          <label>仓库所有者<input value={filters.owner} onChange={event => setFilter('owner', event.target.value)} /></label>
          <label>作者账号<input value={filters.created_by} onChange={event => setFilter('created_by', event.target.value)} /></label>
          <label>标签（逗号分隔）<input value={filters.labels} onChange={event => setFilter('labels', event.target.value)} /></label>
          <label>里程碑（逗号分隔）<input value={filters.milestones} onChange={event => setFilter('milestones', event.target.value)} /></label>
          <label>更新日期从（UTC）<input type="date" value={filters.since} onChange={event => setFilter('since', event.target.value)} /></label>
          <label>更新日期至（UTC）<input type="date" value={filters.before} onChange={event => setFilter('before', event.target.value)} /></label>
        </div>
        <div className="workspace-search-filter-actions">
          <label><input type="checkbox" checked={filters.created} onChange={event => setFilter('created', event.target.checked)} />由我创建</label>
          <label><input type="checkbox" checked={filters.assigned} onChange={event => setFilter('assigned', event.target.checked)} />分配给我</label>
          <button className="button secondary small" type="button" onClick={() => setFilters(defaultFilters)}>清除高级条件</button>
        </div>
      </details>}
      {inputError && <p className="inline-error" role="alert">{inputError}</p>}
    </form>
    {submitted && <section className="workspace-search-results" aria-label="搜索结果">
      <h2>“{submitted.input.q}”的搜索结果</h2>
      {result.isFetching ? <p role="status">正在搜索…</p> : result.error ? <p className="inline-error" role="alert">
        {workspaceSearchError(result.error, submitted.input.kind !== 'code' ? submitted.input : undefined)}
      </p> : result.data && <SearchResults result={result.data} input={submitted.input} turnPage={turnPage} />}
    </section>}
  </>;
}

function SearchResults({ result, input, turnPage }: { result: SearchResponse; input: Submission; turnPage: (page: number) => void }) {
  if (result.kind === 'projects') {
    const { items, total, page, pageSize } = result.data;
    return <><p className="workspace-search-facts">{input.kind === 'projects' && input.scope === 'campus' ? '校内分享' : '我的项目'} · {total} 个项目</p>
      {items.length ? <ul className="workspace-search-list">{items.map(repo => <li key={repo.id}><Link to={'/repo/' + repo.id}><strong><code>{repo.owner}/{repo.name}</code></strong>
        {repo.description && <span>{repo.description}</span>}</Link></li>)}</ul> : <EmptyResults />}
      {(page > 1 || page * pageSize < total) && <SearchPages page={page} hasNext={page < 10000 && page * pageSize < total} change={turnPage} />}</>;
  }
  if (result.kind === 'code') {
    const { files, targets, scannedFiles, binaryFiles, excluded, coverage } = result.data;
    const skipped = [binaryFiles && binaryFiles + ' 个二进制文件', excluded.symlinks && excluded.symlinks + ' 个符号链接', excluded.submodules && excluded.submodules + ' 个子模块'].filter(Boolean);
    return <><p className="workspace-search-facts">检索 {targets.length} 个固定提交 · {coverage === 'snapshot-index' ? '索引覆盖' : coverage === 'native-candidates' ? '核对' : '扫描'} {scannedFiles} 个文件 · 命中 {files.length} 个文件</p>
      {skipped.length > 0 && <p className="workspace-search-facts">跳过 {skipped.join('、')}</p>}
      {input.kind === 'code' && <ul className="workspace-search-targets">{targets.map((target, index) => <li key={target.repositoryId}><code>{input.selected[index].repo.owner}/{input.selected[index].repo.name} @ <span title={target.commitSha}>{target.commitSha.slice(0, 12)}</span></code></li>)}</ul>}
      {files.length ? <ul className="workspace-search-list workspace-search-code">{files.map(file => <li key={file.repository.id + ':' + file.path}>
        <strong><code>{file.repository.owner}/{file.repository.name} · {file.path}</code></strong>
        <ul>{file.matches.map(match => <li key={match.line}><Link to={'/repo/' + file.repository.id + '?' + new URLSearchParams({ view: 'code', ref: file.commitSha, path: file.path }) + '#L' + match.line}>
          <span>第 {match.line} 行</span><code>{match.text}</code>
        </Link></li>)}</ul>
      </li>)}</ul> : <EmptyResults />}</>;
  }
  if (result.kind === 'comments') {
    const { comments, repositories, scannedComments } = result.data;
    return <><p className="workspace-search-facts">在 {repositories.length} 个项目中扫描 {scannedComments} 条评论 · 命中 {comments.length} 条</p>
      {comments.length ? <ul className="workspace-search-list">{comments.map(hit => <li key={hit.repository.id + ':' + hit.id}>
        <Link to={'/repo/' + hit.repository.id + '/' + hit.discussion.kind + '/' + hit.discussion.number + '#comment-' + hit.id}>
          <strong>{hit.discussion.title} <code>#{hit.discussion.number}</code></strong>
          <span>{hit.repository.owner}/{hit.repository.name} · @{hit.author.login}</span>
          <span>{snippet(hit.body, input.q)}</span>
        </Link>
      </li>)}</ul> : <EmptyResults />}</>;
  }
  const hits = result.kind === 'issues' ? result.data.issues : result.data.pulls;
  const { page, hasMore } = result.data;
  return <><p className="workspace-search-facts">当前可访问的项目 · 本页 {hits.length} 条</p>
    {hits.length ? <ul className="workspace-search-list">{hits.map(hit => <li key={hit.repository.id + ':' + hit.number}>
      <Link to={'/repo/' + hit.repository.id + '/' + result.kind + '/' + hit.number}>
        <strong>{hit.title} <code>#{hit.number}</code></strong>
        <span>{hit.repository.owner}/{hit.repository.name} · {'merged' in hit && hit.merged ? '已合并' : hit.state === 'open' ? '进行中' : '已关闭'}</span>
      </Link>
    </li>)}</ul> : <EmptyResults />}
    {(page > 1 || hasMore) && <SearchPages page={page} hasNext={hasMore && page < 10000} change={turnPage} />}</>;
}

function EmptyResults() {
  return <p className="workspace-search-empty">所选范围内没有匹配结果。</p>;
}

function snippet(body: string, query: string) {
  const index = body.indexOf(query);
  const start = Math.max(0, index - 70);
  const end = Math.min(body.length, start + 340);
  return (start ? '…' : '') + body.slice(start, end) + (end < body.length ? '…' : '');
}
