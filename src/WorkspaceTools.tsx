import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, ChevronRight, LayoutGrid, Plus, Search, X } from 'lucide-react';
import type { MeResponse } from '../shared/contracts';
import { useDisplayMode } from './DisplayMode';
import { useWorkspaceRepositories } from './Workbench';
import {
  canOpenProjectTool, categoryNames, categoryOrder, isTrialNotice, projectToolHref,
  toolById, toolHref, toolLabel, workspaceTools, type WorkspaceMode,
} from './workspace-tool-catalog';
import './workspace-tools.css';

const limit = 8;
const defaults: Record<WorkspaceMode, string[]> = {
  light: ['documents', 'upload', 'versions', 'reviews', 'teaching'],
  professional: ['reader', 'code-upload', 'refs', 'pulls', 'builds', 'board'],
};
type Pins = { ids: string[]; save: (ids: string[]) => boolean; sessionOnly: boolean };
const editable = (id: string) => { const tool = toolById.get(id); return !!tool && !isTrialNotice(tool); };
const sanitize = (ids: unknown): string[] | null => Array.isArray(ids)
  ? [...new Set(ids.filter((id): id is string => typeof id === 'string' && editable(id)))].slice(0, limit)
  : null;
const initial = (key: string, mode: WorkspaceMode) => {
  try { return sanitize(JSON.parse(localStorage.getItem(key) || 'null')) ?? defaults[mode].filter(editable); }
  catch { return defaults[mode].filter(editable); }
};

export function useWorkspacePins(me: MeResponse): Pins {
  const { mode } = useDisplayMode();
  const account = `luojia:workspace-tools:v1:${me.mode}:${me.user!.id}`;
  const keyFor = (m: WorkspaceMode) => `${account}:${m}`;
  const [pins, setPins] = useState(() => ({
    light: initial(keyFor('light'), 'light'), professional: initial(keyFor('professional'), 'professional'),
  }));
  const [transient, setTransient] = useState<Partial<Record<WorkspaceMode, boolean>>>({});
  const save = (selection: string[]) => {
    const ids = sanitize(selection) ?? [];
    setPins(prev => ({ ...prev, [mode]: ids }));
    try {
      localStorage.setItem(keyFor(mode), JSON.stringify(ids));
      setTransient(prev => ({ ...prev, [mode]: false }));
      return true;
    } catch {
      setTransient(prev => ({ ...prev, [mode]: true }));
      return false;
    }
  };
  return { ids: pins[mode], save, sessionOnly: !!transient[mode] };
}

export function WorkspaceShortcuts({ pins }: { pins: Pins }) {
  const { mode } = useDisplayMode();
  return <section className="workspace-shortcuts" aria-labelledby="workspace-shortcuts-title">
    <header><h2 id="workspace-shortcuts-title">常用功能</h2>
      <div className="workspace-shortcut-actions"><Link className="text-link" to="/tools?edit=1&from=home">编辑常用</Link><Link className="text-link" to="/tools"><LayoutGrid size={15} aria-hidden="true" />更多</Link></div>
    </header>
    {pins.ids.length ? <ul>{pins.ids.map(id => {
      const tool = toolById.get(id)!;
      return <li key={id} data-tool-category={tool.category}><Link to={toolHref(tool)}><span className="tool-symbol" aria-hidden="true"><tool.icon size={21} /></span><span>{toolLabel(tool, mode)}</span></Link></li>;
    })}</ul> : <p className="workspace-tools-note">还没有常用功能，可以从「编辑常用」添加。</p>}
    {pins.sessionOnly && <p className="workspace-tools-note" role="status">浏览器未保存设置，当前会话仍可使用这些入口。</p>}
  </section>;
}

function ProjectToolPicker({ me, toolId }: { me: MeResponse; toolId: string }) {
  const { mode } = useDisplayMode();
  const tool = toolById.get(toolId)!;
  const [page, setPage] = useState(1);
  const [input, setInput] = useState('');
  const [query, setQuery] = useState('');
  const data = useWorkspaceRepositories(me.user!.id, query, page, 'updated', 'all');
  const projects = data.data?.items.filter(item => canOpenProjectTool(tool, item.repository)) ?? [];
  const next = page * 12 < (data.data?.total ?? 0);
  const search = (event: FormEvent) => { event.preventDefault(); setQuery(input.trim()); setPage(1); };
  return <section className="tools-directory">
    <Link to="/tools" className="back-link"><ArrowLeft size={15} aria-hidden="true" />全部功能</Link>
    <h1>{toolLabel(tool, mode)}：选择项目</h1>
    <p className="workspace-tools-note">从你参与的项目中选择一个，原有项目权限仍然有效。</p>
    <form className="tool-picker-search" onSubmit={search}>
      <label><Search size={17} aria-hidden="true" /><input type="search" aria-label="搜索项目" value={input} onChange={e => setInput(e.target.value)} placeholder="输入项目名称" maxLength={200} /></label>
      <button className="button secondary" type="submit">搜索</button>
    </form>
    {data.isPending ? <p role="status">正在读取项目…</p> : data.error ? <p role="alert">暂时无法读取项目。 <button type="button" className="text-link" onClick={() => void data.refetch()}>重试</button></p>
      : <>
        {projects.length > 0 ? <ul className="tool-projects">{projects.map(({ repository }) => <li key={repository.id}>
          <Link to={projectToolHref(tool, repository.id)}><strong>{repository.name}</strong><small>{repository.owner}</small><ChevronRight size={16} aria-hidden="true" /></Link>
        </li>)}</ul> : <p className="workspace-tools-note">本页没有可使用此功能的项目。可以更换搜索词{next ? '或查看下一页' : ''}。</p>}
        {(page > 1 || next) && <div className="pagination"><button className="button secondary" disabled={page === 1} onClick={() => setPage(page - 1)}>上一页</button><span>第 {page} 页</span><button className="button secondary" disabled={!next} onClick={() => setPage(page + 1)}>下一页</button></div>}
      </>}
  </section>;
}

export function WorkspaceToolDirectory({ me, pins }: { me: MeResponse; pins: Pins }) {
  const { mode } = useDisplayMode();
  const [params] = useSearchParams();
  const toolId = params.get('tool') ?? '';
  const target = toolById.get(toolId);
  if (target && 'project' in target) return <ProjectToolPicker key={toolId} me={me} toolId={toolId} />;
  const edit = params.get('edit') === '1';
  const home = params.get('from') === 'home';
  return <ToolDirectory key={`${mode}:${edit}:${home}`} mode={mode} edit={edit} home={home} pins={pins} />;
}

function ToolDirectory({ mode, edit, home, pins }: { mode: WorkspaceMode; edit: boolean; home: boolean; pins: Pins }) {
  const [draft, setDraft] = useState(pins.ids);
  const [search, setSearch] = useState('');
  const navigate = useNavigate();
  const query = search.trim().toLowerCase();
  const matches = workspaceTools.filter(tool => `${toolLabel(tool, mode)} ${tool.label} ${tool.codeLabel || ''} ${tool.hint} ${categoryNames[tool.category]}`.toLowerCase().includes(query));
  const move = (index: number, step: -1 | 1) => setDraft(order => {
    const next = index + step;
    if (next < 0 || next >= order.length) return order;
    const copy = [...order]; [copy[index], copy[next]] = [copy[next], copy[index]]; return copy;
  });
  const toggle = (id: string) => setDraft(order => order.includes(id) ? order.filter(item => item !== id)
    : order.length < limit && editable(id) ? [...order, id] : order);
  return <section className="tools-directory">
    <header className="tools-directory-header">
      <div><Link to="/" className="back-link"><ArrowLeft size={15} aria-hidden="true" />返回工作台</Link><h1>{edit ? '编辑常用功能' : '全部功能'}</h1></div>
      {edit ? <div className="tools-edit-actions">
        <Link className="button secondary" to={home ? '/' : '/tools'}>取消</Link>
        <button type="button" className="button primary" onClick={() => { pins.save(draft); navigate(home ? '/' : '/tools'); }}>保存常用</button>
      </div> : <Link className="button secondary" to="/tools?edit=1">编辑常用</Link>}
    </header>
    {!edit && pins.sessionOnly && <p className="workspace-tools-note" role="status">设置保留在当前会话，刷新后可能丢失。</p>}
    <div className={edit ? 'tools-edit-layout' : undefined}>
      {edit && <section className="tools-pinned-editor" aria-label="已选常用功能">
        <header><h2>首页顺序</h2><span role="status">已选 {draft.length} / {limit}</span><button type="button" className="text-link" onClick={() => setDraft(defaults[mode].filter(editable))}>恢复默认</button></header>
        {draft.length ? <ol>{draft.map((id, index) => {
          const tool = toolById.get(id)!;
          const label = toolLabel(tool, mode);
          return <li key={id}><strong>{label}</strong>
            <button type="button" className="icon-button" aria-label={`上移 ${label}`} disabled={index === 0} onClick={() => move(index, -1)}><ArrowUp size={16} /></button>
            <button type="button" className="icon-button" aria-label={`下移 ${label}`} disabled={index === draft.length - 1} onClick={() => move(index, 1)}><ArrowDown size={16} /></button>
            <button type="button" className="icon-button" aria-label={`移除 ${label}`} onClick={() => toggle(id)}><X size={16} /></button>
          </li>;
        })}</ol> : <p className="workspace-tools-note">从功能目录添加常用功能。</p>}
      </section>}
      <div className="tools-browser">
        <label className="tools-directory-search"><Search size={18} aria-hidden="true" /><input type="search" aria-label="搜索功能" placeholder="搜索功能，例如「版本」或「构建」" value={search} onChange={e => setSearch(e.target.value)} /></label>
        {!matches.length && <p className="workspace-tools-note" role="status">没有符合条件的功能。</p>}
        {categoryOrder[mode].map(category => {
          const items = matches.filter(item => item.category === category);
          return items.length > 0 && <section key={category} className="tools-category" data-tool-category={category}>
            <h2>{categoryNames[category]}</h2>
            <ul>{items.map(tool => {
              const label = toolLabel(tool, mode);
              const chosen = draft.includes(tool.id);
              const unavailable = isTrialNotice(tool);
              return <li key={tool.id} data-pinned={edit && chosen ? 'true' : undefined}>
                <Link to={toolHref(tool)}><span className="tool-symbol" aria-hidden="true"><tool.icon size={20} /></span><span><strong>{label}</strong><small>{unavailable ? '本测试站未开放' : tool.hint}</small></span></Link>
                {edit && <button type="button" className="icon-button tool-pin" aria-label={`将${label}设为常用功能`} aria-pressed={chosen} title={chosen ? '从常用功能移除' : '添加到常用功能'} disabled={unavailable || !chosen && draft.length >= limit} onClick={() => toggle(tool.id)}>{chosen ? <X size={17} /> : <Plus size={17} />}</button>}
                {!edit && <ArrowRight className="tool-row-arrow" size={15} aria-hidden="true" />}
              </li>;
            })}</ul>
          </section>;
        })}
      </div>
    </div>
  </section>;
}
