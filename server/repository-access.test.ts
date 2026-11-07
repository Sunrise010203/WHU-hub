import test from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import { DemoAdapter } from './demo';
import { GiteaAdapter } from './gitea';
import { PortalError } from './domain';
import { repositoryAccessRoutes } from './repository-access';

const sha = 'a'.repeat(40), identity = { user: { id: 1, login: 'lin', name: 'Lin' }, accessToken: 'test-only' };
const config = { giteaUrl: 'http://127.0.0.1:3180/prefix', clientId: 'test', clientSecret: 'test', portalOrigin: 'http://127.0.0.1:4180' };
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jpP8AAAAASUVORK5CYII=', 'base64');
async function fixture(options: { wrongSha?: boolean; clone?: string; revoke?: boolean; content?: Buffer; size?: number; type?: string; anonymous?: boolean } = {}) {
  let reads = 0;
  const adapter = new GiteaAdapter(config, async url => {
    const path = new URL(String(url)).pathname;
    if (path.endsWith('/repositories/1')) { reads++; return Response.json({ id: 1, name: 'repo', owner: { login: 'lin' }, private: true, permissions: { pull: !options.revoke || reads < 2 } }); }
    if (path.includes('/git/commits/')) return Response.json({ sha: options.wrongSha ? 'b'.repeat(40) : sha });
    if (path.endsWith('/contents/logo.png')) { const content = options.content || png; return Response.json({ type: options.type || 'file', encoding: 'base64', size: options.size ?? content.length, content: content.toString('base64') }); }
    return Response.json({ id: 1, clone_url: options.clone || 'http://127.0.0.1:3180/prefix/lin/repo.git', ssh_url: 'git@127.0.0.1:lin/repo.git' });
  });
  const app = Fastify(); app.setErrorHandler((error, _request, reply) => { if (error instanceof PortalError) reply.code(error.status).send({ code: error.code }); else reply.code(500).send({ code: 'TEST_UNEXPECTED' }); });
  repositoryAccessRoutes(app, adapter, async () => { if (options.anonymous) throw new PortalError(401, 'LOGIN_REQUIRED', 'login'); return identity; });
  return app;
}
test('clone/archive metadata uses an authorized fixed revision and trusted installation prefix, never tokens', async t => {
  const app = await fixture(); t.after(() => app.close());
  const response = await app.inject(`/api/portal/v1/repos/1/access?commit=${sha}`); assert.equal(response.statusCode, 200);
  const data = response.json(); assert.equal(data.httpUrl, config.giteaUrl + '/lin/repo.git'); assert.equal(data.archiveUrl, config.giteaUrl + `/lin/repo/archive/${sha}.zip`); assert.equal(data.nativeLoginRequired, true); assert.equal(data.sshUrl, 'git@127.0.0.1:lin/repo.git'); assert.ok(!response.body.includes('test-only'));
});
test('clone metadata rejects wrong SHA, foreign hosts, URL credentials and token query strings', async () => {
  for (const options of [{ wrongSha: true }, { clone: 'https://other.invalid/lin/repo.git' }, { clone: 'http://user:pass@127.0.0.1:3180/prefix/lin/repo.git' }, { clone: config.giteaUrl + '/lin/repo.git?token=secret' }]) {
    const app = await fixture(options); try { assert.equal((await app.inject(`/api/portal/v1/repos/1/access?commit=${sha}`)).statusCode, 502); } finally { await app.close(); }
  }
});
test('anonymous users and revoked readers cannot obtain clone information or project images', async () => {
  for (const path of ['access', 'image']) for (const options of [{ anonymous: true }, { revoke: true }]) {
    const app = await fixture(options); try { assert.equal((await app.inject(`/api/portal/v1/repos/1/${path}?commit=${sha}&path=logo.png`)).statusCode, options.anonymous ? 401 : 404); } finally { await app.close(); }
  }
});
test('project raster images are version pinned, bounded, signature checked and private', async t => {
  const app = await fixture(); t.after(() => app.close()); const response = await app.inject(`/api/portal/v1/repos/1/image?commit=${sha}&path=logo.png`);
  assert.equal(response.statusCode, 200); assert.equal(response.headers['content-type'], 'image/png'); assert.equal(response.headers['cache-control'], 'no-store, private'); assert.equal(response.headers['x-content-type-options'], 'nosniff'); assert.deepEqual(response.rawPayload, png);
  assert.equal((await app.inject(`/api/portal/v1/repos/1/image?commit=${sha}&path=evil.svg`)).statusCode, 422);
});
test('image responses reject HTML disguises, symlinks and oversized metadata', async () => {
  for (const [options, expected] of [[{ content: Buffer.from('<script>alert(1)</script>') }, 422], [{ size: 1024 * 1024 + 1 }, 413], [{ type: 'symlink' }, 502]] as const) {
    const app = await fixture(options); try { assert.equal((await app.inject(`/api/portal/v1/repos/1/image?commit=${sha}&path=logo.png`)).statusCode, expected); } finally { await app.close(); }
  }
});
test('demo repositories explicitly have no real clone or archive capability', async t => {
  const app = Fastify(); t.after(() => app.close()); repositoryAccessRoutes(app, new DemoAdapter(), async () => identity);
  const response = await app.inject(`/api/portal/v1/repos/1/access?commit=${sha}`); assert.equal(response.statusCode, 200); assert.equal(response.json().available, false); assert.equal(response.json().archiveUrl, undefined);
});
