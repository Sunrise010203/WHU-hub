import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from './app';
import { batchFlags, batchRoute, commands, issueBatchFixture, batchLabel, batchUser, batchMilestone } from './issue-batch.test-fixture';

test('batch is strictly independently default-off and never enables old metadata or write modules', async t => {
  const f = await issueBatchFixture(t, {}); for (const suffix of ['/preview', '/apply']) assert.equal((await f.send('POST', batchRoute + suffix, {})).statusCode, 503);
  await assert.rejects(createApp({ env: { MODE: 'demo', WEB_ISSUE_BATCH_ENABLED: 'yes' }, staticRoot: false }), /WEB_ISSUE_BATCH_ENABLED/);
  const on = await issueBatchFixture(t); await on.preview(); assert.equal((await on.send('GET', '/labels')).statusCode, 503); assert.equal(on.writes().length, 0);
});
for (const [index, change] of commands.entries()) test(`batch explicit operation ${index} previews and applies in requested order without unrelated changes`, async t => {
  const f = await issueBatchFixture(t), rows = f.batch.rows;
  for (const row of rows.slice(0, 2)) { if (index === 1) row.state = 'closed'; if (index === 3) row.labels.push(batchLabel()); if (index === 5) row.assignees.push(batchUser()); if (index === 7) row.milestone = batchMilestone(); }
  const preserved = structuredClone(rows[2]), s = await f.preview(change, [2, 1]); assert.deepEqual(s.items.map((r: any) => [r.number, r.willChange]), [[2, true], [1, true]]); assert.match(s.revision, /^[a-f0-9]{64}$/);
  assert.doesNotMatch(JSON.stringify(s), /PRIVATE|email|https?:|assets|projects/);
  const r = await f.apply(await f.input(change, [2, 1])); assert.equal(r.statusCode, 200, r.body); assert.deepEqual(r.json().results, [{ number: 2, status: 'changed' }, { number: 1, status: 'changed' }]);
  assert.equal(f.writes().length, 2); assert.ok(f.writes()[0].path.includes('/issues/2')); assert.deepEqual(rows[2], preserved);
  for (const row of rows.slice(0, 2)) { assert.ok(row.labels.some((l: any) => l.id === 7)); assert.ok(row.assignees.some((u: any) => u.id === 1)); assert.equal(row.body, 'PRIVATE-BODY-' + row.number); assert.equal(row.title, 'Title ' + row.number); }
  assert.equal(r.headers['cache-control'], 'no-store, private'); assert.ok(r.json().snapshot.items.every((i: any) => !i.willChange));
});
test('mixed no-ops are explicitly skipped without native dispatch, all-noop apply is rejected', async t => {
  const f = await issueBatchFixture(t); f.batch.rows[0].state = 'closed'; const r = await f.apply(await f.input()); assert.equal(r.statusCode, 200, r.body);
  assert.deepEqual(r.json().results, [{ number: 1, status: 'unchanged' }, { number: 2, status: 'changed' }]); assert.equal(f.writes().length, 1);
  assert.equal((await f.apply(await f.input())).statusCode, 422); assert.equal(f.writes().length, 1);
});
test('selection and change input are exact bounded non-coercing and require explicit confirmation', async t => {
  const f = await issueBatchFixture(t), v = { numbers: [1, 2], change: commands[0] };
  for (const patch of [{ numbers: [] }, { numbers: [1, 1] }, { numbers: ['1'] }, { numbers: [0] }, { numbers: [Number.MAX_SAFE_INTEGER + 1] }, { numbers: Array.from({ length: 21 }, (_, i) => i + 1) }, { change: { kind: 'state', state: 'merged' } }, { change: { kind: 'label', action: 'replace', id: 8 } }, { change: { kind: 'assignee', action: 'add', id: '2' } }, { change: { kind: 'milestone', id: 0 } }, { change: { kind: 'milestone' } }, { change: { kind: 'state', state: 'closed', force: true } }, { repoId: 99 }]) assert.equal((await f.send('POST', batchRoute + '/preview', { ...v, ...patch })).statusCode, 400);
  const good = await f.input(); for (const patch of [{ confirm: false }, { nonAtomic: false }, { expectedRevision: 'BAD' }, { resume: true }]) assert.equal((await f.apply({ ...good, ...patch })).statusCode, 400); assert.equal(f.writes().length, 0);
});
test('current writer nonarchive known Issue unit required even to preview and even when all rows unchanged', async t => {
  for (const kind of ['read', 'archive', 'unit', 'unknown', 'revoked']) { const f = await issueBatchFixture(t); if (kind === 'read') f.repo.permissions.push = false; if (kind === 'archive') f.repo.archived = true; if (kind === 'unit') f.repo.has_issues = false; if (kind === 'unknown') delete f.repo.has_issues; if (kind === 'revoked') f.state.denied = true;
    const r = await f.send('POST', batchRoute + '/preview', { numbers: [1], change: commands[1] }); assert.equal(r.statusCode, kind === 'read' ? 403 : kind === 'archive' ? 409 : kind === 'unit' ? 422 : kind === 'revoked' ? 404 : 502); assert.equal(f.writes().length, 0); }
});
test('PR alias wrong repository duplicate native ID and malformed issue never become a partial batch', async t => {
  for (const kind of ['pull', 'repo', 'duplicate', 'number', 'utf8', 'state']) { const f = await issueBatchFixture(t), row = f.batch.rows[1]; if (kind === 'pull') row.pull_request = {}; if (kind === 'repo') row.repository.id = 99; if (kind === 'duplicate') row.id = f.batch.rows[0].id; if (kind === 'number') row.number = 99; if (kind === 'utf8') row.body = '\ud800'; if (kind === 'state') row.state = 'unknown';
    const r = await f.send('POST', batchRoute + '/preview', { numbers: [1, 2], change: commands[0] }); assert.equal(r.statusCode, kind === 'pull' || kind === 'number' ? 404 : 502, kind + r.body); assert.doesNotMatch(r.body, /PRIVATE|Title/); assert.equal(f.writes().length, 0); }
});
test('candidate provenance unsupported labels and unavailable assignee fail before writes', async t => {
  for (const kind of ['labelId', 'exclusive', 'archived', 'scope', 'assignee', 'duplicateUser', 'milestoneId']) { const f = await issueBatchFixture(t); let change = commands[2]; if (kind === 'labelId') f.batch.label.id = 99; if (kind === 'exclusive') f.batch.label.exclusive = true; if (kind === 'archived') f.batch.label.is_archived = true; if (kind === 'scope') f.batch.label.name = 'group::target'; if (kind === 'assignee') { change = commands[4]; f.batch.users = [batchUser(1)]; } if (kind === 'duplicateUser') { change = commands[4]; f.batch.users.push(batchUser()); } if (kind === 'milestoneId') { change = commands[6]; f.batch.milestone.id = 99; }
    const r = await f.send('POST', batchRoute + '/preview', { numbers: [1, 2], change }); assert.equal(r.statusCode, ['exclusive', 'archived', 'scope'].includes(kind) ? 422 : kind === 'assignee' ? 404 : 502, kind + r.body); assert.equal(f.writes().length, 0); }
});
test('remove assignee uses current bound login even if no longer in assignable catalog', async t => {
  const f = await issueBatchFixture(t); f.batch.rows[0].assignees.push(batchUser()); f.batch.rows[1].assignees.push(batchUser()); f.batch.users = [batchUser(1)];
  const r = await f.apply(await f.input(commands[5])); assert.equal(r.statusCode, 200, r.body); assert.equal(f.writes().length, 2); assert.deepEqual(f.writes()[0].body, { assignees: ['member'] });
});
test('capacity invalid native bytes statuses and failures are not fake empty complete selections', async t => {
  for (const kind of ['body', 'labels', 'users', 'bytes', 'empty', 'status', 'response']) { const f = await issueBatchFixture(t); let change = commands[0]; if (kind === 'body') f.batch.rows[0].body = 'x'.repeat(65537); if (kind === 'labels') f.batch.rows[0].labels = Array.from({ length: 201 }, (_, i) => batchLabel(i + 10)); if (kind === 'users') { change = commands[4]; f.batch.users = Array.from({ length: 501 }, (_, i) => ({ ...batchUser(), id: i + 1, login: 'u' + i })); }
    f.batch.hook = p => p.endsWith('/issues/1') ? kind === 'bytes' ? new Response(new Uint8Array([255])) : kind === 'empty' ? new Response(null, { status: 200 }) : kind === 'status' ? new Response(null, { status: 202 }) : kind === 'response' ? new Response(' '.repeat(1048577)) : undefined : undefined;
    const r = await f.send('POST', batchRoute + '/preview', { numbers: [1, 2], change }); assert.equal(r.statusCode, ['body', 'labels', 'users', 'response'].includes(kind) ? 413 : 502, kind + r.body); assert.equal(f.writes().length, 0); }
});
test('late selected body or candidate changes discard complete observations and stale confirmations', async t => {
  for (const kind of ['body', 'candidate']) { const f = await issueBatchFixture(t), change = kind === 'candidate' ? commands[2] : commands[0]; let n = 0; f.batch.hook = p => { if (p.endsWith('/issues/1') && ++n === 2) { if (kind === 'body') f.batch.rows[1].body = 'PRIVATE-CHANGED'; else f.batch.label.name = 'renamed'; } };
    const r = await f.send('POST', batchRoute + '/preview', { numbers: [1, 2], change }); assert.equal(r.statusCode, 409, r.body); assert.doesNotMatch(r.body, /PRIVATE/); assert.equal(f.writes().length, 0); }
  const f = await issueBatchFixture(t), v = await f.input(); f.batch.rows[1].title = 'Changed'; assert.equal((await f.apply(v)).statusCode, 409); assert.equal(f.writes().length, 0);
});
test('each dispatch preserves exact minimal operation fields and no native URLs are followed', async t => {
  const f = await issueBatchFixture(t); f.batch.rows[0].html_url = 'https://example.invalid/not-fetched'; const r = await f.apply(await f.input()); assert.equal(r.statusCode, 200, r.body);
  assert.ok(f.writes().every(w => w.method === 'PATCH' && JSON.stringify(w.body) === '{"state":"closed"}')); assert.ok(f.calls.every(c => !c.path.includes('not-fetched')));
});
test('any dispatched status malformed response or network failure is unknown503 and never retried', async t => {
  for (const kind of ['200', '403', '404', '422', '429', '500', 'json', 'utf8', 'network']) { const f = await issueBatchFixture(t), v = await f.input(); f.batch.hook = (p, m) => { if (p.endsWith('/issues/1') && m === 'PATCH') { if (kind === 'network') throw Error('PRIVATE'); return new Response(kind === 'json' ? '{bad' : kind === 'utf8' ? new Uint8Array([255]) : null, { status: /^\d/.test(kind) ? Number(kind) : 201 }); } };
    const r = await f.apply(v); assert.equal(r.statusCode, 503, kind + r.body); assert.equal(r.json().error.code, 'ISSUE_BATCH_UNCERTAIN'); assert.equal(f.writes().length, 1); assert.doesNotMatch(r.body, /PRIVATE|Title/); }
});
test('actual successful prefix followed by revocation downgrade or unit disable stops all remaining dispatches', async t => {
  for (const kind of ['revoked', 'read', 'unit', 'actor', 'archive']) { const f = await issueBatchFixture(t), v = await f.input(); f.batch.after = () => { if (kind === 'revoked') f.state.denied = true; if (kind === 'read') f.repo.permissions.push = false; if (kind === 'unit') f.repo.has_issues = false; if (kind === 'actor') f.state.actor = 3; if (kind === 'archive') f.repo.archived = true; };
    const r = await f.apply(v); assert.equal(r.statusCode, 503, kind + r.body); assert.equal(f.writes().length, 1); assert.equal(f.batch.rows[0].state, 'closed'); assert.equal(f.batch.rows[1].state, 'open'); assert.doesNotMatch(r.body, /PRIVATE|Title/); }
});
test('unexpected preserved content or earlier item change after successful write is unknown and stops later items', async t => {
  for (const kind of ['body', 'label', 'second', 'early']) { const f = await issueBatchFixture(t), v = await f.input(); f.batch.after = () => { if (kind === 'body') f.batch.rows[0].body = 'PRIVATE-CHANGED'; if (kind === 'label') f.batch.rows[0].labels = []; if (kind === 'second') f.batch.rows[1].title = 'PRIVATE-CHANGED'; if (kind === 'early' && f.batch.edits === 2) f.batch.rows[0].state = 'open'; };
    const r = await f.apply(v); assert.equal(r.statusCode, 503, kind + r.body); assert.equal(f.writes().length, kind === 'early' ? 2 : 1); assert.doesNotMatch(r.body, /PRIVATE|Title/); }
});
test('strict HTTP CSRF query body limit anonymous and maintenance never dispatch batches', async t => {
  const f = await issueBatchFixture(t), v = await f.input(); assert.equal((await f.send('POST', batchRoute + '/preview?repo=10', v)).statusCode, 400);
  assert.equal((await f.send('POST', batchRoute + '/apply', v, { ...f.headers, 'x-csrf-token': '' })).statusCode, 403); assert.equal((await f.send('GET', batchRoute + '/preview')).statusCode, 404);
  assert.equal((await f.send('POST', batchRoute + '/preview', { numbers: [1], change: commands[0], padding: 'x'.repeat(20000) })).statusCode, 413);
  const m = await issueBatchFixture(t, { ...batchFlags, MAINTENANCE_MODE: 'true' }); assert.equal((await m.send('POST', batchRoute + '/preview', {})).statusCode, 503); assert.equal(f.writes().length, 0);
});


test('native metadata aliases must be consistent across selected rows and current target source', async t => {
  for (const kind of ['label', 'user', 'login', 'candidate']) {
    const f = await issueBatchFixture(t); if (kind === 'label') f.batch.rows[1].labels[0].name = 'different'; if (kind === 'user') f.batch.rows[1].assignees[0].login = 'renamed'; if (kind === 'login') f.batch.rows[1].assignees = [{ ...batchUser(1), id: 99 }]; if (kind === 'candidate') f.batch.rows[1].labels.push({ ...batchLabel(), name: 'stale' });
    const r = await f.send('POST', batchRoute + '/preview', { numbers: [1, 2], change: commands[2] }); assert.equal(r.statusCode, 502, kind + r.body); assert.equal(f.writes().length, 0);
  }
});
test('complete portal snapshot budget includes projected metadata and the final response envelope', async t => {
  const f = await issueBatchFixture(t); for (const row of f.batch.rows) row.labels = Array.from({ length: 140 }, (_, i) => ({ ...batchLabel(i + 10), name: 'x'.repeat(1000) }));
  const r = await f.send('POST', batchRoute + '/preview', { numbers: [1, 2], change: commands[0] }); assert.equal(r.statusCode, 413, r.body); assert.equal(f.writes().length, 0);
});
test('exact twenty explicitly selected Issues are supported without selecting a twenty-first implicit row', async t => {
  const f = await issueBatchFixture(t); f.batch.rows = Array.from({ length: 21 }, (_, i) => ({ ...structuredClone(f.batch.rows[0]), id: 100 + i, number: i + 1 })); const s = await f.preview(commands[0], Array.from({ length: 20 }, (_, i) => i + 1)); assert.equal(s.items.length, 20); assert.equal(s.complete, true); assert.ok(!f.calls.some(c => c.path.endsWith('/issues/21')));
});


test('batch confirmation revision binds repository visibility and owner identity across separate preview and apply requests', async t => {
  for (const kind of ['visibility', 'owner']) {
    const f = await issueBatchFixture(t), v = await f.input(); if (kind === 'visibility') f.repo.private = false; else f.repo.owner.id = 99;
    const r = await f.apply(v); assert.equal(r.statusCode, 409, r.body); assert.equal(f.writes().length, 0);
  }
});
