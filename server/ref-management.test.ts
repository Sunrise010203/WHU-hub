import test from 'node:test';
import assert from 'node:assert/strict';
import { GiteaAdapter, OAUTH_SCOPES } from './gitea';
import { manageRef, validateRefManagement } from './ref-management';

const a = 'a'.repeat(40), b = 'b'.repeat(40), tagObject = 'c'.repeat(40);
const request = (extra = {}) => ({ action: 'delete', kind: 'branch', name: 'topic', objectSha: a, commitSha: a, nonAtomic: true, confirm: true, ...extra });
function fixture() {
  const branches = new Map([['main', a], ['topic', a]]), tags = new Map([['topic', { id: tagObject, commit: a }]]);
  const state = { admin: true, write: true, read: true, archived: false, protected: false, defaultBranch: 'main', actor: 1, after: undefined as (() => void) | undefined, listDenied: false, lost: false };
  const writes: any[] = [];
  const identity = { user: { id: 1, login: 'alice', name: 'Alice' }, accessToken: 'fixture', oauthScopes: OAUTH_SCOPES };
  const adapter = new GiteaAdapter({ giteaUrl: 'http://localhost:4790', clientId: '', clientSecret: '', portalOrigin: '' }, async (url, init) => {
    const parsed = new URL(String(url)), p = parsed.pathname.replace('/api/v1/repos/alice/repo', ''), method = init?.method || 'GET';
    const branch = (name: string, sha: string) => ({ name, commit: { id: sha }, protected: state.protected });
    const tag = (name: string, v: { id: string; commit: string }) => ({ name, id: v.id, commit: { sha: v.commit } });
    if (method !== 'GET') {
      writes.push({ p, method, body: init?.body && JSON.parse(String(init.body)) }); if (state.lost) throw Error('lost receipt');
      if (p === '') state.defaultBranch = JSON.parse(String(init!.body)).default_branch;
      else if (method === 'PATCH') { const name = decodeURIComponent(p.slice('/branches/'.length)), to = JSON.parse(String(init!.body)).name; branches.set(to, branches.get(name)!); branches.delete(name); }
      else if (p.startsWith('/branches/')) branches.delete(decodeURIComponent(p.slice(10)));
      else tags.delete(decodeURIComponent(p.slice(6)));
      state.after?.(); return p === '' ? Response.json({ default_branch: state.defaultBranch }) : new Response(null, { status: 204 });
    }
    if (p.startsWith('/git/commits/')) return Response.json({ sha: p.split('/').at(-1) });
    if (p.startsWith('/git/tags/')) return Response.json({ sha: tagObject, object: { type: 'commit', sha: a } });
    if (p === '/branches' || p === '/tags') {
      if (state.listDenied) return new Response(null, { status: 403 });
      const all = p === '/branches' ? [...branches].map(([n, s]) => branch(n, s)) : [...tags].map(([n, t]) => tag(n, t)), page = Number(parsed.searchParams.get('page'));
      return Response.json(all.slice((page - 1) * 20, page * 20));
    }
    if (p.startsWith('/branches/')) { const n = decodeURIComponent(p.slice(10)); return branches.has(n) ? Response.json(branch(n, branches.get(n)!)) : new Response(null, { status: 404 }); }
    if (p.startsWith('/tags/')) { const n = decodeURIComponent(p.slice(6)); return tags.has(n) ? Response.json(tag(n, tags.get(n)!)) : new Response(null, { status: 404 }); }
    throw Error('unexpected path ' + p);
  });
  const access = async () => ({ identity: { ...identity, user: { ...identity.user, id: state.actor } }, repo: { id: 1, owner: 'alice', name: 'repo', defaultBranch: state.defaultBranch, description: '', visibility: 'private' as const, language: '', updatedAt: '', stars: 0, topics: [], htmlUrl: '', archived: state.archived, permissions: { read: state.read, write: state.write, admin: state.admin } } });
  return { adapter, access, state, branches, tags, writes };
}
const code = (code: string) => (e: any) => e.code === code;
test('ref management is strict, typed, explicitly non-atomic and never accepts force or implicit tag rename', () => {
  assert.equal(validateRefManagement(request()).action, 'delete');
  for (const raw of [request({ nonAtomic: false }), request({ force: true }), request({ action: 'rename', kind: 'tag', newName: 'new' }), request({ action: 'rename', newName: 'TOPIC' }), request({ name: '../x' }), request({ objectSha: 'short' })]) assert.throws(() => validateRefManagement(raw));
});
test('branch delete is distinct from annotated tag delete and never deletes same-name other namespace', async () => {
  const f = fixture(); await manageRef(f.adapter, request({ kind: 'tag', objectSha: tagObject }), f.access);
  assert.ok(f.branches.has('topic')); assert.equal(f.tags.size, 0); assert.equal(f.writes[0].p, '/tags/topic');
  await manageRef(f.adapter, request(), f.access); assert.ok(!f.branches.has('topic')); assert.ok(f.branches.has('main'));
});
test('native rename and default setting preserve commit; default and protected branch cannot be deleted', async () => {
  const f = fixture(); await manageRef(f.adapter, request({ action: 'rename', newName: 'renamed/设计' }), f.access);
  assert.equal(f.branches.get('renamed/设计'), a); assert.ok(!f.branches.has('topic'));
  await manageRef(f.adapter, request({ action: 'default', name: 'renamed/设计', expectedDefault: 'main' }), f.access); assert.equal(f.state.defaultBranch, 'renamed/设计');
  await assert.rejects(manageRef(f.adapter, request({ name: 'renamed/设计' }), f.access), code('REF_CONFLICT'));
  f.state.protected = true; await assert.rejects(manageRef(f.adapter, request({ name: 'main' }), f.access), code('PROTECTED_REF'));
});
test('stale SHA/default, denied roles, archived or actor change fail before dispatch', async () => {
  for (const change of ['stale', 'default', 'permission', 'admin', 'archived', 'actor'] as const) {
    const f = fixture(); let calls = 0;
    if (change === 'permission') f.state.write = false; if (change === 'admin') f.state.admin = false; if (change === 'archived') f.state.archived = true;
    const raw = change === 'stale' ? request({ objectSha: b }) : change === 'default' ? request({ action: 'default', expectedDefault: 'old' }) : change === 'admin' ? request({ action: 'rename', newName: 'next' }) : request();
    await assert.rejects(manageRef(f.adapter, raw, async () => { if (change === 'actor' && ++calls > 1) f.state.actor = 2; return f.access(); })); assert.equal(f.writes.length, 0);
  }
});
test('lost receipt, denied post-delete list or late revocation are unknown; native write is never retried', async () => {
  for (const failure of ['lost', 'list', 'actor', 'permission']) {
    const f = fixture(); if (failure === 'lost') f.state.lost = true;
    f.state.after = () => { if (failure === 'list') f.state.listDenied = true; if (failure === 'actor') f.state.actor = 2; if (failure === 'permission') f.state.write = false; };
    await assert.rejects(manageRef(f.adapter, request(), f.access), code('WRITE_OUTCOME_UNKNOWN')); assert.equal(f.writes.length, 1);
  }
});
