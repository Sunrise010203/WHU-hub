const exactPaths = new Set([
  '/', '/login', '/help', '/projects', '/projects/new', '/projects/community-reading',
  '/reviews', '/reviews/publication', '/admin', '/tools', '/coding-agent', '/sites', '/sites/ai-deploy',
  '/sites/agent-connect', '/workbench/connect', '/explore', '/leaderboard', '/notifications',
  '/search', '/account', '/project-tools', '/organizations', '/design', '/testing', '/testing/feedback',
]);
const repoSections = /^(?:publish-review|report|reports|lifecycle|milestones|labels|wiki|issue-templates|upload|agent|members|security|builds|commits|code-search|refs|forks)$/;

export function isPortalPage(path: string) {
  if (exactPaths.has(path) || /^\/(?:teaching|challenges)(?:\/[^/]+)*$/.test(path) ||
      /^\/profile\/[^/]+$/.test(path) || /^\/moderation\/project-reports(?:\/[^/]+)*$/.test(path)) return true;
  const repo = /^\/repo\/([1-9]\d*)(?:\/([a-z-]+)(?:\/(.+))?)?$/.exec(path);
  if (!repo) return false;
  const [, , section, rest = ''] = repo;
  if (!section || repoSections.test(section)) return !rest;
  if (section === 'issues' || section === 'pulls') return !rest || /^(?:new|[1-9]\d*)$/.test(rest);
  if (section === 'settings') return !rest || rest === 'pages';
  if (section === 'projects') return !rest || /^[1-9]\d*(?:\/workspace)?$/.test(rest);
  if (section === 'releases') return !rest || /^(?:new|[1-9]\d*)$/.test(rest);
  return false;
}
