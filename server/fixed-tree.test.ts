import test from 'node:test';
import assert from 'node:assert/strict';
import { fixedCommit, fixedTreeFixture } from './fixed-tree-test-support';
import { readSnapshot } from '../src/web-upload-data';

test('upload reads 100 directories and 300 branches with one complete fixed tree, no per-directory branch enumeration', async t => {
  const f = await fixedTreeFixture(); t.after(() => f.app.close()); const original = globalThis.fetch; globalThis.fetch = f.portalFetch;
  try {
    const result = await readSnapshot(f.repository, 'main'); assert.equal(result.sha, fixedCommit); assert.equal(result.entries.size, 200);
    assert.equal(f.portalCalls.length, 2); assert.ok(f.portalCalls[1].includes('/fixed-tree?commit='));
    assert.equal(f.state.calls.filter(p => /\/branches\?/.test(p)).length, 6);
    assert.equal(f.state.calls.filter(p => p.includes('/contents')).length, 1);
    assert.equal(f.state.calls.filter(p => p.includes('/git/trees/')).length, 1);
  } finally { globalThis.fetch = original; }
});

test('fixed tree returns only a complete bounded projection, rereads authorization on the next HTTP request', async t => {
  const f = await fixedTreeFixture(4); t.after(() => f.app.close());
  for (let i = 0; i < 2; i++) {
    f.reset(); const r = await f.get(); assert.equal(r.statusCode, 200, r.body); assert.deepEqual(Object.keys(r.json()).sort(), ['commitSha', 'complete', 'entries']); assert.equal(r.json().complete, true); assert.equal(r.json().entries.length, 8);
    assert.equal(f.state.calls.filter(p => p === '/api/v1/user').length, 2); assert.equal(f.state.calls.filter(p => p === '/api/v1/repositories/1').length, 3);
    assert.equal(f.state.calls.filter(p => p.includes('/branches')).length, 0); assert.equal(r.headers['cache-control'], 'no-store, private');
  }
  f.state.revoked = true; const denied = await f.get(); assert.equal(denied.statusCode, 404); assert.equal(denied.json().entries, undefined);
});

test('fixed tree strictly rejects mutable refs, duplicate/extra query and invalid repository IDs', async t => {
  const f = await fixedTreeFixture(2); t.after(() => f.app.close());
  for (const q of ['', 'commit=main', 'commit=1234', 'commit=' + fixedCommit + '&commit=' + fixedCommit, 'commit=' + fixedCommit + '&path=x', 'ref=' + fixedCommit]) assert.equal((await f.get(q)).statusCode, 400, q);
  assert.equal((await f.app.inject({ url: '/api/portal/v1/repos/0/fixed-tree?commit=' + fixedCommit, headers: f.headers })).statusCode, 400);
  assert.equal((await f.app.inject('/api/portal/v1/repos/1/fixed-tree?commit=' + fixedCommit)).statusCode, 401);
});

test('fixed tree rejects a truncated or inconsistent native tree, oversized list, malformed path and unexpected commit', async t => {
  for (const mode of ['truncated', 'less-count', 'more-count', 'invalid-count', 'oversized', 'bad-path', 'bad-row', 'different-commit']) {
    const f = await fixedTreeFixture(2); t.after(() => f.app.close());
    f.state.hook = async u => {
      if (mode === 'different-commit' && u.pathname.includes('/git/commits/')) return Response.json({ sha: 'd'.repeat(40), commit: { tree: { sha: 'b'.repeat(40) } } });
      if (u.pathname.includes('/git/trees/')) {
        const tree = mode === 'oversized' ? Array.from({ length: 1000 }, (_, i) => ({ ...f.entries[1], path: i + '.txt' })) : mode === 'bad-path' ? [{ ...f.entries[1], path: '../secret' }] : mode === 'bad-row' ? [null] : f.entries;
        return Response.json({ tree, truncated: mode === 'truncated', total_count: mode === 'less-count' ? 1 : mode === 'more-count' ? 99 : mode === 'invalid-count' ? '4' : tree.length });
      }
    };
    const r = await f.get(); assert.ok([422, 502].includes(r.statusCode), mode + ': ' + r.body); assert.equal(r.json().entries, undefined);
  }
});

test('fixed tree suppresses data on revocation, identity change and owner/name changes during native snapshot reads', async t => {
  for (const mode of ['revoke', 'identity', 'owner', 'rename']) {
    const f = await fixedTreeFixture(2); t.after(() => f.app.close());
    f.state.hook = async u => { if (u.pathname.includes('/git/trees/')) { if (mode === 'revoke') f.state.revoked = true; if (mode === 'identity') f.state.userId = 2; if (mode === 'owner') f.state.ownerId = 99; if (mode === 'rename') f.state.name = 'renamed'; } };
    const r = await f.get(); assert.equal(r.statusCode, mode === 'revoke' ? 404 : mode === 'identity' ? 401 : 409, r.body); assert.equal(r.json().entries, undefined);
  }
});

test('fixed tree rejects logout during tree read and upstream errors without caching or partial entries', async t => {
  for (const mode of ['logout', 'error']) {
    const f = await fixedTreeFixture(2); t.after(() => f.app.close());
    f.state.hook = async u => { if (u.pathname.includes('/git/trees/')) { if (mode === 'error') return Response.json({}, { status: 500 }); await f.app.inject({ method: 'POST', url: '/auth/logout', headers: f.headers }); } };
    const r = await f.get(); assert.equal(r.statusCode, mode === 'logout' ? 401 : 502, r.body); assert.equal(r.json().entries, undefined);
  }
});

test('upload rejects incomplete, mismatching, duplicate and oversized fixed-tree responses before preview', async t => {
  const f = await fixedTreeFixture(2); t.after(() => f.app.close()); const original = globalThis.fetch;
  try {
    for (const mode of ['incomplete', 'mismatch', 'duplicate', 'oversized']) {
      let calls = 0;
      globalThis.fetch = async url => {
        if (++calls === 1) return Response.json({ commitSha: fixedCommit, ref: 'main', path: '', branches: [], entries: [] });
        return Response.json({ commitSha: mode === 'mismatch' ? 'd'.repeat(40) : fixedCommit, complete: mode !== 'incomplete', entries: mode === 'oversized' ? Array.from({ length: 1000 }, (_, i) => ({ path: i + '.txt', name: i + '.txt', type: 'file', size: 1 })) : [{ path: 'a', name: 'a', type: 'file', size: 1 }, { path: 'a', name: 'a', type: 'file', size: 1 }] });
      };
      await assert.rejects(readSnapshot(f.repository, 'main'), Error, mode);
    }
  } finally { globalThis.fetch = original; }
});

test('fixed tree accepts 999 entries, preserves links as links and rejects missing native completeness evidence', async t => {
  const f = await fixedTreeFixture(2); t.after(() => f.app.close());
  f.state.hook = async u => { if (u.pathname.includes('/git/trees/')) return Response.json({ tree: Array.from({ length: 999 }, (_, i) => ({ ...f.entries[1], path: i + '.txt' })), total_count: 999, truncated: false }); };
  let r = await f.get(); assert.equal(r.statusCode, 200, r.body); assert.equal(r.json().entries.length, 999);
  f.state.hook = async u => { if (u.pathname.includes('/git/trees/')) return Response.json({ tree: [{ ...f.entries[1], mode: '120000', path: 'link' }, { ...f.entries[1], mode: '160000', type: 'commit', path: 'module' }], total_count: 2, truncated: false }); };
  r = await f.get(); assert.equal(r.statusCode, 200, r.body); assert.deepEqual(r.json().entries.map((e: any) => e.type), ['symlink', 'submodule']); assert.ok(!f.state.calls.some(p => p.includes('/git/blobs/')));
  for (const metadata of [{ truncated: false }, { total_count: 4 }, {}]) {
    f.state.hook = async u => { if (u.pathname.includes('/git/trees/')) return Response.json({ tree: f.entries, ...metadata }); };
    r = await f.get(); assert.equal(r.statusCode, 422, r.body); assert.equal(r.json().entries, undefined);
  }
});

test('fixed tree rejects foreign or malformed native commits and wrong repository identity', async t => {
  for (const mode of ['foreign', 'null', 'tree-sha', 'repo-id']) {
    const f = await fixedTreeFixture(2); t.after(() => f.app.close());
    f.state.hook = async u => {
      if (mode === 'repo-id' && u.pathname.endsWith('/repositories/1')) return Response.json({ id: 2, owner: { id: 1, login: 'owner' }, name: 'fixture', private: true, default_branch: 'main', permissions: { pull: true } });
      if (u.pathname.includes('/git/commits/')) return mode === 'foreign' ? Response.json({}, { status: 404 }) : Response.json(mode === 'null' ? null : { sha: fixedCommit, commit: { tree: { sha: 'not-a-sha' } } });
    };
    const r = await f.get(); assert.equal(r.statusCode, mode === 'foreign' ? 404 : 502, mode + ': ' + r.body); assert.equal(r.json().entries, undefined);
    assert.ok(!f.state.calls.some(p => p.includes('/git/trees/')));
  }
});

test('fixed tree final repository await cannot revive a session logged out after the final native user check', async t => {
  const f = await fixedTreeFixture(2); t.after(() => f.app.close()); let reads = 0;
  f.state.hook = async u => { if (u.pathname === '/api/v1/repositories/1' && ++reads === 3) await f.app.inject({ method: 'POST', url: '/auth/logout', headers: f.headers }); };
  const r = await f.get(); assert.equal(r.statusCode, 401, r.body); assert.equal(r.json().entries, undefined);
});

test('upload snapshot remains pinned to the resolved commit even if the branch advances before the recursive read', async t => {
  const f = await fixedTreeFixture(2); t.after(() => f.app.close()); const original = globalThis.fetch; let advanced = false;
  globalThis.fetch = async url => {
    const result = await f.portalFetch(url);
    if (String(url).includes('/tree?')) advanced = true;
    return result;
  };
  f.state.hook = async u => { if (advanced && u.pathname.endsWith('/branches/main')) return Response.json({ commit: { id: 'd'.repeat(40) } }); };
  try { const snapshot = await readSnapshot(f.repository, 'main'); assert.equal(snapshot.sha, fixedCommit); assert.equal(snapshot.entries.size, 4); assert.equal(f.state.calls.filter(p => p.endsWith('/branches/main')).length, 1); }
  finally { globalThis.fetch = original; }
});
