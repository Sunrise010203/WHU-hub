import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from './app';

const origin = 'http://127.0.0.1:4180';
test('all new write routes are independently disabled; enabled Demo never simulates writes', async t => {
  for (const enabled of [false, true]) {
    const flags = enabled ? { WEB_RELEASES_ENABLED: 'true', WEB_RELEASE_PUBLISH_ENABLED: 'true', WEB_NOTIFICATIONS_ENABLED: 'true', WEB_NOTIFICATION_WRITE_ENABLED: 'true', WEB_ORGANIZATION_READ_ENABLED: 'true', WEB_ORGANIZATION_WRITE_ENABLED: 'true', WEB_FORK_DIFF_ENABLED: 'true', WEB_FORK_MERGE_ENABLED: 'true' } : {};
    const app = await createApp({ env: { MODE: 'demo', NODE_ENV: 'test', PORTAL_ORIGIN: origin, ...flags }, staticRoot: false }); t.after(() => app.close());
    const first = await app.inject('/api/portal/v1/me'), cookie = String(first.headers['set-cookie']).split(';')[0];
    const login = await app.inject({ method: 'POST', url: '/auth/demo', headers: { cookie, origin, 'x-csrf-token': first.json().csrfToken }, payload: { login: 'lin' } });
    const headers = { cookie: String(login.headers['set-cookie']).split(';')[0], origin, 'x-csrf-token': login.json().csrfToken };
    for (const suffix of ['/orgs', '/orgs/lab/teams', '/org-invitations/12345678-1234-1234-1234-123456789abc/accept', '/notifications/7/read', '/repos/1/releases/1/publish', '/repos/1/pulls/1/fork-merge']) {
      const response = await app.inject({ method: 'POST', url: '/api/portal/v1' + suffix, headers, payload: {} }); assert.equal(response.statusCode, enabled ? 422 : 503, response.body);
      assert.equal((await app.inject({ method: 'POST', url: '/api/portal/v1' + suffix, headers: { cookie: headers.cookie, origin }, payload: {} })).statusCode, 403);
    }
    assert.deepEqual((await app.inject({ url: '/api/portal/v1/write-capabilities', headers })).json(), { releasePublish: false, notificationRead: false, organizationWrite: false, forkMerge: false });
  }
});
test('enabled organization writes request exact explicit write scopes and reject old/broader returned grants', async t => {
  for (const returned of ['write:user write:repository write:issue read:organization', 'write:user write:repository write:issue write:organization write:notification sudo', 'write:user write:repository write:issue write:organization write:notification']) {
    const app = await createApp({ env: { MODE: 'gitea', NODE_ENV: 'test', PORTAL_ORIGIN: origin, GITEA_URL: 'http://localhost:4580', GITEA_CLIENT_ID: 'fixture', GITEA_CLIENT_SECRET: 'fixture', WEB_NOTIFICATIONS_ENABLED: 'true', WEB_NOTIFICATION_WRITE_ENABLED: 'true', WEB_ORGANIZATION_READ_ENABLED: 'true', WEB_ORGANIZATION_WRITE_ENABLED: 'true' }, staticRoot: false, fetch: async url => String(url).endsWith('/login/oauth/access_token') ? Response.json({ access_token: 'fixture-only', expires_in: 3600, token_type: 'Bearer', scope: returned }) : Response.json({ id: 1, login: 'alice' }) }); t.after(() => app.close());
    const start = await app.inject('/auth/login'), url = new URL(String(start.headers.location)); assert.equal(url.searchParams.get('scope'), 'write:user write:repository write:issue write:organization write:notification');
    const callback = await app.inject({ url: '/auth/callback?code=fixture&state=' + url.searchParams.get('state'), headers: { cookie: String(start.headers['set-cookie']).split(';')[0] } }); assert.equal(callback.statusCode, returned.split(' ').length === 5 ? 302 : 502);
  }
});
