import test from 'node:test';
import assert from 'node:assert/strict';
import { GiteaAdapter } from './gitea';
import { markNotificationRead } from './notification-write';
import type { Identity } from './domain';

function fixture() {
  const actor: Identity = { user: { id: 2, login: 'bob', name: 'Bob' }, accessToken: 'fixture-notification-write', oauthScopes: ['write:user', 'write:repository', 'write:issue', 'read:organization', 'write:notification'] };
  const repo: any = { id: 10, ownerId: 1, owner: 'alice', name: 'project', visibility: 'private', issuesEnabled: true, pullsEnabled: true, permissions: { read: true } };
  const row: any = { id: 7, unread: true, updated_at: '2026-11-10T00:00:00Z', subject: { type: 'Issue', url: 'http://localhost/api/v1/repos/alice/project/issues/1' }, repository: { id: 10, owner: { id: 1, login: 'alice' }, name: 'project', private: true } };
  const expected: any = { id: 7, repoId: 10, kind: 'issue', number: 1, title: 'Current title', state: 'open', unread: true, updatedAt: row.updated_at };
  const calls: Array<{ path: string; method: string }> = []; let denied = false, uncertain = false, hook: ((p: string, m: string) => void) | undefined;
  const adapter = new GiteaAdapter({ giteaUrl: 'http://localhost', clientId: '', clientSecret: '', portalOrigin: 'http://localhost:4180' }, async (url, init) => {
    const u = new URL(String(url)), method = init?.method || 'GET'; calls.push({ path: u.pathname + u.search, method }); hook?.(u.pathname, method);
    if (denied) return new Response(null, { status: 404 });
    if (u.pathname === '/api/v1/notifications/threads/7') { if (method === 'PATCH') { assert.equal(u.search, '?to-status=read'); row.unread = false; if (uncertain) throw Error('lost response'); return new Response(null, { status: 205 }); } return Response.json(row); }
    if (u.pathname === '/api/v1/repos/alice/project/issues/1') return Response.json({ number: 1, title: 'Current title', state: 'open', ...(row.subject.type === 'Pull' ? { pull_request: { merged: false } } : {}) });
    throw Error('Unexpected native request');
  });
  const run = (value: any = { expected, confirm: true }) => markNotificationRead(adapter, async () => actor, async () => { if (!repo.permissions.read) throw Error('revoked'); return { identity: actor, repo }; }, 7, value);
  return { run, adapter, actor, row, repo, expected, calls, deny: () => { denied = true; }, uncertain: () => { uncertain = true; }, hook: (h: typeof hook) => { hook = h; } };
}
test('single notification read state uses current recipient/subject and exactly one native PATCH', async () => { const f = fixture(); assert.equal((await f.run()).unread, false); assert.equal(f.calls.filter(c => c.method === 'PATCH').length, 1); });
test('read-only grants and broad grants do not obtain notification writes', async () => { for (const scopes of [['write:user', 'write:repository', 'write:issue', 'read:organization', 'read:notification'], ['all']]) { const f = fixture(); f.actor.oauthScopes = scopes; await assert.rejects(f.run(), (e: any) => e.code === 'NOTIFICATION_REAUTH_REQUIRED'); assert.equal(f.calls.length, 0); } });
test('foreign/missing thread and revoked repository never dispatch a write', async () => { const f = fixture(); f.deny(); await assert.rejects(f.run()); assert.equal(f.calls.filter(c => c.method === 'PATCH').length, 0); const g = fixture(); g.repo.permissions.read = false; await assert.rejects(g.run()); assert.equal(g.calls.filter(c => c.method === 'PATCH').length, 0); });
test('invalid confirmation, stale timestamps, changed recipients/subjects and hostile URLs fail closed', async () => {
  for (const change of [(f: ReturnType<typeof fixture>) => { f.expected.updatedAt = '2020-01-01T00:00:00Z'; }, (f: ReturnType<typeof fixture>) => { f.row.repository.owner.id = 9; }, (f: ReturnType<typeof fixture>) => { f.row.subject.url = 'https://attacker.invalid/private'; }, (f: ReturnType<typeof fixture>) => { f.expected.id = 99; }]) { const f = fixture(); change(f); await assert.rejects(f.run()); assert.equal(f.calls.filter(c => c.method === 'PATCH').length, 0); }
  const f = fixture(); await assert.rejects(f.run({ expected: f.expected, confirm: false })); assert.equal(f.calls.length, 0);
});
test('dispatch failure and a subsequent unread event are uncertain and not retried', async () => { const f = fixture(); f.uncertain(); await assert.rejects(f.run(), (e: any) => e.code === 'NOTIFICATION_WRITE_UNCERTAIN'); assert.equal(f.calls.filter(c => c.method === 'PATCH').length, 1); const g = fixture(); let patched = false; g.hook((_p, m) => { if (m === 'PATCH') patched = true; else if (patched) { g.row.unread = true; g.row.updated_at = '2026-11-10T01:00:00Z'; } }); await assert.rejects(g.run(), (e: any) => e.code === 'NOTIFICATION_WRITE_UNCERTAIN'); assert.equal(g.calls.filter(c => c.method === 'PATCH').length, 1); });
test('native read-state timestamp advancement is accepted without pretending to be timestamp CAS', async () => { const f = fixture(); f.hook((_p, m) => { if (m === 'PATCH') f.row.updated_at = '2026-11-10T01:00:00Z'; }); assert.equal((await f.run()).unread, false); });

test('same actor token replacement before dispatch rejects without a native write', async () => {
  const f = fixture(); f.hook((_p, m) => { if (m === 'GET') f.actor.accessToken = 'fixture-replaced-token'; });
  await assert.rejects(f.run(), (e: any) => e.status === 401); assert.equal(f.calls.filter(c => c.method === 'PATCH').length, 0);
});

test('changing between otherwise supported grant profiles before dispatch rejects', async () => {
  const f = fixture(); f.hook((_p, m) => { if (m === 'GET') f.actor.oauthScopes = f.actor.oauthScopes!.map(s => s === 'read:organization' ? 'write:organization' : s); });
  await assert.rejects(f.run(), (e: any) => e.status === 401); assert.equal(f.calls.filter(c => c.method === 'PATCH').length, 0);
});

test('closed or unknown current Issue unit rejects before any write', async () => {
  for (const enabled of [false, undefined]) { const f = fixture(); f.repo.issuesEnabled = enabled;
    await assert.rejects(f.run(), (e: any) => e.status === (enabled === false ? 422 : 502)); assert.equal(f.calls.filter(c => c.method === 'PATCH').length, 0);
  }
});

test('Issue unit closed during current subject read is rejected at final repository authorization', async () => {
  const f = fixture(); f.hook(p => { if (p.includes('/issues/')) f.repo.issuesEnabled = false; });
  await assert.rejects(f.run(), (e: any) => e.status === 422); assert.equal(f.calls.filter(c => c.method === 'PATCH').length, 0);
});

test('Pull notifications enforce the PR unit rather than the Issue alias unit', async () => {
  const f = fixture(); f.row.subject.type = 'Pull'; f.row.subject.url = 'http://localhost/api/v1/repos/alice/project/pulls/1'; f.repo.pullsEnabled = false;
  await assert.rejects(f.run(), (e: any) => e.status === 422); assert.equal(f.calls.filter(c => c.method === 'PATCH').length, 0);
});

test('token replacement after dispatch yields uncertainty and never repeats the PATCH', async () => {
  const f = fixture(); f.hook((_p, m) => { if (m === 'PATCH') f.actor.accessToken = 'fixture-after-dispatch'; });
  await assert.rejects(f.run(), (e: any) => e.code === 'NOTIFICATION_WRITE_UNCERTAIN'); assert.equal(f.calls.filter(c => c.method === 'PATCH').length, 1);
});

test('unit closure after dispatch yields uncertainty and never repeats the PATCH', async () => {
  const f = fixture(); f.hook((_p, m) => { if (m === 'PATCH') f.repo.issuesEnabled = false; });
  await assert.rejects(f.run(), (e: any) => e.code === 'NOTIFICATION_WRITE_UNCERTAIN'); assert.equal(f.calls.filter(c => c.method === 'PATCH').length, 1);
});

test('archive alone still permits marking the current recipient notification read', async () => {
  const f = fixture(); f.repo.archived = true; assert.equal((await f.run()).unread, false); assert.equal(f.calls.filter(c => c.method === 'PATCH').length, 1);
});

test('each repository authorization binds token and grant even when current actor stays unchanged', async () => {
  for (const position of [1, 2]) for (const kind of ['token', 'grant']) { const f = fixture(); let accesses = 0;
    await assert.rejects(markNotificationRead(f.adapter, async () => f.actor, async () => {
      const identity = structuredClone(f.actor); if (++accesses === position) { if (kind === 'token') identity.accessToken = 'fixture-other-credential'; else identity.oauthScopes = identity.oauthScopes!.map(s => s === 'read:organization' ? 'write:organization' : s); }
      return { identity, repo: f.repo };
    }, 7, { expected: f.expected, confirm: true }), (e: any) => e.status === 401);
    assert.equal(f.calls.filter(c => c.method === 'PATCH').length, 0);
  }
});

test('scope ordering is not a grant change and enabled PRs do not depend on the Issue unit', async () => {
  const f = fixture(); f.hook(() => { f.actor.oauthScopes = [...f.actor.oauthScopes!].reverse(); }); assert.equal((await f.run()).unread, false);
  const g = fixture(); g.row.subject.type = 'Pull'; g.row.subject.url = 'http://localhost/api/v1/repos/alice/project/pulls/1'; g.expected.kind = 'pull'; g.repo.issuesEnabled = false;
  assert.equal((await g.run()).unread, false);
});
