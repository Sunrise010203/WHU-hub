import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from './app';
import { discussionRow, editingFlags, issueEditingFixture } from './issue-editing.test-fixture';
import { GiteaAdapter } from './gitea';
import { MetadataContext } from './issue-metadata';
import { discussionContentSnapshot, editDiscussionContent } from './discussion-content';

const path = (pull = false) => pull ? '/pulls/2/content' : '/issues/1/content';
const snapshot = async (f: Awaited<ReturnType<typeof issueEditingFixture>>, pull = false) => { const r = await f.send('GET', path(pull)); assert.equal(r.statusCode, 200, r.body); return r.json(); };
const input = (revision: string) => ({ expectedRevision: revision, confirm: true, nonAtomic: true, title: ' Updated ', body: 'New\n\tbody' });
test('discussion content editing is independently default-off and rejects nonliteral flags', async t => {
  const f = await issueEditingFixture(t, {}); for (const p of [path(), path(true)]) { assert.equal((await f.send('GET', p)).statusCode, 503); assert.equal((await f.send('PATCH', p, {})).statusCode, 503); } assert.equal(f.writes().length, 0);
  await assert.rejects(createApp({ env: { MODE: 'demo', WEB_DISCUSSION_CONTENT_ENABLED: 'yes' }, staticRoot: false }), /WEB_DISCUSSION_CONTENT_ENABLED/);
});
test('Issue and same-repo PR content edits only title/body; identity, metadata and refs are preserved', async t => {
  for (const pull of [false, true]) {
    const f = await issueEditingFixture(t), before = structuredClone(pull ? f.state.pull : f.state.issue), s = await snapshot(f, pull); assert.match(s.revision, /^[a-f0-9]{64}$/); assert.equal(s.nonAtomic, true);
    const r = await f.send('PATCH', path(pull), input(s.revision)); assert.equal(r.statusCode, 200, r.body); assert.equal(r.json().discussion.title, 'Updated'); assert.equal(r.json().discussion.body, 'New\n\tbody'); assert.equal(r.headers['cache-control'], 'no-store, private');
    assert.deepEqual(f.writes().map(c => [c.path, c.body]), [[`/api/v1/repos/owner/target/${pull ? 'pulls/2' : 'issues/1'}`, { title: 'Updated', body: 'New\n\tbody' }]]);
    const row = pull ? f.state.pull : f.state.issue; assert.deepEqual({ ...row, title: before.title, body: before.body }, before);
  }
});
test('readonly author can edit own content; readonly nonauthor cannot obtain editor snapshot or edit', async t => {
  const f = await issueEditingFixture(t); f.repo.permissions.push = false; const s = await snapshot(f); assert.equal((await f.send('PATCH', path(), input(s.revision))).statusCode, 200);
  f.state.issue.user = { id: 3, login: 'other', full_name: 'Other' }; assert.equal((await f.send('GET', path())).statusCode, 403); assert.equal((await f.send('PATCH', path(), input(s.revision))).statusCode, 403); assert.equal(f.writes().length, 1);
  f.repo.permissions.push = true; assert.equal((await f.send('GET', path())).statusCode, 200);
});
test('closed Issues remain editable; cross-Fork and merged PRs are explicit unsupported rather than using Issue path', async t => {
  const f = await issueEditingFixture(t); f.state.issue.state = 'closed'; const s = await snapshot(f); assert.equal((await f.send('PATCH', path(), input(s.revision))).statusCode, 200); assert.equal(f.state.issue.state, 'closed');
  f.state.pull.head.repo.id = 99; assert.equal((await f.send('GET', path(true))).statusCode, 422); f.state.pull.head.repo.id = 10; f.state.pull.merged = true; assert.equal((await f.send('GET', path(true))).statusCode, 422);
  f.state.issue.pull_request = {}; assert.equal((await f.send('GET', path())).statusCode, 404); assert.equal(f.writes().length, 1);
});
test('content requests strictly validate confirmations, whitelist, UTF8 byte limits and preserve body whitespace', async t => {
  const f = await issueEditingFixture(t), s = await snapshot(f), value = input(s.revision);
  for (const key of Object.keys(value)) { const v: any = { ...value }; delete v[key]; assert.equal((await f.send('PATCH', path(), v)).statusCode, 400); }
  for (const extra of [{ nonAtomic: false }, { confirm: false }, { expectedRevision: 'x' }, { force: true }, { state: 'closed' }, { milestone: 0 }, { head: 'other' }, { labels: [] }, { title: '' }, { title: ' ' }, { title: '\nbad' }, { title: '界'.repeat(67) }, { title: '\ud800' }, { body: '\0' }, { body: '\u0085' }, { body: '\ud800' }, { body: 'x'.repeat(32769) }]) assert.equal((await f.send('PATCH', path(), { ...value, ...extra })).statusCode, 400, JSON.stringify(extra));
  assert.equal(f.writes().length, 0); assert.equal((await f.send('PATCH', path(), { ...value, body: ' \n\t\r\n' })).json().discussion.body, ' \n\t\r\n');
});
test('content revision includes author/state/update time/metadata and PR head, not just title/body', async t => {
  const f = await issueEditingFixture(t), s = await snapshot(f);
  for (const extra of [{ state: 'closed' }, { updated_at: '2026-11-12T00:00:00Z' }, { labels: [] }, { assignees: [] }, { milestone: null }, { user: { id: 3, login: 'other' } }]) { f.state.issue = { ...discussionRow(), ...extra }; assert.equal((await f.send('PATCH', path(), input(s.revision))).statusCode, 409); }
  const pr = await snapshot(f, true); f.state.pull.head.sha = 'c'.repeat(40); assert.equal((await f.send('PATCH', path(true), input(pr.revision))).statusCode, 409); assert.equal(f.writes().length, 0);
});
test('content double precheck catches concurrent edits/role loss/actor change; archive, revoke and foreign IDs never dispatch', async t => {
  const f = await issueEditingFixture(t), s = await snapshot(f); let n = 0;
  f.state.hook = (p, m) => { if (p.endsWith('/issues/1') && m === 'GET' && ++n === 2) f.state.issue.body = 'raced'; }; assert.equal((await f.send('PATCH', path(), input(s.revision))).statusCode, 409);
  f.state.hook = undefined; f.state.issue = discussionRow(); f.state.issue.user.id = 3; const other = await snapshot(f); n = 0;
  f.state.hook = (p, m) => { if (p.endsWith('/issues/1') && m === 'GET' && ++n === 2) f.repo.permissions.push = false; }; assert.equal((await f.send('PATCH', path(), input(other.revision))).statusCode, 403); f.repo.permissions.push = true;
  f.state.hook = undefined; f.repo.archived = true; assert.equal((await f.send('PATCH', path(), input(s.revision))).statusCode, 409); f.repo.archived = false;
  f.state.denied = true; assert.equal((await f.send('GET', path())).statusCode, 404); f.state.denied = false;
  assert.equal((await f.send('PATCH', '/issues/999/content', input(s.revision))).statusCode, 404); assert.equal(f.writes().length, 0);
});
test('content applied writes with lost/network/status/metadata/context readback failures are unknown without retry', async t => {
  for (const kind of ['network', '403', '404', '422', '429', '500', 'changed', 'state', 'author', 'labels', 'revoked', 'actor']) {
    const f = await issueEditingFixture(t), s = await snapshot(f);
    if (/^\d+$/.test(kind)) f.state.hook = (p, m) => { if (p.endsWith('/issues/1') && m === 'PATCH') return new Response(null, { status: Number(kind) }); };
    else f.state.afterWrite = () => { if (kind === 'network') throw Error('lost reply'); if (kind === 'changed') f.state.issue.body = 'Unexpected'; if (kind === 'state') f.state.issue.state = 'closed'; if (kind === 'author') f.state.issue.user.id = 3; if (kind === 'labels') f.state.issue.labels = []; if (kind === 'revoked') f.state.denied = true; if (kind === 'actor') f.state.actor = 3; };
    const r = await f.send('PATCH', path(), input(s.revision)); assert.equal(r.statusCode, 503, kind); assert.equal(r.json().error.code, 'DISCUSSION_CONTENT_UNCERTAIN'); assert.doesNotMatch(r.body, /PRIVATE-ORIGINAL-BODY/); assert.equal(f.writes().length, 1);
  }
});
test('malformed upstream content, duplicate metadata and mismatched PR identities are rejected, not truncated', async t => {
  const f = await issueEditingFixture(t);
  for (const extra of [{ number: 999 }, { body: '\ud800' }, { title: '\0' }, { user: { id: 0, login: 'member' } }, { created_at: 'bad' }, { labels: [{ id: 1 }, { id: 1 }] }, { milestone: {} }]) { f.state.issue = { ...discussionRow(), ...extra }; assert.equal((await f.send('GET', path())).statusCode, 502); }
  f.state.pull.base.repo.id = 99; assert.equal((await f.send('GET', path(true))).statusCode, 502); assert.equal(f.writes().length, 0);
});
test('content routes enforce auth/CSRF/maintenance/body budgets and do not expand the old state PATCH contract', async t => {
  const f = await issueEditingFixture(t), s = await snapshot(f); assert.equal((await f.send('PATCH', path(), input(s.revision), { ...f.headers, 'x-csrf-token': '' })).statusCode, 403); assert.equal((await f.app.inject('/api/portal/v1/repos/10' + path())).statusCode, 401);
  for (const method of ['GET', 'HEAD'] as const) assert.equal((await f.send(method, path(), {})).statusCode, 400); assert.equal((await f.send('GET', path() + '?force=1')).statusCode, 400); assert.equal((await f.send('PATCH', '/issues/1', { title: 'not state' })).statusCode, 400);
  assert.equal((await f.send('PATCH', path(), { ...input(s.revision), body: 'x'.repeat(65536) })).statusCode, 413); assert.equal(f.writes().length, 0);
  const m = await issueEditingFixture(t, { ...editingFlags, MAINTENANCE_MODE: 'true' }); assert.equal((await m.send('PATCH', path(), input(s.revision))).statusCode, 503); assert.equal(m.writes().length, 0);
});
test('content audit is metadata-only and audit loss cannot return definite success', async t => {
  for (const fail of [false, true]) {
    const f = await issueEditingFixture(t), adapter = new GiteaAdapter({ giteaUrl: 'http://127.0.0.1:3980', clientId: '', clientSecret: '', portalOrigin: 'http://127.0.0.1:4180' }, f.fetcher), identity = { user: { id: 2, login: 'member', name: 'Member' }, accessToken: 'fixture-editing-token' }, events: unknown[][] = [];
    const c = await MetadataContext.open(adapter, 10, async () => ({ identity, repo: await adapter.repo(identity, 10) }), (...event: unknown[]) => { events.push(event); if (fail) throw Error('audit failed'); }, false), s = await discussionContentSnapshot(c, 'issues', 1);
    if (fail) await assert.rejects(editDiscussionContent(c, 'issues', 1, input(s.revision)), (e: any) => e.code === 'DISCUSSION_CONTENT_UNCERTAIN'); else await editDiscussionContent(c, 'issues', 1, input(s.revision));
    assert.equal(events.length, 1); assert.doesNotMatch(JSON.stringify(events), /PRIVATE-ORIGINAL-BODY|Updated|New\\n|fixture-editing-token/); assert.equal(f.writes().length, 1);
  }
});
test('disabled Issue/PR units cannot be edited even if native detail remains accessible', async t => {
  for (const pull of [false, true]) {
    const f = await issueEditingFixture(t), s = await snapshot(f, pull); f.repo[pull ? 'has_pull_requests' : 'has_issues'] = false;
    assert.equal((await f.send('PATCH', path(pull), input(s.revision))).statusCode, 422); assert.equal(f.writes().length, 0);
  }
});
