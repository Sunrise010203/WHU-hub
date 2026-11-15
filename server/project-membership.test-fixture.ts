import { projectViewFixture, projectViewFlags, viewCard } from './project-view.test-fixture';

export const membershipFlags = { ...projectViewFlags, WEB_PROJECTS_MEMBERSHIP_ENABLED: 'true' };
export const memberProject = { id: 4, type: 'repository', repo_id: 10 };
export async function projectMembershipFixture(t: { after(fn: () => Promise<void>): void }, env: NodeJS.ProcessEnv = {}) {
  const f = await projectViewFixture(t, { ...membershipFlags, ...env }), original = f.state.hook;
  const rows = [...f.data.cards.values()].flat(); for (const row of rows) row.projects = [memberProject];
  rows.push({ ...viewCard(25, [7]), projects: [memberProject] }, { ...viewCard(26, [], null, null, true), projects: [memberProject] }, { ...viewCard(27), projects: null });
  const membership = { rows, before: undefined as undefined | ((p: string, q: URLSearchParams) => void | Response | Promise<void | Response>) };
  f.state.hook = async (p, method, search) => {
    const q = new URLSearchParams(search), response = await membership.before?.(p, q); if (response) return response; if (f.state.denied) return;
    if (p === '/api/v1/repos/owner/target/issues' && method === 'GET') return Response.json(membership.rows.slice((Number(q.get('page') || 1) - 1) * 20, Number(q.get('page') || 1) * 20));
    const number = p.match(/\/issues\/(\d+)$/); if (number) { const row = membership.rows.find(r => r.number === Number(number[1])); if (row) return Response.json(row); }
    return original?.(p, method, search);
  };
  return { ...f, membership };
}
