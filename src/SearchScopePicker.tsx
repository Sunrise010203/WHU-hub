import { useState, type FormEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import { X } from 'lucide-react';
import type { Repository } from '../shared/contracts';
import { CompactSelect } from './CompactSelect';
import { searchRepositories, validKeyword, workspaceSearchError, type RepositoryScope } from './search-workspace-api';

export type SelectedSearchRepo = {
  repo: Repository;
  kind: 'branch' | 'tag' | 'commit';
  ref: string;
};

const maxSelected = 5;
export const repositoryScopes = [{ value: 'mine', label: '我的项目' }, { value: 'campus', label: '校内分享' }] as const;

export function SearchChoice<T extends string>({ label, name, value, options, change, disabled }: {
  label: string;
  name?: string;
  value: T;
  options: readonly { value: T; label: string; disabled?: boolean }[];
  change: (value: T) => void;
  disabled?: boolean;
}) {
  return <div className="workspace-search-choice">
    <span>{label}</span><CompactSelect label={name ?? label} value={value} options={[...options]} onChange={value => change(value as T)} disabled={disabled} />
  </div>;
}

export function SearchScopePicker({ userId, code, selected, change }: {
  userId: number;
  code: boolean;
  selected: SelectedSearchRepo[];
  change: (repos: SelectedSearchRepo[]) => void;
}) {
  const [scope, setScope] = useState<RepositoryScope>('mine');
  const [keyword, setKeyword] = useState('');
  const [filter, setFilter] = useState({ q: '', page: 1 });
  const repos = useQuery({
    queryKey: ['workspace-search-repository-picker', userId, scope, filter],
    queryFn: ({ signal }) => searchRepositories(scope, filter.q, filter.page, signal),
    retry: false, gcTime: 0, refetchOnWindowFocus: false,
  });
  const eligible = repos.data?.items.filter(repo => !selected.some(item => item.repo.id === repo.id) && (!code || !repo.empty)) ?? [];
  const hasNext = !!repos.data && filter.page < 10000 && filter.page * repos.data.pageSize < repos.data.total;
  const add = (id: number) => {
    const repo = eligible.find(item => item.id === id);
    if (repo && selected.length < maxSelected) change([...selected, { repo, kind: 'branch', ref: repo.defaultBranch }]);
  };
  const update = (id: number, info: Partial<Pick<SelectedSearchRepo, 'kind' | 'ref'>>) => {
    change(selected.map(item => item.repo.id === id ? { ...item, ...info } : item));
  };

  function filterProjects(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const q = keyword.trim();
    if (!q || validKeyword(q)) setFilter({ q, page: 1 });
  }

  return <fieldset className="workspace-search-scope">
    <legend>搜索范围 <span>{selected.length}/{maxSelected} 个项目</span></legend>
    <details className="workspace-search-picker" open>
      <summary>{selected.length ? '继续添加项目' : '选择项目'}</summary>
      <form onSubmit={filterProjects} className="workspace-search-pick-form">
        <SearchChoice label="项目来源" value={scope} options={repositoryScopes} change={value => {
          setScope(value); setFilter({ q: filter.q, page: 1 });
        }} />
        <label>筛选范围内的项目<input type="search" value={keyword} onChange={event => setKeyword(event.target.value)} /></label>
        <button className="button secondary" disabled={!!keyword.trim() && !validKeyword(keyword.trim())}>筛选</button>
      </form>
      {repos.isPending ? <p role="status">正在读取项目…</p> : repos.error ? <p role="alert">{workspaceSearchError(repos.error)}</p> :
        <><SearchChoice label="加入搜索范围" value="" change={value => add(Number(value))} disabled={!eligible.length || selected.length >= maxSelected}
          options={[{ value: '', label: eligible.length ? '选择一个项目' : '当前页没有可添加的项目', disabled: true },
            ...eligible.map(repo => ({ value: String(repo.id), label: repo.owner + '/' + repo.name }))]} />
        {(filter.page > 1 || hasNext) && <SearchPages page={filter.page} hasNext={hasNext} change={page => setFilter({ ...filter, page })} label="项目选择分页" />}</>}
    </details>
    {selected.length > 0 && <ul className="workspace-search-selected">{selected.map(({ repo, kind, ref }) => <li key={repo.id}>
      <div className="workspace-search-selected-name"><strong><code>{repo.owner}/{repo.name}</code></strong>
        <button className="icon-button" type="button" aria-label={'移除 ' + repo.name} onClick={() => change(selected.filter(item => item.repo.id !== repo.id))}><X size={16} /></button></div>
      {code && <div className="workspace-search-versions">
        <SearchChoice label="版本类型" name={repo.name + ' 版本类型'} value={kind}
          options={[{ value: 'branch', label: '分支' }, { value: 'tag', label: '标签' }, { value: 'commit', label: '固定提交' }]}
          change={next => update(repo.id, { kind: next, ref: next === 'branch' ? repo.defaultBranch : '' })} />
        <label>{kind === 'commit' ? '完整提交 SHA' : kind === 'tag' ? '标签名' : '分支名'}
          <input value={ref} aria-label={repo.name + ' 版本'} autoComplete="off" spellCheck={false} onChange={event => update(repo.id, { ref: event.target.value })} />
        </label>
      </div>}
    </li>)}</ul>}
  </fieldset>;
}

export function SearchPages({ page, hasNext, change, label = '搜索结果分页' }: {
  page: number;
  hasNext: boolean;
  change: (page: number) => void;
  label?: string;
}) {
  return <nav className="workspace-search-pages" aria-label={label}>
    <button type="button" className="button secondary small" disabled={page <= 1} onClick={() => change(page - 1)}>上一页</button>
    <span>第 {page} 页</span>
    <button type="button" className="button secondary small" disabled={!hasNext} onClick={() => change(page + 1)}>下一页</button>
  </nav>;
}
