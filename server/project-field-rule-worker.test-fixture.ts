import { createHash, randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { GiteaAdapter, OAUTH_SCOPES } from './gitea';
import type { Identity } from './domain';
import { membershipContextFixture, membershipRowFixture } from './project-membership-native.test-fixture';
import { projectEventPageFixture, issueEventFact, eventHeaders } from './project-event.test-fixture';
import { ProjectEventStore } from './project-event-store';
import { ProjectCustomFields } from './project-custom-fields';
import { ProjectFieldRuleWorker, projectFieldRuleFeatures } from './project-field-rule-worker';
import type { ProjectFieldRule } from '../shared/project-field-rules';

export const fieldRuleFlags = Object.fromEntries(['READ', 'VIEW', 'VIEW_LOGIC', 'CUSTOM_FIELDS', 'MEMBERSHIP', 'FIELD_RULES'].map(k => ['WEB_PROJECTS_' + k + '_ENABLED', 'true']));
export function fieldRuleWorkerFixture(t: { after(fn: () => void): void }, origin = 'http://127.0.0.1:9999') {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'field-rule-worker-')), files = { events: path.join(dir, 'events.sqlite'), fields: path.join(dir, 'fields.sqlite') };
  const native = membershipContextFixture(0); native.columns = []; native.members = [membershipRowFixture(7, 10, null)]; native.issues = native.issues.filter(i => i.issue.id === 10); native.issues[0].issue.number = 3;
  const raw = projectEventPageFixture(); raw.events = []; raw.baseline[0].data = JSON.stringify({ ...JSON.parse(raw.baseline[0].data), description_sha256: createHash('sha256').update('').digest('hex') });
  const identity: Identity = { user: { id: 4, login: 'writer', name: 'Writer' }, accessToken: 'PRIVATE-CREDENTIAL', oauthScopes: [...OAUTH_SCOPES] };
  const repo = { id: 1, owner: { id: 2, login: 'owner', type: 'Organization' }, name: 'source', private: true, archived: false, created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z', has_projects: true, has_issues: true, has_pull_requests: true, permissions: { pull: true, push: true, admin: false }, default_branch: 'main' };
  const state = { denied: false, feeds: 0, hook: undefined as undefined | ((p: string) => void), page: undefined as undefined | ((p: ReturnType<typeof projectEventPageFixture>) => unknown), respond: undefined as undefined | ((u: URL, init?: RequestInit) => Response | undefined), row: undefined as undefined | ((r: any) => unknown), requests: [] as string[] };
  const fetcher: typeof fetch = async (url, init) => {
    const u = new URL(String(url)), p = u.pathname; state.requests.push((init?.method || 'GET') + ' ' + p); state.hook?.(p);
    if (p === '/api/v1/user') return Response.json({ id: identity.user.id, login: identity.user.login, full_name: 'Writer' });
    if (state.denied) return new Response(null, { status: 404 });
    const response = state.respond?.(u, init); if (response) return response;
    if (p === '/api/v1/repositories/1') return Response.json(repo);
    if (p.endsWith('/membership/reliable')) return Response.json(native, { headers: { 'X-Gitea-Project-Membership': 'guarded-v1', 'X-Gitea-Project-Membership-Access': 'unit-v1', 'Cache-Control': 'no-store, private' } });
    if (p.endsWith('/events/reliable')) { state.feeds++; const page = { ...raw, baseline_present: !u.searchParams.has('cursor'), baseline: u.searchParams.has('cursor') ? [] : raw.baseline }; return Response.json(state.page?.(page) ?? page, { headers: eventHeaders() }); }
    const row = { id: 10, number: 3, repository: { id: 1, owner: 'owner', name: 'source' }, title: 'PRIVATE-CARD', state: native.issues[0]?.issue.state || 'open', html_url: origin + '/owner/source/issues/3', url: origin + '/api/v1/repos/owner/source/issues/3', updated_at: '2026-01-01T00:00:00Z', pull_request: null, labels: [], assignees: [], milestone: null, projects: native.members.length ? [{ id: 2, type: 'repository', repo_id: 1 }] : [] };
    if (p.endsWith('/projects/2')) return Response.json({ id: 2, repo_id: 1, type: 'repository', title: 'PRIVATE-PROJECT', description: '', state: native.project!.is_closed ? 'closed' : 'open' });
    if (p.endsWith('/projects/2/columns')) return Response.json([]);
    if (p.endsWith('/issues')) return Response.json(u.searchParams.get('page') === '2' ? [] : [state.row?.(row) ?? row]);
    if (p.endsWith('/issues/3')) return Response.json(state.row?.(row) ?? row);
    throw Error('Unexpected worker fixture path ' + p);
  };
  const adapter = new GiteaAdapter({ giteaUrl: origin, clientId: '', clientSecret: '', portalOrigin: '' }, fetcher), events = new ProjectEventStore(files.events), fields = new ProjectCustomFields(files.fields, origin), scope = { key: JSON.stringify([1, 2, 'owner', 'source']), projectId: 2 };
  t.after(() => { fields.close(); events.close(); rmSync(dir, { recursive: true, force: true }); });
  const access = async (id: number) => { await adapter.currentUser(identity); return { identity, repo: await adapter.repo(identity, id) }; }, features = projectFieldRuleFeatures(fieldRuleFlags), worker = new ProjectFieldRuleWorker(adapter, events, fields, 1, 2, access, features);
  const id = fields.field(scope, undefined, 'create', { revision: 0, name: 'Points', type: 'number' }).fields[0].id;
  const rules: ProjectFieldRule[] = [{ id: randomUUID(), name: 'Close weight', trigger: 'closed', kind: 'issue', actions: [{ fieldId: id, mode: 'fill-missing', value: 5 }] }];
  const close = () => { const before = issueEventFact(), after = { ...before, is_closed: true, closed_unix: 101 }; native.issues[0].issue.state = 'closed'; raw.events = [{ key: 'd'.repeat(64), kind: 'issue.updated', project_id: 0, issue_id: 10, before_data: JSON.stringify(before), after_data: JSON.stringify(after), observed_unix: 101 }]; };
  return { dir, files, native, raw, identity, repo, state, fields, events, scope, adapter, access, features, worker, id, rules, close, fetcher };
}
