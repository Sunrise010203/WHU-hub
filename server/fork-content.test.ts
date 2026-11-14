import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from './app';
import { issueEditingFixture } from './issue-editing.test-fixture';
import { GiteaAdapter, OAUTH_SCOPES } from './gitea';
import type { Identity } from './domain';
import { MetadataContext } from './issue-metadata';
import { forkContentContext } from './fork-content';
import { discussionContentSnapshot, editDiscussionContent } from './discussion-content';

const flags = { WEB_DISCUSSION_CONTENT_ENABLED: 'true', WEB_FORK_PULL_CONTENT_ENABLED: 'true' }, path = '/pulls/2/fork-content';
const input = (revision: string) => ({ expectedRevision: revision, confirm: true, nonAtomic: true, title: ' Edited cross-Fork ', body: 'Edited\nbody' });
async function fixture(t: { after(fn: () => Promise<void>): void }, env: NodeJS.ProcessEnv = flags) {
  const f = await issueEditingFixture(t, env); Object.assign(f.repo, { fork: false }); f.state.pull.head.repo.id = 20; f.state.pull.content_version = 4; f.state.pull.allow_maintainer_edit = false;
  const head: any = { ...structuredClone(f.repo), id: 20, owner: { id: 2, login: 'member' }, name: 'source', fork: true, parent: { id: 10 }, permissions: { pull: true, push: true, admin: true } };
  const fork = { denied: false, reads: 0, hook: undefined as undefined | ((p: string, m: string) => void | Response | Promise<void | Response>) };
  f.state.hook = async (p, m) => { const override = await fork.hook?.(p, m); if (override) return override; if (p.endsWith('/repositories/20')) { fork.reads++; return fork.denied ? new Response(null, { status: 404 }) : Response.json(head); }
    if (p.endsWith('/pulls/2') && m === 'PATCH') { const body = f.calls.at(-1)!.body; if (body.content_version !== f.state.pull.content_version) return new Response(null, { status: 409 }); Object.assign(f.state.pull, body, { content_version: f.state.pull.content_version + 1 }); const result = structuredClone(f.state.pull); await f.state.afterWrite?.(); return Response.json(result, { status: 201 }); }
  };
  const read = () => f.send('GET', path), snapshot = async () => { const r = await read(); assert.equal(r.statusCode, 200, r.body); return r.json(); };
  return { ...f, head, fork, read, snapshot };
}

test('cross-Fork content is independently default off and requires old content without enabling review merge or source writes', async t => {
  const off = await fixture(t, { WEB_DISCUSSION_CONTENT_ENABLED: 'true' }); assert.equal((await off.read()).statusCode, 503);
  for (const env of [{ WEB_FORK_PULL_CONTENT_ENABLED: 'yes' }, { WEB_FORK_PULL_CONTENT_ENABLED: 'true' }]) await assert.rejects(createApp({ env: { MODE: 'demo', ...env }, staticRoot: false }), /WEB_FORK_PULL_CONTENT_ENABLED/);
  const f = await fixture(t); await f.snapshot(); assert.equal((await f.send('GET', '/pulls/2/content')).statusCode, 422); assert.equal(f.writes().length, 0);
});

test('readonly-base author edits actual cross-Fork content once preserving PR identity metadata and both refs', async t => {
  const f = await fixture(t); f.repo.permissions.push = false; const before = structuredClone(f.state.pull), s = await f.snapshot();
  const r = await f.send('PATCH', path, input(s.revision)); assert.equal(r.statusCode, 200, r.body); assert.equal(r.json().discussion.title, 'Edited cross-Fork'); assert.equal(r.json().discussion.headRepoId, 20); assert.equal(r.headers['cache-control'], 'no-store, private');
  assert.deepEqual(f.writes().map(v => [v.path, v.body]), [['/api/v1/repos/owner/target/pulls/2', { title: 'Edited cross-Fork', body: 'Edited\nbody', content_version: 4 }]]);
  assert.deepEqual({ ...f.state.pull, title: before.title, body: before.body, content_version: before.content_version }, before); assert.ok(f.fork.reads > 0);
});

test('native content version is bound in revision and increment checked; stale native refusal never retries or drops the condition', async t => {
  const f = await fixture(t), s = await f.snapshot(); f.state.pull.content_version++; assert.equal((await f.send('PATCH', path, input(s.revision))).statusCode, 409); assert.equal(f.writes().length, 0);
  const latest = await f.snapshot(); f.fork.hook = (p, m) => { if (p.endsWith('/pulls/2') && m === 'PATCH') f.state.pull.content_version++; }; const r = await f.send('PATCH', path, input(latest.revision)); assert.equal(r.statusCode, 503); assert.equal(f.writes().length, 1); assert.equal(f.state.pull.title, 'Original title');
  for (const v of [undefined, -1, '4', 1.5]) { const g = await fixture(t); g.state.pull.content_version = v; assert.equal((await g.read()).statusCode, 502); }
});

test('target writer can edit another author but source-write alone cannot authorize target PR content', async t => {
  const f = await fixture(t); f.state.pull.user = { id: 3, login: 'other' }; const s = await f.snapshot(); assert.equal((await f.send('PATCH', path, input(s.revision))).statusCode, 200);
  f.repo.permissions.push = false; assert.equal((await f.read()).statusCode, 403); assert.equal((await f.send('PATCH', path, input(s.revision))).statusCode, 403); assert.equal(f.writes().length, 1);
});

test('both repositories must be current accessible with direct Fork identity same visibility and nonarchived state', async t => {
  for (const kind of ['headDenied', 'baseDenied', 'parent', 'fork', 'visibility', 'headArchive', 'baseArchive', 'unit', 'same']) { const f = await fixture(t); await f.snapshot();
    if (kind === 'headDenied') f.fork.denied = true; if (kind === 'baseDenied') f.state.denied = true; if (kind === 'parent') f.head.parent.id = 99; if (kind === 'fork') f.head.fork = false; if (kind === 'visibility') f.head.private = false; if (kind === 'headArchive') f.head.archived = true; if (kind === 'baseArchive') f.repo.archived = true; if (kind === 'unit') f.repo.has_pull_requests = false; if (kind === 'same') f.state.pull.head.repo.id = 10;
    const r = await f.read(); assert.equal(r.statusCode, ['headArchive', 'baseArchive'].includes(kind) ? 409 : ['unit', 'same'].includes(kind) ? 422 : 404, kind + r.body); assert.equal(f.writes().length, 0);
  }
});

test('closed-unmerged content is editable but merged never dispatches and no PR state change is accepted', async t => {
  const f = await fixture(t); f.state.pull.state = 'closed'; const s = await f.snapshot(); assert.equal((await f.send('PATCH', path, input(s.revision))).statusCode, 200); f.state.pull.merged = true; assert.equal((await f.read()).statusCode, 422);
  assert.equal((await f.send('PATCH', path, { ...input(s.revision), state: 'open' })).statusCode, 400); assert.equal(f.writes().length, 1);
});

test('source identity metadata or PR versions changed between snapshots invalidate revision before dispatch', async t => {
  for (const kind of ['headName', 'ownerId', 'sha', 'baseSha', 'parent', 'labels', 'body']) { const f = await fixture(t), s = await f.snapshot();
    if (kind === 'headName') f.head.name = 'renamed'; if (kind === 'ownerId') f.head.owner.id = 99; if (kind === 'sha') f.state.pull.head.sha = 'c'.repeat(40); if (kind === 'baseSha') f.state.pull.base.sha = 'd'.repeat(40); if (kind === 'parent') f.head.parent.id = 99; if (kind === 'labels') f.state.pull.labels = []; if (kind === 'body') f.state.pull.body = 'raced';
    assert.equal((await f.send('PATCH', path, input(s.revision))).statusCode, kind === 'parent' ? 404 : 409, kind); assert.equal(f.writes().length, 0);
  }
});

test('late head revocation archive actor or source identity mutation before PATCH never dispatches', async t => {
  for (const kind of ['head', 'archive', 'actor', 'rename']) { const f = await fixture(t), s = await f.snapshot(); let n = 0; f.fork.hook = p => { if (p.endsWith('/pulls/2') && ++n === 2) { if (kind === 'head') f.fork.denied = true; if (kind === 'archive') f.head.archived = true; if (kind === 'actor') f.state.actor = 3; if (kind === 'rename') f.head.name = 'renamed-late'; } };
    const r = await f.send('PATCH', path, input(s.revision)); assert.equal(r.statusCode, kind === 'head' ? 404 : kind === 'actor' ? 401 : 409, kind + r.body); assert.equal(f.writes().length, 0);
  }
});

test('applied native edits followed by source revocation identity version metadata or session loss are unknown with one write and no compensation', async t => {
  for (const kind of ['head', 'base', 'archive', 'actor', 'parent', 'sha', 'metadata', 'reply', 'network']) { const f = await fixture(t), s = await f.snapshot(); f.state.afterWrite = () => { if (kind === 'head') f.fork.denied = true; if (kind === 'base') f.state.denied = true; if (kind === 'archive') f.head.archived = true; if (kind === 'actor') f.state.actor = 3; if (kind === 'parent') f.head.parent.id = 99; if (kind === 'sha') f.state.pull.head.sha = 'c'.repeat(40); if (kind === 'metadata') f.state.pull.labels = []; if (kind === 'reply') f.state.pull.body = 'unexpected'; if (kind === 'network') throw Error('lost confirmation'); };
    const r = await f.send('PATCH', path, input(s.revision)); assert.equal(r.statusCode, 503, kind + r.body); assert.equal(r.json().error.code, 'DISCUSSION_CONTENT_UNCERTAIN'); assert.equal(f.writes().length, 1); assert.equal(f.state.pull.title, 'Edited cross-Fork'); assert.doesNotMatch(r.body, /PRIVATE|Edited/);
  }
});

test('invalid input query GET body CSRF maintenance and logout retain global boundaries and never touch source Git', async t => {
  const f = await fixture(t), s = await f.snapshot();
  for (const body of [{ ...input(s.revision), force: true }, { ...input(s.revision), title: '' }, { ...input(s.revision), confirm: false }, { ...input(s.revision), nonAtomic: false }, { ...input(s.revision), body: '\ud800' }]) assert.equal((await f.send('PATCH', path, body)).statusCode, 400);
  assert.equal((await f.send('GET', path + '?force=1')).statusCode, 400); assert.equal((await f.send('GET', path, {})).statusCode, 400); assert.equal((await f.send('PATCH', path, input(s.revision), { ...f.headers, 'x-csrf-token': '' })).statusCode, 403);
  const head = await f.send('HEAD', path); assert.equal(head.statusCode, 200); assert.equal(head.body, ''); const m = await fixture(t, { ...flags, MAINTENANCE_MODE: 'true' }); assert.equal((await m.send('PATCH', path, input(s.revision))).statusCode, 503);
  await f.app.inject({ method: 'POST', url: '/auth/logout', headers: f.headers }); assert.equal((await f.read()).statusCode, 401); assert.equal(f.writes().length, 0);
});

test('fixed and independently refreshed token and supported scope sets are both bound; scope order alone is not a change', async t => {
  for (const which of ['fixed', 'fresh']) for (const change of ['token', 'grant', 'order']) {
    const f = await fixture(t), fixed: Identity = { user: { id: 2, login: 'member', name: 'Member' }, accessToken: 'fixture-fixed', oauthScopes: [...OAUTH_SCOPES] }, fresh = structuredClone(fixed), adapter = new GiteaAdapter({ giteaUrl: 'http://localhost', portalOrigin: 'http://localhost:4180', clientId: '', clientSecret: '' }, f.fetcher);
    const guarded = forkContentContext(adapter, 10, fixed, async id => ({ identity: fresh, repo: await adapter.repo(fresh, id) })), c = await MetadataContext.open(adapter, 10, guarded.access, () => {}, false); let n = 0;
    f.fork.hook = p => { if (p.endsWith('/pulls/2') && ++n === 1) { const actor = which === 'fixed' ? fixed : fresh; if (change === 'token') actor.accessToken = 'changed'; if (change === 'grant') actor.oauthScopes = actor.oauthScopes!.map(v => v === 'read:organization' ? 'write:organization' : v); if (change === 'order') actor.oauthScopes = [...actor.oauthScopes!].reverse(); } };
    if (change === 'order') await discussionContentSnapshot(c, 'pulls', 2, guarded.policy); else await assert.rejects(discussionContentSnapshot(c, 'pulls', 2, guarded.policy), (e: any) => e.status === 401);
    assert.equal(f.writes().length, 0);
  }
});

test('unsupported or duplicate grants cannot open new context and late fixed token loss is unknown after one applied write', async t => {
  for (const scopes of [undefined, ['read:user'], [...OAUTH_SCOPES, 'all'], [...OAUTH_SCOPES, OAUTH_SCOPES[0]]]) {
    const f = await fixture(t), adapter = new GiteaAdapter({ giteaUrl: 'http://localhost', portalOrigin: 'http://localhost:4180', clientId: '', clientSecret: '' }, f.fetcher);
    assert.throws(() => forkContentContext(adapter, 10, { user: { id: 2, login: 'member', name: '' }, accessToken: 'fixture', oauthScopes: scopes }, async () => { throw Error('must not read'); }), (e: any) => e.status === 403);
  }
  const f = await fixture(t), fixed: Identity = { user: { id: 2, login: 'member', name: '' }, accessToken: 'fixture', oauthScopes: [...OAUTH_SCOPES] }, fresh = structuredClone(fixed), adapter = new GiteaAdapter({ giteaUrl: 'http://localhost', portalOrigin: 'http://localhost:4180', clientId: '', clientSecret: '' }, f.fetcher);
  const guarded = forkContentContext(adapter, 10, fixed, async id => ({ identity: fresh, repo: await adapter.repo(fresh, id) })), c = await MetadataContext.open(adapter, 10, guarded.access, () => {}, false), s = await discussionContentSnapshot(c, 'pulls', 2, guarded.policy);
  f.state.afterWrite = () => { fixed.accessToken = 'revoked-fixed-token'; }; await assert.rejects(editDiscussionContent(c, 'pulls', 2, input(s.revision), guarded.policy), (e: any) => e.status === 503); assert.equal(f.writes().length, 1);
});

test('strict PR bytes including ignored fields cannot silently replace invalid UTF8 and native malformed confirmation is uncertain', async t => {
  for (const method of ['GET', 'PATCH']) {
    const f = await fixture(t), s = await f.snapshot(); f.fork.hook = (p, m) => { if (!p.endsWith('/pulls/2') || m !== method) return; const bytes = Buffer.from(JSON.stringify({ ...f.state.pull, content_version: 5, ignored: 'PRIVATE-BAD-BYTES' })); bytes[bytes.indexOf('PRIVATE-BAD-BYTES')] = 255; return new Response(bytes, { status: method === 'PATCH' ? 201 : 200 }); };
    const r = await (method === 'GET' ? f.read() : f.send('PATCH', path, input(s.revision))); assert.equal(r.statusCode, method === 'GET' ? 502 : 503); assert.equal(f.writes().length, method === 'GET' ? 0 : 1); assert.doesNotMatch(r.body, /PRIVATE|Edited/);
  }
});

test('audit is ID-only and audit loss cannot turn an applied cross-Fork edit into definite success', async t => {
  for (const fail of [false, true]) {
    const f = await fixture(t), identity: Identity = { user: { id: 2, login: 'member', name: '' }, accessToken: 'fixture', oauthScopes: [...OAUTH_SCOPES] }, adapter = new GiteaAdapter({ giteaUrl: 'http://localhost', portalOrigin: 'http://localhost:4180', clientId: '', clientSecret: '' }, f.fetcher), events: unknown[][] = [];
    const guarded = forkContentContext(adapter, 10, identity, async id => ({ identity, repo: await adapter.repo(identity, id) })), c = await MetadataContext.open(adapter, 10, guarded.access, (...event) => { events.push(event); if (fail) throw Error('audit unavailable'); }, false), s = await discussionContentSnapshot(c, 'pulls', 2, guarded.policy);
    if (fail) await assert.rejects(editDiscussionContent(c, 'pulls', 2, input(s.revision), guarded.policy), (e: any) => e.status === 503); else await editDiscussionContent(c, 'pulls', 2, input(s.revision), guarded.policy);
    assert.equal(f.writes().length, 1); assert.equal(events.length, 1); assert.doesNotMatch(JSON.stringify(events), /PRIVATE|Edited|fixture|source|target/);
  }
});

test('head identity field types malformed PR native ID and maintainer-edit field fail closed rather than authorizing a coercion', async t => {
  for (const kind of ['owner', 'name', 'fork', 'ownerId', 'id', 'maintainer', 'headRef', 'baseRef']) {
    const f = await fixture(t); if (kind === 'owner') f.head.owner.login = undefined; if (kind === 'name') f.head.name = 7; if (kind === 'fork') f.head.fork = undefined; if (kind === 'ownerId') f.head.owner.id = '2'; if (kind === 'id') f.state.pull.id = 0; if (kind === 'maintainer') delete f.state.pull.allow_maintainer_edit;
    if (kind === 'headRef') f.state.pull.head.ref = '\ud800'; if (kind === 'baseRef') f.state.pull.base.ref = 'bad\nref';
    assert.equal((await f.read()).statusCode, 502, kind); assert.equal(f.writes().length, 0);
  }
});

test('documented nonAtomic limitation: a native title-only edit after final precheck leaves version unchanged and full payload can overwrite it', async t => {
  const f = await fixture(t), s = await f.snapshot(); let interleaved = false;
  f.fork.hook = (p, m) => { if (p.endsWith('/pulls/2') && m === 'PATCH') { f.state.pull.title = 'Concurrent native title-only'; interleaved = true; } };
  const r = await f.send('PATCH', path, input(s.revision)); assert.equal(r.statusCode, 200); assert.equal(r.json().nonAtomic, true); assert.equal(interleaved, true); assert.equal(f.state.pull.title, 'Edited cross-Fork'); assert.equal(f.writes().length, 1);
});
