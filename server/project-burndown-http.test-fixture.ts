import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from './app';
import { OAUTH_SCOPE_STRING } from './gitea';
import { membershipContextFixture, membershipRowFixture } from './project-membership-native.test-fixture';
import { eventHeaders, projectEventPageFixture } from './project-event.test-fixture';
import { ProjectCustomFields } from './project-custom-fields';
import { ProjectEventStore } from './project-event-store';
export const burndownHTTPFlags = Object.fromEntries(['READ', 'VIEW', 'VIEW_LOGIC', 'CUSTOM_FIELDS', 'MEMBERSHIP', 'BURNDOWN'].map(key => ['WEB_PROJECTS_' + key + '_ENABLED', 'true']));
export async function burndownHTTPFixture(t: { after(fn: () => Promise<void>): void }, flags: NodeJS.ProcessEnv = {}) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'burndown-http-')), files = { events: path.join(dir, 'burndown.sqlite'), fields: path.join(dir, 'fields.sqlite') };
  const native = membershipContextFixture(0); native.columns = []; native.members = [membershipRowFixture(7, 10, null)]; native.issues = native.issues.filter(i => i.issue.id === 10); native.issues[0].issue.number = 3;
  const raw = projectEventPageFixture(); raw.events = []; raw.coverage_observed_unix = Math.floor(Date.now() / 1000) - 10; const project = raw.baseline.find(b => b.kind === 'project')!; project.data = JSON.stringify({ ...JSON.parse(project.data), description_sha256: createHash('sha256').update('').digest('hex') });
  const user = { id: 4, login: 'writer', full_name: 'Writer' }, repo = { id: 1, owner: { id: 2, login: 'owner', type: 'Organization' }, name: 'source', private: true, archived: false, created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z', has_projects: true, has_issues: true, has_pull_requests: true, permissions: { pull: true, push: false, admin: false }, default_branch: 'main' };
  const state = { denied: false, hook: undefined as undefined | ((p: string, method: string) => void | Promise<void>), requests: [] as string[], feeds: 0, page: undefined as undefined | ((page: ReturnType<typeof projectEventPageFixture>, read: number) => unknown) };
  const env = { MODE: 'gitea', NODE_ENV: 'test', PORTAL_ORIGIN: 'http://127.0.0.1:4180', GITEA_URL: 'http://127.0.0.1:9999', GITEA_CLIENT_ID: 'fixture', GITEA_CLIENT_SECRET: 'fixture', WEB_WRITE_ENABLED: 'false', PROJECT_FIELDS_DB_PATH: files.fields, PROJECT_BURNDOWN_DB_PATH: files.events, ...burndownHTTPFlags, ...flags };
  const fetcher: typeof fetch = async (url, init) => {
    const u = new URL(String(url)), p = u.pathname, method = init?.method || 'GET'; state.requests.push(method + ' ' + p + u.search); await state.hook?.(p, method);
    if (p === '/login/oauth/access_token') return Response.json({ access_token: 'PRIVATE-TOKEN', expires_in: 3600, token_type: 'bearer', scope: OAUTH_SCOPE_STRING });
    if (p === '/api/v1/user') return Response.json(user);
    if (state.denied) return new Response(null, { status: 404 });
    if (p === '/api/v1/repositories/1') return Response.json(repo);
    if (p === '/api/v1/repos/owner/source/projects/2/membership/reliable') return Response.json({ ...native, repository_archived: repo.archived }, { headers: { 'X-Gitea-Project-Membership': 'guarded-v1', 'X-Gitea-Project-Membership-Access': 'unit-v1', 'Cache-Control': 'no-store, private' } });
    if (p === '/api/v1/repos/owner/source/projects/events/reliable') { const p = { ...raw, baseline_present: !u.searchParams.has('cursor'), baseline: u.searchParams.has('cursor') ? [] : raw.baseline, events: [] }; state.feeds++; return Response.json(state.page?.(p, state.feeds) ?? p, { headers: eventHeaders() }); }
    throw Error('Unexpected native request ' + method + ' ' + p);
  };
  const app = await createApp({ env, fetch: fetcher, staticRoot: false }), fields = new ProjectCustomFields(files.fields, env.GITEA_URL), events = new ProjectEventStore(files.events), scope = { key: JSON.stringify([1, 2, 'owner', 'source']), projectId: 2 };
  t.after(async () => { await app.close(); fields.close(); events.close(); rmSync(dir, { recursive: true, force: true }); });
  const cookieOf = (r: any) => String(r.headers['set-cookie']).split(';')[0], start = await app.inject('/auth/login'), nonce = new URL(String(start.headers.location)).searchParams.get('state');
  const logged = await app.inject({ url: '/auth/callback?code=fixture&state=' + nonce, headers: { cookie: cookieOf(start) } }); assert.equal(logged.statusCode, 302, logged.body);
  const cookie = cookieOf(logged), me = await app.inject({ url: '/api/portal/v1/me', headers: { cookie } }), headers = { cookie, origin: env.PORTAL_ORIGIN, 'x-csrf-token': me.json().csrfToken };
  const date = new Date().toISOString().slice(0, 10), input = { from: date, to: date, metric: { type: 'count' as const } };
  const send = (body: unknown = input, extra: Record<string, string> = headers, suffix = '') => app.inject({ method: 'POST', url: '/api/portal/v1/repos/1/projects/2/burndown/preview' + suffix, headers: extra, payload: body as any });
  return { app, dir, files, fields, events, scope, state, native, raw, user, repo, headers, env, send, input };
}
