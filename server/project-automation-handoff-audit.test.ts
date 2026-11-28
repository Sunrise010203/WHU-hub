import test from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import { fieldRuleWorkerFixture, fieldRuleFlags } from './project-field-rule-worker.test-fixture';
import { projectAutomationRoutes } from './project-automation-routes';
import { PortalError } from './domain';
import { ProjectAutomation, projectAutomationFeatures } from './project-automation';

for (const action of ['offer', 'cancel', 'accept'] as const) test(`public ${action} audit failure reports possibly saved after durable commit, never retries or compensates`, async t => {
  const f = fieldRuleWorkerFixture(t), target = { id: 8, login: 'target' }, flags = { ...fieldRuleFlags, WEB_PROJECTS_AUTOMATION_ENABLED: 'true', WEB_PROJECTS_DEFAULTS_ENABLED: 'true' }; const worker = new ProjectAutomation(f.adapter, f.events, f.fields, 1, 2, f.access, projectAutomationFeatures(flags)); await worker.configure(0, true, [], true); await worker.configure(1, true, [], false);
  f.state.respond = u => u.pathname === '/api/v1/users/target' ? Response.json(target) : undefined;
  let id = ''; if (action !== 'offer') id = f.fields.offerAutomationHandoff(f.scope, 2, 1, { id: 4, login: 'writer' }, target, f.native.revision).id;
  if (action === 'accept') { f.identity.user.id = 8; f.identity.user.login = 'target'; f.identity.accessToken = 'TARGET'; f.state.page = p => ({ ...p, actor_id: 8 }); }
  const app = Fastify(); app.setErrorHandler((e, _r, reply) => e instanceof PortalError ? reply.code(e.status).send({ error: { code: e.code } }) : reply.code(500).send({ error: { code: 'INTERNAL' } })); let audits = 0;
  projectAutomationRoutes(app, f.adapter, { env: { ...flags, WEB_PROJECTS_AUTOMATION_HANDOFF_ENABLED: 'true', WEB_PROJECTS_AUTOMATION_CONFIG_ENABLED: 'true', WEB_WRITE_ENABLED: 'true', PROJECT_EVENT_DB_PATH: f.files.events, PROJECT_FIELDS_DB_PATH: f.files.fields }, staticRoots: [], current: async () => f.identity, access: async (_r, id) => f.access(id), audit: () => { audits++; throw Error('Private audit failure'); } });
  try {
    const r = await app.inject({ method: 'POST', url: `/api/portal/v1/repos/1/projects/2/automation/handoffs/${action === 'offer' ? 'offer' : id + '/' + action}`, payload: { actorId: f.identity.user.id, revision: action === 'offer' ? 2 : 1, fieldRevision: 1, confirm: true, ...(action === 'offer' ? { to: target } : action === 'accept' ? { skipBacklog: true } : {}) } });
    assert.equal(r.statusCode, 409, r.body); assert.equal(r.json().error.code, 'PROJECT_AUTOMATION_HANDOFF_UNCERTAIN'); assert.equal(audits, 1); assert.equal(f.fields.automation(f.scope)!.actor, action === 'accept' ? 8 : 4); assert.equal(f.fields.automation(f.scope)!.enabled, false); assert.equal(f.fields.pendingAutomation(f.scope), undefined);
    if (id) assert.equal(f.fields.automationHandoff(f.scope, id)!.status, action === 'accept' ? 'accepted' : 'cancelled'); assert.ok(f.state.requests.every(p => p.startsWith('GET ')));
  } finally { await app.close(); }
});
