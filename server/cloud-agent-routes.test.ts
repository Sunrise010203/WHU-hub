import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import Fastify from 'fastify';
import { createAiBudget } from './ai-budget';
import { createApp } from './app';
import { cloudAgentRoutes } from './cloud-agent-routes';
import { CloudAgentStore } from './cloud-agent-store';
import { GiteaCollaboration } from './collaboration';
import { GiteaAdapter, OAUTH_SCOPE_STRING } from './gitea';

test('cloud webhook alone bypasses session CSRF; raw signature and explicit admin policy enable durable admission', async t => {
  const secret = 'test-only-signature'.repeat(2), bot = 'test-only-synthetic-token'.repeat(2);
  const portal = 'https://portal.test', repo = '/api/portal/v1/repos/7/cloud-agent', webhook = '/api/portal/v1/cloud-agent/webhooks/7';
  const dir = mkdtempSync(join(tmpdir(), 'cloud-http-'));
  const base = 'a'.repeat(40), head = 'b'.repeat(40);
  const pull = { number: 4, id: 44, title: 'title', state: 'open', merged: false, user: { id: 11, login: 'alice' },
    base: { ref: 'main', repo: { id: 7 }, sha: base }, head: { ref: 'topic', repo: { id: 7 }, sha: head } };
  let botReads = 0;
  const app = await createApp({ staticRoot: false, pagesListen: false, env: {
    MODE: 'gitea', NODE_ENV: 'test', GITEA_URL: 'https://forge.test', GITEA_CLIENT_ID: 'test-client',
    GITEA_CLIENT_SECRET: 'test-client-secret', PORTAL_ORIGIN: portal, PORT: '4790',
    CLOUD_AGENT_REVIEWS_ENABLED: 'true', CLOUD_AGENT_DB_PATH: join(dir, 'cloud.db'),
    CLOUD_AGENT_ENCRYPTION_KEY: 'a'.repeat(64), CLOUD_AGENT_REPOSITORIES: '[{"repo":7,"reviewBot":10}]',
    CLOUD_AGENT_REVIEW_TOKEN_7: bot, CLOUD_AGENT_WEBHOOK_SECRET_7: secret,
    AI_BASE_URL: 'https://model.test', AI_API_KEY: 'test-model-secret', AI_MODEL: 'fixture',
  }, fetch: async (url, init) => {
    const p = new URL(String(url)).pathname;
    const bearer = new Headers(init?.headers).get('authorization')?.slice(7);
    if (p === '/login/oauth/access_token') return Response.json({ access_token: (init?.body as URLSearchParams).get('code'), token_type: 'bearer', expires_in: 3600, scope: OAUTH_SCOPE_STRING });
    if (p === '/api/v1/user') {
      if (bearer === bot) { botReads++; return Response.json({ id: 10, login: 'robot', active: true }); }
      return Response.json({ id: bearer === 'alice' ? 11 : 12, login: bearer, active: true });
    }
    if (p === '/api/v1/repositories/7') return Response.json({ id: 7, name: 'team-code', owner: { id: 55, login: 'org', type: 'Organization' },
      private: true, archived: false, empty: false, fork: false, created_at: '2026-12-01T00:00:00Z', has_pull_requests: true,
      permissions: { pull: true, push: bearer !== bot, admin: bearer === 'alice' } });
    if (p.endsWith('/collaborators/robot')) return new Response(null, { status: 204 });
    if (p.endsWith('/pulls/4')) return Response.json(pull);
    if (p.endsWith('/branches/main')) return Response.json({ name: 'main', commit: { id: base } });
    if (p.endsWith('/branches/topic')) return Response.json({ name: 'topic', commit: { id: head } });
    return Response.json({ error: 'unconfigured in test' }, { status: 404 });
  }, aiFetch: async () => { throw new Error('no live model in route tests'); } });
  t.after(async () => { await app.close(); rmSync(dir, { recursive: true, force: true }); });
  const login = async (code: string) => {
    const start = await app.inject('/auth/login');
    const state = new URL(String(start.headers.location)).searchParams.get('state');
    const cb = await app.inject({ url: '/auth/callback?code=' + code + '&state=' + state, headers: { cookie: String(start.headers['set-cookie']).split(';')[0] } });
    assert.equal(cb.statusCode, 302, cb.body);
    const cookie = String(cb.headers['set-cookie']).split(';')[0], me = await app.inject({ url: '/api/portal/v1/me', headers: { cookie } });
    return { cookie, origin: portal, 'x-csrf-token': me.json().csrfToken };
  };
  const admin = await login('alice'), writer = await login('bob');
  const configured = { revision: 0, issues: false, reviews: true, consent: true };
  const payload = '  ' + JSON.stringify({ number: 4, repository: { id: 7 }, action: 'opened', pull_request: pull }) + '\n';
  const signature = createHmac('sha256', secret).update(payload).digest('hex');
  const webhookHeaders = { 'content-type': 'application/json', 'x-gitea-event': 'pull_request', 'x-gitea-signature': signature };
  const send = (body: string) => app.inject({ method: 'POST', url: webhook, payload: body, headers: webhookHeaders });
  assert.equal((await send(payload)).statusCode, 204);
  assert.equal(botReads, 0);
  assert.equal((await send(payload + ' ')).statusCode, 404);
  assert.equal((await app.inject({ method: 'POST', url: repo + '/policy', payload: configured })).statusCode, 403);
  assert.equal((await app.inject({ method: 'POST', url: repo + '/policy', payload: configured, headers: writer })).statusCode, 404);
  assert.equal((await app.inject({ method: 'POST', url: repo + '/policy', payload: configured, headers: admin })).statusCode, 200);
  const result = await send(payload);
  assert.equal(result.statusCode, 202, result.body);
  assert.equal((await send(payload)).statusCode, 202);
  const listing = await app.inject({ url: repo, headers: admin });
  assert.equal(listing.json().items.length, 1);
  assert.equal(listing.json().items[0].kind, 'review');
  const task = repo + '/tasks/' + listing.json().items[0].id;
  assert.equal((await app.inject({ url: task, headers: writer })).statusCode, 404);
  assert.equal((await app.inject({ url: task, headers: admin })).statusCode, 200);
});

test('maintenance does not let the background worker claim existing jobs', async t => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const claim = t.mock.method(CloudAgentStore.prototype, 'claim', () => null);
  const app = Fastify();
  t.after(() => app.close());
  const origin = 'https://forge.test';
  const adapter = new GiteaAdapter({ giteaUrl: origin, portalOrigin: 'https://portal.test', clientId: 'test', clientSecret: 'test' });
  cloudAgentRoutes(app, adapter, new GiteaCollaboration(adapter),
    { issues: true, reviews: false, origin, path: ':memory:', key: Buffer.alloc(32, 6), configs: new Map(), verifier: null },
    { ai: null, budget: createAiBudget(), access: async () => { throw new Error('unexpected request'); }, actorBlocked: () => false, maintenance: true });
  await app.ready();
  t.mock.timers.tick(2000);
  assert.equal(claim.mock.callCount(), 0);
});
