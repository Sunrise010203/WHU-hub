import assert from 'node:assert/strict';
import { projectMembershipFixture } from './project-membership.test-fixture';
import { viewCard } from './project-view.test-fixture';

export const portfolioFlags = { WEB_PROJECTS_READ_ENABLED: 'true', WEB_PROJECTS_VIEW_ENABLED: 'true', WEB_PROJECTS_VIEW_LOGIC_ENABLED: 'true', WEB_PROJECTS_CUSTOM_FIELDS_ENABLED: 'true', WEB_PROJECTS_MEMBERSHIP_ENABLED: 'true', WEB_PROJECTS_COMBINED_FILTERS_ENABLED: 'true', WEB_PROJECTS_ITERATIONS_ENABLED: 'true', WEB_PROJECTS_RECURRING_ENABLED: 'true', WEB_PROJECTS_ROADMAP_ENABLED: 'true', WEB_PROJECTS_PORTFOLIO_ENABLED: 'true' };
export const portfolioRoute = '/api/portal/v1/projects/roadmap/preview';
export async function projectPortfolioFixture(t: { after(fn: () => Promise<void>): void }, env: NodeJS.ProcessEnv = {}) {
  const f = await projectMembershipFixture(t, { ...portfolioFlags, ...env }), original = f.state.hook;
  f.repo.permissions.push = true;
  for (const row of f.membership.rows) if (row.projects?.length) row.projects.push({ id: 9, type: 'repository', repo_id: 10 });
  const otherRepo = { ...structuredClone(f.repo), id: 20, name: 'other' };
  const otherProject = { ...f.data.project, id: 8, repo_id: 20, title: 'Other planning' };
  const secondProject = { ...f.data.project, id: 9, title: 'Second planning' };
  const otherRows = [121, 124].map(id => ({ ...viewCard(id, [], null, null, id === 124), repository: { id: 20, owner: 'owner', name: 'other' }, projects: [{ id: 8, type: 'repository', repo_id: 20 }] }));
  const state = { denied: new Set<number>(), before: undefined as undefined | ((p: string, q: URLSearchParams) => void | Response | Promise<void | Response>) };
  f.state.hook = async (p, method, search) => {
    const q = new URLSearchParams(search), response = await state.before?.(p, q); if (response) return response;
    if (f.state.denied) return;
    if (state.denied.has(20) && (p === '/api/v1/repositories/20' || p.startsWith('/api/v1/repos/owner/other/')) || state.denied.has(10) && (p === '/api/v1/repositories/10' || p.startsWith('/api/v1/repos/owner/target/'))) return new Response(null, { status: 404 });
    if (p === '/api/v1/repositories/20') return Response.json(otherRepo);
    const slice = (rows: any[]) => Response.json(rows.slice((Number(q.get('page') || 1) - 1) * 20, Number(q.get('page') || 1) * 20));
    if (p === '/api/v1/repos/owner/other/projects/8') return Response.json(otherProject);
    if (p === '/api/v1/repos/owner/other/projects/8/columns') return slice([{ id: 18, project_id: 8, title: 'Other column', color: '', default: true, sorting: 0 }]);
    if (p === '/api/v1/repos/owner/other/projects/8/columns/18/issues' || p === '/api/v1/repos/owner/other/issues') return slice(otherRows);
    if (p.startsWith('/api/v1/repos/owner/other/issues/')) { const row = otherRows.find(r => r.number === Number(p.split('/').at(-1))); if (row) return Response.json(row); }
    if (p === '/api/v1/repos/owner/target/projects/9') return Response.json(secondProject);
    if (p === '/api/v1/repos/owner/target/projects/9/columns') return slice(f.data.columns.map(c => ({ ...c, id: c.id + 10, project_id: 9 })));
    const col = p.match(/\/projects\/9\/columns\/(\d+)\/issues$/); if (col) return slice(f.data.cards.get(Number(col[1]) - 10) || []);
    return original?.(p, method, search);
  };
  const send = (method: 'GET' | 'POST' | 'HEAD', url: string, payload?: any, headers = f.headers) => f.app.inject({ method, url, headers, ...(payload === undefined ? {} : { payload }) });
  const schema = async (repo = 10, project = 4) => { const r = await send('GET', `/api/portal/v1/repos/${repo}/projects/${project}/custom-fields`); assert.equal(r.statusCode, 200, r.body); return r.json(); };
  const field = async (repo = 10, project = 4, type = 'date', name = type, extra: Record<string, unknown> = {}) => { const s = await schema(repo, project), r = await send('POST', `/api/portal/v1/repos/${repo}/projects/${project}/custom-fields`, { revision: s.revision, name, type, ...extra }); assert.equal(r.statusCode, 200, r.body); return r.json().fields.at(-1); };
  const set = async (repo: number, project: number, number: number, values: Record<string, unknown>) => { const s = await schema(repo, project), r = await send('POST', `/api/portal/v1/repos/${repo}/projects/${project}/custom-fields/cards/${number}`, { revision: s.revision, values }); assert.equal(r.statusCode, 200, r.body); };
  const target = async (repo = 10, project = 4) => { const start = await field(repo, project, 'date', 'Start'), end = await field(repo, project, 'date', 'End'); return { repositoryId: repo, projectId: project, source: { startFieldId: start.id, endFieldId: end.id } }; };
  const preview = (body: unknown, headers = f.headers) => send('POST', portfolioRoute, body, headers);
  return { ...f, otherRepo, otherProject, secondProject, otherRows, portfolio: state, request: send, schema, field, set, target, preview };
}
