import test from 'node:test';
import assert from 'node:assert/strict';
import { prepareDiff, prepareLog } from './ai-collaboration';
import Fastify, { type FastifyInstance, type HTTPMethods } from 'fastify';
import { createApp } from './app';
import { DemoAdapter } from './demo';
import { GiteaAdapter, OAUTH_SCOPE_STRING } from './gitea';
import { readBuildLog } from './build-log';
import { gzipSync } from 'node:zlib';
import { aiCollaborationRoutes } from './ai-collaboration-routes';
import { DemoCollaboration } from './collaboration';
import { createAiBudget } from './ai-budget';

const origin = 'http://127.0.0.1:4180';
const env = { MODE: 'demo', NODE_ENV: 'test', PORTAL_ORIGIN: origin, AI_BASE_URL: 'https://model.invalid/v1', AI_MODEL: 'mock', AI_API_KEY: 'fake-model-key' };
const cookie = (r: { headers: Record<string, unknown> }) => String(r.headers['set-cookie']).split(';')[0];
const response = () => new Response(JSON.stringify({ choices: [{ message: { content: '## 模拟建议\n需要人工验证。' } }] }));
async function login(app: FastifyInstance, user = 'lin') {
  const anonymous = await app.inject('/api/portal/v1/me');
  const r = await app.inject({ method: 'POST', url: '/auth/demo', headers: { cookie: cookie(anonymous), origin, 'x-csrf-token': anonymous.json().csrfToken }, payload: { login: user } });
  return { cookie: cookie(r), origin, 'x-csrf-token': r.json().csrfToken as string };
}
const call = (app: FastifyInstance, headers: Record<string, string>, path: string, payload?: object, method: HTTPMethods = 'POST', id = 2) => app.inject({ method, url: `/api/portal/v1/repos/${id}${path}`, headers, payload });
const issueInput = (issue: { number: number; updatedAt: string }) => ({ task: 'issue-analysis', number: issue.number, updatedAt: issue.updatedAt, consent: true });
const manual = { task: 'build-diagnosis', source: 'manual', log: 'build\nERROR missing dependency\nPASSWORD=super-private', consent: true };

test('AI Diff context excludes sensitive/generated paths and preserves verifiable patch line sources', () => {
  const diff = ['diff --git a/src/a.ts b/src/a.ts', '--- a/src/a.ts', '+++ b/src/a.ts', '@@ -1 +1 @@', '-old', '+new', 'diff --git a/.env b/.env', '--- a/.env', '+++ b/.env', '@@ -1 +1 @@', '+API_KEY=not-for-model', 'diff --git a/dist/a.js b/dist/a.js', '--- a/dist/a.js', '+++ b/dist/a.js', '@@ -0,0 +1 @@', '+generated'].join('\n');
  const result = prepareDiff(diff);
  assert.ok(JSON.stringify(result).includes('+new'));
  assert.ok(!JSON.stringify(result).includes('not-for-model'));
  assert.ok(!JSON.stringify(result).includes('+generated'));
  assert.equal(result.sources[0].path, 'src/a.ts');
  assert.equal(result.sources[0].startLine, 1); assert.equal(result.sources[0].endLine, 6);
  assert.ok(result.warnings.length);
});

test('Issue analysis uses server discussion/comments and pinned multi-file context without credentials/tools', async t => {
  let captured = '';
  const app = await createApp({ env, staticRoot: false, aiFetch: async (_url, init) => { captured = String(init?.body); return response(); } }); t.after(() => app.close());
  const headers = await login(app), issue = (await call(app, headers, '/issues', { title: 'Analyze architecture', body: 'Authorization: Bearer hidden-value\nread README' })).json();
  await call(app, headers, `/issues/${issue.number}/comments`, { body: 'Please check src and tests' });
  const r = await call(app, headers, '/ai-collaboration', issueInput(issue));
  assert.equal(r.statusCode, 200, r.body); assert.equal(r.json().issue.updatedAt, issue.updatedAt);
  assert.match(r.json().contextHash, /^[a-f0-9]{64}$/); assert.match(r.json().commitSha, /^[a-f0-9]{40}$/);
  assert.ok(r.json().sources.some((s: { kind: string }) => s.kind === 'comment'));
  assert.ok(r.json().sources.some((s: { kind: string }) => s.kind === 'code'));
  assert.ok(!captured.includes(headers.cookie)); assert.ok(!captured.includes(headers['x-csrf-token'])); assert.ok(!captured.includes('hidden-value'));
  const sent = JSON.parse(captured), data = JSON.parse(sent.messages[1].content);
  assert.equal(sent.tools, undefined); assert.equal(sent.messages.length, 2); assert.equal(sent.max_tokens, 2000);
  assert.deepEqual(sent.messages.map((message: { role: string }) => message.role), ['system', 'user']);
  assert.match(sent.messages[0].content, /与本站和当前上下文无关/);
  assert.match(sent.messages[0].content, /无关的补充关注点.*继续.*task/);
  assert.equal(data.discussion.number, issue.number); assert.equal(data.comments[0].body, 'Please check src and tests');
  assert.equal(r.headers['cache-control'], 'no-store, private');
});

test('PR summary and review bind real head/base and safe diff, without posting reviews', async t => {
  const contexts: Record<string, unknown>[] = [];
  const app = await createApp({ env, staticRoot: false, aiFetch: async (_url, init) => { contexts.push(JSON.parse(JSON.parse(String(init?.body)).messages[1].content)); return response(); } }); t.after(() => app.close());
  const headers = await login(app), pr = (await call(app, headers, '/pulls', { title: 'PR', base: 'main', head: 'develop' })).json();
  for (const task of ['pr-summary', 'pr-review']) {
    const r = await call(app, headers, '/ai-collaboration', { task, number: pr.number, head: pr.headSha, base: pr.baseSha, consent: true });
    assert.equal(r.statusCode, 200, r.body); assert.equal(r.json().pull.headSha, pr.headSha);
    assert.ok(r.json().sources.some((s: { kind: string }) => s.kind === 'diff'));
  }
  assert.match(JSON.stringify(contexts[0].diff), /开发分支/);
  assert.equal((await call(app, headers, `/pulls/${pr.number}/reviews`, undefined, 'GET')).json().items.length, 0);
  assert.equal((await call(app, headers, '/ai-collaboration', { task: 'pr-summary', number: pr.number, head: '0'.repeat(40), base: pr.baseSha, consent: true })).statusCode, 409);
  assert.equal(contexts.length, 2);
});

test('manual log preview and diagnosis redact secrets, retain source lines and explicitly warn unverified provenance', async t => {
  let captured = '';
  const app = await createApp({ env, staticRoot: false, aiFetch: async (_url, init) => { captured = String(init?.body); return response(); } }); t.after(() => app.close());
  const headers = await login(app), preview = await call(app, headers, '/ai/log-preview', { log: manual.log });
  assert.equal(preview.statusCode, 200); assert.ok(!preview.body.includes('super-private')); assert.equal(captured, '');
  const r = await call(app, headers, '/ai-collaboration', manual);
  assert.equal(r.statusCode, 200, r.body); assert.equal(r.json().log.source, 'manual'); assert.equal(r.json().log.redactions, 1);
  assert.ok(r.json().warnings.some((w: string) => w.includes('未核验'))); assert.equal(r.json().commitSha, undefined);
  assert.ok(captured.includes('missing dependency')); assert.ok(!captured.includes('super-private'));
  assert.ok(r.json().sources.some((s: { kind: string; startLine: number }) => s.kind === 'log' && s.startLine === 2));
});

test('collaboration AI enforces consent, CSRF, authentication, repository rights and strict task whitelist', async t => {
  let calls = 0;
  const app = await createApp({ env, staticRoot: false, aiFetch: async () => { calls++; return response(); } }); t.after(() => app.close());
  const headers = await login(app, 'chen');
  assert.equal((await call(app, headers, '/ai-collaboration', manual)).statusCode, 404);
  assert.equal((await call(app, { ...headers, origin: 'https://evil.invalid' }, '/ai-collaboration', manual, 'POST', 1)).statusCode, 403);
  for (const payload of [{ ...manual, consent: false }, { ...manual, url: 'http://internal' }, { ...manual, diff: 'forged' }, { ...manual, tools: [] }, { ...manual, question: 'a'.repeat(2001) }, { ...manual, log: '' }, { ...manual, source: 'gitea', run: 1, job: 2 }, { ...manual, task: 'execute' }]) assert.ok([400, 413].includes((await call(app, headers, '/ai-collaboration', payload, 'POST', 1)).statusCode));
  assert.equal(calls, 0);
  await app.inject({ url: '/api/portal/v1/me' });
  assert.equal((await app.inject('/api/portal/v1/repos/1/ai/build-log?run=1&job=1')).statusCode, 401);
});

test('unconfigured model and absent Actions fail clearly without inventing analysis or build records', async t => {
  const app = await createApp({ env: { MODE: 'demo' }, staticRoot: false }); t.after(() => app.close());
  const headers = await login(app);
  assert.equal((await call(app, headers, '/ai-collaboration', manual)).statusCode, 503);
  const log = await call(app, headers, '/ai/build-log?run=1&job=1', undefined, 'GET');
  assert.equal(log.statusCode, 422); assert.equal(log.json().error.code, 'ACTIONS_UNAVAILABLE');
});

test('Issue analysis rejects stale requests and comments changed during model response', async t => {
  let action = async () => {};
  const app = await createApp({ env, staticRoot: false, aiFetch: async () => { await action(); return response(); } }); t.after(() => app.close());
  const headers = await login(app), issue = (await call(app, headers, '/issues', { title: 'Issue' })).json();
  assert.equal((await call(app, headers, '/ai-collaboration', { ...issueInput(issue), updatedAt: '2000-01-01T00:00:00Z' })).statusCode, 409);
  action = async () => { await call(app, headers, `/issues/${issue.number}/comments`, { body: 'changed while thinking' }); };
  assert.equal((await call(app, headers, '/ai-collaboration', issueInput(issue))).statusCode, 409);
});

test('collaboration answers are suppressed after access revocation or logout while model responds', async t => {
  for (const change of ['revoke', 'logout']) {
    const demo = new DemoAdapter(); let action = async () => {};
    const app = await createApp({ env, demoAdapter: demo, staticRoot: false, aiFetch: async () => { await action(); return response(); } }); t.after(() => app.close());
    const headers = await login(app, 'zhou');
    action = async () => { if (change === 'revoke') { demo.setVisibility(2, 'private'); demo.revokeMember(2, 'zhou'); } else await app.inject({ method: 'POST', url: '/auth/logout', headers }); };
    const r = await call(app, headers, '/ai-collaboration', manual);
    assert.equal(r.statusCode, change === 'revoke' ? 404 : 401, r.body); assert.ok(!r.body.includes('模拟建议'));
  }
});

test('project and collaboration AI share one concurrent request and five-per-minute quota; errors release lock', async t => {
  let release!: () => void, started!: () => void, calls = 0;
  const waiting = new Promise<void>(resolve => { release = resolve; }), ready = new Promise<void>(resolve => { started = resolve; });
  const app = await createApp({ env, staticRoot: false, aiFetch: async () => { calls++; if (calls === 1) { started(); await waiting; } return response(); } }); t.after(() => { release(); return app.close(); });
  const headers = await login(app), commit = (await call(app, headers, '/tree?ref=main', undefined, 'GET')).json().commitSha;
  const first = call(app, headers, '/ai-collaboration', manual).then(r => r); await ready;
  const project = { commit, path: '', question: 'architecture', consent: true };
  assert.equal((await call(app, headers, '/assistant', project)).statusCode, 429);
  release(); assert.equal((await first).statusCode, 200);
  for (let i = 0; i < 4; i++) assert.equal((await call(app, headers, i % 2 ? '/assistant' : '/ai-collaboration', i % 2 ? project : manual)).statusCode, 200);
  assert.equal((await call(app, headers, '/ai-collaboration', manual)).statusCode, 429); assert.equal(calls, 5);
});

test('context budgets report omissions, exclude sensitive renames, retain whole diff chunks and select log errors', () => {
  const secretRename = 'diff --git a/.env b/config.ts\n--- a/.env\n+++ b/config.ts\n+stolen';
  assert.ok(!JSON.stringify(prepareDiff(secretRename)).includes('stolen'));
  assert.equal(prepareDiff('diff --git a/src/a.ts b/src/a.ts\n--- a/src/a.ts\n+++ b/src/a.ts\n+' + 'x'.repeat(25000)).chunks.length, 0);
  const log = prepareLog(Array.from({ length: 2000 }, (_, i) => i === 950 ? 'ERROR root cause' : `line ${i}`).join('\n'));
  assert.equal(log.limited, true); assert.ok(log.lines.length <= 400); assert.ok(log.lines.some(line => line.number === 951 && line.text.includes('root cause')));
  assert.throws(() => prepareLog('行'.repeat(50000)));
});

test('collaboration retrieval rechecks authorization before sending code to a model', async t => {
  const demo = new DemoAdapter(), original = demo.snapshot.bind(demo);
  let action = () => {}, calls = 0;
  demo.snapshot = async (...args) => { const snapshot = await original(...args); action(); return snapshot; };
  const app = await createApp({ env, demoAdapter: demo, staticRoot: false, aiFetch: async () => { calls++; return response(); } }); t.after(() => app.close());
  const headers = await login(app, 'zhou'), issue = (await call(app, headers, '/issues', { title: 'revoke retrieval' })).json();
  action = () => { demo.setVisibility(2, 'private'); demo.revokeMember(2, 'zhou'); };
  assert.equal((await call(app, headers, '/ai-collaboration', issueInput(issue))).statusCode, 404); assert.equal(calls, 0);
});

test('failed model calls release collaboration lock, hide upstream details and consume quota', async t => {
  let calls = 0;
  const app = await createApp({ env, staticRoot: false, aiFetch: async () => { calls++; return calls === 1 ? new Response('private upstream debugging', { status: 500 }) : response(); } }); t.after(() => app.close());
  const headers = await login(app);
  const first = await call(app, headers, '/ai-collaboration', manual);
  assert.equal(first.statusCode, 502); assert.ok(!first.body.includes('private upstream debugging'));
  assert.equal((await call(app, headers, '/ai-collaboration', manual)).statusCode, 200); assert.equal(calls, 2);
});

test('Issue analysis reports bounded body/comments coverage rather than claiming the whole discussion', async t => {
  let context: Record<string, any> = {};
  const app = await createApp({ env, staticRoot: false, aiFetch: async (_url, init) => { context = JSON.parse(JSON.parse(String(init?.body)).messages[1].content); return response(); } }); t.after(() => app.close());
  const headers = await login(app), issue = (await call(app, headers, '/issues', { title: 'large discussion', body: '文'.repeat(9000) })).json();
  for (let i = 0; i < 21; i++) await call(app, headers, `/issues/${issue.number}/comments`, { body: `${i} ` + 'c'.repeat(3000) });
  const r = await call(app, headers, '/ai-collaboration', issueInput(issue));
  assert.equal(r.statusCode, 200, r.body); assert.ok(Buffer.byteLength(context.discussion.body) <= 8 * 1024);
  assert.ok(Buffer.byteLength(context.comments.map((c: { body: string }) => c.body).join('')) <= 8 * 1024);
  assert.ok(r.json().warnings.some((w: string) => w.includes('前 20'))); assert.ok(r.json().warnings.some((w: string) => w.includes('截断')));
});

const upstreamConfig = { giteaUrl: 'http://127.0.0.1:3180', clientId: 'fake', clientSecret: 'not-real', portalOrigin: origin };
const identity = { user: { id: 1, login: 'lin', name: 'lin' }, accessToken: 'fake-user-token' };
const repository = { id: 1, owner: 'lin', name: 'repo', description: '', visibility: 'private' as const, language: '', updatedAt: '', stars: 0, defaultBranch: 'main', htmlUrl: '', topics: [], permissions: { read: true, write: true, admin: true } };
const commit = 'a'.repeat(40);
test('Actions log reader checks job/run ownership, scoped paths, UTF8/gzip limits and rejects redirects/archives', async () => {
  for (const mode of ['text', 'gzip', 'wrong-job', 'zip', 'gzip-bomb', 'redirect', 'not-found']) {
    const urls: string[] = [];
    const adapter = new GiteaAdapter(upstreamConfig, async (url, init) => {
      const path = new URL(String(url)).pathname; urls.push(path);
      assert.equal(new Headers(init?.headers).get('authorization'), 'Bearer fake-user-token'); assert.equal(init?.redirect, 'manual');
      if (mode === 'not-found') return new Response('', { status: 404 });
      if (path.endsWith('/runs/10')) return Response.json({ id: 10, head_sha: commit });
      if (path.endsWith('/jobs/20')) return Response.json({ id: 20, run_id: mode === 'wrong-job' ? 9 : 10, name: 'tests', status: 'completed', conclusion: 'failure' });
      if (mode === 'redirect') return new Response('', { status: 302, headers: { Location: 'https://outside.invalid' } });
      const raw = 'ERROR test failed\nPASSWORD=private-value';
      return new Response(mode === 'gzip' || mode === 'gzip-bomb' ? gzipSync(mode === 'gzip-bomb' ? 'a'.repeat(130 * 1024) : raw) : raw, { headers: { 'content-type': mode === 'zip' ? 'application/zip' : 'application/octet-stream' } });
    });
    if (mode === 'text' || mode === 'gzip') { const log = await readBuildLog(adapter, identity, repository, 10, 20); assert.equal(log.commitSha, commit); assert.ok(!log.text.includes('private-value')); assert.equal(log.redactions, 1); }
    else await assert.rejects(readBuildLog(adapter, identity, repository, 10, 20));
    assert.ok(urls.every(url => url.startsWith('/api/v1/repos/lin/repo/actions/')));
    if (mode === 'wrong-job') assert.equal(urls.length, 2);
  }
});

test('Gitea diagnosis verifies preview fingerprint and changing logs before/after model, never transmits OAuth tokens', async t => {
  let raw = 'ERROR real upstream log\nPASSWORD=hidden', calls = 0, change = false;
  const app = await createApp({ env: { ...env, MODE: 'gitea', GITEA_URL: upstreamConfig.giteaUrl, GITEA_CLIENT_ID: 'fake', GITEA_CLIENT_SECRET: 'not-real' }, staticRoot: false,
    fetch: async (url, init) => {
      const path = new URL(String(url)).pathname;
      if (path === '/login/oauth/access_token') return Response.json({ access_token: 'fake-user-token', expires_in: 3600, token_type: 'bearer', scope: OAUTH_SCOPE_STRING });
      assert.equal(new Headers(init?.headers).get('authorization'), 'Bearer fake-user-token');
      if (path === '/api/v1/user') return Response.json({ id: 1, login: 'lin' });
      if (path === '/api/v1/repositories/2') return Response.json({ id: 2, owner: { login: 'lin' }, name: 'repo', private: true, default_branch: 'main', permissions: { pull: true } });
      if (path.endsWith('/runs/10')) return Response.json({ id: 10, head_sha: commit });
      if (path.endsWith('/jobs/20')) return Response.json({ id: 20, run_id: 10, name: 'tests', status: 'completed', conclusion: 'failure' });
      if (path.endsWith('/logs')) return new Response(raw);
      throw new Error(`unexpected ${path}`);
    }, aiFetch: async (_url, init) => { calls++; const sent = String(init?.body); assert.ok(!sent.includes('fake-user-token')); assert.ok(!sent.includes('PASSWORD=hidden')); assert.ok(sent.includes('real upstream log')); if (change) raw += '\nnew failure'; return response(); }
  }); t.after(() => app.close());
  const begin = await app.inject('/auth/login'), state = new URL(String(begin.headers.location)).searchParams.get('state');
  const finish = await app.inject({ url: `/auth/callback?code=fake&state=${state}`, headers: { cookie: cookie(begin) } });
  const me = await app.inject({ url: '/api/portal/v1/me', headers: { cookie: cookie(finish) } });
  const headers = { cookie: cookie(finish), origin, 'x-csrf-token': me.json().csrfToken };
  const preview = (await call(app, headers, '/ai/build-log?run=10&job=20', undefined, 'GET')).json();
  const input = { task: 'build-diagnosis', source: 'gitea', run: 10, job: 20, logHash: preview.hash, consent: true };
  assert.equal((await call(app, headers, '/ai-collaboration', { ...input, logHash: '0'.repeat(64) })).statusCode, 409); assert.equal(calls, 0);
  assert.equal((await call(app, headers, '/ai-collaboration', input)).statusCode, 200);
  change = true; assert.equal((await call(app, headers, '/ai-collaboration', input)).statusCode, 409); assert.equal(calls, 2);
});

test('PR head changes before model send or while answering suppress stale collaboration analysis', async t => {
  for (const when of ['before', 'after']) {
    const app = Fastify(), adapter = new DemoAdapter(), service = new DemoCollaboration(adapter);
    let head = 'a'.repeat(40), reads = 0, calls = 0;
    service.detail = async () => {
      reads++; if (when === 'before' && reads === 2) head = 'c'.repeat(40);
      return { number: 1, title: 'PR', body: '', state: 'open', author: identity.user, createdAt: '', updatedAt: '', baseRepoId: 1, headRepoId: 1, base: 'main', head: 'feature', baseSha: 'b'.repeat(40), headSha: head, merged: false, mergeable: true };
    };
    service.diff = async () => ({ text: 'diff --git a/a.ts b/a.ts\n--- a/a.ts\n+++ b/a.ts\n@@ -0,0 +1 @@\n+const a=1;' });
    aiCollaborationRoutes(app, adapter, service, { access: async () => ({ identity, repo: { ...repository, empty: true } }), config: { baseUrl: env.AI_BASE_URL, model: env.AI_MODEL, apiKey: env.AI_API_KEY }, budget: createAiBudget(), fetcher: async () => { calls++; head = 'c'.repeat(40); return response(); } });
    t.after(() => app.close());
    app.setErrorHandler((error, _request, reply) => reply.code((error as { status?: number }).status || 500).send({ code: (error as { code?: string }).code }));
    const r = await app.inject({ method: 'POST', url: '/api/portal/v1/repos/1/ai-collaboration', payload: { task: 'pr-review', number: 1, head: 'a'.repeat(40), base: 'b'.repeat(40), consent: true } });
    assert.equal(r.statusCode, 409); assert.equal(r.json().code, 'AI_CONTEXT_CHANGED'); assert.equal(calls, when === 'before' ? 0 : 1);
  }
});

test('cross-Fork PR AI fails before target snapshot or external model fetch', async t => {
  const app = Fastify(), adapter = new DemoAdapter(), service = new DemoCollaboration(adapter); let models = 0, snapshots = 0;
  service.detail = async () => ({ number: 1, title: 'Fork PR', body: '', state: 'open', author: identity.user, createdAt: '', updatedAt: '', baseRepoId: 1, headRepoId: 2, base: 'main', head: 'main', baseSha: 'b'.repeat(40), headSha: commit, merged: false, mergeable: null });
  service.comments = async () => ({ items: [], page: 1, hasMore: false });
  adapter.snapshot = async () => { snapshots++; throw new Error('Must not read target repo for Fork commit'); };
  aiCollaborationRoutes(app, adapter, service, { access: async () => ({ identity, repo: repository }), config: { baseUrl: env.AI_BASE_URL, model: env.AI_MODEL, apiKey: env.AI_API_KEY }, budget: createAiBudget(), fetcher: async () => { models++; return response(); } });
  t.after(() => app.close());
  app.setErrorHandler((error, _request, reply) => reply.code((error as { status?: number }).status || 500).send({ code: (error as { code?: string }).code }));
  const result = await app.inject({ method: 'POST', url: '/api/portal/v1/repos/1/ai-collaboration', payload: { task: 'pr-summary', number: 1, head: commit, base: 'b'.repeat(40), consent: true } });
  assert.equal(result.statusCode, 422); assert.equal(result.json().code, 'UNSUPPORTED_FORK_PULL'); assert.equal(models, 0); assert.equal(snapshots, 0);
});

test('Gitea log preview fingerprint binds build SHA/status as well as sanitized text', async () => {
  let sha = commit;
  const adapter = new GiteaAdapter(upstreamConfig, async url => {
    const path = new URL(String(url)).pathname;
    if (path.endsWith('/runs/10')) return Response.json({ id: 10, head_sha: sha });
    if (path.endsWith('/jobs/20')) return Response.json({ id: 20, run_id: 10, head_sha: sha, name: 'tests', status: 'completed', conclusion: 'failure' });
    return new Response('ERROR same text');
  });
  const first = await readBuildLog(adapter, identity, repository, 10, 20); sha = 'b'.repeat(40);
  const next = await readBuildLog(adapter, identity, repository, 10, 20);
  assert.equal(first.text, next.text); assert.notEqual(first.hash, next.hash);
});
test('log preparation removes terminal escapes, redacts known secrets and keeps original line numbers', () => {
  const text = 'ok\n\u001b[31mERROR: failing test\u001b[0m\nAuthorization: Bearer sensitive-token-value\nPASSWORD=secret-value\n-----BEGIN PRIVATE KEY-----\nprivate key material\n-----END PRIVATE KEY-----\nhttps://user:password@example.test?token=private-value';
  const log = prepareLog(text);
  const sent = JSON.stringify(log);
  for (const secret of ['sensitive-token-value', 'secret-value', 'private key material', 'private-value', 'user:password']) assert.ok(!sent.includes(secret), secret);
  assert.ok(sent.includes('ERROR: failing test')); assert.ok(log.redactions >= 4);
  assert.ok(log.lines.some(line => line.number === 2));
  assert.equal(log.text.split('\n').length, text.split('\n').length);
  assert.ok(log.lines.some(line => line.number === 8 && line.text.includes('example.test')));
  assert.throws(() => prepareLog('a'.repeat(128 * 1024 + 1)));
});
