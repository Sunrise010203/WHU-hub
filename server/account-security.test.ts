import test from 'node:test';
import assert from 'node:assert/strict';
import { accountHttpFixture, accountRoot as root } from './account-test-support';
import { createApp } from './app';

test('security entry returns only the current portal account and fixed native-session URLs without dispatching a write', async t => {
  const f = await accountHttpFixture(); t.after(() => f.app.close());
  const alice = await f.login(), bob = await f.login('bob'), before = f.calls.length;
  for (const [headers, account] of [[alice, { id: 1, login: 'alice' }], [bob, { id: 2, login: 'bob' }]] as const) {
    const response = await f.app.inject({ url: root + '/security', headers });
    assert.equal(response.statusCode, 200, response.body);
    assert.equal(response.headers['cache-control'], 'no-store, private'); assert.equal(response.headers.vary, 'Cookie');
    assert.deepEqual(response.json(), { account, authentication: 'native-session', native: {
      applicationsUrl: 'http://localhost:4780/user/settings/applications',
      securityUrl: 'http://localhost:4780/user/settings/security',
      sessionsUrl: 'http://localhost:4780/user/settings/security/sessions',
    } });
  }
  assert.ok(f.calls.slice(before).every(call => call === 'GET /api/v1/user')); assert.equal(f.writes, 0);
});

test('security entry requires authentication and the read flag, but is independent of write and maintenance flags', async t => {
  for (const env of [{ WEB_ACCOUNT_ENABLED: 'false', WEB_ACCOUNT_WRITE_ENABLED: 'false' }, { WEB_ACCOUNT_WRITE_ENABLED: 'false' }, { MAINTENANCE_MODE: 'true' }]) {
    const f = await accountHttpFixture(env); t.after(() => f.app.close());
    assert.equal((await f.app.inject(root + '/security')).statusCode, 401);
    const headers = await f.login(), response = await f.app.inject({ url: root + '/security', headers });
    assert.equal(response.statusCode, env.WEB_ACCOUNT_ENABLED === 'false' ? 503 : 200, response.body); assert.equal(f.writes, 0);
  }
  const demo = await createApp({ env: { MODE: 'demo', NODE_ENV: 'test', WEB_ACCOUNT_ENABLED: 'true' }, staticRoot: false }); t.after(() => demo.close());
  const initial = await demo.inject('/api/portal/v1/me'), cookie = String(initial.headers['set-cookie']).split(';')[0];
  const login = await demo.inject({ method: 'POST', url: '/auth/demo', headers: { cookie, origin: 'http://127.0.0.1:4180', 'x-csrf-token': initial.json().csrfToken }, payload: { login: 'lin' } });
  const response = await demo.inject({ url: root + '/security', headers: { cookie: String(login.headers['set-cookie']).split(';')[0] } });
  assert.equal(response.statusCode, 422); assert.equal(response.json().error.code, 'UNSUPPORTED_ACCOUNT');
});

test('security entry rejects query and body targets and does not disclose entry data after upstream authentication fails', async t => {
  const f = await accountHttpFixture(); t.after(() => f.app.close()); const headers = await f.login();
  for (const query of ['userId=2', 'url=https%3A%2F%2Fevil.invalid', 'returnTo=%2Fadmin', 'token=caller-token']) {
    assert.equal((await f.app.inject({ url: root + '/security?' + query, headers })).statusCode, 400, query);
  }
  assert.equal((await f.app.inject({ method: 'GET', url: root + '/security', headers, payload: { userId: 2 } })).statusCode, 400);
  f.controls.userStatus = 401;
  const rejected = await f.app.inject({ url: root + '/security', headers });
  assert.equal(rejected.statusCode, 401); assert.equal(rejected.json().native, undefined); assert.equal(f.writes, 0);
});
