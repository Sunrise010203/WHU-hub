import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { projectPortfolioFixture } from './project-portfolio.test-fixture';
import type { DependencyNode } from '../shared/issue-dependencies';
import { membershipContextFixture } from './project-membership-native.test-fixture';

export const recursivePlanningRoute = '/api/portal/v1/projects/planning/recursive-preview';
export const recursiveWindow = { windowStart: '2028-02-27', windowEnd: '2028-03-05' };
export async function recursivePlanningFixture(t: { after(fn: () => Promise<void>): void }, env: NodeJS.ProcessEnv = {}) {
  const f = await projectPortfolioFixture(t, { WEB_PROJECTS_RECURSIVE_PLANNING_ENABLED: 'true', ...env }), targets = [await f.target(), await f.target(20, 8)];
  for (const target of targets) for (const row of target.repositoryId === 10 ? f.membership.rows.filter(r => r.projects?.length) : f.otherRows) await f.set(target.repositoryId, target.projectId, row.number, { [target.source.startFieldId]: '2028-03-01', [target.source.endFieldId]: '2028-03-03' });
  const rows = () => new Map([...f.membership.rows, ...f.otherRows].map(r => [r.repository.id + ':' + r.id, r]));
  const state = { edges: [['20:121', '10:21'], ['10:21', '10:24'], ['10:22', '10:24']], hidden: new Set<string>(), nativeReads: [] as string[], before: undefined as undefined | ((p: string, q: URLSearchParams) => void | Response | Promise<void | Response>) };
  const from = (row: any): DependencyNode => ({ id: row.id, repository_id: row.repository.id, owner: 'owner', repository: row.repository.id === 10 ? 'target' : 'other', number: row.number, kind: row.pull_request ? 'pull' : 'issue', title: row.title, state: row.state });
  f.portfolio.before = async (p, q) => {
    const response = await state.before?.(p, q); if (response) return response;
    const projectMatch = p.match(/\/projects\/(\d+)\/membership\/reliable$/);
    if (projectMatch) {
      const repoId = p.includes('/other/') ? 20 : 10, projectId = Number(projectMatch[1]), repo = repoId === 10 ? f.repo : f.otherRepo;
      const project = projectId === 4 ? f.data.project : projectId === 9 ? f.secondProject : f.otherProject;
      const cards = [...rows().values()].filter(r => r.repository.id === repoId && r.projects?.some((p: any) => p.id === projectId)).sort((a, b) => a.id - b.id);
      const native = membershipContextFixture(0); native.repository_id = repoId; native.repository = repo.name; native.project_id = projectId; native.projects_write = repo.permissions.push; native.repository_archived = repo.archived;
      native.project = { ...native.project!, id: projectId, repository_id: repoId, title: project.title, description: project.description, is_closed: project.state === 'closed' };
      native.columns = (repoId === 20 ? [{ id: 18, project_id: 8, title: 'Other column', color: '', default: true, sorting: 0 }] : f.data.columns.map(c => ({ ...c, id: c.id + (projectId === 9 ? 10 : 0), project_id: projectId }))).map(c => ({ ...c, creator_id: 0, created_unix: 0, updated_unix: 0 }));
      const member = (id: number, issueId: number) => {
        const col = repoId === 20 ? 18 : [...f.data.cards].find(([, rows]) => rows.some(r => r.id === issueId))?.[0];
        const column = col === undefined ? null : col + (id === 9 ? 10 : 0);
        return { id: id * 100000 + issueId, issue_id: issueId, project_id: id, stored_column_id: column || 0, column_id: column, unassigned: column === null, sorting: '0' };
      };
      native.members = cards.map(c => member(projectId, c.id)); native.other_memberships = cards.flatMap(c => (c.projects || []).filter((p: any) => p.id !== projectId).map((p: any) => member(p.id, c.id))).sort((a, b) => a.id - b.id);
      native.issues = cards.map(c => ({ issue: from(c), content_sha256: createHash('sha256').update(JSON.stringify(c)).digest('hex'), updated_unix: Date.parse(c.updated_at) / 1000 })); native.revision = createHash('sha256').update(JSON.stringify(native)).digest('hex');
      return Response.json(native, { headers: { 'X-Gitea-Project-Membership': 'guarded-v1', 'X-Gitea-Project-Membership-Access': 'unit-v1', 'Cache-Control': 'no-store, private' } });
    }
    const m = p.match(/\/issues\/(\d+)\/dependencies\/reliable$/); if (!m) return;
    const repo = p.includes('/other/') ? 20 : 10, row = [...rows().values()].find(r => r.repository.id === repo && r.number === Number(m[1]));
    if (!row || state.hidden.has(repo + ':' + row.id)) return new Response(null, { status: 404 });
    const key = repo + ':' + row.id; state.nativeReads.push(key); assert.equal(Number(q.get('dependency_id')), row.id);
    const related = (side: number) => state.edges.filter(e => e[side] === key).map(e => e[1 - side]);
    if ([...related(0), ...related(1)].some(k => state.hidden.has(k) || !rows().has(k))) return new Response(null, { status: 404 });
    const value = { capability: 'issue-dependencies-guarded-v1', issue: from(row), dependency: from(row), dependencies: related(1).map(k => from(rows().get(k))).sort((a, b) => a.id - b.id), blocks: related(0).map(k => from(rows().get(k))).sort((a, b) => a.id - b.id), repository_archived: (repo === 10 ? f.repo : f.otherRepo).archived, dependencies_enabled: true, cross_repository_enabled: true, complete: true };
    return Response.json({ ...value, revision: createHash('sha256').update(JSON.stringify(value)).digest('hex') }, { headers: { 'X-Gitea-Issue-Dependencies': 'guarded-v1', 'Cache-Control': 'no-store, private' } });
  };
  const preview = (status = 200, selected: any[] = targets, headers = f.headers) => f.request('POST', recursivePlanningRoute, { ...recursiveWindow, targets: selected }, headers).then(r => { assert.equal(r.statusCode, status, r.body.slice(0, 500)); return r; });
  return { ...f, targets, recursive: state, rows, preview };
}
