import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Check, ChevronDown, Search, SlidersHorizontal, X } from 'lucide-react';
import type { RepositorySort, RepositoryFilter } from '../shared/contracts';
import './discovery.css';

const sorts: Array<{ value: RepositorySort; label: string }> = [{ value: 'updated', label: '最近更新' }, { value: 'stars', label: 'Star 最多' }, { value: 'created', label: '最新创建' }, { value: 'alpha', label: '名称 A–Z' }];
const filters: Array<{ value: RepositoryFilter; label: string }> = [{ value: 'all', label: '全部项目' }, { value: 'owned', label: '我创建的' }, { value: 'starred', label: '我的收藏' }];
export function useRepositoryQuery() {
  const [params, setParams] = useSearchParams(), query = params.get('q') || '';
  const sort = sorts.find(item => item.value === params.get('sort'))?.value || 'updated';
  const filter = filters.find(item => item.value === params.get('filter'))?.value || 'all';
  const rawPage = Number(params.get('page') || '1'), page = Number.isSafeInteger(rawPage) && rawPage > 0 && rawPage <= 10000 ? rawPage : 1;
  const [input, setInput] = useState(query);
  useEffect(() => { setInput(query); }, [query]);
  useEffect(() => { const timer = setTimeout(() => { if (input !== query) setParams(previous => { const next = new URLSearchParams(previous); if (input) next.set('q', input); else next.delete('q'); next.delete('page'); return next; }, { replace: true }); }, 250); return () => clearTimeout(timer); }, [input, query, setParams]);
  const change = (key: 'sort' | 'filter' | 'page', value: string) => setParams(previous => { const next = new URLSearchParams(previous); if (value === 'all' || value === 'updated' || value === '1') next.delete(key); else next.set(key, value); if (key !== 'page') next.delete('page'); return next; });
  return { query, input, setInput, sort, filter, page, setPage: (next: number) => change('page', String(next)), setSort: (next: RepositorySort) => change('sort', next), setFilter: (next: RepositoryFilter) => change('filter', next), reset: () => { setInput(''); setParams({}); } };
}
export default function RepositorySearch({ state, scope }: { state: ReturnType<typeof useRepositoryQuery>; scope: 'mine' | 'campus' }) {
  const menu = useRef<HTMLDetailsElement>(null), sortLabel = sorts.find(item => item.value === state.sort)!.label;
  const filterLabel = state.filter === 'all' ? scope === 'mine' ? '全部参与项目' : '全部校内分享' : filters.find(item => item.value === state.filter)!.label;
  const close = () => { if (menu.current) menu.current.open = false; };
  useEffect(() => { const outside = (event: PointerEvent) => { if (menu.current && !menu.current.contains(event.target as Node)) close(); }; document.addEventListener('pointerdown', outside); return () => document.removeEventListener('pointerdown', outside); }, []);
  return <div className="repository-search"><label className="repository-search-input"><Search size={16} aria-hidden="true" /><input type="search" aria-label="搜索项目名称" placeholder={scope === 'mine' ? '搜索你参与的项目…' : '搜索校内分享项目…'} value={state.input} onChange={event => state.setInput(event.target.value)} /></label>{state.input && <button type="button" className="icon-button" aria-label="清空项目搜索" onClick={() => state.setInput('')}><X size={14} /></button>}
    <details ref={menu} className="repository-search-options" onKeyDown={event => {
      if (event.key === 'Escape') { close(); menu.current?.querySelector('summary')?.focus(); }
      if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key) && menu.current?.open) { const items = Array.from(menu.current.querySelectorAll<HTMLElement>('[role="menuitemradio"]')); const current = items.indexOf(document.activeElement as HTMLElement); const index = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1 : event.key === 'ArrowDown' ? (current + 1) % items.length : (current - 1 + items.length) % items.length; event.preventDefault(); items[index]?.focus(); }
    }}><summary aria-label={`排序与筛选：${sortLabel}，${filterLabel}`}><SlidersHorizontal size={14} /><span>{sortLabel}{state.filter !== 'all' ? ` · ${filterLabel}` : ''}</span><ChevronDown size={12} /></summary><div className="repository-search-menu" role="menu" aria-label="项目排序与筛选"><div className="search-menu-label">排序</div>{sorts.map(item => <button key={item.value} role="menuitemradio" aria-checked={state.sort === item.value} onClick={() => { state.setSort(item.value); close(); menu.current?.querySelector('summary')?.focus(); }}><span>{item.label}</span>{state.sort === item.value && <Check size={14} />}</button>)}<div className="search-menu-label">筛选</div>{filters.map(item => <button key={item.value} role="menuitemradio" aria-checked={state.filter === item.value} onClick={() => { state.setFilter(item.value); close(); menu.current?.querySelector('summary')?.focus(); }}><span>{item.value === 'all' ? scope === 'mine' ? '全部参与项目' : '全部校内分享' : item.label}</span>{state.filter === item.value && <Check size={14} />}</button>)}{(state.sort !== 'updated' || state.filter !== 'all') && <button className="search-menu-reset" role="menuitem" onClick={() => { state.reset(); close(); }}>清除筛选与排序</button>}</div></details>
  </div>;
}
