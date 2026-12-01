import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { FastifyInstance } from 'fastify';
import { createApp } from './app';
import { DemoAdapter } from './demo';
import { OAUTH_SCOPE_STRING } from './gitea';

const origin = 'http://127.0.0.1:4180';
const env = { MODE: 'demo', NODE_ENV: 'test', PORTAL_ORIGIN: origin, AI_BASE_URL: 'https://model.example/v1', AI_MODEL: 'test-model', AI_API_KEY: 'test-model-secret' };
const cookieOf = (r: { headers: Record<string, unknown> }) => String(r.headers['set-cookie']).split(';')[0];
const modelResponse = (content = '这是文件说明。') => new Response(JSON.stringify({ choices: [{ message: { content } }] }), { headers: { 'content-type': 'application/json' } });
async function login(app: FastifyInstance, login = 'lin') {
  const anonymous = await app.inject('/api/portal/v1/me');
  const r = await app.inject({ method: 'POST', url: '/auth/demo', headers: { cookie: cookieOf(anonymous), origin, 'x-csrf-token': anonymous.json().csrfToken }, payload: { login } });
  assert.equal(r.statusCode, 200);
  return { cookie: cookieOf(r), origin, 'x-csrf-token': r.json().csrfToken };
}
async function fileRequest(app: FastifyInstance, headers: Record<string, string>, id = 1) {
  const tree = await app.inject({ url: `/api/portal/v1/repos/${id}/tree?ref=main`, headers });
  assert.equal(tree.statusCode, 200);
  return { commit: tree.json().commitSha, path: 'README.md', question: '解释这段代码', consent: true };
}
const ask = (app: FastifyInstance, headers: Record<string, string>, payload: unknown, id = 1) => app.inject({ method: 'POST', url: `/api/portal/v1/repos/${id}/assistant`, headers, payload: payload as Record<string, unknown> });

test('AI status and questions require authentication; disabled mode never calls a model', async t => {
  let calls = 0;
  const app = await createApp({ env: { MODE: 'demo', NODE_ENV: 'test' }, staticRoot: false, aiFetch: async () => { calls++; return modelResponse(); } });
  t.after(() => app.close());
  assert.equal((await app.inject('/api/portal/v1/ai/status')).statusCode, 401);
  const anonymous = await app.inject('/api/portal/v1/me');
  const anonymousHeaders = { cookie: cookieOf(anonymous), origin, 'x-csrf-token': anonymous.json().csrfToken };
  assert.equal((await ask(app, anonymousHeaders, {})).statusCode, 401);
  const headers = await login(app);
  const status = await app.inject({ url: '/api/portal/v1/ai/status', headers });
  assert.deepEqual(status.json(), { configured: false });
  const response = await ask(app, headers, await fileRequest(app, headers));
  assert.equal(response.statusCode, 503);
  assert.equal(response.json().error.code, 'AI_NOT_CONFIGURED');
  assert.equal(calls, 0);
});

test('AI uses server-read multi-file immutable context and never sends session or repository credentials', async t => {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  const app = await createApp({ env, staticRoot: false, aiFetch: async (url, init) => { calls.push({ url: String(url), init }); return modelResponse('<script>alert(1)</script>'); } });
  t.after(() => app.close());
  const headers = await login(app), payload = await fileRequest(app, headers);
  const status = await app.inject({ url: '/api/portal/v1/ai/status', headers });
  assert.deepEqual(status.json(), { configured: true, providerOrigin: 'https://model.example', model: 'test-model' });
  assert.ok(!status.body.includes(env.AI_API_KEY));
  payload.question = '解释 src/main.py 和 tests/test_main.py 的关系';
  const response = await ask(app, headers, payload);
  assert.equal(response.statusCode, 200, response.body);
  assert.equal(response.json().answer, '<script>alert(1)</script>');
  assert.equal(response.json().commitSha, payload.commit);
  assert.ok(response.json().sources.some((source: { path: string }) => source.path === 'src/main.py'));
  assert.ok(response.json().sources.some((source: { path: string }) => source.path === 'tests/test_main.py'));
  assert.ok(response.json().context.scannedFiles > 1);
  assert.equal(response.headers['cache-control'], 'no-store, private');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://model.example/v1/chat/completions');
  assert.equal(calls[0].init?.redirect, 'error');
  const sentHeaders = new Headers(calls[0].init?.headers);
  assert.equal(sentHeaders.get('authorization'), `Bearer ${env.AI_API_KEY}`);
  assert.equal(sentHeaders.get('cookie'), null);
  const sent = JSON.parse(String(calls[0].init?.body));
  assert.equal(sent.model, 'test-model'); assert.equal(sent.stream, false); assert.equal(sent.max_tokens, 1200);
  assert.equal(sent.tools, undefined); assert.equal(sent.messages.length, 2);
  assert.equal(sent.messages[0].role, 'system'); assert.equal(sent.messages[1].role, 'user');
  assert.match(sent.messages[0].content, /与本站和当前上下文无关/);
  assert.match(sent.messages[0].content, /固定提交.*代码片段/);
  const context = JSON.parse(sent.messages[1].content);
  const file = await app.inject({ url: `/api/portal/v1/repos/1/file?commit=${payload.commit}&path=README.md`, headers });
  const source = context.project.snippets.find((source: { path: string; commitSha: string }) => source.path === payload.path && source.commitSha === payload.commit);
  assert.equal(source.content.split('\n').map((line: string) => line.replace(/^\d+: /, '')).join('\n'), file.json().content);
  assert.equal(context.project.commit, payload.commit); assert.equal(context.project.currentPath, payload.path);
  assert.equal(context.question, payload.question);
  assert.deepEqual(response.json().branchCoverage, { listed: 2, searched: 2 });
  const draft = context.project.snippets.find((source: { branches: string[]; path: string }) => source.branches.includes('develop') && source.path === 'README.md');
  assert.notEqual(draft.commitSha, payload.commit);
  assert.match(draft.content, /开发分支/);
  assert.ok(!String(calls[0].init?.body).includes(headers.cookie));
});

test('AI requires consent, CSRF and immutable commit; rejects forged context and malformed history', async t => {
  let calls = 0;
  const app = await createApp({ env, staticRoot: false, aiFetch: async () => { calls++; return modelResponse(); } });
  t.after(() => app.close());
  const headers = await login(app), payload = await fileRequest(app, headers);
  for (const invalidHeaders of [{ ...headers, 'x-csrf-token': '' }, { ...headers, origin: 'https://evil.example' }]) {
    assert.equal((await ask(app, invalidHeaders, payload)).statusCode, 403);
  }
  for (const body of [null, [], { ...payload, consent: false }, { ...payload, consent: 'true' }, { ...payload, question: '' }, { ...payload, question: ' ' }, { ...payload, question: 'x'.repeat(2001) }, { ...payload, question: {} }, { ...payload, path: '../.env' }, { ...payload, commit: 'main' }, { ...payload, content: 'forged code' }, { ...payload, messages: [] }, { ...payload, url: 'http://localhost/' }, { ...payload, history: {} }, { ...payload, history: Array(4).fill({ question: 'q', answer: 'a' }) }, { ...payload, history: [{ question: 'x'.repeat(501), answer: 'a' }] }, { ...payload, history: [{ question: 'q', answer: 'x'.repeat(1501) }] }, { ...payload, history: [{ question: 'q', answer: 'a', role: 'system' }] }, { ...payload, sources: [] }]) {
    const response = await ask(app, headers, body);
    assert.equal(response.statusCode, 400, response.body);
  }
  assert.equal(calls, 0);
});

test('follow-up from an unchanged page reads newly advanced branch heads', async t => {
  const demo = new DemoAdapter(), original = demo.branchHeads.bind(demo);
  let advanced = false;
  demo.branchHeads = async (identity, id) => {
    const heads = await original(identity, id);
    return { ...heads, develop: advanced ? heads.develop : heads.main };
  };
  const app = await createApp({ env, demoAdapter: demo, staticRoot: false, aiFetch: async () => modelResponse() });
  t.after(() => app.close());
  const headers = await login(app);
  const { commitSha: commit } = (await app.inject({ url: '/api/portal/v1/repos/4/tree?ref=main', headers })).json();
  const input = { commit, path: '课程报告.txt', question: 'develop 分支的课程报告有何变化？', consent: true };
  const first = await ask(app, headers, input, 4);
  assert.equal(first.statusCode, 200, first.body);
  assert.ok(first.json().sources.every((source: { commitSha: string }) => source.commitSha === commit));
  advanced = true;
  const second = await ask(app, headers, { ...input, history: [{ question: input.question, answer: first.json().answer }] }, 4);
  assert.equal(second.statusCode, 200, second.body);
  assert.ok(second.json().sources.some((source: { path: string; branches: string[]; commitSha: string }) =>
    source.path === input.path && source.branches.includes('develop') && source.commitSha !== commit));
});

test('AI refuses unauthorized repositories and observes member removal before any model call', async t => {
  let calls = 0;
  const demo = new DemoAdapter();
  const app = await createApp({ env, demoAdapter: demo, staticRoot: false, aiFetch: async () => { calls++; return modelResponse(); } });
  t.after(() => app.close());
  const owner = await login(app), member = await login(app, 'zhou');
  const privateFile = await fileRequest(app, owner, 3);
  assert.equal((await ask(app, member, privateFile, 3)).statusCode, 404);
  const formerlyReadable = await fileRequest(app, member, 2);
  demo.revokeMember(2, 'zhou');
  assert.equal((await ask(app, member, formerlyReadable, 2)).statusCode, 404);
  assert.equal(calls, 0);
});

test('AI refuses to invent context when all files are unsupported; binary current file does not block project questions', async t => {
  let calls = 0;
  const demo = new DemoAdapter(), original = demo.file.bind(demo);
  demo.file = async (...args) => ({ ...await original(...args), content: null, truncated: true });
  const app = await createApp({ env, demoAdapter: demo, staticRoot: false, aiFetch: async () => { calls++; return modelResponse(); } });
  t.after(() => app.close());
  const headers = await login(app), payload = await fileRequest(app, headers);
  assert.equal((await ask(app, headers, payload)).statusCode, 422);
  assert.equal(calls, 0);
  demo.file = original;
  const binary = await ask(app, headers, { ...payload, path: 'docs/sample.bin' });
  assert.equal(binary.statusCode, 200); assert.equal(calls, 1);
  assert.ok(!binary.json().sources.some((source: { path: string }) => source.path.endsWith('.bin')));
});

test('AI suppresses answers if permission is revoked or session logged out while model responds', { timeout: 5000 }, async t => {
  for (const action of ['revoke', 'logout']) {
    const demo = new DemoAdapter();
    let release!: () => void, started!: () => void;
    const ready = new Promise<void>(resolve => { started = resolve; });
    const pending = new Promise<void>(resolve => { release = resolve; });
    const app = await createApp({ env, demoAdapter: demo, staticRoot: false, aiFetch: async () => { started(); await pending; return modelResponse('sensitive answer'); } });
    t.after(() => { release(); return app.close(); });
    const headers = await login(app, 'zhou'), payload = await fileRequest(app, headers, 2);
    const request = ask(app, headers, payload, 2).then(r => r);
    await ready;
    if (action === 'revoke') demo.revokeMember(2, 'zhou');
    else await app.inject({ method: 'POST', url: '/auth/logout', headers });
    release();
    const response = await request;
    assert.equal(response.statusCode, action === 'revoke' ? 404 : 401);
    assert.ok(!response.body.includes('sensitive answer'));
  }
});

test('AI enforces one in-flight call and a per-user minute budget', { timeout: 5000 }, async t => {
  let release!: () => void, started!: () => void, calls = 0;
  const ready = new Promise<void>(resolve => { started = resolve; });
  const pending = new Promise<void>(resolve => { release = resolve; });
  const app = await createApp({ env, staticRoot: false, aiFetch: async () => { calls++; if (calls === 1) { started(); await pending; } return modelResponse(); } });
  t.after(() => { release(); return app.close(); });
  const headers = await login(app), payload = await fileRequest(app, headers);
  const first = ask(app, headers, payload).then(r => r); await ready;
  assert.equal((await ask(app, headers, payload)).statusCode, 429);
  release(); assert.equal((await first).statusCode, 200);
  for (let i = 0; i < 4; i++) assert.equal((await ask(app, headers, payload)).statusCode, 200);
  assert.equal((await ask(app, headers, payload)).statusCode, 429);
  assert.equal(calls, 5);
  assert.equal((await ask(app, await login(app), payload)).statusCode, 429);
  assert.equal((await ask(app, await login(app, 'zhou'), payload)).statusCode, 200);
  assert.equal(calls, 6);
});

test('AI configuration rejects partial credentials, unsafe URLs and header injection', async () => {
  for (const invalid of [{ AI_API_KEY: '' }, { AI_MODEL: '' }, { AI_BASE_URL: '' }, { AI_BASE_URL: 'http://remote.example/v1' }, { AI_BASE_URL: 'https://user:password@model.example/v1' }, { AI_BASE_URL: 'https://model.example/v1?token=secret' }, { AI_BASE_URL: 'file:///tmp/model' }, { AI_API_KEY: 'key\r\nInjected: yes' }]) {
    await assert.rejects(createApp({ env: { ...env, ...invalid }, staticRoot: false }), /AI_/);
  }
  const local = await createApp({ env: { ...env, AI_BASE_URL: 'http://127.0.0.1:11434/v1' }, staticRoot: false });
  await local.close();
});

test('AI handles provider errors, timeouts, oversized and invalid responses without leaking upstream text', async t => {
  for (const fakeFetch of [
    async () => new Response('test-model-secret private diagnostic', { status: 401 }),
    async () => new Response(null, { status: 302, headers: { location: 'https://other.example' } }),
    async () => { throw new DOMException('test-model-secret timeout', 'TimeoutError'); },
    async () => new Response('not json test-model-secret'),
    async () => new Response(JSON.stringify({ choices: [] })),
    async () => new Response('x'.repeat(262_145)),
    async () => modelResponse('x'.repeat(70_000)),
  ]) {
    const app = await createApp({ env, staticRoot: false, aiFetch: fakeFetch }); t.after(() => app.close());
    const headers = await login(app);
    const response = await ask(app, headers, await fileRequest(app, headers));
    assert.ok([502, 504].includes(response.statusCode), response.body);
    assert.ok(!response.body.includes('test-model-secret'));
  }
});

test('Gitea AI reads through the OAuth user and keeps repository tokens out of the model request', async t => {
  const commit = 'a'.repeat(40), blob = 'b'.repeat(40), tree = 'c'.repeat(40), content = 'print("hello")\n';
  let modelCalls = 0;
  const json = (value: unknown) => new Response(JSON.stringify(value));
  const app = await createApp({
    env: { ...env, MODE: 'gitea', GITEA_URL: 'http://127.0.0.1:3180', GITEA_CLIENT_ID: 'client', GITEA_CLIENT_SECRET: 'gitea-client-secret' }, staticRoot: false,
    fetch: async (input, init) => {
      const url = new URL(String(input));
      if (url.pathname === '/login/oauth/access_token') return json({ access_token: 'gitea-user-token', token_type: 'bearer', expires_in: 3600, scope: OAUTH_SCOPE_STRING });
      assert.equal(new Headers(init?.headers).get('authorization'), 'Bearer gitea-user-token');
      if (url.pathname === '/api/v1/user') return json({ id: 1, login: 'lin', full_name: '林' });
      if (url.pathname === '/api/v1/repositories/42') return json({ id: 42, owner: { login: 'lin' }, name: 'private', private: true, permissions: { pull: true } });
      if (url.pathname.endsWith('/branches')) return url.searchParams.get('page') === '1'
        ? Response.json([{ name: 'main', commit: { id: commit } }], { headers: { Link: '<https://unused.invalid>; rel="next"' } })
        : json([{ name: 'team/develop', commit: { id: commit } }]);
      if (url.pathname.endsWith(`/git/commits/${commit}`)) return json({ sha: commit, commit: { tree: { sha: tree } } });
      if (url.pathname.endsWith(`/git/trees/${tree}`)) {
        assert.equal(url.searchParams.get('recursive'), 'true');
        return json({ tree: [{ type: 'blob', mode: '100644', path: 'main.py', sha: blob, size: Buffer.byteLength(content) }, { type: 'blob', mode: '120000', path: 'link.py', sha: 'd'.repeat(40), size: 1 }, { type: 'blob', mode: '100644', path: '.env', sha: 'e'.repeat(40), size: 1 }], truncated: false });
      }
      if (url.pathname.endsWith('/contents')) return json([{ type: 'file', path: 'main.py', name: 'main.py', sha: blob, size: Buffer.byteLength(content) }]);
      if (url.pathname.endsWith(`/git/blobs/${blob}`)) return json({ encoding: 'base64', content: Buffer.from(content).toString('base64'), size: Buffer.byteLength(content) });
      return new Response(null, { status: 404 });
    },
    aiFetch: async (_url, init) => {
      modelCalls++;
      assert.equal(new Headers(init?.headers).get('authorization'), `Bearer ${env.AI_API_KEY}`);
      assert.ok(!JSON.stringify(init).includes('gitea-user-token'));
      assert.ok(!JSON.stringify(init).includes('gitea-client-secret'));
      const context = JSON.parse(JSON.parse(String(init?.body)).messages[1].content);
      assert.equal(context.project.snippets[0].content, '1: print("hello")\n2: ');
      assert.deepEqual(context.project.snippets[0].branches, ['main', 'team/develop']);
      assert.deepEqual(context.project.branchCoverage, { listed: 2, searched: 2 });
      assert.deepEqual(context.project.paths, ['main.py']);
      return modelResponse();
    }
  });
  t.after(() => app.close());
  const begin = await app.inject('/auth/login');
  const state = new URL(String(begin.headers.location)).searchParams.get('state');
  const finish = await app.inject({ url: `/auth/callback?code=code&state=${state}`, headers: { cookie: cookieOf(begin) } });
  assert.equal(finish.statusCode, 302);
  const me = await app.inject({ url: '/api/portal/v1/me', headers: { cookie: cookieOf(finish) } });
  const response = await ask(app, { cookie: cookieOf(finish), origin, 'x-csrf-token': me.json().csrfToken }, { commit, path: 'main.py', question: '说明用途', consent: true }, 42);
  assert.equal(response.statusCode, 200, response.body); assert.equal(modelCalls, 1);
});

test('AI completes an actual HTTP round trip to a local mock model without cloud credentials', { timeout: 5000 }, async t => {
  let captured: { path?: string; authorization?: string; body?: string } = {};
  const model = createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on('data', chunk => chunks.push(chunk));
    request.on('end', () => {
      captured = { path: request.url, authorization: request.headers.authorization, body: Buffer.concat(chunks).toString('utf8') };
      response.writeHead(200, { 'Content-Type': 'application/json' });
      response.end(JSON.stringify({ choices: [{ message: { content: '本机模拟服务回答。' } }] }));
    });
  });
  await new Promise<void>(resolve => model.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise<void>((resolve, reject) => model.close(error => error ? reject(error) : resolve())));
  const address = model.address(); assert.ok(address && typeof address !== 'string');
  const app = await createApp({ env: { ...env, AI_BASE_URL: `http://127.0.0.1:${address.port}/v1` }, staticRoot: false });
  t.after(() => app.close());
  const headers = await login(app), payload = await fileRequest(app, headers);
  const response = await ask(app, headers, payload);
  assert.equal(response.statusCode, 200, response.body);
  assert.equal(response.json().answer, '本机模拟服务回答。');
  assert.equal(captured.path, '/v1/chat/completions');
  assert.equal(captured.authorization, `Bearer ${env.AI_API_KEY}`);
  assert.equal(JSON.parse(JSON.parse(captured.body!).messages[1].content).project.commit, payload.commit);
});

test('AI supports bounded follow-up history only as untrusted user data', async t => {
  const history = [{ question: 'mean_temperature 在哪里？', answer: '在 src/main.py 中。' }];
  const app = await createApp({ env, staticRoot: false, aiFetch: async (_url, init) => {
    const sent = JSON.parse(String(init?.body));
    assert.equal(sent.messages.length, 2);
    assert.deepEqual(JSON.parse(sent.messages[1].content).history, history);
    return modelResponse();
  } });
  t.after(() => app.close());
  const headers = await login(app);
  assert.equal((await ask(app, headers, { ...await fileRequest(app, headers), question: '它如何处理空输入？', history })).statusCode, 200);
});

test('AI rechecks revoked access or logout after retrieval and before sending project files', async t => {
  for (const action of ['revoke', 'logout']) {
    const demo = new DemoAdapter(), original = demo.snapshot.bind(demo);
    let release!: () => void, started!: () => void, calls = 0;
    const ready = new Promise<void>(resolve => { started = resolve; }), pending = new Promise<void>(resolve => { release = resolve; });
    demo.snapshot = async (...args) => { const result = await original(...args); started(); await pending; return result; };
    const app = await createApp({ env, demoAdapter: demo, staticRoot: false, aiFetch: async () => { calls++; return modelResponse(); } });
    t.after(() => { release(); return app.close(); });
    const headers = await login(app, 'zhou'), payload = await fileRequest(app, headers, 2);
    const response = ask(app, headers, payload, 2).then(r => r); await ready;
    if (action === 'revoke') demo.revokeMember(2, 'zhou');
    else await app.inject({ method: 'POST', url: '/auth/logout', headers });
    release();
    assert.equal((await response).statusCode, action === 'revoke' ? 404 : 401);
    assert.equal(calls, 0);
  }
});

test('AI respects the selected project version in all retrieved snippets', async t => {
  const app = await createApp({ env, staticRoot: false, aiFetch: async (_url, init) => {
    const project = JSON.parse(JSON.parse(String(init?.body)).messages[1].content).project;
    assert.ok(project.snippets.find((source: { path: string }) => source.path === 'README.md').content.includes('开发分支'));
    return modelResponse();
  } });
  t.after(() => app.close());
  const headers = await login(app), tree = await app.inject({ url: '/api/portal/v1/repos/1/tree?ref=develop', headers });
  assert.equal((await ask(app, headers, { commit: tree.json().commitSha, path: '', question: '介绍项目', consent: true })).statusCode, 200);
  assert.equal((await ask(app, headers, { commit: '0'.repeat(40), path: '', question: '介绍项目', consent: true })).statusCode, 404);
});
