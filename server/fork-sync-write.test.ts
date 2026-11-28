import test from 'node:test';
import assert from 'node:assert/strict';
import type { Identity } from './domain';
import { PortalError } from './domain';
import { GiteaAdapter } from './gitea';
import type { Repository } from '../shared/contracts';
import { forkSyncWriteConfig, readForkSyncPlan, writeForkSync, validateForkSyncSelection, validateForkSyncWrite, type ForkSyncRuntime } from './fork-sync-write';
import type { ForkSyncGitPlan } from './fork-sync-git';
import type { ForkAudit } from './forks';
import { createApp } from './app';
import { OAUTH_SCOPE_STRING } from './gitea';

const u = 'a'.repeat(40), f = 'b'.repeat(40), m = 'c'.repeat(40), tree = 'd'.repeat(40), revision = 'e'.repeat(64);
const input = { upstreamBranch: 'main', upstream: u, forkBranch: 'topic/设计', fork: f };
const config = { executable: 'git' };
const fail = (code: string) => (e: unknown) => e instanceof PortalError && e.code === code;
test('sync must explicitly confirm existing native PR publication, not just Fork history retention', () => {
  assert.throws(() => validateForkSyncWrite({ ...input, expectedRevision: revision, confirm: true, nonAtomic: true, confirmHistoryRetained: true }), fail('INVALID_FORK_SYNC_WRITE'));
});
test('ordinary sync retains its direct-Fork restriction when source and upstream repository IDs match', async () => {
  const t = fixture(); await assert.rejects(readForkSyncPlan(t.adapter, 10, 10, input, t.access, config, t.runtime), fail('INVALID_FORK_SYNC_WRITE')); assert.equal(t.commands.length, 0);
});
function fixture() {
  const identity: Identity = { user: { id: 2, login: 'contributor', name: 'Contributor' }, accessToken: 'synthetic-oauth', oauthScopes: ['write:user', 'write:repository', 'write:issue', 'read:organization'] };
  const repo = (id: number): Repository => ({ id, owner: id === 10 ? 'owner' : 'contributor', ownerId: id === 10 ? 1 : 2, ownerType: 'individual', name: id === 10 ? 'upstream' : 'fork', description: '', visibility: 'private', language: '', updatedAt: '', createdAt: '2026-11-17T00:00:00Z', stars: 0, defaultBranch: 'main', htmlUrl: '', topics: [], fork: id === 20, parentId: id === 20 ? 10 : undefined, archived: false, empty: false, permissions: { read: true, write: id === 20, admin: false } });
  const repos = new Map([[10, repo(10)], [20, repo(20)]]), heads = new Map([[10, u], [20, f]]);
  const commands: string[][] = [], events: Array<{ event: string; actor: number; detail: string }> = [], requests: string[] = [];
  const state = { plan: { state: 'merge', treeSha: tree } as ForkSyncGitPlan, push: 'accepted', afterPrepare: undefined as (() => void) | undefined, afterPush: undefined as (() => void) | undefined, auditFailure: '', commitMismatch: false, fetchMismatch: false };
  const packet = (s: string) => (Buffer.byteLength(s) + 4).toString(16).padStart(4, '0') + s;
  const adapter = new GiteaAdapter({ giteaUrl: 'http://127.0.0.1:3980', portalOrigin: 'http://127.0.0.1:4180', clientId: 'synthetic', clientSecret: 'synthetic' }, async (url, init) => {
    assert.equal(new Headers(init?.headers).get('Authorization'), 'Bearer ' + identity.accessToken); assert.ok(!init?.method || init.method === 'GET');
    const path = new URL(String(url)).pathname; requests.push(path);
    if (path.endsWith('/info/refs')) return new Response(packet('version 2\n') + packet('fetch=shallow filter\n') + '0000');
    if (path === '/api/v1/user') return Response.json({ ...identity.user, email: 'synthetic@example.invalid' });
    const r = [...repos.values()].find(r => path.startsWith(`/api/v1/repos/${r.owner}/${r.name}/`)); assert.ok(r, path);
    if (path.includes('/branches/')) return Response.json({ name: r.id === 10 ? input.upstreamBranch : input.forkBranch, commit: { id: heads.get(r.id) } });
    if (path.includes('/git/commits/')) return Response.json({ sha: state.commitMismatch ? f : heads.get(20), commit: { tree: { sha: tree } }, parents: [{ sha: f }, { sha: u }] });
    throw Error('Unexpected native call: ' + path);
  });
  const access = async (id: number) => { const r = repos.get(id); if (!r || !r.permissions.read) throw new PortalError(404, 'NOT_FOUND', 'missing'); return { identity, repo: r }; };
  let fetched = '';
  const runtime: ForkSyncRuntime = {
    withGit: async (_options, run) => run({ directory: 'unused-fixture', run: async args => {
      commands.push(args); let out = ''; const command = args[0];
      if (command === 'fetch') fetched = args.some(arg => arg.includes('/owner/')) ? u : f;
      else if (command === 'rev-parse') out = args[1] === 'FETCH_HEAD' ? state.fetchMismatch ? m : fetched : tree;
      else if (command === '-c' && args.includes('commit-tree')) out = m;
      else if (command === 'rev-list') out = `${m} ${f} ${u}`;
      else if (command === 'push') {
        const commit = args.at(-1)!.split(':')[0], ref = 'refs/heads/' + input.forkBranch;
        if (state.push === 'stale') return { code: 1, out: Buffer.from(`!\t${commit}:${ref}\t[rejected] (stale info)\n`), err: Buffer.alloc(0) };
        if (state.push === 'rejected') return { code: 1, out: Buffer.from(`!\t${commit}:${ref}\t[remote rejected] (protected)\n`), err: Buffer.alloc(0) };
        heads.set(20, commit); state.afterPush?.();
        if (state.push === 'lost') throw new Error('synthetic response loss');
        out = ` \t${commit}:${ref}\tsynthetic fast-forward\n`;
      } else throw Error('Unexpected Git command: ' + args.join(' '));
      return { code: 0, out: Buffer.from(out + (out ? '\n' : '')), err: Buffer.alloc(0) };
    } }),
    prepare: async () => { state.afterPrepare?.(); return state.plan; }
  };
  const audit: ForkAudit = (event, _repo, actor, _sha, detail) => { if (event === state.auditFailure) throw new Error('synthetic audit failure'); events.push({ event, actor, detail }); };
  const plan = () => readForkSyncPlan(adapter, 10, 20, input, access, config, runtime);
  const write = (expectedRevision: string, extra = {}) => writeForkSync(adapter, 10, 20, { ...input, expectedRevision, confirm: true, nonAtomic: true, confirmHistoryRetained: true, confirmPullPublication: true, ...extra }, access, config, audit, runtime);
  return { identity, repos, heads, state, commands, events, requests, plan, write, adapter, access, runtime };
}

test('sync config is independently opt-in and rejects malformed flags/runtime paths', () => {
  assert.equal(forkSyncWriteConfig({}).enabled, false);
  assert.equal(forkSyncWriteConfig({ WEB_FORKS_ENABLED: 'true', WEB_WRITE_ENABLED: 'true' }).enabled, false);
  assert.equal(forkSyncWriteConfig({ WEB_FORK_SYNC_WRITE_ENABLED: 'true' }).enabled, true);
  for (const v of ['1', 'yes', '', 'TRUE']) assert.throws(() => forkSyncWriteConfig({ WEB_FORK_SYNC_WRITE_ENABLED: v }));
  for (const path of ['git.exe', 'https://evil.invalid/git', 'C:\\git.exe\n']) assert.throws(() => forkSyncWriteConfig({ WEB_FORK_SYNC_GIT_PATH: path }));
});

test('sync input requires exact fixed branch/SHA selection and explicit persistent-transfer confirmation', () => {
  assert.deepEqual(validateForkSyncSelection(input), input);
  for (const raw of [null, [], {}, { ...input, upstream: 'HEAD~1' }, { ...input, upstream: u.toUpperCase() }, { ...input, fork: '0'.repeat(40) }, { ...input, forkBranch: 'refs/heads/topic' }, { ...input, url: 'https://evil.invalid' }]) assert.throws(() => validateForkSyncSelection(raw), fail('INVALID_FORK_SYNC_WRITE'));
  const valid = { ...input, expectedRevision: revision, confirm: true, nonAtomic: true, confirmHistoryRetained: true, confirmPullPublication: true };
  assert.deepEqual(validateForkSyncWrite(valid), valid);
  for (const key of Object.keys(valid)) { const raw = { ...valid } as Record<string, unknown>; delete raw[key]; assert.throws(() => validateForkSyncWrite(raw), fail('INVALID_FORK_SYNC_WRITE')); }
  for (const extra of [{ confirm: false }, { nonAtomic: false }, { confirmHistoryRetained: false }, { confirmPullPublication: false }, { author: 'owner' }, { content: 'secret' }, { expectedRevision: f }]) assert.throws(() => validateForkSyncWrite({ ...valid, ...extra }), fail('INVALID_FORK_SYNC_WRITE'));
});

test('sync plan is read-only, binds current authority and never uses compare or returns a token', async () => {
  const t = fixture(), result = await t.plan(); assert.equal(result.state, 'merge'); assert.equal(result.mergePolicy, 'builtin-text-no-renames-ignore-attributes'); assert.match(result.revision, /^[a-f0-9]{64}$/);
  assert.ok(!JSON.stringify(result).includes(t.identity.accessToken!)); assert.ok(t.commands.every(args => args[0] !== 'push')); assert.ok(t.requests.every(path => !/compare|pulls|forks|mirror/.test(path)));
  const previous = result.revision; t.identity.accessToken = 'rotated-synthetic'; assert.notEqual((await t.plan()).revision, previous);
});

test('sync fetches complete selected parent histories rather than silently imposing depth128', async () => {
  const t = fixture(); await t.plan();
  const fetches = t.commands.filter(c => c[0] === 'fetch'); assert.equal(fetches.length, 2);
  assert.ok(fetches.every(c => !c.some(arg => /^--(?:depth|deepen|shallow)/.test(arg))));
  assert.ok(fetches.every(c => c.includes('--filter=blob:limit=65537') && c.includes('--no-recurse-submodules')));
});

for (const method of ['fast-forward', 'merge'] as const) test('sync ' + method + ' pushes only one normal Fork update and validates the resulting native object', async () => {
  const t = fixture(); if (method === 'fast-forward') t.state.plan = { state: 'fast-forward', headSha: u };
  const before = await t.plan(), result = await t.write(before.revision); assert.equal(result.method, method); assert.equal(result.commitSha, method === 'merge' ? m : u); assert.equal(result.previousForkSha, f);
  const pushes = t.commands.filter(args => args[0] === 'push'); assert.equal(pushes.length, 1); assert.ok(pushes[0].includes(`--force-with-lease=refs/heads/${input.forkBranch}:${f}`)); assert.ok(pushes[0].includes('http://127.0.0.1:3980/contributor/fork.git')); assert.equal(t.heads.get(10), u);
  assert.deepEqual(t.events.map(e => e.event), ['fork.sync.started', 'fork.sync.completed']);
  assert.ok(t.events.every(e => !/设计|synthetic-oauth|http:|secret/.test(e.detail)));
});

for (const state of ['identical', 'fork-ahead', 'conflict'] as const) test('sync ' + state + ' does not dispatch a write', async () => {
  const t = fixture(); t.state.plan = state === 'conflict' ? { state } : { state, headSha: f };
  await assert.rejects(t.write((await t.plan()).revision), fail(state === 'conflict' ? 'FORK_SYNC_CONFLICT' : 'FORK_SYNC_NO_CHANGE')); assert.equal(t.commands.filter(args => args[0] === 'push').length, 0);
});

test('changed token, exact grant, repository incarnation and permissions invalidate a saved plan', async () => {
  for (const change of ['token', 'grant', 'incarnation', 'permission']) {
    const t = fixture(), old = (await t.plan()).revision;
    if (change === 'token') t.identity.accessToken = 'rotated';
    if (change === 'grant') t.identity.oauthScopes = [...t.identity.oauthScopes!, 'read:notification'];
    if (change === 'incarnation') t.repos.get(20)!.createdAt = '2026-11-17T00:01:00Z';
    if (change === 'permission') t.repos.get(10)!.permissions.write = true;
    await assert.rejects(t.write(old), fail('FORK_SYNC_CHANGED')); assert.equal(t.commands.filter(args => args[0] === 'push').length, 0);
  }
});

test('sync rejects non-owned, unproven parents, cross-visibility, archived and incomplete identities before Git', async () => {
  for (const change of ['owner', 'organization', 'parent', 'visibility', 'archive', 'createdAt', 'write', 'grant']) {
    const t = fixture(), r = t.repos.get(20)!;
    if (change === 'owner') r.ownerId = 99;
    if (change === 'organization') r.ownerType = 'organization';
    if (change === 'parent') r.parentId = 99;
    if (change === 'visibility') r.visibility = 'campus';
    if (change === 'archive') r.archived = true;
    if (change === 'createdAt') delete r.createdAt;
    if (change === 'write') r.permissions.write = false;
    if (change === 'grant') t.identity.oauthScopes = [...t.identity.oauthScopes!, 'write:admin'];
    await assert.rejects(t.plan()); assert.equal(t.commands.length, 0);
  }
});

function indirect(t: ReturnType<typeof fixture>) {
  const middle = { ...structuredClone(t.repos.get(10)!), id: 30, name: 'intermediate', owner: 'middle', ownerId: 3, fork: true, parentId: 10 };
  t.repos.set(30, middle); t.repos.get(20)!.parentId = 30; return middle;
}

test('sync proves every parent of a personally owned indirect Fork without fetching intermediate repositories', async () => {
  const t = fixture(), middle = indirect(t), before = await t.plan();
  assert.equal(before.state, 'merge'); const result = await t.write(before.revision); assert.equal(result.commitSha, m);
  assert.equal(t.commands.filter(c => c[0] === 'push').length, 1); assert.equal(t.heads.get(10), u);
  assert.ok(t.commands.filter(c => c[0] === 'fetch').every(c => !c.some(a => a.includes('/middle/'))));
  const x = fixture(); indirect(x); x.repos.get(10)!.fork = true; x.repos.get(10)!.parentId = 40;
  assert.equal((await x.plan()).state, 'merge'); // A selected ancestor may itself be a Fork.
  middle.createdAt = '2026-11-17T00:01:00Z'; await assert.rejects(t.write(before.revision));
});

test('indirect sync rejects missing, cyclic, incompatible and excessive parent chains before Git', async () => {
  for (const change of ['missing', 'cycle', 'visibility', 'malformed', 'excessive']) {
    const t = fixture(), middle = indirect(t);
    if (change === 'missing') t.repos.delete(30);
    if (change === 'cycle') middle.parentId = 20;
    if (change === 'visibility') middle.visibility = 'campus';
    if (change === 'malformed') middle.parentId = 0;
    if (change === 'excessive') {
      for (let id = 30; id <= 46; id++) t.repos.set(id, { ...structuredClone(middle), id, name: 'middle' + id, parentId: id === 46 ? 10 : id + 1 });
    }
    await assert.rejects(t.plan()); assert.equal(t.commands.length, 0);
  }
});

test('indirect ancestor authority is bound to saved revision and rechecked through cleanup and after publication', async () => {
  const t = fixture(), middle = indirect(t), before = await t.plan(); middle.createdAt = '2026-11-17T00:01:00Z';
  await assert.rejects(t.write(before.revision), fail('FORK_SYNC_CHANGED')); assert.equal(t.commands.filter(c => c[0] === 'push').length, 0);
  const x = fixture(), intermediate = indirect(x); x.state.afterPrepare = () => { intermediate.permissions.read = false; };
  await assert.rejects(x.plan(), fail('NOT_FOUND')); assert.equal(x.commands.filter(c => c[0] === 'push').length, 0);
  const y = fixture(), parent = indirect(y), plan = await y.plan(); y.state.afterPush = () => { parent.permissions.read = false; };
  await assert.rejects(y.write(plan.revision), fail('FORK_SYNC_UNCERTAIN')); assert.equal(y.heads.get(20), m); assert.equal(y.events.at(-1)?.event, 'fork.sync.uncertain');
  const z = fixture(), ancestor = indirect(z), original = z.runtime.withGit;
  z.runtime.withGit = async (options, run) => { const value = await original(options, run); ancestor.permissions.read = false; return value; };
  await assert.rejects(z.plan(), fail('NOT_FOUND'));
});

test('actual branch/fetch mismatch and authorization lost during computation prevent any push', async () => {
  for (const change of ['head', 'fetch', 'upstreamRead', 'forkWrite', 'token']) {
    const t = fixture(), old = (await t.plan()).revision;
    if (change === 'head') t.heads.set(10, m);
    if (change === 'fetch') t.state.fetchMismatch = true;
    if (change === 'upstreamRead') t.state.afterPrepare = () => { t.repos.get(10)!.permissions.read = false; };
    if (change === 'forkWrite') t.state.afterPrepare = () => { t.repos.get(20)!.permissions.write = false; };
    if (change === 'token') t.state.afterPrepare = () => { t.identity.accessToken = 'mutated'; };
    await assert.rejects(t.write(old)); assert.equal(t.commands.filter(args => args[0] === 'push').length, 0);
  }
});

test('definite native stale lease and branch protection refusal are never retried or forced', async () => {
  for (const outcome of ['stale', 'rejected']) {
    const t = fixture(); t.state.push = outcome; await assert.rejects(t.write((await t.plan()).revision), fail(outcome === 'stale' ? 'FORK_SYNC_CHANGED' : 'FORK_SYNC_REJECTED'));
    assert.equal(t.commands.filter(args => args[0] === 'push').length, 1); assert.equal(t.heads.get(20), f);
  }
});

test('lost response, post-push revocation/head/object mismatch and completion audit failure stay unknown with no retry/rollback', async () => {
  for (const change of ['lost', 'upstreamRead', 'forkWrite', 'head', 'object', 'audit']) {
    const t = fixture(), old = (await t.plan()).revision;
    if (change === 'lost') t.state.push = 'lost';
    if (change === 'upstreamRead') t.state.afterPush = () => { t.repos.get(10)!.permissions.read = false; };
    if (change === 'forkWrite') t.state.afterPush = () => { t.repos.get(20)!.permissions.write = false; };
    if (change === 'head') t.state.afterPush = () => { t.heads.set(10, m); };
    if (change === 'object') t.state.commitMismatch = true;
    if (change === 'audit') t.state.auditFailure = 'fork.sync.completed';
    await assert.rejects(t.write(old), fail('FORK_SYNC_UNCERTAIN')); assert.equal(t.commands.filter(args => args[0] === 'push').length, 1); assert.equal(t.heads.get(20), m); assert.equal(t.events.at(-1)?.event, 'fork.sync.uncertain');
  }
});

test('failed pre-dispatch audit does not push', async () => {
  const t = fixture(); t.state.auditFailure = 'fork.sync.started'; await assert.rejects(t.write((await t.plan()).revision)); assert.equal(t.commands.filter(args => args[0] === 'push').length, 0);
});

test('quarantine cleanup failure after the push cannot downgrade unknown outcome to an ordinary runtime error', async () => {
  const t = fixture(), old = (await t.plan()).revision, original = t.runtime.withGit;
  t.runtime.withGit = async (options, run) => { await original(options, run); throw new Error('synthetic cleanup failure'); };
  await assert.rejects(t.write(old), fail('FORK_SYNC_UNCERTAIN')); assert.equal(t.commands.filter(args => args[0] === 'push').length, 1); assert.equal(t.heads.get(20), m); assert.equal(t.events.at(-1)?.event, 'fork.sync.uncertain');
});

test('post-push session identity mutation remains unknown and cannot reattribute the attempted write audit', async () => {
  const t = fixture(), old = (await t.plan()).revision; t.state.afterPush = () => { t.identity.user.id = 99; };
  await assert.rejects(t.write(old), fail('FORK_SYNC_UNCERTAIN')); assert.equal(t.events.at(-1)?.actor, 2); assert.equal(t.events.at(-1)?.event, 'fork.sync.uncertain');
});

test('sync final authorization is rechecked after quarantine cleanup, including a completed push', async () => {
  const t = fixture(), original = t.runtime.withGit;
  t.runtime.withGit = async (options, run) => { const result = await original(options, run); t.repos.get(10)!.permissions.read = false; return result; };
  await assert.rejects(t.plan(), fail('NOT_FOUND'));
  const x = fixture(), plan = await x.plan(), withGit = x.runtime.withGit;
  x.runtime.withGit = async (options, run) => { const result = await withGit(options, run); x.repos.get(10)!.permissions.read = false; return result; };
  await assert.rejects(x.write(plan.revision), fail('FORK_SYNC_UNCERTAIN')); assert.equal(x.events.at(-1)?.event, 'fork.sync.uncertain'); assert.equal(x.commands.filter(c => c[0] === 'push').length, 1);
});

async function portal(t: { after(fn: () => Promise<unknown>): void }, enabled?: string, demo = false, extra: NodeJS.ProcessEnv = {}) {
  const origin = 'http://127.0.0.1:4180', calls: string[] = [];
  const app = await createApp({ env: { MODE: demo ? 'demo' : 'gitea', NODE_ENV: 'test', PORTAL_ORIGIN: origin, GITEA_URL: 'http://127.0.0.1:3980', GITEA_CLIENT_ID: 'synthetic', GITEA_CLIENT_SECRET: 'synthetic', WEB_FORK_SYNC_WRITE_ENABLED: enabled, ...extra }, staticRoot: false, fetch: async url => {
    const path = new URL(String(url)).pathname; calls.push(path);
    if (path === '/login/oauth/access_token') return Response.json({ access_token: 'synthetic-oauth', expires_in: 3600, token_type: 'bearer', scope: OAUTH_SCOPE_STRING });
    if (path === '/api/v1/user') return Response.json({ id: 2, login: 'contributor', full_name: 'Contributor' });
    throw Error('Unexpected HTTP transport: ' + path);
  } }); t.after(() => app.close());
  const cookie = (r: { headers: Record<string, unknown> }) => String(r.headers['set-cookie']).split(';')[0];
  let logged;
  if (demo) {
    const anon = await app.inject('/api/portal/v1/me'); logged = await app.inject({ method: 'POST', url: '/auth/demo', headers: { cookie: cookie(anon), origin, 'x-csrf-token': anon.json().csrfToken }, payload: { login: 'lin' } });
  } else {
    const start = await app.inject('/auth/login'), state = new URL(String(start.headers.location)).searchParams.get('state'); logged = await app.inject({ url: `/auth/callback?code=synthetic&state=${state}`, headers: { cookie: cookie(start) } }); assert.equal(logged.statusCode, 302);
  }
  const me = await app.inject({ url: '/api/portal/v1/me', headers: { cookie: cookie(logged) } });
  return { app, calls, headers: { cookie: cookie(logged), origin, 'x-csrf-token': me.json().csrfToken } };
}
const planUrl = '/api/portal/v1/repos/10/forks/20/sync-plan?' + new URLSearchParams(input), writeUrl = '/api/portal/v1/repos/10/forks/20/sync';
const body = { ...input, expectedRevision: revision, confirm: true, nonAtomic: true, confirmHistoryRetained: true, confirmPullPublication: true };

test('sync HTTP default-off refuses both endpoints without reading repositories or running Git', async t => {
  const p = await portal(t);
  for (const request of [{ url: planUrl }, { method: 'POST' as const, url: writeUrl, payload: body }]) {
    const r = await p.app.inject({ ...request, headers: p.headers }); assert.equal(r.statusCode, 503, r.body); assert.equal(r.json().error.code, 'FORK_SYNC_WRITE_DISABLED'); assert.equal(r.headers['cache-control'], 'no-store, private');
  }
  assert.ok(p.calls.every(path => !path.includes('/repositories/') && !path.includes('/info/refs')));
});

test('sync HTTP rejects anonymous, CSRF, duplicate query, extra fields/body and malformed IDs before any native repo request', async t => {
  const p = await portal(t, 'true');
  assert.equal((await p.app.inject(planUrl)).statusCode, 401);
  assert.equal((await p.app.inject({ url: writeUrl, method: 'POST', headers: { cookie: p.headers.cookie }, payload: body })).statusCode, 403);
  for (const request of [{ url: planUrl + '&upstream=' + u }, { url: planUrl + '&force=true' }, { url: planUrl, payload: '{}' }, { url: planUrl.replace('/10/', '/01/') }, { url: writeUrl + '?force=true', method: 'POST' as const, payload: body }, { url: writeUrl, method: 'POST' as const, payload: { ...body, url: 'https://evil.invalid' } }]) assert.equal((await p.app.inject({ ...request, headers: p.headers })).statusCode, 400);
  assert.ok(!p.calls.some(path => path.includes('/repositories/')));
});

test('Demo does not fabricate a successful sync plan or write', async t => {
  const p = await portal(t, 'true', true);
  for (const request of [{ url: planUrl }, { method: 'POST' as const, url: writeUrl, payload: body }]) { const r = await p.app.inject({ ...request, headers: p.headers }); assert.equal(r.statusCode, 422, r.body); assert.equal(r.json().error.code, 'UNSUPPORTED_FORK_SYNC_WRITE'); }
});

test('sync HTTP maintenance and body budget refuse dispatch without native repository reads', async t => {
  const p = await portal(t, 'true', false, { MAINTENANCE_MODE: 'true' });
  const denied = await p.app.inject({ method: 'POST', url: writeUrl, headers: p.headers, payload: body }); assert.equal(denied.statusCode, 503); assert.equal(denied.json().error.code, 'MAINTENANCE');
  const large = await portal(t, 'true'); assert.equal((await large.app.inject({ method: 'POST', url: writeUrl, headers: large.headers, payload: { ...body, content: 'x'.repeat(17000) } })).statusCode, 413);
  assert.ok([...p.calls, ...large.calls].every(path => !path.includes('/repositories/')));
});
