// Synthetic native protocol fixture; never a claim of real OAuth or real network latency.
import { setTimeout as delay } from 'node:timers/promises';
import { createApp } from './app';
import { OAUTH_SCOPE_STRING } from './gitea';

export const workspaceOrigin = 'http://127.0.0.1:4821';
export async function workspaceFixture(count = 12, latency = 0) {
  const state = { calls: [] as string[], active: 0, maxActive: 0, activeCollections: 0, maxCollections: 0,
    languages: new Map<number, string>(), campus: new Set<number>(), revoked: new Set<number>(), renamed: new Set<number>(), ownerChanged: new Set<number>(), nonadmin: new Set<number>(),
    disabled: false, malformedTopics: false, userId: 1, login: 'owner', failPath: '', hook: undefined as undefined | ((path: string) => Promise<Response | void>) };
  const repo = (id: number) => ({ id, owner: { id: state.ownerChanged.has(id) ? 99 : 1, login: 'owner' }, name: state.renamed.has(id) ? 'renamed' : 'repo-' + id, private: !state.campus.has(id), language: state.languages.get(id), archived: false, empty: false, has_pull_requests: true, default_branch: 'main', permissions: { pull: true, push: true, admin: !state.nonadmin.has(id) } });
  const app = await createApp({ staticRoot: false, env: { MODE: 'gitea', NODE_ENV: 'test', PORT: '4821', PORTAL_ORIGIN: workspaceOrigin, GITEA_URL: 'http://127.0.0.1:4820', GITEA_CLIENT_ID: 'synthetic', GITEA_CLIENT_SECRET: 'synthetic', AGENT_ENABLED: 'false' }, fetch: async (url, init) => {
    const u = new URL(String(url)), p = u.pathname;
    if (p === '/login/oauth/access_token') return Response.json({ access_token: 'synthetic-workspace-only', expires_in: 3600, token_type: 'Bearer', scope: OAUTH_SCOPE_STRING });
    if (init?.method && init.method !== 'GET') throw Error('Workspace must remain read only');
    state.calls.push(p); state.active++; state.maxActive = Math.max(state.maxActive, state.active);
    const collection = /\/(topics|commits|collaborators|pulls)$/.test(p);
    if (collection) { state.activeCollections++; state.maxCollections = Math.max(state.maxCollections, state.activeCollections); }
    try {
      if (latency) await delay(latency);
      const override = await state.hook?.(p); if (override) return override;
      if (state.failPath === p) return Response.json({}, { status: 500 });
      if (p === '/api/v1/user') return Response.json({ id: state.userId, login: state.login, active: !state.disabled });
      if (p === '/api/v1/repos/search') return Response.json({ data: Array.from({ length: Math.min(count, Number(u.searchParams.get('limit'))) }, (_, i) => repo(i + 1)) }, { headers: { 'x-total-count': String(count) } });
      const id = Number(p.match(/\/repositories\/(\d+)$|\/repo-(\d+)\//)?.slice(1).find(Boolean));
      if (state.revoked.has(id)) return Response.json({}, { status: 404 });
      if (/\/repositories\/\d+$/.test(p)) return Response.json(repo(id));
      if (p.endsWith('/languages')) return Response.json({ Python: 200, JavaScript: 20 });
      if (p.endsWith('/topics')) return Response.json({ topics: state.malformedTopics ? [null] : [] });
      if (p.endsWith('/commits')) return Response.json([{ sha: id.toString(16).padStart(40, '0'), commit: { message: 'synthetic-' + id, author: { name: 'owner', date: '2026-11-11T00:00:00Z' } } }]);
      if (p.endsWith('/collaborators')) return Response.json([{ id: 1, login: 'owner', permissions: { admin: true } }]);
      if (p.endsWith('/pulls')) return Response.json([]);
      throw Error('Unexpected synthetic path: ' + p);
    } finally { state.active--; if (collection) state.activeCollections--; }
  } });
  const start = await app.inject('/auth/login'), target = new URL(String(start.headers.location));
  const callback = await app.inject({ url: '/auth/callback?code=synthetic&state=' + target.searchParams.get('state'), headers: { cookie: String(start.headers['set-cookie']).split(';')[0] } });
  if (callback.statusCode !== 302) throw Error(callback.body);
  const cookie = String(callback.headers['set-cookie']).split(';')[0], me = (await app.inject({ url: '/api/portal/v1/me', headers: { cookie } })).json();
  const headers = { cookie, origin: workspaceOrigin, 'x-csrf-token': me.csrfToken };
  const reset = () => { state.calls.length = 0; state.maxActive = 0; state.maxCollections = 0; };
  reset();
  return { app, state, headers, reset, get: () => app.inject({ url: '/api/portal/v1/workspace/repos?limit=' + count, headers }) };
}
