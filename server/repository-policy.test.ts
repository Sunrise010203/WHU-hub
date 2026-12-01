import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from './app';
import { GiteaAdapter } from './gitea';
import { GiteaCollaboration } from './collaboration';
import { creationPolicy, repositoryScenario } from './repository-policy';
import { PortalError } from './domain';

const origin = 'http://127.0.0.1:4180';
test('scenario policy locks coursework private, preserves legacy and rejects invalid scenarios', () => {
  assert.equal(creationPolicy({ name: 'hw', description: '', visibility: 'campus', scenario: 'coursework' }).visibility, 'private');
  assert.equal(creationPolicy({ name: 'hw', description: '', visibility: 'campus' }).visibility, 'campus');
  assert.equal(repositoryScenario(['luojia-scenario-coursework']), 'coursework');
  assert.throws(() => creationPolicy({ name: 'x', description: '', visibility: 'private', scenario: 'invalid' as 'research' }));
  assert.throws(() => repositoryScenario(['luojia-scenario-research', 'luojia-scenario-personal']));
});

test('coursework lock survives creation, rename and attempted scenario/visibility mass assignment', async t => {
  const app = await createApp({ env: { MODE: 'demo', PORTAL_ORIGIN: origin, NODE_ENV: 'test' }, staticRoot: false }); t.after(() => app.close());
  const me = await app.inject('/api/portal/v1/me');
  const signed = await app.inject({ method: 'POST', url: '/auth/demo', headers: { cookie: String(me.headers['set-cookie']).split(';')[0], origin, 'x-csrf-token': me.json().csrfToken }, payload: { login: 'lin' } });
  const headers = { cookie: String(signed.headers['set-cookie']).split(';')[0], origin, 'x-csrf-token': signed.json().csrfToken };
  const post = (payload: object) => app.inject({ method: 'POST', url: '/api/portal/v1/repos', headers, payload });
  const result = await post({ name: 'homework', description: '课程作业', visibility: 'campus', scenario: 'coursework' });
  assert.equal(result.statusCode, 200, result.body); assert.equal(result.json().visibility, 'private'); assert.ok(result.json().topics.includes('luojia-scenario-coursework'));
  const url = `/api/portal/v1/repos/${result.json().id}/settings`;
  const patch = (payload: object) => app.inject({ method: 'PATCH', url, headers, payload });
  assert.equal((await patch({ name: 'renamed', visibility: 'campus', defaultBranch: 'main' })).statusCode, 403);
  assert.equal((await patch({ name: 'renamed', visibility: 'private', defaultBranch: 'main', scenario: 'personal' })).statusCode, 400);
  assert.equal((await patch({ name: 'renamed', visibility: 'private', defaultBranch: 'main' })).statusCode, 200);
  assert.equal((await post({ name: 'invalid', description: '场景校验', visibility: 'private', scenario: 'whatever' })).statusCode, 400);
  for (const scenario of ['research', 'personal', 'open-source']) {
    const response = await post({ name: scenario, description: '项目场景检查', visibility: 'campus', scenario });
    assert.equal(response.statusCode, 200); assert.equal(response.json().visibility, 'campus');
  }
});

test('Gitea scenario creation uses user token, private first; topic failure is uncertain, never retried', async () => {
  const calls: Array<{ path: string; body: any }> = []; let failTopic = false;
  const identity = { user: { id: 1, login: 'lin', name: '林' }, accessToken: 'user-token' };
  const adapter = new GiteaAdapter({ giteaUrl: 'http://127.0.0.1:3180', clientId: 'c', clientSecret: 's', portalOrigin: origin }, async (url, init) => {
    assert.equal(new Headers(init?.headers).get('authorization'), 'Bearer user-token');
    const path = new URL(String(url)).pathname, body = init?.body ? JSON.parse(String(init.body)) : undefined; calls.push({ path, body });
    if (path === '/api/v1/user/repos') { assert.equal(body.private, true); assert.equal(body.scenario, undefined); return Response.json({ id: 9 }); }
    if (path.endsWith('/topics')) { if (failTopic) throw new Error('timeout with sensitive upstream text'); return init?.method === 'PUT' ? new Response(null, { status: 204 }) : Response.json({ topics: ['luojia-scenario-coursework'] }); }
    return Response.json({ id: 9, owner: { login: 'lin' }, name: 'hw', private: true, topics: ['luojia-scenario-coursework'], permissions: { pull: true, push: true, admin: true } });
  });
  const service = new GiteaCollaboration(adapter);
  assert.equal((await service.create(identity, { name: 'hw', description: '课程作业', visibility: 'campus', scenario: 'coursework' })).visibility, 'private');
  assert.deepEqual(calls.find(call => call.path.endsWith('/topics'))?.body, { topics: ['luojia-scenario-coursework'] });
  calls.length = 0; failTopic = true;
  await assert.rejects(service.create(identity, { name: 'hw', description: '课程作业', visibility: 'campus', scenario: 'coursework' }), (e: unknown) => e instanceof PortalError && e.code === 'REPOSITORY_OUTCOME_UNKNOWN' && !e.message.includes('sensitive'));
  assert.equal(calls.filter(call => call.path === '/api/v1/user/repos').length, 1);
});
