import {
  Bell, BookOpen, ClipboardList, Code2, FileText, Folder, GitBranch, GitCommitHorizontal, GitFork,
  GitPullRequest, Globe2, Kanban, LibraryBig, MessageSquare, Package, Palette, Plus, ShieldCheck,
  Search, Sparkles, Tag, Trophy, Upload, Users, Wrench, type LucideIcon,
} from 'lucide-react';
import type { Repository } from '../shared/contracts';
import { TRIAL_SITE } from './environment';

export type WorkspaceMode = 'light' | 'professional';
type Category = 'files' | 'review' | 'code' | 'campus' | 'admin';
export type WorkspaceTool = {
  id: string;
  label: string;
  codeLabel?: string;
  hint: string;
  icon: LucideIcon;
  category: Category;
} & ({ route: string; trialNotice?: boolean } | { project: string; view?: 'documents' | 'code'; permission?: 'write' | 'admin'; directRoute?: string });

export const categoryNames: Record<Category, string> = {
  files: '文件与版本', review: '任务与审核', code: '开发工具', campus: '校园协作', admin: '管理与帮助',
};
export const categoryOrder: Record<WorkspaceMode, Category[]> = {
  light: ['files', 'review', 'campus', 'admin', 'code'],
  professional: ['code', 'review', 'files', 'campus', 'admin'],
};
export const workspaceTools: WorkspaceTool[] = [
  { id: 'projects', label: '我的项目', hint: '搜索参与的项目', icon: Folder, category: 'files', route: '/projects' },
  { id: 'search', label: '搜索工作区', hint: '查找项目、代码和讨论', icon: Search, category: 'files', route: '/search' },
  { id: 'create', label: '创建项目', hint: '建立小组协作空间', icon: Plus, category: 'files', route: '/projects/new' },
  { id: 'documents', label: '文件与资料', hint: '浏览、预览和下载项目文件', icon: FileText, category: 'files', project: '', view: 'documents' },
  { id: 'wiki', label: '项目 Wiki', hint: '查看项目说明和历史版本', icon: BookOpen, category: 'files', project: 'wiki' },
  { id: 'upload', label: '提交文件', hint: '核对改动并送交小组审核', icon: Upload, category: 'files', project: 'upload', view: 'documents', permission: 'write' },
  { id: 'versions', label: '文件版本', hint: '比较同一份文件的两版或下载原件', icon: GitCommitHorizontal, category: 'files', project: 'commits', view: 'documents' },
  { id: 'reviews', label: '小组审核', codeLabel: '审核队列', hint: '查看参与项目中仍开放的审核', icon: ClipboardList, category: 'review', route: '/reviews' },
  { id: 'pulls', label: '文件审核', codeLabel: '修改审核', hint: '打开一个项目的审核记录', icon: GitPullRequest, category: 'review', project: 'pulls' },
  { id: 'issues', label: '问题讨论', hint: '提出问题、留言和跟进', icon: MessageSquare, category: 'review', project: 'issues' },
  { id: 'board', label: '任务看板', hint: '按进度查看小组任务', icon: Kanban, category: 'review', project: 'projects' },
  { id: 'milestones', label: '里程碑', hint: '查看计划和交付进度', icon: ClipboardList, category: 'review', project: 'milestones' },
  { id: 'issue-labels', label: '问题标签', hint: '查看项目标签和组织继承标签', icon: Tag, category: 'review', project: 'labels' },
  { id: 'issue-template-maintenance', label: 'Issue 模板维护', hint: '维护问题模板、表单和联系设置', icon: ClipboardList, category: 'admin', project: 'issue-templates', permission: 'write' },
  { id: 'notifications', label: '通知收件箱', hint: '查看提及、讨论和审核通知', icon: Bell, category: 'review', route: '/notifications' },
  { id: 'reader', label: '代码浏览器', hint: '文件树、代码搜索和行号链接', icon: Code2, category: 'code', project: '', view: 'code' },
  { id: 'code-search', label: '搜索项目代码', hint: '搜索指定版本中的文件内容', icon: Search, category: 'code', project: 'code-search' },
  { id: 'code-upload', label: '上传代码', hint: '在新分支提交代码并可继续创建 PR', icon: Upload, category: 'code', project: 'upload', view: 'code', permission: 'write' },
  { id: 'create-pr', label: '创建 PR', hint: '选择来源和目标分支，发起代码审查', icon: GitPullRequest, category: 'code', project: 'pulls/new', permission: 'write' },
  { id: 'refs', label: '分支与标签', hint: '查看和管理分支、标签', icon: GitBranch, category: 'code', project: 'refs' },
  { id: 'commits', label: '提交历史', hint: '按提交打开完整项目快照', icon: GitCommitHorizontal, category: 'code', project: 'commits', view: 'code' },
  { id: 'forks', label: 'Fork 协作', hint: '管理项目副本和跨项目审核', icon: GitFork, category: 'code', project: 'forks' },
  { id: 'releases', label: '版本发布', hint: '打开项目的发布记录', icon: Package, category: 'code', project: 'releases' },
  { id: 'builds', label: '构建诊断', hint: '核对构建记录和诊断日志', icon: Wrench, category: 'code', project: 'builds' },
  { id: 'security', label: '安全与自动化', hint: '查看检查、规则和项目自动化', icon: ShieldCheck, category: 'code', project: 'security' },
  { id: 'agent', label: 'Coding Agent', hint: '直接下载与使用 VS Code 本机代码助手（v0.23.2）', icon: Sparkles, category: 'code', project: 'agent', permission: 'write', directRoute: '/coding-agent' },
  { id: 'teaching', label: '课程作业', hint: '查看课程任务和提交要求', icon: BookOpen, category: 'campus', route: '/teaching', trialNotice: true },
  { id: 'challenges', label: '揭榜挂帅', hint: '浏览校园项目需求', icon: Code2, category: 'campus', route: '/challenges', trialNotice: true },
  { id: 'sites', label: '静态网站', hint: '查看和管理网站发布', icon: LibraryBig, category: 'campus', route: '/sites', trialNotice: true },
  { id: 'explore', label: '校内分享', hint: '浏览校内公开项目', icon: Globe2, category: 'campus', route: '/explore' },
  { id: 'stars', label: 'Star 排行', hint: '查看公开个人项目的 Star 排行', icon: Trophy, category: 'campus', route: '/leaderboard' },
  { id: 'teams', label: '组织与团队', hint: '查看所属组织和团队', icon: Users, category: 'campus', route: '/organizations' },
  { id: 'members', label: '成员管理', hint: '管理项目成员与分工权限', icon: Users, category: 'admin', project: 'members', permission: 'admin' },
  { id: 'settings', label: '项目设置', hint: '管理项目设置、归档和 Pages', icon: Wrench, category: 'admin', project: 'settings', permission: 'admin' },
  { id: 'account', label: '账户设置', hint: '管理个人资料、公钥和门户会话', icon: ShieldCheck, category: 'admin', route: '/account' },
  { id: 'lifecycle', label: '模板与所有权', hint: '查看模板和项目所有权操作', icon: Folder, category: 'admin', project: 'lifecycle' },
  { id: 'project-tools', label: '项目工具', hint: '导入项目、查看操作回执', icon: Wrench, category: 'admin', route: '/project-tools' },
  { id: 'help', label: '使用指南', hint: '查询步骤、提示和问题处理方法', icon: BookOpen, category: 'admin', route: '/help' },
  { id: 'design', label: '设计语言', hint: '浏览界面与组件说明', icon: Palette, category: 'admin', route: '/design' },
];

export const toolById = new Map(workspaceTools.map(tool => [tool.id, tool]));
export const toolLabel = (tool: WorkspaceTool, mode: WorkspaceMode) => mode === 'professional' ? tool.codeLabel || tool.label : tool.label;
export const isTrialNotice = (tool: WorkspaceTool) => TRIAL_SITE && 'route' in tool && !!tool.trialNotice;
export const toolHref = (tool: WorkspaceTool) => 'route' in tool ? tool.route : tool.directRoute ?? `/tools?tool=${tool.id}`;

export function canOpenProjectTool(tool: WorkspaceTool, repo: Repository) {
  if ('route' in tool || !repo.permissions.read) return false;
  if (tool.project === 'issue-templates' && (repo.issuesEnabled === false || repo.empty)) return false;
  if (tool.project === 'labels' && repo.issuesEnabled === false) return false;
  if (tool.permission === 'admin') return repo.permissions.admin;
  if (tool.permission === 'write') return repo.permissions.write && !repo.archived && (tool.project !== 'upload' || !repo.empty);
  return true;
}

export function codeHistoryHref(repoId: number, source: URLSearchParams) {
  const query = new URLSearchParams({ view: 'code' });
  const ref = source.get('ref');
  const branch = source.get('branch');
  const kind = source.get('kind');
  const path = source.get('path');
  const historyRef = kind === 'tag' ? ref : branch || ref;
  if (historyRef) query.set('ref', historyRef);
  if (ref) query.set('sourceRef', ref);
  if (branch) query.set('sourceBranch', branch);
  if (kind) query.set('sourceKind', kind);
  if (path) query.set('path', path);
  return '/repo/' + repoId + '/commits?' + query;
}

export function projectToolHref(tool: WorkspaceTool, repoId: number, seed?: URLSearchParams) {
  if ('route' in tool) return tool.route;
  const target = `/repo/${repoId}${tool.project ? '/' + tool.project : ''}`;
  const query = new URLSearchParams();
  const selectedRef = seed?.get('ref');
  if (tool.project === 'code-search' && selectedRef) query.set('ref', selectedRef);
  if (seed && (tool.project === '' || tool.project === 'commits')) {
    for (const name of ['ref', 'path', 'branch', 'kind', 'folder'] as const) {
      const value = seed.get(name);
      if (value) query.set(name, value);
    }
    if (tool.project === 'commits') {
      query.delete('kind');
      query.delete('folder');
      const branch = seed.get('kind') === 'tag' ? null : seed.get('branch');
      if (branch) query.set('ref', branch);
    }
  }
  if (tool.view) query.set('view', tool.view);
  return target + (query.size ? '?' + query : '');
}
