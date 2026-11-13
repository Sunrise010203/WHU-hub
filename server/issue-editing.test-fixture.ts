import assert from 'node:assert/strict';
import { createApp } from './app';
import { OAUTH_SCOPE_STRING } from './gitea';

export const editingFlags = { WEB_ISSUE_MILESTONES_ENABLED: 'true', WEB_MILESTONE_LIFECYCLE_ENABLED: 'true', WEB_DISCUSSION_CONTENT_ENABLED: 'true' };
export const editingOrigin = 'http://127.0.0.1:4180';
export const milestoneRow = (): any => ({ id: 4, title: 'Original milestone', description: 'Original description', state: 'open', open_issues: 1, closed_issues: 0, due_on: '2026-12-01T00:00:00Z' });
export const discussionRow = (pull = false): any => ({ id: pull ? 22 : 21, number: pull ? 2 : 1, title: 'Original title', body: 'PRIVATE-ORIGINAL-BODY', state: 'open', user: { id: 2, login: 'member', full_name: 'Member' }, created_at: '2026-11-11T00:00:00Z', updated_at: '2026-11-11T00:00:00Z', labels: [{ id: 7 }], assignees: [{ id: 1 }], milestone: { id: 4 }, is_locked: false, ...(pull ? { head: { ref: 'topic', sha: 'a'.repeat(40), repo: { id: 10 } }, base: { ref: 'main', sha: 'b'.repeat(40), repo: { id: 10 } }, merged: false, mergeable: true } : {}) });
export async function issueEditingFixture(t: { after(fn: () => Promise<void>): void }, env: NodeJS.ProcessEnv = editingFlags) {
  const repo: any = { id: 10, owner: { id: 1, login: 'owner' }, name: 'target', private: true, archived: false, has_issues: true, has_pull_requests: true, permissions: { pull: true, push: true, admin: false } };
  const state = { actor: 2, denied: false, milestone: milestoneRow(), issue: discussionRow(), pull: discussionRow(true), hook: undefined as undefined | ((p: string, m: string, search: string) => Response | void | Promise<Response | void>), afterWrite: undefined as undefined | (() => void | Promise<void>) };
  const calls: { path: string; method: string; body: any }[] = [];
  const fetcher: typeof fetch = async (url, init) => {
    const path = new URL(String(url)).pathname, method = init?.method || 'GET', body = init?.body && new Headers(init.headers).get('content-type') === 'application/json' ? JSON.parse(String(init.body)) : init?.body instanceof FormData ? init.body : undefined;
    calls.push({ path, method, body }); const override = await state.hook?.(path, method, new URL(String(url)).search); if (override) return override;
    if (path === '/login/oauth/access_token') return Response.json({ access_token: 'fixture-editing-token', expires_in: 3600, token_type: 'bearer', scope: OAUTH_SCOPE_STRING });
    if (path === '/api/v1/user') return Response.json({ id: state.actor, login: state.actor === 2 ? 'member' : 'other', full_name: 'Fixture' });
    if (state.denied) return new Response(null, { status: 404 });
    if (path === '/api/v1/repositories/10') return Response.json(repo);
    if (path === '/api/v1/repos/owner/target/milestones/4') {
      if (method === 'GET') return state.milestone ? Response.json(state.milestone) : new Response(null, { status: 404 });
      if (method === 'PATCH') { const patch = { ...body }; if (patch.due_on === '0001-01-01T00:00:00Z') patch.due_on = null; Object.assign(state.milestone, patch); const result = structuredClone(state.milestone); await state.afterWrite?.(); return Response.json(result); }
      if (method === 'DELETE') { state.milestone = null; state.issue.milestone = null; state.pull.milestone = null; await state.afterWrite?.(); return new Response(null, { status: 204 }); }
    }
    const row = path === '/api/v1/repos/owner/target/issues/1' ? state.issue : path === '/api/v1/repos/owner/target/pulls/2' ? state.pull : undefined;
    if (row) { if (method === 'PATCH') { Object.assign(row, body); const result = structuredClone(row); await state.afterWrite?.(); return Response.json(result, { status: 201 }); } return Response.json(row); }
    return new Response(null, { status: 404 });
  };
  const app = await createApp({ env: { MODE: 'gitea', NODE_ENV: 'test', PORTAL_ORIGIN: editingOrigin, GITEA_URL: 'http://127.0.0.1:3980', GITEA_CLIENT_ID: 'fixture', GITEA_CLIENT_SECRET: 'fixture', ...env }, fetch: fetcher, staticRoot: false }); t.after(() => app.close());
  const cookieOf = (r: any) => String(r.headers['set-cookie']).split(';')[0];
  const start = await app.inject('/auth/login'), value = new URL(String(start.headers.location)).searchParams.get('state');
  const logged = await app.inject({ url: '/auth/callback?code=fixture&state=' + value, headers: { cookie: cookieOf(start) } }); assert.equal(logged.statusCode, 302);
  const cookie = cookieOf(logged), me = await app.inject({ url: '/api/portal/v1/me', headers: { cookie } }), headers = { cookie, origin: editingOrigin, 'x-csrf-token': me.json().csrfToken };
  const send = (method: 'GET' | 'PATCH' | 'POST' | 'HEAD', suffix: string, payload?: any, custom = headers) => app.inject({ method, url: '/api/portal/v1/repos/10' + suffix, headers: custom, ...(payload === undefined ? {} : { payload }) });
  return { app, repo, state, calls, fetcher, headers, send, writes: () => calls.filter(c => ['PATCH', 'DELETE', 'POST'].includes(c.method) && c.path.startsWith('/api/v1/repos/')) };
}
