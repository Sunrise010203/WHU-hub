import test from 'node:test';
import assert from 'node:assert/strict';
import type { MembershipEdit } from '../shared/project-membership';
import { PortalError } from './domain';
import { membershipExecutionFixture } from './project-membership-execution.test-fixture';
import { membershipOperation } from './project-membership-store';

const denied = (fn: () => Promise<unknown>) => assert.rejects(fn, e => e instanceof PortalError && !/PRIVATE/.test(e.message));
const unknown = (fn: () => Promise<unknown>) => assert.rejects(fn, e => e instanceof PortalError && e.code === 'PROJECT_MEMBERSHIP_OUTCOME_UNKNOWN');
test('membership preview is read-only exact proof and single is the same ordered native batch execution', async t => {
  const f = membershipExecutionFixture(); t.after(() => f.store.close());
  const preview = await f.service.preview({ edits: f.edits }); assert.equal(preview.complete, true); assert.equal(preview.nonAtomic, true); assert.deepEqual(preview.willChange, [true]); assert.equal(f.posts.length, 0);
  const input = await f.confirmation(), result = await f.service.apply(input); assert.equal(result.state, 'completed'); assert.equal(result.steps[0].status, 'verified');
  assert.deepEqual(f.posts[0], { operation: 'attach', target_id: 13, position: { unassigned: true, column_id: 0 }, expected_revision: preview.contexts[0].revision });
  assert.equal(f.model.members.find(m => m.issue_id === 13)!.unassigned, true); assert.ok(f.audits.includes('membership.operation.observed'));
  assert.equal((await f.service.apply(input)).state, 'completed'); assert.equal(f.posts.length, 1); await denied(() => f.service.apply({ ...input, expectedRevision: 'c'.repeat(64) }));
});
test('membership batch advances only confirmed own mutations with exact live revisions and real 20-member selection', async t => {
  const f = membershipExecutionFixture(); t.after(() => f.store.close()); const edits: MembershipEdit[] = Array.from({ length: 20 }, (_, i) => ({ operation: 'attach', targetId: i + 13, position: { unassigned: true, columnId: 0 } }));
  const input = await f.confirmation(edits), result = await f.service.apply(input); assert.equal(result.state, 'completed'); assert.equal(f.posts.length, 20); assert.ok(result.steps.every((s: any) => s.status === 'verified'));
  assert.equal(new Set(f.posts.map(p => p.expected_revision)).size, 20); assert.equal(f.model.members.length, 23);
  await denied(() => f.service.preview({ edits: [...edits, { operation: 'detach', targetId: 40 }] }));
});
test('membership batch combines Issue PR place detach exact reorder and explicit column deletion without absorbing external state', async t => {
  const f = membershipExecutionFixture(); t.after(() => f.store.close()); const edits: MembershipEdit[] = [{ operation: 'place', targetId: 12, position: { unassigned: false, columnId: 5 } }, { operation: 'detach', targetId: 11 }, { operation: 'reorder', columnId: 5, issueIds: [12, 10] }, { operation: 'delete-column', columnId: 6, position: { unassigned: true, columnId: 0 } }];
  const input = await f.confirmation(edits), result = await f.service.apply(input); assert.equal(result.state, 'completed'); assert.equal(f.posts.length, 4); assert.deepEqual(f.model.members.map(m => [m.issue_id, m.sorting]), [[10, '1'], [12, '0']]); assert.equal(f.model.other_memberships[0].project_id, 9);
});
test('membership final Project deletion re-reads original detached endpoints and other-project memberships instead of trusting missing', async t => {
  const f = membershipExecutionFixture(); t.after(() => f.store.close()); const before = structuredClone([...f.nodes.values()]), input = await f.confirmation([{ operation: 'delete-project' }]);
  const result = await f.service.apply(input); assert.equal(result.state, 'completed'); assert.equal(f.model.exists, false); assert.deepEqual([...f.nodes.values()], before);
  for (const id of [10, 11, 12]) assert.ok(f.gets.includes(id)); assert.equal(f.model.other_memberships.length, 1);
});
test('membership known unchanged steps do not dispatch, but empty changes and stale confirmations never claim intent', async t => {
  const f = membershipExecutionFixture(); t.after(() => f.store.close()); const edits: MembershipEdit[] = [{ operation: 'detach', targetId: 13 }, { operation: 'place', targetId: 12, position: { unassigned: true, columnId: 0 } }, { operation: 'attach', targetId: 14, position: { unassigned: true, columnId: 0 } }];
  const result = await f.service.apply(await f.confirmation(edits)); assert.deepEqual(result.steps.map((s: any) => s.status), ['unchanged', 'unchanged', 'verified']); assert.equal(f.posts.length, 1);
  const nothing = await f.confirmation([{ operation: 'detach', targetId: 13 }]); await denied(() => f.service.apply(nothing)); assert.equal(f.store.get(nothing.operationId), undefined);
  const stale = await f.confirmation([{ operation: 'detach', targetId: 10 }]); f.nodes.get(10)!.content_sha256 = 'c'.repeat(64); await denied(() => f.service.apply(stale)); assert.equal(f.store.get(stale.operationId), undefined);
});
test('membership lost response stays UNKNOWN with native applied state and duplicate UUID never retries', async t => {
  const f = membershipExecutionFixture(); t.after(() => f.store.close()); const input = await f.confirmation(); f.state.drop = true; await unknown(() => f.service.apply(input));
  assert.equal(f.model.members.some(m => m.issue_id === 13), true); assert.equal(membershipOperation(f.store.get(input.operationId)!).state, 'unknown');
  const read = await f.service.operation(input.operationId); assert.equal(read.operation.state, 'unknown'); assert.equal(read.current[0].members.some((m: any) => m.issue_id === 13), true);
  assert.equal((await f.service.apply(input)).state, 'unknown'); assert.equal(f.posts.length, 1);
});
test('membership partial failure retains verified prefix then unknown and untouched suffix, with no resume or compensation', async t => {
  const f = membershipExecutionFixture(); t.after(() => f.store.close()); const edits: MembershipEdit[] = [13, 14, 15].map(targetId => ({ operation: 'attach', targetId, position: { unassigned: true, columnId: 0 } }));
  const input = await f.confirmation(edits); f.state.rejectAt = 2; await unknown(() => f.service.apply(input));
  assert.deepEqual(membershipOperation(f.store.get(input.operationId)!).steps.map(s => s.status), ['verified', 'unknown', 'not_dispatched']); assert.equal(f.posts.length, 2);
  assert.equal((await f.service.apply(input)).state, 'unknown'); assert.equal(f.posts.length, 2);
});
test('membership after-write drift of native content rank other membership permission or current actor is UNKNOWN, not accepted after state', async t => {
  for (const mode of ['body', 'rank', 'other', 'unit', 'token', 'malformed']) {
    const f = membershipExecutionFixture(); t.after(() => f.store.close()); const input = await f.confirmation();
    f.state.afterPost = () => { if (mode === 'body') f.nodes.get(10)!.content_sha256 = 'c'.repeat(64); if (mode === 'rank') f.model.members[0].sorting = '999'; if (mode === 'other') f.model.other_memberships = []; if (mode === 'unit') f.model.projects_write = false; if (mode === 'token') f.identity.accessToken = 'PRIVATE-ROTATED'; }; if (mode === 'malformed') f.state.malformed = true;
    await unknown(() => f.service.apply(input)); assert.equal(f.store.get(input.operationId)!.state, 'unknown'); assert.equal(f.posts.length, 1);
  }
});
test('membership deleted Project response cannot conceal changed former endpoint or other membership', async t => {
  for (const mode of ['body', 'other']) {
    const f = membershipExecutionFixture(); t.after(() => f.store.close()); const input = await f.confirmation([{ operation: 'delete-project' }]);
    f.state.afterPost = () => { if (mode === 'body') f.nodes.get(10)!.content_sha256 = 'c'.repeat(64); else f.model.other_memberships = []; };
    await unknown(() => f.service.apply(input)); assert.equal(f.store.get(input.operationId)!.state, 'unknown'); assert.equal(f.model.exists, false); assert.equal(f.posts.length, 1);
  }
});
test('membership authorization or audit failure before claim stops with no native request, durable claim interruption remains unknown', async t => {
  for (const claimed of [false, true]) {
    const f = membershipExecutionFixture(); t.after(() => f.store.close()); const input = await f.confirmation();
    f.state.before = event => { if (event === (claimed ? 'membership.step.dispatching' : 'membership.step.started')) throw Error('Synthetic audit interruption'); };
    if (claimed) await unknown(() => f.service.apply(input)); else await assert.rejects(() => f.service.apply(input));
    assert.equal(f.posts.length, 0); assert.equal(f.store.get(input.operationId)!.state, claimed ? 'unknown' : 'stopped');
  }
});
test('membership current read-only recovery rejects actor origin project and revoked read, not Projects write downgrade', async t => {
  const f = membershipExecutionFixture(); t.after(() => f.store.close()); const input = await f.confirmation(); f.state.drop = true; await unknown(() => f.service.apply(input));
  f.model.projects_write = false; assert.equal((await f.service.operation(input.operationId)).operation.state, 'unknown');
  f.identity.user.id++; await denied(() => f.service.operation(input.operationId)); f.identity.user.id--; f.state.denied = true; await denied(() => f.service.operation(input.operationId)); f.state.denied = false;
  f.adapter.config.giteaUrl = 'http://127.0.0.1:9998'; await denied(() => f.service.operation(input.operationId));
});
