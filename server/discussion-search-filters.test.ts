import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from './app';
import { issueEditingFixture } from './issue-editing.test-fixture';
import { GiteaAdapter, OAUTH_SCOPES } from './gitea';
import { issueSearchQuery, searchIssues } from './issue-search';
import type { Identity } from './domain';

const enabled = { WEB_ISSUE_SEARCH_ENABLED: 'true', WEB_PULL_SEARCH_ENABLED: 'true', WEB_DISCUSSION_SEARCH_FILTERS_ENABLED: 'true' };
const route = '/api/portal/v1/search/';
function row(pulls = false): any { return { id: 21, number: 1, title: 'needle', state: 'open', updated_at: '2026-11-14T00:00:00Z', repository: { id: 10, owner: 'owner', name: 'target' }, user: { id: 1, login: 'owner', email: 'PRIVATE-EMAIL' }, assignees: [{ id: 2, login: 'member' }], labels: [{ id: 7, name: 'triage' }], milestone: { id: 4, title: 'release-one' }, body: 'PRIVATE-BODY', pull_request: pulls ? { merged: false } : null }; }
async function fixture(t: { after(fn: () => Promise<void>): void }, env: NodeJS.ProcessEnv = enabled) {
  const f = await issueEditingFixture(t, env), state = { rows: [row()], detail: row(), queries: [] as URLSearchParams[], before: undefined as undefined | ((p: string, s: string) => Response | void | Promise<Response | void>) };
  f.state.hook = async (p, _m, s) => {
    const override = await state.before?.(p, s); if (override) return override;
    if (p === '/api/v1/repos/issues/search') { const q = new URLSearchParams(s); state.queries.push(q); return Response.json(state.rows); }
    if (p === '/api/v1/repos/owner/target/issues/1') return Response.json(state.detail);
  };
  const send = (q = '?q=needle&assigned=true', pulls = false, method: 'GET' | 'HEAD' = 'GET', payload?: any) => f.app.inject({ url: route + (pulls ? 'pulls' : 'issues') + q, method, headers: f.headers, ...(payload === undefined ? {} : { payload }) });
  return { ...f, filters: state, sendSearch: send, setPulls() { state.rows = [row(true)]; state.detail = row(true); } };
}
test('discussion filters default off, strict dependency and unchanged unfiltered search contract', async t => {
  const f = await fixture(t, { WEB_ISSUE_SEARCH_ENABLED: 'true' }); assert.equal((await f.sendSearch()).statusCode, 400); assert.equal(f.filters.queries.length, 0); assert.equal((await f.sendSearch('?q=needle')).statusCode, 200);
  for (const env of [{ WEB_DISCUSSION_SEARCH_FILTERS_ENABLED: 'yes' }, { WEB_DISCUSSION_SEARCH_FILTERS_ENABLED: 'true' }]) await assert.rejects(createApp({ env: { MODE: 'demo', ...env }, staticRoot: false }), /WEB_DISCUSSION_SEARCH_FILTERS_ENABLED/);
  const one = await fixture(t, { WEB_ISSUE_SEARCH_ENABLED: 'true', WEB_DISCUSSION_SEARCH_FILTERS_ENABLED: 'true' }); assert.equal((await one.sendSearch()).statusCode, 200); assert.equal((await one.sendSearch('?q=needle', true)).statusCode, 503);
});
test('both kinds forward exact combined filters and project only legacy minimal summaries', async t => {
  for (const pulls of [false, true]) {
    const f = await fixture(t); if (pulls) f.setPulls();
    const q = '?q=needle&owner=owner&created_by=owner&created=false&assigned=true&labels=missing,triage&milestones=release-one,missing&since=2026-11-13T00:00:00Z&before=2026-11-15T00:00:00Z';
    const r = await f.sendSearch(q, pulls); assert.equal(r.statusCode, 200, r.body); const result = r.json(); assert.equal(result[pulls ? 'pulls' : 'issues'].length, 1); assert.equal(result.nonAtomic, true); assert.equal(result.hasMore, false); assert.equal(r.headers['cache-control'], 'no-store, private'); assert.doesNotMatch(r.body, /PRIVATE|assignees|milestone|labels|user|email|body/);
    assert.equal(f.filters.queries.length, 3); for (const query of f.filters.queries) { assert.equal(query.get('type'), pulls ? 'pulls' : 'issues'); assert.equal(query.get('limit'), '20'); for (const [k, v] of new URLSearchParams(q.slice(1))) assert.equal(query.get(k), v); }
    assert.equal(f.writes().length, 0);
  }
});
test('filter input rejects arrays duplicates unknowns ambiguous names booleans dates and bounds before dispatch', async t => {
  const f = await fixture(t);
  const invalid = ['owner=', 'owner=../owner', 'owner=a&owner=b', 'created_by=bad/name', 'created_by=', 'created=1', 'assigned=False', 'assigned=', 'labels=', 'labels=a,,b', 'labels=triage,triage', 'labels=%20triage', 'labels=triage%20', 'labels=' + 'x'.repeat(101), 'labels=a,b,c,d,e,f', 'milestones=a,a', 'milestones=%00', 'since=2026-02-30T00:00:00Z', 'before=2026-11-14', 'since=2026-11-14T00:00:00.000Z', 'since=2026-11-14T00:00:00+00:00', 'since=2026-11-15T00:00:00Z&before=2026-11-14T00:00:00Z', 'since=2026-11-14T00:00:00Z&before=2026-11-14T00:00:00Z', 'team=admin', 'reviewed=true', 'mentioned=true', 'actor=1', 'url=https://private.invalid'];
  for (const tail of invalid) { const r = await f.sendSearch('?q=needle&' + tail); assert.equal(r.statusCode, 400, tail + r.body); } assert.equal(f.filters.queries.length, 0);
});
test('filters independently verify search and current detail predicates rather than trusting upstream200', async t => {
  for (const where of ['window', 'detail']) for (const [q, mutate] of [
    ['owner=other', (r: any) => r], ['created_by=member', (r: any) => r], ['created=true', (r: any) => r],
    ['assigned=true', (r: any) => { r.assignees = []; }], ['labels=triage', (r: any) => { r.labels = []; }], ['milestones=release-one', (r: any) => { r.milestone = null; }],
    ['since=2026-11-15T00:00:00Z', (r: any) => r], ['before=2026-11-13T00:00:00Z', (r: any) => r]
  ] as const) {
    const f = await fixture(t); mutate(where === 'window' ? f.filters.rows[0] : f.filters.detail); const r = await f.sendSearch('?q=needle&' + q); assert.equal(r.statusCode, 409, where + q + r.body); assert.doesNotMatch(r.body, /PRIVATE|"needle"/);
  }
});
test('strict filter proof rejects missing malformed duplicate and contradictory users labels milestones dates', async t => {
  for (const mutate of [
    (r: any) => { delete r.user; }, (r: any) => { r.user.id = 0; }, (r: any) => { r.user.login = 'bad/name'; },
    (r: any) => { delete r.assignees; }, (r: any) => { r.assignees = {}; }, (r: any) => { r.assignees = [{ id: 0, login: 'member' }]; }, (r: any) => { r.assignees.push({ ...r.assignees[0] }); }, (r: any) => { r.assignees = [{ id: 99, login: 'member' }]; },
    (r: any) => { delete r.labels; }, (r: any) => { r.labels[0].id = -1; }, (r: any) => { r.labels[0].name = '\ud800'; }, (r: any) => { r.labels.push({ ...r.labels[0] }); },
    (r: any) => { delete r.milestone; }, (r: any) => { r.milestone.id = '4'; }, (r: any) => { r.milestone.title = '\0'; }, (r: any) => { r.updated_at = 'November 14 2026'; }
  ]) { const f = await fixture(t); mutate(f.filters.rows[0]); const r = await f.sendSearch('?q=needle&created_by=owner&assigned=true&labels=triage&milestones=release-one&since=2026-11-13T00:00:00Z'); assert.equal(r.statusCode, 502, r.body); assert.doesNotMatch(r.body, /PRIVATE|"needle"/); }
});
test('false personal filters impose no negative condition; explicit empty assignees labels and null milestones are valid nonmatches', async t => {
  const f = await fixture(t); for (const r of [...f.filters.rows, f.filters.detail]) { r.assignees = null; r.labels = []; r.milestone = null; } assert.equal((await f.sendSearch('?q=needle&created=false&assigned=false')).statusCode, 200);
  f.filters.rows = []; assert.deepEqual((await f.sendSearch('?q=needle&labels=missing')).json().issues, []);
});
test('matching names are exact while logins case-fold, time equality follows native boundary semantics', async t => {
  const f = await fixture(t); assert.equal((await f.sendSearch('?q=needle&owner=OWNER&created_by=OWNER&assigned=true&since=2026-11-14T00:00:00Z&before=2026-11-15T00:00:00Z')).statusCode, 200);
  assert.equal((await f.sendSearch('?q=needle&labels=TRIAGE')).statusCode, 409);
  for (const r of [...f.filters.rows, f.filters.detail]) r.updated_at = '2026-11-14T08:00:00+08:00';
  assert.equal((await f.sendSearch('?q=needle&since=2026-11-14T00:00:00Z&before=2026-11-15T00:00:00Z')).statusCode, 200);
  assert.equal((await f.sendSearch('?q=needle&before=2026-11-13T23:59:59Z')).statusCode, 409);
});
test('native created precedence is not exposed as a silently ignored author condition', async t => {
  const f = await fixture(t); assert.equal((await f.sendSearch('?q=needle&created=true&created_by=owner')).statusCode, 400); assert.equal(f.filters.queries.length, 0);
  for (const r of [...f.filters.rows, f.filters.detail]) r.user = { id: 2, login: 'member' };
  assert.equal((await f.sendSearch('?q=needle&created=true&created_by=MEMBER')).statusCode, 200);
});
test('filtered proof capacity and strict native RFC3339 calendars fail whole page without truncation', async t => {
  for (const mutate of [
    (r: any) => { r.assignees = Array.from({ length: 101 }, (_, n) => ({ id: n + 2, login: 'u' + n })); },
    (r: any) => { r.labels = Array.from({ length: 101 }, (_, n) => ({ id: n + 7, name: 'triage' })); },
    (r: any) => { r.labels[0].name = 'x'.repeat(1025); }, (r: any) => { r.milestone.title = 'x'.repeat(2049); },
    ...['2026-02-30T00:00:00Z', '2026-11-14T08:00:00+24:00', '2026-11-14T08:00:00+08:60', '2026-11-14T00:00:60Z'].map(time => (r: any) => { r.updated_at = time; })
  ]) { const f = await fixture(t); mutate(f.filters.rows[0]); const r = await f.sendSearch('?q=needle&assigned=true&labels=triage&milestones=release-one&since=2020-01-01T00:00:00Z'); assert.equal(r.statusCode, 502, r.body); assert.doesNotMatch(r.body, /PRIVATE|"needle"/); }
});
test('later upstream forbidden rate timeout malformed JSON and non200 never become filtered empty success', async t => {
  for (const kind of ['403', '404', '429', '202', 'network', 'json']) { const f = await fixture(t); let n = 0; f.filters.before = p => { if (p === '/api/v1/repos/issues/search' && ++n === 2) { if (kind === 'network') throw Error('PRIVATE-ERROR'); return kind === 'json' ? new Response('{broken') : new Response(null, { status: Number(kind) }); } }; const r = await f.sendSearch(); assert.equal(r.statusCode, ['403', '404'].includes(kind) ? 404 : kind === '429' ? 503 : 502, kind + r.body); assert.doesNotMatch(r.body, /PRIVATE|"needle"/); }
});
test('malformed raw UTF8 in filtered Issue and PR windows and details is never replacement-decoded', async t => {
  for (const pulls of [false, true]) for (const target of ['window', 'detail']) { const f = await fixture(t); if (pulls) f.setPulls(); f.filters.before = p => { if (p === (target === 'window' ? '/api/v1/repos/issues/search' : '/api/v1/repos/owner/target/issues/1')) { const bytes = Buffer.from(JSON.stringify(target === 'window' ? f.filters.rows : f.filters.detail)); bytes[bytes.indexOf('PRIVATE-BODY')] = 255; return new Response(bytes); } }; assert.equal((await f.sendSearch('?q=needle&assigned=true', pulls)).statusCode, 502); }
});
test('filter changes in later windows or second detail pass discard complete response', async t => {
  for (const phase of ['window', 'detail']) { const f = await fixture(t); let n = 0; f.filters.before = p => { if (p === (phase === 'window' ? '/api/v1/repos/issues/search' : '/api/v1/repos/owner/target/issues/1') && ++n === 2) (phase === 'window' ? f.filters.rows[0] : f.filters.detail).labels = []; }; const r = await f.sendSearch('?q=needle&labels=triage'); assert.equal(r.statusCode, 409); assert.doesNotMatch(r.body, /PRIVATE|"needle"/); }
});
test('filtered HTTP HEAD body query and anonymous checks preserve no-store and dispatch boundaries', async t => {
  const f = await fixture(t); assert.equal((await f.sendSearch('?q=needle&assigned=true', false, 'HEAD')).body, ''); for (const method of ['GET', 'HEAD'] as const) assert.equal((await f.sendSearch('?q=needle&assigned=true', false, method, {})).statusCode, 400); assert.equal((await f.app.inject(route + 'issues?q=needle&assigned=true')).statusCode, 401);
});
test('final authorization unit owner identity and logout checks still reject filtered results', async t => {
  for (const kind of ['revoked', 'unit', 'owner', 'actor', 'logout']) { const f = await fixture(t); let n = 0; f.filters.before = async p => { if (p === '/api/v1/repos/issues/search' && ++n === 3) { if (kind === 'revoked') f.state.denied = true; if (kind === 'unit') f.repo.has_issues = false; if (kind === 'owner') f.repo.owner.id = 99; if (kind === 'actor') f.state.actor = 3; if (kind === 'logout') await f.app.inject({ method: 'POST', url: '/auth/logout', headers: f.headers }); } }; const r = await f.sendSearch(); assert.equal(r.statusCode, kind === 'revoked' ? 404 : kind === 'unit' ? 422 : kind === 'owner' ? 409 : 401, kind + r.body); assert.doesNotMatch(r.body, /PRIVATE|"needle"/); }
});
test('filtered reads bind both independently refreshed and fixed token/grant and validate actor identity', async t => {
  for (const kind of ['fixed-token', 'fixed-grant', 'refresh-token', 'refresh-grant', 'actor-id', 'actor-login']) {
    const f = await fixture(t), identity: Identity = { user: { id: 2, login: 'member', name: 'Member' }, accessToken: 'original', oauthScopes: [...OAUTH_SCOPES] }, refreshed = structuredClone(identity);
    if (kind === 'actor-id') { identity.user.id = 0; refreshed.user.id = 0; } if (kind === 'actor-login') { identity.user.login = '../member'; refreshed.user.login = '../member'; }
    const adapter = new GiteaAdapter({ giteaUrl: 'http://127.0.0.1:3980', clientId: '', clientSecret: '', portalOrigin: 'http://127.0.0.1:4180' }, f.fetcher); let n = 0;
    f.filters.before = p => { if (p === '/api/v1/repos/issues/search' && ++n === 2) { const obj = kind.startsWith('fixed') ? identity : refreshed; if (kind.endsWith('token')) obj.accessToken = 'changed'; if (kind.endsWith('grant')) obj.oauthScopes = [...OAUTH_SCOPES, 'read:notification']; } };
    await assert.rejects(searchIssues(adapter, issueSearchQuery({ q: 'needle', assigned: 'true' }, true), async () => identity, async id => ({ identity: refreshed, repo: await adapter.repo(refreshed, id) })), (e: any) => e.status === (kind.startsWith('actor') ? 502 : 401));
  }
});
