import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createApp } from './app';
import { GiteaAdapter, OAUTH_SCOPES, OAUTH_SCOPE_STRING } from './gitea';
import type { Identity } from './domain';
import { DEMO_USERS } from './demo';
import { previewNativeDraft, readNativeDraft, submitNativeDraft, type DraftOperation } from './native-pr-drafts';

const a = 'a'.repeat(40), b = 'b'.repeat(40), c = 'c'.repeat(40), origin = 'http://127.0.0.1:4180';
const stateRoot = '/api/portal/v1/repos/10/pulls/1/draft-state', createRoot = '/api/portal/v1/repos/10/pull-drafts';
const createQuery = '?headRepoId=20&baseBranch=main&headBranch=topic';
const selection = () => ({ pull_request_id: 77, base_repo_id: 10, head_repo_id: 20, base_branch: 'main', head_branch: 'topic' });
const transition = (s: any, draft = !s.draft) => ({ selection: s.selection, expected_context_id: s.context_id, expected_draft: s.draft, expected_revision: s.draft_revision, draft, head_commit_id: s.head_commit_id, base_commit_id: s.base_commit_id });
const creation = (v: any) => ({ headRepoId: v.headRepoId, baseBranch: v.baseBranch, headBranch: v.headBranch, baseSha: v.baseSha, headSha: v.headSha, title: 'Explicit draft', body: 'Only this creation body', draft: true });

async function fixture(t: { after(fn: () => Promise<void>): void }, flags: NodeJS.ProcessEnv = { WEB_NATIVE_PR_DRAFTS_ENABLED: 'true' }) {
  const actor = { id: 1, login: 'reader', full_name: 'Reader' }, identity: Identity = { user: { id: 1, login: 'reader', name: 'Reader' }, accessToken: 'fake-pr-draft-oauth', oauthScopes: [...OAUTH_SCOPES] };
  const repo = (id: number, parent?: number): any => ({ id, owner: { id, login: 'owner' + id, type: 'User' }, name: 'project', created_at: '2026-11-17T00:00:00Z', private: true, fork: !!parent, parent: parent ? { id: parent } : null, empty: false, archived: false, has_pull_requests: true, default_branch: 'main', permissions: { pull: true, push: false, admin: false } });
  const repos = new Map([[10, repo(10)], [20, repo(20, 10)]]), denied = new Set<number>();
  const heads = new Map([['10:main', a], ['20:topic', b], ['10:topic', b]]);
  const state: any = { capability: 'independent-pr-draft-v1', selection: selection(), issue_id: 101, index: 1, draft: false, draft_revision: 0, legacy_wip: false, merge_blocked: false, merge_intent_pending: false, is_closed: false, has_merged: false, can_transition: true, head_commit_id: b, base_commit_id: a };
  const pulls = new Map([[1, state]]), requests: Array<{ path: string; method: string; body: any }> = [];
  const control = { atomic: true, versioned: true, capability: 'independent-pr-draft-v1', lost: false, nativeStatus: 0, hook: undefined as undefined | ((path: string, method: string, data: any) => void | Promise<void>) };
  const metadata = (r: any) => ({ id: r.id, owner_id: r.owner.id, owner_name: r.owner.login, name: r.name, created_unix: Date.parse(r.created_at) / 1000, is_fork: r.fork, fork_id: r.parent?.id || 0, is_private: r.private, is_archived: r.archived });
  const snapshot = (s: any) => {
    const ids = new Set<number>();
    for (const id of [s.selection.base_repo_id, s.selection.head_repo_id]) {
      let current = id; const seen = new Set<number>();
      while (repos.has(current) && !seen.has(current) && seen.size < 64) { seen.add(current); ids.add(current); current = repos.get(current).parent?.id; }
    }
    const repositories = [...ids].sort((a, b) => a - b).map(id => metadata(repos.get(id)));
    const context_id = createHash('sha256').update(JSON.stringify([s.selection, s.issue_id, s.index, actor.id, s.can_transition, s.legacy_wip, s.merge_intent_pending, s.is_closed, s.has_merged, repositories])).digest('hex');
    return { ...structuredClone(s), context_id, repositories };
  };
  const fetcher: typeof fetch = async (url, init) => {
    const u = new URL(String(url)), path = u.pathname, method = init?.method || 'GET';
    if (path === '/login/oauth/access_token') return Response.json({ access_token: identity.accessToken, expires_in: 3600, token_type: 'bearer', scope: OAUTH_SCOPE_STRING });
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    requests.push({ path, method, body });
    assert.equal(new Headers(init?.headers).get('authorization'), 'Bearer ' + identity.accessToken);
    if (path === '/api/v1/user') return Response.json(actor);
    const m = path.match(/^\/api\/v1\/repositories\/(\d+)$/), r = m ? repos.get(Number(m[1])) : [...repos.values()].find(r => path.startsWith(`/api/v1/repos/${r.owner.login}/${r.name}/`));
    if (!r || denied.has(r.id)) return Response.json({}, { status: 404 });
    let data: any, status = 200;
    if (m) data = structuredClone(r);
    else if (path.endsWith('/draft-capabilities')) data = { capability: control.capability, atomic_create: control.atomic, versioned_transition: control.versioned };
    else if (path.includes('/branches/')) { const name = decodeURIComponent(path.split('/branches/')[1]); data = { name, commit: { id: heads.get(r.id + ':' + name) } }; }
    else if (path.endsWith('/draft-state')) {
      const number = Number(path.match(/\/pulls\/(\d+)\//)![1]), s = pulls.get(number);
      if (!s) return Response.json({}, { status: 404 });
      if (method === 'POST' && !control.nativeStatus) {
        const before = snapshot(s);
        assert.deepEqual(body.selection, before.selection); assert.equal(body.expected_context_id, before.context_id); assert.equal(body.expected_draft, before.draft); assert.equal(body.expected_revision, before.draft_revision);
        s.draft = body.draft; s.draft_revision++; s.merge_blocked = s.draft || s.legacy_wip;
      }
      data = snapshot(s);
    } else if (path.endsWith('/pulls/drafts') && method === 'POST') {
      status = 201;
      const next = { ...structuredClone(state), index: 2, issue_id: 102, selection: { ...selection(), pull_request_id: 78, head_repo_id: body.draft_context.head_repo_id, base_branch: body.base, head_branch: body.head.split(':').at(-1) }, draft: true, draft_revision: 0, merge_blocked: true, head_commit_id: body.draft_context.head_commit_id, base_commit_id: body.draft_context.base_commit_id };
      if (!control.nativeStatus) pulls.set(2, next);
      data = { id: 78, number: 2, draft: true, title: body.title, body: body.body, state: 'open', merged: false, user: actor, base: { ref: next.selection.base_branch, sha: next.base_commit_id, repo: { id: 10 } }, head: { ref: next.selection.head_branch, sha: next.head_commit_id, repo: { id: next.selection.head_repo_id } } };
    } else throw Error('Unexpected native draft fixture route: ' + path);
    await control.hook?.(path, method, data);
    if (method === 'POST' && control.lost) throw Error('Synthetic response loss after commit');
    return Response.json(data, { status: method === 'POST' && control.nativeStatus || status });
  };
  const app = await createApp({ env: { MODE: 'gitea', NODE_ENV: 'test', PORTAL_ORIGIN: origin, GITEA_URL: 'http://127.0.0.1:3980', GITEA_CLIENT_ID: 'fake', GITEA_CLIENT_SECRET: 'fake', ...flags }, fetch: fetcher, staticRoot: false });
  t.after(() => app.close());
  const cookie = (r: { headers: Record<string, unknown> }) => String(r.headers['set-cookie']).split(';')[0];
  const login = await app.inject('/auth/login'), oauthState = new URL(String(login.headers.location)).searchParams.get('state');
  const finish = await app.inject({ url: '/auth/callback?code=fake&state=' + oauthState, headers: { cookie: cookie(login) } }); assert.equal(finish.statusCode, 302, finish.body);
  const me = await app.inject({ url: '/api/portal/v1/me', headers: { cookie: cookie(finish) } });
  const headers = { cookie: cookie(finish), origin, 'x-csrf-token': me.json().csrfToken };
  const get = (url: string) => app.inject({ url, headers });
  const send = (url: string, payload: any, h = headers) => app.inject({ method: 'POST', url, headers: h, payload });
  const submission = async (url: string, input: any) => { const r = await send(url + '/preview', input); assert.equal(r.statusCode, 200, r.body); return { input, expectedPreview: r.json().revision, confirm: true, nonAtomic: true }; };
  const adapter = new GiteaAdapter({ giteaUrl: 'http://127.0.0.1:3980', clientId: 'fake', clientSecret: 'fake', portalOrigin: origin }, fetcher);
  const access = async (id: number) => ({ identity, repo: await adapter.repo(identity, id) });
  return { app, get, send, submission, headers, requests, writes: () => requests.filter(r => r.method !== 'GET' && r.path.startsWith('/api/v1/repos/')), repo, repos, denied, heads, state, pulls, control, actor, identity, adapter, access, snapshot };
}

test('draft state initializes an unprovisioned client and converts with explicit version proof', async t => {
  const f = await fixture(t), r = await f.get(stateRoot);
  assert.equal(r.statusCode, 200, r.body);
  assert.equal(r.json().selection.pull_request_id, 77);
  assert.equal(r.json().draft, false); assert.equal(f.writes().length, 0);
  const input = transition(r.json()), done = await f.send(stateRoot, await f.submission(stateRoot, input));
  assert.equal(done.statusCode, 200, done.body); assert.equal(done.json().draft, true); assert.equal(done.json().draft_revision, 1);
  assert.equal(f.writes().length, 1); assert.deepEqual(f.writes()[0].body, input);
});

test('fresh creation context supplies current full heads and creates a draft exactly once', async t => {
  const f = await fixture(t), r = await f.get(createRoot + '/context' + createQuery);
  assert.equal(r.statusCode, 200, r.body); assert.equal(f.writes().length, 0);
  const done = await f.send(createRoot, await f.submission(createRoot, creation(r.json())));
  assert.equal(done.statusCode, 201, done.body); assert.equal(done.json().draft, true); assert.equal(done.json().draft_revision, 0); assert.equal(done.json().index, 2);
  assert.equal(f.writes().length, 1); assert.equal(f.writes()[0].path.endsWith('/pulls/drafts'), true);
  assert.equal(f.writes()[0].body.head, 'owner20/project:topic'); assert.equal(f.writes()[0].body.draft, true);
});

test('draft flag is independently default off and strict; demo cannot emulate native persistence', async t => {
  for (const flags of [{}, { WEB_NATIVE_REVIEW_THREADS_ENABLED: 'true' }, { WEB_NATIVE_PR_DRAFTS_ENABLED: 'false' }]) {
    const f = await fixture(t, flags);
    for (const url of [stateRoot, createRoot + '/context' + createQuery]) assert.equal((await f.get(url)).statusCode, 503);
    assert.equal(f.requests.some(r => r.path.includes('/pulls/')), false); assert.equal(f.writes().length, 0);
  }
  for (const value of ['', 'TRUE', '1', ' true', 'false ']) await assert.rejects(() => createApp({ env: { MODE: 'demo', WEB_NATIVE_PR_DRAFTS_ENABLED: value }, staticRoot: false }), /WEB_NATIVE_PR_DRAFTS_ENABLED must be true or false/);
  const app = await createApp({ env: { MODE: 'demo', WEB_NATIVE_PR_DRAFTS_ENABLED: 'true' }, staticRoot: false }); t.after(() => app.close());
  const me = await app.inject('/api/portal/v1/me'), h = { cookie: String(me.headers['set-cookie']).split(';')[0], origin, 'x-csrf-token': me.json().csrfToken };
  const login = await app.inject({ method: 'POST', url: '/auth/demo', headers: h, payload: { login: Object.keys(DEMO_USERS)[0] } });
  assert.equal(login.statusCode, 200, login.body);
  const r = await app.inject({ url: stateRoot, headers: { cookie: String(login.headers['set-cookie']).split(';')[0] } }); assert.equal(r.statusCode, 422, r.body);
});

test('session, CSRF, origin, no-store and maintenance guards cover both operations', async t => {
  const f = await fixture(t, { WEB_NATIVE_PR_DRAFTS_ENABLED: 'true', MAINTENANCE_MODE: 'true' });
  const r = await f.get(stateRoot); assert.equal(r.statusCode, 200, r.body); assert.equal(r.headers['cache-control'], 'no-store, private'); assert.equal(r.headers.vary, 'Cookie');
  assert.equal((await f.get(createRoot + '/context' + createQuery)).statusCode, 200);
  for (const path of [stateRoot, stateRoot + '/preview', createRoot, createRoot + '/preview']) {
    assert.equal((await f.send(path, {})).statusCode, 503);
    assert.equal((await f.send(path, {}, { ...f.headers, origin: 'https://evil.invalid' })).statusCode, 403);
    assert.equal((await f.send(path, {}, { ...f.headers, 'x-csrf-token': '' })).statusCode, 403);
  }
  assert.equal((await f.app.inject(stateRoot)).statusCode, 401);
  assert.equal((await f.app.inject({ method: 'POST', url: '/auth/logout', headers: f.headers })).statusCode, 200);
  assert.equal((await f.get(stateRoot)).statusCode, 401); assert.equal(f.writes().length, 0);
});

test('strict query, JSON duplicate/UTF8/depth/size and exact submission members reject without writes', async t => {
  const f = await fixture(t), input = transition((await f.get(stateRoot)).json());
  for (const suffix of ['?force=true', '?expected_revision=0', '?x=1&x=2']) {
    assert.equal((await f.get(stateRoot + suffix)).statusCode, 400);
    assert.equal((await f.send(stateRoot + '/preview' + suffix, input)).statusCode, 400);
  }
  for (const query of ['', '?headRepoId=20', createQuery + '&force=true', createQuery + '&headRepoId=20', createQuery.replace('20', '020'), createQuery.replace('main', 'refs/heads/main')]) assert.equal((await f.get(createRoot + '/context' + query)).statusCode, 400, query);
  const raw = JSON.stringify(input);
  const payloads = [raw.replace('"draft":true', '"draft":true,"draft":true'), raw.replace('"pull_request_id":77', '"pull_request_id":77,"pull_request_id":77'), raw.replace('"draft":true', '"draft":true,"dr\\u0061ft":true'), raw + '{}', '['.repeat(33) + '0' + ']'.repeat(33), Buffer.from([123, 34, 120, 34, 58, 34, 0xff, 34, 125])];
  for (const payload of payloads) {
    const r = await f.app.inject({ method: 'POST', url: stateRoot + '/preview', headers: { ...f.headers, 'content-type': 'application/json' }, payload }); assert.equal(r.statusCode, 400, r.body);
  }
  assert.equal((await f.send(createRoot + '/preview', { text: 'x'.repeat(256 * 1024) })).statusCode, 413);
  for (const payload of [null, [], { ...input, force: true }, { ...input, selection: { ...input.selection, owner: 'ignored' } }, { ...input, draft: input.expected_draft }, { ...input, expected_revision: -1 }, { ...input, expected_revision: Number.MAX_SAFE_INTEGER }, { ...input, head_commit_id: 'B'.repeat(40) }, { ...input, base_commit_id: 'a'.repeat(64) }]) assert.equal((await f.send(stateRoot + '/preview', payload)).statusCode, 400);
  const submit = await f.submission(stateRoot, input);
  for (const payload of [{ ...submit, confirm: false }, { ...submit, nonAtomic: false }, { ...submit, expectedPreview: 'x' }, { ...submit, force: true }, { input }]) assert.equal((await f.send(stateRoot, payload)).statusCode, 400);
  const ci = creation((await f.get(createRoot + '/context' + createQuery)).json());
  for (const payload of [{ ...ci, draft: false }, { ...ci, draft: undefined }, { ...ci, hidden: true }, { ...ci, title: '' }, { ...ci, title: 'x\ny' }, { ...ci, title: 'x'.repeat(201) }, { ...ci, body: '\ud800' }, { ...ci, body: 'x'.repeat(65537) }, { ...ci, headBranch: 'HEAD' }, { ...ci, headBranch: 'a'.repeat(64) }]) assert.equal((await f.send(createRoot + '/preview', payload)).statusCode, 400);
  assert.equal(f.writes().length, 0);
});

test('response whitelists expose only draft proof, not content, owners, repository metadata or hidden review fields', async t => {
  const f = await fixture(t); f.state.body = 'PRIVATE-CONTENT'; f.state.hidden_reviews = ['PRIVATE-PENDING'];
  f.control.hook = (_p, _m, data) => { data.internal = 'PRIVATE-INTERNAL'; };
  const r = await f.get(stateRoot); assert.equal(r.statusCode, 200, r.body);
  assert.deepEqual(Object.keys(r.json()).sort(), ['capability', 'selection', 'issue_id', 'index', 'context_id', 'draft', 'draft_revision', 'legacy_wip', 'merge_blocked', 'merge_intent_pending', 'is_closed', 'has_merged', 'can_transition', 'head_commit_id', 'base_commit_id', 'nonAtomic'].sort());
  assert.equal(r.body.includes('PRIVATE'), false); assert.equal(r.body.includes('owner20'), false);
  const preview = await f.send(stateRoot + '/preview', transition(r.json())); assert.equal(preview.statusCode, 200, preview.body);
  assert.deepEqual(Object.keys(preview.json()).sort(), ['capability', 'revision', 'nonAtomic'].sort()); assert.equal(preview.body.includes('PRIVATE'), false);
  assert.equal(f.writes().length, 0);
});

test('capability must affirm each native operation and never falls back to legacy endpoints', async t => {
  for (const mode of ['capability', 'atomic', 'versioned'] as const) {
    const f = await fixture(t);
    if (mode === 'capability') f.control.capability = 'title-wip'; else f.control[mode] = false;
    const input = transition(f.snapshot(f.state));
    const r = mode === 'atomic' ? await f.get(createRoot + '/context' + createQuery) : await f.send(stateRoot + '/preview', input);
    assert.equal(r.statusCode, 422, r.body); assert.equal(f.writes().length, 0);
  }
});

test('invalid native bools, versions, selection, hashes and full repository proof fail closed', async t => {
  const changes: Array<(data: any) => void> = [
    d => { d.draft = 'false'; }, d => { delete d.draft_revision; }, d => { d.draft_revision = -1; }, d => { d.draft_revision = Number.MAX_SAFE_INTEGER + 1; },
    d => { d.merge_blocked = true; }, d => { d.selection.pull_request_id = 0; }, d => { d.selection.base_repo_id = 20; }, d => { d.index = 2; },
    d => { d.context_id = 'bad'; }, d => { d.head_commit_id = b.slice(0, 12); }, d => { d.base_commit_id = 'a'.repeat(64); },
    d => { d.repositories.reverse(); }, d => { d.repositories.pop(); }, d => { d.repositories[0].created_unix++; }, d => { d.repositories[1].owner_id++; },
    d => { d.repositories[1].is_private = false; }, d => { d.repositories[1].fork_id = 0; }, d => { d.repositories.push(d.repositories[1]); }, d => { d.is_closed = true; }
  ];
  for (const change of changes) {
    const f = await fixture(t); f.control.hook = (path, _method, data) => { if (path.endsWith('/draft-state')) change(data); };
    const r = await f.get(stateRoot); assert.equal(r.statusCode, 502, r.body); assert.equal(f.writes().length, 0);
  }
});

test('ready to draft to ready uses independent revision; legacy WIP stays blocked without title rewriting', async t => {
  const f = await fixture(t); f.state.legacy_wip = true; f.state.merge_blocked = true;
  for (const desired of [true, false, true]) {
    const state = (await f.get(stateRoot)).json(), input = transition(state, desired), r = await f.send(stateRoot, await f.submission(stateRoot, input));
    assert.equal(r.statusCode, 200, r.body); assert.equal(r.json().draft, desired); assert.equal(r.json().merge_blocked, true); assert.equal(r.json().legacy_wip, true);
  }
  assert.equal(f.state.draft_revision, 3); assert.equal(f.writes().length, 3);
  assert.equal(f.writes().every(r => r.path.endsWith('/draft-state') && !Object.hasOwn(r.body, 'title')), true);
});

test('closed, archived, merged, merge-intent and current non-author read are historical only', async t => {
  for (const mode of ['closed', 'archive', 'merged', 'intent', 'non-author']) {
    const f = await fixture(t); f.state.can_transition = false;
    if (mode === 'closed') f.state.is_closed = true;
    if (mode === 'archive') f.repos.get(20).archived = true;
    if (mode === 'merged') f.state.has_merged = true;
    if (mode === 'intent') f.state.merge_intent_pending = true;
    const r = await f.get(stateRoot); assert.equal(r.statusCode, 200, r.body);
    assert.equal((await f.send(stateRoot + '/preview', transition(r.json()))).statusCode, 422); assert.equal(f.writes().length, 0);
  }
});

test('preview cannot be reused after state/head/selection/incarnation/permission/actor drift or ABA', async t => {
  const mutations: Record<string, (f: Awaited<ReturnType<typeof fixture>>) => void> = {
    revision: f => { f.state.draft_revision++; }, ABA: f => { f.state.draft_revision += 2; }, draft: f => { f.state.draft = true; f.state.merge_blocked = true; },
    issue: f => { f.state.issue_id++; }, selection: f => { f.state.selection.pull_request_id++; },
    head: f => { f.state.head_commit_id = c; f.heads.set('20:topic', c); }, base: f => { f.state.base_commit_id = c; f.heads.set('10:main', c); },
    intent: f => { f.state.merge_intent_pending = true; f.state.can_transition = false; }, closed: f => { f.state.is_closed = true; f.state.can_transition = false; },
    WIP: f => { f.state.legacy_wip = true; f.state.merge_blocked = true; }, archive: f => { f.repos.get(20).archived = true; f.state.can_transition = false; },
    incarnation: f => { f.repos.get(20).created_at = '2026-11-18T00:00:00Z'; }, permission: f => { f.repos.get(20).permissions.push = true; },
    revoked: f => { f.denied.add(20); }, actor: f => { f.actor.id = 2; }, login: f => { f.actor.login = 'other'; },
    capability: f => { f.control.versioned = false; }
  };
  for (const [name, mutate] of Object.entries(mutations)) {
    const f = await fixture(t), input = transition((await f.get(stateRoot)).json()), submit = await f.submission(stateRoot, input); mutate(f);
    const r = await f.send(stateRoot, submit); assert.ok([401, 404, 409, 422].includes(r.statusCode), name + ': ' + r.body); assert.equal(f.writes().length, 0, name);
  }
});

test('all actor token/grant/origin and repository bindings are included even across independent previews', async t => {
  for (const mode of ['token', 'grant', 'origin', 'owner', 'permissions']) {
    const f = await fixture(t), op: DraftOperation = { kind: 'create' }, input = creation((await f.get(createRoot + '/context' + createQuery)).json());
    const p = await previewNativeDraft(f.adapter, 10, op, input, f.access);
    if (mode === 'token') f.identity.accessToken = 'different-token';
    if (mode === 'grant') f.identity.oauthScopes = [...f.identity.oauthScopes!, 'read:notification'];
    if (mode === 'origin') f.adapter.config.giteaUrl = 'http://127.0.0.1:3981';
    if (mode === 'owner') { f.repos.get(20).owner.id = 30; f.repos.get(20).owner.login = 'renamed'; }
    if (mode === 'permissions') f.repos.get(10).permissions.push = true;
    await assert.rejects(() => submitNativeDraft(f.adapter, 10, op, { input, expectedPreview: p.revision, confirm: true, nonAtomic: true }, f.access), (e: any) => e.status === 409, mode);
    assert.equal(f.writes().length, 0);
  }
  const f = await fixture(t); f.identity.oauthScopes = ['all'];
  await assert.rejects(() => readNativeDraft(f.adapter, 10, 1, f.access), (e: any) => e.status === 403); assert.equal(f.writes().length, 0);
});

test('fresh reads discard mid-request state, context, heads, permissions, ancestry or logout drift', async t => {
  for (const mode of ['state', 'context', 'head', 'permission', 'parent', 'token', 'origin', 'logout']) {
    const f = await fixture(t); let changed = false, reads = 0;
    f.control.hook = async path => {
      if (changed || !path.endsWith('/draft-state')) return;
      if (++reads < (mode === 'permission' ? 2 : 1)) return; changed = true;
      if (mode === 'state') f.state.draft_revision++;
      if (mode === 'context') f.state.issue_id++;
      if (mode === 'head') f.heads.set('20:topic', c);
      if (mode === 'permission') f.repos.get(20).permissions.push = true;
      if (mode === 'parent') { f.repos.set(30, f.repo(30, 10)); f.repos.get(20).parent.id = 30; }
      if (mode === 'token') f.identity.accessToken = 'changed-token';
      if (mode === 'origin') f.adapter.config.giteaUrl = 'http://127.0.0.1:3981';
      if (mode === 'logout') await f.app.inject({ method: 'POST', url: '/auth/logout', headers: f.headers });
    };
    if (mode === 'token' || mode === 'origin') await assert.rejects(() => readNativeDraft(f.adapter, 10, 1, f.access), (e: any) => e.status === 409);
    else { const r = await f.get(stateRoot); assert.ok([401, 409, 502].includes(r.statusCode), mode + ': ' + r.body); assert.equal(r.body.includes('repositories'), false); }
    assert.equal(f.writes().length, 0);
  }
});

test('same repository, indirect forks and sibling forks use real ancestry with explicit source selection', async t => {
  for (const mode of ['same', 'indirect', 'siblings', 'same-fork']) {
    const f = await fixture(t); let query = createQuery;
    if (mode === 'same' || mode === 'same-fork') { f.state.selection.head_repo_id = 10; query = createQuery.replace('20', '10'); }
    if (mode === 'indirect') { f.repos.set(30, f.repo(30, 10)); f.repos.get(20).parent.id = 30; }
    if (mode === 'siblings' || mode === 'same-fork') { f.repos.set(30, f.repo(30)); f.repos.get(10).fork = true; f.repos.get(10).parent = { id: 30 }; f.repos.get(20).parent.id = 30; }
    const r = await f.get(createRoot + '/context' + query); assert.equal(r.statusCode, 200, mode + ': ' + r.body);
    const result = await f.send(createRoot, await f.submission(createRoot, creation(r.json()))); assert.equal(result.statusCode, 201, mode + ': ' + result.body);
    assert.equal(f.writes().length, 1); assert.equal(f.writes()[0].body.head, mode.startsWith('same') ? 'topic' : 'owner20/project:topic');
    const state = await f.get(stateRoot); assert.equal(state.statusCode, 200, state.body);
  }
});

test('missing, inaccessible, cyclic, unrelated or changed ancestors cannot authorize creation', async t => {
  for (const mode of ['unrelated', 'cycle', 'missing', 'denied', 'archive', 'incarnation']) {
    const f = await fixture(t); f.repos.set(30, f.repo(30, 10)); f.repos.get(20).parent.id = 30;
    const r = await f.get(createRoot + '/context' + createQuery); assert.equal(r.statusCode, 200, r.body);
    const input = creation(r.json()), submit = await f.submission(createRoot, input);
    if (mode === 'unrelated') { f.repos.get(30).fork = false; f.repos.get(30).parent = null; }
    if (mode === 'cycle') f.repos.get(30).parent.id = 20;
    if (mode === 'missing') f.repos.delete(30);
    if (mode === 'denied') f.denied.add(30);
    if (mode === 'archive') f.repos.get(30).archived = true;
    if (mode === 'incarnation') f.repos.get(30).created_at = '2026-11-18T00:00:00Z';
    const done = await f.send(createRoot, submit); assert.ok([404, 409, 422, 502].includes(done.statusCode), mode + ': ' + done.body); assert.equal(f.writes().length, 0);
  }
});

test('full SHA256 proof works without weakening existing SHA1 contracts', async t => {
  const f = await fixture(t), base = 'a'.repeat(64), head = 'b'.repeat(64);
  f.heads.set('10:main', base); f.heads.set('20:topic', head); f.state.head_commit_id = head; f.state.base_commit_id = base;
  const read = await f.get(stateRoot); assert.equal(read.statusCode, 200, read.body); assert.equal(read.json().head_commit_id.length, 64);
  assert.equal((await f.send(stateRoot, await f.submission(stateRoot, transition(read.json())))).statusCode, 200);
  const context = await f.get(createRoot + '/context' + createQuery); assert.equal(context.statusCode, 200, context.body);
  const r = await f.send(createRoot, await f.submission(createRoot, creation(context.json()))); assert.equal(r.statusCode, 201, r.body); assert.equal(r.json().base_commit_id, base);
  assert.equal(f.writes().length, 2);
});

test('creation preview binds exact title and body without trimming, fallback or body/title audit leakage', async t => {
  const f = await fixture(t), input = creation((await f.get(createRoot + '/context' + createQuery)).json()), op: DraftOperation = { kind: 'create' };
  input.title = '  PRIVATE-TITLE  '; input.body = '\r\nPRIVATE-BODY\n';
  const p = await previewNativeDraft(f.adapter, 10, op, input, f.access), submit = { input, expectedPreview: p.revision, confirm: true, nonAtomic: true };
  await assert.rejects(() => submitNativeDraft(f.adapter, 10, op, { ...submit, input: { ...input, body: input.body + 'x' } }, f.access), (e: any) => e.status === 409);
  const audits: unknown[] = [], result = await submitNativeDraft(f.adapter, 10, op, submit, f.access, (...args) => { audits.push(args); });
  assert.equal(result.draft, true); assert.equal(f.writes().length, 1); assert.equal(f.writes()[0].body.title, input.title); assert.equal(f.writes()[0].body.body, input.body);
  assert.equal(JSON.stringify(audits).includes('PRIVATE'), false); assert.equal(JSON.stringify(result).includes('PRIVATE'), false);
  assert.equal(audits.length, 2);
});

test('every native refusal/status/lost response after dispatch is UNKNOWN exactly once for both operations', async t => {
  for (const kind of ['transition', 'create'] as const) for (const status of [0, 200, 201, 400, 401, 403, 404, 405, 409, 422, 429, 500]) {
    if (kind === 'transition' && status === 200 || kind === 'create' && status === 201) continue;
    const f = await fixture(t), path = kind === 'transition' ? stateRoot : createRoot;
    const read = await f.get(kind === 'transition' ? stateRoot : createRoot + '/context' + createQuery), input = kind === 'transition' ? transition(read.json()) : creation(read.json());
    const submit = await f.submission(path, input); f.control.nativeStatus = status; f.control.lost = status === 0;
    const r = await f.send(path, submit); assert.equal(r.statusCode, 503, kind + '/' + status + ': ' + r.body); assert.equal(r.json().outcome, 'UNKNOWN'); assert.equal(f.writes().length, 1);
    if (status === 0) {
      f.control.lost = false;
      const reconciliation = await f.get(kind === 'transition' ? stateRoot : stateRoot.replace('/pulls/1/', '/pulls/2/'));
      assert.equal(reconciliation.statusCode, 200, reconciliation.body); assert.equal(reconciliation.json().draft, true); assert.equal(f.writes().length, 1);
    }
  }
});

test('malformed committed transition/creation proofs cannot become success or trigger compensation', async t => {
  for (const kind of ['transition', 'create'] as const) for (const mode of ['draft', 'revision', 'selection', 'head', 'repository', 'content', 'author', 'closed']) {
    const f = await fixture(t), path = kind === 'transition' ? stateRoot : createRoot;
    const read = await f.get(kind === 'transition' ? stateRoot : createRoot + '/context' + createQuery), input = kind === 'transition' ? transition(read.json()) : creation(read.json());
    const submit = await f.submission(path, input);
    f.control.hook = (_path, method, data) => {
      if (method !== 'POST') return;
      if (kind === 'transition') {
        if (mode === 'draft') { data.draft = false; data.merge_blocked = false; }
        else if (mode === 'revision') data.draft_revision++;
        else if (mode === 'selection') data.selection.pull_request_id++;
        else if (mode === 'head') data.head_commit_id = c;
        else if (mode === 'repository') data.repositories[0].owner_id++;
        else if (mode === 'content') data.context_id = 'd'.repeat(64);
        else if (mode === 'author') data.issue_id++;
        else { data.is_closed = true; data.can_transition = false; }
      } else {
        if (mode === 'draft') data.draft = false;
        else if (mode === 'revision') f.pulls.get(2).draft_revision++;
        else if (mode === 'selection') data.id++;
        else if (mode === 'head') data.head.sha = c;
        else if (mode === 'repository') data.head.repo.id++;
        else if (mode === 'content') data.title += 'rewritten';
        else if (mode === 'author') data.user = { id: 2, login: 'other' };
        else data.state = 'closed';
      }
    };
    const r = await f.send(path, submit); assert.equal(r.statusCode, 503, kind + '/' + mode + ': ' + r.body); assert.equal(r.json().outcome, 'UNKNOWN'); assert.equal(f.writes().length, 1);
  }
});

test('post-dispatch revoke/logout/ref/state/capability drift always returns UNKNOWN with no success leakage', async t => {
  for (const kind of ['transition', 'create'] as const) for (const mode of ['revoke', 'logout', 'head', 'state', 'capability']) {
    const f = await fixture(t), path = kind === 'transition' ? stateRoot : createRoot;
    const read = await f.get(kind === 'transition' ? stateRoot : createRoot + '/context' + createQuery), input = kind === 'transition' ? transition(read.json()) : creation(read.json());
    const submit = await f.submission(path, input);
    f.control.hook = async (_p, method) => {
      if (method !== 'POST') return;
      if (mode === 'revoke') f.denied.add(20);
      if (mode === 'logout') await f.app.inject({ method: 'POST', url: '/auth/logout', headers: f.headers });
      if (mode === 'head') f.heads.set('20:topic', c);
      if (mode === 'state') f.pulls.get(kind === 'create' ? 2 : 1).draft_revision++;
      if (mode === 'capability') f.control.capability = 'changed';
    };
    const r = await f.send(path, submit); assert.equal(r.statusCode, 503, kind + '/' + mode + ': ' + r.body); assert.equal(r.json().outcome, 'UNKNOWN'); assert.equal(r.body.includes('repositories'), false); assert.equal(f.writes().length, 1);
  }
});

test('started audit drift/failure cannot dispatch; completed audit failure or drift cannot report success', async t => {
  for (const stage of ['started-fail', 'started-drift', 'completed-fail', 'completed-drift']) for (const kind of ['transition', 'create'] as const) {
    const f = await fixture(t), op: DraftOperation = kind === 'create' ? { kind } : { kind, number: 1 };
    const input = kind === 'create' ? creation((await f.get(createRoot + '/context' + createQuery)).json()) : transition((await f.get(stateRoot)).json());
    const p = await previewNativeDraft(f.adapter, 10, op, input, f.access), events: string[] = [];
    await assert.rejects(() => submitNativeDraft(f.adapter, 10, op, { input, expectedPreview: p.revision, confirm: true, nonAtomic: true }, f.access, event => {
      events.push(event);
      if (event.endsWith('.' + stage.split('-')[0])) { if (stage.endsWith('fail')) throw Error('Synthetic audit failure'); f.heads.set('20:topic', c); }
    }), (e: any) => stage.startsWith('completed') ? e.code === 'NATIVE_PR_DRAFT_OUTCOME_UNKNOWN' : e.code !== 'NATIVE_PR_DRAFT_OUTCOME_UNKNOWN');
    assert.equal(f.writes().length, stage.startsWith('completed') ? 1 : 0); assert.equal(events.includes('native-pr-draft.uncertain'), stage.startsWith('completed'));
  }
});
