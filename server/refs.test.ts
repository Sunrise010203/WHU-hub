import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from './app';
import { GiteaAdapter, OAUTH_SCOPE_STRING } from './gitea';
import { PortalError } from './domain';
import { createRef, listRefs, resolveRef, validateRefCreate, refWriteEnabled } from './refs';
import { loginScopes } from './management-auth';

const origin = 'http://127.0.0.1:4180', a = 'a'.repeat(40), b = 'b'.repeat(40), c = 'c'.repeat(40), d = 'd'.repeat(40);
const identity = { user: { id: 1, login: 'writer', name: 'Writer' }, accessToken: 'fake-ref-user-token' };
const config = { giteaUrl: 'http://127.0.0.1:3980', clientId: 'fake-client', clientSecret: 'fake-secret', portalOrigin: origin };
const repo = { id: 1, owner: 'writer', name: 'repo', description: '', visibility: 'private' as const, language: '', updatedAt: '', stars: 0, defaultBranch: 'main', htmlUrl: '', topics: [], permissions: { read: true, write: true, admin: true } };
const input = (extra = {}) => ({ kind: 'branch', name: 'feature/设计', baseBranch: 'main', baseSha: a, ...extra });
const failure = (code: string, status?: number) => (error: unknown) => error instanceof PortalError && error.code === code && (status === undefined || error.status === status);

function fixture(oauthScope = OAUTH_SCOPE_STRING) {
  const branches = new Map([['main', a], ['same-name', b]]), tags = new Map([['same-name', { id: a, commit: a }], ['v1/设计', { id: c, commit: a }]]);
  const objects = new Map([[c, { type: 'commit', sha: a }], [d, { type: 'tag', sha: c }]]);
  const calls: Array<{ path: string; query: string; method: string; body: any }> = [];
  const state = { writable: true, readable: true, empty: false, accessCalls: 0, hook: undefined as undefined | ((path: string, init?: RequestInit) => Response | undefined | Promise<Response | undefined>) };
  const fetcher: typeof fetch = async (url, init) => {
    const parsed = new URL(String(url)), path = parsed.pathname, method = init?.method || 'GET', body = init?.body && !path.includes('/oauth/') ? JSON.parse(String(init.body)) : undefined;
    calls.push({ path, query: parsed.search, method, body });
    const overridden = await state.hook?.(path, init); if (overridden) return overridden;
    if (path === '/login/oauth/access_token') return Response.json({ access_token: identity.accessToken, expires_in: 3600, token_type: 'bearer', scope: oauthScope });
    assert.equal(new Headers(init?.headers).get('authorization'), `Bearer ${identity.accessToken}`);
    if (path === '/api/v1/user') return Response.json({ id: 1, login: 'writer' });
    if (path === '/api/v1/repositories/1') return state.readable ? Response.json({ id: 1, owner: { login: 'writer' }, name: 'repo', private: true, empty: state.empty, default_branch: 'main', permissions: { pull: true, push: state.writable, admin: true } }) : new Response(null, { status: 404 });
    if (path.startsWith('/api/v1/repositories/')) return new Response(null, { status: 404 });
    const suffix = path.replace('/api/v1/repos/writer/repo', '');
    if (suffix.startsWith('/git/commits/')) { const sha = suffix.split('/').at(-1)!; return [a, b].includes(sha) ? Response.json({ sha }) : new Response(null, { status: 404 }); }
    if (suffix.startsWith('/git/tags/')) { const sha = suffix.split('/').at(-1)!, object = objects.get(sha); return object ? Response.json({ sha, object, message: 'Annotation\n' }) : new Response(null, { status: 404 }); }
    const branchData = (name: string, sha: string) => ({ name, commit: { id: sha }, protected: false });
    const tagData = (name: string, tag: { id: string; commit: string }) => ({ name, id: tag.id, commit: { sha: tag.commit }, message: tag.id === tag.commit ? '' : 'Annotation\n' });
    if (suffix === '/branches' && method === 'POST') {
      if (branches.has(body.new_branch_name)) return new Response(null, { status: 409 });
      branches.set(body.new_branch_name, body.old_ref_name); return Response.json(branchData(body.new_branch_name, body.old_ref_name), { status: 201 });
    }
    if (suffix === '/tags' && method === 'POST') {
      if (tags.has(body.tag_name)) return new Response(null, { status: 409 });
      const tag = { id: body.message ? c : body.target, commit: body.target }; tags.set(body.tag_name, tag); return Response.json(tagData(body.tag_name, tag), { status: 201 });
    }
    if (method === 'GET' && ['/branches', '/tags'].includes(suffix)) {
      const page = Number(parsed.searchParams.get('page') || 1), limit = Number(parsed.searchParams.get('limit') || 50);
      const all = suffix === '/branches' ? [...branches].map(([n, s]) => branchData(n, s)) : [...tags].map(([n, t]) => tagData(n, t));
      return Response.json(all.slice((page - 1) * limit, page * limit));
    }
    if (method === 'GET' && suffix.startsWith('/branches/')) { const name = decodeURIComponent(suffix.slice(10)), sha = branches.get(name); return sha ? Response.json(branchData(name, sha)) : new Response(null, { status: 404 }); }
    if (method === 'GET' && suffix.startsWith('/tags/')) { const name = decodeURIComponent(suffix.slice(6)), tag = tags.get(name); return tag ? Response.json(tagData(name, tag)) : new Response(null, { status: 404 }); }
    throw new Error(`Unexpected ref fixture: ${method} ${path}`);
  };
  const adapter = new GiteaAdapter(config, fetcher);
  const access = async () => { state.accessCalls++; if (!state.readable) throw new PortalError(404, 'NOT_FOUND', 'Unavailable'); return { identity, repo: { ...repo, empty: state.empty, permissions: { ...repo.permissions, write: state.writable } } }; };
  return { adapter, access, fetcher, state, calls, branches, tags, objects };
}
const nativeWrites = (f: ReturnType<typeof fixture>) => f.calls.filter(call => call.method !== 'GET' && call.path.startsWith('/api/v1/repos/'));

test('ref create validation accepts only typed pinned requests and safe Unicode NFC names', () => {
  assert.equal(validateRefCreate(input()).name, 'feature/设计');
  assert.equal(validateRefCreate(input({ kind: 'tag', name: 'main', message: 'Annotation\nline two' })).kind, 'tag');
  for (const name of ['HEAD', a, 'refs/heads/new', 'a//b', 'a/.b', 'a.lock', 'A.LOCK', 'a.', 'NUL.txt', '../x', '/x', 'a:b', 'a\\b', 'e\u0301', 'bad\ud800', 'git~1/x']) assert.throws(() => validateRefCreate(input({ name })), failure('INVALID_REF_REQUEST'), name);
  for (const extra of [{ name: 'main' }, { kind: 'all' }, { baseSha: 'short' }, { force: true }, { author: {} }, { message: '' }, { kind: 'tag', message: '   ' }, { kind: 'tag', message: '\0' }, { kind: 'tag', message: 'x'.repeat(2001) }, { kind: 'tag', message: '\ud800' }, { kind: 'tag', message: 1 }]) assert.throws(() => validateRefCreate(input(extra)), failure('INVALID_REF_REQUEST'));
});

test('ref write switch is independent, opt-in and rejects malformed values', () => {
  assert.equal(refWriteEnabled({}), false); assert.equal(refWriteEnabled({ WEB_WRITE_ENABLED: 'true' }), false);
  assert.equal(refWriteEnabled({ WEB_REFS_ENABLED: 'true' }), true); assert.equal(refWriteEnabled({ WEB_REFS_ENABLED: 'false' }), false);
  assert.throws(() => refWriteEnabled({ WEB_REFS_ENABLED: 'yes' }));
});

test('ref lists use fixed pagination, preserve types and separate annotated object and commit SHAs', async () => {
  const f = fixture(); for (let n = 0; n < 22; n++) f.branches.set(`feature-${n}`, a);
  const first = await listRefs(f.adapter, { kind: 'branch' }, f.access), second = await listRefs(f.adapter, { kind: 'branch', page: '2' }, f.access);
  assert.equal(first.items.length, 20); assert.equal(first.hasMore, true); assert.equal(second.items.length, 4); assert.equal(second.hasMore, false);
  assert.equal(new Set([...first.items, ...second.items].map(item => item.name)).size, 24);
  const tags = await listRefs(f.adapter, { kind: 'tag' }, f.access); assert.equal(tags.items[1].objectSha, c); assert.equal(tags.items[1].commitSha, a);
  assert.ok(f.calls.filter(call => /\/(branches|tags)$/.test(call.path)).every(call => call.query.includes('limit=20')));
});

test('ref queries reject unknown, repeated, unbounded or ambiguous inputs without native calls', async () => {
  const f = fixture();
  for (const query of [{}, { kind: 'all' }, { kind: ['branch'] }, { kind: 'branch', page: null }, { kind: 'branch', page: '0' }, { kind: 'branch', page: '10001' }, { kind: 'branch', page: ['1'] }, { kind: 'branch', limit: '50' }]) await assert.rejects(listRefs(f.adapter, query, f.access), failure('INVALID_REF_REQUEST'));
  for (const query of [{ kind: 'tag' }, { kind: 'tag', name: '../x' }, { kind: 'tag', name: ['x'] }, { kind: 'tag', name: 'x', url: 'https://evil.invalid' }]) await assert.rejects(resolveRef(f.adapter, query, f.access), failure('INVALID_REF_REQUEST'));
  assert.equal(f.calls.length, 0);
});

test('exact resolution disambiguates same-name branch/tag and rejects missing refs without fallback', async () => {
  const f = fixture();
  assert.equal((await resolveRef(f.adapter, { kind: 'branch', name: 'same-name' }, f.access)).commitSha, b);
  assert.equal((await resolveRef(f.adapter, { kind: 'tag', name: 'same-name' }, f.access)).commitSha, a);
  assert.equal((await resolveRef(f.adapter, { kind: 'tag', name: 'v1/设计' }, f.access)).objectSha, c);
  await assert.rejects(resolveRef(f.adapter, { kind: 'branch', name: 'missing' }, f.access), failure('NOT_FOUND', 404));
  assert.ok(!f.calls.some(call => call.path.includes('/git/refs')));
});

test('empty repository lists are empty, exact reads fail and create never initializes a repository', async () => {
  const f = fixture(); f.state.empty = true;
  assert.deepEqual(await listRefs(f.adapter, { kind: 'tag' }, f.access), { items: [], page: 1, hasMore: false });
  await assert.rejects(resolveRef(f.adapter, { kind: 'branch', name: 'main' }, f.access), failure('NOT_FOUND'));
  await assert.rejects(createRef(f.adapter, input(), f.access), failure('UNSUPPORTED_REF', 422)); assert.equal(f.calls.length, 0);
});

test('invalid native list shapes, duplicate names, oversized pages and non-commit tag targets fail closed', async () => {
  for (const data of [null, {}, [{ name: 'bad', id: c, commit: { sha: 'short' } }], [{ name: 'bad', id: c, commit: { sha: d } }], Array.from({ length: 21 }, () => ({ name: 'x', id: a, commit: { sha: a } })), [{ name: 'same', id: a, commit: { sha: a } }, { name: 'same', id: a, commit: { sha: a } }]]) {
    const f = fixture(); f.state.hook = path => path.endsWith('/tags') ? Response.json(data) : undefined;
    await assert.rejects(listRefs(f.adapter, { kind: 'tag' }, f.access));
  }
});

test('annotated chains are bounded, detect cycles and verify advertised target and object type', async () => {
  const f = fixture(); f.tags.set('nested', { id: d, commit: a });
  assert.equal((await resolveRef(f.adapter, { kind: 'tag', name: 'nested' }, f.access)).objectSha, d);
  for (const object of [{ type: 'blob', sha: a }, { type: 'tag', sha: c }, { type: 'commit', sha: b }]) {
    f.objects.set(c, object); await assert.rejects(resolveRef(f.adapter, { kind: 'tag', name: 'v1/设计' }, f.access), failure('UNSUPPORTED_REF', 422));
  }
  const deep = fixture(); deep.state.hook = path => path.includes('/git/tags/') ? Response.json({ sha: path.split('/').at(-1), object: { type: 'tag', sha: path.endsWith(c) ? d : c } }) : undefined;
  await assert.rejects(resolveRef(deep.adapter, { kind: 'tag', name: 'v1/设计' }, deep.access)); assert.ok(deep.calls.filter(call => call.path.includes('/git/tags/')).length <= 4);
});

test('four-layer annotation resolves but a fifth layer or forged branch/commit metadata is rejected', async () => {
  const f = fixture(), ids = Array.from({ length: 5 }, (_, n) => String(n + 1).repeat(40));
  f.tags.set('deep', { id: ids[0], commit: a });
  for (let n = 0; n < ids.length; n++) f.objects.set(ids[n], { type: n === 4 ? 'commit' : 'tag', sha: n === 4 ? a : ids[n + 1] });
  await assert.rejects(resolveRef(f.adapter, { kind: 'tag', name: 'deep' }, f.access), failure('UNSUPPORTED_REF'));
  f.objects.set(ids[3], { type: 'commit', sha: a }); assert.equal((await resolveRef(f.adapter, { kind: 'tag', name: 'deep' }, f.access)).objectSha, ids[0]);
  for (const mode of ['wrong-name', 'forged-commit']) {
    const bad = fixture(); bad.state.hook = path => path.endsWith('/branches/main') && mode === 'wrong-name' ? Response.json({ name: 'other', commit: { id: a } }) : path.includes('/git/commits/') && mode === 'forged-commit' ? Response.json({ sha: b }) : undefined;
    await assert.rejects(resolveRef(bad.adapter, { kind: 'branch', name: 'main' }, bad.access), failure('UNSUPPORTED_REF'));
  }
});

test('ref reads reauthorize before returning and never leak results after revocation', async () => {
  for (const resolve of [false, true]) {
    const f = fixture(); f.state.hook = path => { if (path.includes('/tags')) f.state.readable = false; return undefined; };
    await assert.rejects(resolve ? resolveRef(f.adapter, { kind: 'tag', name: 'same-name' }, f.access) : listRefs(f.adapter, { kind: 'tag' }, f.access), failure('NOT_FOUND'));
  }
});

test('create branch and lightweight/annotated tags use one pinned POST without identity or force fields', async () => {
  for (const extra of [{}, { kind: 'tag', name: 'light' }, { kind: 'tag', name: 'annotated', message: 'Annotation' }]) {
    const f = fixture(), result = await createRef(f.adapter, input(extra), f.access);
    assert.equal(result.commitSha, a); assert.equal(result.baseSha, a); assert.equal(f.branches.get('main'), a); assert.equal(nativeWrites(f).length, 1);
    const body = nativeWrites(f)[0].body; assert.equal(body.force, undefined); assert.equal(body.author, undefined); assert.equal(body.old_branch_name, undefined);
    if (result.kind === 'branch') assert.equal(body.old_ref_name, a); else { assert.equal(body.target, a); assert.equal(result.objectSha, 'message' in extra ? c : a); }
    assert.ok(f.state.accessCalls >= 3);
  }
});

test('create denies read-only, stale base and existing names, while cross-kind same names are allowed', async () => {
  const f = fixture(); f.state.writable = false; await assert.rejects(createRef(f.adapter, input(), f.access), failure('INSUFFICIENT_PERMISSION', 403));
  f.state.writable = true; await assert.rejects(createRef(f.adapter, input({ baseSha: b }), f.access), failure('STALE_BASE', 409));
  await assert.rejects(createRef(f.adapter, input({ name: 'same-name' }), f.access), failure('REF_EXISTS', 409));
  assert.equal(nativeWrites(f).length, 0);
  assert.equal((await createRef(f.adapter, input({ kind: 'tag', name: 'main' }), f.access)).kind, 'tag');
});

test('historical tag verifies the pinned history page and writes only the selected commit', async () => {
  const f = fixture();
  f.state.hook = path => path.endsWith('/commits') ? Response.json([{ sha: a }, { sha: b }]) : undefined;
  const tag = await createRef(f.adapter, input({ kind: 'tag', name: 'historic', commitSha: b, commitPage: 1 }), f.access);
  assert.deepEqual([tag.baseSha, tag.commitSha, tag.objectSha], [a, b, b]);
  assert.deepEqual(nativeWrites(f).map(call => call.body), [{ tag_name: 'historic', target: b }]);
  assert.equal(f.calls.find(call => call.path.endsWith('/commits'))?.query,
    `?sha=${a}&page=1&limit=20&stat=false&verification=false&files=false`);
});

test('historical tag rejects unlisted targets, changed branch heads and invalid selectors before dispatch', async () => {
  const f = fixture(), request = input({ kind: 'tag', name: 'historic', commitSha: b, commitPage: 2 });
  f.state.hook = path => path.endsWith('/commits') ? Response.json([{ sha: a }]) : undefined;
  await assert.rejects(createRef(f.adapter, request, f.access), failure('REF_COMMIT_NOT_IN_HISTORY', 409));
  f.branches.set('main', b);
  await assert.rejects(createRef(f.adapter, request, f.access), failure('STALE_BASE', 409));
  f.branches.set('main', a);
  f.state.hook = path => {
    if (!path.endsWith('/commits')) return undefined;
    f.branches.set('main', b);
    return Response.json([{ sha: b }]);
  };
  await assert.rejects(createRef(f.adapter, request, f.access), failure('STALE_BASE', 409));
  assert.equal(nativeWrites(f).length, 0);
  for (const extra of [{ commitSha: b }, { commitPage: 1 }, { commitSha: b, commitPage: 0 }, { commitSha: b, commitPage: 10001 }]) {
    assert.throws(() => validateRefCreate(input({ kind: 'tag', ...extra })), failure('INVALID_REF_REQUEST'));
  }
  assert.throws(() => validateRefCreate(input({ commitSha: b, commitPage: 1 })), failure('INVALID_REF_REQUEST'));
});

test('base advancing after validation never changes the pinned request target', async () => {
  const f = fixture(); f.state.hook = (path, init) => { if (path.endsWith('/branches') && init?.method === 'POST') f.branches.set('main', b); return undefined; };
  const result = await createRef(f.adapter, input(), f.access); assert.equal(result.commitSha, a); assert.equal(f.branches.get('main'), b);
});

test('simultaneous creates have exactly one winner and no overwrite, retry or cleanup', async () => {
  const f = fixture(), results = await Promise.allSettled([createRef(f.adapter, input(), f.access), createRef(f.adapter, input(), f.access)]);
  assert.equal(results.filter(result => result.status === 'fulfilled').length, 1); assert.equal(f.branches.get('feature/设计'), a);
  const lost = results.find(result => result.status === 'rejected') as PromiseRejectedResult; assert.ok(['REF_EXISTS', 'REF_CONFLICT'].includes(lost.reason.code));
  assert.ok(nativeWrites(f).every(call => call.method === 'POST'));
});

test('native explicit conflict is conflict; protection, timeout and failed create calls are conservatively unknown', async () => {
  for (const status of [403, 422, 500, 409, 0]) {
    const f = fixture(); f.state.hook = (path, init) => { if (path.endsWith('/branches') && init?.method === 'POST') { if (!status) throw new Error('private upstream diagnostic'); return new Response(null, { status }); } return undefined; };
    await assert.rejects(createRef(f.adapter, input(), f.access), failure(status === 409 ? 'REF_CONFLICT' : 'WRITE_OUTCOME_UNKNOWN', status === 409 ? 409 : 503));
    assert.equal(nativeWrites(f).length, 1);
  }
});

test('returned/current ref mismatches, forged objects and revocation after write are unknown', async () => {
  for (const mode of ['response', 'head', 'revoke', 'object']) {
    const f = fixture(); let written = false;
    f.state.hook = (path, init) => {
      if (init?.method === 'POST' && path.endsWith('/tags')) { written = true; if (mode === 'response') return Response.json({ name: 'other', id: c, commit: { sha: a } }, { status: 201 }); }
      if (written && path.includes('/tags/')) { if (mode === 'head') f.tags.set('new-tag', { id: b, commit: b }); if (mode === 'revoke') f.state.readable = false; }
      if (written && mode === 'object' && path.includes('/git/tags/')) return Response.json({ sha: c, object: { type: 'commit', sha: b } });
      return undefined;
    };
    await assert.rejects(createRef(f.adapter, input({ kind: 'tag', name: 'new-tag', message: 'Annotation' }), f.access), failure('WRITE_OUTCOME_UNKNOWN', 503)); assert.equal(nativeWrites(f).length, 1);
  }
});

test('target changing during immutable object verification is rechecked before returning success', async () => {
  const f = fixture(); let written = false;
  f.state.hook = (path, init) => {
    if (path.endsWith('/branches') && init?.method === 'POST') written = true;
    if (written && path.includes('/git/commits/')) f.branches.set('feature/设计', b);
    return undefined;
  };
  await assert.rejects(createRef(f.adapter, input(), f.access), failure('WRITE_OUTCOME_UNKNOWN', 503));
  assert.equal(f.branches.get('feature/设计'), b); assert.equal(nativeWrites(f).length, 1);
});

test('revocation before POST and principal/repository changes stop writes', async () => {
  const f = fixture(); f.state.hook = path => { if (path.includes('/git/commits/')) f.state.readable = false; return undefined; };
  await assert.rejects(createRef(f.adapter, input(), f.access), failure('NOT_FOUND')); assert.equal(nativeWrites(f).length, 0);
  const moved = fixture(); let count = 0;
  await assert.rejects(createRef(moved.adapter, input(), async () => ({ identity, repo: { ...repo, owner: ++count > 1 ? 'changed' : repo.owner } })), failure('REF_CONFLICT')); assert.equal(nativeWrites(moved).length, 0);
});

test('audit contains metadata only, fails before write or returns unknown after write failure', async () => {
  const f = fixture(), notes: unknown[][] = [];
  await createRef(f.adapter, input({ kind: 'tag', name: 'new', message: 'Annotation' }), f.access, (...args) => { notes.push(args); });
  assert.equal(notes[0][0], 'ref.create.started'); assert.equal(notes[1][0], 'ref.create.created'); assert.ok(!JSON.stringify(notes).includes('Annotation')); assert.ok(!JSON.stringify(notes).includes(identity.accessToken));
  for (const at of ['ref.create.started', 'ref.create.created']) {
    const bad = fixture(); await assert.rejects(createRef(bad.adapter, input(), bad.access, event => { if (event === at) throw new Error('Audit failed'); }), at.endsWith('created') ? failure('WRITE_OUTCOME_UNKNOWN') : /Audit failed/);
    assert.equal(nativeWrites(bad).length, at.endsWith('created') ? 1 : 0);
  }
});

async function portal(t: { after(fn: () => Promise<unknown>): void }, enabled = 'true', env: NodeJS.ProcessEnv = {}) {
  const f = fixture(loginScopes(env).join(' ')), app = await createApp({ env: { MODE: 'gitea', NODE_ENV: 'test', PORTAL_ORIGIN: origin, GITEA_URL: config.giteaUrl, GITEA_CLIENT_ID: config.clientId, GITEA_CLIENT_SECRET: config.clientSecret, WEB_REFS_ENABLED: enabled, ...env }, fetch: f.fetcher, staticRoot: false }); t.after(() => app.close());
  const cookie = (res: { headers: Record<string, unknown> }) => String(res.headers['set-cookie']).split(';')[0];
  const start = await app.inject('/auth/login'), state = new URL(String(start.headers.location)).searchParams.get('state');
  const finish = await app.inject({ url: `/auth/callback?code=fake&state=${state}`, headers: { cookie: cookie(start) } }); assert.equal(finish.statusCode, 302);
  const me = await app.inject({ url: '/api/portal/v1/me', headers: { cookie: cookie(finish) } });
  return { ...f, app, headers: { cookie: cookie(finish), origin, 'x-csrf-token': me.json().csrfToken } };
}
test('signed-in Gitea bootstrap reports the corresponding route switches independently', async t => {
  const f = await portal(t, 'false', {
    WEB_SUBSCRIPTIONS_ENABLED: 'true', WEB_NOTIFICATIONS_ENABLED: 'true',
    WEB_ISSUE_LABELS_ENABLED: 'true', WEB_ISSUE_MILESTONES_ENABLED: 'true',
    WEB_ISSUE_TEMPLATES_ENABLED: 'true', WEB_ISSUE_TEMPLATE_CONFIG_ENABLED: 'true', WEB_ISSUE_FORMS_ENABLED: 'true',
    WEB_NATIVE_REVIEW_THREADS_ENABLED: 'true', WEB_ACCOUNT_ENABLED: 'true',
  });
  const url = '/api/portal/v1/me';
  const { collaborationFeatures: features } = (await f.app.inject({ url, headers: f.headers })).json();
  assert.deepEqual({
    subscriptions: features.subscriptions, notifications: features.notifications, notificationCount: features.notificationCount,
    refWrite: features.refWrite, issueMetadata: features.issueMetadata, issueTemplates: features.issueTemplates,
    nativeReviewThreads: features.nativeReviewThreads, nativePullDrafts: features.nativePullDrafts, account: features.account,
  }, {
    subscriptions: true, notifications: true, notificationCount: false, refWrite: false,
    issueMetadata: { labels: true, assignees: false, milestone: true },
    issueTemplates: { config: true, form: true, markdown: false },
    nativeReviewThreads: true, nativePullDrafts: false, account: true,
  });
  assert.equal((await f.app.inject(url)).json().collaborationFeatures, undefined);
});
test('ref management HTTP is separately disabled and enforces strict query, CSRF and current grants', async t => {
  const url = '/api/portal/v1/repos/1/refs/manage', payload = { action: 'delete', kind: 'branch', name: 'same-name', objectSha: b, commitSha: b, nonAtomic: true, confirm: true };
  const disabled = await portal(t); assert.equal((await disabled.app.inject({ method: 'POST', url, headers: disabled.headers, payload })).statusCode, 503);
  const f = await portal(t, 'true', { WEB_REF_MANAGEMENT_ENABLED: 'true' });
  assert.equal((await f.app.inject({ method: 'POST', url, headers: { ...f.headers, 'x-csrf-token': 'bad' }, payload })).statusCode, 403);
  assert.equal((await f.app.inject({ method: 'POST', url: url + '?force=true', headers: f.headers, payload })).statusCode, 400);
  f.state.hook = (path, init) => { if (init?.method === 'DELETE' && path.endsWith('/branches/same-name')) { f.branches.delete('same-name'); return new Response(null, { status: 204 }); } };
  const result = await f.app.inject({ method: 'POST', url, headers: f.headers, payload }); assert.equal(result.statusCode, 200, result.body); assert.equal(result.headers['cache-control'], 'no-store, private');
});
const url = '/api/portal/v1/repos/1/refs';

test('ref routes authenticate, preserve old branches and expose private non-cached typed reads', async t => {
  const f = await portal(t), created = await f.app.inject({ method: 'POST', url, headers: f.headers, payload: input() }); assert.equal(created.statusCode, 201, created.body);
  const list = await f.app.inject({ url: url + '?kind=tag', headers: f.headers }); assert.equal(list.statusCode, 200); assert.equal(list.headers['cache-control'], 'no-store, private');
  const exact = await f.app.inject({ url: url + '/resolve?kind=tag&name=v1%2F%E8%AE%BE%E8%AE%A1', headers: f.headers }); assert.equal(exact.json().objectSha, c);
  const old = await f.app.inject({ url: '/api/portal/v1/repos/1/branches', headers: f.headers }); assert.ok(old.json().items.every((name: unknown) => typeof name === 'string'));
});

test('ref HTTP routes reject anonymous, CSRF, read-only, revoked and cross-repo access', async t => {
  const f = await portal(t), anon = await f.app.inject('/api/portal/v1/me'), headers = { cookie: String(anon.headers['set-cookie']).split(';')[0], origin, 'x-csrf-token': anon.json().csrfToken };
  assert.equal((await f.app.inject({ url: url + '?kind=branch', headers })).statusCode, 401);
  assert.equal((await f.app.inject({ method: 'POST', url, headers, payload: input() })).statusCode, 401);
  for (const bad of [{ ...f.headers, origin: 'https://evil.invalid' }, { ...f.headers, 'x-csrf-token': 'wrong' }]) assert.equal((await f.app.inject({ method: 'POST', url, headers: bad, payload: input() })).statusCode, 403);
  f.state.writable = false; assert.equal((await f.app.inject({ method: 'POST', url, headers: f.headers, payload: input() })).statusCode, 403);
  f.state.readable = false; assert.equal((await f.app.inject({ url: url + '?kind=tag', headers: f.headers })).statusCode, 404);
  f.state.readable = true; assert.equal((await f.app.inject({ url: '/api/portal/v1/repos/2/refs?kind=tag', headers: f.headers })).statusCode, 404);
  assert.equal((await f.app.inject({ url: '/api/portal/v1/repos/0/refs?kind=tag', headers: f.headers })).statusCode, 400); assert.equal(nativeWrites(f).length, 0);
});

test('ref POST defaults off independently while GET stays available and JSON bytes are bounded', async t => {
  const f = await portal(t, 'false');
  const disabled = await f.app.inject({ method: 'POST', url, headers: f.headers, payload: input() }); assert.equal(disabled.json().error.code, 'REF_WRITE_DISABLED');
  assert.equal((await f.app.inject({ url: url + '?kind=branch', headers: f.headers })).statusCode, 200);
  const body = await f.app.inject({ method: 'POST', url, headers: f.headers, payload: { ...input(), junk: 'x'.repeat(17000) } }); assert.equal(body.statusCode, 413);
  for (const path of ['?kind=branch&page=0', '?kind=tag&kind=branch', '?kind=branch&limit=50', '/resolve?kind=tag&name=same-name&name=main']) assert.equal((await f.app.inject({ url: url + path, headers: f.headers })).statusCode, 400);
});

test('Demo ref reads expose only existing fixtures and never simulate persistent ref creation', async t => {
  const app = await createApp({ env: { MODE: 'demo', NODE_ENV: 'test', PORTAL_ORIGIN: origin, WEB_REFS_ENABLED: 'true' }, staticRoot: false }); t.after(() => app.close());
  const anon = await app.inject('/api/portal/v1/me');
  const login = await app.inject({ method: 'POST', url: '/auth/demo', headers: { cookie: String(anon.headers['set-cookie']).split(';')[0], origin, 'x-csrf-token': anon.json().csrfToken }, payload: { login: 'lin' } });
  const headers = { cookie: String(login.headers['set-cookie']).split(';')[0], origin, 'x-csrf-token': login.json().csrfToken };
  assert.equal((await app.inject({ url: url + '?kind=branch', headers })).statusCode, 200);
  assert.deepEqual((await app.inject({ url: url + '?kind=tag', headers })).json().items, []);
  assert.equal((await app.inject({ url: url + '/resolve?kind=branch&name=constructor', headers })).statusCode, 404);
  assert.equal((await app.inject({ method: 'POST', url, headers, payload: input() })).json().error.code, 'REF_WRITE_DISABLED');
});

test('logout during ref reads suppresses response, and maintenance blocks writes', async t => {
  const f = await portal(t); let loggedOut = false;
  f.state.hook = async path => { if (!loggedOut && path.endsWith('/tags')) { loggedOut = true; await f.app.inject({ method: 'POST', url: '/auth/logout', headers: f.headers }); } return undefined; };
  assert.equal((await f.app.inject({ url: url + '?kind=tag', headers: f.headers })).statusCode, 401);
  const maintained = await createApp({ env: { MODE: 'demo', NODE_ENV: 'test', PORTAL_ORIGIN: origin, MAINTENANCE_MODE: 'true' }, staticRoot: false }); t.after(() => maintained.close());
  const anon = await maintained.inject('/api/portal/v1/me');
  assert.equal((await maintained.inject({ method: 'POST', url, headers: { cookie: String(anon.headers['set-cookie']).split(';')[0], origin, 'x-csrf-token': anon.json().csrfToken }, payload: input() })).statusCode, 503);
});

test('logout during create prevents the POST or returns unknown if the native call was already sent', async t => {
  for (const afterWrite of [false, true]) {
    const f = await portal(t); let loggedOut = false;
    f.state.hook = async (path, init) => {
      if (!loggedOut && (afterWrite ? path.endsWith('/branches') && init?.method === 'POST' : path.includes('/git/commits/'))) {
        loggedOut = true; await f.app.inject({ method: 'POST', url: '/auth/logout', headers: f.headers });
      }
      return undefined;
    };
    const result = await f.app.inject({ method: 'POST', url, headers: f.headers, payload: input() });
    assert.equal(result.statusCode, afterWrite ? 503 : 401); assert.equal(nativeWrites(f).length, afterWrite ? 1 : 0);
    if (afterWrite) assert.equal(result.json().error.code, 'WRITE_OUTCOME_UNKNOWN');
  }
});
