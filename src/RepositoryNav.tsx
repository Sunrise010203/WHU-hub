import { useEffect, useRef } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { ClipboardList, ExternalLink, Flag } from 'lucide-react';
import type { Repository } from '../shared/contracts';
import { useDisplayMode } from './DisplayMode';
import { canOpenProjectTool, categoryNames, categoryOrder, codeHistoryHref, projectToolHref, toolLabel, workspaceTools, type WorkspaceTool } from './workspace-tool-catalog';
import './collaboration.css';

type ProjectTool = Extract<WorkspaceTool, { project: string }>;
const primary = {
  light: ['documents', 'pulls', 'issues'],
  professional: ['reader', 'code-upload', 'issues', 'pulls', 'commits', 'refs'],
};

const reportTools: ProjectTool[] = [
  { id: 'report', project: 'report', label: '举报此项目', hint: '向平台举报此项目', category: 'admin', icon: Flag },
  { id: 'reports', project: 'reports', label: '我的举报', hint: '查看在此项目提交的举报', category: 'admin', icon: ClipboardList },
];

const terms: Record<string, string> = { reader: 'Code', 'code-upload': 'Upload files', issues: 'Issues', pulls: 'Pull Requests', commits: 'Commits' };

export function RepositoryNav({ repo, currentFile, codeContext, reports, publication }: { repo: Repository; currentFile?: string; codeContext?: URLSearchParams; reports?: boolean; publication?: boolean }) {
  const root = `/repo/${repo.id}`;
  const { mode } = useDisplayMode();
  const location = useLocation();
  const [params] = useSearchParams();
  const menu = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const closeOutside = (event: PointerEvent) => {
      const details = menu.current;
      if (details?.open && !details.contains(event.target as Node)) details.open = false;
    };
    document.addEventListener('pointerdown', closeOutside);
    return () => document.removeEventListener('pointerdown', closeOutside);
  }, []);
  const tools = [...workspaceTools, ...(reports ? reportTools : [])]
    .filter((tool): tool is ProjectTool => 'project' in tool && canOpenProjectTool(tool, repo));
  const direct = primary[mode].flatMap(id => tools.find(tool => tool.id === id) ?? []);
  const more = tools.filter(tool => !direct.includes(tool));
  const active = (tool: ProjectTool) => {
    const expected = tool.project ? root + '/' + tool.project : root;
    const here = location.pathname === expected || (!!tool.project && location.pathname.startsWith(expected + '/') &&
      !tools.some(item => item.project !== tool.project && location.pathname === root + '/' + item.project));
    if (!here) return false;
    const view = params.get('view');
    const defaultView = mode === 'light' ? 'documents' : 'code';
    return !tool.view || tool.view === (view === 'documents' || view === 'code' ? view : defaultView);
  };
  const activeExtra = more.find(active);
  const labelFor = (tool: ProjectTool, primaryLink: boolean) =>
    primaryLink && tool.id === 'documents' ? '文件' : primaryLink && tool.id === 'reader' ? '代码' : toolLabel(tool, mode);
  const closeMore = () => {
    if (!menu.current) return;
    menu.current.open = false;
    menu.current.querySelector('summary')?.focus({ preventScroll: true });
  };
  const render = (tool: ProjectTool, primaryLink: boolean) => {
    const seed = new URLSearchParams(params);
    if (currentFile && !seed.has('path')) seed.set('path', currentFile);
    let to = projectToolHref(tool, repo.id, seed);
    if (primaryLink && tool.project === '') to = root;
    if (tool.id === 'commits' && codeContext?.has('ref')) to = codeHistoryHref(repo.id, codeContext);
    else if (primaryLink && tool.id === 'commits') to = root + '/commits';
    if (tool.id === 'code-upload' && codeContext?.has('branch') && codeContext.get('kind') !== 'tag') {
      to = root + '/upload?' + new URLSearchParams({ view: 'code', branch: codeContext.get('branch')! });
    } else if (primaryLink && tool.id === 'code-upload') to = root + '/upload';
    const selected = active(tool);
    const label = labelFor(tool, primaryLink);
    const term = mode === 'professional' ? terms[tool.id] : undefined;
    return <Link key={tool.id} to={to} aria-current={selected ? 'page' : undefined} className={selected ? 'selected' : 'repo-nav-button'}
      title={term ? `${label} · ${term}` : undefined}
      onClick={primaryLink ? undefined : closeMore}>
      <tool.icon size={16} aria-hidden="true" />{label}
    </Link>;
  };
  return <nav className={`repository-nav repository-nav-light repository-nav-${mode}`} aria-label="项目导航">
    {direct.map(tool => render(tool, true))}
    {publication && <Link to={root + '/publish-review'} className={location.pathname === root + '/publish-review' ? 'selected' : 'repo-nav-button'} aria-current={location.pathname === root + '/publish-review' ? 'page' : undefined}><ClipboardList size={16} aria-hidden="true" />发布审核</Link>}
    <details ref={menu} className="repo-nav-more" onKeyDown={event => { if (event.key === 'Escape' && event.currentTarget.open) { event.preventDefault(); closeMore(); } }}>
      <summary aria-label="更多项目功能">{activeExtra ? `更多 · ${toolLabel(activeExtra, mode)}` : '更多'}</summary>
      <div className="repo-more-links repo-more-catalog" aria-label="更多项目功能">
        {categoryOrder[mode].map(category => {
          const list = more.filter(tool => tool.category === category);
          return list.length > 0 && <div key={category} className="repo-more-group" data-tool-category={category}>
            <p>{categoryNames[category]}</p>
            <div className="repo-more-group-links">{list.map(tool => render(tool, false))}</div>
          </div>;
        })}
        {repo.htmlUrl && <div className="repo-more-group">
          <p>原生工具</p>
          <a href={repo.htmlUrl} target="_blank" rel="noreferrer" title="在新标签页打开" onClick={closeMore}>
            <ExternalLink size={16} aria-hidden="true" />在 Gitea 中打开项目
          </a>
        </div>}
      </div>
    </details>
  </nav>;
}
