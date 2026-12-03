import test from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import { GiteaAdapter } from './gitea';
import { PortalError } from './domain';
import { homeHighlightsRoutes } from './home-highlights';
import { PublicationReviewStore } from './publication-review-store';
import type { HomeHighlights } from '../shared/home-highlights';

const route = '/api/portal/v1/discovery/home-highlights';
const identity = { user: { id: 10, login: 'reader', name: 'Reader' }, accessToken: 'reader-only' };
const owner = { id: 1, login: 'author' };
const sha = (id: number) => id.toString(16).padStart(40, '0');

function fixture(options: { hideOnRecheck?: number; fail?: number; anonymous?: boolean } = {}) {
  const reads = new Map<number, number>(), stars = new Map([[1, 1], [2, 2], [3, 2], [4, 0], [5, 3], [6, 4], [7, 9], [8, 9], [9, 9], [10, 9], [11, 9], [12, 9]]);
  const adapter = new GiteaAdapter({ giteaUrl: 'http://127.0.0.1:3180', portalOrigin: 'http://127.0.0.1:4180', clientId: 'test', clientSecret: 'test' }, async (url, init) => {
    const match = /^\/api\/v1\/repositories\/(\d+)$/.exec(new URL(String(url)).pathname);
    if (!match) throw Error('Unexpected request');
    assert.equal(new Headers(init?.headers).get('authorization'), 'Bearer reader-only');
    const id = Number(match[1]), count = (reads.get(id) ?? 0) + 1;
    reads.set(id, count);
    if (id === options.fail) return new Response(null, { status: 500 });
    if (id === 7) return new Response(null, { status: 404 });
    return Response.json({ id, name: 'repo-' + id, owner: { login: 'author' }, archived: true,
      private: id === 8 || id === options.hideOnRecheck && count >= 2, stars_count: stars.get(id) ?? 0, permissions: { pull: true } });
  });
  const store = new PublicationReviewStore(':memory:');
  const base = (repoId: number) => ({ repoId, repository: 'author/repo-' + repoId, applicant: owner, branch: 'main', commit: sha(repoId) });
  for (const id of [1, 2, 3, 4, 5, 6, 7, 8, 9]) {
    const pending = store.submit(base(id));
    store.transition(store.transition(pending, 'approved', identity.user), 'published', identity.user);
  }
  store.saveSuspension(9, { repoId: 9, private: false, archived: true, state: 'suspended' });
  store.submit(base(10));
  const old = base(1);
  store.transition(store.submit({ ...old, commit: sha(11), source: { repoId: 11, repository: 'author/repo-11', branch: 'main', baseCommit: old.commit } }), 'approved', identity.user);
  for (const id of [1, 3, 4, 4, 5, 6, 7, 8, 9, 10, 11, 12]) store.recordZipDownload(id);
  const app = Fastify();
  app.setErrorHandler((error, _request, reply) => reply.code(error instanceof PortalError ? error.status : 500).send());
  app.addHook('onClose', async () => store.close());
  homeHighlightsRoutes(app, adapter, async () => {
    if (options.anonymous) throw new PortalError(401, 'LOGIN_REQUIRED', 'login');
    return identity;
  }, store);
  return { app, store, reads, stars };
}

test('home highlights filters before ranking and uses only published fixed versions and live Gitea Stars', async t => {
  const f = fixture();
  t.after(() => f.app.close());
  const response = await f.app.inject(route);
  assert.equal(response.statusCode, 200);
  assert.equal(response.headers['cache-control'], 'no-store, private');
  const data = response.json<HomeHighlights>();
  const byApproval = [1, 2, 3, 4, 5, 6].sort((a, b) => Date.parse(f.store.discoveryPublication(b)!.approvedAt!) - Date.parse(f.store.discoveryPublication(a)!.approvedAt!) || a - b);
  assert.deepEqual(data.recommended.map(row => row.id), byApproval.slice(0, 5));
  assert.deepEqual(data.mostStarred.map(row => [row.id, row.stars]), [[6, 4], [5, 3], [2, 2], [3, 2], [1, 1]]);
  assert.deepEqual(data.mostDownloaded.map(row => [row.id, row.downloads]), [[4, 2], [1, 1], [3, 1], [5, 1], [6, 1]]);
  assert.equal(data.mostStarred.find(row => row.id === 1)?.commit, sha(1));
  assert.ok([...data.recommended, ...data.mostStarred, ...data.mostDownloaded].every(row => row.id <= 6));
  assert.doesNotMatch(response.body, /repo-(?:7|8|9|10|11|12)\b/);
  assert.deepEqual([...f.reads.keys()].sort((a, b) => a - b), [1, 2, 3, 4, 5, 6, 7, 8]);
  f.stars.set(6, 0);
  assert.deepEqual((await f.app.inject(route)).json<HomeHighlights>().mostStarred.map(row => row.id), [5, 2, 3, 1]);
});

test('home highlights drops a newly private finalist before returning its metadata', async t => {
  const f = fixture({ hideOnRecheck: 6 });
  t.after(() => f.app.close());
  const response = await f.app.inject(route);
  assert.equal(response.statusCode, 200);
  assert.doesNotMatch(response.body, /repo-6\b/);
  assert.equal(response.json<HomeHighlights>().recommended.length, 5);
});

test('home highlights rejects anonymous and upstream errors instead of giving an incomplete public ranking', async t => {
  const anonymous = fixture({ anonymous: true }), failing = fixture({ fail: 5 });
  t.after(async () => { await anonymous.app.close(); await failing.app.close(); });
  assert.equal((await anonymous.app.inject(route)).statusCode, 401);
  assert.deepEqual([...anonymous.reads], []);
  assert.equal((await failing.app.inject(route)).statusCode, 502);
});
