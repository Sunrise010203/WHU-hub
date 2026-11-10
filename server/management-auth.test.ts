import test from 'node:test';
import assert from 'node:assert/strict';
import { loginScopes, managementFlags, requireManagementGrant } from './management-auth';
import { OAUTH_SCOPES } from './gitea';

test('management writes stay default off; incompatible flags fail startup', () => {
  assert.deepEqual(Object.values(managementFlags({})), [false, false, false, false]);
  assert.deepEqual(loginScopes({}), OAUTH_SCOPES);
  for (const name of ['WEB_RELEASE_PUBLISH_ENABLED', 'WEB_NOTIFICATION_WRITE_ENABLED', 'WEB_ORGANIZATION_WRITE_ENABLED', 'WEB_FORK_MERGE_ENABLED']) {
    assert.throws(() => managementFlags({ [name]: '1' })); assert.throws(() => managementFlags({ [name]: 'true' }));
  }
});
test('exact old and new grants coexist without redundant or broader scopes', () => {
  const env = { WEB_NOTIFICATIONS_ENABLED: 'true', WEB_NOTIFICATION_WRITE_ENABLED: 'true', WEB_ORGANIZATION_READ_ENABLED: 'true', WEB_ORGANIZATION_WRITE_ENABLED: 'true' };
  const scopes = loginScopes(env); assert.deepEqual(scopes, ['write:user', 'write:repository', 'write:issue', 'write:organization', 'write:notification']);
  const identity = { user: { id: 1, login: 'alice', name: 'Alice' }, oauthScopes: scopes };
  requireManagementGrant(identity, 'read:notification'); requireManagementGrant(identity, 'write:notification'); requireManagementGrant(identity, 'write:organization');
  for (const values of [OAUTH_SCOPES, [...scopes, 'sudo'], [...scopes, 'read:organization'], scopes.slice(1), [...scopes, scopes[0]]]) assert.throws(() => requireManagementGrant({ ...identity, oauthScopes: values }, 'write:notification'));
  requireManagementGrant({ ...identity, oauthScopes: [...OAUTH_SCOPES, 'read:notification'] }, 'read:notification');
});
