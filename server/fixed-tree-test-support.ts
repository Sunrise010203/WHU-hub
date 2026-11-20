// Synthetic protocol and OAuth exchange only; real OAuth is verified separately.
import { createApp } from './app';
import { OAUTH_SCOPE_STRING } from './gitea';
import type { Repository } from '../shared/contracts';

export const fixedCommit = 'a'.repeat(40), fixedTree = 'b'.repeat(40), fixedOrigin = 'http://127.0.0.1:4861';
export async function fixedTreeFixture(directories = 100, branches = 300) {
  const state = { calls: [] as string[], revoked: false, ownerId: 1, name: 'fixture', userId: 1, login: 'owner',
    hook: undefined as undefined | ((url: URL, init?: RequestInit) => Promise<Response | void>) };
  const entries = Array.from({ length: directories }, (_, i) => [{ path: 'dir-' + i, type: 'tree', mode: '040000', sha: fixedTree }, { path: `dir-${i}/file.txt`, type: 'blob', mode: '100644', sha: 'c'.repeat(40), size: 10 }]).flat();
  const app = await createApp({ staticRoot: false, env: { MODE: 'gitea', NODE_ENV: 'test', PORT: '4861', PORTAL_ORIGIN: fixedOrigin, GITEA_URL: 'http://127.0.0.1:4860', GITEA_CLIENT_ID: 'synthetic', GITEA_CLIENT_SECRET: 'synthetic', AGENT_ENABLED: 'false' }, fetch: async (input, init) => {
    const url = new URL(String(input)), p = url.pathname;
    if (p === '/login/oauth/access_token') return Response.json({ access_token: 'synthetic-fixed-tree', expires_in: 3600, token_type: 'Bearer', scope: OAUTH_SCOPE_STRING });
    state.calls.push(p + url.search); const override = await state.hook?.(url, init); if (override) return override;
    if (init?.method && init.method !== 'GET') throw Error('Fixed tree must be read only unless a fixture hook handles the request');
    if (p === '/api/v1/user') return Response.json({ id: state.userId, login: state.login, active: true });
    if (state.revoked) return Response.json({}, { status: 404 });
    if (p === '/api/v1/repositories/1') return Response.json({ id: 1, owner: { id: state.ownerId, login: 'owner' }, name: state.name, private: true, default_branch: 'main', permissions: { pull: true, push: true, admin: true } });
    if (p.endsWith('/branches/main')) return Response.json({ commit: { id: fixedCommit } });
    if (p.endsWith('/branches')) {
      const page = Number(url.searchParams.get('page')), start = (page - 1) * 50, count = Math.max(0, Math.min(50, branches - start));
      return Response.json(Array.from({ length: count }, (_, i) => ({ name: 'branch-' + (start + i) })), { headers: start + count < branches ? { link: '<http://127.0.0.1:4860/unused>; rel="next"' } : {} });
    }
    if (p.includes('/git/commits/')) return Response.json({ sha: fixedCommit, commit: { tree: { sha: fixedTree } } });
    if (p.includes('/git/trees/')) return Response.json({ tree: entries, truncated: false, total_count: entries.length });
    if (p.endsWith('/contents')) return Response.json(Array.from({ length: directories }, (_, i) => ({ name: 'dir-' + i, path: 'dir-' + i, type: 'dir', size: 0, sha: fixedTree })));
    const directory = p.match(/\/contents\/(dir-\d+)$/)?.[1];
    if (directory) return Response.json([{ name: 'file.txt', path: directory + '/file.txt', type: 'file', size: 10, sha: 'c'.repeat(40) }]);
    throw Error('Unexpected synthetic request: ' + p);
  } });
  const start = await app.inject('/auth/login'), target = new URL(String(start.headers.location));
  const signed = await app.inject({ url: '/auth/callback?code=synthetic&state=' + target.searchParams.get('state'), headers: { cookie: String(start.headers['set-cookie']).split(';')[0] } });
  if (signed.statusCode !== 302) throw Error(signed.body);
  const cookie = String(signed.headers['set-cookie']).split(';')[0], me = (await app.inject({ url: '/api/portal/v1/me', headers: { cookie } })).json();
  const headers = { cookie, origin: fixedOrigin, 'x-csrf-token': me.csrfToken }, repository = (await app.inject({ url: '/api/portal/v1/repos/1', headers })).json() as Repository;
  const reset = () => { state.calls.length = 0; };
  reset();
  const portalCalls: string[] = [];
  const portalFetch: typeof fetch = async input => {
    const url = String(input); portalCalls.push(url);
    const response = await app.inject({ url, headers }); return new Response(response.body, { status: response.statusCode, headers: { 'Content-Type': 'application/json' } });
  };
  return { app, state, headers, repository, entries, reset, portalCalls, portalFetch,
    get: (query = 'commit=' + fixedCommit) => app.inject({ url: '/api/portal/v1/repos/1/fixed-tree?' + query, headers }) };
}
