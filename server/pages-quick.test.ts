import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from './app';
import { DemoAdapter } from './demo';
import { GiteaAdapter } from './gitea';
import { readStaticFiles, pagesFileBytes } from './pages-files';
import { readPagesPackage, pagesZipBytes } from './pages-package';
import { gameZip } from '../tests/fixtures/pages-zip';

const origin = 'http://127.0.0.1:4180', pagesOrigin = 'http://127.0.0.1:4182';
const root = '/api/portal/v1/sites/1';
async function fixture(t: TestContext, options: { maintenance?: boolean } = {}) {
  const adapter = new DemoAdapter();
  const env = { MODE: 'demo', PORTAL_ORIGIN: origin, PAGES_ORIGIN: pagesOrigin, MAINTENANCE_MODE: 'false' };
  const app = await createApp({ demoAdapter: adapter, staticRoot: false, pagesListen: false,
    env });
  t.after(() => app.close());
  async function login(user = 'lin') {
    const session = await app.inject('/api/portal/v1/me');
    const logged = await app.inject({ method: 'POST', url: '/auth/demo',
      headers: { origin, cookie: String(session.headers['set-cookie']).split(';')[0], 'x-csrf-token': session.json().csrfToken }, payload: { login: user } });
    assert.equal(logged.statusCode, 200, logged.body);
    return { origin, cookie: String(logged.headers['set-cookie']).split(';')[0], 'x-csrf-token': logged.json().csrfToken };
  }
  const headers = await login();
  if (options.maintenance) env.MAINTENANCE_MODE = 'true';
  const site = async () => (await app.inject({ url: root, headers })).json();
  return { app, adapter, headers, login, site };
}

test('quick Pages finds a valid candidate without changing the site and publishes the pinned version', async t => {
  const { app, headers, site } = await fixture(t);
  const before = await site();
  const preview = await app.inject({ url: root + '/quick', headers });
  assert.equal(preview.statusCode, 200, preview.body);
  const { commitSha, directories } = preview.json();
  assert.deepEqual(directories, ['site']);
  assert.deepEqual(await site(), before);
  const publish = await app.inject({ method: 'POST', url: root + '/quick', headers,
    payload: { commitSha, directory: 'site', confirmPublic: true, expectedActiveId: null, expectedSourceRevision: null } });
  assert.equal(publish.statusCode, 201, publish.body);
  assert.equal(publish.json().url, pagesOrigin + '/s/1/');
  assert.equal(publish.json().deployments[0].commitSha, commitSha);
});

test('quick Pages upload is versioned and rejects invalid input without replacing the site', async t => {
  const { app, headers, site } = await fixture(t);
  const publish = (format: string, body: Buffer, expectedActiveId: string | null, consent = true) => app.inject({
    method: 'POST', url: root + '/quick/upload/' + format,
    headers: { ...headers, 'content-type': 'application/octet-stream' },
    query: { confirmPublic: String(consent), expectedActiveId: expectedActiveId ?? 'none', expectedSourceRevision: 'none' }, payload: body });
  const html = Buffer.from('<!doctype html><h1>游戏</h1>');
  assert.equal((await publish('html', html, null, false)).statusCode, 400);
  const first = await publish('html', html, null);
  assert.equal(first.statusCode, 201, first.body);
  assert.equal(first.json().deployments[0].commitSha, null);
  assert.equal(first.json().deployments[0].fileCount, 1);
  assert.equal((await publish('zip', Buffer.from('not a ZIP'), first.json().activeId)).statusCode, 400);
  const limit = await publish('html', Buffer.alloc(pagesFileBytes + 1), first.json().activeId);
  assert.equal(limit.statusCode, 413, limit.body); assert.match(limit.json().error.message, /5 MiB/);
  const zipLimit = await publish('zip', Buffer.alloc(pagesZipBytes + 1), first.json().activeId);
  assert.equal(zipLimit.statusCode, 413, zipLimit.body); assert.match(zipLimit.json().error.message, /21 MiB/);
  assert.equal((await publish('html', html, null)).statusCode, 409);
  assert.deepEqual(await site(), first.json());
  const bundle = gameZip([{ name: 'game/', data: '' }, { name: 'game/index.html', data: html }, { name: 'game/app.js', data: 'console.log(1)' }]);
  const uploaded = await publish('zip', bundle, first.json().activeId);
  assert.equal(uploaded.statusCode, 201, uploaded.body);
  assert.equal(uploaded.json().url, first.json().url);
  assert.equal(uploaded.json().deployments[0].fileCount, 2);
  assert.equal((await app.inject({ method: 'POST', url: root + '/activate', headers,
    payload: { activeId: first.json().activeId, expectedActiveId: uploaded.json().activeId, confirmPublic: true } })).statusCode, 200);
});

test('quick candidates require a complete snapshot and list only publishable entry points', async t => {
  const { adapter, app, headers } = await fixture(t);
  const original = adapter.snapshot.bind(adapter);
  let mode = 'multiple';
  adapter.snapshot = async (...args) => {
    const snap = await original(...args);
    if (mode === 'incomplete') snap.complete = false;
    if (mode === 'none') snap.entries = snap.entries.filter(item => !item.path.endsWith('/index.html'));
    if (mode === 'multiple') snap.entries.push({ path: 'dist/index.html', name: 'index.html', type: 'file', size: 8 }, { path: 'docs/index.html', name: 'index.html', type: 'file', size: 10 });
    return snap;
  };
  const preview = () => app.inject({ url: root + '/quick', headers });
  assert.deepEqual((await preview()).json().directories, ['dist', 'site']);
  mode = 'none'; const none = await preview(); assert.deepEqual(none.json().directories, []); assert.match(none.json().guidance, /index.html/);
  mode = 'incomplete'; assert.equal((await preview()).statusCode, 413);
});

test('quick upload checks CSRF, public eligibility, maintenance and the confirmed automatic source', async t => {
  const f = await fixture(t);
  const put = await f.app.inject({ method: 'PUT', url: root + '/source', headers: f.headers, payload: { branch: 'main', directory: 'site', expectedRevision: null, confirmPublic: true } });
  assert.equal(put.statusCode, 200, put.body);
  const original = put.json(), payload = Buffer.from('<h1>New game</h1>');
  const upload = (app: typeof f.app, headers: typeof f.headers, id = 1, revision = original.source.revision) => app.inject({
    method: 'POST', url: `/api/portal/v1/sites/${id}/quick/upload/html`, headers: { ...headers, 'content-type': 'application/octet-stream' },
    query: { confirmPublic: 'true', expectedActiveId: id === 1 ? original.activeId : 'none', expectedSourceRevision: id === 1 ? revision : 'none' }, payload });
  assert.equal((await upload(f.app, { ...f.headers, 'x-csrf-token': 'invalid' })).statusCode, 403);
  assert.equal((await upload(f.app, await f.login('chen'))).statusCode, 403);
  assert.equal((await upload(f.app, f.headers, 3)).statusCode, 403);
  assert.equal((await upload(f.app, f.headers, 1, 'none')).statusCode, 409);
  assert.deepEqual(await f.site(), original);
  const updated = await upload(f.app, f.headers);
  assert.equal(updated.statusCode, 201, updated.body);
  assert.equal(updated.json().source.enabled, false);
  const maintenance = await fixture(t, { maintenance: true });
  assert.equal((await upload(maintenance.app, maintenance.headers)).statusCode, 503);
});

test('ZIP checks archive layout, paths, CRC, actual bytes and all expanded limits', async () => {
  const index = { name: 'index.html', data: '<h1>Game</h1>' };
  const pack = (...files: Parameters<typeof gameZip>[0]) => readPagesPackage('zip', gameZip(files));
  assert.equal((await pack(index)).files[0].path, 'index.html');
  await assert.rejects(pack({ ...index, name: 'one/index.html' }, { ...index, name: 'two/index.html' }), { code: 'INDEX_REQUIRED' });
  for (const name of ['../other.html', '/root.html', 'C:\\other.html', '.env.txt', 'secret.txt', 'other.mp3'])
    await assert.rejects(pack(index, { ...index, name }), { status: 400 });
  await assert.rejects(pack(index, { ...index, name: 'Index.html' }), { status: 400 });
  await assert.rejects(pack(index, { ...index, mode: 0o120777, name: 'link.html' }), { status: 400 });
  await assert.rejects(pack(index, { ...index, name: 'file.txt/a.txt' }, { ...index, name: 'file.txt' }), { status: 400 });
  await assert.rejects(pack({ ...index, crc: 0 }), { status: 400 });
  await assert.rejects(pack({ ...index, size: 1 }), { status: 400 });
  await assert.rejects(pack(index, { name: 'a/'.repeat(1000) + 'deep.txt', data: '' }), { status: 413 });
  await assert.rejects(pack(index, { name: 'large.png', data: Buffer.alloc(pagesFileBytes + 1) }), { status: 413 });
  const max = Buffer.alloc(pagesFileBytes);
  await assert.rejects(pack(index, ...Array.from({ length: 4 }, (_, i) => ({ name: i + '.png', data: max }))), { status: 413 });
  await assert.rejects(pack(index, ...Array.from({ length: 200 }, (_, i) => ({ name: i + '.txt', data: '' }))), { status: 413 });
});

test('Gitea Pages can fetch blobs beyond the old response ceiling without changing normal text preview', async () => {
  const sha = 'a'.repeat(40), size = 4 * 1024 ** 2, png = Buffer.alloc(size, 2);
  const fetcher: typeof fetch = async input => {
    const path = new URL(String(input)).pathname;
    if (path.endsWith('/git/commits/' + sha)) return Response.json({ sha, commit: { tree: { sha } } });
    if (path.endsWith('/git/trees/' + sha)) return Response.json({ truncated: false, total_count: 2, tree: [
      { path: 'index.html', type: 'blob', mode: '100644', sha: 'b'.repeat(40), size: 1 },
      { path: 'game.png', type: 'blob', mode: '100644', sha, size },
    ] });
    const bytes = path.endsWith('/' + sha) ? png : Buffer.from('X');
    return Response.json({ encoding: 'base64', content: bytes.toString('base64'), size: bytes.length });
  };
  const adapter = new GiteaAdapter({ giteaUrl: 'http://127.0.0.1:1', clientId: 'test', clientSecret: 'test', portalOrigin: origin }, fetcher);
  const who = { user: { id: 1, login: 'lin', name: 'Lin' }, accessToken: 'test' };
  adapter.repo = async () => new DemoAdapter().repo(who, 1);
  const result = await readStaticFiles(adapter, who, 1, sha, '', true);
  assert.equal(result.bytes, size + 1);
  assert.equal(result.files[1].bytes.length, size);
  const snapshot = await adapter.snapshot(who, 1, sha);
  assert.equal((await snapshot.readFile('game.png')).truncated, true);
  await assert.rejects(snapshot.readBytes!('game.png'), { code: 'FILE_TOO_LARGE' });
});
