import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { DatabaseSync } from 'node:sqlite';
import { createApp } from './app';
import { createBackup, restoreBackup } from '../scripts/offline-backup';
import { preflight } from '../scripts/production-preflight';

test('readiness uses the public health check even when version requires sign-in, sharing one in-flight check', async t => {
  const calls: string[] = [];
  const app = await createApp({ env: { MODE: 'gitea', GITEA_URL: 'https://git.invalid', GITEA_CLIENT_ID: 'fake', GITEA_CLIENT_SECRET: 'fake' }, fetch: async (url, init) => {
    calls.push(String(url));
    assert.equal(init?.redirect, 'error'); assert.ok(init?.signal);
    assert.equal(init?.headers, undefined);
    return String(url).endsWith('/api/healthz') ? Response.json({ status: 'pass', checks: { 'database:ping': [{ status: 'pass' }] } }) : Response.json({ message: 'Only signed in user is allowed' }, { status: 403 });
  }, staticRoot: false }); t.after(() => app.close());
  const replies = await Promise.all([app.inject('/ready'), app.inject('/ready')]);
  for (const reply of replies) { assert.equal(reply.statusCode, 200); assert.deepEqual(reply.json(), { status: 'ready' }); }
  assert.deepEqual(calls, ['https://git.invalid/api/healthz']);
});

for (const [label, response] of [
  ['failed check', () => Response.json({ status: 'fail' })],
  ['login HTML', () => new Response('<html>sign in</html>')],
  ['unrelated JSON', () => Response.json({ version: '28.2.0' })],
  ['non-OK health', () => Response.json({ status: 'pass' }, { status: 503 })],
  ['redirect', () => new Response(null, { status: 302, headers: { location: '/user/login' } })],
] as const) test(`readiness never treats ${label} as healthy`, async t => {
  const app = await createApp({ env: { MODE: 'gitea', GITEA_URL: 'https://git.invalid', GITEA_CLIENT_ID: 'fake', GITEA_CLIENT_SECRET: 'fake' }, fetch: async () => response(), staticRoot: false }); t.after(() => app.close());
  assert.equal((await app.inject('/ready')).statusCode, 503);
});

test('liveness is separate from bounded Gitea readiness; private metrics omit URLs, user ids and tokens', async t => {
  let calls = 0;
  const app = await createApp({ env: { MODE: 'gitea', GITEA_URL: 'https://git.invalid', GITEA_CLIENT_ID: 'fake', GITEA_CLIENT_SECRET: 'fake', METRICS_TOKEN: 'm'.repeat(40) }, fetch: async () => { calls++; throw new Error('internal-secret-host-error'); }, staticRoot: false }); t.after(() => app.close());
  assert.equal((await app.inject('/health')).statusCode, 200);
  for (let i = 0; i < 2; i++) { const ready = await app.inject('/ready'); assert.equal(ready.statusCode, 503); assert.ok(!ready.body.includes('internal')); }
  assert.equal(calls, 1);
  for (const headers of [{}, { authorization: 'Bearer wrong' }]) assert.equal((await app.inject({ url: '/metrics', headers })).statusCode, 404);
  await app.inject('/api/portal/v1/repos/998877?token=do-not-leak');
  const metrics = await app.inject({ url: '/metrics', headers: { authorization: `Bearer ${'m'.repeat(40)}` } });
  assert.equal(metrics.statusCode, 200); assert.match(metrics.body, /portal_http_requests_total/); assert.match(metrics.body, /repos\/:id/); assert.ok(!/998877|do-not-leak|Bearer|internal-secret/.test(metrics.body));
});

test('maintenance refuses writes and webhooks but keeps logout, liveness and reads available', async t => {
  const app = await createApp({ env: { MODE: 'demo', MAINTENANCE_MODE: 'true' }, staticRoot: false }); t.after(() => app.close());
  assert.equal((await app.inject('/health')).statusCode, 200); assert.equal((await app.inject('/ready')).statusCode, 503);
  const me = await app.inject('/api/portal/v1/me');
  for (const url of ['/auth/demo', '/api/portal/v1/repos', '/hooks/gitea']) assert.equal((await app.inject({ method: 'POST', url, headers: { cookie: String(me.headers['set-cookie']).split(';')[0], origin: 'http://127.0.0.1:4180', 'x-csrf-token': me.json().csrfToken }, payload: {} })).statusCode, 503);
  const logout = await app.inject({ method: 'POST', url: '/auth/logout', headers: { cookie: String(me.headers['set-cookie']).split(';')[0], origin: 'http://127.0.0.1:4180', 'x-csrf-token': me.json().csrfToken } });
  assert.equal(logout.statusCode, 200);
});

test('offline backup restores a fresh isolated tree and rejects live-copy confirmation, overlap and overwrite', async t => {
  const root = await mkdtemp(join(tmpdir(), 'ops-backup-')); t.after(() => rm(root, { recursive: true, force: true }));
  const source = join(root, 'source'), output = join(root, 'backup'), recovered = join(root, 'restore'); await mkdir(source); await mkdir(join(source, 'empty')); await writeFile(join(source, 'test.db'), 'offline sqlite fixture');
  await assert.rejects(createBackup({ portal: source }, output, false));
  await assert.rejects(createBackup({ portal: source }, join(source, 'nested'), true));
  assert.equal((await createBackup({ portal: source }, output, true)).files, 1);
  assert.equal((await restoreBackup(output, recovered)).files, 1);
  assert.equal(await readFile(join(recovered, 'portal/test.db'), 'utf8'), 'offline sqlite fixture');
  await assert.rejects(restoreBackup(output, recovered));
  await writeFile(join(output, 'portal/test.db'), 'corrupt');
  await assert.rejects(restoreBackup(output, join(root, 'bad-restore')));
});

test('restore rejects traversal and symlinked source roots before creating a target', async t => {
  const root = await mkdtemp(join(tmpdir(), 'ops-path-')); t.after(() => rm(root, { recursive: true, force: true }));
  const source = join(root, 'source'), output = join(root, 'backup'); await mkdir(source); await writeFile(join(source, 'a.txt'), 'x'); await createBackup({ portal: source }, output, true);
  const manifestPath = join(output, 'manifest.json'), manifest = JSON.parse(await readFile(manifestPath, 'utf8')); manifest.files[0].path = '../outside'; await writeFile(manifestPath, JSON.stringify(manifest));
  await assert.rejects(restoreBackup(output, join(root, 'traversal')));
  const linked = join(root, 'linked');
  // Directory junctions do not require Windows developer-mode symlink privileges.
  await symlink(source, linked, process.platform === 'win32' ? 'junction' : 'dir');
  await assert.rejects(createBackup({ portal: linked }, join(root, 'linked-backup'), true));
});

test('offline SQLite fixture remains queryable after checksum-verified restore', async t => {
  const root = await mkdtemp(join(tmpdir(), 'ops-sqlite-')); t.after(() => rm(root, { recursive: true, force: true }));
  const source = join(root, 'data'), backup = join(root, 'backup'), recovery = join(root, 'recovery'); await mkdir(source);
  const db = new DatabaseSync(join(source, 'fixture.sqlite'));
  db.exec("PRAGMA journal_mode=WAL; CREATE TABLE recovery_fixture(id INTEGER PRIMARY KEY, value TEXT); INSERT INTO recovery_fixture VALUES(1,'isolated recovery proof')"); db.close();
  await createBackup({ portal: source }, backup, true); await restoreBackup(backup, recovery);
  const restored = new DatabaseSync(join(recovery, 'portal/fixture.sqlite'));
  try { assert.equal((restored.prepare('SELECT value FROM recovery_fixture WHERE id=1').get() as { value: string }).value, 'isolated recovery proof'); assert.equal(Object.values(restored.prepare('PRAGMA integrity_check').get()!)[0], 'ok'); } finally { restored.close(); }
});

test('production preflight reports checks only, fails incomplete config, and never prints secrets', () => {
  const result = preflight({ NODE_ENV: 'production', MODE: 'gitea', GITEA_CLIENT_SECRET: 'super-secret-value' });
  assert.equal(result.ok, false); assert.ok(!JSON.stringify(result).includes('super-secret-value'));
  const valid = { NODE_ENV: 'production', MODE: 'gitea', PORTAL_ORIGIN: 'https://forge.example.edu', GITEA_URL: 'https://git.example.edu', GITEA_CLIENT_ID: 'id', GITEA_CLIENT_SECRET: 's'.repeat(32), SECURITY_DB_PATH: '/data/security.sqlite', CAMPUS_DB_PATH: '/data/campus.sqlite', METRICS_TOKEN: 'm'.repeat(40), MAINTENANCE_MODE: 'false', AGENT_ENABLED: 'false', PORTAL_IMAGE: `registry.invalid/portal@sha256:${'a'.repeat(64)}` };
  assert.equal(preflight(valid).ok, true);
  assert.equal(preflight({ ...valid, PAGES_ORIGIN: 'https://pages.example.edu', PAGES_READ_TOKEN: 'r'.repeat(40) }).ok, true);
  assert.equal(preflight({ ...valid, PAGES_ORIGIN: 'https://pages.example.edu', PAGES_READ_TOKEN: valid.GITEA_CLIENT_SECRET }).ok, false);
  for (const changes of [{ SECURITY_DB_PATH: '/app/public/db' }, { CAMPUS_DB_PATH: ':memory:' }, { PAGES_ORIGIN: 'https://forge.example.edu' }, { AGENT_ENABLED: 'true' }, { PORTAL_IMAGE: 'portal:latest' }, { METRICS_TOKEN: valid.GITEA_CLIENT_SECRET }]) assert.equal(preflight({ ...valid, ...changes }).ok, false);
});
