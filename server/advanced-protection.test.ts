import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from './app';
import { GiteaAdapter, OAUTH_SCOPE_STRING } from './gitea';
import { PortalError } from './domain';
import { advancedProtectionFlags, validateCodeownerChange, readCodeownerProtection, changeCodeownerProtection } from './advanced-protection';

const sha = 'a'.repeat(40), origin = 'http://127.0.0.1:4180';
const config = { giteaUrl: 'http://127.0.0.1:3980', clientId: 'client', clientSecret: 'secret', portalOrigin: origin };
const fail = (code: string) => (e: unknown) => e instanceof PortalError && e.code === code;
function fixture() {
  const identity = { user: { id: 1, login: 'owner', name: 'Owner' }, accessToken: 'fictional-protection-oauth' };
  const repo: any = { id: 10, owner: { id: 1, login: 'owner' }, name: 'repo', private: true, fork: false, empty: false, archived: false, has_pull_requests: true, default_branch: 'main', permissions: { pull: true, push: true, admin: true } };
  const rule: any = { branch_name: 'main', rule_name: 'main', priority: 1, enable_push: false, enable_push_whitelist: false, push_whitelist_usernames: [], push_whitelist_teams: [], push_whitelist_deploy_keys: false, enable_force_push: false, enable_force_push_allowlist: false, force_push_allowlist_usernames: [], force_push_allowlist_teams: [], force_push_allowlist_deploy_keys: false, enable_merge_whitelist: false, merge_whitelist_usernames: [], merge_whitelist_teams: [], enable_bypass_allowlist: false, bypass_allowlist_usernames: [], bypass_allowlist_teams: [], enable_status_check: true, status_check_contexts: ['ci/test', 'ci/lint'], required_approvals: 1, enable_approvals_whitelist: false, approvals_whitelist_username: [], approvals_whitelist_teams: [], block_on_rejected_reviews: true, block_on_official_review_requests: false, block_on_codeowner_reviews: false, block_on_outdated_branch: true, dismiss_stale_approvals: true, ignore_stale_approvals: false, require_signed_commits: false, protected_file_patterns: '', unprotected_file_patterns: '', block_admin_merge_override: true, created_at: '2026-11-10T12:00:00Z', updated_at: '2026-11-10T12:00:00Z' };
  const calls: Array<{ path: string; method: string; body?: any }> = [], state = { sha, content: '* @reader\n', extraRule: false, loseReply: false, hook: undefined as undefined | ((path: string, init?: RequestInit) => Promise<Response | undefined> | Response | undefined) };
  const fetcher: typeof fetch = async (url, init) => {
    const path = new URL(String(url)).pathname, method = init?.method || 'GET', body = path.startsWith('/api/') && init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ path, method, body }); const override = await state.hook?.(path, init); if (override) return override;
    if (path === '/login/oauth/access_token') return Response.json({ access_token: identity.accessToken, expires_in: 3600, token_type: 'bearer', scope: OAUTH_SCOPE_STRING });
    if (path === '/api/v1/user') return Response.json(identity.user);
    if (path === '/api/v1/repositories/10') return Response.json(repo);
    const root = '/api/v1/repos/owner/repo';
    if (path === root + '/branches/main') return Response.json({ name: 'main', protected: true, commit: { id: state.sha } });
    if (path.startsWith(root + '/git/commits/')) return Response.json({ sha: path.split('/').at(-1) });
    if (path === root + '/contents/.gitea') return Response.json([{ path: '.gitea/CODEOWNERS', name: 'CODEOWNERS', type: 'file', size: state.content.length, sha: 'b'.repeat(40) }]);
    if (path.startsWith(root + '/git/blobs/')) return Response.json({ content: Buffer.from(state.content).toString('base64'), encoding: 'base64', size: state.content.length });
    if (path === root + '/branch_protections') return Response.json(state.extraRule ? [rule, { ...rule, rule_name: '*' }] : [rule]);
    if (path === root + '/branch_protections/main') {
      if (method === 'PATCH') { assert.deepEqual(Object.keys(body), ['block_on_codeowner_reviews']); rule.block_on_codeowner_reviews = body.block_on_codeowner_reviews; rule.updated_at = '2026-11-10T12:00:01Z'; if (state.loseReply) throw Error('Injected lost patch receipt'); }
      return Response.json(rule);
    }
    throw Error('Unexpected native call ' + method + ' ' + path);
  };
  const adapter = new GiteaAdapter(config, fetcher), access = async (id: number) => ({ identity, repo: await adapter.repo(identity, id) });
  return { identity, repo, rule, calls, state, fetcher, adapter, access };
}
const read = (f: ReturnType<typeof fixture>) => readCodeownerProtection(f.adapter, 10, { branch: 'main' }, f.access);
const body = (revision: string) => ({ branch: 'main', head: sha, codeOwnerReviews: true, expectedRevision: revision, nonAtomic: true, confirm: true });
const writes = (f: ReturnType<typeof fixture>) => f.calls.filter(c => c.method === 'PATCH');
const change = async (f: ReturnType<typeof fixture>, extra = {}) => changeCodeownerProtection(f.adapter, 10, { ...body((await read(f)).revision), ...extra }, f.access);

test('CODEOWNERS flags strict/default off/write depends on read', () => {
  assert.deepEqual(advancedProtectionFlags({}), { read: false, write: false });
  for (const env of [{ WEB_CODEOWNER_PROTECTION_ENABLED: 'yes' }, { WEB_CODEOWNER_PROTECTION_WRITE_ENABLED: 'true' }]) assert.throws(() => advancedProtectionFlags(env));
});
test('strict mutation allows only one codeowner flag, exact branch/head/revision and explicit nonAtomic', () => {
  assert.equal(validateCodeownerChange(body('f'.repeat(64))).branch, 'main');
  for (const extra of [{ branch: '*' }, { branch: '../main' }, { head: 'main' }, { codeOwnerReviews: 'true' }, { requireSignedCommits: true }, { confirm: false }, { nonAtomic: false }, { expectedRevision: null }]) assert.throws(() => validateCodeownerChange({ ...body('f'.repeat(64)), ...extra }));
});
test('read returns exact native rule summary and immutable CODEOWNERS text, no native URLs', async () => {
  const f = fixture(), r = await read(f); assert.equal(r.codeOwnerReviews, false); assert.equal(r.head, sha); assert.equal(r.codeowners.content, '* @reader\n'); assert.equal(r.safeguards.approvals, 1); assert.equal(r.requireSignedCommits, false); assert.equal(writes(f).length, 0);
});
test('enable/disable patches only native codeowner flag and preserves every other rule field', async () => {
  const f = fixture(), before = { ...f.rule }; const added = await change(f); assert.equal(added.codeOwnerReviews, true);
  const removed = await change(f, { codeOwnerReviews: false }); assert.equal(removed.codeOwnerReviews, false);
  assert.deepEqual({ ...f.rule, updated_at: before.updated_at }, before); assert.ok(writes(f).every(c => Object.keys(c.body).length === 1)); assert.equal(writes(f).length, 2);
});
test('nonadmin cannot read or change rules, even with write; archived/fork/empty rejected', async () => {
  const f = fixture(); f.repo.permissions.admin = false; await assert.rejects(read(f), fail('INSUFFICIENT_PERMISSION')); assert.equal(writes(f).length, 0);
  for (const extra of [{ archived: true }, { fork: true }, { empty: true }]) { const g = fixture(); Object.assign(g.repo, extra); await assert.rejects(read(g), fail('UNSUPPORTED_CODEOWNER_PROTECTION')); }
});
test('multiple/overlapping/unknown/bypass rules are not editable through the bounded adapter', async () => {
  for (const extra of [{ rule_name: '*' }, { enable_push: true }, { block_admin_merge_override: false }, { enable_bypass_allowlist: true }, { force_push_allowlist_usernames: ['owner'] }, { protected_file_patterns: '*.txt' }, { future_security_flag: true }, { ignore_stale_approvals: true }]) { const f = fixture(); Object.assign(f.rule, extra); await assert.rejects(read(f)); assert.equal(writes(f).length, 0); }
  const f = fixture(); f.state.extraRule = true; await assert.rejects(read(f), fail('UNSUPPORTED_CODEOWNER_PROTECTION'));
});
test('missing/null/malformed rule fields and duplicate or wildcard statuses fail closed', async () => {
  for (const extra of [{ block_on_codeowner_reviews: null }, { require_signed_commits: undefined }, { status_check_contexts: ['ci/*'] }, { status_check_contexts: ['ci/test', 'ci/test'] }, { status_check_contexts: null }, { required_approvals: -1 }]) { const f = fixture(); Object.assign(f.rule, extra); await assert.rejects(read(f)); }
  const f = fixture(); f.rule.enable_status_check = false; f.rule.status_check_contexts = null; assert.deepEqual((await read(f)).safeguards.contexts, []);
});
test('CODEOWNERS must be complete bounded text at exact branch commit, not a symlink or alternate URL', async () => {
  for (const content of ['x'.repeat(65537), 'bad\0source']) { const f = fixture(); f.state.content = content; await assert.rejects(read(f)); }
  const f = fixture(); f.state.hook = path => path.endsWith('/contents/.gitea') ? Response.json([{ path: '.gitea/CODEOWNERS', name: 'CODEOWNERS', type: 'symlink', size: 5, sha: 'b'.repeat(40) }]) : undefined; await assert.rejects(read(f));
});
test('revision canonicalizes key/status order but detects source/rule/head changes and stale/noop', async () => {
  const f = fixture(), before = await read(f); f.rule.status_check_contexts.reverse(); assert.equal((await read(f)).revision, before.revision);
  f.state.content += '# changed\n'; assert.notEqual((await read(f)).revision, before.revision);
  await assert.rejects(change(f, { expectedRevision: before.revision }), fail('STALE_CODEOWNER_PROTECTION'));
  await assert.rejects(change(f, { head: 'c'.repeat(40) }), fail('STALE_CODEOWNER_PROTECTION'));
  await assert.rejects(change(f, { codeOwnerReviews: false }), fail('STALE_CODEOWNER_PROTECTION')); assert.equal(writes(f).length, 0);
});
test('signature/other advanced flags remain untouched, not a second signature write route', async () => {
  const f = fixture(); f.rule.require_signed_commits = true; await change(f); assert.equal(f.rule.require_signed_commits, true); assert.ok(writes(f).every(c => !Object.hasOwn(c.body, 'require_signed_commits')));
});
test('concurrent rule/source/head change or logout identity discards reads before write', async () => {
  for (const mode of ['rule', 'head', 'actor']) { const f = fixture(); f.state.hook = path => { if (path.includes('/git/blobs/')) { if (mode === 'rule') f.rule.required_approvals++; if (mode === 'head') f.state.sha = 'c'.repeat(40); if (mode === 'actor') f.identity.user.id = 99; } return undefined; }; await assert.rejects(read(f)); assert.equal(writes(f).length, 0); }
});
test('lost receipt, rejection, no effect and unrelated native changes return unknown without replay', async () => {
  for (const mode of ['loss', 'rejected', 'no-effect', 'other']) { const f = fixture(); if (mode === 'loss') f.state.loseReply = true;
    f.state.hook = (_path, init) => { if (init?.method === 'PATCH') { if (mode === 'rejected') return new Response(null, { status: 403 }); if (mode === 'no-effect') return Response.json(f.rule); if (mode === 'other') f.rule.required_approvals++; } return undefined; };
    await assert.rejects(change(f), fail('WRITE_OUTCOME_UNKNOWN')); assert.equal(writes(f).length, 1);
  }
});
test('permission/session/head changes after mutation return unknown, no rollback', async () => {
  for (const mode of ['permission', 'actor', 'head']) { const f = fixture(); f.state.hook = (_path, init) => { if (init?.method === 'PATCH') { if (mode === 'permission') f.repo.permissions.admin = false; if (mode === 'actor') f.identity.user.id = 9; if (mode === 'head') f.state.sha = 'c'.repeat(40); } return undefined; }; await assert.rejects(change(f), fail('WRITE_OUTCOME_UNKNOWN')); assert.equal(writes(f).length, 1); }
});
test('audit contains metadata only, unknown outcome does not leak CODEOWNERS source or auto retry', async () => {
  const f = fixture(), r = await read(f), events: unknown[][] = []; f.state.loseReply = true;
  await assert.rejects(changeCodeownerProtection(f.adapter, 10, body(r.revision), f.access, (...args) => { events.push(args); }), fail('WRITE_OUTCOME_UNKNOWN'));
  assert.deepEqual(events.map(e => e[0]), ['codeowner-protection.started', 'codeowner-protection.uncertain']); assert.ok(!JSON.stringify(events).includes('@reader')); assert.equal(writes(f).length, 1);
});
test('single list and exact getter must agree; rechecked list cannot hide an overlapping rule', async () => {
  const f = fixture(); f.state.hook = path => path.endsWith('/branch_protections/main') ? Response.json({ ...f.rule, required_approvals: 2 }) : undefined; await assert.rejects(read(f), fail('STALE_CODEOWNER_PROTECTION'));
  const g = fixture(); g.state.hook = path => { if (path.includes('/git/blobs/')) g.state.extraRule = true; return undefined; }; await assert.rejects(read(g), fail('STALE_CODEOWNER_PROTECTION')); assert.equal(writes(g).length, 0);
});
test('pre-dispatch source/rule change after supplied revision blocks PATCH', async () => {
  const f = fixture(), r = await read(f); let count = 0;
  f.state.hook = path => { if (path.includes('/git/blobs/') && ++count === 2) f.state.content += '# concurrent edit\n'; return undefined; };
  await assert.rejects(changeCodeownerProtection(f.adapter, 10, body(r.revision), f.access), fail('STALE_CODEOWNER_PROTECTION')); assert.equal(writes(f).length, 0);
});
async function portal(t: { after(fn: () => Promise<unknown>): void }, env: NodeJS.ProcessEnv = {}) {
  const f = fixture(), app = await createApp({ env: { MODE: 'gitea', NODE_ENV: 'test', PORTAL_ORIGIN: origin, GITEA_URL: config.giteaUrl, GITEA_CLIENT_ID: config.clientId, GITEA_CLIENT_SECRET: config.clientSecret, WEB_CODEOWNER_PROTECTION_ENABLED: 'true', WEB_CODEOWNER_PROTECTION_WRITE_ENABLED: 'true', ...env }, fetch: f.fetcher, staticRoot: false }); t.after(() => app.close());
  const cookie = (r: { headers: Record<string, unknown> }) => String(r.headers['set-cookie']).split(';')[0], start = await app.inject('/auth/login'), state = new URL(String(start.headers.location)).searchParams.get('state'), finish = await app.inject({ url: `/auth/callback?code=fake&state=${state}`, headers: { cookie: cookie(start) } }); assert.equal(finish.statusCode, 302);
  const me = await app.inject({ url: '/api/portal/v1/me', headers: { cookie: cookie(finish) } }); return { ...f, app, headers: { cookie: cookie(finish), origin, 'x-csrf-token': me.json().csrfToken } };
}
const endpoint = '/api/portal/v1/repos/10/security/codeowner-protection';
test('HTTP private admin read, strict write/CSRF, duplicate query and extra fields rejected', async t => {
  const f = await portal(t); assert.equal((await f.app.inject(endpoint + '?branch=main')).statusCode, 401);
  const r = await f.app.inject({ url: endpoint + '?branch=main', headers: f.headers }); assert.equal(r.statusCode, 200, r.body); assert.equal(r.headers['cache-control'], 'no-store, private');
  const post = (headers = f.headers, extra = {}, query = '') => f.app.inject({ method: 'POST', url: endpoint + query, headers, payload: { ...body(r.json().revision), ...extra } });
  assert.equal((await post({ ...f.headers, 'x-csrf-token': 'bad' })).statusCode, 403); assert.equal((await post(f.headers, {}, '?force=true')).statusCode, 400); assert.equal((await post(f.headers, { requireSignedCommits: true })).statusCode, 400); assert.equal((await post()).statusCode, 200);
  const basic = await f.app.inject({ url: '/api/portal/v1/repos/10/security/protections', headers: f.headers }); assert.equal(basic.statusCode, 200); assert.equal(basic.json().items[0].advanced, true);
  const overwrite = await f.app.inject({ method: 'PUT', url: '/api/portal/v1/repos/10/security/protection', headers: f.headers, payload: { branch: 'main', contexts: ['ci/test'], approvals: 1, expected: basic.json().items[0].revision } }); assert.equal(overwrite.statusCode, 409); assert.equal(writes(f).length, 1);
  assert.equal((await f.app.inject({ url: endpoint + '?branch=main&branch=other', headers: f.headers })).statusCode, 400);
});
test('HTTP read/write flags and maintenance are independent and block native writes', async t => {
  for (const env of [{ WEB_CODEOWNER_PROTECTION_WRITE_ENABLED: 'false' }, { MAINTENANCE_MODE: 'true' }]) { const f = await portal(t, env); assert.equal((await f.app.inject({ method: 'POST', url: endpoint, headers: f.headers, payload: body('f'.repeat(64)) })).statusCode, 503); assert.equal(writes(f).length, 0); }
  const f = await portal(t, { WEB_CODEOWNER_PROTECTION_ENABLED: 'false', WEB_CODEOWNER_PROTECTION_WRITE_ENABLED: 'false' }); assert.equal((await f.app.inject({ url: endpoint + '?branch=main', headers: f.headers })).statusCode, 503);
});
test('logout during source read discards private body; after PATCH returns unknown once', async t => {
  for (const late of [false, true]) { const f = await portal(t), r = await read(f); let done = false;
    f.state.hook = async (path, init) => { if (!done && (late ? init?.method === 'PATCH' : path.includes('/git/blobs/'))) { done = true; await f.app.inject({ method: 'POST', url: '/auth/logout', headers: f.headers }); } return undefined; };
    const result = await f.app.inject(late ? { method: 'POST', url: endpoint, headers: f.headers, payload: body(r.revision) } : { url: endpoint + '?branch=main', headers: f.headers }); assert.equal(result.statusCode, late ? 503 : 401); assert.equal(writes(f).length, late ? 1 : 0);
  }
});
