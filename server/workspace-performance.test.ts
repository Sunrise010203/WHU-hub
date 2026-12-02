import test from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { workspaceFixture } from './workspace-test-support';
import { deferred } from './account-test-support';

test('workspace uses native identity only at both boundaries, never a cross-request permit', async t => {
  const f = await workspaceFixture(12); t.after(() => f.app.close());
  for (let request = 0; request < 2; request++) {
    f.reset(); const r = await f.get(); assert.equal(r.statusCode, 200, r.body);
    assert.equal(f.state.calls.filter(p => p === '/api/v1/user').length, 2);
    assert.equal(f.state.calls.filter(p => /\/repositories\/\d+$/.test(p)).length, 36);
    assert.equal(f.state.calls.filter(p => p.endsWith('/languages')).length, 12);
    assert.equal(f.state.calls.length, 99); assert.equal(r.headers['cache-control'], 'no-store, private');
    assert.ok(r.json().items.every((item: any) => item.repository.language === 'Python'));
  }
});

test('workspace reuses a known main language and otherwise uses the same native language lookup as the catalogue', async t => {
  const f = await workspaceFixture(2); t.after(() => f.app.close());
  f.state.languages.set(1, 'TypeScript');
  f.state.campus.add(1).add(2);
  const workspace = await f.get();
  const catalogue = await f.app.inject({ url: '/api/portal/v1/repos?scope=campus', headers: f.headers });
  assert.equal(workspace.statusCode, 200, workspace.body);
  assert.equal(catalogue.statusCode, 200, catalogue.body);
  assert.deepEqual(workspace.json().items.map((item: any) => item.repository.language), ['TypeScript', 'Python']);
  assert.deepEqual(catalogue.json().items.map((repo: any) => repo.language), ['TypeScript', 'Python']);
  assert.equal(f.state.calls.filter(p => p.endsWith('/repo-1/languages')).length, 0);
  assert.equal(f.state.calls.filter(p => p.endsWith('/repo-2/languages')).length, 2);
});

test('workspace progresses cards concurrently with at most four collection reads and preserves list order', async t => {
  const f = await workspaceFixture(8, 2); t.after(() => f.app.close());
  f.state.hook = async p => { if (p === '/api/v1/repos/owner/repo-1/commits') await delay(20); };
  const r = await f.get(); assert.equal(r.statusCode, 200, r.body);
  assert.ok(f.state.maxCollections > 1); assert.ok(f.state.maxCollections <= 4);
  assert.deepEqual(r.json().items.map((item: any) => item.repository.id), [1, 2, 3, 4, 5, 6, 7, 8]);
});

test('workspace final repository checks start only after every card has finished its private data reads', async t => {
  const f = await workspaceFixture(8, 1); t.after(() => f.app.close()); const reads = new Map<string, number>();
  f.state.hook = async p => {
    if (/\/repositories\/\d+$/.test(p)) {
      reads.set(p, (reads.get(p) || 0) + 1);
      if (reads.get(p) === 3) { assert.equal(f.state.calls.filter(p => p.endsWith('/pulls')).length, 8); assert.ok(f.state.active <= 4); }
    }
  };
  assert.equal((await f.get()).statusCode, 200);
});

test('workspace later card revocation suppresses all previously read private collaborator/PR data', async t => {
  const f = await workspaceFixture(8); t.after(() => f.app.close());
  f.state.hook = async p => { if (p === '/api/v1/repos/owner/repo-8/pulls') f.state.revoked.add(1); };
  const r = await f.get(); assert.equal(r.statusCode, 404); assert.equal(r.json().items, undefined); assert.ok(!r.body.includes('collaborators'));
});

test('workspace catches owner-ID reuse and admin downgrade at final repository verification', async t => {
  for (const mode of ['owner', 'admin']) {
    const f = await workspaceFixture(4); t.after(() => f.app.close());
    f.state.hook = async p => { if (p === '/api/v1/repos/owner/repo-4/pulls') (mode === 'owner' ? f.state.ownerChanged : f.state.nonadmin).add(1); };
    const r = await f.get(); assert.equal(r.statusCode, 409, mode); assert.equal(r.json().items, undefined);
  }
});

test('workspace rejects malformed topics rather than normalizing an invalid classification', async t => {
  for (const topics of [null, {}, { topics: null }, { topics: 'coursework' }, { topics: [null] }]) {
    const f = await workspaceFixture(4); t.after(() => f.app.close());
    f.state.hook = async p => { if (p.endsWith('/topics')) return Response.json(topics); };
    const r = await f.get(); assert.equal(r.statusCode, 502); assert.equal(r.json().items, undefined);
  }
});

test('workspace expiry during a repository await suppresses all data and drains workers', async t => {
  const f = await workspaceFixture(8, 1); t.after(() => f.app.close());
  const now = Date.now; let expire = false;
  Date.now = () => now() + (expire ? 9 * 60 * 60 * 1000 : 0);
  try {
    let repoReads = 0;
    f.state.hook = async p => { if (p === '/api/v1/repositories/1' && ++repoReads === 2) expire = true; };
    const r = await f.get(); assert.equal(r.statusCode, 401); assert.equal(r.json().items, undefined); assert.equal(f.state.active, 0);
  } finally { Date.now = now; }
});

test('workspace final revalidation failure drains its bounded repository workers', async t => {
  const f = await workspaceFixture(8, 1); t.after(() => f.app.close()); const reads = new Map<string, number>();
  f.state.hook = async p => {
    if (/\/repositories\/\d+$/.test(p)) {
      reads.set(p, (reads.get(p) || 0) + 1);
      if (reads.get(p) === 3) {
        if (p.endsWith('/1')) return Response.json({}, { status: 404 });
        await delay(20);
      }
    }
  };
  const r = await f.get(); assert.equal(r.statusCode, 404); assert.equal(r.json().items, undefined); assert.equal(f.state.active, 0);
  assert.notEqual(reads.get('/api/v1/repositories/8'), 3);
});

test('workspace fails the entire page and drains inflight workers before returning an upstream error', async t => {
  const f = await workspaceFixture(12, 1); t.after(() => f.app.close()); f.state.failPath = '/api/v1/repos/owner/repo-1/commits';
  f.state.hook = async p => { if (p === '/api/v1/repos/owner/repo-2/topics') await delay(20); };
  const r = await f.get(); assert.equal(r.statusCode, 502); assert.equal(r.json().items, undefined); assert.equal(f.state.active, 0);
  assert.ok(!f.state.calls.some(p => p === '/api/v1/repos/owner/repo-12/topics'));
});

test('workspace logout while a collection read waits cannot return data or reuse the old session', async t => {
  const f = await workspaceFixture(4); t.after(() => f.app.close()); const started = deferred(), release = deferred();
  f.state.hook = async p => { if (p === '/api/v1/repos/owner/repo-1/collaborators') { started.resolve(); await release.promise; } };
  const result = f.get(); await started.promise;
  try { assert.equal((await f.app.inject({ method: 'POST', url: '/auth/logout', headers: f.headers })).statusCode, 200); } finally { release.resolve(); }
  const r = await result; assert.equal(r.statusCode, 401); assert.equal(r.json().items, undefined);
  assert.equal((await f.get()).statusCode, 401);
});

test('workspace final native user check rejects disablement or changed identity during aggregation', async t => {
  for (const mode of ['disabled', 'id', 'login']) {
    const f = await workspaceFixture(4); t.after(() => f.app.close());
    f.state.hook = async p => { if (p === '/api/v1/repos/owner/repo-4/pulls') { if (mode === 'disabled') f.state.disabled = true; if (mode === 'id') f.state.userId = 2; if (mode === 'login') f.state.login = 'different'; } };
    const r = await f.get(); assert.equal(r.statusCode, 401, mode); assert.equal(r.json().items, undefined);
  }
});

test('workspace nonadmin cards never request collaborator lists or return invented member counts', async t => {
  const f = await workspaceFixture(4); t.after(() => f.app.close()); for (let id = 1; id <= 4; id++) f.state.nonadmin.add(id);
  const r = await f.get(); assert.equal(r.statusCode, 200); assert.ok(r.json().items.every((item: any) => item.collaborators === null)); assert.ok(!f.state.calls.some(p => p.endsWith('/collaborators')));
});

test('workspace parallel PR reads preserve private Fork source authorization and fail closed', async t => {
  const f = await workspaceFixture(4); t.after(() => f.app.close()); f.state.revoked.add(999);
  f.state.hook = async p => {
    if (p === '/api/v1/repos/owner/repo-1/pulls') return Response.json([{ number: 1, title: 'PRIVATE-FORK-TITLE', state: 'open', user: { id: 1, login: 'owner' }, merged: false, base: { ref: 'main', sha: 'a'.repeat(40), repo: { id: 1 } }, head: { ref: 'feature', sha: 'b'.repeat(40), repo: { id: 999 } } }]);
  };
  const r = await f.get(); assert.equal(r.statusCode, 404); assert.ok(!r.body.includes('PRIVATE-FORK-TITLE')); assert.equal(r.json().items, undefined);
});
