import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from './app';
import { editingFlags, issueEditingFixture, milestoneRow } from './issue-editing.test-fixture';
import { GiteaAdapter } from './gitea';
import { MetadataContext } from './issue-metadata';
import { milestoneSnapshot, mutateMilestone } from './milestone-lifecycle';

const root = '/milestones/4', snapshot = async (f: Awaited<ReturnType<typeof issueEditingFixture>>) => { const r = await f.send('GET', root + '/management'); assert.equal(r.statusCode, 200, r.body); return r.json(); };
const input = (revision: string, remove = false) => ({ expectedRevision: revision, confirm: true, nonAtomic: true, ...(remove ? { confirmDetach: true } : { title: ' Updated ', description: 'New\n\tbody', dueDate: '2026-12-02' }) });
test('milestone lifecycle is default-off, literal-only and requires milestone base module', async t => {
  const f = await issueEditingFixture(t, {}); assert.equal((await f.send('GET', root + '/management')).statusCode, 503); assert.equal((await f.send('POST', root + '/delete', {})).statusCode, 503); assert.equal(f.writes().length, 0);
  for (const env of [{ WEB_MILESTONE_LIFECYCLE_ENABLED: 'yes' }, { WEB_MILESTONE_LIFECYCLE_ENABLED: 'true' }]) await assert.rejects(createApp({ env: { MODE: 'demo', ...env }, staticRoot: false }), /WEB_MILESTONE_LIFECYCLE_ENABLED/);
});
test('milestone snapshot and editor preserve identity/state/counters while setting and clearing deadline', async t => {
  const f = await issueEditingFixture(t), s = await snapshot(f); assert.match(s.revision, /^[a-f0-9]{64}$/); assert.equal(s.nonAtomic, true); assert.equal(s.deletionDetachesAll, true); assert.equal(s.milestone.dueOn, '2026-12-01T00:00:00Z');
  const r = await f.send('PATCH', root + '/management', input(s.revision)); assert.equal(r.statusCode, 200, r.body); assert.equal(r.json().milestone.title, 'Updated'); assert.equal(r.json().milestone.openIssues, 1); assert.equal(r.json().milestone.state, 'open');
  assert.equal((await f.send('PATCH', root + '/management', { ...input(r.json().revision), dueDate: null })).json().milestone.dueDate, null);
  assert.deepEqual(f.writes().map(c => c.body), [{ title: 'Updated', description: 'New\n\tbody', due_on: '2026-12-02T00:00:00Z' }, { title: 'Updated', description: 'New\n\tbody', due_on: null }]);
});
test('milestone deletion explicitly detaches Issue/PR bindings without deleting either discussion', async t => {
  const f = await issueEditingFixture(t), s = await snapshot(f), r = await f.send('POST', root + '/delete', input(s.revision, true)); assert.equal(r.statusCode, 200, r.body); assert.deepEqual(r.json(), { id: 4, deleted: true, nonAtomic: true }); assert.equal(f.state.issue.milestone, null); assert.equal(f.state.pull.milestone, null); assert.equal(f.state.issue.body, 'PRIVATE-ORIGINAL-BODY'); assert.equal(f.writes().length, 1); assert.equal(f.writes()[0].method, 'DELETE');
});
test('milestone editor rejects unsupported fields, unsafe Unicode/controls, invalid dates and missing confirmations', async t => {
  const f = await issueEditingFixture(t), s = await snapshot(f), value = input(s.revision);
  for (const key of Object.keys(value)) { const v: any = { ...value }; delete v[key]; assert.equal((await f.send('PATCH', root + '/management', v)).statusCode, 400); }
  for (const extra of [{ state: 'closed' }, { openIssues: 0 }, { force: true }, { confirm: false }, { nonAtomic: false }, { expectedRevision: 'x' }, { title: '\nbad' }, { title: '\ud800' }, { title: '界'.repeat(34) }, { description: '\0' }, { description: '\u0085' }, { description: 'x'.repeat(2001) }, ...['2026-02-30', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00+08:00', '0001-01-01', '2026-12-01T00:00:00.000Z', 0].map(dueDate => ({ dueDate }))]) assert.equal((await f.send('PATCH', root + '/management', { ...value, ...extra })).statusCode, 400, JSON.stringify(extra));
  assert.equal((await f.send('POST', root + '/delete', { expectedRevision: s.revision, nonAtomic: true, confirm: true })).statusCode, 400); assert.equal(f.writes().length, 0);
});
test('milestone stale revision includes state, counts and deadline; foreign IDs never dispatch', async t => {
  const f = await issueEditingFixture(t), s = await snapshot(f);
  for (const extra of [{ title: 'raced' }, { state: 'closed' }, { open_issues: 2 }, { due_on: null }]) { f.state.milestone = { ...milestoneRow(), ...extra }; assert.equal((await f.send('PATCH', root + '/management', input(s.revision))).statusCode, 409); }
  assert.equal((await f.send('POST', '/milestones/999/delete', input(s.revision, true))).statusCode, 404); assert.equal(f.writes().length, 0);
});
test('milestone readonly/archived/context changes and second-read races are rejected before dispatch', async t => {
  const f = await issueEditingFixture(t), s = await snapshot(f); f.repo.permissions.push = false; assert.equal((await f.send('PATCH', root + '/management', input(s.revision))).statusCode, 403); f.repo.permissions.push = true; f.repo.archived = true; assert.equal((await f.send('POST', root + '/delete', input(s.revision, true))).statusCode, 409); f.repo.archived = false;
  let n = 0; f.state.hook = (p, m) => { if (p.endsWith('/milestones/4') && m === 'GET' && ++n === 2) f.state.milestone.description = 'raced'; }; assert.equal((await f.send('PATCH', root + '/management', input(s.revision))).statusCode, 409); assert.equal(f.writes().length, 0);
  f.state.hook = undefined; f.state.milestone = milestoneRow(); n = 0; f.state.hook = (p, m) => { if (p.endsWith('/milestones/4') && m === 'GET' && ++n === 2) f.state.actor = 3; }; assert.equal((await f.send('PATCH', root + '/management', input(s.revision))).statusCode, 401); assert.equal(f.writes().length, 0);
});
test('milestone post-dispatch failures are uniformly uncertain, never retry and never disclose body', async t => {
  for (const remove of [false, true]) for (const kind of ['network', '403', '404', '429', '500', 'changed', 'revoked', 'row-forbidden']) {
    const f = await issueEditingFixture(t), s = await snapshot(f);
    if (/^\d+$/.test(kind)) f.state.hook = (p, m) => { if (p.endsWith('/milestones/4') && m !== 'GET') return new Response(null, { status: Number(kind) }); };
    else f.state.afterWrite = () => { if (kind === 'network') throw Error('Lost reply'); if (kind === 'changed') f.state.milestone = milestoneRow(); if (kind === 'revoked') f.state.denied = true; if (kind === 'row-forbidden') f.state.hook = (p, m) => { if (p.endsWith('/milestones/4') && m === 'GET') return new Response(null, { status: 403 }); }; };
    const r = await f.send(remove ? 'POST' : 'PATCH', root + (remove ? '/delete' : '/management'), input(s.revision, remove)); assert.equal(r.statusCode, 503, kind); assert.equal(r.json().error.code, 'MILESTONE_WRITE_UNCERTAIN'); assert.equal(f.writes().length, 1); assert.doesNotMatch(r.body, /Original description/);
  }
});
test('milestone routes enforce CSRF, session, query/body, maintenance and old state-only contract', async t => {
  const f = await issueEditingFixture(t), s = await snapshot(f); assert.equal((await f.send('PATCH', root + '/management', input(s.revision), { ...f.headers, 'x-csrf-token': '' })).statusCode, 403);
  assert.equal((await f.app.inject('/api/portal/v1/repos/10' + root + '/management')).statusCode, 401);
  for (const method of ['GET', 'HEAD'] as const) assert.equal((await f.send(method, root + '/management', {})).statusCode, 400);
  assert.equal((await f.send('GET', root + '/management?extra=1')).statusCode, 400); assert.equal((await f.send('PATCH', root, { title: 'not state' })).statusCode, 400); assert.equal(f.writes().length, 0);
  const m = await issueEditingFixture(t, { ...editingFlags, MAINTENANCE_MODE: 'true' }); assert.equal((await m.send('POST', root + '/delete', input(s.revision, true))).statusCode, 503); assert.equal(m.writes().length, 0);
});
test('milestone closed-state editing, invalid upstream deadlines and repository Unicode remain fail-closed', async t => {
  const f = await issueEditingFixture(t); f.state.milestone.state = 'closed'; const s = await snapshot(f); assert.equal((await f.send('PATCH', root + '/management', input(s.revision))).json().milestone.state, 'closed');
  for (const due_on of [undefined, 'bad', '2026-02-30T23:59:59Z', '2026-12-01T99:00:00Z', false]) { f.state.milestone = { ...milestoneRow(), due_on }; assert.equal((await f.send('GET', root + '/management')).statusCode, 502); }
  f.state.milestone = milestoneRow(); f.repo.name = 'bad\ud800'; assert.equal((await f.send('GET', root + '/management')).statusCode, 502); assert.equal(f.writes().length, 1);
});
test('milestone audit excludes free text and audit failures after dispatch are uncertain', async t => {
  for (const fail of [false, true]) for (const remove of [false, true]) {
    const f = await issueEditingFixture(t), adapter = new GiteaAdapter({ giteaUrl: 'http://127.0.0.1:3980', clientId: '', clientSecret: '', portalOrigin: 'http://127.0.0.1:4180' }, f.fetcher), identity = { user: { id: 2, login: 'member', name: 'Member' }, accessToken: 'fixture-editing-token' }, events: unknown[][] = [];
    const c = await MetadataContext.open(adapter, 10, async () => ({ identity, repo: await adapter.repo(identity, 10) }), (...event: unknown[]) => { events.push(event); if (fail) throw Error('audit failed'); }, true), s = await milestoneSnapshot(c, 4);
    if (fail) await assert.rejects(mutateMilestone(c, 4, input(s.revision, remove), remove), (e: any) => e.code === 'MILESTONE_WRITE_UNCERTAIN'); else await mutateMilestone(c, 4, input(s.revision, remove), remove);
    assert.equal(events.length, 1); assert.doesNotMatch(JSON.stringify(events), /Original description|New\\n|fixture-editing-token/); assert.equal(f.writes().length, 1);
  }
});

test('milestone lifecycle refuses disabled missing or malformed Issue unit before reading or dispatching', async t => {
  for (const value of [false, undefined, 'true']) {
    const f = await issueEditingFixture(t); f.repo.has_issues = value;
    for (const method of ['GET', 'PATCH', 'POST'] as const) { const r = await f.send(method, root + (method === 'POST' ? '/delete' : '/management'), method === 'GET' ? undefined : input('a'.repeat(64), method === 'POST')); assert.equal(r.statusCode, value === false ? 422 : 502); }
    assert.equal(f.writes().length, 0); assert.equal(f.calls.filter(c => c.path.endsWith('/milestones/4')).length, 0);
  }
});

test('milestone invalid native UTF8 is not silently repaired into a private snapshot', async t => {
  const f = await issueEditingFixture(t), raw = JSON.stringify(milestoneRow()), bytes = Buffer.from(raw.replace('Original milestone', 'X'));
  bytes[bytes.indexOf(Buffer.from('"X"')) + 1] = 255;
  f.state.hook = (p, m) => p.endsWith('/milestones/4') && m === 'GET' ? new Response(bytes) : undefined;
  const r = await f.send('GET', root + '/management'); assert.equal(r.statusCode, 502); assert.doesNotMatch(r.body, /Original description|\ufffd/);
});

test('milestone fixed and independently refreshed token and exact grant changes invalidate the management context', async t => {
  const module = await import('./milestone-lifecycle') as any;
  assert.equal(typeof module.openMilestoneContext, 'function');
  for (const kind of ['fixedToken', 'freshToken', 'fixedGrant', 'freshGrant', 'unsupportedGrant', 'scopeOrder']) {
    const f = await issueEditingFixture(t), scopes = ['write:user', 'write:repository', 'write:issue', 'read:organization'], identity = { user: { id: 2, login: 'member', name: 'Member' }, accessToken: 'fixed', oauthScopes: scopes }, refreshed = structuredClone(identity), adapter = new GiteaAdapter({ giteaUrl: 'http://127.0.0.1:3980', clientId: '', clientSecret: '', portalOrigin: 'http://127.0.0.1:4180' }, f.fetcher); let accessCount = 0, reads = 0;
    const c = await module.openMilestoneContext(adapter, 10, async () => ({ identity: ++accessCount === 1 ? identity : refreshed, repo: await adapter.repo(identity, 10) }), () => {});
    f.state.hook = p => { if (p.endsWith('/milestones/4') && ++reads === 1) { const obj = kind.startsWith('fixed') ? identity : refreshed; if (kind.endsWith('Token')) obj.accessToken = 'changed'; if (kind.endsWith('Grant')) obj.oauthScopes = [...scopes, kind === 'unsupportedGrant' ? 'admin' : 'read:notification']; if (kind === 'scopeOrder') obj.oauthScopes = [...scopes].reverse(); } };
    if (kind === 'scopeOrder') assert.equal((await milestoneSnapshot(c, 4)).milestone.id, 4); else await assert.rejects(milestoneSnapshot(c, 4), (e: any) => e.status === (kind === 'unsupportedGrant' ? 403 : 401));
  }
});

test('Issue unit disablement after a native edit or deletion preserves the unknown outcome without retry', async t => {
  for (const remove of [false, true]) {
    const f = await issueEditingFixture(t), s = await snapshot(f); f.state.afterWrite = () => { f.repo.has_issues = false; };
    const r = await f.send(remove ? 'POST' : 'PATCH', root + (remove ? '/delete' : '/management'), input(s.revision, remove));
    assert.equal(r.statusCode, 503); assert.equal(r.json().error.code, 'MILESTONE_WRITE_UNCERTAIN'); assert.equal(f.writes().length, 1);
    assert.equal(remove ? f.state.milestone : f.state.milestone.title, remove ? null : 'Updated');
  }
});

test('milestone actual dispatched identity stays bound when access returns a new independent copy every time', async t => {
  const { openMilestoneContext } = await import('./milestone-lifecycle');
  const f = await issueEditingFixture(t), identity = { user: { id: 2, login: 'member', name: 'Member' }, accessToken: 'fixed', oauthScopes: ['write:user', 'write:repository', 'write:issue', 'read:organization'] }, adapter = new GiteaAdapter({ giteaUrl: 'http://127.0.0.1:3980', clientId: '', clientSecret: '', portalOrigin: 'http://127.0.0.1:4180' }, f.fetcher);
  const c = await openMilestoneContext(adapter, 10, async () => ({ identity: structuredClone(identity), repo: await adapter.repo(identity, 10) }), () => {});
  f.state.hook = p => { if (p.endsWith('/milestones/4')) c.identity.accessToken = 'changed'; };
  await assert.rejects(milestoneSnapshot(c, 4), (e: any) => e.status === 401);
});
