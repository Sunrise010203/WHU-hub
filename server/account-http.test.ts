import test from 'node:test';
import assert from 'node:assert/strict';
import { accountHttpFixture, accountRoot as root } from './account-test-support';
import { createApp } from './app';

test('account routes require login, are default off and cannot simulate native account changes in Demo', async t => {
  const f = await accountHttpFixture({ WEB_ACCOUNT_ENABLED: 'false', WEB_ACCOUNT_WRITE_ENABLED: 'false' }); t.after(() => f.app.close());
  assert.equal((await f.app.inject(root + '/profile')).statusCode, 401);
  const headers = await f.login();
  assert.equal((await f.app.inject({ url: root + '/profile', headers })).statusCode, 503);
  assert.equal((await f.app.inject({ method: 'PATCH', url: root + '/profile', headers, payload: {} })).statusCode, 503);
  const demo = await createApp({ env: { MODE: 'demo', NODE_ENV: 'test', WEB_ACCOUNT_ENABLED: 'true' }, staticRoot: false }); t.after(() => demo.close());
  const initial = await demo.inject('/api/portal/v1/me'), cookie = String(initial.headers['set-cookie']).split(';')[0];
  const login = await demo.inject({ method: 'POST', url: '/auth/demo', headers: { cookie, origin: 'http://127.0.0.1:4180', 'x-csrf-token': initial.json().csrfToken }, payload: { login: 'lin' } });
  assert.equal((await demo.inject({ url: root + '/profile', headers: { cookie: String(login.headers['set-cookie']).split(';')[0] } })).statusCode, 422);
});
test('account profile round trip is own-only, private/no-store and rejects query/credential field injection', async t => {
  const f = await accountHttpFixture(); t.after(() => f.app.close()); const headers = await f.login(), bob = await f.login('bob');
  const before = await f.app.inject({ url: root + '/profile', headers });
  assert.equal(before.statusCode, 200, before.body); assert.equal(before.headers['cache-control'], 'no-store, private'); assert.equal(before.headers.vary, 'Cookie');
  assert.equal(before.json().email, undefined); assert.equal(before.json().is_admin, undefined);
  const request = { method: 'PATCH' as const, url: root + '/profile', payload: { expectedRevision: before.json().revision, changes: { fullName: 'Updated Alice' }, confirm: true } };
  assert.equal((await f.app.inject({ ...request, headers: { cookie: headers.cookie, origin: headers.origin } })).statusCode, 403);
  const updated = await f.app.inject({ ...request, headers }); assert.equal(updated.statusCode, 200, updated.body); assert.equal(updated.json().fullName, 'Updated Alice');
  assert.equal((await f.app.inject({ url: root + '/profile', headers: bob })).json().fullName, 'bob');
  assert.equal((await f.app.inject({ url: root + '/profile?login=bob', headers })).statusCode, 400);
  assert.equal((await f.app.inject({ ...request, headers, payload: { ...request.payload, changes: { email: 'forbidden@example.invalid' } } })).statusCode, 400);
  assert.equal((await f.app.inject({ ...request, headers })).statusCode, 409); assert.equal(f.writes, 1);
});
test('read-only flag and maintenance block writes without dispatch; key pagination/IDs and bodies are strict', async t => {
  for (const env of [{ WEB_ACCOUNT_WRITE_ENABLED: 'false' }, { MAINTENANCE_MODE: 'true' }]) {
    const f = await accountHttpFixture(env); t.after(() => f.app.close()); const headers = await f.login();
    assert.equal((await f.app.inject({ method: 'PATCH', url: root + '/profile', headers, payload: {} })).statusCode, 503); assert.equal(f.writes, 0);
    assert.equal((await f.app.inject({ url: root + '/profile', headers })).statusCode, 200);
  }
  const f = await accountHttpFixture(); t.after(() => f.app.close()); const headers = await f.login();
  for (const suffix of ['/keys/ssh?page=0', '/keys/ssh?limit=100', '/keys/ssh?owner=bob', '/keys/gpg?page=1&page=2', '/keys/other']) assert.equal((await f.app.inject({ url: root + suffix, headers })).statusCode, 400, suffix);
  for (const id of ['01', '-1', '1e3', '9007199254740992']) assert.equal((await f.app.inject({ method: 'DELETE', url: root + '/keys/ssh/' + id, headers, payload: {} })).statusCode, 400);
  assert.equal((await f.app.inject({ method: 'GET', url: root + '/keys/ssh', headers, payload: { owner: 'bob' } })).statusCode, 400);
  assert.equal((await f.app.inject({ method: 'POST', url: root + '/keys/ssh', headers, payload: { publicKey: '-----BEGIN OPENSSH PRIVATE KEY-----secret', confirm: true } })).statusCode, 400);
});
