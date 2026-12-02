import { useState, type FormEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Search } from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import { validCodeSearchFolder, type CodeSearchResult } from '../shared/code-search';
import type { MeResponse, Repository, TreeResponse } from '../shared/contracts';
import { API, ApiFailure, request } from './api';
import './repository-code-search.css';

const validCommit = (commit: string) => /^[a-f0-9]{40}$/.test(commit);
const resultUrl = (repositoryId: number, commit: string, path: string, line: number) =>
  `/repo/${repositoryId}?${new URLSearchParams({ view: 'code', ref: commit, path })}#L${line}`;

function searchError(error: unknown) {
  if (error instanceof ApiFailure) {
    if (error.code === 'CODE_SEARCH_DISABLED') return '当前环境尚未开启项目代码搜索。';
    if (error.code === 'CODE_SEARCH_LIMIT') return '当前范围超出检索容量，请输入更具体的目录。';
    if (error.code === 'CODE_SEARCH_FOLDER_NOT_FOUND') return '这个提交里没有该目录，请核对目录名称与大小写。';
    if (error.status === 401 || error.status === 403 || error.status === 404) return '登录状态或项目权限有变化。请重新打开项目核对。';
  }
  return '暂时无法搜索代码。可以保留关键词，重新搜索。';
}

export default function RepositoryCodeSearch({ me, repo }: { me: MeResponse; repo: Repository }) {
  const [params] = useSearchParams();
  const selectedRef = params.get('ref') || repo.defaultBranch;
  const available = me.mode === 'gitea' && me.collaborationFeatures?.codeSearch === true && repo.permissions.read && !repo.empty;
  const tree = useQuery({
    queryKey: ['tree', me.user!.id, String(repo.id), selectedRef, ''],
    queryFn: ({ signal }) => request<TreeResponse>(`${API}/repos/${repo.id}/tree?${new URLSearchParams({ ref: selectedRef, path: '' })}`, signal),
    enabled: available,
    retry: false,
  });
  const commit = tree.data?.commitSha ?? '';
  return <section className="repository-code-search">
    <h2>搜索项目代码</h2>
    {!available ? <p className="collab-notice">{me.mode === 'demo' ? '连接真实项目后才可搜索代码。' :
      !me.collaborationFeatures?.codeSearch ? '当前环境尚未开启项目代码搜索。' :
        repo.empty ? '项目提交文件后才可搜索。' : '你没有读取此项目的权限。'}</p>
      : tree.error ? <p role="alert" className="inline-error">无法核对搜索版本。 <button className="text-link" onClick={() => void tree.refetch()}>重试</button></p>
      : tree.isPending ? <p role="status">正在核对项目版本…</p>
      : !validCommit(commit) ? <p role="alert" className="inline-error">无法确认此版本的完整提交编号。</p>
      : <CodeSearchForm key={`${me.user!.id}:${repo.id}:${commit}`} userId={me.user!.id} repositoryId={repo.id} commit={commit} />}
  </section>;
}

function CodeSearchForm({ userId, repositoryId, commit }: { userId: number; repositoryId: number; commit: string }) {
  const [keyword, setKeyword] = useState('');
  const [folder, setFolder] = useState('');
  const [submitted, setSubmitted] = useState<{ keyword: string; folder: string }>();
  const [validation, setValidation] = useState<{ field: 'keyword' | 'folder'; message: string }>();
  const result = useQuery({
    queryKey: ['project-code-search', userId, repositoryId, commit, submitted?.keyword, submitted?.folder],
    queryFn: ({ signal }) => request<CodeSearchResult>(`${API}/search/code?${new URLSearchParams({
      q: submitted!.keyword, targets: `${repositoryId}:${commit}`, ...(submitted!.folder && { folder: submitted!.folder }),
    })}`, signal, { cache: 'no-store' }),
    enabled: Boolean(submitted),
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });

  function search(event: FormEvent) {
    event.preventDefault();
    if (!keyword.trim() || new TextEncoder().encode(keyword).length > 200) {
      setValidation({ field: 'keyword', message: '请输入关键词，最多 200 字节。' });
      return;
    }
    if (folder && !validCodeSearchFolder(folder)) {
      setValidation({ field: 'folder', message: '请输入相对于项目根目录的路径，例如 src/components。' });
      return;
    }
    setValidation(undefined);
    if (keyword === submitted?.keyword && folder === submitted.folder) void result.refetch();
    else setSubmitted({ keyword, folder });
  }

  const files = result.data?.files ?? [];
  const lines = files.reduce((count, file) => count + file.matches.length, 0);
  return <>
    <p className="muted">提交 <code title={commit}>{commit.slice(0, 8)}</code> · 区分大小写</p>
    <form className="collab-form code-search-form" onSubmit={search}>
      <label>关键词<input type="search" required value={keyword} onChange={event => { setKeyword(event.target.value); setValidation(undefined); }}
        aria-invalid={validation?.field === 'keyword'} /></label>
      <label>目录（可选）<input type="text" value={folder} placeholder="例如 src/components" maxLength={2048}
        onChange={event => { setFolder(event.target.value); setValidation(undefined); }} aria-invalid={validation?.field === 'folder'} /></label>
      <button className="button primary" type="submit" disabled={result.isFetching}><Search size={15} aria-hidden="true" />搜索</button>
    </form>
    {validation && <p className="inline-error" role="alert">{validation.message}</p>}
    {result.isFetching ? <p role="status">正在搜索此提交…</p> : result.error ? <p role="alert" className="inline-error">{searchError(result.error)}</p> : result.data && <>
      <p className="muted" role="status">{result.data.folder ? <>目录 <code>{result.data.folder}</code> · </> : null}
        {files.length ? <>「{submitted?.keyword}」在 {files.length} 个文件中匹配 {lines} 行</> : <>此{result.data.folder ? '目录' : '提交'}中没有找到「{submitted?.keyword}」</>}</p>
      {files.length > 0 && <ul className="code-search-results" aria-label="代码搜索结果">
        {files.map(file => <li key={file.path}>
          <h3><code>{file.path}</code></h3>
          <ul>{file.matches.map(match => <li key={match.line}>
            <Link to={resultUrl(repositoryId, commit, file.path, match.line)}>
              <span className="code-search-line">{match.line}</span><code>{match.text}</code>
            </Link>
          </li>)}</ul>
        </li>)}
      </ul>}
    </>}
  </>;
}
