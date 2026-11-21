import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from './app';
import { loginScopes } from './management-auth';

const origin = 'http://127.0.0.1:4180', orgRoot = '/api/portal/v1/orgs/lab/labels', repoRoot = '/api/portal/v1/repos/10';
const flags = { WEB_ORGANIZATION_READ_ENABLED: 'true', WEB_ORGANIZATION_WRITE_ENABLED: 'true', WEB_ISSUE_LABELS_ENABLED: 'true', WEB_ISSUE_ADVANCED_LABELS_ENABLED: 'true' };
const label = (id = 20, extra = {}) => ({ id, name: 'stage/one', color: '00aabb', description: 'PRIVATE description', exclusive: true, is_archived: false, ...extra });
async function fixture(t: { after(fn: () => Promise<void>): void }, env: NodeJS.ProcessEnv = flags) {
  const org = { id: 3, name: 'lab', full_name: 'Lab' }, repo = { id: 10, name: 'target', owner: { id: 3, login: 'lab', type: 'Organization' }, private: true, archived: false, has_issues: true, permissions: { pull: true, push: false, admin: false } };
  const state = { labels: [label()], owner: true, denied: false, proof: true, scopes: loginScopes(env), after: undefined as undefined | (() => void), hook: undefined as undefined | ((p: string, m: string, q: string) => Response | void) };
  const calls: { path: string; method: string; body: any }[] = [];
  const fetcher: typeof fetch = async (url, init) => {
    const u = new URL(String(url)), p = u.pathname, m = init?.method || 'GET', body = init?.body && new Headers(init.headers).get('content-type') === 'application/json' ? JSON.parse(String(init.body)) : undefined; calls.push({ path: p, method: m, body }); const override = state.hook?.(p, m, u.search); if (override) return override;
    if (p === '/login/oauth/access_token') return Response.json({ access_token: 'org-owner-fixture-token', token_type: 'bearer', expires_in: 3600, scope: state.scopes.join(' ') });
    if (p === '/api/v1/user') return Response.json({ id: 1, login: 'alice', full_name: 'Alice' });
    if (state.denied) return new Response(null, { status: 404 });
    if (p === '/api/v1/orgs/lab') return Response.json(org);
    if (p === '/api/v1/users/alice/orgs/lab/permissions') return Response.json({ is_owner: state.owner, can_write: true });
    if (p === '/api/v1/repositories/10') return Response.json(repo);
    if (p.endsWith('/labels/catalog')) { const page = Number(u.searchParams.get('page')); return Response.json({ repository_id: 10, owner_id: 3, owner_type: 'Organization', labels: page === 1 ? [{ label: label(5, { name: 'local' }), repository_id: 10, organization_id: 0 }, { label: state.labels[0], repository_id: 0, organization_id: 3 }] : [] }, { headers: { 'x-gitea-label-catalog': 'repo-owner-v1', 'x-total-count': '2' } }); }
    if (p === '/api/v1/orgs/lab/labels') {
      if (m === 'POST') { const row = label(100, { ...body }); state.labels.push(row); state.after?.(); return Response.json(row, { status: 201 }); }
      const page = Number(u.searchParams.get('page') || '1'), limit = Number(u.searchParams.get('limit') || '20'); return Response.json(state.labels.slice((page - 1) * limit, page * limit), { headers: { ...(state.proof ? { 'x-gitea-organization-label-create': 'flags-v1' } : {}), 'x-total-count': String(state.labels.length) } });
    }
    const definition = /^\/api\/v1\/orgs\/lab\/labels\/(\d+)$/.exec(p);
    if (definition) { const id = Number(definition[1]), row = state.labels.find(l => l.id === id); if (!row) return new Response(null, { status: 404 }); if (m === 'PATCH') { Object.assign(row, body); state.after?.(); } if (m === 'DELETE') { state.labels = state.labels.filter(l => l.id !== id); state.after?.(); return new Response(null, { status: 204 }); } return Response.json(row); }
    return new Response(null, { status: 404 });
  };
  const app = await createApp({ env: { MODE: 'gitea', NODE_ENV: 'test', PORTAL_ORIGIN: origin, GITEA_URL: 'http://127.0.0.1:3980', GITEA_CLIENT_ID: 'fixture', GITEA_CLIENT_SECRET: 'fixture', ...env }, fetch: fetcher, staticRoot: false }); t.after(() => app.close());
  const cookieOf = (r: any) => String(r.headers['set-cookie']).split(';')[0]; const start = await app.inject('/auth/login'), stateParam = new URL(String(start.headers.location)).searchParams.get('state');
  const logged = await app.inject({ url: '/auth/callback?code=fixture&state=' + stateParam, headers: { cookie: cookieOf(start) } }); assert.equal(logged.statusCode, 302); const cookie = cookieOf(logged), me = await app.inject({ url: '/api/portal/v1/me', headers: { cookie } }), headers = { cookie, origin, 'x-csrf-token': me.json().csrfToken };
  const send = (method: 'GET' | 'HEAD' | 'POST' | 'PATCH', suffix = '', body?: any, root = orgRoot) => app.inject({ method, url: root + suffix, headers, ...(body === undefined ? {} : { payload: body }) });
  const writes = () => calls.filter(c => c.path.startsWith('/api/') && !['GET', 'HEAD'].includes(c.method));
  const input = (extra = {}) => ({ name: 'stage/new', color: 'AABBCC', description: 'New\nmultiline', exclusive: true, archived: true, confirm: true, nonAtomic: true, ...extra });
  return { app, state, repo, org, send, headers, calls, writes, input, fetcher };
}

test('repo reader discovers complete source-aware labels without organization ownership or write access', async t => {
  const f = await fixture(t, { ...flags, WEB_ORGANIZATION_WRITE_ENABLED: 'false' }), r = await f.send('GET', '/labels/catalog', undefined, repoRoot); assert.equal(r.statusCode, 200, r.body);
  assert.equal(r.json().complete, true); assert.deepEqual(r.json().items.map((x: any) => [x.label.id, x.source]), [[5, { kind: 'repository', id: 10 }], [20, { kind: 'organization', id: 3 }]]); assert.equal(r.headers['cache-control'], 'no-store, private'); assert.equal(f.writes().length, 0); assert.ok(!f.calls.some(c => c.path.startsWith('/api/v1/orgs/')));
});
test('organization owner creates full initial archived definition once and reads matching scoped revision', async t => {
  const f = await fixture(t), r = await f.send('POST', '/management', f.input()); assert.equal(r.statusCode, 201, r.body); assert.equal(r.json().label.archived, true); assert.deepEqual(r.json().org, { id: 3, login: 'lab' }); assert.match(r.json().revision, /^[a-f0-9]{64}$/); assert.equal(f.writes().length, 1); assert.deepEqual(Object.keys(f.writes()[0].body).sort(), ['color', 'description', 'exclusive', 'is_archived', 'name']);
});
