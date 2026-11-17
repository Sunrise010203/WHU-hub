import test from 'node:test';
import assert from 'node:assert/strict';
import { GiteaAdapter, OAUTH_SCOPE_STRING } from './gitea';
import { PortalError, type Identity } from './domain';
import type { Repository } from '../shared/contracts';
import { createApp } from './app';
import { forkConflictConfig, readForkConflict, planForkConflict, writeForkConflict, type ForkConflictRuntime } from './fork-conflict-resolution';

const u = 'a'.repeat(40), f = 'b'.repeat(40), child = 'c'.repeat(40), tree = 'd'.repeat(40);
const selection = { upstreamBranch: 'main', upstream: u, forkBranch: 'topic/设计', fork: f };
const choices = [{ path: 'a.txt', action: 'content', mode: '100644', contentBase64: Buffer.from('SYNTHETIC-EXPLICIT-PRIVATE-TEXT').toString('base64') }];
const fail = (code: string) => (e: unknown) => e instanceof PortalError && e.code === code;
function fixture(sameRepository = false) {
  const identity: Identity = { user: { id: 2, login: 'contributor', name: 'Contributor' }, accessToken: 'synthetic-oauth', oauthScopes: ['write:user', 'write:repository', 'write:issue', 'read:organization'] };
  const repo = (id: number): Repository => ({ id, owner: id === 10 ? 'owner' : 'contributor', ownerId: id === 10 ? 1 : 2, ownerType: 'individual', name: id === 10 ? 'upstream' : 'fork', description: '', visibility: 'private', language: '', updatedAt: '', createdAt: '2026-11-17T00:00:00Z', stars: 0, defaultBranch: 'main', htmlUrl: '', topics: [], fork: id === 20, parentId: id === 20 ? 10 : undefined, archived: false, empty: false, permissions: { read: true, write: id === 20, admin: false } });
  const repos = new Map([[10, repo(10)], [20, repo(20)]]), heads = new Map([[10, u], [20, f]]), commands: string[][] = [], requests: string[] = [], events: Array<{ event: string; actor: number; detail: string }> = [];
  if (sameRepository) repos.get(10)!.permissions.write = true;
  const sourceId = sameRepository ? 10 : 20;
  const state = { tree, push: 'accepted', resolveCount: 0, afterResolve: undefined as (() => void) | undefined, afterPush: undefined as (() => void) | undefined, auditFailure: '', commitMismatch: false };
  const packet = (s: string) => (Buffer.byteLength(s) + 4).toString(16).padStart(4, '0') + s;
  const adapter = new GiteaAdapter({ giteaUrl: 'http://127.0.0.1:3980', portalOrigin: 'http://127.0.0.1:4180', clientId: 'synthetic', clientSecret: 'synthetic' }, async (url, init) => {
    assert.ok(!init?.method || init.method === 'GET'); const p = new URL(String(url)).pathname; requests.push(p);
    if (p.endsWith('/info/refs')) return new Response(packet('version 2\n') + packet('fetch=shallow filter\n') + '0000');
    if (p === '/api/v1/user') return Response.json({ ...identity.user, email: 'synthetic@example.invalid' });
    const r = [...repos.values()].find(r => p.startsWith(`/api/v1/repos/${r.owner}/${r.name}/`)); assert.ok(r, p);
    if (p.includes('/branches/')) { const name = decodeURIComponent(p.split('/branches/')[1]); return Response.json({ name, commit: { id: heads.get(name === selection.upstreamBranch ? 10 : 20) } }); }
    if (p.includes('/git/commits/')) return Response.json({ sha: state.commitMismatch ? f : child, commit: { tree: { sha: state.tree } }, parents: [{ sha: f }, { sha: u }] });
    throw Error('Unexpected native path: ' + p);
  });
  const access = async (id: number) => { const r = repos.get(id); if (!r || !r.permissions.read) throw new PortalError(404, 'NOT_FOUND', 'missing'); return { identity, repo: r }; };
  let fetched = '';
  const engine: ForkConflictRuntime = {
    withGit: async (_options, run) => run({ directory: 'unused-fixture', run: async args => {
      commands.push(args); let out = '';
      if (args[0] === 'fetch') fetched = args.at(-1) === 'refs/heads/' + selection.upstreamBranch ? u : f;
      else if (args[0] === 'rev-parse') out = args[1] === 'FETCH_HEAD' ? fetched : state.tree;
      else if (args.includes('commit-tree')) out = child;
      else if (args[0] === 'rev-list') out = `${child} ${f} ${u}`;
      else if (args[0] === 'push') {
        const ref = 'refs/heads/' + selection.forkBranch;
        if (state.push === 'stale') return { code: 1, out: Buffer.from(`!\t${child}:${ref}\t[rejected] (stale info)\n`), err: Buffer.alloc(0) };
        if (state.push === 'rejected') return { code: 1, out: Buffer.from(`!\t${child}:${ref}\t[remote rejected] (protected)\n`), err: Buffer.alloc(0) };
        heads.set(20, child); state.afterPush?.(); if (state.push === 'lost') throw Error('synthetic response loss'); out = ` \t${child}:${ref}\tsynthetic fast-forward\n`;
      } else throw Error('Unexpected Git command: ' + args.join(' '));
      return { code: 0, out: Buffer.from(out), err: Buffer.alloc(0) };
    } }),
    inspect: async () => ({ conflicts: [{ path: 'a.txt', fork: { mode: '100644', sha: f, contentBase64: Buffer.from('SYNTHETIC-OLD-FORK').toString('base64') }, upstream: { mode: '100644', sha: u, contentBase64: Buffer.from('SYNTHETIC-OLD-UPSTREAM').toString('base64') } }] }),
    resolve: async () => { state.resolveCount++; state.afterResolve?.(); return { treeSha: state.tree }; }
  };
  const config = { executable: 'git' }, audit = (event: string, _id: number, actor: number, _sha: string, detail: string) => { if (state.auditFailure === event) throw Error('synthetic audit failure'); events.push({ event, actor, detail }); };
  const plan = (extra = {}) => planForkConflict(adapter, 10, sourceId, { ...selection, resolutions: choices, ...extra }, access, config, engine);
  const read = () => readForkConflict(adapter, 10, sourceId, selection, access, config, engine);
  const write = (expectedRevision: string, extra = {}) => writeForkConflict(adapter, 10, sourceId, { ...selection, resolutions: choices, expectedRevision, confirm: true, nonAtomic: true, confirmHistoryRetained: true, confirmPullPublication: true, ...extra }, access, config, audit, engine);
  return { identity, repos, heads, state, commands, requests, events, adapter, access, engine, plan, read, write };
}

test('conflict resolution is independently opt-in with strict flag and absolute runtime path', () => {
  assert.equal(forkConflictConfig({}).enabled, false); assert.equal(forkConflictConfig({ WEB_FORK_SYNC_WRITE_ENABLED: 'true' }).enabled, false); assert.equal(forkConflictConfig({ WEB_FORK_CONFLICT_RESOLUTION_ENABLED: 'true' }).enabled, true);
  for (const value of ['1', '', 'yes']) assert.throws(() => forkConflictConfig({ WEB_FORK_CONFLICT_RESOLUTION_ENABLED: value }));
  assert.throws(() => forkConflictConfig({ WEB_FORK_SYNC_GIT_PATH: 'relative/git' }));
});
test('conflict read only reveals authorized stage bytes, not a publishable marker tree or an accepted write revision', async () => {
  const t = fixture(), read = await t.read(); assert.equal(read.state, 'conflict'); assert.equal(read.treeSha, undefined); assert.equal(read.conflicts.length, 1);
  await assert.rejects(t.write(read.revision), fail('FORK_CONFLICT_CHANGED')); assert.equal(t.events.length, 0); assert.ok(!t.commands.some(c => c[0] === 'push'));
});
test('conflict candidate binds complete explicit intent even if a different intent would yield the same tree', async () => {
  const t = fixture(), plan = await t.plan(); assert.equal(plan.operation, 'conflict-resolution'); assert.equal(plan.treeSha, tree); assert.match(plan.resolutionHash, /^[a-f0-9]{64}$/);
  const other = await t.plan({ resolutions: [{ path: 'a.txt', action: 'fork' }] }); assert.notEqual(other.revision, plan.revision);
  await assert.rejects(t.write(plan.revision, { resolutions: [{ path: 'a.txt', action: 'fork' }] }), fail('FORK_CONFLICT_CHANGED')); assert.equal(t.events.length, 0);
});
test('conflict POST validation rejects missing confirmations, extra keys, invalid choices, SHA and revision before repository reads', async () => {
  const t = fixture();
  for (const extra of [{ confirm: false }, { nonAtomic: false }, { confirmHistoryRetained: false }, { confirmPullPublication: false }, { expectedRevision: 'bad' }, { force: true }, { fork: '--help' }, { resolutions: [] }, { resolutions: [{ ...choices[0], actorId: 99 }] }]) await assert.rejects(t.write('e'.repeat(64), extra), e => e instanceof PortalError && e.status === 400);
  assert.equal(t.requests.length, 0); assert.equal(t.commands.length, 0);
});
test('conflict publish uses one old-head lease, normal ordered parents and content-free conflict audit', async () => {
  const t = fixture(), result = await t.write((await t.plan()).revision);
  assert.equal(result.method, 'conflict-resolution'); assert.equal(result.commitSha, child); assert.equal(t.heads.get(10), u); assert.equal(t.heads.get(20), child);
  const pushes = t.commands.filter(c => c[0] === 'push'); assert.equal(pushes.length, 1); assert.ok(pushes[0].includes(`--force-with-lease=refs/heads/${selection.forkBranch}:${f}`));
  assert.deepEqual(t.events.map(e => e.event), ['fork.conflict.started', 'fork.conflict.completed']);
  for (const event of t.events) { const detail = JSON.parse(event.detail); assert.equal(detail.method, 'conflict-resolution'); assert.match(detail.resolutionHash, /^[a-f0-9]{64}$/); assert.ok(!event.detail.includes('SYNTHETIC-EXPLICIT-PRIVATE-TEXT')); assert.ok(!event.detail.includes(choices[0].contentBase64)); assert.ok(!event.detail.includes('topic/设计')); }
});
test('a same-repository non-owner writer can resolve only a distinct source branch without changing the selected base', async () => {
  const t = fixture(true), candidate = await t.plan(), result = await t.write(candidate.revision);
  assert.equal(result.upstreamRepoId, 10); assert.equal(result.forkRepoId, 10); assert.notEqual(t.identity.user.id, t.repos.get(10)!.ownerId); assert.equal(t.heads.get(10), u); assert.equal(t.heads.get(20), child);
  const pushed = t.commands.filter(c => c[0] === 'push'); assert.equal(pushed.length, 1); assert.equal(pushed[0].at(-1), `${child}:refs/heads/${selection.forkBranch}`);
  for (const branch of [selection.upstreamBranch, selection.upstreamBranch.toUpperCase()]) { const x = fixture(true); await assert.rejects(x.plan({ forkBranch: branch }), e => e instanceof PortalError && e.status === 400); assert.equal(x.commands.length, 0); }
  const denied = fixture(true); denied.repos.get(10)!.permissions.write = false; await assert.rejects(denied.read(), fail('INSUFFICIENT_PERMISSION')); assert.equal(denied.commands.length, 0);
});
test('candidate changes in token, exact grant, repo incarnation or generated tree invalidate old intent without pushing', async () => {
  for (const change of ['token', 'grant', 'incarnation', 'tree']) {
    const t = fixture(), plan = await t.plan();
    if (change === 'token') t.identity.accessToken = 'new-token'; if (change === 'grant') t.identity.oauthScopes = ['write:user', 'write:repository', 'write:issue', 'write:organization']; if (change === 'incarnation') t.repos.get(20)!.createdAt = '2026-11-17T01:00:00Z'; if (change === 'tree') t.state.tree = 'e'.repeat(40);
    await assert.rejects(t.write(plan.revision)); assert.ok(!t.commands.some(c => c[0] === 'push')); assert.equal(t.events.length, 0);
  }
});
test('revocation after resolve discards stage bytes and candidate; non-owned or unproven Fork writes are refused', async () => {
  const t = fixture(); t.state.afterResolve = () => { t.repos.get(10)!.permissions.read = false; };
  await assert.rejects(t.plan(), fail('NOT_FOUND')); assert.ok(!t.commands.some(c => c[0] === 'push'));
  for (const mutation of [(r: Repository) => { r.ownerId = 99; }, (r: Repository) => { r.permissions.write = false; }, (r: Repository) => { r.parentId = 99; }]) { const x = fixture(); mutation(x.repos.get(20)!); await assert.rejects(x.read()); assert.equal(x.commands.length, 0); }
});

test('indirect conflict resolution binds every ancestor and loses stage bytes or success after ancestor revocation', async () => {
  const setup = () => {
    const t = fixture(), middle = { ...structuredClone(t.repos.get(10)!), id: 30, owner: 'middle', ownerId: 3, name: 'intermediate', fork: true, parentId: 10 };
    t.repos.set(30, middle); t.repos.get(20)!.parentId = 30; return { t, middle };
  };
  const { t } = setup(); assert.equal((await t.read()).conflicts.length, 1);
  const result = await t.write((await t.plan()).revision); assert.equal(result.commitSha, child); assert.equal(t.heads.get(10), u);
  const { t: x, middle } = setup(), original = x.engine.withGit;
  x.engine.withGit = async (options, run) => { const value = await original(options, run); middle.permissions.read = false; return value; };
  await assert.rejects(x.read(), fail('NOT_FOUND'));
  const { t: y, middle: parent } = setup(), plan = await y.plan(); y.state.afterPush = () => { parent.permissions.read = false; };
  await assert.rejects(y.write(plan.revision), fail('FORK_CONFLICT_UNCERTAIN')); assert.equal(y.heads.get(20), child); assert.equal(y.events.at(-1)?.event, 'fork.conflict.uncertain');
});
test('actual-write recomputation rechecks heads after the separate candidate phase and never overwrites concurrent work', async () => {
  const t = fixture(), plan = await t.plan(); let count = 0; t.state.afterResolve = () => { if (++count === 2) t.heads.set(20, 'e'.repeat(40)); };
  await assert.rejects(t.write(plan.revision), fail('FORK_CONFLICT_CHANGED')); assert.ok(!t.commands.some(c => c[0] === 'push'));
});
test('native lease and protection refusals stay definite, single-attempt and do not mutate the Fork', async () => {
  for (const push of ['stale', 'rejected']) { const t = fixture(), plan = await t.plan(); t.state.push = push; await assert.rejects(t.write(plan.revision), fail(push === 'stale' ? 'FORK_CONFLICT_CHANGED' : 'FORK_CONFLICT_REJECTED')); assert.equal(t.commands.filter(c => c[0] === 'push').length, 1); assert.equal(t.heads.get(20), f); assert.equal(t.events.length, 1); }
});
test('response loss, post-push revocation, target downgrade, changed object and audit failure remain unknown without replay', async () => {
  for (const change of ['lost', 'source', 'target', 'object', 'audit']) {
    const t = fixture(), plan = await t.plan(); if (change === 'lost') t.state.push = 'lost'; if (change === 'source') t.state.afterPush = () => { t.repos.get(10)!.permissions.read = false; }; if (change === 'target') t.state.afterPush = () => { t.repos.get(20)!.permissions.write = false; }; if (change === 'object') t.state.commitMismatch = true; if (change === 'audit') t.state.auditFailure = 'fork.conflict.completed';
    await assert.rejects(t.write(plan.revision), fail('FORK_CONFLICT_UNCERTAIN')); assert.equal(t.commands.filter(c => c[0] === 'push').length, 1); assert.equal(t.heads.get(20), child); assert.equal(t.events.at(-1)?.event, 'fork.conflict.uncertain');
  }
});
test('failed started audit never dispatches and post-push identity cannot change the recorded actor', async () => {
  const t = fixture(), plan = await t.plan(); t.state.auditFailure = 'fork.conflict.started'; await assert.rejects(t.write(plan.revision)); assert.ok(!t.commands.some(c => c[0] === 'push'));
  const x = fixture(), candidate = await x.plan(); x.state.afterPush = () => { x.identity.user.id = 99; }; await assert.rejects(x.write(candidate.revision), fail('FORK_CONFLICT_UNCERTAIN')); assert.equal(x.events.at(-1)?.actor, 2);
});
test('read-after-inspect revocation cannot return already decoded conflict bytes', async () => {
  const t = fixture(), original = t.engine.inspect; t.engine.inspect = async (...args) => { const result = await original(...args); t.repos.get(10)!.permissions.read = false; return result; };
  await assert.rejects(t.read(), fail('NOT_FOUND')); assert.equal(t.events.length, 0);
});
test('conflict byte reads must discard content if authority is revoked during quarantine cleanup', async () => {
  const t = fixture(), original = t.engine.withGit;
  t.engine.withGit = async (options, run) => { const result = await original(options, run); t.repos.get(10)!.permissions.read = false; return result; };
  await assert.rejects(t.read(), fail('NOT_FOUND'));
});
test('quarantine cleanup failure after resolution publish remains unknown, while pre-publish cleanup failure cannot push', async () => {
  const t = fixture(), plan = await t.plan(), original = t.engine.withGit; let count = 0;
  t.engine.withGit = async (options, run) => { const result = await original(options, run); if (++count === 2) throw Error('synthetic cleanup failure after publish'); return result; };
  await assert.rejects(t.write(plan.revision), fail('FORK_CONFLICT_UNCERTAIN')); assert.equal(t.commands.filter(c => c[0] === 'push').length, 1);
  const x = fixture(), selected = await x.plan(), withGit = x.engine.withGit; x.engine.withGit = async (options, run) => { await withGit(options, run); throw Error('synthetic pre-publish cleanup failure'); };
  await assert.rejects(x.write(selected.revision)); assert.ok(!x.commands.some(c => c[0] === 'push'));
});

async function portal(t: { after(fn: () => Promise<unknown>): void }, extra: NodeJS.ProcessEnv = {}) {
  const origin = 'http://127.0.0.1:4180', calls: string[] = [];
  const app = await createApp({ env: { MODE: 'gitea', NODE_ENV: 'test', PORTAL_ORIGIN: origin, GITEA_URL: 'http://127.0.0.1:3980', GITEA_CLIENT_ID: 'synthetic', GITEA_CLIENT_SECRET: 'synthetic', ...extra }, staticRoot: false, fetch: async url => {
    const p = new URL(String(url)).pathname; calls.push(p); if (p === '/login/oauth/access_token') return Response.json({ access_token: 'synthetic-oauth', expires_in: 3600, token_type: 'bearer', scope: OAUTH_SCOPE_STRING }); if (p === '/api/v1/user') return Response.json({ id: 2, login: 'contributor', full_name: 'Contributor' }); throw Error('Unexpected HTTP transport: ' + p);
  } }); t.after(() => app.close());
  const cookie = (r: { headers: Record<string, unknown> }) => String(r.headers['set-cookie']).split(';')[0], login = await app.inject('/auth/login'), state = new URL(String(login.headers.location)).searchParams.get('state');
  const logged = await app.inject({ url: '/auth/callback?code=synthetic&state=' + state, headers: { cookie: cookie(login) } }); assert.equal(logged.statusCode, 302);
  const me = await app.inject({ url: '/api/portal/v1/me', headers: { cookie: cookie(logged) } });
  return { app, calls, headers: { cookie: cookie(logged), origin, 'x-csrf-token': me.json().csrfToken } };
}
const root = '/api/portal/v1/repos/10/forks/20', query = new URLSearchParams(selection), payload = { ...selection, resolutions: choices, expectedRevision: 'e'.repeat(64), confirm: true, nonAtomic: true, confirmHistoryRetained: true, confirmPullPublication: true };
test('conflict routes default-off even if sync is on; all three paths fail without native repository access', async t => {
  const p = await portal(t, { WEB_FORK_SYNC_WRITE_ENABLED: 'true' });
  for (const request of [{ url: root + '/conflicts?' + query }, { url: root + '/conflict-plan', method: 'POST' as const, payload: { ...selection, resolutions: choices } }, { url: root + '/conflict-resolution', method: 'POST' as const, payload }]) { const r = await p.app.inject({ ...request, headers: p.headers }); assert.equal(r.statusCode, 503, r.body); assert.equal(r.json().error.code, 'FORK_CONFLICT_RESOLUTION_DISABLED'); assert.equal(r.headers['cache-control'], 'no-store, private'); }
  assert.ok(!p.calls.some(x => x.includes('/repositories/')));
});
test('conflict routes retain session, CSRF, strict query/body, duplicate query and input ID boundaries', async t => {
  const p = await portal(t, { WEB_FORK_CONFLICT_RESOLUTION_ENABLED: 'true' });
  assert.equal((await p.app.inject(root + '/conflicts?' + query)).statusCode, 401);
  assert.equal((await p.app.inject({ method: 'POST', url: root + '/conflict-resolution', headers: { cookie: p.headers.cookie }, payload })).statusCode, 403);
  for (const request of [{ url: root + '/conflicts?' + query + '&fork=' + f }, { url: root + '/conflicts?' + query, payload: '{}' }, { url: root.replace('/10/', '/01/') + '/conflicts?' + query }, { url: root + '/conflict-plan?force=true', method: 'POST' as const, payload: { ...selection, resolutions: choices } }, { url: root + '/conflict-resolution', method: 'POST' as const, payload: { ...payload, owner: 'admin' } }]) assert.equal((await p.app.inject({ ...request, headers: p.headers })).statusCode, 400);
  assert.ok(!p.calls.some(x => x.includes('/repositories/')));
});
test('conflict routes maintain maintenance and request byte budgets without dispatch', async t => {
  const p = await portal(t, { WEB_FORK_CONFLICT_RESOLUTION_ENABLED: 'true', MAINTENANCE_MODE: 'true' });
  const r = await p.app.inject({ url: root + '/conflict-resolution', method: 'POST', payload, headers: p.headers }); assert.equal(r.statusCode, 503); assert.equal(r.json().error.code, 'MAINTENANCE');
  const x = await portal(t, { WEB_FORK_CONFLICT_RESOLUTION_ENABLED: 'true' }); assert.equal((await x.app.inject({ url: root + '/conflict-resolution', method: 'POST', payload: { ...payload, content: 'x'.repeat(525000) }, headers: x.headers })).statusCode, 413);
});
