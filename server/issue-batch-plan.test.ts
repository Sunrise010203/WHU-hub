import test from 'node:test';
import assert from 'node:assert/strict';
import { issueBatchFixture, batchRoute, commands, batchLabel, batchUser } from './issue-batch.test-fixture';

const flags = { WEB_ISSUE_BATCH_ENABLED: 'true', WEB_ISSUE_BATCH_PLAN_ENABLED: 'true' }, route = '/issues/batch-plan';
const edits = () => [
  { number: 2, changes: [{ kind: 'content', title: ' Second 测试 ', body: '' }, { kind: 'state', state: 'closed' }, { kind: 'label', action: 'add', id: 8 }] },
  { number: 1, changes: [{ kind: 'content', body: '## First\r\nExplicit 正文\r\n' }, { kind: 'milestone', id: 4 }] },
];
const preview = async (f: Awaited<ReturnType<typeof issueBatchFixture>>, selected: any = edits()) => {
  const r = await f.send('POST', route + '/preview', { edits: selected }); assert.equal(r.statusCode, 200, r.body); return r.json();
};
const confirmed = async (f: Awaited<ReturnType<typeof issueBatchFixture>>, selected: any = edits()) => ({ edits: selected, expectedRevision: (await preview(f, selected)).revision, confirm: true, nonAtomic: true });

test('plan preview shows distinct explicit per-Issue content and ordered changes without native writes', async t => {
  const f = await issueBatchFixture(t, flags), p = await preview(f);
  assert.equal(p.complete, true); assert.equal(p.nonAtomic, true); assert.match(p.revision, /^[a-f0-9]{64}$/); assert.deepEqual(p.items.map((r: any) => r.number), [2, 1]);
  assert.equal(p.items[0].body, 'PRIVATE-BODY-2'); assert.equal(p.items[0].changes[0].change.title, 'Second 测试'); assert.equal(p.items[0].changes[0].change.body, '');
  assert.deepEqual(p.items.map((r: any) => r.changes.map((s: any) => s.willChange)), [[true, true, true], [true, true]]); assert.equal(f.writes().length, 0);
});
test('ordinary writer applies each selected Issue and each explicit step in order while preserving other rows and bindings', async t => {
  const f = await issueBatchFixture(t, flags), untouched = structuredClone(f.batch.rows[2]), v = await confirmed(f), r = await f.send('POST', route + '/apply', v);
  assert.equal(r.statusCode, 200, r.body); assert.deepEqual(r.json().results, [{ number: 2, index: 0, status: 'changed' }, { number: 2, index: 1, status: 'changed' }, { number: 2, index: 2, status: 'changed' }, { number: 1, index: 0, status: 'changed' }, { number: 1, index: 1, status: 'changed' }]);
  assert.deepEqual(f.writes().map(w => ({ method: w.method, path: w.path, body: w.body })), [
    { method: 'PATCH', path: '/api/v1/repos/owner/target/issues/2', body: { title: 'Second 测试', body: '' } },
    { method: 'PATCH', path: '/api/v1/repos/owner/target/issues/2', body: { state: 'closed' } },
    { method: 'POST', path: '/api/v1/repos/owner/target/issues/2/labels', body: { labels: [8] } },
    { method: 'PATCH', path: '/api/v1/repos/owner/target/issues/1', body: { body: '## First\r\nExplicit 正文\r\n' } },
    { method: 'PATCH', path: '/api/v1/repos/owner/target/issues/1', body: { milestone: 4 } },
  ]);
  assert.equal(f.batch.rows[1].title, 'Second 测试'); assert.equal(f.batch.rows[1].body, ''); assert.equal(f.batch.rows[0].title, 'Title 1'); assert.equal(f.batch.rows[0].body, edits()[1].changes[0].body);
  assert.deepEqual(f.batch.rows[1].labels.map((l: any) => l.id).sort(), [7, 8]); assert.deepEqual(f.batch.rows[1].assignees.map((u: any) => u.id), [1]); assert.deepEqual(f.batch.rows[2], untouched); assert.ok(r.json().snapshot.items.every((i: any) => i.changes.every((s: any) => !s.willChange)));
});
test('content no-op is skipped beside real steps and an all-noop plan is rejected with zero dispatch', async t => {
  const f = await issueBatchFixture(t, flags), selected = [{ number: 1, changes: [{ kind: 'content', title: 'Title 1', body: 'PRIVATE-BODY-1' }, commands[0]] }];
  const r = await f.send('POST', route + '/apply', await confirmed(f, selected)); assert.equal(r.statusCode, 200, r.body); assert.deepEqual(r.json().results.map((s: any) => s.status), ['unchanged', 'changed']); assert.equal(f.writes().length, 1);
  const n = f.writes().length, noops = [{ number: 1, changes: [commands[0]] }], q = await f.send('POST', route + '/apply', await confirmed(f, noops)); assert.equal(q.statusCode, 422); assert.equal(f.writes().length, n);
});
test('plan revision binds each explicit content and target order and rejects late selected-body changes before dispatch', async t => {
  const f = await issueBatchFixture(t, flags), v = await confirmed(f); f.batch.rows[0].body = 'PRIVATE-CHANGED';
  const r = await f.send('POST', route + '/apply', v); assert.equal(r.statusCode, 409, r.body); assert.equal(f.writes().length, 0); assert.doesNotMatch(r.body, /PRIVATE|Title/);
});
test('actual earlier content write followed by revocation is unknown and never dispatches metadata or later Issues', async t => {
  const f = await issueBatchFixture(t, flags), v = await confirmed(f); f.batch.after = () => { f.state.denied = true; };
  const r = await f.send('POST', route + '/apply', v); assert.equal(r.statusCode, 503, r.body); assert.equal(r.json().error.code, 'ISSUE_BATCH_UNCERTAIN'); assert.deepEqual(Object.keys(r.json()), ['error']); assert.equal(f.writes().length, 1);
  assert.equal(f.batch.rows[1].body, ''); assert.equal(f.batch.rows[1].state, 'open'); assert.equal(f.batch.rows[0].body, 'PRIVATE-BODY-1'); assert.doesNotMatch(r.body, /PRIVATE|Second/);
});
test('new plan flag is default closed and old single-change route never accepts plan payloads', async t => {
  const f = await issueBatchFixture(t), r = await f.send('POST', route + '/preview', { edits: edits() }); assert.equal(r.statusCode, 503, r.body); assert.equal(r.json().error.code, 'ISSUE_BATCH_PLAN_DISABLED');
  const old = await f.send('POST', batchRoute + '/preview', { edits: edits() }); assert.equal(old.statusCode, 400); assert.equal(f.writes().length, 0);
});

test('plan flag is exact and cannot be enabled without legacy batch prerequisite', async t => {
  for (const env of [{ WEB_ISSUE_BATCH_PLAN_ENABLED: 'yes' }, { WEB_ISSUE_BATCH_PLAN_ENABLED: 'true' }, { ...flags, WEB_ISSUE_BATCH_ENABLED: 'false' }]) await assert.rejects(issueBatchFixture(t, env), /WEB_ISSUE_BATCH_PLAN_ENABLED/);
});
test('plan metadata-only preview never adds a private body field to its public items', async t => {
  const f = await issueBatchFixture(t, flags), p = await preview(f, [{ number: 1, changes: [commands[0]] }]); assert.ok(!Object.hasOwn(p.items[0], 'body')); assert.ok(!JSON.stringify(p).includes('PRIVATE-BODY'));
});
test('strict plan selection and command validation reject the entire request before any dispatch', async t => {
  const f = await issueBatchFixture(t, flags), good = { number: 1, changes: [commands[0]] };
  const bad = [null, {}, { numbers: [1], change: commands[0] }, { edits: [] }, { edits: [good, good] }, { edits: [{ ...good, number: '1' }] }, { edits: [{ ...good, number: 1, repo: 99 }] }, { edits: [{ number: 1, changes: [] }] }, { edits: [{ number: 1, changes: [commands[0], commands[1]] }] }, { edits: [{ number: 1, changes: [commands[2], commands[3]] }] }, { edits: [{ number: 1, changes: [commands[4], commands[5]] }] }, { edits: [{ number: 1, changes: [commands[6], commands[7]] }] }, { edits: [{ number: 1, changes: [{ kind: 'content' }] }] }, { edits: [{ number: 1, changes: [{ kind: 'content', body: null }] }] }, { edits: [{ number: 1, changes: [{ kind: 'content', title: ' ' }] }] }, { edits: [{ number: 1, changes: [{ kind: 'content', body: 'A\0B' }] }] }, { edits: [{ number: 1, changes: [{ kind: 'content', body: '\ud800' }] }] }, { edits: [{ number: 1, changes: [{ kind: 'content', title: 'A\nB' }] }] }, { edits: [{ number: 1, changes: [{ kind: 'content', title: 'x'.repeat(201) }] }] }, { edits: [{ number: 1, changes: [{ kind: 'content', body: '', labels: [] }] }] }, { edits: [{ ...good, changes: [...good.changes, { kind: 'content', body: '' }, { kind: 'content', title: 'x' }] }] }, { edits: Array.from({ length: 21 }, (_, i) => ({ ...good, number: i + 1 })) }];
  for (const payload of bad) { const r = await f.send('POST', route + '/preview', payload); assert.equal(r.statusCode, 400, JSON.stringify(payload) + r.body); }
  assert.equal(f.writes().length, 0);
});
test('forty-one total steps and nine steps on one target are rejected rather than truncated', async t => {
  const f = await issueBatchFixture(t, flags), many = Array.from({ length: 9 }, (_, i) => ({ kind: 'label', action: 'add', id: i + 1 }));
  for (const selected of [[{ number: 1, changes: many }], [...Array.from({ length: 5 }, (_, i) => ({ number: i + 1, changes: many.slice(0, 8) })), { number: 6, changes: [commands[0]] }]]) { const r = await f.send('POST', route + '/preview', { edits: selected }); assert.equal(r.statusCode, 400, r.body); } assert.equal(f.writes().length, 0);
});
test('content limits count UTF8 body bytes and allow explicit empty or boundary body values', async t => {
  const f = await issueBatchFixture(t, flags); await preview(f, [{ number: 1, changes: [{ kind: 'content', body: 'x'.repeat(65536), title: '测'.repeat(200) }] }]);
  const r = await f.send('POST', route + '/preview', { edits: [{ number: 1, changes: [{ kind: 'content', body: '测'.repeat(21846) }] }] }); assert.equal(r.statusCode, 413, r.body); assert.equal(f.writes().length, 0);
});
test('static projected binding capacity rejects even an earlier otherwise valid content write before dispatch', async t => {
  const f = await issueBatchFixture(t, flags); f.batch.rows[0].labels = Array.from({ length: 200 }, (_, i) => batchLabel(i + 100));
  const selected = [{ number: 1, changes: [{ kind: 'content', body: '' }, commands[2]] }], r = await f.send('POST', route + '/preview', { edits: selected }); assert.equal(r.statusCode, 413, r.body); assert.equal(f.writes().length, 0); assert.equal(f.batch.rows[0].body, 'PRIVATE-BODY-1');
});
test('complete predicted response budget is checked before a valid small-input plan can commit its first step', async t => {
  const f = await issueBatchFixture(t, flags); for (const row of f.batch.rows.slice(0, 2)) row.labels = Array.from({ length: 20 }, (_, i) => ({ ...batchLabel(i + 100), name: 'x'.repeat(1000) }));
  const selected = [1, 2].map(number => ({ number, changes: [{ kind: 'content', body: 'x'.repeat(60000) }] })); assert.ok(Buffer.byteLength(JSON.stringify({ edits: selected })) < 131072);
  const r = await f.send('POST', route + '/preview', { edits: selected }); assert.equal(r.statusCode, 413, r.body); assert.equal(f.writes().length, 0); assert.equal(f.batch.rows[0].body, 'PRIVATE-BODY-1');
});
test('twenty distinct targets and forty actual operations are supported without a hidden twenty-first target', async t => {
  const f = await issueBatchFixture(t, flags); f.batch.rows = Array.from({ length: 21 }, (_, i) => ({ ...structuredClone(f.batch.rows[0]), id: i + 100, number: i + 1 }));
  const selected = Array.from({ length: 20 }, (_, i) => ({ number: i + 1, changes: [{ kind: 'content', body: '' }, commands[0]] })), r = await f.send('POST', route + '/apply', await confirmed(f, selected));
  assert.equal(r.statusCode, 200, r.body); assert.equal(r.json().results.length, 40); assert.equal(f.writes().length, 40); assert.ok(!f.calls.some(c => c.path.endsWith('/issues/21'))); assert.equal(f.batch.rows[20].body, 'PRIVATE-BODY-1');
});
test('all existing metadata variants compose with per-target content without replacing preserved bindings', async t => {
  const f = await issueBatchFixture(t, flags); f.batch.rows[1].labels.push(batchLabel()); f.batch.rows[1].assignees.push(batchUser()); f.batch.rows[1].milestone = f.batch.milestone;
  const selected = [{ number: 1, changes: [{ kind: 'content', title: 'One' }, commands[2], commands[4], commands[6], commands[0]] }, { number: 2, changes: [{ kind: 'content', title: 'Two' }, commands[3], commands[5], commands[7], commands[1]] }], r = await f.send('POST', route + '/apply', await confirmed(f, selected));
  assert.equal(r.statusCode, 200, r.body); assert.equal(f.writes().length, 9); assert.deepEqual(f.batch.rows[0].labels.map((l: any) => l.id), [7, 8]); assert.deepEqual(f.batch.rows[1].labels.map((l: any) => l.id), [7]); assert.deepEqual(f.batch.rows[0].assignees.map((u: any) => u.id), [1, 2]); assert.deepEqual(f.batch.rows[1].assignees.map((u: any) => u.id), [1]); assert.equal(f.batch.rows[1].milestone, null);
});
test('write archive and unit restrictions apply even to all-noop metadata-only plans', async t => {
  for (const kind of ['read', 'archive', 'unit', 'revoked']) { const f = await issueBatchFixture(t, flags); if (kind === 'read') f.repo.permissions.push = false; if (kind === 'archive') f.repo.archived = true; if (kind === 'unit') f.repo.has_issues = false; if (kind === 'revoked') f.state.denied = true;
    const r = await f.send('POST', route + '/preview', { edits: [{ number: 1, changes: [commands[1]] }] }); assert.equal(r.statusCode, kind === 'read' ? 403 : kind === 'archive' ? 409 : kind === 'unit' ? 422 : 404, r.body); assert.equal(f.writes().length, 0); }
});
test('changed content instruction order or source invalidates a previously confirmed whole plan', async t => {
  for (const kind of ['order', 'content', 'source']) { const f = await issueBatchFixture(t, flags), v = await confirmed(f); if (kind === 'order') v.edits.reverse(); if (kind === 'content') v.edits[0].changes[0].body = 'Another'; if (kind === 'source') f.batch.rows[1].body = 'Concurrent'; const r = await f.send('POST', route + '/apply', v); assert.equal(r.statusCode, 409, r.body); assert.equal(f.writes().length, 0); }
});
test('a later step cannot conceal concurrent changes to earlier selected content', async t => {
  const f = await issueBatchFixture(t, flags), v = await confirmed(f); f.batch.after = () => { if (f.batch.edits === 2) f.batch.rows[1].body = 'PRIVATE-CONCURRENT'; };
  const r = await f.send('POST', route + '/apply', v); assert.equal(r.statusCode, 503, r.body); assert.equal(f.writes().length, 2); assert.equal(f.batch.rows[0].body, 'PRIVATE-BODY-1'); assert.deepEqual(Object.keys(r.json()), ['error']); assert.doesNotMatch(r.body, /PRIVATE|Second/);
});
test('content dispatch failures or mismatched echoes are unknown once only and do not retry or execute later steps', async t => {
  for (const kind of ['status', 'json', 'echo', 'network']) { const f = await issueBatchFixture(t, flags), v = await confirmed(f); f.batch.hook = (p, m) => {
    if (p.endsWith('/issues/2') && m === 'PATCH') { if (kind === 'network') throw Error('PRIVATE'); return kind === 'status' ? new Response(null, { status: 429 }) : kind === 'json' ? new Response('{bad', { status: 201 }) : Response.json({ ...f.batch.rows[1], title: 'Second 测试', body: 'Wrong echo' }, { status: 201 }); }
  }; const r = await f.send('POST', route + '/apply', v); assert.equal(r.statusCode, 503, r.body); assert.equal(f.writes().length, 1); assert.equal(f.batch.rows[1].state, 'open'); assert.equal(f.batch.rows[0].body, 'PRIVATE-BODY-1'); assert.deepEqual(Object.keys(r.json()), ['error']); }
});
test('all operations including candidates are approved before the first content dispatch', async t => {
  const f = await issueBatchFixture(t, flags), selected = [{ number: 1, changes: [{ kind: 'content', body: '' }] }, { number: 2, changes: [{ kind: 'label', action: 'add', id: 8 }] }], v = await confirmed(f, selected); f.batch.label.is_archived = true;
  const r = await f.send('POST', route + '/apply', v); assert.equal(r.statusCode, 422, r.body); assert.equal(f.writes().length, 0); assert.equal(f.batch.rows[0].body, 'PRIVATE-BODY-1');
});
test('strict confirmation CSRF Origin query methods and payload bytes deny before dispatch', async t => {
  const f = await issueBatchFixture(t, flags), v = await confirmed(f); for (const extra of [{ confirm: false }, { nonAtomic: false }, { expectedRevision: 'bad' }, { labels: [] }]) assert.equal((await f.send('POST', route + '/apply', { ...v, ...extra })).statusCode, 400);
  assert.equal((await f.send('POST', route + '/preview?force=true', { edits: edits() })).statusCode, 400); assert.equal((await f.send('GET', route + '/preview')).statusCode, 404); assert.equal((await f.send('HEAD', route + '/preview')).statusCode, 404);
  assert.equal((await f.send('POST', route + '/apply', v, { ...f.headers, origin: 'https://evil.invalid' })).statusCode, 403); assert.equal((await f.send('POST', route + '/apply', v, { ...f.headers, 'x-csrf-token': '' })).statusCode, 403); assert.equal((await f.send('POST', route + '/preview', { padding: 'x'.repeat(131073) })).statusCode, 413); assert.equal(f.writes().length, 0);
});
