import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CampusStore } from './campus-store';
import { GiteaAdapter } from './gitea';
import { createPagesApp, loadPagesConfig } from './pages';
import { PagesPublicAccess } from './pages-service';
import type { StaticDeployment } from '../shared/campus';

const origin = 'http://127.0.0.1:4182', readerToken = 'fictional-readonly-service-token';
function fixture(store = new CampusStore()) {
  const identity = { user: { id: 3, login: 'pages-reader', name: 'Pages' }, accessToken: readerToken };
  const repo: any = { id: 10, owner: { id: 1, login: 'owner', type: 'User' }, name: 'site', private: false, archived: false, permissions: { pull: true, push: false, admin: false } };
  const state = { fail: '', topics: [] as unknown, hook: undefined as undefined | ((path: string) => void) }, calls: string[] = [];
  const adapter = new GiteaAdapter({ giteaUrl: 'http://127.0.0.1:3980', clientId: '', clientSecret: '', portalOrigin: 'http://127.0.0.1:4180' }, async (url, init) => {
    const path = new URL(String(url)).pathname; calls.push(path); state.hook?.(path);
    assert.equal(init?.method, undefined); assert.equal(new Headers(init?.headers).get('authorization'), 'Bearer ' + readerToken); assert.equal(new Headers(init?.headers).get('cookie'), null);
    if (state.fail === 'timeout') throw Error('internal service token failure');
    if (state.fail === 'redirect') return new Response(null, { status: 302, headers: { Location: 'http://example.invalid' } });
    if (state.fail) return new Response(null, { status: Number(state.fail) });
    if (path.endsWith('/topics')) return Response.json({ topics: state.topics });
    assert.equal(path, '/api/v1/repositories/10'); return Response.json(repo);
  });
  const gate = new PagesPublicAccess(adapter, store, async () => identity), pages = createPagesApp(store, loadPagesConfig({ PAGES_ORIGIN: origin }, 'http://127.0.0.1:4180', false)!, d => gate.verify(d));
  const deployment: StaticDeployment = { id: 'bound-version', repositoryId: 10, repositoryName: 'owner/site', repositoryOwnerId: 1, commitSha: 'a'.repeat(40), directory: '', createdAt: '', fileCount: 2, bytes: 30 };
  const publish = (value = deployment, expected = store.active(10)) => store.publish(value, [{ path: 'index.html', mime: 'text/html', bytes: Buffer.from('CONFIDENTIAL-SNAPSHOT') }, { path: '404.html', mime: 'text/html', bytes: Buffer.from('CONFIDENTIAL-404') }], expected);
  return { store, repo, state, calls, pages, deployment, publish };
}
test('Pages public requests use only service read identity and recheck every GET/HEAD/redirect/missing path', async t => {
  const f = fixture(); t.after(async () => { await f.pages.close(); f.store.close(); }); f.publish();
  for (const [path, method, status] of [['/s/10/', 'GET', 200], ['/s/10', 'GET', 308], ['/s/10/missing', 'GET', 404], ['/s/10/', 'HEAD', 200]] as const) {
    const before = f.calls.length, r = await f.pages.inject({ url: path, method: method as 'GET' | 'HEAD', headers: { cookie: 'personal-cookie-must-not-forward=1' } });
    assert.equal(r.statusCode, status); assert.equal(f.calls.length, before + 3); assert.equal(r.headers['cache-control'], 'no-store'); assert.equal(r.headers['set-cookie'], undefined);
  }
});
test('Pages public checks do not reuse a prior permit after privacy/owner-ID/name/archive changes', async t => {
  for (const mode of ['private', 'owner-id', 'name', 'archived', 'coursework']) {
    const f = fixture(); t.after(async () => { await f.pages.close(); f.store.close(); }); f.publish(); assert.equal((await f.pages.inject('/s/10/')).statusCode, 200);
    if (mode === 'private') f.repo.private = true; if (mode === 'owner-id') f.repo.owner.id = 2; if (mode === 'name') f.repo.name = 'renamed'; if (mode === 'archived') f.repo.archived = true; if (mode === 'coursework') f.state.topics = ['luojia-scenario-coursework'];
    const r = await f.pages.inject('/s/10/missing'); assert.equal(r.statusCode, 404, mode); assert.ok(!r.body.includes('CONFIDENTIAL')); assert.equal(f.store.active(10), null);
  }
});
test('Pages rechecks visibility/owner after asynchronous topic read before any artifact output', async t => {
  const f = fixture(); t.after(async () => { await f.pages.close(); f.store.close(); }); f.publish();
  f.state.hook = path => { if (path.endsWith('/topics')) f.repo.private = true; };
  const r = await f.pages.inject('/s/10/'); assert.equal(r.statusCode, 404); assert.ok(!r.body.includes('CONFIDENTIAL')); assert.equal(f.calls.length, 3);
});
test('Pages definitive 401/403/404 denies and revokes active, while 429/500/redirect/timeouts withhold without erasing', async t => {
  for (const failure of ['401', '403', '404', '429', '500', 'redirect', 'timeout']) {
    const f = fixture(); t.after(async () => { await f.pages.close(); f.store.close(); }); f.publish(); f.state.fail = failure;
    const definitive = ['401', '403', '404'].includes(failure), r = await f.pages.inject('/s/10/'); assert.equal(r.statusCode, definitive ? 404 : 503, failure); assert.ok(!/CONFIDENTIAL|fictional-readonly|internal service/.test(r.body));
    assert.equal(f.store.active(10), definitive ? null : f.deployment.id); assert.equal(f.store.deployments(10).length, 1);
  }
});
test('Pages malformed native metadata cannot be normalized into public eligibility', async t => {
  for (const mode of ['owner-id', 'archived', 'id', 'foreign-denial', 'topics']) {
    const f = fixture(); t.after(async () => { await f.pages.close(); f.store.close(); }); f.publish();
    if (mode === 'owner-id') delete f.repo.owner.id; if (mode === 'archived') delete f.repo.archived; if (mode === 'id') f.repo.id = 20; if (mode === 'topics') f.state.topics = [null];
    if (mode === 'foreign-denial') { f.repo.id = 20; f.repo.permissions.pull = false; }
    const r = await f.pages.inject('/s/10/'); assert.equal(r.statusCode, 503, mode); assert.ok(!r.body.includes('CONFIDENTIAL'));
    assert.equal(f.store.active(10), f.deployment.id, mode);
  }
});
test('Pages invalid old ownership cannot withdraw a newer publication while async verification finishes', async t => {
  const f = fixture(); t.after(async () => { await f.pages.close(); f.store.close(); }); f.publish(); let once = false;
  f.state.hook = () => { if (!once) { once = true; f.publish({ ...f.deployment, id: 'new-publication', repositoryOwnerId: 2 }); f.repo.owner.id = 2; } };
  const r = await f.pages.inject('/s/10/'); assert.ok(r.statusCode >= 400); assert.equal(f.store.active(10), 'new-publication'); assert.ok(!r.body.includes('CONFIDENTIAL'));
});

test('Pages checks the active pointer after the authorization helper await, before serving or redirecting', async t => {
  for (const url of ['/s/10/', '/s/10']) {
    const store = new CampusStore(), config = loadPagesConfig({ PAGES_ORIGIN: origin }, 'http://127.0.0.1:4180', false)!;
    const deployment: StaticDeployment = { id: 'verified', repositoryId: 10, repositoryName: 'owner/site', repositoryOwnerId: 1, commitSha: 'a'.repeat(40), directory: '', createdAt: '', fileCount: 1, bytes: 10 };
    const files = [{ path: 'index.html', mime: 'text/html', bytes: Buffer.from('UNVERIFIED-NEW-CONTENT') }];
    store.publish(deployment, files, null);
    const pages = createPagesApp(store, config, async () => {
      // Simulate another completed publication between helper continuation and route continuation.
      queueMicrotask(() => queueMicrotask(() => store.publish({ ...deployment, id: 'unverified-new' }, files, deployment.id)));
    });
    t.after(async () => { await pages.close(); store.close(); });
    const r = await pages.inject(url); assert.equal(r.statusCode, 503, url); assert.ok(!r.body.includes('UNVERIFIED')); assert.equal(store.active(10), 'unverified-new');
  }
});
test('Pages restart preserves owner binding but never persists a successful public permit or credentials', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'pages-eligibility-')), db = join(dir, 'campus.sqlite'); let f = fixture(new CampusStore(db));
  try {
    f.publish(); assert.equal((await f.pages.inject('/s/10/')).statusCode, 200); await f.pages.close(); f.store.close();
    f = fixture(new CampusStore(db)); f.repo.private = true; const r = await f.pages.inject('/s/10/'); assert.equal(r.statusCode, 404); assert.ok(!r.body.includes('CONFIDENTIAL')); assert.equal(f.store.active(10), null);
    assert.ok(!readFileSync(db).includes(Buffer.from(readerToken)));
  } finally { await f.pages.close(); f.store.close(); assert.ok(dir.startsWith(join(tmpdir(), 'pages-eligibility-'))); rmSync(dir, { recursive: true, force: true }); }
});
