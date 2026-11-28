import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createApp } from './app';
import { CampusStore } from './campus-store';
import { createPagesApp, loadPagesConfig } from './pages';
import { DemoAdapter } from './demo';
import { randomUUID } from 'node:crypto';
import Fastify from 'fastify';
import { GiteaAdapter } from './gitea';
import { pagesRoutes } from './pages';
import { PortalError } from './domain';

const origin = 'http://127.0.0.1:4180', env = { MODE: 'demo', NODE_ENV: 'test', PAGES_ORIGIN: 'http://127.0.0.1:4182' };
// Routing/header-only fixtures inject an explicit permit; production always injects PagesPublicAccess.
const allowFictionalPublication = async () => {};
async function login(app: Awaited<ReturnType<typeof createApp>>, user = 'lin') {
  const anon = await app.inject('/api/portal/v1/me');
  const r = await app.inject({ method: 'POST', url: '/auth/demo', headers: { cookie: String(anon.headers['set-cookie']).split(';')[0], origin, 'x-csrf-token': anon.json().csrfToken }, payload: { login: user } });
  return { cookie: String(r.headers['set-cookie']).split(';')[0], origin, 'x-csrf-token': r.json().csrfToken };
}

async function fixedPublicationFixture(t: TestContext, options: { initialSource?: boolean; dbPath?: string } = {}) {
  const adapter = new DemoAdapter(), snapshot = adapter.snapshot.bind(adapter);
  const hooks: { duringSnapshot?: () => void | Promise<void> } = {};
  adapter.snapshot = async (...args) => {
    const hook = hooks.duringSnapshot; delete hooks.duringSnapshot;
    await hook?.();
    return snapshot(...args);
  };
  const app = await createApp({ env: { ...env, CAMPUS_DB_PATH: options.dbPath }, demoAdapter: adapter, staticRoot: false, pagesListen: false });
  t.after(() => app.close());
  const headers = await login(app);
  const commitSha = (await app.inject({ url: '/api/portal/v1/repos/1/tree?ref=main', headers })).json().commitSha;
  const putSource = (expectedRevision: string | null, directory = 'site') => app.inject({ method: 'PUT', url: '/api/portal/v1/sites/1/source', headers, payload: { branch: 'main', directory, expectedRevision, confirmPublic: true } });
  const publish = (expectedActiveId: string | null, directory = 'site') => app.inject({ method: 'POST', url: '/api/portal/v1/sites/1/deployments', headers, payload: { commitSha, directory, confirmPublic: true, expectedActiveId } });
  const redeploy = (expectedRevision: string) => app.inject({ method: 'POST', url: '/api/portal/v1/sites/1/redeploy', headers, payload: { expectedRevision, confirmPublic: true } });
  const site = async () => {
    const response = await app.inject({ url: '/api/portal/v1/sites/1', headers });
    assert.equal(response.statusCode, 200, response.body);
    return response.json();
  };
  if (options.initialSource !== false) {
    const initial = await putSource(null);
    assert.equal(initial.statusCode, 200, initial.body);
    assert.ok(initial.json().activeId);
  }
  return { adapter, hooks, putSource, publish, redeploy, site };
}

test('fixed Pages rejects invalid files or lost final authorization without pausing the current source', async t => {
  const f = await fixedPublicationFixture(t), before = await f.site();
  const invalid = await f.publish(before.activeId, 'missing-folder');
  assert.equal(invalid.statusCode, 413, invalid.body);
  assert.deepEqual(await f.site(), before);
  f.hooks.duringSnapshot = () => f.adapter.setVisibility(1, 'private');
  const denied = await f.publish(before.activeId);
  assert.equal(denied.statusCode, 403, denied.body);
  assert.deepEqual(await f.site(), before);
});

test('fixed Pages does not overwrite a source edited or created during packaging', async t => {
  for (const initialSource of [false, true]) await t.test(`initial source: ${initialSource}`, async t => {
    const f = await fixedPublicationFixture(t, { initialSource }), before = await f.site();
    let configured;
    f.hooks.duringSnapshot = async () => {
      const response = await f.putSource(before.source?.revision ?? null, 'missing-folder');
      assert.equal(response.statusCode, 200, response.body);
      configured = response.json();
      assert.equal(configured.activeId, before.activeId);
      assert.equal(configured.source.enabled, true);
    };
    const conflicted = await f.publish(before.activeId);
    assert.equal(conflicted.statusCode, 409, conflicted.body);
    assert.equal(conflicted.json().error.code, 'SOURCE_CHANGED');
    assert.deepEqual(await f.site(), configured);
  });
});

test('fixed and branch Pages deployments cannot overwrite the first committed version', async t => {
  await t.test('branch commits while fixed deployment is still packaging', async t => {
    const f = await fixedPublicationFixture(t), before = await f.site();
    let winner;
    f.hooks.duringSnapshot = async () => {
      const branch = await f.redeploy(before.source.revision);
      assert.equal(branch.statusCode, 200, branch.body);
      winner = branch.json(); assert.notEqual(winner.activeId, before.activeId);
    };
    const fixed = await f.publish(before.activeId);
    assert.equal(fixed.statusCode, 409, fixed.body);
    assert.equal(fixed.json().error.code, 'SITE_CHANGED');
    assert.deepEqual(await f.site(), winner);
  });
  await t.test('fixed commits while branch deployment is still packaging', async t => {
    const f = await fixedPublicationFixture(t), before = await f.site();
    let fixedId: string | undefined;
    f.hooks.duringSnapshot = async () => {
      const fixed = await f.publish(before.activeId);
      assert.equal(fixed.statusCode, 201, fixed.body);
      const site = fixed.json();
      assert.notEqual(site.activeId, before.activeId);
      assert.equal(site.source.enabled, false);
      fixedId = site.activeId;
    };
    const branch = await f.redeploy(before.source.revision);
    assert.equal(branch.statusCode, 200, branch.body);
    assert.ok(fixedId);
    assert.equal(branch.json().activeId, fixedId);
    assert.equal(branch.json().runs[0].status, 'cancelled');
  });
});

test('fixed Pages rolls back release artifacts and source pause together on a SQLite failure', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'pages-fixed-transaction-')), dbPath = join(dir, 'campus.sqlite');
  try {
    await t.test('pause statement is aborted', async t => {
      const f = await fixedPublicationFixture(t, { dbPath }), before = await f.site();
      const db = new DatabaseSync(dbPath);
      try {
        db.exec(`CREATE TRIGGER refuse_pause AFTER UPDATE ON pages_sources
          WHEN json_extract(NEW.data, '$.enabled') = 0 BEGIN SELECT RAISE(ABORT, 'fixture pause failure'); END`);
        const failed = await f.publish(before.activeId);
        assert.equal(failed.statusCode, 500, failed.body);
        assert.deepEqual(await f.site(), before);
        assert.equal(db.prepare('SELECT COUNT(*) AS count FROM static_files').get()?.count, before.deployments[0].fileCount);
      } finally { db.close(); }
    });
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('pages: rejects same origin, unsafe production hostnames and invalid configuration', () => {
  assert.equal(loadPagesConfig({}, origin, false), null);
  for (const url of [origin, `${origin}/pages`, 'https://user:pw@pages.example', 'https://pages.example/?x=1']) assert.throws(() => loadPagesConfig({ PAGES_ORIGIN: url }, origin, false));
  assert.throws(() => loadPagesConfig({ PAGES_ORIGIN: 'https://portal.example:8443' }, 'https://portal.example', true));
  assert.throws(() => loadPagesConfig({ PAGES_ORIGIN: 'http://pages.example' }, 'https://portal.example', true));
});

test('pages: publish fixed static folder, isolated serving, rollback, unpublish and stale protection', async t => {
  const app = await createApp({ env, staticRoot: false, pagesListen: false }); t.after(() => app.close());
  const headers = await login(app), chen = await login(app, 'chen');
  const tree = (await app.inject({ url: '/api/portal/v1/repos/1/tree?ref=main', headers })).json();
  const send = (payload: object, h = headers) => app.inject({ method: 'POST', url: '/api/portal/v1/sites/1/deployments', headers: h, payload });
  const payload = { commitSha: tree.commitSha, directory: 'site', confirmPublic: true, expectedActiveId: null };
  assert.equal((await send(payload, chen)).statusCode, 403);
  assert.equal((await send({ ...payload, confirmPublic: false })).statusCode, 400);
  assert.equal((await send({ ...payload, directory: '../' })).statusCode, 400);
  const first = await send(payload); assert.equal(first.statusCode, 201, first.body);
  assert.match(first.json().url, /^http:\/\/127.0.0.1:4182\/s\/1\/$/);
  const id = first.json().activeId;
  assert.equal((await send(payload)).statusCode, 409);
  const second = await send({ ...payload, expectedActiveId: id }); assert.equal(second.statusCode, 201, second.body);
  const secondId = second.json().activeId; assert.notEqual(secondId, id);
  const activate = (activeId: string | null, expectedActiveId: string) => app.inject({ method: 'POST', url: '/api/portal/v1/sites/1/activate', headers, payload: { activeId, expectedActiveId, confirmPublic: true } });
  assert.equal((await activate(id, secondId)).json().activeId, id);
  assert.equal((await activate(null, id)).json().activeId, null);
  assert.equal((await activate(secondId, id)).statusCode, 409);
  assert.equal((await app.inject({ url: '/api/portal/v1/sites/3', headers })).statusCode, 200);
  const privateTree = (await app.inject({ url: '/api/portal/v1/repos/3/tree?ref=main', headers })).json();
  assert.equal((await app.inject({ method: 'POST', url: '/api/portal/v1/sites/3/deployments', headers, payload: { ...payload, commitSha: privateTree.commitSha } })).statusCode, 403);
});

test('pages: static listener never serves portal/API/cookies and sends sandbox/no-store on HTML and missing files', async t => {
  const store = new CampusStore(), config = loadPagesConfig(env, origin, false)!;
  const app = createPagesApp(store, config, allowFictionalPublication); t.after(async () => { await app.close(); store.close(); });
  store.publish({ id: 'v1', repositoryId: 1, repositoryName: 'lin/site', commitSha: '1'.repeat(40), directory: 'site', createdAt: new Date().toISOString(), fileCount: 2, bytes: 100 }, [
    { path: 'index.html', mime: 'text/html; charset=utf-8', bytes: Buffer.from('<h1>My site</h1><script>window.test=true</script>') },
    { path: 'main.js', mime: 'text/javascript; charset=utf-8', bytes: Buffer.from('export const x=1;') }
  ], null);
  for (const path of ['/s/1/', '/s/1/main.js', '/s/1/missing', '/api/portal/v1/me', '/s/1/%2e%2e/.env']) {
    const response = await app.inject({ url: path, headers: { cookie: 'portal_secret=should-not-appear' } });
    assert.match(String(response.headers['content-security-policy']), /sandbox allow-scripts/);
    assert.equal(response.headers['set-cookie'], undefined); assert.equal(response.headers['cache-control'], 'no-store');
    assert.ok(!response.body.includes('should-not-appear'));
    if (path === '/s/1/') { assert.equal(response.statusCode, 200); assert.match(response.body, /My site/); }
    else if (path !== '/s/1/main.js') assert.ok(response.statusCode >= 400);
  }
  await app.listen({ host: '127.0.0.1', port: 0 });
  const result = await fetch(`${app.listeningOrigin}/s/1/`); assert.equal(result.status, 200);
  store.activate(1, null, 'v1'); assert.equal((await app.inject('/s/1/')).statusCode, 404);
});

test('pages: failed snapshot validation or a permission change leaves previous publication intact; private owners can withdraw', async t => {
  const adapter = new DemoAdapter(), snapshot = adapter.snapshot.bind(adapter); let fault = '';
  adapter.snapshot = async (...args) => {
    const value = await snapshot(...args), readBytes = value.readBytes!;
    if (fault === 'symlink') value.entries.push({ path: 'site/link.html', name: 'link.html', type: 'symlink', size: 1 });
    if (fault === 'sensitive') value.entries.push({ path: 'site/.env', name: '.env', type: 'file', size: 1 });
    if (fault === 'no-index') value.entries = value.entries.filter(entry => entry.path !== 'site/index.html');
    if (fault === 'count') for (let i = 0; i < 201; i++) value.entries.push({ path: `site/file-${i}.txt`, name: `file-${i}.txt`, type: 'file', size: 1 });
    if (fault === 'size') value.entries.push({ path: 'site/large.png', name: 'large.png', type: 'file', size: 5 * 1024 * 1024 + 1 });
    if (fault === 'truncated') value.truncated = true;
    if (fault === 'private') value.readBytes = async path => { const bytes = await readBytes(path); adapter.setVisibility(1, 'private'); return bytes; };
    return value;
  };
  const app = await createApp({ env, demoAdapter: adapter, staticRoot: false, pagesListen: false }); t.after(() => app.close());
  const headers = await login(app), commitSha = (await app.inject({ url: '/api/portal/v1/repos/1/tree?ref=main', headers })).json().commitSha;
  const publish = (expectedActiveId: string | null, directory = 'site') => app.inject({ method: 'POST', url: '/api/portal/v1/sites/1/deployments', headers, payload: { commitSha, directory, confirmPublic: true, expectedActiveId } });
  const first = await publish(null); assert.equal(first.statusCode, 201, first.body); const activeId = first.json().activeId;
  const guidance = { 'no-index': /index\.html.*检查所选/, count: /200 个文件.*删减/, size: /5 MiB.*20 MiB.*删减/ } as const;
  for (fault of ['symlink', 'sensitive', 'no-index', 'count', 'size', 'truncated', 'private']) {
    const failed = await publish(activeId); assert.ok(failed.statusCode >= 400, fault);
    if (fault in guidance) assert.match(failed.json().error.message, guidance[fault as keyof typeof guidance]);
    assert.equal((await app.inject({ url: '/api/portal/v1/sites/1', headers })).json().activeId, activeId);
  }
  const withdrawn = await app.inject({ method: 'POST', url: '/api/portal/v1/sites/1/activate', headers, payload: { activeId: null, expectedActiveId: activeId, confirmPublic: true } });
  assert.equal(withdrawn.statusCode, 200, withdrawn.body); assert.equal(withdrawn.json().activeId, null);
});

test('pages: only five immutable releases retained and evicted versions cannot be activated', () => {
  const store = new CampusStore();
  try {
    let active: string | null = null; const first = randomUUID();
    for (let i = 0; i < 6; i++) {
      const id = i === 0 ? first : randomUUID();
      store.publish({ id, repositoryId: 1, repositoryName: 'lin/site', commitSha: '1'.repeat(40), directory: 'site', createdAt: new Date().toISOString(), fileCount: 1, bytes: 1 }, [{ path: 'index.html', mime: 'text/html', bytes: Buffer.from(String(i)) }], active); active = id;
    }
    assert.equal(store.deployments(1).length, 5); assert.equal(store.siteFile(1, 'index.html')?.bytes.toString(), '5');
    assert.throws(() => store.activate(1, first, active));
  } finally { store.close(); }
});

test('pages: branch source requires admin/CSRF/consent and current revision; failed deployment keeps previous website', async t => {
  const app = await createApp({ env, staticRoot: false, pagesListen: false }); t.after(() => app.close());
  const headers = await login(app), outsider = await login(app, 'chen');
  const source = (payload: object, h = headers) => app.inject({ method: 'PUT', url: '/api/portal/v1/sites/1/source', headers: h, payload });
  const payload = { branch: 'main', directory: 'site', expectedRevision: null, confirmPublic: true };
  assert.equal((await source(payload, outsider)).statusCode, 403);
  assert.equal((await source(payload, { ...headers, 'x-csrf-token': 'bad' })).statusCode, 403);
  assert.equal((await source({ ...payload, confirmPublic: false })).statusCode, 400);
  assert.equal((await source({ ...payload, branch: 'does-not-exist' })).statusCode, 404);
  const first = await source(payload); assert.equal(first.statusCode, 200, first.body);
  const site = first.json(); assert.equal(site.source.enabled, true); assert.equal(site.runs[0].status, 'succeeded');
  assert.ok(site.activeId); assert.ok(!first.body.includes('accessToken'));
  assert.equal((await source(payload)).statusCode, 409);
  const failed = await source({ ...payload, directory: 'docs', expectedRevision: site.source.revision });
  assert.equal(failed.statusCode, 200, failed.body); assert.equal(failed.json().runs[0].status, 'failed'); assert.equal(failed.json().activeId, site.activeId);
  const withdrawn = await app.inject({ method: 'POST', url: '/api/portal/v1/sites/1/activate', headers, payload: { activeId: null, expectedActiveId: site.activeId, confirmPublic: true } });
  assert.equal(withdrawn.json().source.enabled, false); assert.equal(withdrawn.json().activeId, null);
  assert.equal((await app.inject({ method: 'POST', url: '/api/portal/v1/sites/1/redeploy', headers, payload: { expectedRevision: withdrawn.json().source.revision, confirmPublic: true } })).statusCode, 409);
});

test('pages: clean URLs, directory redirects, custom 404 and JSON/HTTPS-compatible sandbox headers', async t => {
  const store = new CampusStore(), app = createPagesApp(store, loadPagesConfig(env, origin, false)!, allowFictionalPublication);
  t.after(async () => { await app.close(); store.close(); });
  const files = ['index.html', 'about.html', 'guide/index.html', '404.html', 'data.json'].map(path => ({ path, mime: path.endsWith('.json') ? 'application/json' : 'text/html', bytes: Buffer.from(path) }));
  store.publish({ id: 'clean', repositoryId: 1, repositoryName: 'lin/site', commitSha: '1'.repeat(40), directory: '', createdAt: '', fileCount: 5, bytes: 50 }, files, null);
  assert.equal((await app.inject('/s/1/about')).body, 'about.html');
  const dir = await app.inject('/s/1/guide?x=1'); assert.equal(dir.statusCode, 308); assert.equal(dir.headers.location, '/s/1/guide/?x=1');
  assert.equal((await app.inject('/s/1/guide/')).body, 'guide/index.html');
  assert.equal((await app.inject('/s/1')).headers.location, '/s/1/');
  const missing = await app.inject('/s/1/missing'); assert.equal(missing.statusCode, 404); assert.equal(missing.body, '404.html');
  const json = await app.inject('/s/1/data.json'); assert.equal(json.statusCode, 200); assert.equal(json.headers['access-control-allow-origin'], '*');
  assert.match(String(json.headers['content-security-policy']), /connect-src http:\/\/127.0.0.1:4182 https:/);
  assert.ok(!String(json.headers['content-security-policy']).includes('allow-same-origin'));
  assert.equal((await app.inject('/s/1/.env')).statusCode, 404);
});

test('pages: real automatic deployment requires a dedicated non-admin reader, never persists personal OAuth', async () => {
  for (const readToken of ['', 'unsafe-site-admin-token']) {
    const store = new CampusStore(), app = Fastify();
    const owner = { user: { id: 1, login: 'lin', name: '林同学' }, accessToken: 'personal-oauth-must-not-persist' };
    const adapter = new GiteaAdapter({ giteaUrl: 'https://git.example', portalOrigin: origin, clientId: '', clientSecret: '' }, async url => {
      const path = new URL(String(url)).pathname;
      if (path.endsWith('/topics')) return Response.json({ topics: [] });
      if (path.endsWith('/user')) return Response.json({ id: 99, login: 'unsafe-admin', is_admin: true });
      return Response.json({ id: 1, owner: { id: 1, login: 'lin' }, name: 'site', private: false, archived: false, default_branch: 'main', permissions: { pull: true, push: true, admin: true } });
    });
    app.setErrorHandler((error, _request, reply) => reply.code(error instanceof PortalError ? error.status : 500).send({ message: error instanceof Error ? error.message : 'Request failed' }));
    await pagesRoutes(app, adapter, store, { env: { ...env, MODE: 'gitea', PAGES_READ_TOKEN: readToken }, portalOrigin: origin, production: false, listen: false, requireUser: async () => owner, access: async () => ({ identity: owner, repo: await adapter.repo(owner, 1) }) });
    try {
      const response = await app.inject({ method: 'PUT', url: '/api/portal/v1/sites/1/source', payload: { branch: 'main', directory: 'site', expectedRevision: null, confirmPublic: true } });
      assert.equal(response.statusCode, 503, response.body); assert.equal(store.source(1), null); assert.equal(store.active(1), null);
      const manual = await app.inject({ method: 'POST', url: '/api/portal/v1/sites/1/deployments', payload: { commitSha: 'a'.repeat(40), directory: 'site', expectedActiveId: null, confirmPublic: true } });
      assert.equal(manual.statusCode, 503, manual.body); assert.equal(store.active(1), null);
      assert.ok(!response.body.includes(owner.accessToken)); assert.ok(!readToken || !response.body.includes(readToken));
    } finally { await app.close(); store.close(); }
  }
});
