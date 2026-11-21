import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from './app';
import { GiteaAdapter, OAUTH_SCOPE_STRING } from './gitea';
import { advancedLabelSnapshot, mutateAdvancedLabel, openAdvancedLabelContext } from './issue-advanced-labels';

const origin = 'http://127.0.0.1:4180', root = '/api/portal/v1/repos/10';
const flags = { WEB_ISSUE_LABELS_ENABLED: 'true', WEB_LABEL_LIFECYCLE_ENABLED: 'true', WEB_ISSUE_ADVANCED_LABELS_ENABLED: 'true' };
const label = (id: number, name = 'stage/one', extra = {}) => ({ id, name, color: '00aabb', description: 'Private description', exclusive: true, is_archived: false, ...extra });
async function fixture(t: { after: (fn: () => Promise<void>) => void }, env = flags as NodeJS.ProcessEnv) {
  const repo: any = { id: 10, owner: { id: 1, login: 'owner' }, name: 'target', private: true, archived: false, has_issues: true, permissions: { pull: true, push: true, admin: false } };
  const state = { labels: [label(1), label(2, 'stage/two'), label(3, 'unrelated', { exclusive: false })], ids: [1, 3], actor: 1, token: 'fixture-token', denied: false, issue: { id: 77, number: 1, title: 'PRIVATE', pull_request: null }, hook: undefined as undefined | ((path: string, method: string, query: string) => Response | void), afterWrite: undefined as undefined | (() => void) };
  const calls: { path: string; method: string; body: any }[] = []; let fetcher!: typeof fetch;
  const app = await createApp({ env: { MODE: 'gitea', NODE_ENV: 'test', PORTAL_ORIGIN: origin, GITEA_URL: 'http://127.0.0.1:3980', GITEA_CLIENT_ID: 'fixture', GITEA_CLIENT_SECRET: 'fixture', ...env }, staticRoot: false, fetch: fetcher = async (url, init) => {
    const path = new URL(String(url)).pathname, method = init?.method || 'GET', body = init?.body && new Headers(init.headers).get('content-type') === 'application/json' ? JSON.parse(String(init.body)) : undefined;
    calls.push({ path, method, body }); const override = state.hook?.(path, method, new URL(String(url)).search); if (override) return override;
    if (path === '/login/oauth/access_token') return Response.json({ access_token: state.token, expires_in: 3600, token_type: 'bearer', scope: OAUTH_SCOPE_STRING });
    if (path === '/api/v1/user') return Response.json({ id: state.actor, login: state.actor === 1 ? 'writer' : 'other', full_name: 'Fixture' });
    if (state.denied) return new Response(null, { status: 404 });
    if (path === '/api/v1/repositories/10') return Response.json(repo);
    const suffix = path.replace(`/api/v1/repos/${repo.owner.login}/${repo.name}`, '');
    if (suffix === '/issues/1') return Response.json(state.issue);
    if (suffix === '/labels' && method === 'POST') { const row = label(100, body.name, body); state.labels.push(row); state.afterWrite?.(); return Response.json(row, { status: 201 }); }
    const definition = /^\/labels\/(\d+)$/.exec(suffix);
    if (definition) {
      const id = Number(definition[1]), row = state.labels.find(l => l.id === id); if (!row) return new Response(null, { status: 404 });
      if (method === 'GET') return Response.json(row);
      if (method === 'PATCH') { Object.assign(row, body, { is_archived: body.is_archived ?? false }); state.afterWrite?.(); return Response.json(row); }
      if (method === 'DELETE') { state.labels = state.labels.filter(l => l.id !== id); state.ids = state.ids.filter(v => v !== id); state.afterWrite?.(); return new Response(null, { status: 204 }); }
    }
    if (suffix === '/issues/1/labels') {
      if (method === 'POST') { const id = body.labels[0], target = state.labels.find(l => l.id === id)!; if (!state.ids.includes(id)) { const scope = (l: typeof target) => l.exclusive && l.name.includes('/') && !l.name.endsWith('/') ? l.name.slice(0, l.name.lastIndexOf('/')) : ''; if (scope(target)) state.ids = state.ids.filter(i => scope(state.labels.find(l => l.id === i)!) !== scope(target)); state.ids.push(id); } state.afterWrite?.(); }
      return Response.json(state.ids.map(id => state.labels.find(l => l.id === id)));
    }
    if (/^\/issues\/1\/labels\/\d+$/.test(suffix) && method === 'DELETE') { state.ids = state.ids.filter(id => id !== Number(suffix.split('/').at(-1))); state.afterWrite?.(); return new Response(null, { status: 204 }); }
    return new Response(null, { status: 404 });
  } });
  t.after(() => app.close()); const cookieOf = (r: any) => String(r.headers['set-cookie']).split(';')[0];
  const start = await app.inject('/auth/login'), query = new URL(String(start.headers.location)).searchParams.get('state');
  const logged = await app.inject({ url: '/auth/callback?code=fixture&state=' + query, headers: { cookie: cookieOf(start) } }); assert.equal(logged.statusCode, 302);
  const cookie = cookieOf(logged), me = await app.inject({ url: '/api/portal/v1/me', headers: { cookie } }), headers = { cookie, origin, 'x-csrf-token': me.json().csrfToken };
  const send = (method: 'GET' | 'POST' | 'PATCH' | 'HEAD', suffix: string, payload?: any, customHeaders = headers) => app.inject({ method, url: root + suffix, headers: customHeaders, ...(payload === undefined ? {} : { payload }) });
  const get = async (id = 1) => { const r = await send('GET', `/labels/${id}/management`); assert.equal(r.statusCode, 200, r.body); return r.json(); };
  const preview = async (labelId = 2, operation = 'add') => { const r = await send('POST', '/issues/1/labels/preview', { labelId, operation }); assert.equal(r.statusCode, 200, r.body); return r.json(); };
  const apply = (p: any) => send('POST', '/issues/1/labels/apply', { labelId: p.label.id, operation: p.operation, expectedRevision: p.revision, nonAtomic: true, confirm: true });
  const input = (revision: string, extra = {}) => ({ expectedRevision: revision, nonAtomic: true, confirm: true, name: 'stage/renamed', color: '112233', description: 'new', exclusive: true, archived: true, ...extra });
  const writes = () => calls.filter(c => c.path.startsWith('/api/') && !['GET', 'HEAD'].includes(c.method));
  return { app, repo, state, calls, headers, send, get, preview, apply, input, writes, fetcher };
}

test('advanced label gate is strict default-off and depends on base labels only', async t => {
  const f = await fixture(t, { WEB_ISSUE_LABELS_ENABLED: 'true' }); assert.equal((await f.send('GET', '/labels/1/management')).statusCode, 503); assert.equal(f.writes().length, 0);
  await assert.rejects(createApp({ env: { MODE: 'demo', WEB_ISSUE_ADVANCED_LABELS_ENABLED: 'true' }, staticRoot: false }), /WEB_ISSUE_LABELS_ENABLED/);
  await assert.rejects(createApp({ env: { MODE: 'demo', WEB_ISSUE_ADVANCED_LABELS_ENABLED: 'yes' }, staticRoot: false }), /WEB_ISSUE_ADVANCED_LABELS_ENABLED/);
});
test('full definitions create edit archive unarchive and delete use explicit flags and preserve old routes', async t => {
  const f = await fixture(t), before = await f.get();
  const edited = await f.send('PATCH', '/labels/1/management', f.input(before.revision)); assert.equal(edited.statusCode, 200, edited.body); assert.equal(edited.json().label.archived, true); assert.equal(edited.headers['cache-control'], 'no-store, private');
  assert.deepEqual(f.writes()[0].body, { name: 'stage/renamed', color: '112233', description: 'new', exclusive: true, is_archived: true });
  const updated = await f.send('PATCH', '/labels/1/management', f.input(edited.json().revision, { archived: false, exclusive: false, name: 'a::b' })); assert.equal(updated.statusCode, 200, updated.body);
  const created = await f.send('POST', '/labels/management', { name: 'scope/value', color: 'AABBCC', description: '', exclusive: true, archived: true, confirm: true, nonAtomic: true }); assert.equal(created.statusCode, 201, created.body); assert.equal(created.json().label.archived, true);
  assert.equal((await f.send('GET', '/labels/100')).statusCode, 422);
  const deleted = await f.send('POST', '/labels/1/management/delete', { expectedRevision: updated.json().revision, confirm: true, nonAtomic: true, confirmDetach: true }); assert.equal(deleted.statusCode, 200, deleted.body); assert.deepEqual(f.state.ids, [3]);
});
test('exclusive add preview discloses replacement and native single-item add preserves unrelated bindings', async t => {
  const f = await fixture(t), p = await f.preview(); assert.deepEqual(p.removedLabelIds, [1]); assert.deepEqual(p.resultingLabelIds, [2, 3]); assert.equal(p.nonAtomic, true); assert.equal(f.writes().length, 0);
  const r = await f.apply(p); assert.equal(r.statusCode, 200, r.body); assert.deepEqual(r.json().labels.map((l: any) => l.id), [2, 3]); assert.deepEqual([...f.state.ids].sort(), [2, 3]); assert.equal(f.writes().length, 1); assert.deepEqual(f.writes()[0].body, { labels: [2] }); assert.equal(f.writes()[0].method, 'POST');
});
test('scope follows native last slash, exclusive flag and exact case, not colon pseudo scope', async t => {
  for (const [name, exclusive, removed] of [['stage/child/two', true, []], ['stage::two', true, []], ['stage/two', false, []], ['Stage/two', true, []], ['stage/', true, []], ['/two', true, []], ['stage/two', true, [1]]] as const) {
    const f = await fixture(t); Object.assign(f.state.labels[1], { name, exclusive }); assert.deepEqual((await f.preview()).removedLabelIds, removed);
  }
});
test('already-bound add is no-op even with historical exclusive conflicts; archived add rejects but removal works', async t => {
  const f = await fixture(t); f.state.ids = [1, 2, 3]; const p = await f.preview(2); assert.deepEqual(p.removedLabelIds, []); assert.equal((await f.apply(p)).statusCode, 200); assert.equal(f.writes().length, 0);
  f.state.labels[1].is_archived = true; assert.equal((await f.send('POST', '/issues/1/labels/preview', { labelId: 2, operation: 'add' })).statusCode, 422);
  const removed = await f.apply(await f.preview(2, 'remove')); assert.equal(removed.statusCode, 200, removed.body); assert.deepEqual(f.state.ids, [1, 3]); assert.equal(f.writes().length, 1); assert.equal(f.writes()[0].method, 'DELETE');
});
test('binding and definition revisions reject stale changes and actor replay before dispatch', async t => {
  const f = await fixture(t), p = await f.preview(), s = await f.get(); f.state.labels[1].name = 'other/two'; assert.equal((await f.apply(p)).statusCode, 409);
  f.state.labels[0].description = 'concurrent'; assert.equal((await f.send('PATCH', '/labels/1/management', f.input(s.revision))).statusCode, 409);
  const current = await f.preview(); f.state.actor = 2; assert.equal((await f.apply(current)).statusCode, 401); assert.equal(f.writes().length, 0);
});
test('last preflight catches actual access, unit and repo state changes without writes', async t => {
  for (const mutate of [(f: any) => { f.repo.permissions.push = false; }, (f: any) => { f.repo.has_issues = false; }, (f: any) => { f.repo.archived = true; }, (f: any) => { f.state.denied = true; }]) {
    const f = await fixture(t), p = await f.preview(); let reads = 0; f.state.hook = (path, method) => { if (method === 'GET' && path.endsWith('/labels/2') && ++reads === 2) mutate(f); };
    assert.notEqual((await f.apply(p)).statusCode, 200); assert.equal(f.writes().length, 0);
  }
});
test('post-dispatch applied write with lost response or revoked authorization stays unknown once', async t => {
  for (const kind of ['lost', 'denied', 'unit', 'mismatch']) {
    const f = await fixture(t), p = await f.preview(); f.state.afterWrite = () => { if (kind === 'lost') throw Error('applied response lost'); if (kind === 'denied') f.state.denied = true; if (kind === 'unit') f.repo.has_issues = false; if (kind === 'mismatch') f.state.ids.push(1); };
    const r = await f.apply(p); assert.equal(r.statusCode, 503, r.body); assert.equal(r.json().error.code, 'ADVANCED_LABEL_WRITE_UNCERTAIN'); assert.doesNotMatch(r.body, /PRIVATE|Private description/); assert.equal(f.writes().length, 1); assert.ok(f.state.ids.includes(2));
  }
});
test('definition write loss, rejected reply and missing-delete proof never retry or report success', async t => {
  for (const operation of ['create', 'edit', 'delete']) {
    const f = await fixture(t), before = await f.get(); f.state.afterWrite = () => { f.state.denied = true; };
    const r = await f.send(operation === 'edit' ? 'PATCH' : 'POST', operation === 'create' ? '/labels/management' : '/labels/1/management' + (operation === 'delete' ? '/delete' : ''), operation === 'delete' ? { expectedRevision: before.revision, confirm: true, nonAtomic: true, confirmDetach: true } : operation === 'create' ? { name: 'a/b', color: '112233', description: '', exclusive: true, archived: false, confirm: true, nonAtomic: true } : f.input(before.revision));
    assert.equal(r.statusCode, 503, r.body); assert.equal(r.json().error.code, 'ADVANCED_LABEL_WRITE_UNCERTAIN'); assert.equal(f.writes().length, 1);
  }
});
test('foreign definitions, PR alias, disabled or unverifiable units and read-only writer cannot access management', async t => {
  const f = await fixture(t); assert.equal((await f.send('GET', '/labels/99/management')).statusCode, 404);
  f.state.issue.pull_request = {} as any; assert.equal((await f.send('POST', '/issues/1/labels/preview', { labelId: 2, operation: 'add' })).statusCode, 404); f.state.issue.pull_request = null;
  f.repo.has_issues = false; assert.equal((await f.send('GET', '/labels/1/management')).statusCode, 422); delete f.repo.has_issues; assert.equal((await f.send('GET', '/labels/1/management')).statusCode, 502);
  f.repo.has_issues = true; f.repo.permissions.push = false; assert.equal((await f.send('GET', '/labels/1/management')).statusCode, 403); assert.equal(f.writes().length, 0);
});
test('strict bodies, UTF8 budgets, query, confirmation, CSRF and GET/HEAD body checks reject', async t => {
  const f = await fixture(t), before = await f.get(), input = f.input(before.revision);
  for (const extra of [{ confirm: false }, { nonAtomic: false }, { expectedRevision: 'x' }, { extra: 1 }, { exclusive: 'true' }, { archived: null }, { name: '\u0085bad' }, { name: '好'.repeat(17) }, { name: '\ud800' }, { description: 'x'.repeat(201) }, { color: '#aabbcc' }]) assert.equal((await f.send('PATCH', '/labels/1/management', { ...input, ...extra })).statusCode, 400, JSON.stringify(extra));
  const deletion = { expectedRevision: before.revision, nonAtomic: true, confirm: true }; assert.equal((await f.send('POST', '/labels/1/management/delete', deletion)).statusCode, 400);
  for (const method of ['GET', 'HEAD'] as const) assert.equal((await f.send(method, '/labels/1/management', {})).statusCode, 400);
  assert.equal((await f.send('GET', '/labels/1/management?extra=1')).statusCode, 400); assert.equal((await f.send('PATCH', '/labels/1/management', input, { ...f.headers, 'x-csrf-token': '' })).statusCode, 403); assert.equal(f.writes().length, 0);
});
test('binding capacity counts final replacement rather than transient size and rejects overflow without truncation', async t => {
  const f = await fixture(t); for (let id = 4; id <= 202; id++) f.state.labels.push(label(id, 'plain-' + id, { exclusive: false })); f.state.ids = [1, ...Array.from({ length: 199 }, (_, i) => i + 4)];
  assert.equal((await f.apply(await f.preview(2))).statusCode, 200); assert.equal(f.state.ids.length, 200);
  assert.equal((await f.send('POST', '/issues/1/labels/preview', { labelId: 3, operation: 'add' })).statusCode, 413);
  f.state.ids.push(3); assert.equal((await f.send('POST', '/issues/1/labels/preview', { labelId: 2, operation: 'remove' })).statusCode, 413);
});
test('repository rename or visibility changes invalidate previously confirmed revisions', async t => {
  const f = await fixture(t), definition = await f.get(), p = await f.preview(); f.repo.name = 'renamed';
  assert.equal((await f.apply(p)).statusCode, 409); assert.equal((await f.send('PATCH', '/labels/1/management', f.input(definition.revision))).statusCode, 409);
  const current = await f.preview(); f.repo.private = false; assert.equal((await f.apply(current)).statusCode, 409); assert.equal(f.writes().length, 0);
});
test('delete proof distinguishes actual404 from hidden403 and rejects unexpected dispatch status', async t => {
  for (const kind of ['hidden403', 'wrong-status', 'still-present']) {
    const f = await fixture(t), before = await f.get();
    f.state.afterWrite = () => { f.state.hook = (path, method) => { if (method === 'GET' && path.endsWith('/labels/1')) return kind === 'still-present' ? Response.json(label(1)) : new Response(null, { status: 403 }); }; };
    if (kind === 'wrong-status') f.state.hook = (path, method) => { if (method === 'DELETE' && path.endsWith('/labels/1')) return Response.json({ unexpected: true }, { status: 200 }); };
    const r = await f.send('POST', '/labels/1/management/delete', { expectedRevision: before.revision, nonAtomic: true, confirm: true, confirmDetach: true }); assert.equal(r.statusCode, 503, r.body); assert.equal(f.writes().length, 1);
  }
});
test('fixed dispatched identity and refreshed token or exact grant changes fail closed, scope order does not', async t => {
  for (const kind of ['fixed-token', 'fresh-token', 'fixed-grant', 'fresh-grant', 'unsupported', 'order']) {
    const f = await fixture(t), identity = { user: { id: 1, login: 'writer', name: 'Writer' }, accessToken: 'fixed', oauthScopes: OAUTH_SCOPE_STRING.split(' ') }, refreshed = structuredClone(identity), adapter = new GiteaAdapter({ giteaUrl: 'http://127.0.0.1:3980', clientId: '', clientSecret: '', portalOrigin: origin }, f.fetcher); let access = 0;
    const c = await openAdvancedLabelContext(adapter, 10, async () => ({ identity: ++access === 1 ? identity : refreshed, repo: await adapter.repo(identity, 10) }), () => {});
    f.state.hook = p => { if (p.endsWith('/labels/1')) { const obj = kind.startsWith('fixed') ? identity : refreshed; if (kind.endsWith('token')) obj.accessToken = 'changed'; else if (kind.endsWith('grant')) obj.oauthScopes = [...identity.oauthScopes, 'read:notification']; else if (kind === 'unsupported') obj.oauthScopes = ['admin']; else obj.oauthScopes = [...obj.oauthScopes].reverse(); } };
    if (kind === 'order') assert.equal((await advancedLabelSnapshot(c, 1)).label.id, 1); else await assert.rejects(advancedLabelSnapshot(c, 1), (e: any) => e.status === (kind === 'unsupported' ? 403 : 401));
  }
});
test('audit fails after one applied write without success; successful audit never records content or credentials', async t => {
  for (const fail of [false, true]) {
    const f = await fixture(t), identity = { user: { id: 1, login: 'writer', name: 'Writer' }, accessToken: 'secret-fixed-token', oauthScopes: OAUTH_SCOPE_STRING.split(' ') }, adapter = new GiteaAdapter({ giteaUrl: 'http://127.0.0.1:3980', clientId: '', clientSecret: '', portalOrigin: origin }, f.fetcher), events: unknown[][] = [];
    const c = await openAdvancedLabelContext(adapter, 10, async () => ({ identity: structuredClone(identity), repo: await adapter.repo(identity, 10) }), (...args) => { events.push(args); if (fail) throw Error('audit storage unavailable'); }), before = await advancedLabelSnapshot(c, 1);
    if (fail) await assert.rejects(mutateAdvancedLabel(c, 1, f.input(before.revision), false), (e: any) => e.code === 'ADVANCED_LABEL_WRITE_UNCERTAIN'); else await mutateAdvancedLabel(c, 1, f.input(before.revision), false);
    assert.equal(events.length, 1); assert.doesNotMatch(JSON.stringify(events), /secret-fixed-token|Private description|stage\/renamed/); assert.equal(f.writes().length, 1); assert.equal(f.state.labels[0].name, 'stage/renamed');
  }
});
test('invalid native UTF8, duplicate label IDs and malformed flags fail closed before writes', async t => {
  for (const kind of ['utf8', 'duplicate', 'flags']) {
    const f = await fixture(t); f.state.hook = (path, method) => {
      if (method !== 'GET') return;
      if (kind === 'utf8' && path.endsWith('/labels/2')) return new Response(Buffer.from([0x7b, 0xff, 0x7d]), { headers: { 'Content-Type': 'application/json' } });
      if (kind === 'duplicate' && path.endsWith('/issues/1/labels')) return Response.json([label(1), label(1)]);
      if (kind === 'flags' && path.endsWith('/labels/2')) return Response.json(label(2, 'stage/two', { exclusive: undefined }));
    };
    const r = await f.send('POST', '/issues/1/labels/preview', { labelId: 2, operation: 'add' }); assert.equal(r.statusCode, 502); assert.equal(f.writes().length, 0);
  }
});

// Organization labels are usable in repository Issues even for nonmember collaborators.
test('shared organization label binding uses repository catalog provenance without widening definition management', async t => {
  const f = await fixture(t); f.repo.owner.type = 'Organization';
  const shared = label(90, 'stage/shared'); f.state.labels.push(shared);
  f.state.hook = (path, method, query) => {
    if (path.endsWith('/labels/90')) return new Response(null, { status: 404 });
    if (path.endsWith('/labels/catalog')) return Response.json({ repository_id: 10, owner_id: 1, owner_type: 'Organization', labels: query.includes('page=1&') ? [{ label: shared, repository_id: 0, organization_id: 1 }] : [] }, { headers: { 'X-Gitea-Label-Catalog': 'repo-owner-v1', 'X-Total-Count': '1' } });
  };
  const p = await f.preview(90); assert.deepEqual(p.removedLabelIds, [1]);
  const r = await f.apply(p); assert.equal(r.statusCode, 200, r.body); assert.deepEqual(r.json().labels.map((l: any) => l.id), [3, 90]);
  f.state.ids = [3]; shared.description = ' Multiline\r\ndescription\t '; const n = f.writes().length, multiline = await f.preview(90); assert.equal(multiline.label.description, shared.description); assert.equal(f.writes().length, n);
  assert.equal((await f.apply(multiline)).statusCode, 200); assert.equal(shared.description, ' Multiline\r\ndescription\t ');
  const before = f.writes().length; assert.equal((await f.send('GET', '/labels/90/management')).statusCode, 404); assert.equal(f.writes().length, before);
  assert.ok(!f.calls.some(c => c.path.startsWith('/api/v1/orgs/')));
});

test('advanced definition create and full edit preserve multiline description bytes and boundary whitespace', async t => {
  const f = await fixture(t), description = ' \r\n多行\t<script>text only</script>\n ';
  const v = { name: ' stage/new ', color: 'AABBCC', description, exclusive: true, archived: false, confirm: true, nonAtomic: true };
  const created = await f.send('POST', '/labels/management', v); assert.equal(created.statusCode, 201, created.body); assert.equal(created.json().label.name, 'stage/new'); assert.equal(created.json().label.description, description);
  const edited = await f.send('PATCH', '/labels/100/management', { ...v, description: '\tSecond\rline\n ', archived: true, expectedRevision: created.json().revision }); assert.equal(edited.statusCode, 200, edited.body); assert.equal(edited.json().label.description, '\tSecond\rline\n '); assert.equal(edited.json().label.archived, true);
  assert.equal(f.writes().length, 2); assert.equal(f.writes()[0].body.description, description); assert.equal(f.writes()[1].body.description, '\tSecond\rline\n ');
});

test('advanced binding preserves multiline descriptions on current and target labels for add and remove', async t => {
  const f = await fixture(t); f.state.labels[0].description = 'Current\r\nline'; f.state.labels[1].description = ' Target\tline\n '; f.state.labels[2].description = 'Unrelated\rline';
  const p = await f.preview(2); assert.deepEqual(p.removedLabelIds, [1]); assert.equal(p.labels[0].description, 'Current\r\nline'); assert.equal(p.label.description, ' Target\tline\n ');
  const added = await f.apply(p); assert.equal(added.statusCode, 200, added.body); assert.equal(added.json().labels.find((l: any) => l.id === 2).description, p.label.description);
  const removed = await f.apply(await f.preview(2, 'remove')); assert.equal(removed.statusCode, 200, removed.body); assert.equal(removed.json().labels[0].description, 'Unrelated\rline'); assert.equal(f.writes().length, 2);
});

test('multiline support does not allow malformed Unicode or other C0 C1 controls in definitions or native labels', async t => {
  for (const bad of ['\0', '\b', '\v', '\f', '\u000e', '\u001f', '\u007f', '\u0085', '\u009f', '\ud800']) {
    const f = await fixture(t), snapshot = await f.get();
    assert.equal((await f.send('PATCH', '/labels/1/management', { ...f.input(snapshot.revision), description: 'bad' + bad })).statusCode, 400);
    f.state.labels[1].description = 'native' + bad; assert.equal((await f.send('POST', '/issues/1/labels/preview', { labelId: 2, operation: 'add' })).statusCode, 502); assert.equal(f.writes().length, 0);
  }
  const f = await fixture(t), snapshot = await f.get(); for (const name of ['bad\nname', 'bad\rname', 'bad\tname']) assert.equal((await f.send('PATCH', '/labels/1/management', { ...f.input(snapshot.revision), name })).statusCode, 400);
});

test('exact multiline description changes invalidate confirmation and applied changes still become unknown once', async t => {
  const f = await fixture(t); f.state.labels[1].description = 'One\nTwo'; const p = await f.preview(2); f.state.labels[1].description = 'One\r\nTwo'; assert.equal((await f.apply(p)).statusCode, 409); assert.equal(f.writes().length, 0);
  const latest = await f.preview(2); f.state.afterWrite = () => { f.state.labels[1].description = 'Changed\nafter native200'; };
  const result = await f.apply(latest); assert.equal(result.statusCode, 503, result.body); assert.equal(result.json().error.code, 'ADVANCED_LABEL_WRITE_UNCERTAIN'); assert.equal(f.writes().length, 1); assert.ok(f.state.ids.includes(2));
});
