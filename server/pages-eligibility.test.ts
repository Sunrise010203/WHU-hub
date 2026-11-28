import test from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import net from 'node:net';
import { randomUUID } from 'node:crypto';
import { CampusStore } from './campus-store';
import { DemoAdapter } from './demo';
import { createPagesApp, pagesRoutes } from './pages';
import { PortalError } from './domain';
import { GiteaAdapter } from './gitea';

async function freePort() {
  const s = net.createServer(); await new Promise<void>(r => s.listen(0, '127.0.0.1', r)); const port = (s.address() as net.AddressInfo).port;
  await new Promise<void>(r => s.close(() => r())); return port;
}

test('Pages bounds concurrent fresh eligibility checks without serving bytes when capacity is full', { timeout: 5000 }, async t => {
  const store = new CampusStore(), deployment = randomUUID(), origin = 'http://127.0.0.1:4182';
  const publicBody = '<!doctype html><title>Pages fixture</title>';
  store.publish({ id: deployment, repositoryId: 1, repositoryName: 'owner/site', repositoryOwnerId: 1, commitSha: 'a'.repeat(40), directory: '', createdAt: '', fileCount: 1, bytes: Buffer.byteLength(publicBody) }, [{ path: 'index.html', mime: 'text/html', bytes: Buffer.from(publicBody) }], null);
  const limit = 16;
  let calls = 0, release!: () => void, started!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const occupied = new Promise<void>(resolve => { started = resolve; });
  const app = createPagesApp(store, { origin, host: '127.0.0.1', port: 4182 }, async () => {
    const current = ++calls;
    if (current === limit) started();
    if (current <= limit) await gate;
    if (current === 1) throw new PortalError(503, 'FIXTURE_UNAVAILABLE', 'private verifier detail');
  });
  t.after(async () => { release(); await app.close(); store.close(); });
  const active = Array.from({ length: limit }, () => app.inject('/s/1/'));
  await occupied;
  for (const request of [{ method: 'HEAD' as const, url: '/s/1/' }, { method: 'GET' as const, url: '/s/1' }]) {
    const result = await app.inject(request);
    assert.equal(result.statusCode, 503, request.method);
    assert.equal(result.headers['cache-control'], 'no-store');
    assert.equal(result.headers['retry-after'], '1');
    assert.equal(result.headers.location, undefined);
    assert.ok(!result.body.includes(publicBody));
  }
  assert.equal(calls, limit);
  release();
  const results = await Promise.all(active);
  assert.equal(results.filter(result => result.statusCode === 503 && !result.body.includes('private verifier detail')).length, 1);
  assert.equal(results.filter(result => result.statusCode === 200 && result.body === publicBody).length, limit - 1);
  const recovered = await Promise.all(Array.from({ length: limit }, () => app.inject('/s/1/')));
  assert.ok(recovered.every(result => result.statusCode === 200 && result.body === publicBody));
  assert.equal(calls, limit * 2);
  assert.equal(store.active(1), deployment);
});
async function fixture(t: { after(fn: () => Promise<void>): void }, maintenance = false) {
  const store = new CampusStore(), adapter = new DemoAdapter(), app = Fastify(), pagesOrigin = 'http://127.0.0.1:' + await freePort();
  const identity = { user: { id: 1, login: 'lin', name: 'Owner' } }, original = adapter.repo.bind(adapter);
  const state = { mode: '', reads: 0, hook: undefined as undefined | (() => Promise<void>) };
  adapter.repo = async (...args) => {
    state.reads++; await state.hook?.();
    if (state.mode === 'deleted') throw new PortalError(404, 'NOT_FOUND', 'synthetic deleted');
    if (state.mode === 'network') throw new PortalError(502, 'UPSTREAM_UNAVAILABLE', 'secret-reader-error');
    const r = await original(...args);
    return { ...r, ...(state.mode === 'archived' ? { archived: true } : {}), ...(state.mode === 'transferred' ? { owner: 'other-owner', ownerId: 99 } : {}), ...(state.mode === 'coursework' ? { topics: ['luojia-scenario-coursework'] } : {}) };
  };
  app.setErrorHandler((error, _req, reply) => reply.code(error instanceof PortalError ? error.status : 500).send({ error: { code: error instanceof PortalError ? error.code : 'ERROR' } }));
  await pagesRoutes(app, adapter, store, { env: { MODE: 'demo', PAGES_ORIGIN: pagesOrigin, ...(maintenance ? { MAINTENANCE_MODE: 'true' } : {}) }, portalOrigin: 'http://127.0.0.1:4180', production: false, requireUser: async () => identity, access: async (_req, id) => ({ identity, repo: await adapter.repo(identity, id) }) });
  await app.listen({ host: '127.0.0.1', port: 0 }); t.after(async () => { await app.close(); store.close(); });
  const head = (await adapter.tree(identity, 1, 'main', '')).commitSha;
  const publish = async (previous = store.active(1)) => { const r = await app.inject({ method: 'POST', url: '/api/portal/v1/sites/1/deployments', payload: { commitSha: head, directory: 'site', expectedActiveId: previous, confirmPublic: true } }); assert.equal(r.statusCode, 201, r.body); return r.json(); };
  const configure = async () => { const r = await app.inject({ method: 'PUT', url: '/api/portal/v1/sites/1/source', payload: { branch: 'main', directory: 'site', expectedRevision: store.source(1)?.revision ?? null, confirmPublic: true } }); assert.equal(r.statusCode, 200, r.body); return r.json(); };
  const get = (path = '', method = 'GET') => fetch(pagesOrigin + '/s/1/' + path, { method, redirect: 'manual' });
  return { store, adapter, app, state, publish, configure, get };
}

test('Pages P1 reproducer: paused source still needs public eligibility, not merely deployment polling', async t => {
  const f = await fixture(t); await f.configure(); f.store.pauseSource(1); assert.equal(f.store.source(1)!.enabled, false);
  assert.equal((await f.get()).status, 200); f.state.reads = 0; f.adapter.setVisibility(1, 'private');
  const r = await f.get(); assert.equal(r.status, 404); assert.ok(!/珞珈|doctype|<script/i.test(await r.text())); assert.ok(f.state.reads > 0); assert.equal(f.store.active(1), null);
});
test('Pages P1 fixed SHA without source and rolled-back snapshots are not independent publication grants', async t => {
  for (const rolled of [false, true]) {
    const f = await fixture(t), first = await f.publish(); assert.equal(f.store.source(1), null);
    if (rolled) { const second = await f.publish(); const r = await f.app.inject({ method: 'POST', url: '/api/portal/v1/sites/1/activate', payload: { activeId: first.activeId, expectedActiveId: second.activeId, confirmPublic: true } }); assert.equal(r.statusCode, 200, r.body); }
    f.adapter.setVisibility(1, 'private'); assert.equal((await f.get()).status, 404); assert.equal(f.store.active(1), null);
  }
});
test('Pages P1 archive/transfer/delete/coursework changes withdraw all static resource types, including HEAD', async t => {
  for (const mode of ['archived', 'transferred', 'deleted', 'coursework']) {
    const f = await fixture(t); await f.publish(); f.state.mode = mode;
    const r = await f.get('main.js', 'HEAD'); assert.equal(r.status, 404, mode); assert.equal(await r.text(), ''); assert.equal(f.store.active(1), null);
    assert.equal((await f.get('missing')).status, 404);
  }
});
test('Pages P1 transient verification failure withholds content without silently granting or deleting history', async t => {
  const f = await fixture(t), first = await f.publish(); f.state.mode = 'network';
  for (const path of ['', 'main.js', 'missing']) { const r = await f.get(path); assert.equal(r.status, 503); const body = await r.text(); assert.ok(!/secret-reader|doctype|<script/i.test(body)); assert.equal(r.headers.get('cache-control'), 'no-store'); }
  assert.equal(f.store.active(1), first.activeId); assert.equal(f.store.deployments(1).length, 1);
  f.state.mode = ''; assert.equal((await f.get()).status, 200);
});
test('Pages P1 maintenance never serves prior content or queries upstream for public traffic', async t => {
  const f = await fixture(t, true); await f.publish(); f.state.reads = 0;
  const r = await f.get(); assert.equal(r.status, 503); assert.ok(!/doctype|<script/i.test(await r.text())); assert.equal(f.state.reads, 0);
});
test('Pages P1 concurrent active change during verification neither serves old bytes nor withdraws new publication', async t => {
  const f = await fixture(t), first = await f.publish(), second = await f.publish();
  f.store.activate(1, first.activeId, second.activeId); let once = false;
  f.state.hook = async () => { if (!once) { once = true; f.store.activate(1, second.activeId, first.activeId); } };
  assert.equal((await f.get()).status, 503); assert.equal(f.store.active(1), second.activeId);
});
test('Pages P1 old deployment without persisted owner binding fails closed rather than learning a new owner', async t => {
  const f = await fixture(t); const id = randomUUID();
  f.store.publish({ id, repositoryId: 1, repositoryName: 'luojia-lab/luojia-campus-guide', commitSha: 'a'.repeat(40), directory: '', createdAt: '', fileCount: 1, bytes: 10 }, [{ path: 'index.html', mime: 'text/html', bytes: Buffer.from('LEGACY-CONTENT') }], null);
  const r = await f.get(); assert.equal(r.status, 404); assert.ok(!(await r.text()).includes('LEGACY')); assert.equal(f.store.active(1), null); assert.equal(f.store.deployments(1).length, 1);
});

test('Pages P1 oversized numeric site IDs return 404 without upstream reads or hanging redirects', async t => {
  const f = await fixture(t); await f.publish(); f.state.reads = 0;
  const origin = (await f.app.inject('/api/portal/v1/sites/status')).json().origin;
  for (const suffix of ['', '/', '/missing']) {
    const r = await fetch(origin + '/s/99999999999999999999999' + suffix, { redirect: 'manual', signal: AbortSignal.timeout(2000) });
    assert.equal(r.status, 404); assert.ok(!/doctype|<script/i.test(await r.text()));
  }
  assert.equal(f.state.reads, 0);
});

test('Pages P1 missing/admin/malformed service reader cannot serve an existing bound snapshot', async t => {
  for (const mode of ['missing', 'admin', 'malformed']) {
    const store = new CampusStore(), app = Fastify(), pagesOrigin = 'http://127.0.0.1:' + await freePort(); let reads = 0;
    const adapter = new GiteaAdapter({ giteaUrl: 'https://git.example', portalOrigin: 'http://127.0.0.1:4180', clientId: '', clientSecret: '' }, async url => {
      reads++; assert.equal(new URL(String(url)).pathname, '/api/v1/user');
      return Response.json({ id: mode === 'malformed' ? null : 3, login: 'reader', is_admin: mode === 'admin' });
    });
    const id = randomUUID();
    store.publish({ id, repositoryId: 1, repositoryName: 'owner/site', repositoryOwnerId: 1, commitSha: 'a'.repeat(40), directory: '', createdAt: '', fileCount: 1, bytes: 16 }, [{ path: 'index.html', mime: 'text/html', bytes: Buffer.from('SECRET-SNAPSHOT') }], null);
    await pagesRoutes(app, adapter, store, { env: { MODE: 'gitea', PAGES_ORIGIN: pagesOrigin, PAGES_READ_TOKEN: mode === 'missing' ? '' : 'fictional-reader' }, portalOrigin: 'http://127.0.0.1:4180', production: false,
      requireUser: async () => { throw Error('Anonymous Pages must not use browser identity'); }, access: async () => { throw Error('Anonymous Pages must not use browser identity'); } });
    await app.listen({ host: '127.0.0.1', port: 0 }); t.after(async () => { await app.close(); store.close(); });
    for (const path of ['', 'main.js', 'missing']) {
      const r = await fetch(pagesOrigin + '/s/1/' + path); assert.equal(r.status, 503, mode); assert.ok(!/SECRET|fictional-reader/i.test(await r.text()));
    }
    assert.equal(store.active(1), id); assert.equal(reads, mode === 'missing' ? 0 : 3);
  }
});
