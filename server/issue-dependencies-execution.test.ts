import test from 'node:test';
import assert from 'node:assert/strict';
import { PortalError } from './domain';
import { dependencyExecutionFixture } from './issue-dependencies.test-fixture';

const code = (name: string) => (e: unknown) => e instanceof PortalError && e.code === name && !/PRIVATE|peer|owner/.test(e.message);

test('dependency single preview and ordinary writer apply one exact native mutation and repeated operation never redispatches', async t => {
  const f = dependencyExecutionFixture(); t.after(() => f.store.close()); const p = await f.service.preview({ edits: f.edits }); assert.equal(p.items[0].willChange, true); assert.equal(f.posts.length, 0);
  const input = await f.confirmation(), result = await f.service.apply(input); assert.equal(result.state, 'completed'); assert.deepEqual(result.steps.map(s => s.status), ['verified']); assert.equal(f.posts.length, 1);
  assert.deepEqual(Object.keys(f.posts[0]).sort(), ['dependency_id', 'expected_revision', 'number', 'operation']); assert.equal(f.posts[0].operation, 'add');
  assert.deepEqual(await f.service.apply(input), result); assert.equal(f.posts.length, 1); assert.doesNotMatch(JSON.stringify(f.audits), /PRIVATE/);
});

test('dependency batch advances only its own known changes, including another selected source blocks and explicit no-ops', async t => {
  const f = dependencyExecutionFixture(); t.after(() => f.store.close()); f.edges.add('3:2');
  const edits = [{ kind: 'issue' as const, number: 1, dependencyId: 3, operation: 'add' as const }, { kind: 'issue' as const, number: 3, dependencyId: 2, operation: 'add' as const }, { kind: 'pull' as const, number: 4, dependencyId: 1, operation: 'add' as const }];
  const input = await f.confirmation(edits), result = await f.service.apply(input); assert.deepEqual(result.steps.map(s => s.status), ['verified', 'unchanged', 'verified']); assert.equal(f.posts.length, 2); assert.deepEqual([...f.edges].sort(), ['1:3', '3:2', '4:1']);
});

test('dependency changed confirmation, policies, readonly writers and malformed selections reject with zero dispatch', async t => {
  for (const mode of ['changed', 'readonly', 'archive', 'policy', 'cross', 'self', 'noop']) {
    const f = dependencyExecutionFixture(); t.after(() => f.store.close()); const input = await f.confirmation();
    if (mode === 'changed') f.nodes.get(2)!.state = 'closed'; if (mode === 'readonly') f.repos.get(10)!.permissions.write = false; if (mode === 'archive') f.repos.get(10)!.archived = true;
    if (mode === 'policy') f.state.dependenciesEnabled = false; if (mode === 'cross') f.state.crossRepositoryEnabled = false; if (mode === 'self') input.edits[0].dependencyId = 1;
    if (mode === 'noop') f.edges.add('1:2');
    await assert.rejects(() => f.service.apply(input)); assert.equal(f.posts.length, 0, mode);
  }
  const f = dependencyExecutionFixture(); t.after(() => f.store.close()); const input = await f.confirmation();
  for (const bad of [{ ...input, confirm: false }, { ...input, nonAtomic: false }, { ...input, force: true }, { ...input, edits: [f.edits[0], f.edits[0]] }, { ...input, operationId: 'invalid' }, { ...input, edits: Array(21).fill(f.edits[0]) }]) await assert.rejects(() => f.service.apply(bad)); assert.equal(f.posts.length, 0);
});

test('dependency native response loss malformed reply and actual post-commit revocation persist UNKNOWN and stop later selected steps', async t => {
  for (const mode of ['loss', 'malformed', 'revoke', 'late-graph', 'audit']) {
    const f = dependencyExecutionFixture(); t.after(() => f.store.close()); const edits = [...f.edits, { ...f.edits[0], number: 3 }], input = await f.confirmation(edits);
    if (mode === 'malformed') f.state.malformed = true;
    f.state.afterPost = () => { if (mode === 'loss') throw Error('Synthetic response loss'); if (mode === 'revoke') f.denied.add(20); if (mode === 'late-graph') f.edges.add('4:1'); };
    if (mode === 'audit') f.state.before = event => { if (event === 'dependency.step.observed') throw Error('Synthetic audit failure'); };
    await assert.rejects(() => f.service.apply(input), code('ISSUE_DEPENDENCIES_OUTCOME_UNKNOWN')); assert.equal(f.posts.length, 1, mode); assert.ok(f.edges.has('1:2'));
    const record = f.store.get(input.operationId)!; assert.equal(record.state, 'unknown'); assert.deepEqual(record.steps.map(s => s.status), ['unknown', 'not_dispatched']);
    f.denied.clear(); const read = await f.service.operation(input.operationId); assert.equal(read.operation.state, 'unknown'); assert.ok(read.current[0].dependencies.some(n => n.id === 2));
    await f.service.apply(input); assert.equal(f.posts.length, 1, mode);
  }
});

test('dependency started audit mutations fail before dispatch and earlier actual success is not absorbed as permission to continue', async t => {
  for (const later of [false, true]) {
    const f = dependencyExecutionFixture(); t.after(() => f.store.close()); const edits = [...f.edits, { ...f.edits[0], number: 3 }], input = await f.confirmation(edits); let starts = 0;
    f.state.before = event => { if (event === 'dependency.step.started' && ++starts === (later ? 2 : 1)) f.nodes.get(2)!.title = 'PRIVATE-EXTERNAL'; };
    await assert.rejects(() => f.service.apply(input)); assert.equal(f.posts.length, later ? 1 : 0); assert.equal(f.store.get(input.operationId)!.state, 'stopped');
    if (later) assert.deepEqual(f.store.get(input.operationId)!.steps.map(x => x.status), ['verified', 'not_dispatched']);
  }
});

test('dependency operation lookup requires current actor and every endpoint access and never attributes a current edge to an unknown operation', async t => {
  const f = dependencyExecutionFixture(); t.after(() => f.store.close()); const input = await f.confirmation(); f.state.afterPost = () => { throw Error('lost'); }; await assert.rejects(() => f.service.apply(input));
  f.repos.get(10)!.permissions.write = false; const read = await f.service.operation(input.operationId); assert.equal(read.operation.state, 'unknown'); assert.equal(read.current[0].dependencies.length, 1);
  f.denied.add(20); await assert.rejects(() => f.service.operation(input.operationId)); f.denied.clear(); f.identity.user.id = 9; await assert.rejects(() => f.service.operation(input.operationId)); assert.equal(f.posts.length, 1);
});
