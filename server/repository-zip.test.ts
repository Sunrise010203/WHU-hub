import test from 'node:test';
import assert from 'node:assert/strict';
import { get } from 'node:http';
import Fastify from 'fastify';
import { zipSync } from 'fflate';
import { GiteaAdapter } from './gitea';
import { PortalError } from './domain';
import { repositoryAccessRoutes } from './repository-access';
import { PublicationReviewStore } from './publication-review-store';

const sha = 'a'.repeat(40), other = 'b'.repeat(40), api = '/api/portal/v1/repos/1';
const identity = { user: { id: 2, login: 'reader', name: 'Reader' }, accessToken: 'test-reader-grant' };
const giteaUrl = 'http://127.0.0.1:3180/prefix';
const archive = zipSync({ 'repo/fixture.txt': Buffer.from('fixed public content') });
const zipPath = api + '/zip?commit=' + sha;
const metaPath = api + '/access?commit=' + sha;
const validZip = () => new Response(archive, { headers: { 'content-type': 'application/octet-stream', 'content-length': String(archive.length) } });

function fixture(options: { response?: () => Response; private?: boolean; unpublished?: boolean; revoke?: boolean; anonymous?: boolean } = {}) {
  let requests = 0;
  const adapter = new GiteaAdapter({ giteaUrl, portalOrigin: 'http://127.0.0.1:4180', clientId: 'test', clientSecret: 'test' }, async (url, init) => {
    const path = new URL(String(url)).pathname;
    if (path === '/prefix/api/v1/repositories/1') return Response.json({
      id: 1, name: 'repo', owner: { login: 'owner' }, private: options.private === true, archived: true, permissions: { pull: !(options.revoke && requests) },
    });
    if (path === '/prefix/api/v1/repos/owner/repo/git/commits/' + sha) return Response.json({ sha });
    if (path === '/prefix/api/v1/repos/owner/repo/archive/' + sha + '.zip') {
      requests++;
      assert.equal(new Headers(init?.headers).get('authorization'), 'Bearer ' + identity.accessToken);
      assert.equal(init?.redirect, 'manual');
      return options.response?.() ?? validZip();
    }
    assert.equal(path, '/prefix/api/v1/repos/owner/repo');
    return Response.json({ id: 1, clone_url: giteaUrl + '/owner/repo.git' });
  });
  const store = new PublicationReviewStore(':memory:');
  if (!options.unpublished) {
    const pending = store.submit({ repoId: 1, repository: 'owner/repo', applicant: { id: 1, login: 'owner' }, branch: 'main', commit: sha });
    store.transition(store.transition(pending, 'approved', identity.user), 'published', identity.user);
  }
  const app = Fastify();
  app.setErrorHandler((error, _request, reply) => reply.code(error instanceof PortalError ? error.status : 500).send());
  app.addHook('onClose', async () => store.close());
  repositoryAccessRoutes(app, adapter, async () => {
    if (options.anonymous) throw new PortalError(401, 'LOGIN_REQUIRED', 'login');
    return identity;
  }, store);
  return { app, store, downloads: () => store.discoveryPublication(1)?.downloads ?? 0, requests: () => requests };
}

test('authorized fixed ZIP metadata stays same-origin and completed responses increment exactly once', async t => {
  const f = fixture();
  t.after(() => f.app.close());
  const { archiveUrl, httpUrl } = (await f.app.inject(metaPath)).json();
  assert.equal(archiveUrl, zipPath);
  assert.equal(httpUrl, giteaUrl + '/owner/repo.git');
  assert.equal(f.downloads(), 0);
  const origin = await f.app.listen({ host: '127.0.0.1', port: 0 });
  const pull = async () => {
    const response = await fetch(origin + zipPath);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('cache-control'), 'no-store, private');
    assert.match(response.headers.get('content-disposition')!, /^attachment/);
    assert.deepEqual(new Uint8Array(await response.arrayBuffer()), archive);
  };
  await pull();
  assert.equal(f.downloads(), 1);
  await Promise.all([pull(), pull()]);
  assert.equal(f.downloads(), 3);
});

test('private and unreviewed repositories retain their native download URL, never the counted path', async () => {
  for (const options of [{ private: true }, { unpublished: true }]) {
    const f = fixture(options);
    try {
      assert.equal((await f.app.inject(metaPath)).json().archiveUrl, giteaUrl + '/owner/repo/archive/' + sha + '.zip');
      assert.equal((await f.app.inject(zipPath)).statusCode, 404);
      assert.equal(f.requests(), 0);
    } finally { await f.app.close(); }
  }
});

test('HEAD, Range, wrong SHA, suspended access and anonymous access do not count', async t => {
  const f = fixture(), anonymous = fixture({ anonymous: true });
  t.after(async () => { await f.app.close(); await anonymous.app.close(); });
  assert.equal((await f.app.inject({ method: 'HEAD', url: zipPath })).statusCode, 404);
  assert.equal((await f.app.inject({ url: zipPath, headers: { range: 'bytes=0-3' } })).statusCode, 416);
  assert.equal((await f.app.inject(api + '/zip?commit=' + other)).statusCode, 404);
  assert.equal((await f.app.inject(api + '/zip?commit=main')).statusCode, 400);
  assert.equal((await anonymous.app.inject(zipPath)).statusCode, 401);
  f.store.saveSuspension(1, { repoId: 1, private: false, archived: true, state: 'suspending' });
  assert.equal((await f.app.inject(zipPath)).statusCode, 404);
  assert.equal(f.requests(), 0);
  assert.equal(anonymous.requests(), 0);
});

test('bad upstream responses and revoked readers do not count', async () => {
  for (const [options, status] of [
    [{ revoke: true }, 404],
    [{ response: () => new Response(null, { status: 403 }) }, 404],
    [{ response: () => new Response(null, { status: 302, headers: { location: 'http://example.invalid/' } }) }, 502],
    [{ response: () => new Response('<html>', { headers: { 'content-type': 'text/html' } }) }, 502],
    [{ response: () => new Response('<html>', { headers: { 'content-type': 'application/zip' } }) }, 502],
  ] as const) {
    const f = fixture(options);
    try {
      assert.equal((await f.app.inject(zipPath)).statusCode, status);
      assert.equal(f.downloads(), 0);
    } finally { await f.app.close(); }
  }
});

test('upstream ZIP truncation cannot complete the downstream response, with or without length', async () => {
  for (const headers of [
    { 'content-type': 'application/zip', 'content-length': String(archive.length) },
    { 'content-type': 'application/zip' },
  ]) {
    const f = fixture({ response: () => new Response(archive.slice(0, -8), { headers: new Headers(Object.entries(headers).filter((entry): entry is [string, string] => entry[1] !== undefined)) }) });
    try {
      const origin = await f.app.listen({ host: '127.0.0.1', port: 0 });
      await assert.rejects(async () => (await fetch(origin + zipPath)).arrayBuffer());
      assert.equal(f.downloads(), 0);
    } finally { await f.app.close(); }
  }
});

test('a real downstream socket disconnect cancels upstream without counting', { timeout: 8000 }, async t => {
  let cancel!: () => void;
  const cancelled = new Promise<void>(resolve => { cancel = resolve; });
  const f = fixture({ response: () => new Response(new ReadableStream({
    start(controller) { controller.enqueue(archive.slice(0, 20)); },
    cancel,
  }), { headers: { 'content-type': 'application/zip' } }) });
  t.after(() => f.app.close());
  const origin = await f.app.listen({ host: '127.0.0.1', port: 0 });
  await new Promise<void>((resolve, reject) => {
    get(origin + zipPath, response => {
      if (response.statusCode !== 200) { response.resume(); reject(new Error('ZIP response did not start')); return; }
      response.once('data', () => { response.destroy(); resolve(); });
    }).once('error', reject);
  });
  await cancelled;
  assert.equal(f.downloads(), 0);
});
