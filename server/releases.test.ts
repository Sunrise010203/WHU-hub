import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from './app';
import { GiteaAdapter, OAUTH_SCOPE_STRING } from './gitea';
import { ReleaseContext, releaseFlag, validateReleaseDraft } from './releases';
import { releaseObservation } from '../shared/management';

const origin = 'http://127.0.0.1:4180', root = '/api/portal/v1/repos/10', sha = 'a'.repeat(40), tagSha = 'b'.repeat(40);
const input = () => ({ tagName: 'v1/设计', tagObjectSha: sha, commitSha: sha, name: 'Release 1', body: '说明\n\tfixture\n', prerelease: false });
const native = (id = 1, draft = false): any => ({ id, name: 'Release 1', body: 'PRIVATE-RELEASE-BODY', draft, prerelease: false, tag_name: 'v1/设计', author: { id: 2, login: 'writer', full_name: 'Writer', avatar_url: 'PRIVATE-URL' }, assets: [{ browser_download_url: 'PRIVATE-ASSET' }], html_url: 'PRIVATE-URL' });
async function fixture(t: { after(fn: () => Promise<void>): void }, flag?: string, extraEnv: NodeJS.ProcessEnv = {}) {
  const repo: any = { id: 10, owner: { id: 1, login: 'owner' }, name: 'target', private: true, archived: false, has_releases: true, empty: false, permissions: { pull: true, push: true, admin: false } };
  const state = { denied: false, actor: { id: 2, login: 'writer', full_name: 'Writer' }, rows: [native()], objectSha: sha, commitSha: sha, tagMissing: false,
    hook: undefined as undefined | ((p: string, m: string, url: URL) => Response | undefined | Promise<Response | undefined>) };
  const calls: Array<{ path: string; method: string; body: unknown; search: string }> = [];
  const fetcher: typeof fetch = async (url, init) => {
    const u = new URL(String(url)), p = u.pathname, m = init?.method || 'GET'; calls.push({ path: p, method: m, body: init?.body, search: u.search });
    const override = await state.hook?.(p, m, u); if (override) return override;
    if (p === '/login/oauth/access_token') return Response.json({ access_token: 'fake-release-token', expires_in: 3600, token_type: 'bearer', scope: OAUTH_SCOPE_STRING });
    if (p === '/api/v1/user') return Response.json(state.actor);
    if (state.denied) return new Response(null, { status: 404 });
    if (p === '/api/v1/repositories/10') return Response.json(repo);
    if (p.startsWith('/api/v1/repos/owner/target/tags/')) return state.tagMissing ? new Response(null, { status: 404 }) : Response.json({ name: decodeURIComponent(p.split('/tags/')[1]), id: state.objectSha, commit: { sha: state.commitSha } });
    if (p.includes('/git/tags/')) return Response.json({ sha: state.objectSha, object: { type: 'commit', sha: state.commitSha } });
    if (p.includes('/git/commits/')) return Response.json({ sha: state.commitSha });
    if (p === '/api/v1/repos/owner/target/releases') {
      if (m === 'GET') return Response.json(state.rows.filter(r => r.draft === (u.searchParams.get('draft') === 'true')));
      const body = JSON.parse(String(init?.body)), row = { ...native(100, true), name: body.name, body: body.body, tag_name: body.tag_name, prerelease: body.prerelease };
      state.rows.push(row); return Response.json(row, { status: 201 });
    }
    const row = state.rows.find(r => p === `/api/v1/repos/owner/target/releases/${r.id}`); if (row) return Response.json(row);
    return new Response(null, { status: 404 });
  };
  const config = { MODE: 'gitea', NODE_ENV: 'test', PORTAL_ORIGIN: origin, GITEA_URL: 'http://127.0.0.1:3980', GITEA_CLIENT_ID: 'fake', GITEA_CLIENT_SECRET: 'fake', WEB_RELEASES_ENABLED: flag ?? 'true' };
  const app = await createApp({ env: { ...config, ...extraEnv }, fetch: fetcher, staticRoot: false }); t.after(() => app.close());
  const cookieOf = (r: any) => String(r.headers['set-cookie']).split(';')[0];
  const start = await app.inject('/auth/login'), oauthState = new URL(String(start.headers.location)).searchParams.get('state');
  const logged = await app.inject({ url: '/auth/callback?code=fake&state=' + oauthState, headers: { cookie: cookieOf(start) } }); assert.equal(logged.statusCode, 302);
  const cookie = cookieOf(logged), me = await app.inject({ url: '/api/portal/v1/me', headers: { cookie } });
  const headers = { cookie, origin, 'x-csrf-token': me.json().csrfToken };
  const send = (method: any, suffix = '', payload?: any) => app.inject({ method, url: root + '/releases' + suffix, headers, ...(payload === undefined ? {} : { payload }) });
  const writes = () => calls.filter(c => c.path.startsWith('/api/v1/repos/') && c.method !== 'GET');
  return { app, repo, state, calls, headers, send, writes, fetcher };
}

test('Release flag defaults false and rejects all nonliteral values', () => {
  assert.equal(releaseFlag({}), false); assert.equal(releaseFlag({ WEB_RELEASES_ENABLED: 'false' }), false); assert.equal(releaseFlag({ WEB_RELEASES_ENABLED: 'true' }), true);
  for (const value of ['', 'TRUE', '1', 'yes']) assert.throws(() => releaseFlag({ WEB_RELEASES_ENABLED: value }));
});

const asset = () => ({ id: 8, name: 'fixture.txt', size: 7, uuid: 'fixture-uuid', created_at: '2026-11-11T00:00:00Z', browser_download_url: 'PRIVATE-ASSET-URL' });
const manage = (revision: string) => ({ expectedRevision: revision, confirm: true, nonAtomic: true });
const edit = (revision: string) => ({ ...manage(revision), name: ' Updated ', body: 'New\n\tbody', prerelease: true });
async function management(t: Parameters<typeof fixture>[0]) {
  const f = await fixture(t, 'true', { WEB_RELEASE_MANAGE_ENABLED: 'true' }); f.state.rows = [{ ...native(), assets: [asset()] }];
  f.state.hook = (p, m) => {
    if (p.endsWith('/releases/1') && m === 'PATCH') { Object.assign(f.state.rows[0], JSON.parse(String(f.calls.at(-1)!.body))); return Response.json(f.state.rows[0]); }
    if (p.endsWith('/releases/1') && m === 'DELETE') { f.state.rows = []; return new Response(null, { status: 204 }); }
  };
  const snapshot = async () => { const r = await f.send('GET', '/1/management'); assert.equal(r.statusCode, 200); return r.json(); };
  return { ...f, snapshot };
}
test('Release management defaults off independently; dependency and literal flags are startup validated', async t => {
  const f = await fixture(t); assert.equal((await f.send('GET', '/1/management')).statusCode, 503);
  for (const method of ['PATCH', 'POST']) assert.equal((await f.send(method, method === 'PATCH' ? '/1' : '/1/delete', edit('x'))).statusCode, 503);
  assert.equal(f.writes().length, 0);
  await assert.rejects(fixture(t, 'false', { WEB_RELEASE_MANAGE_ENABLED: 'true' }), /requires WEB_RELEASES_ENABLED/);
  await assert.rejects(fixture(t, 'true', { WEB_RELEASE_MANAGE_ENABLED: 'yes' }), /must be true or false/);
});
test('management snapshot binds Release/tag/assets without exposing asset URLs; writer edits only three fields', async t => {
  const f = await management(t), before = await f.snapshot(); assert.match(before.revision, /^[a-f0-9]{64}$/); assert.equal(before.assetCount, 1); assert.equal(before.nonAtomic, true); assert.equal(before.deletionRemovesAssets, true); assert.ok(!JSON.stringify(before).includes('PRIVATE-ASSET'));
  for (const draft of [false, true]) {
    f.state.rows[0].draft = draft; const current = await f.snapshot(), r = await f.send('PATCH', '/1', edit(current.revision)); assert.equal(r.statusCode, 200); assert.equal(r.json().release.name, 'Updated'); assert.equal(r.json().release.draft, draft); assert.equal(r.json().release.author.id, 2); assert.equal(r.json().assetCount, 1);
  }
  assert.deepEqual(f.writes().map(c => [c.method, JSON.parse(String(c.body))]), Array(2).fill(['PATCH', { name: 'Updated', body: 'New\n\tbody', prerelease: true }]));
});
test('management rejects unknown/unsafe/omitted fields, stale revision and missing explicit confirmations before dispatch', async t => {
  const f = await management(t), s = await f.snapshot();
  const bad: any[] = [null, [], {}, { ...edit(s.revision), confirm: false }, { ...edit(s.revision), nonAtomic: false }];
  for (const key of Object.keys(edit(s.revision))) { const v: any = edit(s.revision); delete v[key]; bad.push(v); }
  for (const [key, values] of Object.entries({ draft: [false], tag_name: ['other'], author: [{}], force: [true], name: ['', ' ', '\ud800', '\nx', '界'.repeat(86)], body: ['\0', '\ud800', 'x'.repeat(32769)], prerelease: ['true'], expectedRevision: ['x', 1] })) for (const value of values) bad.push({ ...edit(s.revision), [key]: value });
  for (const value of bad) assert.equal((await f.send('PATCH', '/1', value)).statusCode, 400);
  assert.equal((await f.send('PATCH', '/1', edit('a'.repeat(64)))).statusCode, 409);
  for (const v of [{ ...manage(s.revision) }, { ...manage(s.revision), confirmDeleteAssets: false }, { ...manage(s.revision), confirmDeleteAssets: true, deleteTag: true }]) assert.equal((await f.send('POST', '/1/delete', v)).statusCode, 400);
  assert.equal(f.writes().length, 0);
});
test('management refuses changed assets, exact tag object, permissions, actor, archive and disabled unit', async t => {
  const f = await management(t), s = await f.snapshot();
  f.state.rows[0].assets.push({ ...asset(), id: 9 }); assert.equal((await f.send('PATCH', '/1', edit(s.revision))).statusCode, 409); f.state.rows[0].assets.pop();
  f.state.objectSha = tagSha; assert.equal((await f.send('PATCH', '/1', edit(s.revision))).statusCode, 409); f.state.objectSha = sha;
  f.repo.permissions.push = false; assert.equal((await f.send('PATCH', '/1', edit(s.revision))).statusCode, 403); assert.equal((await f.send('GET', '/1/management')).statusCode, 403); f.repo.permissions.push = true;
  f.repo.archived = true; assert.equal((await f.send('PATCH', '/1', edit(s.revision))).statusCode, 409); f.repo.archived = false;
  f.repo.has_releases = false; assert.equal((await f.send('PATCH', '/1', edit(s.revision))).statusCode, 422); f.repo.has_releases = true;
  f.state.denied = true; assert.equal((await f.send('POST', '/1/delete', { ...manage(s.revision), confirmDeleteAssets: true })).statusCode, 404); assert.equal(f.writes().length, 0);
});
test('management second precheck catches concurrent asset edits and identity changes without a write', async t => {
  const f = await management(t), s = await f.snapshot(); let n = 0;
  f.state.hook = (p, m) => { if (p.endsWith('/releases/1') && m === 'GET' && ++n === 2) f.state.rows[0].assets[0].name = 'Changed'; };
  assert.equal((await f.send('PATCH', '/1', edit(s.revision))).statusCode, 409); assert.equal(f.writes().length, 0);
  const latest = await f.snapshot(); n = 0; f.state.hook = (p, m) => { if (p.endsWith('/releases/1') && m === 'GET' && ++n === 2) f.state.actor = { id: 3, login: 'other', full_name: 'Other' }; };
  assert.equal((await f.send('PATCH', '/1', edit(latest.revision))).statusCode, 401); assert.equal(f.writes().length, 0);
});
test('management delete confirms Release absence and exact tag preservation, never sends ref or asset requests', async t => {
  const f = await management(t), s = await f.snapshot(), r = await f.send('POST', '/1/delete', { ...manage(s.revision), confirmDeleteAssets: true }); assert.equal(r.statusCode, 200); assert.deepEqual(r.json(), { deleted: true, releaseId: 1, nonAtomic: true, assetsDeleted: true });
  assert.deepEqual(f.writes().map(c => [c.path, c.method, c.body]), [['/api/v1/repos/owner/target/releases/1', 'DELETE', undefined]]); assert.equal((await f.send('GET', '/1')).statusCode, 404);
});
test('management post-dispatch network/status/readback/auth/tag failures remain uncertain with single dispatch', async t => {
  for (const mode of ['network', '403', '404', '429', '500', 'bad-response', 'stored-body', 'stored-draft', 'asset', 'revoked', 'tag']) {
    const f = await management(t), s = await f.snapshot();
    f.state.hook = (p, m) => {
      if (p.endsWith('/releases/1') && m === 'PATCH') {
        if (mode === 'network') throw Error('lost response');
        if (/^\d+$/.test(mode)) return new Response(null, { status: Number(mode) });
        const v = { ...f.state.rows[0], name: 'Updated', body: 'New\n\tbody', prerelease: true }; f.state.rows[0] = structuredClone(v);
        if (mode === 'stored-body') f.state.rows[0].body = 'unexpected'; if (mode === 'stored-draft') f.state.rows[0].draft = true;
        if (mode === 'asset') f.state.rows[0].assets = []; if (mode === 'revoked') f.state.denied = true; if (mode === 'tag') f.state.tagMissing = true;
        return Response.json(mode === 'bad-response' ? {} : v);
      }
    };
    const r = await f.send('PATCH', '/1', edit(s.revision)); assert.equal(r.statusCode, 503, mode); assert.equal(r.json().error.code, 'RELEASE_MANAGE_UNCERTAIN', mode); assert.equal(f.writes().length, 1, mode);
  }
});
test('delete does not treat authorization loss as proof of absence or retry on uncertain result', async t => {
  for (const mode of ['revoked', 'tag', 'not-deleted', 'wrong-status', 'row-forbidden']) {
    const f = await management(t), s = await f.snapshot(); let dispatched = false; f.state.hook = (p, m) => { if (p.endsWith('/releases/1') && m === 'GET' && dispatched && mode === 'row-forbidden') return new Response(null, { status: 403 }); if (p.endsWith('/releases/1') && m === 'DELETE') { dispatched = true; if (mode === 'revoked') f.state.denied = true; else if (mode !== 'not-deleted') f.state.rows = []; if (mode === 'tag') f.state.tagMissing = true; return new Response(null, { status: mode === 'wrong-status' ? 200 : 204 }); } };
    const r = await f.send('POST', '/1/delete', { ...manage(s.revision), confirmDeleteAssets: true }); assert.equal(r.statusCode, 503, mode); assert.equal(r.json().error.code, 'RELEASE_MANAGE_UNCERTAIN'); assert.equal(f.writes().length, 1);
  }
});
test('management guards CSRF, unexpected query, no-session reads, body-bearing GET and foreign IDs', async t => {
  const f = await management(t), s = await f.snapshot();
  const csrf = await f.app.inject({ method: 'PATCH', url: root + '/releases/1', headers: { cookie: f.headers.cookie, origin }, payload: edit(s.revision) }); assert.equal(csrf.statusCode, 403);
  assert.equal((await f.app.inject(root + '/releases/1/management')).statusCode, 401);
  assert.equal((await f.send('GET', '/1/management?extra=1')).statusCode, 400);
  assert.equal((await f.send('GET', '/1/management', { body: 'forbidden' })).statusCode, 400);
  assert.equal((await f.send('PATCH', '/999', edit(s.revision))).statusCode, 404); assert.equal(f.writes().length, 0);
});
test('management rejects malformed or duplicate asset metadata instead of omitting it from the revision', async t => {
  const f = await management(t);
  for (const values of [undefined, null, {}, [asset(), asset()], [{ ...asset(), id: 0 }], [{ ...asset(), size: -1 }], [{ ...asset(), name: '\ud800' }], [{ ...asset(), uuid: null }], [{ ...asset(), created_at: 'bad' }], Array(1001).fill(asset())]) {
    f.state.rows[0].assets = values; assert.equal((await f.send('GET', '/1/management')).statusCode, 502);
    assert.equal((await f.send('POST', '/1/delete', { ...manage('a'.repeat(64)), confirmDeleteAssets: true })).statusCode, 502);
  }
  assert.equal(f.writes().length, 0);
});
test('management maintenance and request budgets prevent dispatch; audit stays ID-only and audit failure is uncertain', async t => {
  const maintenance = await fixture(t, 'true', { WEB_RELEASE_MANAGE_ENABLED: 'true', MAINTENANCE_MODE: 'true' });
  for (const [m, suffix] of [['PATCH', '/1'], ['POST', '/1/delete']]) assert.equal((await maintenance.send(m, suffix, {})).statusCode, 503); assert.equal(maintenance.writes().length, 0);
  const f = await management(t), s = await f.snapshot(); assert.equal((await f.send('PATCH', '/1', { ...edit(s.revision), body: 'x'.repeat(65536) })).statusCode, 413); assert.equal(f.writes().length, 0);
  for (const fail of [false, true]) {
    f.state.rows = [{ ...native(), assets: [asset()] }];
    const adapter = new GiteaAdapter({ giteaUrl: 'http://127.0.0.1:3980', clientId: '', clientSecret: '', portalOrigin: origin }, f.fetcher), events: unknown[][] = [], identity: any = { user: { id: 2, login: 'writer', name: 'Writer' }, accessToken: 'fake-release-token' };
    const c = await ReleaseContext.open(adapter, 10, async () => ({ identity, repo: await adapter.repo(identity, 10) }), (...event: unknown[]) => { events.push(event); if (fail) throw Error('PRIVATE-AUDIT'); });
    const current = await c.managementSnapshot(1);
    if (fail) await assert.rejects(c.manage(1, edit(current.revision), false), (e: any) => e.code === 'RELEASE_MANAGE_UNCERTAIN'); else assert.equal((await c.manage(1, edit(current.revision), false) as any).release.name, 'Updated');
    assert.equal(events.length, 1); assert.ok(!JSON.stringify(events).includes('New\\n')); assert.ok(!JSON.stringify(events).includes('fake-release-token')); assert.ok(!JSON.stringify(events).includes('PRIVATE-ASSET'));
  }
});

test('publication is separately default-off and requires CSRF and explicit confirmation', async t => {
  const f = await fixture(t); const draft = { ...native(1, true), body: 'Draft' }; f.state.rows = [draft];
  assert.equal((await f.send('POST', '/1/publish', { expected: 'snapshot', confirm: true })).statusCode, 503);
  assert.equal(f.writes().length, 0);
});
test('publish only PATCHes draft=false after exact snapshot, tag and write revalidation', async t => {
  const f = await fixture(t, 'true', { WEB_RELEASE_PUBLISH_ENABLED: 'true' }); f.state.rows = [{ ...native(1, true), body: 'Draft' }];
  const before = (await f.send('GET', '/1')).json();
  assert.equal((await f.send('POST', '/1/publish', { expected: releaseObservation(before), confirm: false })).statusCode, 400);
  assert.equal((await f.send('POST', '/1/publish', { expected: 'stale', confirm: true })).statusCode, 409);
  assert.equal(f.writes().length, 0);
  f.state.hook = (p, m) => { if (p.endsWith('/releases/1') && m === 'PATCH') { f.state.rows[0].draft = false; return Response.json(f.state.rows[0]); } };
  const response = await f.send('POST', '/1/publish', { expected: releaseObservation(before), confirm: true }); assert.equal(response.statusCode, 200); assert.equal(response.json().draft, false);
  assert.deepEqual(f.writes().map(w => [w.method, JSON.parse(String(w.body))]), [['PATCH', { draft: false }]]);
  assert.equal((await f.send('POST', '/1/publish', { expected: releaseObservation(before), confirm: true })).statusCode, 409); assert.equal(f.writes().length, 1);
});
test('archived, read-only and changed tags never dispatch a publication', async t => {
  const f = await fixture(t, 'true', { WEB_RELEASE_PUBLISH_ENABLED: 'true' }); f.state.rows = [native(1, true)]; const before = (await f.send('GET', '/1')).json(), value = { expected: releaseObservation(before), confirm: true };
  f.repo.archived = true; assert.equal((await f.send('POST', '/1/publish', value)).statusCode, 409);
  f.repo.archived = false; f.repo.permissions.push = false; assert.equal((await f.send('POST', '/1/publish', value)).statusCode, 403);
  f.repo.permissions.push = true; f.state.commitSha = 'c'.repeat(40); f.state.objectSha = f.state.commitSha; assert.equal((await f.send('POST', '/1/publish', value)).statusCode, 409); assert.equal(f.writes().length, 0);
});
test('publication network and changed readback outcomes are uncertain, with no automatic retry', async t => {
  const f = await fixture(t, 'true', { WEB_RELEASE_PUBLISH_ENABLED: 'true' }); f.state.rows = [native(1, true)]; const before = (await f.send('GET', '/1')).json();
  f.state.hook = (_p, m) => { if (m === 'PATCH') { f.state.rows[0].draft = false; f.state.rows[0].body = 'concurrent native edit'; return Response.json(f.state.rows[0]); } };
  const r = await f.send('POST', '/1/publish', { expected: releaseObservation(before), confirm: true }); assert.equal(r.statusCode, 409); assert.equal(r.json().error.code, 'RELEASE_PUBLISH_UNCERTAIN'); assert.equal(f.writes().length, 1);
});
test('draft validation trims name, preserves body and normalizes complete SHAs', () => {
  assert.deepEqual(validateReleaseDraft({ ...input(), name: ' Release 1 ', tagObjectSha: sha.toUpperCase() }), input());
  assert.equal(validateReleaseDraft({ ...input(), name: '界'.repeat(85) + 'x', body: 'x'.repeat(32768) }).body.length, 32768);
});
test('draft validation refuses omitted, unknown, unsafe and oversized input fields', () => {
  const bad: unknown[] = [null, [], {}, { ...input(), draft: false }, { ...input(), target_commitish: sha }, { ...input(), assets: [] }, { ...input(), force: true }, { ...input(), author: {} }];
  for (const key of Object.keys(input())) { const value: any = input(); delete value[key]; bad.push(value); }
  for (const [key, values] of Object.entries({ tagName: ['refs/tags/a', 'e\u0301', 'a..b', '../x', 'HEAD', 'con', 'a\ud800'], tagObjectSha: ['a', 1, null], commitSha: ['main', sha + 'a'], name: ['', ' ', '\ud800', 'bad\nname', '界'.repeat(86)], body: [null, '\ud800', '\0', '\x01', '\x7f', 'x'.repeat(32769)], prerelease: ['true', 0, null] }))
    for (const value of values) bad.push({ ...input(), [key]: value });
  for (const value of bad) assert.throws(() => validateReleaseDraft(value));
});
test('published list and detail expose only declared fields with exact tag observation', async t => {
  const f = await fixture(t); const list = await f.send('GET'); assert.equal(list.statusCode, 200); assert.equal(list.headers['cache-control'], 'no-store, private');
  const item = list.json().items[0]; assert.deepEqual(Object.keys(item).sort(), ['author', 'body', 'draft', 'id', 'name', 'prerelease', 'tag']);
  assert.deepEqual(item.tag, { name: 'v1/设计', objectSha: sha, commitSha: sha }); assert.deepEqual(item.author, { id: 2, login: 'writer', name: 'Writer' });
  assert.deepEqual(list.json(), { items: [item], page: 1, hasMore: false }); assert.deepEqual((await f.send('GET', '/1')).json(), item); assert.ok(!list.body.includes('PRIVATE-URL')); assert.ok(!list.body.includes('PRIVATE-ASSET'));
});
test('annotated tag object differs from commit, and branch namespace is never queried', async t => {
  const f = await fixture(t); f.state.objectSha = tagSha;
  assert.deepEqual((await f.send('GET', '/1')).json().tag, { name: 'v1/设计', objectSha: tagSha, commitSha: sha });
  assert.ok(f.calls.some(c => c.path.includes('/git/tags/'))); assert.ok(!f.calls.some(c => c.path.includes('/branches/')));
});
test('full pages use explicit native filters and conservative hasMore without a fake total', async t => {
  const f = await fixture(t); f.state.rows = Array.from({ length: 20 }, (_, i) => native(i + 1)); const r = await f.send('GET', '?view=published&page=2');
  assert.equal(r.statusCode, 200, r.body); assert.equal(r.json().page, 2); assert.equal(r.json().hasMore, true); assert.equal(r.json().total, undefined);
  assert.ok(f.calls.some(c => c.search === '?draft=false&page=2&limit=20'));
  f.state.rows = []; assert.deepEqual((await f.send('GET', '?page=3')).json(), { items: [], page: 3, hasMore: false });
});
test('draft reads require current write; read-only draft detail is hidden even if native leaks', async t => {
  const f = await fixture(t); f.state.rows.push(native(2, true));
  assert.equal((await f.send('GET', '?view=drafts')).json().items[0].id, 2); assert.equal((await f.send('GET', '/2')).statusCode, 200);
  f.repo.permissions.push = false; assert.equal((await f.send('GET')).statusCode, 200); assert.equal((await f.send('GET', '?view=drafts')).statusCode, 403);
  const r = await f.send('GET', '/2'); assert.equal(r.statusCode, 404); assert.ok(!r.body.includes('PRIVATE-RELEASE-BODY')); assert.equal((await f.send('POST', '', input())).statusCode, 403); assert.equal(f.writes().length, 0);
});
test('all routes reject anonymous requests, disabled modules and missing write CSRF', async t => {
  const f = await fixture(t, 'false'); for (const [method, suffix, payload] of [['GET', '', undefined], ['GET', '/1', undefined], ['POST', '', input()]] as const) {
    assert.equal((await f.send(method, suffix, payload)).statusCode, 503);
    // Existing global write CSRF guard runs before the handler's login guard.
    assert.equal((await f.app.inject({ method, url: root + '/releases' + suffix, ...(payload === undefined ? {} : { payload }) })).statusCode, method === 'POST' ? 403 : 401);
  }
  assert.equal((await f.app.inject({ method: 'POST', url: root + '/releases', headers: { cookie: f.headers.cookie, origin }, payload: input() })).statusCode, 403);
  assert.ok(!f.calls.some(c => c.path.startsWith('/api/v1/repos/')));
});
test('GET/HEAD reject bodies and transfer framing, allowing only Content-Length0', async t => {
  const f = await fixture(t); for (const path of ['', '/1']) for (const method of ['GET', 'HEAD'] as const) {
    for (const extra of [{ 'content-type': 'application/json' }, { 'content-type': 'text/plain' }, { 'transfer-encoding': 'chunked' }]) {
      const before = f.calls.length, r = await f.app.inject({ method, url: root + '/releases' + path, headers: { ...f.headers, ...extra }, payload: '{}' }); assert.equal(r.statusCode, 400, r.body);
      assert.ok(!f.calls.slice(before).some(c => c.path.startsWith('/api/v1/repos/') || c.path.startsWith('/api/v1/repositories/')));
    }
    assert.equal((await f.app.inject({ method, url: root + '/releases' + path, headers: { ...f.headers, 'content-length': '0' } })).statusCode, 200);
  }
});
test('query, ID and body contracts reject noncanonical or unknown inputs before native Release calls', async t => {
  const f = await fixture(t);
  for (const suffix of ['?view=all', '?view=drafts&view=published', '?page=01', '?page=0', '?page=10001', '?page=1&page=2', '?limit=20', '/01', '/0', '/9007199254740992', '/1?x=1']) assert.equal((await f.send('GET', suffix)).statusCode, 400);
  for (const suffix of ['?draft=true', '?page=1']) assert.equal((await f.send('POST', suffix, input())).statusCode, 400);
  for (const id of ['01', '0', '9007199254740992']) assert.equal((await f.app.inject({ url: `/api/portal/v1/repos/${id}/releases`, headers: f.headers })).statusCode, 400);
  assert.equal((await f.send('POST', '', { ...input(), url: 'https://private.invalid' })).statusCode, 400); assert.equal(f.writes().length, 0);
});
test('archived read works, but archived or missing archive flag never creates', async t => {
  const f = await fixture(t); f.repo.archived = true; assert.equal((await f.send('GET', '/1')).statusCode, 200); assert.equal((await f.send('POST', '', input())).statusCode, 409);
  delete f.repo.archived; assert.equal((await f.send('POST', '', input())).statusCode, 502); assert.equal(f.writes().length, 0);
});
test('disabled or unknown native Release unit fails closed for every route, without native calls', async t => {
  for (const value of [false, undefined]) { const f = await fixture(t); f.repo.has_releases = value;
    for (const [m, p, b] of [['GET', '', undefined], ['GET', '/1', undefined], ['POST', '', input()]] as const) assert.equal((await f.send(m, p, b)).statusCode, value === false ? 422 : 502);
    assert.ok(!f.calls.some(c => c.path.startsWith('/api/v1/repos/')));
  }
});
test('malformed lists, mixed views, duplicates, author and text budgets refuse the entire page', async t => {
  const corrupt = [null, {}, [native(), native()], [native(2, true)], Array.from({ length: 21 }, (_, i) => native(i + 1)), [{ ...native(), id: '1' }], [{ ...native(), draft: 'false' }], [{ ...native(), prerelease: null }], [{ ...native(), author: {} }], [{ ...native(), author: { id: 2, login: '../bad' } }], [{ ...native(), body: null }], [{ ...native(), body: '\ud800' }], [{ ...native(), name: 'n'.repeat(1025) }], [{ ...native(), body: 'x'.repeat(65537) }]];
  for (const raw of corrupt) { const f = await fixture(t); f.state.hook = p => p.endsWith('/releases') ? Response.json(raw) : undefined; const r = await f.send('GET'); assert.ok([413, 502].includes(r.statusCode), r.body); assert.equal(r.json().items, undefined); }
});
test('native response ID must match requested repo-scoped detail ID', async t => {
  const f = await fixture(t); f.state.hook = p => p.endsWith('/releases/1') ? Response.json(native(99)) : undefined; assert.equal((await f.send('GET', '/1')).statusCode, 502);
});
test('missing tags and unverifiable annotated objects are explicit errors, never partial lists', async t => {
  for (const mode of ['missing', 'tag-object', 'commit']) { const f = await fixture(t); if (mode === 'missing') f.state.tagMissing = true;
    else if (mode === 'tag-object') { f.state.objectSha = tagSha; f.state.hook = p => p.includes('/git/tags/') ? Response.json({ sha: tagSha, object: { type: 'tree', sha } }) : undefined; }
    else f.state.hook = p => p.includes('/git/commits/') ? Response.json({ sha: tagSha }) : undefined;
    assert.ok([409, 422].includes((await f.send('GET')).statusCode));
  }
});
test('final read rechecks catch revocation, owner/name/visibility and identity changes', async t => {
  for (const mode of ['revoke', 'owner', 'name', 'visibility', 'actor', 'role']) { const f = await fixture(t); f.state.rows = [native(1, true)];
    f.state.hook = p => { if (!p.includes('/git/commits/')) return; if (mode === 'revoke') f.state.denied = true; if (mode === 'owner') f.repo.owner.id = 9; if (mode === 'name') f.repo.name = 'renamed'; if (mode === 'visibility') f.repo.private = false; if (mode === 'actor') f.state.actor.login = 'changed'; if (mode === 'role') f.repo.permissions.push = false; };
    const r = await f.send('GET', '/1'); assert.ok(r.statusCode >= 400, r.body); assert.ok(!r.body.includes('PRIVATE-RELEASE-BODY'));
  }
});
test('draft POST forces draft:true, verifies readback and performs exactly one native mutation', async t => {
  const f = await fixture(t), r = await f.send('POST', '', input()); assert.equal(r.statusCode, 201, r.body); assert.equal(r.json().draft, true); assert.equal(f.writes().length, 1);
  assert.deepEqual(JSON.parse(String(f.writes()[0].body)), { tag_name: input().tagName, name: input().name, body: input().body, prerelease: false, draft: true });
  assert.equal((await f.send('GET', '/100')).statusCode, 200);
});
test('stale tag SHAs, absent tag and last-moment logout prevent any native POST', async t => {
  for (const mode of ['object', 'commit', 'missing', 'logout', 'archive']) { const f = await fixture(t); if (mode === 'object') f.state.objectSha = tagSha; if (mode === 'commit') f.state.commitSha = tagSha; if (mode === 'missing') f.state.tagMissing = true;
    if (mode === 'logout' || mode === 'archive') f.state.hook = async p => { if (p.includes('/git/commits/')) { if (mode === 'logout') await f.app.inject({ method: 'POST', url: '/auth/logout', headers: f.headers }); else f.repo.archived = true; } };
    const r = await f.send('POST', '', input()); assert.ok(r.statusCode >= 400, r.body); assert.equal(f.writes().length, 0);
  }
});
for (const mode of ['network', '500', '403', '404', '422', '429', 'redirect', 'bad-status', 'bad-response', 'wrong-author', 'published', 'tag-deleted', 'tag-moved', 'revoke', 'changed-body'] as const)
  test(`post-write ${mode} yields uncertainty and never retry/rollback`, async t => {
    const f = await fixture(t); f.state.hook = (p, m) => {
      if (p.endsWith('/releases') && m === 'POST') {
        if (mode === 'network') throw Error('PRIVATE-TOKEN-NETWORK');
        if (['500', '403', '404', '422', '429'].includes(mode)) return Response.json({ message: 'PRIVATE-UPSTREAM' }, { status: Number(mode) });
        if (mode === 'redirect') return new Response(null, { status: 302, headers: { location: 'https://private.invalid' } });
        if (mode === 'bad-status') return Response.json(native(100, true), { status: 202 }); if (mode === 'bad-response') return Response.json({}, { status: 201 });
        if (mode === 'wrong-author') return Response.json({ ...native(100, true), ...input(), tag_name: input().tagName, author: { id: 99, login: 'other' } }, { status: 201 });
        if (mode === 'published') return Response.json(native(100, false), { status: 201 });
        if (mode === 'tag-deleted') f.state.tagMissing = true; if (mode === 'tag-moved') f.state.commitSha = tagSha; if (mode === 'revoke') f.state.denied = true;
      }
      if (p.endsWith('/releases/100') && mode === 'changed-body') return Response.json({ ...native(100, true), body: 'concurrent' });
    };
    const r = await f.send('POST', '', input()); assert.equal(r.statusCode, 409, r.body); assert.equal(r.json().error.code, 'RELEASE_WRITE_UNCERTAIN'); assert.equal(f.writes().length, 1); assert.ok(!r.body.includes('PRIVATE-'));
  });
test('confirmed duplicate native409 returns conflict without resubmission', async t => {
  const f = await fixture(t); f.state.hook = (p, m) => p.endsWith('/releases') && m === 'POST' ? Response.json({}, { status: 409 }) : undefined;
  const r = await f.send('POST', '', input()); assert.equal(r.statusCode, 409); assert.equal(r.json().error.code, 'RELEASE_CONFLICT'); assert.equal(f.writes().length, 1);
});
test('audit metadata excludes body and secrets; audit failure cannot report definite success', async t => {
  for (const fail of [false, true]) { const f = await fixture(t), events: unknown[][] = [];
    const adapter = new GiteaAdapter({ giteaUrl: 'http://127.0.0.1:3980', clientId: '', clientSecret: '', portalOrigin: origin }, f.fetcher);
    const identity: any = { user: { id: 2, login: 'writer', name: 'Writer' }, accessToken: 'fake-release-token' };
    const c = await ReleaseContext.open(adapter, 10, async () => ({ identity, repo: await adapter.repo(identity, 10) }), (...event: unknown[]) => { events.push(event); if (fail) throw Error('PRIVATE-AUDIT'); });
    if (fail) await assert.rejects(c.create(input()), (e: any) => e.code === 'RELEASE_WRITE_UNCERTAIN'); else assert.equal((await c.create(input())).draft, true);
    assert.ok(!JSON.stringify(events).includes(input().body)); assert.ok(!JSON.stringify(events).includes('fake-release-token')); assert.equal(f.writes().length, 1);
  }
});
test('request/response transport budgets and malformed JSON fail closed', async t => {
  const f = await fixture(t); assert.equal((await f.send('POST', '', { ...input(), body: 'x'.repeat(70000) })).statusCode, 413); assert.equal(f.writes().length, 0);
  for (const mode of ['large', 'json', 'redirect', 'status']) { f.state.hook = p => p.endsWith('/releases') ? mode === 'large' ? new Response('x'.repeat(4 * 1024 * 1024 + 1)) : mode === 'json' ? new Response('[{"private":') : mode === 'redirect' ? new Response(null, { status: 302, headers: { location: 'https://private.invalid' } }) : Response.json([], { status: 202 }) : undefined;
    assert.ok([413, 502].includes((await f.send('GET')).statusCode));
  }
});
test('Demo with Release flag explicitly enabled never invents persistence', async t => {
  const app = await createApp({ env: { MODE: 'demo', NODE_ENV: 'test', PORTAL_ORIGIN: origin, WEB_RELEASES_ENABLED: 'true' }, staticRoot: false }); t.after(() => app.close());
  const anon = await app.inject('/api/portal/v1/me'), logged = await app.inject({ method: 'POST', url: '/auth/demo', headers: { cookie: String(anon.headers['set-cookie']).split(';')[0], origin, 'x-csrf-token': anon.json().csrfToken }, payload: { login: 'lin' } });
  const cookie = String(logged.headers['set-cookie']).split(';')[0], me = await app.inject({ url: '/api/portal/v1/me', headers: { cookie } });
  for (const [method, suffix, payload] of [['GET', '', undefined], ['GET', '/1', undefined], ['POST', '', input()]] as const) assert.equal((await app.inject({ method, url: root + '/releases' + suffix, headers: { cookie, origin, 'x-csrf-token': me.json().csrfToken }, ...(payload === undefined ? {} : { payload }) })).statusCode, 422);
});

test('C1 controls in draft names and bodies are rejected before every native mutation', async t => {
  const f = await fixture(t);
  for (let code = 0x80; code <= 0x9f; code++) for (const key of ['name', 'body']) {
    const r = await f.send('POST', '', { ...input(), [key]: 'text' + String.fromCharCode(code) });
    assert.equal(r.statusCode, 400, `${key} U+${code.toString(16)}: ${r.body}`);
  }
  assert.equal(f.writes().length, 0);
});
test('native C1 controls in release names, bodies or author names fail closed on reads', async t => {
  for (const field of ['name', 'body', 'author']) {
    const f = await fixture(t), row = native();
    if (field === 'author') row.author.full_name = 'Writer\u0085'; else row[field] = 'text\u009f'; f.state.rows = [row];
    for (const path of ['', '/1']) assert.equal((await f.send('GET', path)).statusCode, 502, field);
  }
});
test('invalid Unicode repository names and owners are upstream502 before namespace encoding or release requests', async t => {
  for (const field of ['name', 'owner']) for (const name of ['broken\ud800', 'broken\udc00']) {
    const f = await fixture(t); if (field === 'name') f.repo.name = name; else f.repo.owner.login = name;
    for (const [method, suffix, body] of [['GET', '', undefined], ['GET', '/1', undefined], ['POST', '', input()]] as const) {
      const r = await f.send(method, suffix, body); assert.equal(r.statusCode, 502, r.body);
    }
    assert.ok(!f.calls.some(c => c.path.startsWith('/api/v1/repos/'))); assert.equal(f.writes().length, 0);
  }
});
test('read-only native draft details remain404 even when private fields are malformed or response IDs disagree', async t => {
  const rows = [{ ...native(1, true), body: null }, { ...native(1, true), author: {} }, { ...native(1, true), name: '\u0085' }, { ...native(1, true), tag_name: 'refs/tags/private' }, { ...native(1, true), prerelease: null }, native(99, true)];
  for (const row of rows) {
    const f = await fixture(t); f.repo.permissions.push = false; f.state.hook = p => p.endsWith('/releases/1') ? Response.json(row) : undefined;
    const r = await f.send('GET', '/1'); assert.equal(r.statusCode, 404, r.body); assert.ok(!r.body.includes('PRIVATE-'));
    assert.ok(!f.calls.some(c => c.path.includes('/tags/') || c.path.includes('/git/')));
  }
});
for (const mode of ['revoke', 'role', 'owner', 'visibility', 'archive', 'unit', 'actor', 'logout'] as const)
  test(`native duplicate409 followed by ${mode} is uncertain, not an authorized conflict disclosure`, async t => {
    const f = await fixture(t); f.state.hook = async (p, m) => {
      if (!p.endsWith('/releases') || m !== 'POST') return;
      if (mode === 'revoke') f.state.denied = true; if (mode === 'role') f.repo.permissions.push = false;
      if (mode === 'owner') f.repo.owner.id = 99; if (mode === 'visibility') f.repo.private = false;
      if (mode === 'archive') f.repo.archived = true; if (mode === 'unit') f.repo.has_releases = false;
      if (mode === 'actor') f.state.actor.login = 'changed'; if (mode === 'logout') await f.app.inject({ method: 'POST', url: '/auth/logout', headers: f.headers });
      return Response.json({ message: 'PRIVATE-UPSTREAM-CONFLICT' }, { status: 409 });
    };
    const r = await f.send('POST', '', input()); assert.equal(r.statusCode, 409, r.body); assert.equal(r.json().error.code, 'RELEASE_WRITE_UNCERTAIN');
    assert.equal(f.writes().length, 1); assert.ok(!r.body.includes('PRIVATE-')); assert.equal(f.state.rows.length, 1);
  });
