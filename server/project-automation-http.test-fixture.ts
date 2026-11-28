import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from './app';
import { OAUTH_SCOPE_STRING } from './gitea';
import { membershipContextFixture } from './project-membership-native.test-fixture';
import { eventHeaders, projectEventPageFixture } from './project-event.test-fixture';
import { ProjectCustomFields } from './project-custom-fields';
export const automationHTTPFlags = Object.fromEntries(['READ', 'VIEW', 'VIEW_LOGIC', 'CUSTOM_FIELDS', 'MEMBERSHIP', 'DEFAULTS', 'AUTOMATION', 'AUTOMATION_CONFIG'].map(key => ['WEB_PROJECTS_' + key + '_ENABLED', 'true']));
export async function automationHTTPFixture(t: { after(fn: () => Promise<void>): void }, flags: NodeJS.ProcessEnv = {}) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'automation-http-')), files = { events: path.join(dir, 'events.sqlite'), fields: path.join(dir, 'fields.sqlite') };
  const native = membershipContextFixture(0); native.columns = []; native.members = []; native.issues = [];
  const user = { id: 4, login: 'writer', full_name: 'Writer' }, repo = { id: 1, owner: { id: 2, login: 'owner', type: 'Organization' }, name: 'source', private: true, archived: false, created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z', has_projects: true, has_issues: true, has_pull_requests: true, permissions: { pull: true, push: true, admin: false }, default_branch: 'main' };
  const state = { denied: false, hook: undefined as undefined | ((p: string, method: string) => void | Promise<void>), respond: undefined as undefined | ((u: URL, init?: RequestInit) => Response | undefined), requests: [] as string[] };
  const env = { MODE: 'gitea', NODE_ENV: 'test', PORTAL_ORIGIN: 'http://127.0.0.1:4180', GITEA_URL: 'http://127.0.0.1:9999', GITEA_CLIENT_ID: 'fixture', GITEA_CLIENT_SECRET: 'fixture', WEB_WRITE_ENABLED: 'true', PROJECT_FIELDS_DB_PATH: files.fields, PROJECT_EVENT_DB_PATH: files.events, ...automationHTTPFlags, ...flags };
  const fetcher: typeof fetch = async (url, init) => {
    const u = new URL(String(url)), p = u.pathname, method = init?.method || 'GET'; state.requests.push(method + ' ' + p); await state.hook?.(p, method);
    if (p === '/login/oauth/access_token') return Response.json({ access_token: 'PRIVATE-TOKEN', expires_in: 3600, token_type: 'bearer', scope: OAUTH_SCOPE_STRING });
    if (p === '/api/v1/user') return Response.json(user);
    if (state.denied) return new Response(null, { status: 404 });
    const response = state.respond?.(u, init); if (response) return response;
    if (p === '/api/v1/repositories/1') return Response.json(repo);
    if (p === '/api/v1/repos/owner/source/projects/2/membership/reliable') return Response.json({ ...native, repository_archived: repo.archived, target_id: Number(u.searchParams.get('target_id') || 0) }, { headers: { 'X-Gitea-Project-Membership': 'guarded-v1', 'X-Gitea-Project-Membership-Access': 'unit-v1', 'Cache-Control': 'no-store, private' } });
    if (p === '/api/v1/repos/owner/source/projects/events/reliable') return Response.json({ ...projectEventPageFixture(), actor_id: user.id, baseline_present: !u.searchParams.has('cursor'), baseline: [], events: [] }, { headers: eventHeaders() });
    if (p === '/api/v1/repos/owner/source/assignees') return Response.json([user]);
    if (p === '/api/v1/repos/owner/source/projects/2') return Response.json({ id: 2, repo_id: 1, type: 'repository', title: 'PRIVATE-PROJECT', description: '', state: native.project!.is_closed ? 'closed' : 'open' });
    if (p === '/api/v1/repos/owner/source/projects/2/columns' || p === '/api/v1/repos/owner/source/issues') return Response.json([]);
    throw Error('Unexpected native request ' + method + ' ' + p);
  };
  const app = await createApp({ env, fetch: fetcher, staticRoot: false }), fields = new ProjectCustomFields(files.fields, env.GITEA_URL), scope = { key: JSON.stringify([1, 2, 'owner', 'source']), projectId: 2 };
  t.after(async () => { await app.close(); fields.close(); rmSync(dir, { recursive: true, force: true }); });
  const cookieOf = (r: any) => String(r.headers['set-cookie']).split(';')[0], start = await app.inject('/auth/login'), nonce = new URL(String(start.headers.location)).searchParams.get('state');
  const logged = await app.inject({ url: '/auth/callback?code=fixture&state=' + nonce, headers: { cookie: cookieOf(start) } }); assert.equal(logged.statusCode, 302, logged.body);
  const cookie = cookieOf(logged), me = await app.inject({ url: '/api/portal/v1/me', headers: { cookie } }), headers = { cookie, origin: env.PORTAL_ORIGIN, 'x-csrf-token': me.json().csrfToken };
  const send = (method: 'GET' | 'POST' | 'HEAD', suffix = '', payload?: any, override: Record<string, string> = headers) => app.inject({ method, url: '/api/portal/v1/repos/1/projects/2/automation' + suffix, headers: override, ...(payload === undefined ? {} : { payload }) });
  const input = (extra: Record<string, unknown> = {}) => ({ revision: fields.automation(scope)?.revision || 0, fieldRevision: fields.revision(scope), actorId: user.id, confirm: true, defaults: true, iterations: [], enabled: true, ...extra });
  return { app, dir, files, fields, scope, state, native, user, repo, headers, env, send, input };
}
