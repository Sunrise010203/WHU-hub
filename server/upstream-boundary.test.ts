import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { setTimeout as delay } from 'node:timers/promises';
import { createApp } from './app';
import { GiteaAdapter } from './gitea';

const env = { MODE: 'gitea', NODE_ENV: 'test', GITEA_URL: 'https://git.invalid', GITEA_CLIENT_ID: 'fixture-client', GITEA_CLIENT_SECRET: 'PRIVATE-CLIENT-SENTINEL' };
const config = { giteaUrl: env.GITEA_URL, clientId: env.GITEA_CLIENT_ID, clientSecret: env.GITEA_CLIENT_SECRET, portalOrigin: 'http://127.0.0.1:4180' };
const identity = { user: { id: 1, login: 'fixture', name: 'fixture' }, accessToken: 'PRIVATE-TOKEN-SENTINEL' };
const limit = 64 * 1024;

test('Gitea cancels rejected response bodies without reading them or changing public errors', async () => {
  for (const [status, code] of [[302, 'UPSTREAM_REDIRECT'], [401, 'SESSION_EXPIRED'], [403, 'NOT_FOUND'], [404, 'NOT_FOUND'], [429, 'UPSTREAM_BUSY'], [405, 'COLLABORATION_CONFLICT'], [409, 'COLLABORATION_CONFLICT'], [400, 'UPSTREAM_VALIDATION'], [422, 'UPSTREAM_VALIDATION'], [500, 'UPSTREAM_ERROR']] as const) {
    let cancelled = false, pulls = 0;
    const body = new ReadableStream<Uint8Array>({ pull() { pulls++; }, cancel() { cancelled = true; } }, { highWaterMark: 0 });
    const adapter = new GiteaAdapter(config, async (_url, init) => {
      assert.equal(init?.redirect, 'manual'); assert.equal(new Headers(init?.headers).get('authorization'), `Bearer ${identity.accessToken}`);
      return new Response(body, { status, headers: { location: 'https://untrusted.invalid/PRIVATE-LOCATION-SENTINEL' } });
    });
    try {
      await assert.rejects(adapter.request('/api/v1/user', identity), (e: any) => e.code === code && !/PRIVATE-|untrusted/.test(e.message));
      assert.equal(cancelled, true, `status ${status} left its body open`); assert.equal(pulls, 0);
    } finally { await body.cancel(); }
  }
});

test('failed Gitea body cancellation cannot replace session/access/conflict errors', async () => {
  for (const [status, code] of [[401, 'SESSION_EXPIRED'], [403, 'NOT_FOUND'], [409, 'COLLABORATION_CONFLICT']] as const) {
    let cancelled = false;
    const body = new ReadableStream<Uint8Array>({ cancel() { cancelled = true; throw new Error('PRIVATE-CANCEL-SENTINEL'); } });
    const adapter = new GiteaAdapter(config, async () => new Response(body, { status }));
    await assert.rejects(adapter.request('/api/v1/user', identity), (e: any) => e.code === code && !e.message.includes('PRIVATE-'));
    assert.equal(cancelled, true);
  }
});

test('successful Gitea bodies and the narrow raw404 exception remain readable', async () => {
  const adapter = new GiteaAdapter(config, async url => String(url).endsWith('/subscription') ? Response.json({ subscribed: false }, { status: 404 }) : Response.json({ id: 1 }));
  assert.deepEqual((await adapter.request('/api/v1/user', identity)).data, { id: 1 });
  const absent = await adapter.readRepositoryWatch(identity, { owner: 'fixture', name: 'repo' });
  assert.equal(absent.status, 404); assert.deepEqual(absent.data, { subscribed: false });
});

test('oversized advertised readiness body is cancelled before reading and its generic failure is shared/cached', async t => {
  let calls = 0, cancelled = false, pulls = 0;
  const body = new ReadableStream<Uint8Array>({ pull(controller) { pulls++; controller.enqueue(Buffer.from('{"status":"pass","private":"PRIVATE-HEALTH-SENTINEL"}')); controller.close(); }, cancel() { cancelled = true; } }, { highWaterMark: 0 });
  const app = await createApp({ env, staticRoot: false, fetch: async () => { calls++; return new Response(body, { headers: { 'content-length': String(limit + 1) } }); } });
  t.after(() => app.close());
  for (const r of await Promise.all([app.inject('/ready'), app.inject('/ready')])) {
    assert.equal(r.statusCode, 503); assert.deepEqual(r.json(), { status: 'not-ready' }); assert.equal(r.headers['cache-control'], 'no-store'); assert.equal(r.headers['set-cookie'], undefined);
    assert.equal(r.body.includes('PRIVATE-'), false);
  }
  assert.equal((await app.inject('/ready')).statusCode, 503); assert.equal(calls, 1); assert.equal(cancelled, true); assert.equal(pulls, 0);
});

for (const length of [undefined, '1']) test(`readiness bounds streamed bytes with ${length ? 'dishonest' : 'missing'} Content-Length`, async t => {
  let chunks = 0, cancelled = false;
  const body = new ReadableStream<Uint8Array>({
    pull(controller) { chunks++; if (chunks <= 8) controller.enqueue(Buffer.alloc(32 * 1024, ' ')); else { controller.enqueue(Buffer.from('{"status":"pass"}')); controller.close(); } },
    cancel() { cancelled = true; }
  }, { highWaterMark: 0 });
  const app = await createApp({ env, staticRoot: false, fetch: async () => new Response(body, { headers: length ? { 'content-length': length } : {} }) }); t.after(() => app.close());
  const r = await app.inject('/ready'); assert.equal(r.statusCode, 503); assert.deepEqual(r.json(), { status: 'not-ready' });
  assert.equal(cancelled, true); assert.equal(chunks, 3);
});

test('health response exactly at the byte limit is accepted without truncation', async t => {
  const json = '{"status":"pass"}', body = json + ' '.repeat(limit - Buffer.byteLength(json));
  const app = await createApp({ env, staticRoot: false, fetch: async () => new Response(body, { headers: { 'content-length': String(limit) } }) }); t.after(() => app.close());
  assert.equal((await app.inject('/ready')).statusCode, 200);
});

test('bounded health JSON preserves UTF-8 BOM decoding and counts multibyte content in bytes', async t => {
  for (const oversized of [false, true]) {
    const body = '\ufeff' + JSON.stringify({ status: 'pass', detail: '中'.repeat(oversized ? 24 * 1024 : 100) });
    const app = await createApp({ env, staticRoot: false, fetch: async () => new Response(body) }); t.after(() => app.close());
    assert.equal((await app.inject('/ready')).statusCode, oversized ? 503 : 200);
  }
});

test('rejected native HTTP responses close their owned stream and never follow a redirect', { timeout: 5000 }, async t => {
  let closed!: () => void, unexpected = 0;
  const observedClose = new Promise<void>(resolve => { closed = resolve; });
  const server = createServer((req, res) => {
    if (req.url !== '/api/v1/user') { unexpected++; res.end('unexpected'); return; }
    assert.equal(req.headers.authorization, `Bearer ${identity.accessToken}`);
    res.writeHead(302, { location: '/must-not-follow', 'content-type': 'text/plain' }); res.write('PRIVATE-UPSTREAM-SENTINEL');
    const timer = setInterval(() => res.write('x'), 20);
    res.on('close', () => { clearInterval(timer); closed(); });
  });
  t.after(async () => { server.closeAllConnections(); await new Promise<void>((resolve, reject) => server.close(e => e ? reject(e) : resolve())); });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const address = server.address(); assert.ok(address && typeof address !== 'string');
  const adapter = new GiteaAdapter({ ...config, giteaUrl: `http://127.0.0.1:${address.port}` });
  await assert.rejects(adapter.request('/api/v1/user', identity), (e: any) => e.code === 'UPSTREAM_REDIRECT' && !e.message.includes('PRIVATE-'));
  assert.equal(await Promise.race([observedClose.then(() => true), delay(1500).then(() => false)]), true, 'rejected HTTP body continued streaming');
  assert.equal(unexpected, 0);
});
