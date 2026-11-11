import test from 'node:test';
import assert from 'node:assert/strict';
import { accountHttpFixture } from './account-test-support';
import { lifecycleConfig } from './repository-lifecycle';
import { refManagementEnabled } from './ref-management';
import { createApp } from './app';

test('new version flags are strict/default off and binary/org writes require their base capabilities', async () => {
  assert.equal(refManagementEnabled({}), false); assert.throws(() => refManagementEnabled({ WEB_REF_MANAGEMENT_ENABLED: 'yes' }));
  assert.throws(() => lifecycleConfig({ WEB_ORGANIZATION_TRANSFER_ENABLED: 'true' }));
  assert.throws(() => lifecycleConfig({ WEB_ORGANIZATION_TRANSFER_ENABLED: '1' }));
  await assert.rejects(createApp({ env: { MODE: 'demo', NODE_ENV: 'test', WEB_BINARY_WRITE_ENABLED: 'true' }, staticRoot: false }), /requires WEB_WRITE_ENABLED/);
});
test('new write routes are default off; maintenance and CSRF apply even before feature-specific validation', async t => {
  const routes = ['/repos/1/binary-changes', '/repos/1/refs/manage', '/repos/1/transfer-organization'];
  for (const maintenance of [false, true]) {
    const f = await accountHttpFixture({ MAINTENANCE_MODE: String(maintenance) }); t.after(() => f.app.close()); const headers = await f.login();
    for (const route of routes) {
      const url = '/api/portal/v1' + route, result = await f.app.inject({ method: 'POST', url, headers, payload: {} });
      assert.equal(result.statusCode, 503, result.body); if (maintenance) assert.equal(result.json().error.code, 'MAINTENANCE');
      assert.equal((await f.app.inject({ method: 'POST', url, headers: { cookie: headers.cookie }, payload: {} })).statusCode, 403);
    }
  }
});
