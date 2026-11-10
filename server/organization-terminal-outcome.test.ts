import test from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import { GiteaAdapter } from './gitea';
import { PortalError, type Identity } from './domain';
import { OrganizationManagement } from './organization-management';
import { organizationManagementRoutes } from './organization-management-routes';

test('organization command final identity/audit failure keeps an uncertain outcome after a successful handler', async t => {
  for (const failure of ['logout', 'changed-actor', 'audit']) {
    let dispatched = 0, finished = false;
    const actor: Identity = { user: { id: 1, login: 'alice', name: 'Alice' } };
    const mock = t.mock.method(OrganizationManagement, 'create', async () => { dispatched++; finished = true; return { id: 3, login: 'lab', name: 'Lab' }; });
    const app = Fastify();
    app.setErrorHandler((error, _request, reply) => { const e = error as PortalError; reply.code(e.status || 500).send({ error: { code: e.code } }); });
    const adapter = new GiteaAdapter({ giteaUrl: 'http://localhost:3180', portalOrigin: 'http://localhost:4180', clientId: '', clientSecret: '' });
    organizationManagementRoutes(app, adapter, { enabled: true, env: { NODE_ENV: 'test', ORGANIZATION_DB_PATH: ':memory:' }, current: async () => {
      if (finished && failure === 'logout') throw new PortalError(401, 'NOT_AUTHENTICATED', 'fixture logout');
      return finished && failure === 'changed-actor' ? { user: { id: 2, login: 'bob', name: 'Bob' } } : actor;
    }, audit: () => { if (failure === 'audit') throw Error('fixture unavailable audit'); } });
    try {
      const response = await app.inject({ method: 'POST', url: '/api/portal/v1/orgs', payload: { login: 'lab', name: 'Lab', confirm: true } });
      assert.equal(response.statusCode, 409);
      assert.equal(response.json().error.code, 'ORGANIZATION_WRITE_UNCERTAIN');
      assert.equal(dispatched, 1);
    } finally { await app.close(); mock.mock.restore(); }
  }
});
