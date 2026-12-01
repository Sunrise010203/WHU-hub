import test from 'node:test';
import assert from 'node:assert/strict';
import type { FastifyInstance, HTTPMethods } from 'fastify';
import { createApp } from './app';
import { DemoAdapter } from './demo';
import { GiteaAdapter, OAUTH_SCOPE_STRING, validateScopes } from './gitea';
import { GiteaCollaboration } from './collaboration';
import { PortalError } from './domain';
import { fixedCommit, fixedTreeFixture } from './fixed-tree-test-support';

const origin = 'http://127.0.0.1:4180';
const env = { MODE: 'demo', PORTAL_ORIGIN: origin, NODE_ENV: 'test' };
const cookie = (res: { headers: Record<string, unknown> }) => String(res.headers['set-cookie']).split(';')[0];
async function login(app: FastifyInstance, login = 'lin') {
  const anonymous = await app.inject('/api/portal/v1/me');
  const result = await app.inject({ method: 'POST', url: '/auth/demo', headers: { cookie: cookie(anonymous), origin, 'x-csrf-token': anonymous.json().csrfToken }, payload: { login } });
  return { cookie: cookie(result), origin, 'x-csrf-token': result.json().csrfToken as string };
}
test('repository lifecycle, direct collaborators, read-only role and immediate revocation', async t => {
  const app = await createApp({ env, staticRoot: false }); t.after(() => app.close());
  const lin = await login(app), chen = await login(app, 'chen');
  const call = (method: HTTPMethods, path: string, payload?: object, headers = lin) => app.inject({ method, url: `/api/portal/v1${path}`, headers, payload });
  const created = await call('POST', '/repos', { name: 'phase-two', description: '测试项目', visibility: 'private' });
  assert.equal(created.statusCode, 200, created.body); const id = created.json().id, root = `/repos/${id}`;
  assert.equal(created.json().permissions.admin, true);
  assert.equal((await call('POST', '/repos', { name: 'phase-two', description: '重复名称检查', visibility: 'private' })).statusCode, 409);
  assert.equal((await call('GET', root, undefined, chen)).statusCode, 404);
  assert.equal((await call('PUT', `${root}/members/chen`, { permission: 'read' })).statusCode, 200);
  assert.equal((await call('GET', root, undefined, chen)).json().permissions.write, false);
  assert.equal((await call('GET', `${root}/members`, undefined, chen)).statusCode, 403);
  assert.equal((await call('PATCH', `${root}/settings`, { name: 'evil', visibility: 'campus', defaultBranch: 'main' }, chen)).statusCode, 403);
  assert.equal((await call('POST', `${root}/pulls`, { title: 'x', base: 'main', head: 'develop' }, chen)).statusCode, 403);
  assert.equal((await call('PUT', `${root}/members/lin`, { permission: 'read' })).statusCode, 409);
  assert.equal((await call('PATCH', `${root}/settings`, { name: 'phase-renamed', description: 'updated', visibility: 'campus', defaultBranch: 'main' })).statusCode, 200);
  assert.equal((await call('GET', root)).json().name, 'phase-renamed');
  assert.equal((await call('DELETE', `${root}/members/chen`)).statusCode, 200);
  assert.equal((await call('PATCH', `${root}/settings`, { name: 'phase-renamed', visibility: 'private', defaultBranch: 'main' })).statusCode, 200);
  assert.equal((await call('GET', `${root}/issues`, undefined, chen)).statusCode, 404);
  const commits = await call('GET', `${root}/commits`);
  assert.match(commits.json().items[0].sha, /^[a-f0-9]{40}$/);
});
test('Issue creation, safe Markdown content, discussion, author-only state and pagination', async t => {
  const app = await createApp({ env, staticRoot: false }); t.after(() => app.close());
  const lin = await login(app), chen = await login(app, 'chen');
  const call = (method: HTTPMethods, path: string, payload?: object, headers = lin) => app.inject({ method, url: `/api/portal/v1/repos/1${path}`, headers, payload });
  const created = await call('POST', '/issues', { title: 'Issue', body: '# 标题\n<script>not executable</script>' });
  assert.equal(created.statusCode, 200); const index = created.json().number;
  assert.equal((await call('POST', `/issues/${index}/comments`, { body: '**review**' }, chen)).statusCode, 200);
  assert.equal((await call('GET', `/issues/${index}/comments`)).json().items[0].author.login, 'chen');
  assert.equal((await call('PATCH', `/issues/${index}`, { state: 'closed' }, chen)).statusCode, 403);
  assert.equal((await call('PATCH', `/issues/${index}`, { state: 'closed' })).json().state, 'closed');
  assert.equal((await call('GET', '/issues?state=open')).json().items.length, 0);
  assert.equal((await call('GET', '/issues?state=closed')).json().items.length, 1);
  assert.equal((await call('PATCH', `/issues/${index}`, { state: 'open' })).json().state, 'open');
  assert.equal((await call('GET', `/pulls/${index}/comments`)).statusCode, 404);
  for (let i = 0; i < 20; i++) await call('POST', '/issues', { title: `issue-${i}` });
  const first = (await call('GET', '/issues?page=1')).json(), next = (await call('GET', '/issues?page=2')).json();
  assert.equal(first.items.length, 20); assert.equal(first.hasMore, true); assert.equal(next.items.length, 1); assert.equal(next.hasMore, false);
});
test('PR diff, reviews, stale head protection, merge, immutable merged state and fixed commit reads', async t => {
  const app = await createApp({ env, staticRoot: false }); t.after(() => app.close());
  const lin = await login(app), zhou = await login(app, 'zhou'), chen = await login(app, 'chen');
  const call = (method: HTTPMethods, path: string, payload?: object, headers = lin) => app.inject({ method, url: `/api/portal/v1/repos/2${path}`, headers, payload });
  const created = await call('POST', '/pulls', { title: '开发说明', body: '## changes', base: 'main', head: 'develop' });
  assert.equal(created.statusCode, 200, created.body); const pr = created.json(), root = `/pulls/${pr.number}`;
  assert.equal((await call('GET', `/issues/${pr.number}`)).statusCode, 404);
  assert.match((await call('GET', `${root}/diff?head=${pr.headSha}&base=${pr.baseSha}`)).json().text, /\+## 开发分支/);
  assert.equal((await call('GET', `${root}/diff?head=${'0'.repeat(40)}&base=${pr.baseSha}`)).statusCode, 409);
  assert.equal((await call('POST', `${root}/reviews`, { event: 'APPROVED', body: '', commit: pr.headSha })).statusCode, 422);
  assert.equal((await call('POST', `${root}/reviews`, { event: 'APPROVED', body: '通过', commit: pr.headSha }, zhou)).statusCode, 200);
  assert.equal((await call('GET', `${root}/reviews`)).json().items[0].state, 'APPROVED');
  assert.equal((await call('POST', `${root}/merge`, { method: 'merge', head: '0'.repeat(40) })).statusCode, 409);
  assert.equal((await call('POST', `${root}/merge`, { method: 'merge', head: pr.headSha }, chen)).statusCode, 404);
  assert.equal((await call('POST', `${root}/merge`, { method: 'merge', head: pr.headSha }, zhou)).statusCode, 200);
  assert.equal((await call('GET', root)).json().merged, true);
  assert.equal((await call('PATCH', root, { state: 'open' })).statusCode, 409);
  assert.equal((await call('POST', `${root}/merge`, { method: 'merge', head: pr.headSha })).statusCode, 409);
  assert.equal((await call('GET', `/file?commit=${pr.baseSha}&path=README.md`)).json().commitSha, pr.baseSha);
});
test('all collaboration writes enforce CSRF; validation rejects mass assignment and injection', async t => {
  const demo = new DemoAdapter(), app = await createApp({ env, demoAdapter: demo, staticRoot: false }); t.after(() => app.close());
  const headers = await login(app);
  for (const [method, path, payload] of [
    ['POST', '/repos', { name: 'x', visibility: 'private' }], ['PATCH', '/repos/1/settings', {}], ['PUT', '/repos/1/members/chen', {}], ['DELETE', '/repos/1/members/chen', undefined], ['POST', '/repos/1/issues', {}], ['PATCH', '/repos/1/issues/1', {}], ['POST', '/repos/1/issues/1/comments', {}], ['POST', '/repos/1/pulls', {}], ['POST', '/repos/1/pulls/1/reviews', {}], ['POST', '/repos/1/pulls/1/merge', {}]
  ] as const) {
    const result = await app.inject({ method, url: `/api/portal/v1${path}`, payload, headers: { cookie: headers.cookie, origin: 'https://evil.test' } }); assert.equal(result.statusCode, 403);
  }
  for (const [path, payload] of [
    ['/repos', { name: '../escape', visibility: 'private' }], ['/repos', { name: 'safe', visibility: 'private', owner: 'zhou' }], ['/repos', { name: 'safe', visibility: 'public' }], ['/repos/1/issues', { title: 'x'.repeat(201) }], ['/repos/1/issues', { title: 'x', body: 'a'.repeat(10001) }], ['/repos/1/pulls', { title: 'x', base: 'main', head: '../../x' }], ['/repos/1/pulls/1/merge', { method: 'merge', head: 'a'.repeat(40), force_merge: true }]
  ]) assert.equal((await app.inject({ method: 'POST', url: `/api/portal/v1${path}`, headers, payload })).statusCode, 400);
  for (const path of ['/repos/1/issues?page=0', '/repos/1/pulls?state=evil', '/repos/1/commits?ref=..%2Fsecrets']) assert.equal((await app.inject({ url: `/api/portal/v1${path}`, headers })).statusCode, 400);
  demo.setVisibility(1, 'private'); demo.revokeMember(1, 'lin');
  assert.equal((await app.inject({ method: 'POST', url: '/api/portal/v1/repos/1/issues', headers, payload: { title: 'revoked' } })).statusCode, 404);
});

const config = { giteaUrl: 'http://127.0.0.1:3180', clientId: 'client', clientSecret: 'fake', portalOrigin: origin };
const identity = { user: { id: 1, login: 'lin', name: '林' }, accessToken: 'user-token' };
const repo = { id: 1, owner: 'lin', name: 'repo', description: '', visibility: 'private' as const, language: '', updatedAt: '', stars: 0, defaultBranch: 'main', htmlUrl: '', topics: [], permissions: { read: true, write: true, admin: true } };
const head = 'a'.repeat(40), base = 'b'.repeat(40);
const upstreamPull = { number: 1, title: 'PR', body: '', state: 'open', user: { id: 1, login: 'lin' }, created_at: '', updated_at: '', head: { ref: 'develop', sha: head, repo: { id: 1 } }, base: { ref: 'main', sha: base, repo: { id: 1 } }, merged: false, mergeable: true };
test('pinned PR validates both branches before writing and never sends expected SHAs as Gitea fields', async t => {
  const fixture = await fixedTreeFixture(); t.after(() => fixture.app.close());
  const url = '/api/portal/v1/repos/1/pulls';
  const payload = { title: 'Review report', base: 'main', head: 'report/v2', baseSha: base, headSha: head };
  const submit = (data: object, suffix = '') => fixture.app.inject({ method: 'POST', url: url + suffix, headers: fixture.headers, payload: data });
  for (const data of [{ ...payload, baseSha: undefined }, { ...payload, headSha: 'latest' }, { ...payload, head: 'owner:report' }, { ...payload, headSha: base }]) {
    assert.equal((await submit(data)).statusCode, 400);
  }
  assert.equal((await submit(payload, '?force=true')).statusCode, 400);

  const calls: string[] = [];
  let currentHead = 'c'.repeat(40), mismatch = false;
  const pull = { ...upstreamPull, title: payload.title, user: { id: 1, login: 'owner' }, head: { ...upstreamPull.head, ref: payload.head } };
  fixture.state.hook = async (upstream, init) => {
    if (upstream.pathname.includes('/branches/')) {
      const name = decodeURIComponent(upstream.pathname.split('/branches/')[1]); calls.push(name);
      return Response.json({ name, commit: { id: name === 'main' ? base : currentHead } });
    }
    if (upstream.pathname.endsWith('/pulls') && init?.method === 'POST') {
      calls.push('POST');
      assert.deepEqual(JSON.parse(String(init.body)), { title: payload.title, body: '', base: payload.base, head: payload.head });
      return Response.json(mismatch ? { ...pull, head: { ...pull.head, sha: 'c'.repeat(40) } } : pull, { status: 201 });
    }
  };
  const stale = await submit(payload);
  assert.equal(stale.statusCode, 409); assert.equal(stale.json().error.code, 'STALE_PULL');
  assert.deepEqual(calls, ['main', 'report/v2']);
  currentHead = head;
  const good = await submit(payload);
  assert.equal(good.statusCode, 200, good.body); assert.equal(good.json().headSha, head);
  mismatch = true;
  const uncertain = await submit(payload);
  assert.equal(uncertain.statusCode, 503); assert.equal(uncertain.json().error.code, 'PULL_CREATE_OUTCOME_UNKNOWN');
  assert.equal(calls.filter(call => call === 'POST').length, 2);
});
test('file history forwards only a fixed SHA and literal path, and returns only commit metadata', async t => {
  const fixture = await fixedTreeFixture(); t.after(() => fixture.app.close());
  const path = '报告/课程 报告.pdf', root = '/api/portal/v1/repos/1/file-history?';
  const query = new URLSearchParams({ commit: fixedCommit, path });
  let calls = 0;
  fixture.state.hook = async url => {
    if (!url.pathname.endsWith('/commits')) return;
    calls++;
    assert.deepEqual(Object.fromEntries(url.searchParams), { sha: fixedCommit, path, page: '1', stat: 'false', verification: 'false', files: 'false' });
    return Response.json([{ sha: base, commit: { message: '报告初版', author: { name: '学生', date: '2026-11-20T00:00:00Z', email: 'private@example.invalid' } } }]);
  };
  const valid = await fixture.app.inject({ url: root + query, headers: fixture.headers });
  assert.equal(valid.statusCode, 200, valid.body);
  assert.deepEqual(valid.json(), { commitSha: fixedCommit, path, items: [{ sha: base, message: '报告初版', author: '学生', createdAt: '2026-11-20T00:00:00Z' }] });
  for (const invalidQuery of [query + '&page=2', query + '&path=elsewhere', 'commit=main&path=report.pdf', ...['', '../report.pdf', '*.pdf', ':(glob)report.pdf', 'report[1].pdf'].map(path => new URLSearchParams({ commit: fixedCommit, path }).toString())]) {
    assert.equal((await fixture.app.inject({ url: root + invalidQuery, headers: fixture.headers })).statusCode, 400);
  }
  assert.equal(calls, 1);
  fixture.state.revoked = true;
  assert.equal((await fixture.app.inject({ url: root + query, headers: fixture.headers })).statusCode, 404);
  assert.equal(calls, 1);
});
test('file history fails closed for malformed results or revocation during the upstream read', async t => {
  const fixture = await fixedTreeFixture(); t.after(() => fixture.app.close());
  const url = '/api/portal/v1/repos/1/file-history?commit=' + fixedCommit + '&path=report.pdf';
  const row = { sha: base, commit: { message: 'Report update', author: { name: 'Student', date: '2026-11-20T00:00:00Z' } } };
  for (const data of [{}, [{ ...row, sha: 'main' }], [row, row], Array.from({ length: 101 }, () => row)]) {
    fixture.state.hook = async upstream => upstream.pathname.endsWith('/commits') ? Response.json(data) : undefined;
    assert.equal((await fixture.app.inject({ url, headers: fixture.headers })).statusCode, 502);
  }
  fixture.state.hook = async upstream => {
    if (!upstream.pathname.endsWith('/commits')) return;
    fixture.state.revoked = true;
    return Response.json([row]);
  };
  assert.equal((await fixture.app.inject({ url, headers: fixture.headers })).statusCode, 404);
});
test('file history does not disclose results if the session ends during the final repository check', async t => {
  const fixture = await fixedTreeFixture(); t.after(() => fixture.app.close());
  let readHistory = false;
  fixture.state.hook = async upstream => {
    if (upstream.pathname.endsWith('/commits')) {
      readHistory = true;
      return Response.json([{ sha: base, commit: { message: 'Report update', author: { name: 'Student', date: '2026-11-20T00:00:00Z' } } }]);
    }
    if (readHistory && upstream.pathname === '/api/v1/repositories/1') {
      await fixture.app.inject({ method: 'POST', url: '/auth/logout', headers: fixture.headers });
    }
  };
  const result = await fixture.app.inject({ url: '/api/portal/v1/repos/1/file-history?commit=' + fixedCommit + '&path=report.pdf', headers: fixture.headers });
  assert.equal(result.statusCode, 401);
});
test('Gitea same-repo review submissions are blocked for every event without publishing native drafts', async () => {
  const calls: string[] = [];
  const service = new GiteaCollaboration(new GiteaAdapter(config, async (_url, init) => { calls.push(init?.method || 'GET'); return Response.json(upstreamPull); }));
  for (const event of ['COMMENT', 'APPROVED', 'REQUEST_CHANGES'] as const) await assert.rejects(service.review(identity, repo, 1, event, 'Visible text only', head), (e: unknown) => e instanceof PortalError && e.status === 422 && e.code === 'REVIEW_DRAFT_ISOLATION_UNSUPPORTED');
  assert.ok(calls.every(method => method === 'GET'));
});
test('Gitea writes carry user credentials, safe merge options, exact scope and handle 204 and raw diff', async () => {
  const calls: Array<{ path: string; method: string; body?: Record<string, unknown> }> = [];
  const adapter = new GiteaAdapter(config, async (url, init) => {
    assert.equal(new Headers(init?.headers).get('authorization'), 'Bearer user-token'); assert.equal(init?.redirect, 'manual');
    const path = new URL(String(url)).pathname, method = init?.method || 'GET', body = init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ path, method, body });
    if (path.endsWith('.diff')) return new Response('diff --git a/x b/x\n-old\n+new');
    if (path.endsWith('/merge') || path.includes('/collaborators/')) return new Response(null, { status: 204 });
    return Response.json(upstreamPull);
  });
  const service = new GiteaCollaboration(adapter);
  await service.setMember(identity, repo, 'chen', 'write'); await service.setMember(identity, repo, 'chen', null);
  assert.match((await service.diff(identity, repo, 1, head, base)).text, /\+new/);
  await assert.rejects(service.merge(identity, repo, 1, 'merge', base), (e: unknown) => e instanceof PortalError && e.status === 409);
  assert.equal(calls.filter(x => x.path.endsWith('/merge')).length, 0);
  await service.merge(identity, repo, 1, 'squash', head);
  assert.deepEqual(calls.at(-1)?.body, { Do: 'squash', head_commit_id: head, force_merge: false, merge_when_checks_succeed: false });
  validateScopes(OAUTH_SCOPE_STRING);
  assert.throws(() => validateScopes('read:user read:repository read:organization'));
});
test('Gitea conflicts and validation stay safe; oversized responses and redirects are rejected', async () => {
  for (const status of [400, 405, 409, 422, 403, 401]) {
    const adapter = new GiteaAdapter(config, async () => new Response('private credential error detail', { status }));
    await assert.rejects(adapter.request('/api/v1/fixed', identity), (e: unknown) => e instanceof PortalError && !e.message.includes('credential') && e.status === ({ 400: 422, 405: 409, 409: 409, 422: 422, 403: 404, 401: 401 }[status]));
  }
  for (const response of [new Response(null, { status: 302, headers: { location: 'https://evil.test' } }), new Response('a'.repeat(4 * 1024 * 1024 + 1))]) {
    const adapter = new GiteaAdapter(config, async () => response);
    await assert.rejects(adapter.request('/fixed.diff', identity, {}, 'text'), (e: unknown) => e instanceof PortalError && [502, 413].includes(e.status));
  }
});
test('Diff is version-checked before and after retrieval and bounded for browser rendering', async () => {
  let changed = false;
  const moving = new GiteaCollaboration(new GiteaAdapter(config, async url => {
    if (String(url).endsWith('.diff')) { changed = true; return new Response('+new'); }
    return Response.json({ ...upstreamPull, head: { ...upstreamPull.head, sha: changed ? base : head } });
  }));
  await assert.rejects(moving.diff(identity, repo, 1, head, base), (e: unknown) => e instanceof PortalError && e.status === 409);
  for (const content of ['a'.repeat(1024 * 1024 + 1), '\n'.repeat(20001)]) {
    const huge = new GiteaCollaboration(new GiteaAdapter(config, async url => String(url).endsWith('.diff') ? new Response(content) : Response.json(upstreamPull)));
    await assert.rejects(huge.diff(identity, repo, 1, head, base), (e: unknown) => e instanceof PortalError && e.status === 413);
  }
});

test('repository creation enforces non-blank description, license, college and normalized topics', async t => {
  const app = await createApp({ env, staticRoot: false }); t.after(() => app.close());
  const lin = await login(app);
  const call = (method: HTTPMethods, path: string, payload?: object) => app.inject({ method, url: `/api/portal/v1${path}`, headers: lin, payload });

  for (const bad of [
    { name: 'no-desc', description: '', visibility: 'private' },
    { name: 'space-desc', description: '   \n  ', visibility: 'private' },
    { name: 'bad-lic', description: 'valid', visibility: 'private', license: 'WTFPL' },
    { name: 'bad-col', description: 'valid', visibility: 'private', college: 'unknown' },
    { name: 'bad-topic-prefix', description: 'valid', visibility: 'private', topics: ['luojia-college-cs'] },
    { name: 'bad-topic-chars', description: 'valid', visibility: 'private', topics: ['bad topic!'] },
  ]) {
    assert.equal((await call('POST', '/repos', bad)).statusCode, 400);
  }

  const withMit = await call('POST', '/repos', {
    name: 'with-mit',
    description: '包含 MIT 许可证的项目',
    visibility: 'campus',
    license: 'MIT',
    college: 'cs',
    topics: ['Python', 'ai-lab', 'python'],
  });
  assert.equal(withMit.statusCode, 200, withMit.body);
  const created = withMit.json();
  assert.equal(created.license, 'MIT');
  assert.equal(created.college, 'cs');
  assert.ok(created.topics.includes('luojia-college-cs'));
  assert.ok(created.topics.includes('luojia-license-mit'));
  assert.ok(created.topics.includes('python'));
  assert.ok(created.topics.includes('ai-lab'));

  const tree = await call('GET', `/repos/${created.id}/tree?ref=main&path=`);
  assert.equal(tree.statusCode, 200);
  assert.ok(tree.json().entries.some((e: { name: string }) => e.name === 'LICENSE'));
  const licenseFile = await call('GET', `/repos/${created.id}/file?commit=${tree.json().commitSha}&path=LICENSE`);
  assert.equal(licenseFile.statusCode, 200);
  assert.match(licenseFile.json().content, /MIT License/);

  const noLic = await call('POST', '/repos', { name: 'no-lic', description: '暂不选许可证', visibility: 'private', license: '' });
  assert.equal(noLic.statusCode, 200, noLic.body);
  assert.equal(noLic.json().license, undefined);
  const noLicTree = await call('GET', `/repos/${noLic.json().id}/tree?ref=main&path=`);
  assert.ok(!noLicTree.json().entries.some((e: { name: string }) => e.name === 'LICENSE'));

  const updated = await call('PATCH', `/repos/${created.id}/settings`, {
    name: 'with-mit',
    description: '更新后的简介',
    visibility: 'campus',
    defaultBranch: 'main',
    college: 'se',
  });
  assert.equal(updated.statusCode, 200, updated.body);
  assert.equal(updated.json().college, 'se');
  assert.ok(updated.json().topics.includes('luojia-college-se'));
  assert.ok(updated.json().topics.includes('luojia-license-mit'));
  assert.ok(updated.json().topics.includes('python'));
});

test('Gitea create passes license template, persists normalized topics and preserves other tags on settings update', async () => {
  const calls: Array<{ method: string; path: string; body?: any }> = [];
  let storedTopics: string[] = [];
  const adapter = new GiteaAdapter(config, async (url, init) => {
    const path = new URL(String(url)).pathname, method = init?.method || 'GET';
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ method, path, body });
    if (path === '/api/v1/user/repos' && method === 'POST') {
      assert.equal(body.license, 'MIT');
      assert.equal(body.auto_init, true);
      return Response.json({ id: 42 });
    }
    if (path === '/api/v1/repositories/42') {
      return Response.json({
        id: 42,
        owner: { id: 1, login: 'lin', type: 'User' },
        name: 'gitea-mit',
        description: 'Gitea desc',
        private: true,
        default_branch: 'main',
        topics: storedTopics,
        permissions: { pull: true, push: true, admin: true },
      });
    }
    if (path.endsWith('/topics') && method === 'PUT') {
      storedTopics = body.topics;
      return new Response(null, { status: 204 });
    }
    if (path.endsWith('/topics') && method === 'GET') {
      return Response.json({ topics: storedTopics });
    }
    if (path === '/api/v1/repos/lin/gitea-mit' && method === 'PATCH') {
      return Response.json({ id: 42 });
    }
    throw new Error(`Unexpected call: ${method} ${path}`);
  });
  const service = new GiteaCollaboration(adapter);
  const created = await service.create(identity, {
    name: 'gitea-mit',
    description: 'Gitea desc',
    visibility: 'private',
    scenario: 'research',
    license: 'MIT',
    college: 'cs',
    topics: ['java', 'systems'],
  });
  assert.equal(created.license, 'MIT');
  assert.equal(created.college, 'cs');
  assert.deepEqual(storedTopics, ['luojia-scenario-research', 'luojia-college-cs', 'luojia-license-mit', 'java', 'systems']);

  const updated = await service.settings(identity, created, {
    name: 'gitea-mit',
    description: '',
    visibility: 'private',
    defaultBranch: 'main',
    college: 'cyber',
  });
  assert.equal(updated.college, 'cyber');
  assert.deepEqual(storedTopics, ['luojia-scenario-research', 'luojia-college-cyber', 'luojia-license-mit', 'java', 'systems']);
});
