import { NavLink, useLocation } from 'react-router-dom';
import { Code2, Files, Upload, MessageSquare, GitPullRequest, GitCommitHorizontal, GitBranch, GitFork, Package, Users, ShieldCheck, Kanban, Flag, ClipboardList } from 'lucide-react';
import type { Repository } from '../shared/contracts';
import { useDisplayMode } from './DisplayMode';
import './collaboration.css';
export function RepositoryNav({ repo, reports }: { repo: Repository; reports?: boolean }) {
  const root = `/repo/${repo.id}`, { mode } = useDisplayMode(), location = useLocation();
  const items = [
    { to: root, label: mode === 'light' ? '文件' : '代码', icon: mode === 'light' ? Files : Code2, end: true },
    ...(repo.permissions.write && !repo.archived ? [{ to: `${root}/upload`, label: '上传代码', icon: Upload }] : []),
    { to: `${root}/issues`, label: '问题讨论', icon: MessageSquare },
    { to: `${root}/pulls`, label: mode === 'light' ? '文件审核' : '修改审核', icon: GitPullRequest },
    { to: `${root}/projects`, label: '任务看板', icon: Kanban },
    { to: `${root}/commits`, label: '提交历史', icon: GitCommitHorizontal },
    { to: `${root}/refs`, label: '分支与标签', icon: GitBranch },
    { to: `${root}/forks`, label: 'Fork 协作', icon: GitFork },
    { to: `${root}/releases`, label: '版本发布', icon: Package },
    { to: `${root}/milestones`, label: '里程碑', icon: GitCommitHorizontal },
    { to: `${root}/lifecycle`, label: '模板与所有权', icon: Users },
    { to: `${root}/builds`, label: '构建诊断', icon: ShieldCheck },
    { to: `${root}/security`, label: '安全与自动化', icon: ShieldCheck },
    ...(repo.permissions.write && !repo.archived ? [{ to: `${root}/agent`, label: 'Coding Agent', icon: Code2 }] : []),
    ...(repo.permissions.admin ? [{ to: `${root}/members`, label: '成员管理', icon: Users }, { to: `${root}/settings`, label: '项目设置', icon: ShieldCheck }] : [])
  ];
  const reportItems = reports && repo.permissions.read ? [
    { to: `${root}/report`, label: '举报此项目', icon: Flag, end: true },
    { to: `${root}/reports`, label: '我的举报', icon: ClipboardList },
  ] : [];
  const terms: Record<string, string> = { '代码': 'Code', '上传代码': 'Upload files', '问题讨论': 'Issues', '修改审核': 'Pull Requests', '提交历史': 'Commits' };
  const fileSubpage = mode === 'light' && [`${root}/upload`, `${root}/commits`].includes(location.pathname);
  const render = ({ to, label, icon: Icon, end }: typeof items[number]) => <NavLink key={to} to={to} end={end} title={mode === 'professional' && terms[label] ? `${label} · ${terms[label]}` : undefined} className={({ isActive }) => isActive || (to === root && fileSubpage) ? 'selected' : 'repo-nav-button'} onClick={event => { const details = event.currentTarget.closest('details'); if (details) details.open = false; }}><Icon size={16} aria-hidden="true" />{label}</NavLink>;
  const main = items.filter(item => [root, `${root}/issues`, `${root}/pulls`].includes(item.to));
  // Keep the current destination labeled on older direct links, but don't promote developer tools in light mode.
  const lightExtras = ['projects', 'milestones', 'members', 'settings'].map(section => `${root}/${section}`);
  const more = items.filter(item => !main.includes(item) && ![`${root}/upload`, `${root}/commits`].includes(item.to)
    && (lightExtras.includes(item.to) || location.pathname === item.to || location.pathname.startsWith(item.to + '/')));
  const current = more.find(item => location.pathname === item.to || location.pathname.startsWith(item.to + '/'));
  const overflow = [...(mode === 'light' ? more : []), ...reportItems];
  return <nav className={`repository-nav ${mode === 'light' ? 'repository-nav-light' : ''}`} aria-label="项目导航">
    {(mode === 'professional' ? items : main).map(render)}
    {(mode === 'light' || overflow.length > 0) && <details className="repo-nav-more" onKeyDown={event => { if (event.key === 'Escape') { event.currentTarget.open = false; event.currentTarget.querySelector('summary')?.focus(); } }}>
      <summary>{current ? `更多 · ${current.label}` : '更多'}</summary><div className="repo-more-links">{overflow.map(render)}</div>
    </details>}
  </nav>;
}
