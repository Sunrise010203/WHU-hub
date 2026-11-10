import test from 'node:test';
import assert from 'node:assert/strict';
import { GiteaAdapter } from './gitea';
import { markNotificationRead } from './notification-write';
import type { Identity } from './domain';

function fixture() {
  const actor: Identity = { user: { id: 2, login: 'bob', name: 'Bob' }, oauthScopes: ['write:user', 'write:repository', 'write:issue', 'read:organization', 'write:notification'] };
  const repo: any = { id: 10, ownerId: 1, owner: 'alice', name: 'project', visibility: 'private', permissions: { read: true } };
  const row: any = { id: 7, unread: true, updated_at: '2026-11-10T00:00:00Z', subject: { type: 'Issue', url: 'http://localhost/api/v1/repos/alice/project/issues/1' }, repository: { id: 10, owner: { id: 1, login: 'alice' }, name: 'project', private: true } };
  const expected: any = { id: 7, repoId: 10, kind: 'issue', number: 1, title: 'Current title', state: 'open', unread: true, updatedAt: row.updated_at };
  const calls: Array<{ path: string; method: string }> = []; let denied = false, uncertain = false, hook: ((p: string, m: string) => void) | undefined;
  const adapter = new GiteaAdapter({ giteaUrl: 'http://localhost', clientId: '', clientSecret: '', portalOrigin: 'http://localhost:4180' }, async (url, init) => {
    const u = new URL(String(url)), method = init?.method || 'GET'; calls.push({ path: u.pathname + u.search, method }); hook?.(u.pathname, method);
    if (denied) return new Response(null, { status: 404 });
    if (u.pathname === '/api/v1/notifications/threads/7') { if (method === 'PATCH') { assert.equal(u.search, '?to-status=read'); row.unread = false; if (uncertain) throw Error('lost response'); return new Response(null, { status: 205 }); } return Response.json(row); }
    if (u.pathname === '/api/v1/repos/alice/project/issues/1') return Response.json({ number: 1, title: 'Current title', state: 'open' });
    throw Error('Unexpected native request');
  });
  const run = (value: any = { expected, confirm: true }) => markNotificationRead(adapter, async () => actor, async () => { if (!repo.permissions.read) throw Error('revoked'); return { identity: actor, repo }; }, 7, value);
  return { run, actor, row, repo, expected, calls, deny: () => { denied = true; }, uncertain: () => { uncertain = true; }, hook: (h: typeof hook) => { hook = h; } };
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
