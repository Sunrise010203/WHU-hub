import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from './app';
import { GiteaAdapter, OAUTH_SCOPES, OAUTH_SCOPE_STRING } from './gitea';
import { PortalError } from './domain';
import { reviewCommentFlags, validateCommentQuery, validateResolution, readReviewComments, changeResolution } from './pr-review-threads';

const a = 'a'.repeat(40), b = 'b'.repeat(40), origin = 'http://127.0.0.1:4180';
const config = { giteaUrl: 'http://127.0.0.1:3980', clientId: 'client', clientSecret: 'secret', portalOrigin: origin };
const fail = (code: string) => (e: unknown) => e instanceof PortalError && e.code === code;
const query = (cross = false) => ({ headRepoId: String(cross ? 20 : 10), base: a, head: b });
const person = (id = 2) => ({ id, login: 'user' + id, full_name: 'User ' + id, email: 'MUST-NOT-EXPOSE' });
function fixture(cross = false) {
  const identity = { user: { id: 1, login: 'user1', name: 'Owner' }, accessToken: 'fake-thread-oauth', oauthScopes: [...OAUTH_SCOPES] };
  const repo = (id: number) => ({ id, created_at: '2026-11-17T00:00:00Z', owner: { id: id === 10 ? 1 : 2, login: id === 10 ? 'user1' : 'user2', type: 'User' }, name: 'r' + id, private: true, fork: id === 20, parent: id === 20 ? { id: 10 } : null, empty: false, archived: false, has_pull_requests: id === 10, default_branch: 'main', permissions: { pull: true, push: id === 10, admin: id === 10 } });
  const repos = new Map([[10, repo(10)], [20, repo(20)]]), calls: Array<{ path: string; method: string }> = [];
  const pull: any = { id: 24, number: 4, title: '', body: '', state: 'open', user: person(cross ? 2 : 1), merged: false, created_at: '', updated_at: '', base: { ref: 'main', sha: a, repo: { id: 10 } }, head: { ref: 'topic', sha: b, repo: { id: cross ? 20 : 10 } } };
  const review: any = { id: 7, state: 'COMMENT', comments_count: 2, commit_id: b, dismissed: false, stale: false, user: person(), submitted_at: '2026-11-10T12:00:00Z', updated_at: '2026-11-10T12:00:00Z', body: 'REVIEW-BODY-NOT-EXPOSED' };
  const comments: any[] = [8, 9].map(id => ({ id, body: 'Line ' + id, user: person(), resolver: null, pull_request_review_id: 7, created_at: '2026-11-10T12:00:00Z', updated_at: '2026-11-10T12:00:00Z', path: 'review.txt', commit_id: b, original_commit_id: '', diff_hunk: '@@ -0,0 +1 @@\n+fixture', position: id - 7, original_position: 0, html_url: 'DO-NOT-TRUST' }));
  const state = { sourceRead: true, loseReply: false, hook: undefined as undefined | ((path: string, init?: RequestInit) => Promise<Response | undefined> | Response | undefined) };
  const fetcher: typeof fetch = async (url, init) => {
    const path = new URL(String(url)).pathname, method = init?.method || 'GET'; calls.push({ path, method });
    const override = await state.hook?.(path, init); if (override) return override;
    if (path === '/login/oauth/access_token') return Response.json({ access_token: identity.accessToken, expires_in: 3600, token_type: 'bearer', scope: OAUTH_SCOPE_STRING });
    if (path === '/api/v1/user') return Response.json(identity.user);
    const match = path.match(/^\/api\/v1\/repositories\/(\d+)$/), r = match ? repos.get(Number(match[1])) : [...repos.values()].find(r => path.startsWith(`/api/v1/repos/${r.owner.login}/${r.name}/`));
    if (!r || r.id === 20 && !state.sourceRead) return new Response(null, { status: 404 });
    if (match) return Response.json(r);
    const suffix = path.slice(`/api/v1/repos/${r.owner.login}/${r.name}`.length);
    if (suffix === '/pulls/4') return Response.json(pull);
    if (suffix.startsWith('/branches/')) { const name = decodeURIComponent(suffix.slice(10)); return Response.json({ name, commit: { id: name === 'main' ? a : b } }); }
    if (suffix.startsWith('/git/commits/')) return Response.json({ sha: suffix.split('/').at(-1) });
    if (suffix === '/pulls/4/reviews/7') return Response.json(review);
    if (suffix === '/pulls/4/reviews/7/comments') return Response.json(comments);
    const resolution = suffix.match(/^\/pulls\/comments\/(\d+)\/(resolve|unresolve)$/);
    if (resolution && method === 'POST') {
      assert.equal(init?.body, undefined); const c = comments.find(c => c.id === Number(resolution[1])); assert.ok(c);
      c.resolver = resolution[2] === 'resolve' ? person(1) : null; comments.reverse();
      if (state.loseReply) throw Error('Injected lost receipt'); return new Response(null, { status: 204 });
    }
    throw Error('Unexpected native call ' + method + ' ' + path);
  };
  const adapter = new GiteaAdapter({ ...config }, fetcher), access = async (id: number) => ({ identity, repo: await adapter.repo(identity, id) });
  return { identity, repos, pull, review, comments, state, calls, adapter, fetcher, access };
}
const read = (f: ReturnType<typeof fixture>, cross = false) => readReviewComments(f.adapter, 10, 4, 7, query(cross), f.access);
const body = (revision: string, cross = false) => ({ ...query(cross), headRepoId: cross ? 20 : 10, action: 'resolve', expectedRevision: revision, confirm: true, nonAtomic: true });
const writes = (f: ReturnType<typeof fixture>) => f.calls.filter(c => c.method === 'POST' && c.path.startsWith('/api/'));
const change = async (f: ReturnType<typeof fixture>, extra = {}, cross = false) => changeResolution(f.adapter, 10, 4, 7, 8, { ...body((await read(f, cross)).revision, cross), ...extra }, f.access);

test('line comment flags default off, strict and write depends on read', () => {
  assert.deepEqual(reviewCommentFlags({}), { read: false, write: false });
  for (const env of [{ WEB_PR_REVIEW_COMMENTS_ENABLED: 'yes' }, { WEB_PR_REVIEW_RESOLUTION_ENABLED: 'true' }]) assert.throws(() => reviewCommentFlags(env));
});
test('strict versions, fields and explicit non-atomic resolution confirmation', () => {
  assert.equal(validateCommentQuery(query()).headRepoId, 10);
  for (const extra of [{ headRepoId: ['10'] }, { page: '1' }, { head: 'main' }]) assert.throws(() => validateCommentQuery({ ...query(), ...extra }));
  assert.equal(validateResolution(body('f'.repeat(64))).action, 'resolve');
  for (const extra of [{ action: 'reply' }, { nonAtomic: false }, { confirm: false }, { headRepoId: '10' }, { expectedRevision: 'bad' }, { body: 'draft' }]) assert.throws(() => validateResolution({ ...body('f'.repeat(64)), ...extra }));
});
test('complete submitted flat comment snapshot projects safe fields and native anchors only', async () => {
  const f = fixture(), r = await read(f); assert.equal(r.items.length, 2); assert.equal(r.review.id, 7); assert.equal(r.items[0].resolved, false);
  assert.equal(r.items[0].anchor.position, 1); assert.equal(r.items[0].anchor.originalCommitSha, '');
  assert.ok(!/MUST-NOT-EXPOSE|DO-NOT-TRUST|REVIEW-BODY-NOT-EXPOSED/.test(JSON.stringify(r))); assert.equal(writes(f).length, 0);
});
test('resolve/unresolve exact member, readback accepts native reordering without review POST', async () => {
  const f = fixture(), r = await change(f); assert.equal(r.items.find(c => c.id === 8)!.resolver!.id, 1); assert.equal(r.items.find(c => c.id === 9)!.resolved, false);
  const reopened = await change(f, { action: 'unresolve' }); assert.ok(reopened.items.every(c => !c.resolved));
  assert.deepEqual(writes(f).map(c => c.path.split('/').at(-1)), ['resolve', 'unresolve']);
});
test('canonical revision survives collection reorder but detects edited body, resolver and stale input', async () => {
  const f = fixture(), before = await read(f); f.comments.reverse(); assert.equal((await read(f)).revision, before.revision);
  f.comments[0].body += ' edit'; assert.notEqual((await read(f)).revision, before.revision);
  await assert.rejects(change(f, { expectedRevision: before.revision }), fail('STALE_REVIEW_COMMENTS')); assert.equal(writes(f).length, 0);
});
test('pending/missing/unknown reviews never expose draft comments', async () => {
  for (const state of ['PENDING', '', 'UNKNOWN']) { const f = fixture(); f.review.state = state; await assert.rejects(read(f), fail('UNSUPPORTED_REVIEW_COMMENTS')); assert.ok(!f.calls.some(c => c.path.endsWith('/comments'))); }
  const f = fixture(); f.review.id = 99; await assert.rejects(read(f), fail('INVALID_REVIEW_COMMENT_RESPONSE'));
});
test('wrong comment/review ownership fails before dispatch regardless of native URLs', async () => {
  const f = fixture(); f.comments[0].pull_request_review_id = 99; await assert.rejects(read(f), fail('INVALID_REVIEW_COMMENT_RESPONSE'));
  const g = fixture(); await assert.rejects(changeResolution(g.adapter, 10, 4, 7, 99, body((await read(g)).revision), g.access), fail('NOT_FOUND')); assert.equal(writes(g).length, 0);
});
test('duplicate, incomplete, missing resolver and over-budget collections fail closed', async () => {
  for (const mode of ['duplicate', 'short', 'resolver', 'large', 'body', 'path', 'anchor']) {
    const f = fixture(); if (mode === 'duplicate') f.comments[1].id = 8; if (mode === 'short') f.comments.pop(); if (mode === 'resolver') delete f.comments[0].resolver;
    if (mode === 'large') f.review.comments_count = 101; if (mode === 'body') f.comments[0].body = 'x'.repeat(65537); if (mode === 'path') f.comments[0].path = '../x'; if (mode === 'anchor') f.comments[0].position = -1;
    await assert.rejects(read(f)); assert.equal(writes(f).length, 0);
  }
});
test('historical comment commit anchors are not rewritten to current PR head', async () => {
  const f = fixture(); f.review.commit_id = a; f.comments[0].commit_id = a; f.review.stale = true;
  const r = await read(f); assert.equal(r.items[0].anchor.commitSha, a); assert.equal(r.review.stale, true);
});
test('read-only callers read but cannot resolve; archived/closed/merged PRs rejected', async () => {
  const f = fixture(); f.repos.get(10)!.permissions.push = false; await read(f); await assert.rejects(change(f), fail('INSUFFICIENT_PERMISSION')); assert.equal(writes(f).length, 0);
  for (const mode of ['closed', 'merged', 'archived']) { const g = fixture(); if (mode === 'closed') g.pull.state = 'closed'; if (mode === 'merged') g.pull.merged = true; if (mode === 'archived') g.repos.get(10)!.archived = true; await assert.rejects(read(g), fail('UNSUPPORTED_REVIEW_COMMENTS')); }
});
test('direct private Fork requires dual authorization, exact parent/author/visibility, not source PR module', async () => {
  const f = fixture(true); await change(f, {}, true); f.state.sourceRead = false; await assert.rejects(read(f, true), fail('NOT_FOUND'));
  for (const extra of [{ parent: { id: 99 } }, { private: false }, { owner: { id: 9, login: 'user9' } }]) { const g = fixture(true); Object.assign(g.repos.get(20)!, extra); await assert.rejects(read(g, true), fail('NOT_FOUND')); }
});
test('review metadata or permission changing during comment read discards snapshot', async () => {
  for (const mode of ['draft', 'count', 'permission', 'head']) { const f = fixture(true); f.state.hook = path => { if (path.endsWith('/comments')) { if (mode === 'draft') f.review.state = 'PENDING'; if (mode === 'count') f.review.comments_count++; if (mode === 'permission') f.state.sourceRead = false; if (mode === 'head') f.pull.head.sha = a; } return undefined; }; await assert.rejects(read(f, true)); }
});
test('late loss/rejection or mismatched readback is unknown, never retried', async () => {
  for (const mode of ['loss', 'rejected', 'no-effect', 'other-change']) { const f = fixture(); if (mode === 'loss') f.state.loseReply = true;
    f.state.hook = (path, init) => { if (init?.method === 'POST') { if (mode === 'rejected') return new Response(null, { status: 403 }); if (mode === 'no-effect') return new Response(null, { status: 204 }); if (mode === 'other-change') f.comments[1].body += ' changed'; } return undefined; };
    await assert.rejects(change(f), fail('WRITE_OUTCOME_UNKNOWN')); assert.equal(writes(f).length, 1);
  }
});
test('identity/version/revocation after mutation returns unknown without rollback', async () => {
  for (const mode of ['actor', 'head', 'write']) { const f = fixture(); f.state.hook = (path, init) => { if (init?.method === 'POST') { if (mode === 'actor') f.identity.user.id = 99; if (mode === 'head') f.pull.head.sha = a; if (mode === 'write') f.repos.get(10)!.permissions.push = false; } return undefined; }; await assert.rejects(change(f), fail('WRITE_OUTCOME_UNKNOWN')); assert.equal(writes(f).length, 1); }
});
test('collection budget is enforced before any mutation, without fake native pagination', async () => {
  const f = fixture(); f.review.comments_count = 20; f.comments.splice(0, 2, ...Array.from({ length: 20 }, (_, i) => ({ ...f.comments[0], id: i + 100, body: 'x'.repeat(60000) })));
  await assert.rejects(read(f), fail('REVIEW_COMMENT_LIMIT')); assert.equal(writes(f).length, 0);
  assert.ok(f.calls.filter(c => c.path.endsWith('/comments')).every(c => !c.path.includes('?')));
});
test('unexpected native resolver, commit and timestamp shapes are rejected rather than normalized', async () => {
  for (const extra of [{ resolver: {} }, { resolver: false }, { commit_id: 'main' }, { original_commit_id: null }, { created_at: 'yesterday' }, { updated_at: null }, { user: null }]) {
    const f = fixture(); Object.assign(f.comments[0], extra); await assert.rejects(read(f), fail('INVALID_REVIEW_COMMENT_RESPONSE'));
  }
});
test('pre-dispatch edits or source revocation prevent the one allowed native mutation', async () => {
  for (const mode of ['edit', 'permission']) { const f = fixture(true), before = await read(f, true); let loads = 0;
    f.state.hook = path => { if (path.endsWith('/comments') && ++loads === 2) { if (mode === 'edit') f.comments[0].body += ' concurrent edit'; else f.state.sourceRead = false; } return undefined; };
    await assert.rejects(changeResolution(f.adapter, 10, 4, 7, 8, body(before.revision, true), f.access)); assert.equal(writes(f).length, 0);
  }
});
test('already-resolved or already-open state is a stale action, not an idempotent write replay', async () => {
  const f = fixture(); await assert.rejects(change(f, { action: 'unresolve' }), fail('STALE_REVIEW_COMMENTS')); await change(f); await assert.rejects(change(f), fail('STALE_REVIEW_COMMENTS')); assert.equal(writes(f).length, 1);
});
test('metadata-only audit records unknown once, without leaking body or identity extras', async () => {
  const f = fixture(), before = await read(f), audit: unknown[][] = []; f.state.loseReply = true;
  await assert.rejects(changeResolution(f.adapter, 10, 4, 7, 8, body(before.revision), f.access, (...args) => { audit.push(args); }), fail('WRITE_OUTCOME_UNKNOWN'));
  assert.deepEqual(audit.map(a => a[0]), ['review-comment.resolve.started', 'review-comment.resolve.uncertain']); assert.ok(!/Line |MUST-NOT-EXPOSE/.test(JSON.stringify(audit))); assert.equal(writes(f).length, 1);
});

async function portal(t: { after(fn: () => Promise<unknown>): void }, env: NodeJS.ProcessEnv = {}) {
  const f = fixture(), app = await createApp({ env: { MODE: 'gitea', NODE_ENV: 'test', PORTAL_ORIGIN: origin, GITEA_URL: config.giteaUrl, GITEA_CLIENT_ID: config.clientId, GITEA_CLIENT_SECRET: config.clientSecret, WEB_PR_REVIEW_COMMENTS_ENABLED: 'true', WEB_PR_REVIEW_RESOLUTION_ENABLED: 'true', ...env }, fetch: f.fetcher, staticRoot: false }); t.after(() => app.close());
  const cookie = (r: { headers: Record<string, unknown> }) => String(r.headers['set-cookie']).split(';')[0], start = await app.inject('/auth/login'), state = new URL(String(start.headers.location)).searchParams.get('state'), finish = await app.inject({ url: `/auth/callback?code=fake&state=${state}`, headers: { cookie: cookie(start) } });
  assert.equal(finish.statusCode, 302); const me = await app.inject({ url: '/api/portal/v1/me', headers: { cookie: cookie(finish) } }); return { ...f, app, headers: { cookie: cookie(finish), origin, 'x-csrf-token': me.json().csrfToken } };
}
const endpoint = '/api/portal/v1/repos/10/pulls/4/reviews/7/line-comments';
test('HTTP authenticated private read and strict CSRF mutation, no extra query fields', async t => {
  const f = await portal(t), url = endpoint + '?' + new URLSearchParams(query()); assert.equal((await f.app.inject(url)).statusCode, 401);
  const r = await f.app.inject({ url, headers: f.headers }); assert.equal(r.statusCode, 200, r.body); assert.equal(r.headers['cache-control'], 'no-store, private');
  const post = (headers: typeof f.headers, suffix = '') => f.app.inject({ method: 'POST', url: endpoint + '/8/resolution' + suffix, headers, payload: body(r.json().revision) });
  assert.equal((await post({ ...f.headers, 'x-csrf-token': 'bad' })).statusCode, 403); assert.equal((await post(f.headers, '?force=true')).statusCode, 400); assert.equal((await post(f.headers)).statusCode, 200);
  assert.equal((await f.app.inject({ url: url + '&head=' + b, headers: f.headers })).statusCode, 400);
});
test('HTTP independent disabled flags and maintenance block native dispatch', async t => {
  for (const env of [{ WEB_PR_REVIEW_RESOLUTION_ENABLED: 'false' }, { MAINTENANCE_MODE: 'true' }]) { const f = await portal(t, env); const r = await f.app.inject({ method: 'POST', url: endpoint + '/8/resolution', headers: f.headers, payload: body('f'.repeat(64)) }); assert.equal(r.statusCode, 503); assert.equal(writes(f).length, 0); }
  const f = await portal(t, { WEB_PR_REVIEW_COMMENTS_ENABLED: 'false', WEB_PR_REVIEW_RESOLUTION_ENABLED: 'false' }); assert.equal((await f.app.inject({ url: endpoint + '?' + new URLSearchParams(query()), headers: f.headers })).statusCode, 503);
});
test('logout in-flight discards private read; after native write returns unknown once', async t => {
  for (const late of [false, true]) { const f = await portal(t); const r = await read(f); let done = false; f.state.hook = async (path, init) => { if (!done && (late ? init?.method === 'POST' : path.endsWith('/comments'))) { done = true; await f.app.inject({ method: 'POST', url: '/auth/logout', headers: f.headers }); } return undefined; };
    const result = await f.app.inject(late ? { method: 'POST', url: endpoint + '/8/resolution', headers: f.headers, payload: body(r.revision) } : { url: endpoint + '?' + new URLSearchParams(query()), headers: f.headers }); assert.equal(result.statusCode, late ? 503 : 401); assert.equal(writes(f).length, late ? 1 : 0);
  }
});

function indirect(f: ReturnType<typeof fixture>) {
  const middle = { ...structuredClone(f.repos.get(10)!), id: 40, name: 'middle', owner: { id: 4, login: 'middle-owner', type: 'User' }, fork: true, parent: { id: 10 } };
  f.repos.set(40, middle); f.repos.get(20)!.parent = { id: 40 }; return middle;
}

test('indirect personal feedback supports original and intermediate Fork targets without source write', async () => {
  for (const target of [10, 40]) { const f = fixture(true); indirect(f); f.pull.base.repo.id = target;
    const result = await readReviewComments(f.adapter, target, 4, 7, query(true), f.access);
    assert.equal(result.context.baseRepoId, target); assert.equal(result.context.headRepoId, 20);
  }
});

test('actual intermediate access and incarnation are bound before reading and after private feedback retrieval', async () => {
  for (const mode of ['revoked', 'created', 'owner-type', 'permissions']) {
    const f = fixture(true); indirect(f); f.state.hook = path => { if (path.endsWith('/comments')) { if (mode === 'revoked') f.repos.delete(40); else if (mode === 'created') f.repos.get(40)!.created_at = '2026-11-17T00:01:00Z'; else if (mode === 'owner-type') f.repos.get(40)!.owner.type = 'Organization'; else f.repos.get(40)!.permissions.admin = false; } return undefined; };
    await assert.rejects(read(f, true)); assert.equal(writes(f).length, 0);
  }
});

test('saved feedback revision binds the complete repository incarnation and exact credentials', async () => {
  for (const mode of ['created', 'token', 'grant', 'permission']) {
    const f = fixture(true); const before = await read(f, true);
    if (mode === 'created') f.repos.get(20)!.created_at = '2026-11-17T00:01:00Z';
    if (mode === 'token') f.identity.accessToken += '-changed';
    if (mode === 'grant') f.identity.oauthScopes = [];
    if (mode === 'permission') f.repos.get(20)!.permissions.push = true;
    await assert.rejects(changeResolution(f.adapter, 10, 4, 7, 8, body(before.revision, true), f.access)); assert.equal(writes(f).length, 0);
  }
});

test('started audit intermediate revocation prevents dispatch; completed audit revocation retains one unknown mutation', async () => {
  for (const phase of ['started', 'completed']) {
    const f = fixture(true); indirect(f); const before = await read(f, true), events: string[] = [];
    const note = (event: string) => { events.push(event); if (event.endsWith('.' + phase)) f.repos.delete(40); };
    await assert.rejects(changeResolution(f.adapter, 10, 4, 7, 8, body(before.revision, true), f.access, note), phase === 'completed' ? fail('WRITE_OUTCOME_UNKNOWN') : fail('NOT_FOUND'));
    assert.equal(writes(f).length, phase === 'started' ? 0 : 1);
    if (phase === 'completed') assert.ok(events.at(-1)!.endsWith('.uncertain'));
  }
});

test('feedback rejects malformed, cyclic and over-budget lineage and accepts exactly16 intermediate repositories', async () => {
  for (const mode of ['missing', 'cycle', 'visibility', 'seventeen', 'sixteen']) {
    const f = fixture(true), middle = indirect(f);
    if (mode === 'missing') f.repos.delete(40);
    if (mode === 'cycle') middle.parent = { id: 20 };
    if (mode === 'visibility') middle.private = false;
    if (mode === 'seventeen' || mode === 'sixteen') for (let id = 40; id <= (mode === 'seventeen' ? 56 : 55); id++) f.repos.set(id, { ...structuredClone(middle), id, name: 'middle' + id, parent: { id: id === (mode === 'seventeen' ? 56 : 55) ? 10 : id + 1 } });
    if (mode === 'sixteen') await read(f, true); else await assert.rejects(read(f, true)); assert.equal(writes(f).length, 0);
  }
});

test('internal retained ref, missing source branch and rewritten head never authorize feedback', async () => {
  for (const mode of ['internal', 'deleted', 'rewritten']) {
    const f = fixture(true); indirect(f);
    if (mode === 'internal') f.pull.head.ref = 'refs/pull/4/head';
    else f.state.hook = path => path.includes('/source/branches/') || path.includes('/r20/branches/') ? mode === 'deleted' ? new Response(null, { status: 404 }) : Response.json({ name: 'topic', commit: { id: a } }) : undefined;
    await assert.rejects(read(f, true)); assert.equal(writes(f).length, 0);
  }
});

test('origin change after private feedback retrieval sends no credentials to the new origin', async () => {
  const f = fixture(true); indirect(f); const origins: string[] = [];
  const adapter = new GiteaAdapter({ ...config }, async (url, init) => { origins.push(new URL(String(url)).origin); return f.fetcher(url, init); });
  let reads = 0; f.state.hook = path => { if (path.endsWith('/comments')) adapter.config.giteaUrl = 'http://127.0.0.1:4999'; return undefined; };
  const access = async (id: number) => ({ identity: f.identity, repo: await adapter.repo(f.identity, id) });
  await assert.rejects(readReviewComments(adapter, 10, 4, 7, query(true), access)); assert.ok(origins.length > 0); assert.ok(origins.every(value => value === config.giteaUrl));
});

test('native PR identity change after mutation is unknown rather than a success receipt', async () => {
  const f = fixture(true); f.state.hook = (_path, init) => { if (init?.method === 'POST') f.pull.id++; return undefined; };
  await assert.rejects(change(f, {}, true), fail('WRITE_OUTCOME_UNKNOWN')); assert.equal(writes(f).length, 1);
});

test('a different writer must obtain its own feedback revision rather than reuse another actor confirmation', async () => {
  const f = fixture(), before = await read(f); f.identity.user.id = 3; f.identity.user.login = 'user3';
  await assert.rejects(changeResolution(f.adapter, 10, 4, 7, 8, body(before.revision), f.access), fail('STALE_REVIEW_COMMENTS')); assert.equal(writes(f).length, 0);
});
