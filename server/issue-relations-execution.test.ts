import test from 'node:test';
import assert from 'node:assert/strict';
import { PortalError } from './domain';
import type { RelationEdit } from '../shared/issue-relations';
import { relationExecutionFixture } from './issue-relations.test-fixture';

const code = (name: string) => (e: unknown) => e instanceof PortalError && e.code === name && !/PRIVATE|peer|owner/.test(e.message);
const edit = (number: number, targetId: number, type: RelationEdit['type'] = 'related', operation: RelationEdit['operation'] = 'add'): RelationEdit => ({ kind: number === 4 ? 'pull' : 'issue', number, targetId, type, operation });

test('typed relation single operations use exact native payload for all three types and repeated UUID never redispatches', async t => {
  for (const type of ['parent', 'duplicate', 'related'] as const) {
    const f = relationExecutionFixture(); t.after(() => f.store.close()); const selected = [edit(1, 2, type)], input = await f.confirmation(selected);
    assert.equal(f.posts.length, 0); const result = await f.service.apply(input); assert.equal(result.state, 'completed'); assert.deepEqual(result.steps.map(s => s.status), ['verified']);
    assert.deepEqual(Object.keys(f.posts[0]).sort(), ['expected_revision', 'number', 'operation', 'target_id', 'type']); assert.equal(f.posts[0].type, type);
    assert.deepEqual(await f.service.apply(input), result); assert.equal(f.posts.length, 1); assert.doesNotMatch(JSON.stringify(f.audits), /PRIVATE/);
  }
});

test('typed ordered batch advances inbound parent progress and all typed edges on other selected sources without absorbing external changes', async t => {
  const f = relationExecutionFixture(); t.after(() => f.store.close()); f.edges.add('related:3:4');
  const edits = [edit(1, 3, 'parent'), edit(3, 2, 'parent'), edit(4, 3), edit(4, 1, 'duplicate')];
  const input = await f.confirmation(edits), result = await f.service.apply(input); assert.deepEqual(result.steps.map(s => s.status), ['verified', 'verified', 'unchanged', 'verified']); assert.equal(f.posts.length, 3);
  assert.deepEqual([...f.edges].sort(), ['duplicate:4:1', 'parent:1:3', 'parent:3:2', 'related:3:4']);
  const read = await f.service.operation(input.operationId); assert.deepEqual(read.current[1].children, { open: 1, closed: 0, total: 1 });
});

test('typed batch handles reverse canonical related removal and explicit reparenting without implicit transfer', async t => {
  const f = relationExecutionFixture(); t.after(() => f.store.close()); f.edges.add('related:1:4'); f.edges.add('parent:1:3');
  const result = await f.service.apply(await f.confirmation([edit(4, 1, 'related', 'remove'), edit(1, 3, 'parent', 'remove'), edit(1, 2, 'parent')]));
  assert.equal(result.state, 'completed'); assert.deepEqual([...f.edges], ['parent:1:2']);
  await assert.rejects(() => f.service.preview({ edits: [edit(1, 3), edit(3, 1)] }), code('INVALID_ISSUE_RELATIONS')); assert.equal(f.posts.length, 3);
});

test('typed batch derives closed PR child progress in other selected source contexts', async t => {
  const f = relationExecutionFixture(); t.after(() => f.store.close()); f.nodes.get(4)!.state = 'closed';
  const input = await f.confirmation([edit(4, 1, 'parent'), edit(1, 3)]); await f.service.apply(input);
  assert.deepEqual((await f.service.operation(input.operationId)).current[1].children, { open: 0, closed: 1, total: 1 });
});

test('typed preview requires source write and type-specific target authority and denies either archive even for no-ops', async t => {
  for (const mode of ['source-read', 'target-read', 'source-archive', 'target-archive', 'self', 'changed', 'noop']) {
    const f = relationExecutionFixture(); t.after(() => f.store.close()); const input = await f.confirmation();
    if (mode === 'source-read') f.repos.get(10)!.permissions.write = false;
    if (mode === 'target-read') f.repos.get(20)!.permissions.write = false;
    if (mode === 'source-archive') f.repos.get(10)!.archived = true;
    if (mode === 'target-archive') f.repos.get(20)!.archived = true;
    if (mode === 'self') input.edits[0].targetId = 1;
    if (mode === 'changed') f.nodes.get(2)!.state = 'closed';
    if (mode === 'noop') f.edges.add('related:1:2');
    await assert.rejects(() => f.service.apply(input)); assert.equal(f.posts.length, 0, mode);
  }
  const f = relationExecutionFixture(); t.after(() => f.store.close()); f.repos.get(20)!.permissions.write = false;
  assert.equal((await f.service.apply(await f.confirmation([edit(1, 2, 'duplicate')]))).state, 'completed');
  await assert.rejects(() => f.service.preview({ edits: [edit(1, 2, 'parent')] })); assert.equal(f.posts.length, 1);
});

test('typed inputs reject unknown fields invalid UUID duplicate edges and 21 selections before dispatch while 20 distinct edges execute completely', async t => {
  const f = relationExecutionFixture(); t.after(() => f.store.close()); const input = await f.confirmation();
  for (const bad of [{ ...input, confirm: false }, { ...input, nonAtomic: false }, { ...input, force: true }, { ...input, operationId: 'invalid' }, { ...input, edits: [] }, { ...input, edits: [...f.edits, ...f.edits] }, { ...input, edits: [{ ...f.edits[0], type: 'dependency' }] }, { ...input, edits: [{ ...f.edits[0], extra: true }] }, { ...input, edits: Array(21).fill(f.edits[0]) }]) await assert.rejects(() => f.service.apply(bad));
  assert.equal(f.posts.length, 0);
  for (let id = 5; id < 25; id++) f.nodes.set(id, { ...f.nodes.get(1)!, id, number: id, title: 'PRIVATE-' + id });
  const edits = Array.from({ length: 20 }, (_, i) => edit(1, i + 5)); const result = await f.service.apply(await f.confirmation(edits)); assert.equal(result.state, 'completed'); assert.equal(f.posts.length, 20); assert.equal(f.edges.size, 20);
});

test('typed response loss malformed response revocation and unexpected graph or state retain UNKNOWN and stop remaining steps', async t => {
  for (const mode of ['loss', 'malformed', 'revoke', 'graph', 'state', 'audit']) {
    const f = relationExecutionFixture(); t.after(() => f.store.close()); const input = await f.confirmation([edit(1, 2), edit(3, 2)]);
    if (mode === 'malformed') f.state.malformed = true;
    f.state.afterPost = () => { if (mode === 'loss') throw Error('Synthetic response loss'); if (mode === 'revoke') f.denied.add(20); if (mode === 'graph') f.edges.add('parent:4:1'); if (mode === 'state') f.nodes.get(2)!.state = 'closed'; };
    if (mode === 'audit') f.state.before = event => { if (event === 'relation.step.observed') throw Error('Synthetic audit failure'); };
    await assert.rejects(() => f.service.apply(input), code('ISSUE_RELATIONS_OUTCOME_UNKNOWN')); assert.equal(f.posts.length, 1, mode); assert.ok(f.edges.has('related:1:2'));
    const record = f.store.get(input.operationId)!; assert.equal(record.state, 'unknown'); assert.deepEqual(record.steps.map(s => s.status), ['unknown', 'not_dispatched']);
    f.denied.clear(); f.state.malformed = false; const read = await f.service.operation(input.operationId); assert.equal(read.operation.state, 'unknown');
    await f.service.apply(input); assert.equal(f.posts.length, 1);
  }
});

test('typed upstream rejection preserves applied prefix as verified and uncertain step as unknown without continuation', async t => {
  const f = relationExecutionFixture(); t.after(() => f.store.close()); const input = await f.confirmation([edit(1, 3, 'parent'), edit(3, 2, 'parent'), edit(4, 1)]); f.state.rejectPostAt = 2;
  await assert.rejects(() => f.service.apply(input), code('ISSUE_RELATIONS_OUTCOME_UNKNOWN')); assert.equal(f.posts.length, 2); assert.deepEqual([...f.edges], ['parent:1:3']);
  assert.deepEqual(f.store.get(input.operationId)!.steps.map(s => s.status), ['verified', 'unknown', 'not_dispatched']); await f.service.apply(input); assert.equal(f.posts.length, 2);
});

test('typed late pre-dispatch changes stop before forwarding and never use earlier success as permission to continue', async t => {
  for (const later of [false, true]) {
    const f = relationExecutionFixture(); t.after(() => f.store.close()); const input = await f.confirmation([edit(1, 2), edit(3, 2)]); let starts = 0;
    f.state.before = event => { if (event === 'relation.step.started' && ++starts === (later ? 2 : 1)) f.nodes.get(2)!.title = 'PRIVATE-CHANGED'; };
    await assert.rejects(() => f.service.apply(input)); assert.equal(f.posts.length, later ? 1 : 0); assert.equal(f.store.get(input.operationId)!.state, 'stopped');
  }
});

test('typed operation recovery requires current read actor and every endpoint but never attributes an existing edge to an unknown operation', async t => {
  const f = relationExecutionFixture(); t.after(() => f.store.close()); const input = await f.confirmation(); f.state.afterPost = () => { throw Error('lost'); }; await assert.rejects(() => f.service.apply(input));
  f.repos.get(10)!.permissions.write = false; f.repos.get(20)!.permissions.write = false;
  const read = await f.service.operation(input.operationId); assert.equal(read.operation.state, 'unknown'); assert.equal(read.current[0].relations.length, 1);
  f.denied.add(20); await assert.rejects(() => f.service.operation(input.operationId)); f.denied.clear(); f.identity.user.id = 9; await assert.rejects(() => f.service.operation(input.operationId)); assert.equal(f.posts.length, 1);
});
