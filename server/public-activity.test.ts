import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from './app';
import { issueEditingFixture } from './issue-editing.test-fixture';
import { GiteaAdapter, OAUTH_SCOPES } from './gitea';
import type { Identity } from './domain';
import { publicActivity } from './public-activity';

const flags = { WEB_SOCIAL_ENABLED: 'true', WEB_PUBLIC_ACTIVITY_ENABLED: 'true' }, root = '/social/users/owner/activity';
const types = ['create_repo', 'rename_repo', 'star_repo', 'watch_repo', 'commit_repo', 'create_issue', 'create_pull_request', 'transfer_repo', 'push_tag', 'comment_issue', 'merge_pull_request', 'close_issue', 'reopen_issue', 'close_pull_request', 'reopen_pull_request', 'delete_tag', 'delete_branch', 'mirror_sync_push', 'mirror_sync_create', 'mirror_sync_delete', 'approve_pull_request', 'reject_pull_request', 'comment_pull', 'publish_release', 'pull_review_dismissed', 'pull_request_ready_for_review', 'auto_merge_pull_request'];
const row = (id = 9, repo = 10): any => ({ id, user_id: 1, act_user_id: 1, act_user: { id: 1, login: 'owner', type: 'User', email: 'PRIVATE-EMAIL' }, repo_id: repo, repo: { id: repo, owner: { id: 1, login: 'owner' }, name: 'target', private: false, clone_url: 'PRIVATE-URL' }, op_type: 'create_issue', created: '2026-11-14T14:00:00+08:00', is_private: false, content: 'SECRET-CONTENT', comment: { body: 'SECRET-COMMENT' }, ref_name: 'SECRET-REF' });
async function fixture(t: { after(fn: () => Promise<void>): void }, env: NodeJS.ProcessEnv = flags) {
  const f = await issueEditingFixture(t, env); f.repo.private = false; Object.assign(f.repo, { has_code: true, has_releases: true });
  const activity = { source: { id: 1, login: 'owner', type: 'User', visibility: 'public', full_name: 'Owner', description: 'Public biography', email: 'PRIVATE-EMAIL' }, rows: [row(), row(8), row(7)], repos: new Map<number, any>([[10, f.repo]]), hook: undefined as undefined | ((p: string, m: string, q: string) => Response | void | Promise<Response | void>), nativeQueries: [] as string[], profileReads: 0, repoReads: 0, windows: 0 };
  f.state.hook = async (p, m, q) => {
    const override = await activity.hook?.(p, m, q); if (override) return override;
    if (/\/users\/[^/]+$/i.test(p)) { activity.profileReads++; return Response.json(activity.source); }
    if (p.endsWith('/activities/feeds')) { activity.windows++; activity.nativeQueries.push(q); const page = Number(new URLSearchParams(q).get('page')); return Response.json(activity.rows.slice((page - 1) * 20, page * 20), { headers: { 'x-total-count': String(activity.rows.length) } }); }
    const id = p.match(/\/repositories\/(\d+)$/); if (id) { activity.repoReads++; const r = activity.repos.get(Number(id[1])); return r ? Response.json(r) : new Response(null, { status: 404 }); }
  };
  const send = (method: 'GET' | 'HEAD' | 'POST' | 'PATCH', path: string, payload?: any, headers: Record<string, string> = f.headers) => f.app.inject({ method, url: '/api/portal/v1' + path, headers, ...(payload === undefined ? {} : { payload }) });
  const read = (suffix = '') => send('GET', root + suffix);
  return { ...f, send, activity, read };
}

test('public activity is independently default off strict and requires social read without enabling lists counts or writes', async t => {
  const off = await fixture(t, { WEB_SOCIAL_ENABLED: 'true' }); assert.equal((await off.read()).statusCode, 503);
  for (const env of [{ WEB_PUBLIC_ACTIVITY_ENABLED: 'true' }, { WEB_PUBLIC_ACTIVITY_ENABLED: 'yes' }]) await assert.rejects(createApp({ env: { MODE: 'demo', ...env }, staticRoot: false }), /WEB_PUBLIC_ACTIVITY_ENABLED/);
  const on = await fixture(t); assert.equal((await on.read()).statusCode, 200); assert.equal((await on.send('GET', '/social/followers')).statusCode, 503); assert.equal((await on.send('GET', '/social/counts')).statusCode, 503); assert.equal(on.writes().length, 0);
});

test('timeline returns actual typed UTC activity and current minimal repository navigation, never native event payload URLs or personal metadata', async t => {
  const f = await fixture(t), r = await f.read(); assert.equal(r.statusCode, 200, r.body); const v = r.json(); assert.deepEqual(v.user, { id: 1, login: 'owner', name: 'Owner', description: 'Public biography' }); assert.deepEqual(v.activities, [9, 8, 7].map(id => ({ id, type: 'create_issue', createdAt: '2026-11-14T06:00:00.000Z', repository: { id: 10, owner: 'owner', name: 'target' } }))); assert.equal(v.page, 1); assert.equal(v.hasMore, false); assert.equal(v.windowComplete, true); assert.equal(v.nonAtomic, true); assert.equal(r.headers['cache-control'], 'no-store, private'); assert.doesNotMatch(r.body, /PRIVATE|SECRET|email|avatar|html_url|content|ref_name|comment|total/i); assert.equal(f.writes().length, 0);
  assert.equal(f.activity.windows, 3); assert.ok(f.activity.nativeQueries.every(q => new URLSearchParams(q).get('only-performed-by') === 'true')); assert.ok(f.activity.repoReads <= 6, 'repeated events in one repo must reuse per-round observation');
});

test('all27 native activity types have explicit mapped typed navigation and unknown future types fail closed', async t => {
  const f = await fixture(t); for (const type of types) { f.activity.rows = [{ ...row(), op_type: type }]; const r = await f.read(); assert.equal(r.statusCode, 200, type + r.body); assert.equal(r.json().activities[0].type, type); }
  f.activity.rows = [{ ...row(), op_type: 'future_activity' }]; assert.equal((await f.read()).statusCode, 422); assert.equal(f.writes().length, 0);
});

test('native private marker embedded private current private inaccessible or deleted repo are filtered without filling or exposing native total', async t => {
  for (const kind of ['marker', 'embedded', 'current', 'missing', 'deleted']) { const f = await fixture(t); if (kind === 'marker') f.activity.rows[0].is_private = true; if (kind === 'embedded') f.activity.rows[0].repo.private = true; if (kind === 'current') f.repo.private = true; if (kind === 'missing') f.activity.repos.delete(10); if (kind === 'deleted') f.activity.rows[0].repo = null;
    const r = await f.read(); assert.equal(r.statusCode, 200, kind + r.body); assert.equal(r.json().activities.length, ['current', 'missing'].includes(kind) ? 0 : 2); assert.equal(r.json().windowComplete, false); assert.equal(r.json().hasMore, false); assert.doesNotMatch(r.body, /excluded|total|filteredCount|PRIVATE|SECRET/); assert.equal(f.writes().length, 0);
  }
});

test('private limited org bot or self-private source has no public timeline privacy exemption', async t => {
  for (const kind of ['private', 'limited', 'Organization', 'Bot', 'self']) { const f = await fixture(t); if (kind === 'self') { f.activity.source.id = 2; f.activity.source.login = 'member'; f.activity.rows.forEach(r => { r.user_id = 2; r.act_user_id = 2; r.act_user = { ...r.act_user, id: 2, login: 'member' }; }); }
    const path = kind === 'self' ? '/social/users/member/activity' : root; assert.equal((await f.send('GET', path)).statusCode, 200); const before = f.activity.windows;
    if (kind === 'self' || kind === 'private') f.activity.source.visibility = 'private'; else if (kind === 'limited') f.activity.source.visibility = kind; else f.activity.source.type = kind;
    const r = await f.send('GET', path); assert.equal(r.statusCode, 404, kind + r.body); assert.equal(f.activity.windows, before); assert.doesNotMatch(r.body, /biography|PRIVATE|SECRET/);
  }
});

test('disabled discussion release or code units filter related activity even when repository remains public', async t => {
  for (const [type, unit] of [['create_issue', 'has_issues'], ['comment_pull', 'has_pull_requests'], ['publish_release', 'has_releases'], ['commit_repo', 'has_code']]) { const f = await fixture(t); f.activity.rows = [{ ...row(), op_type: type }]; f.repo[unit] = false; const r = await f.read(); assert.equal(r.statusCode, 200, r.body); assert.deepEqual(r.json().activities, []); assert.equal(r.json().windowComplete, false); delete f.repo[unit]; assert.equal((await f.read()).statusCode, 502); }
});

test('20row native windows retain raw hasMore even with filtering, real tail and empty windows do not claim complete history', async t => {
  const f = await fixture(t); f.activity.rows = Array.from({ length: 23 }, (_, n) => ({ ...row(100 - n), is_private: n === 0 }));
  const first = await f.read(), tail = await f.read('?page=2'), empty = await f.read('?page=3'); assert.equal(first.statusCode, 200, first.body); assert.equal(first.json().activities.length, 19); assert.equal(first.json().hasMore, true); assert.equal(first.json().windowComplete, false); assert.equal(tail.json().activities.length, 3); assert.equal(tail.json().hasMore, false); assert.equal(empty.statusCode, 200, empty.body); assert.deepEqual(empty.json().activities, []); assert.equal(empty.json().windowComplete, true);
});

test('invalid actor recipient repo identity duplicates order timestamp field types and oversized row window never return fabricated activity', async t => {
  for (const kind of ['actor', 'recipient', 'repoId', 'owner', 'duplicate', 'order', 'date', 'calendar', 'bool', 'null', 'count', 'login']) { const f = await fixture(t), r = f.activity.rows[0]; if (kind === 'actor') r.act_user_id = 8; if (kind === 'recipient') r.user_id = 8; if (kind === 'repoId') r.repo.id = 8; if (kind === 'owner') r.repo.owner.login = '../owner'; if (kind === 'duplicate') f.activity.rows[1].id = r.id; if (kind === 'order') f.activity.rows.reverse(); if (kind === 'date') r.created = 'yesterday'; if (kind === 'calendar') r.created = '2026-02-30T00:00:00Z'; if (kind === 'bool') r.is_private = 'false'; if (kind === 'null') f.activity.rows = null as any; if (kind === 'count') f.activity.rows = Array.from({ length: 21 }, (_, n) => row(30 - n)); if (kind === 'login') r.act_user.login = 'other';
    if (kind === 'count' || kind === 'null') f.activity.hook = p => p.endsWith('/activities/feeds') ? Response.json(f.activity.rows) : undefined;
    const response = await f.read(); assert.equal(response.statusCode, kind === 'count' ? 413 : 502, kind + response.body); assert.doesNotMatch(response.body, /biography|PRIVATE|SECRET/); assert.equal(f.writes().length, 0);
  }
});

test('strict source feed and current repository JSON UTF8 failures cannot be replacement-character success', async t => {
  for (const target of ['profile', 'feed', 'repo']) { const f = await fixture(t); f.activity.hook = (p, _m) => { if (!(target === 'profile' ? /\/users\/owner$/.test(p) : target === 'feed' ? p.endsWith('/activities/feeds') : /\/repositories\/10$/.test(p))) return;
      const data = target === 'profile' ? f.activity.source : target === 'feed' ? f.activity.rows : f.repo, b = Buffer.from(JSON.stringify(data)); const at = b.indexOf(target === 'profile' ? 'Owner' : target === 'feed' ? 'SECRET-CONTENT' : 'target'); b[at] = 255; return new Response(b); };
    const r = await f.read(); assert.equal(r.statusCode, 502, target + r.body); assert.doesNotMatch(r.body, /PRIVATE|SECRET/);
  }
});

test('window changes source public metadata repo rename or final source privacy changes discard all private results', async t => {
  for (const kind of ['window', 'source', 'repo', 'privacy']) { const f = await fixture(t); let n = 0; f.activity.hook = p => { if (p.endsWith('/activities/feeds') && ++n === (kind === 'privacy' ? 3 : 2)) { if (kind === 'window') f.activity.rows[0].created = '2026-11-14T06:01:00Z'; if (kind === 'source') f.activity.source.description = 'Changed source'; if (kind === 'repo') f.repo.name = 'renamed'; if (kind === 'privacy') f.activity.source.visibility = 'private'; } };
    const r = await f.read(); assert.equal(r.statusCode, kind === 'privacy' ? 404 : 409, kind + r.body); assert.doesNotMatch(r.body, /biography|PRIVATE|SECRET/);
  }
});

test('final current repository checks catch earlier repo privacy after last window and do not leak a stale activity', async t => {
  const f = await fixture(t); let n = 0; f.activity.hook = p => { if (p.endsWith('/activities/feeds') && ++n === 3) f.repo.private = true; }; const r = await f.read(); assert.equal(r.statusCode, 409, r.body); assert.doesNotMatch(r.body, /biography|target|SECRET/); assert.equal(f.writes().length, 0);
});

test('unknown query noncanonical page GET body anonymous and logout have no hidden writes and HEAD stays bodyless', async t => {
  const f = await fixture(t); for (const query of ['?page=0', '?page=01', '?page=10001', '?limit=20', '?only-performed-by=false']) assert.equal((await f.read(query)).statusCode, 400, query);
  assert.equal((await f.send('HEAD', root)).statusCode, 200); assert.equal((await f.send('HEAD', root)).body, ''); assert.equal((await f.app.inject('/api/portal/v1' + root)).statusCode, 401); assert.equal((await f.send('GET', root, 'x', { ...f.headers, 'content-length': '1' })).statusCode, 400);
  await f.app.inject({ method: 'POST', url: '/auth/logout', headers: f.headers }); assert.equal((await f.read()).statusCode, 401); assert.equal(f.writes().length, 0);
});

test('late session actor or logout and upstream failures fail closed rather than returning empty activity', async t => {
  for (const kind of ['actor', 'logout', '403', '429', '500']) { const f = await fixture(t); let n = 0; f.activity.hook = async p => { if (!p.endsWith('/activities/feeds')) return; if (/^\d/.test(kind)) return new Response(null, { status: Number(kind) }); if (++n === 3) { if (kind === 'actor') f.state.actor = 3; if (kind === 'logout') await f.app.inject({ method: 'POST', url: '/auth/logout', headers: f.headers }); } }; const r = await f.read(); assert.equal(r.statusCode, kind === '403' ? 404 : kind === '429' ? 503 : kind === '500' ? 502 : 401, kind + r.body); assert.equal(f.writes().length, 0); }
});

test('direct service binds token and exact supported scope set while allowing scope order only', async t => {
  for (const change of ['token', 'grant', 'order', 'unsupported', 'duplicate', 'missing']) {
    const f = await fixture(t), actor: Identity = { user: { id: 2, login: 'member', name: 'Member' }, accessToken: 'direct-activity-fixture', oauthScopes: [...OAUTH_SCOPES] };
    const adapter = new GiteaAdapter({ giteaUrl: 'http://localhost', clientId: '', clientSecret: '', portalOrigin: 'http://localhost:4180' }, f.fetcher);
    if (change === 'unsupported') actor.oauthScopes = [...actor.oauthScopes!, 'all']; if (change === 'duplicate') actor.oauthScopes = [...actor.oauthScopes!, OAUTH_SCOPES[0]]; if (change === 'missing') actor.oauthScopes = undefined;
    let n = 0; f.activity.hook = p => { if (p.endsWith('/activities/feeds') && ++n === 3) { if (change === 'token') actor.accessToken = 'changed-token'; if (change === 'grant') actor.oauthScopes = actor.oauthScopes!.map(s => s === 'read:organization' ? 'write:organization' : s); if (change === 'order') actor.oauthScopes = [...actor.oauthScopes!].reverse(); } };
    const run = () => publicActivity(adapter, async () => actor, async () => { throw Error('empty feed must not access repositories'); }, 'owner', 1); f.activity.rows = [];
    if (change === 'order') assert.deepEqual((await run()).activities, []); else await assert.rejects(run(), (e: any) => e.status === (['token', 'grant'].includes(change) ? 401 : 403));
    if (['unsupported', 'duplicate', 'missing'].includes(change)) assert.equal(f.activity.windows, 0);
  }
});

test('HTTP transfer body invalid logins duplicate page Demo and POST do not bypass the read-only boundary', async t => {
  const f = await fixture(t); assert.equal((await f.app.inject({ url: '/api/portal/v1' + root, headers: { ...f.headers, 'transfer-encoding': 'chunked' } })).statusCode, 400);
  assert.equal((await f.read('?page=1&page=2')).statusCode, 400); assert.equal((await f.send('GET', '/social/users/a%2Fb/activity')).statusCode, 400);
  assert.equal((await f.send('POST', root, {})).statusCode, 404); assert.equal(f.writes().length, 0);
  const demo = await createApp({ env: { MODE: 'demo', ...flags }, staticRoot: false }); t.after(() => demo.close());
  const anon = await demo.inject('/api/portal/v1/me'), signed = await demo.inject({ method: 'POST', url: '/auth/demo', headers: { cookie: String(anon.headers['set-cookie']).split(';')[0], origin: 'http://127.0.0.1:4180', 'x-csrf-token': anon.json().csrfToken }, payload: { login: 'lin' } });
  assert.equal(signed.statusCode, 200); assert.equal((await demo.inject({ url: '/api/portal/v1/social/users/owner/activity', headers: { cookie: String(signed.headers['set-cookie']).split(';')[0] } })).statusCode, 422);
});
