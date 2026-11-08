import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Fastify from 'fastify';
import { createApp } from './app';
import { DemoAdapter } from './demo';
import { GiteaAdapter } from './gitea';
import { PortalError } from './domain';
import { SecurityService } from './security-service';
import { securityConfig, securityRoutes, verifyWebhook, webhookSecret } from './security-routes';

const origin = 'http://127.0.0.1:4180', sha = 'a'.repeat(40);
const identity = { user: { id: 1, login: 'lin', name: '林' }, accessToken: 'test-only' };
const repo = { id: 1, owner: 'lin', name: 'repo', description: '', visibility: 'private' as const, language: '', updatedAt: '', stars: 0, defaultBranch: 'main', htmlUrl: '', topics: [], permissions: { read: true, write: true, admin: true } };
const config = { giteaUrl: 'http://127.0.0.1:3180', clientId: 'test', clientSecret: 'test', portalOrigin: origin };
const cookie = (r: { headers: Record<string, unknown> }) => String(r.headers['set-cookie']).split(';')[0];
async function login(app: Awaited<ReturnType<typeof createApp>>, user = 'lin') {
  const anonymous = await app.inject('/api/portal/v1/me');
  const res = await app.inject({ method: 'POST', url: '/auth/demo', headers: { cookie: cookie(anonymous), origin, 'x-csrf-token': anonymous.json().csrfToken }, payload: { login: user } });
  return { cookie: cookie(res), origin, 'x-csrf-token': res.json().csrfToken as string };
}

test('security routes enforce session, write/admin role, CSRF, strict inputs and stale protection revision', async t => {
  const app = await createApp({ env: { MODE: 'demo', NODE_ENV: 'test', PORTAL_ORIGIN: origin }, staticRoot: false }); t.after(() => app.close());
  const root = '/api/portal/v1/repos/1/security', admin = await login(app), reader = await login(app, 'chen');
  assert.equal((await app.inject(`${root}/info`)).statusCode, 401);
  for (const path of ['protections', 'audit', 'hooks']) assert.equal((await app.inject({ url: `${root}/${path}`, headers: reader })).statusCode, 403);
  assert.equal((await app.inject({ method: 'POST', url: `${root}/scan`, headers: reader, payload: { commit: sha } })).statusCode, 403);
  for (const method of ['PUT', 'DELETE'] as const) assert.equal((await app.inject({ method, url: `${root}/protection`, headers: { cookie: admin.cookie, origin: 'https://evil.invalid' }, payload: {} })).statusCode, 403);
  for (const payload of [{ commit: 'main' }, { commit: sha, target_url: 'http://internal/' }, { commit: sha, state: 'success' }]) assert.equal((await app.inject({ method: 'POST', url: `${root}/scan`, headers: admin, payload })).statusCode, 400);
  const input = { branch: 'main', contexts: ['ci/test'], approvals: 0, expected: null };
  for (const contexts of [['*'], ['ci/test', 'ci/test'], [], ['bad\nname']]) assert.equal((await app.inject({ method: 'PUT', url: `${root}/protection`, headers: admin, payload: { ...input, contexts } })).statusCode, 400);
  assert.equal((await app.inject({ method: 'PUT', url: `${root}/protection`, headers: admin, payload: input })).statusCode, 200);
  assert.equal((await app.inject({ method: 'PUT', url: `${root}/protection`, headers: admin, payload: input })).statusCode, 409);
  const tree = (await app.inject({ url: '/api/portal/v1/repos/1/tree?ref=main', headers: admin })).json();
  const gate = (await app.inject({ url: `${root}/gate?branch=main&commit=${tree.commitSha}`, headers: reader })).json();
  assert.equal(gate.blocked, true); assert.deepEqual(gate.missing, ['ci/test']); assert.equal(gate.summary.state, 'unknown');
  assert.ok((await app.inject({ url: `${root}/audit`, headers: admin })).json().items.some((e: { event: string }) => e.event === 'protection.saved'));
  assert.equal((await app.inject({ method: 'POST', url: `${root}/hooks`, headers: admin, payload: { confirm: true } })).statusCode, 503);
});

test('manual static scan is pinned, publishes only scanner checks and rechecks revoked access', async t => {
  const demo = new DemoAdapter(), app = await createApp({ demoAdapter: demo, env: { MODE: 'demo', NODE_ENV: 'test', PORTAL_ORIGIN: origin }, staticRoot: false }); t.after(() => app.close());
  const admin = await login(app), root = '/api/portal/v1/repos/2/security';
  const tree = (await app.inject({ url: '/api/portal/v1/repos/2/tree?ref=main', headers: admin })).json();
  const result = await app.inject({ method: 'POST', url: `${root}/scan`, headers: admin, payload: { commit: tree.commitSha } });
  assert.equal(result.statusCode, 200, result.body); assert.equal(result.json().state, 'done'); assert.equal(result.json().report.commitSha, tree.commitSha);
  const checks = (await app.inject({ url: `${root}/checks?commit=${tree.commitSha}`, headers: admin })).json();
  assert.deepEqual(checks.checks.map((c: { context: string }) => c.context).sort(), ['luojia/dependencies', 'luojia/secrets']);
  const zhou = await login(app, 'zhou'), original = demo.snapshot.bind(demo);
  demo.snapshot = async (...args) => { const snapshot = await original(...args); demo.revokeMember(2, 'zhou'); return snapshot; };
  const revoked = await app.inject({ method: 'POST', url: `${root}/scan`, headers: zhou, payload: { commit: tree.commitSha } });
  assert.equal(revoked.json().state, 'failed');
  const latest = (await app.inject({ url: `${root}/checks?commit=${tree.commitSha}`, headers: admin })).json();
  assert.ok(latest.checks.every((c: { state: string }) => c.state === 'pending'));
});

test('Gitea gate uses latest exact SHA checks and readable branch protection; no native admin endpoint required', async () => {
  let statuses = [{ id: 1, context: 'ci/test', status: 'success', description: '', updated_at: '' }, { id: 2, context: 'ci/test', status: 'failure', description: '', updated_at: '' }], total = 2;
  const adapter = new GiteaAdapter(config, async url => {
    const path = new URL(String(url)).pathname;
    if (path.endsWith('/status')) return Response.json({ sha, state: 'failure', total_count: total, statuses });
    assert.ok(path.endsWith('/branches/main')); return Response.json({ protected: true, enable_status_check: true, status_check_contexts: ['ci/test'] });
  });
  const service = new SecurityService(adapter, origin);
  assert.equal((await service.gate(identity, repo, sha, 'main')).blocked, true);
  statuses = [{ ...statuses[0], id: 3 }]; total = 1;
  assert.equal((await service.gate(identity, repo, sha, 'main')).blocked, false);
  total = 101; assert.equal((await service.gate(identity, repo, sha, 'main')).blocked, true);
  await assert.rejects(service.checks(identity, repo, 'b'.repeat(40)));
});

test('empty native checks accept null only with zero count, preserve SHA validation and keep required checks blocking', async () => {
  let response: Record<string, unknown> = { sha, state: 'pending', total_count: 0, statuses: null };
  const service = new SecurityService(new GiteaAdapter(config, async url => new URL(String(url)).pathname.endsWith('/status')
    ? Response.json(response) : Response.json({ protected: true, enable_status_check: true, status_check_contexts: ['ci/test'] })), origin);
  for (const statuses of [null, []]) {
    response = { sha, state: 'pending', total_count: 0, statuses };
    assert.deepEqual(await service.checks(identity, repo, sha), { commitSha: sha, state: 'unknown', checks: [], limited: false });
    const gate = await service.gate(identity, repo, sha, 'main');
    assert.equal(gate.blocked, true); assert.deepEqual(gate.missing, ['ci/test']);
  }
  for (const invalid of [
    { sha: 'b'.repeat(40), total_count: 0, statuses: null },
    { sha, total_count: 1, statuses: null },
    { sha, total_count: 0 },
    { sha, total_count: 0, statuses: {} },
    { sha, total_count: -1, statuses: [] },
    { sha, total_count: '0', statuses: null },
    { sha, total_count: 0, statuses: [{ id: 1 }] },
  ]) {
    response = invalid;
    await assert.rejects(service.checks(identity, repo, sha), (error: unknown) => error instanceof PortalError && error.code === 'INVALID_CHECKS');
  }
});

test('check source links exclude credentials, secret query parameters and unsafe protocols', async () => {
  const service = new SecurityService(new GiteaAdapter(config, async () => Response.json({ sha, state: 'success', total_count: 4, statuses: ['HTTP://user:password@example.invalid', 'https://example.invalid/?token=secret', 'javascript:alert(1)', 'https://ci.example.invalid/run/1'].map((target_url, id) => ({ id, context: `check-${id}`, status: 'success', target_url })) })), origin);
  const checks = (await service.checks(identity, repo, sha)).checks;
  assert.equal(checks.filter(c => c.targetUrl).length, 1); assert.equal(checks.find(c => c.targetUrl)?.targetUrl, 'https://ci.example.invalid/run/1');
});

test('simultaneous manual requests cannot exceed two in-flight scans after async tree validation', async t => {
  const demo = new DemoAdapter(), app = await createApp({ demoAdapter: demo, env: { MODE: 'demo', NODE_ENV: 'test', PORTAL_ORIGIN: origin }, staticRoot: false }); t.after(() => app.close());
  const admin = await login(app), inputs: Array<{ id: number; sha: string }> = [];
  for (const id of [1, 2, 3]) inputs.push({ id, sha: (await app.inject({ url: `/api/portal/v1/repos/${id}/tree?ref=main`, headers: admin })).json().commitSha });
  let releaseTree!: () => void, releaseSnapshot!: () => void, treeCalls = 0, snapshots = 0;
  const trees = new Promise<void>(resolve => { releaseTree = resolve; }), reading = new Promise<void>(resolve => { releaseSnapshot = resolve; });
  const originalTree = demo.tree.bind(demo), originalSnapshot = demo.snapshot.bind(demo);
  demo.tree = async (...args) => { treeCalls++; await trees; return originalTree(...args); };
  demo.snapshot = async (...args) => { snapshots++; await reading; return originalSnapshot(...args); };
  const calls = inputs.map(({ id, sha }) => app.inject({ method: 'POST', url: `/api/portal/v1/repos/${id}/security/scan`, headers: admin, payload: { commit: sha } }).then(r => r.statusCode));
  try {
    for (let i = 0; i < 100 && treeCalls < 3; i++) await new Promise(resolve => setTimeout(resolve, 2));
    assert.equal(treeCalls, 3); releaseTree();
    for (let i = 0; i < 100 && snapshots < 2; i++) await new Promise(resolve => setTimeout(resolve, 2));
    assert.equal(snapshots, 2);
  } finally { releaseTree(); releaseSnapshot(); }
  const results = await Promise.all(calls); assert.deepEqual(results.sort(), [200, 200, 429]); assert.equal(snapshots, 2);
});

test('manual dependency queries require explicit consent before accepting a scan', async t => {
  let external = 0;
  const app = await createApp({ env: { MODE: 'demo', NODE_ENV: 'test', PORTAL_ORIGIN: origin, SECURITY_OSV_ENABLED: 'true' }, staticRoot: false, securityFetch: async () => { external++; return Response.json({}); } }); t.after(() => app.close());
  const admin = await login(app);
  const result = await app.inject({ method: 'POST', url: '/api/portal/v1/repos/1/security/scan', headers: admin, payload: { commit: sha } });
  assert.equal(result.statusCode, 400); assert.equal(result.json().error.code, 'DEPENDENCY_CONSENT'); assert.equal(external, 0);
});

test('automatic webhook installation refuses site-admin machine tokens before creating a hook', async t => {
  const app = Fastify(), db = join(mkdtempSync(join(tmpdir(), 'luojia-admin-bot-')), 'security.sqlite');
  app.setErrorHandler((error, _request, reply) => reply.code(error instanceof PortalError ? error.status : 500).send({ rejected: true }));
  await securityRoutes(app, new GiteaAdapter(config, async (url, init) => { assert.equal(new URL(String(url)).pathname, '/api/v1/user'); assert.notEqual(init?.method, 'POST'); return Response.json({ is_admin: true }); }), { SECURITY_DB_PATH: db, AUTOMATION_TOKEN: 'test-only', AUTOMATION_WEBHOOK_SECRET: 'test-master-'.repeat(4), AUTOMATION_REPO_IDS: '1' }, origin, { access: async () => ({ identity, repo }) });
  t.after(() => app.close());
  assert.equal((await app.inject({ method: 'POST', url: '/api/portal/v1/repos/1/security/hooks', payload: { confirm: true } })).statusCode, 503);
});

test('native protection writes forbid admin override; advanced settings remain untouched and hook secrets are stripped', async () => {
  let rules: Record<string, unknown>[] = [], sent: Record<string, unknown> | undefined;
  const service = new SecurityService(new GiteaAdapter(config, async (url, init) => {
    const path = new URL(String(url)).pathname;
    if (init?.method === 'POST' && path.endsWith('branch_protections')) { sent = JSON.parse(String(init.body)); return Response.json(sent); }
    if (path.endsWith('branch_protections')) return Response.json(rules);
    return Response.json([{ id: 1, active: true, type: 'gitea', config: { url: 'https://other.invalid/?token=SECRET', secret: 'SECRET' }, authorization_header: 'SECRET', events: ['push'] }]);
  }), origin);
  await service.protect(identity, repo, { branch: 'main', contexts: ['ci/test'], approvals: 1, expected: null });
  assert.equal(sent?.block_admin_merge_override, true); assert.equal(sent?.enable_force_push, false); assert.equal(sent?.enable_push, false);
  rules = [{ rule_name: 'main', enable_push_whitelist: true }];
  const rule = (await service.protections(identity, repo))[0];
  await assert.rejects(service.protect(identity, repo, { branch: 'main', contexts: ['ci/test'], approvals: 0, expected: rule.revision }));
  assert.ok(!JSON.stringify(await service.hooks(identity, repo)).includes('SECRET'));
  await assert.rejects(service.deleteHook(identity, repo, 1));
});

test('automation config rejects partial credentials, public database paths and invalid allowlists', () => {
  for (const env of [{ AUTOMATION_TOKEN: 'test' }, { SECURITY_DB_PATH: 'dist/a.sqlite' }, { SECURITY_DB_PATH: 'public/a.sqlite' }, { AUTOMATION_REPO_IDS: '1,1' }, { SECURITY_OSV_ENABLED: 'yes' }]) assert.throws(() => securityConfig(env, 'gitea', origin));
  const key = 'test-master-'.repeat(4), raw = Buffer.from('{"repository":{"id":1}}'), secret = webhookSecret(key, 1);
  const signature = createHmac('sha256', secret).update(raw).digest('hex');
  assert.equal(verifyWebhook(raw, signature, secret), true); assert.equal(verifyWebhook(Buffer.concat([raw, Buffer.from(' ')]), signature, secret), false);
  assert.equal(verifyWebhook(raw, signature, webhookSecret(key, 2)), false); assert.equal(verifyWebhook(raw, 'x', secret), false);
});

test('raw webhook verifies signature/repository, bounds body, deduplicates replay and audits ignored fork events', async t => {
  const app = Fastify(), master = 'test-master-'.repeat(4), db = join(mkdtempSync(join(tmpdir(), 'luojia-hook-')), 'security.sqlite');
  app.setErrorHandler((error, _request, reply) => reply.code(error instanceof PortalError ? error.status : (error as { statusCode?: number }).statusCode || 500).send({ error: 'rejected' }));
  const { store } = await securityRoutes(app, new GiteaAdapter(config, async () => Response.json({})), { SECURITY_DB_PATH: db, AUTOMATION_TOKEN: 'test-only', AUTOMATION_WEBHOOK_SECRET: master, AUTOMATION_REPO_IDS: '1' }, origin, { access: async () => ({ identity, repo }) });
  t.after(() => app.close());
  const deliver = (payload: unknown, event = 'push', delivery = 'delivery-1', id = 1, signature?: string) => {
    const raw = JSON.stringify(payload);
    return app.inject({ method: 'POST', url: `/hooks/gitea/${id}`, headers: { 'content-type': 'application/json', 'x-gitea-event': event, 'x-gitea-delivery': delivery, 'x-gitea-signature': signature ?? createHmac('sha256', webhookSecret(master, id)).update(raw).digest('hex') }, payload: raw });
  };
  const payload = { repository: { id: 1 }, ref: 'refs/heads/main', after: sha };
  assert.equal((await deliver(payload, 'push', 'bad-signature', 1, '0'.repeat(64))).statusCode, 401);
  assert.equal((await deliver(payload, 'push', 'wrong-repo', 2)).statusCode, 401);
  assert.equal((await deliver({ ...payload, repository: { id: 2 } })).statusCode, 400);
  assert.equal((await deliver(payload)).statusCode, 202);
  assert.equal((await deliver(payload)).json().duplicate, true);
  assert.equal((await deliver({ ...payload, after: 'b'.repeat(40) })).statusCode, 409);
  assert.equal((await deliver({ ...payload, ref: 'refs/tags/v1' }, 'push', 'tag')).statusCode, 400);
  assert.equal((await deliver({ ...payload, padding: 'x'.repeat(256 * 1024) }, 'push', 'large')).statusCode, 413);
  assert.equal((await deliver({ repository: { id: 1 }, action: 'opened', pull_request: { head: { repo: { id: 2 }, sha } } }, 'pull_request', 'fork')).json().ignored, true);
  assert.ok(store.events(1).items.some(e => e.event === 'webhook.accepted'));
  assert.ok(store.events(1).items.some(e => e.event === 'webhook.ignored')); assert.equal(store.events(2).items.length, 0);
});
