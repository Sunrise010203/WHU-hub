import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from './app';
import { issueEditingFixture } from './issue-editing.test-fixture';
import { GiteaAdapter, OAUTH_SCOPES } from './gitea';
import type { Identity } from './domain';
import { editNativeIssueContent, readNativeIssueContent } from './native-issue-content';

const flags = { WEB_NATIVE_ISSUE_TEXT_ENABLED: 'true' }, path = '/pulls/2/native-content';
const caps = () => ({ capability: 'issue-text-cas-v1', shared_title_body_revision: true, atomic_text_edit: true, max_content_version: 2147483647, legacy_omitted_version: 'request-snapshot-only' });
const input = (s: any) => ({ expectedRevision: s.revision, contentVersion: s.contentVersion, title: 'New title', body: 'New body', confirm: true, nonAtomic: true });

async function fixture(t: { after(fn: () => Promise<void>): void }, env: NodeJS.ProcessEnv = flags) {
  const f = await issueEditingFixture(t, env);
  Object.assign(f.repo, { owner: { ...f.repo.owner, type: 'User' }, created_at: '2026-11-11T00:00:00Z', fork: false, empty: false, default_branch: 'main' });
  Object.assign(f.state.issue, { content_version: 4 });
  Object.assign(f.state.pull, { content_version: 4, allow_maintainer_edit: false, draft: false });
  f.state.pull.head.repo.id = 30;
  const parent = (id: number, parentId: number) => ({ ...structuredClone(f.repo), id, owner: { id: 2, login: 'member', type: 'User' }, name: 'source' + id, fork: true, parent: { id: parentId } });
  const repos = new Map<number, any>([[10, f.repo], [20, parent(20, 10)], [30, parent(30, 20)]]), denied = new Set<number>();
  const control = { caps: caps() as any, capsStatus: 200, hook: undefined as undefined | ((p: string, m: string) => void | Response | Promise<void | Response>) };
  f.state.hook = async (p, m) => {
    const override = await control.hook?.(p, m); if (override) return override;
    const id = p.match(/\/repositories\/(\d+)$/)?.[1];
    if (id) return denied.has(Number(id)) || !repos.has(Number(id)) ? new Response(null, { status: 404 }) : Response.json(repos.get(Number(id)));
    if (p.endsWith('/issue-text-capabilities')) return Response.json(control.caps, { status: control.capsStatus });
    if (p.includes('/branches/')) { const ref = decodeURIComponent(p.split('/branches/')[1]); return Response.json({ name: ref, commit: { id: ref === 'main' ? f.state.pull.base.sha : f.state.pull.head.sha } }); }
    const row = p.endsWith('/pulls/2') ? f.state.pull : p.endsWith('/issues/1') ? f.state.issue : undefined;
    if (row && m === 'PATCH') {
      const body = f.calls.at(-1)!.body;
      if (body.content_version !== row.content_version) return new Response(null, { status: 409 });
      Object.assign(row, { title: body.title, body: body.body, content_version: row.content_version + 1 });
      const result = structuredClone(row); await f.state.afterWrite?.(); return Response.json(result, { status: 201 });
    }
  };
  const snapshot = async (suffix = path) => { const r = await f.send('GET', suffix); assert.equal(r.statusCode, 200, r.body); return r.json(); };
  return { ...f, repos, denied, control, snapshot };
}

test('native text is independently default off, strict boolean configured and never falls back to legacy content', async t => {
  const f = await fixture(t, {}); assert.equal((await f.send('GET', path)).statusCode, 503); assert.equal(f.writes().length, 0);
  await assert.rejects(createApp({ env: { MODE: 'demo', WEB_NATIVE_ISSUE_TEXT_ENABLED: 'yes' }, staticRoot: false }), /WEB_NATIVE_ISSUE_TEXT_ENABLED/);
  const on = await fixture(t); await on.snapshot(); assert.equal((await on.send('GET', '/pulls/2/fork-content')).statusCode, 503);
});

test('explicit capability is required even when stock returns content_version; missing or partial claims never dispatch', async t => {
  for (const v of [null, {}, { content_version: 4 }, { ...caps(), capability: 'stock' }, { ...caps(), shared_title_body_revision: false }, { ...caps(), atomic_text_edit: false }, { ...caps(), max_content_version: 9007199254740991 }, { ...caps(), legacy_omitted_version: 'client-cas' }]) {
    const f = await fixture(t); f.control.caps = v; const r = await f.send('GET', path); assert.equal(r.statusCode, 422, r.body); assert.equal(f.writes().length, 0);
  }
  const f = await fixture(t); f.control.capsStatus = 404; assert.equal((await f.send('GET', path)).statusCode, 422); assert.equal(f.writes().length, 0);
});

test('Issue, same-repo PR and indirect Fork edit share explicit native CAS without source Git or metadata writes', async t => {
  for (const kind of ['issue', 'same', 'indirect']) {
    const f = await fixture(t); if (kind === 'same') f.state.pull.head.repo.id = 10;
    const route = kind === 'issue' ? '/issues/1/native-content' : path, s = await f.snapshot(route), before = structuredClone(kind === 'issue' ? f.state.issue : f.state.pull);
    assert.equal(s.capability, 'issue-text-cas-v1'); assert.equal(s.contentVersion, 4);
    const r = await f.send('PATCH', route, input(s)); assert.equal(r.statusCode, 200, r.body); assert.equal(r.json().contentVersion, 5);
    assert.deepEqual(f.writes().map(v => v.body), [{ title: 'New title', body: 'New body', content_version: 4 }]);
    const stored = kind === 'issue' ? f.state.issue : f.state.pull;
    assert.deepEqual({ ...stored, title: before.title, body: before.body, content_version: before.content_version }, before);
    assert.equal(r.headers['cache-control'], 'no-store, private');
  }
});

test('native title-only and ABA consume proof; same-value edits still advance once; late native conflict is UNKNOWN without replay', async t => {
  for (const aba of [false, true]) { const f = await fixture(t), s = await f.snapshot(); if (!aba) f.state.pull.title = 'External title'; f.state.pull.content_version += aba ? 2 : 1; assert.equal((await f.send('PATCH', path, input(s))).statusCode, 409); assert.equal(f.writes().length, 0); }
  const f = await fixture(t), s = await f.snapshot(); const same = { ...input(s), title: s.discussion.title, body: s.discussion.body }; const r = await f.send('PATCH', path, same); assert.equal(r.statusCode, 200, r.body); assert.equal(r.json().contentVersion, 5);
  const latest = await f.snapshot(); f.control.hook = (p, m) => { if (p.endsWith('/pulls/2') && m === 'PATCH') { f.state.pull.title = 'Native winner'; f.state.pull.content_version++; } };
  const conflict = await f.send('PATCH', path, input(latest)); assert.equal(conflict.statusCode, 503); assert.equal(conflict.json().outcome, 'UNKNOWN'); assert.equal(f.state.pull.title, 'Native winner'); assert.equal(f.writes().length, 2);
});

test('complete ancestor identity and authority are bound across snapshots including token origin and permissions', async t => {
  for (const kind of ['middleDenied', 'middleCreated', 'middleParent', 'middleArchive', 'cycle', 'unrelated', 'sourceDeleted', 'sourceName', 'targetReadOnly', 'headRewrite']) {
    const f = await fixture(t), s = await f.snapshot(); const middle = f.repos.get(20), source = f.repos.get(30);
    if (kind === 'middleDenied') f.denied.add(20); if (kind === 'middleCreated') middle.created_at = '2026-11-12T00:00:00Z'; if (kind === 'middleParent') middle.parent.id = 999; if (kind === 'middleArchive') middle.archived = true;
    if (kind === 'cycle') middle.parent.id = 30; if (kind === 'unrelated') source.parent.id = 999; if (kind === 'sourceDeleted') f.repos.delete(30); if (kind === 'sourceName') source.name = 'renamed';
    if (kind === 'targetReadOnly') { f.repo.permissions.push = false; f.state.pull.user = { id: 99, login: 'foreign' }; } if (kind === 'headRewrite') f.state.pull.head.sha = 'c'.repeat(40);
    const r = await f.send('PATCH', path, input(s)); assert.notEqual(r.statusCode, 200, kind); assert.equal(f.writes().length, 0, kind);
  }
});

test('midflight ancestor and capability changes reject before PATCH, post-apply changes and loss stay UNKNOWN with one write', async t => {
  for (const after of [false, true]) for (const kind of ['permission', 'capability', 'source', 'loss']) {
    const f = await fixture(t), s = await f.snapshot(); const change = () => { if (kind === 'permission') f.denied.add(20); if (kind === 'capability') f.control.caps.atomic_text_edit = false; if (kind === 'source') f.repos.get(30).created_at = '2026-11-12T00:00:00Z'; if (kind === 'loss') throw Error('Synthetic lost response'); };
    if (after) f.state.afterWrite = change; else { let reads = 0; f.control.hook = (p, m) => { if (p.endsWith('/pulls/2') && m === 'GET' && ++reads === 2) change(); }; }
    const r = await f.send('PATCH', path, input(s)); assert.equal(after ? r.statusCode : Number(r.statusCode !== 200), after ? 503 : 1, kind + r.body); assert.equal(f.writes().length, after ? 1 : 0, kind);
    if (after) assert.doesNotMatch(r.body, /New title|New body|PRIVATE/);
  }
});

test('strict payload, version bounds, UTF8 and duplicate keys never dispatch', async t => {
  const f = await fixture(t), s = await f.snapshot();
  for (const v of [{ ...input(s), force: true }, { ...input(s), contentVersion: undefined }, { ...input(s), contentVersion: -1 }, { ...input(s), contentVersion: 2147483647 }, { ...input(s), title: '' }, { ...input(s), body: '\ud800' }, { ...input(s), confirm: false }]) assert.equal((await f.send('PATCH', path, v)).statusCode, 400);
  assert.equal((await f.send('GET', path + '?force=1')).statusCode, 400); assert.equal((await f.send('GET', path, {})).statusCode, 400);
  const duplicate = JSON.stringify(input(s)).replace('"confirm":true', '"confirm":false,"confirm":true');
  assert.equal((await f.app.inject({ method: 'PATCH', url: '/api/portal/v1/repos/10' + path, headers: { ...f.headers, 'content-type': 'application/json' }, payload: duplicate })).statusCode, 400);
  assert.equal(f.writes().length, 0);
  for (const version of [-1, 1.5, '4', 2147483648]) { const g = await fixture(t); g.state.pull.content_version = version; assert.equal((await g.send('GET', path)).statusCode, 502); }
});

test('post-loss read only returns current snapshot, never guesses operation attribution or writes again', async t => {
  const f = await fixture(t), s = await f.snapshot(); f.state.afterWrite = () => { throw Error('response lost after commit'); };
  assert.equal((await f.send('PATCH', path, input(s))).statusCode, 503); f.state.afterWrite = undefined;
  const current = await f.snapshot(); assert.equal(current.contentVersion, 5); assert.equal(current.discussion.title, 'New title'); assert.equal(Object.hasOwn(current, 'outcome'), false); assert.equal(f.writes().length, 1);
});

test('read-only reconciliation remains available to current readers without granting text writes', async t => {
  const f = await fixture(t); f.repo.permissions.push = false; f.state.pull.user = { id: 99, login: 'foreign' };
  const s = await f.snapshot(); assert.equal(s.canEdit, false);
  assert.equal((await f.send('PATCH', path, input(s))).statusCode, 403); assert.equal(f.writes().length, 0);
});

test('complete ancestry accepts exactly sixteen intermediate repositories but fails closed at seventeen or a missing branch', async t => {
  for (const depth of [16, 17]) {
    const f = await fixture(t), source = f.repos.get(30); source.parent.id = 31;
    for (let i = 0; i < depth; i++) f.repos.set(31 + i, { ...structuredClone(source), id: 31 + i, name: 'middle' + i, parent: { id: i === depth - 1 ? 10 : 32 + i } });
    assert.equal((await f.send('GET', path)).statusCode, depth === 16 ? 200 : 413); assert.equal(f.writes().length, 0);
  }
  const f = await fixture(t); f.control.hook = p => { if (p.includes('/branches/')) return new Response(null, { status: 404 }); };
  assert.equal((await f.send('GET', path)).statusCode, 404); assert.equal(f.writes().length, 0);
  const internal = await fixture(t); internal.state.pull.head.ref = 'refs/pull/2/head'; assert.equal((await internal.send('GET', path)).statusCode, 422); assert.equal(internal.writes().length, 0);
});

function direct(f: Awaited<ReturnType<typeof fixture>>) {
  const identity: Identity = { user: { id: 2, login: 'member', name: 'Member' }, accessToken: 'native-text-fake-token', oauthScopes: [...OAUTH_SCOPES] }, fresh = structuredClone(identity);
  const adapter = new GiteaAdapter({ giteaUrl: 'http://localhost', portalOrigin: 'http://localhost:4180', clientId: '', clientSecret: '' }, f.fetcher);
  let reads = 0;
  const access = async (id: number) => ({ identity: ++reads === 1 ? identity : fresh, repo: await adapter.repo(fresh, id) });
  return { identity, fresh, adapter, access };
}

test('exact actor credentials, grants and origin are bound; scope order alone is not a change', async t => {
  for (const which of ['fixed', 'fresh']) for (const change of ['token', 'grant', 'actor', 'origin', 'order']) {
    const f = await fixture(t), d = direct(f); let reads = 0;
    f.control.hook = (p, m) => { if (p.endsWith('/pulls/2') && m === 'GET' && ++reads === 1) {
      const actor = which === 'fixed' ? d.identity : d.fresh;
      if (change === 'token') actor.accessToken = 'changed-token'; if (change === 'grant') actor.oauthScopes = [...OAUTH_SCOPES].filter(s => s !== 'read:organization');
      if (change === 'actor') actor.user.id = 99; if (change === 'origin') d.adapter.config.giteaUrl = 'http://other-origin'; if (change === 'order') actor.oauthScopes = [...actor.oauthScopes!].reverse();
    } };
    if (change === 'order') await readNativeIssueContent(d.adapter, 10, 'pulls', 2, d.access);
    else await assert.rejects(readNativeIssueContent(d.adapter, 10, 'pulls', 2, d.access));
    assert.equal(f.writes().length, 0);
  }
});

test('started and completed audit barriers recheck full authority; audit loss cannot produce a false success or retry', async t => {
  for (const barrier of ['started', 'completed']) for (const action of ['revoke', 'throw']) {
    const f = await fixture(t), d = direct(f), s = await readNativeIssueContent(d.adapter, 10, 'pulls', 2, d.access), events: unknown[][] = [];
    const audit = (...event: [string, number, number, string]) => { events.push(event); if (event[0].endsWith(barrier)) { if (action === 'revoke') f.denied.add(20); else throw Error('Synthetic audit loss'); } };
    await assert.rejects(editNativeIssueContent(d.adapter, 10, 'pulls', 2, input(s), d.access, audit), (e: any) => barrier === 'completed' ? e.code === 'NATIVE_ISSUE_TEXT_OUTCOME_UNKNOWN' : true);
    assert.equal(f.writes().length, barrier === 'started' ? 0 : 1); assert.doesNotMatch(JSON.stringify(events), /New title|New body|PRIVATE|token|source|target/);
  }
});

test('eight simultaneous HTTP contenders consume one saved revision without overwriting the native winner', async t => {
  const f = await fixture(t), s = await f.snapshot();
  const replies = await Promise.all(Array.from({ length: 8 }, (_, n) => f.send('PATCH', path, { ...input(s), title: 'Winner ' + n })));
  assert.equal(f.state.pull.content_version, 5); assert.equal(replies.filter(r => r.statusCode === 200).length, 1);
  assert.ok(replies.every(r => [200, 409, 503].includes(r.statusCode))); assert.match(f.state.pull.title, /^Winner [0-7]$/);
});

test('final portable native version is accepted once and exposed as non-editable without wrapping', async t => {
  const f = await fixture(t); f.state.pull.content_version = 2147483646; const s = await f.snapshot();
  const r = await f.send('PATCH', path, input(s)); assert.equal(r.statusCode, 200, r.body); assert.equal(r.json().contentVersion, 2147483647); assert.equal(r.json().canEdit, false); assert.equal(f.writes().length, 1);
});

test('malformed native UTF8 or duplicate keys fail closed even in ignored response fields', async t => {
  for (const method of ['GET', 'PATCH']) for (const kind of ['utf8', 'duplicate']) {
    const f = await fixture(t), s = await f.snapshot(); f.control.hook = (p, m) => { if (!p.endsWith('/pulls/2') || m !== method) return;
      let raw = JSON.stringify({ ...f.state.pull, ignored: 'BAD-BYTES' }); if (kind === 'duplicate') raw = raw.replace('"content_version":4', '"content_version":3,"content_version":4');
      const bytes = Buffer.from(raw); if (kind === 'utf8') bytes[bytes.indexOf('BAD-BYTES')] = 255; return new Response(bytes, { status: method === 'PATCH' ? 201 : 200 });
    };
    const r = await (method === 'GET' ? f.send('GET', path) : f.send('PATCH', path, input(s))); assert.equal(r.statusCode, method === 'GET' ? 502 : 503); assert.equal(f.writes().length, method === 'GET' ? 0 : 1);
  }
});

test('global CSRF, maintenance and logout boundaries remain in force for native text', async t => {
  const f = await fixture(t), s = await f.snapshot(); assert.equal((await f.send('PATCH', path, input(s), { ...f.headers, 'x-csrf-token': '' })).statusCode, 403);
  const m = await fixture(t, { ...flags, MAINTENANCE_MODE: 'true' }), ms = await m.snapshot(); assert.equal((await m.send('PATCH', path, input(ms))).statusCode, 503); assert.equal(m.writes().length, 0);
  await f.app.inject({ method: 'POST', url: '/auth/logout', headers: f.headers }); assert.equal((await f.send('GET', path)).statusCode, 401); assert.equal(f.writes().length, 0);
});
