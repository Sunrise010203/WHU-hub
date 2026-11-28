import test from 'node:test';
import assert from 'node:assert/strict';
import { PortalError } from './domain';
import { membershipEdits, membershipSnapshot, advanceMembership } from './project-membership-plan';
import { membershipContextFixture, membershipRowFixture } from './project-membership-native.test-fixture';

const unassigned = { unassigned: true as const, columnId: 0 as const };
const denied = (fn: () => unknown) => assert.throws(fn, e => e instanceof PortalError && !/PRIVATE/.test(e.message));

test('native membership input preserves exact ordered operations and rejects unknown duplicate or over-limit choices', () => {
  const edits = [{ operation: 'attach', targetId: 13, position: { ...unassigned } }, { operation: 'place', targetId: 12, position: { unassigned: false, columnId: 5 } }, { operation: 'detach', targetId: 10 }, { operation: 'reorder', columnId: 6, issueIds: [] }, { operation: 'delete-project' }];
  assert.deepEqual(membershipEdits(edits), edits);
  for (const raw of [null, [], [{ operation: 'attach', targetId: 13 }], [{ operation: 'detach', targetId: 0 }], [{ operation: 'delete-project', extra: true }], [{ operation: 'attach', targetId: 13, position: { unassigned: true, columnId: 5 } }], [{ operation: 'reorder', columnId: 5, issueIds: [10, 10] }], [edits[0], edits[0]], [{ operation: 'reorder', columnId: 5, issueIds: [] }, { operation: 'delete-column', columnId: 5, position: unassigned }], [edits[4], edits[2]], Array.from({ length: 21 }, (_, i) => ({ operation: 'detach', targetId: i + 1 }))]) denied(() => membershipEdits(raw));
  const copy = membershipEdits(edits); (edits[0].position as any).columnId = 99; assert.equal((copy[0] as any).position.columnId, 0);
});

test('native prediction distinguishes true unassigned attach place detach and never changes protected endpoint content', () => {
  const c = membershipContextFixture(), before = membershipSnapshot([c]);
  const added = advanceMembership(before, { operation: 'attach', targetId: 13, position: unassigned }); assert.equal(added.willChange, true);
  assert.deepEqual(added.state.core.members.find(m => m.issue_id === 13), membershipRowFixture(0, 13, null));
  assert.deepEqual(added.state.endpoints, before.endpoints); assert.equal(before.core.members.length, 3);
  const placed = advanceMembership(before, { operation: 'place', targetId: 12, position: { unassigned: false, columnId: 5 } });
  assert.deepEqual(placed.state.core.members[2], membershipRowFixture(3, 12, 5, '1'));
  const detached = advanceMembership(before, { operation: 'detach', targetId: 10 }); assert.equal(detached.willChange, true); assert.equal(detached.state.core.members.length, 2); assert.deepEqual(detached.state.endpoints, before.endpoints);
  assert.equal(advanceMembership(before, { operation: 'detach', targetId: 13 }).willChange, false);
  assert.equal(advanceMembership(before, { operation: 'place', targetId: 12, position: unassigned }).willChange, false);
  denied(() => advanceMembership(before, { operation: 'place', targetId: 13, position: unassigned }));
});

test('native prediction rejects exhausted int64 rank without Number rounding and requires exact complete column order', () => {
  const c = membershipContextFixture(); c.members[0].sorting = '9223372036854775807'; const before = membershipSnapshot([c]);
  denied(() => advanceMembership(before, { operation: 'attach', targetId: 13, position: { unassigned: false, columnId: 5 } }));
  const ordered = advanceMembership(before, { operation: 'reorder', columnId: 5, issueIds: [11, 10] }); assert.equal(ordered.willChange, true); assert.deepEqual(ordered.state.core.members.slice(0, 2).map(m => m.sorting), ['1', '0']);
  for (const ids of [[10], [10, 10], [10, 12], [10, 11, 13]]) denied(() => advanceMembership(before, { operation: 'reorder', columnId: 5, issueIds: ids }));
  const low = membershipContextFixture(); low.members[0].sorting = '-9223372036854775808'; low.members[1].sorting = '-9007199254740993';
  assert.equal(advanceMembership(membershipSnapshot([low]), { operation: 'attach', targetId: 13, position: { unassigned: false, columnId: 5 } }).state.core.members.at(-1)!.sorting, '-9007199254740992');
});

test('native column deletion predicts exact rank and stable row-ID order plus explicit default transfer or true unassigned', () => {
  const c = membershipContextFixture(); c.members.push(membershipRowFixture(4, 13, 6, '9007199254740993')); const before = membershipSnapshot([c]);
  const moved = advanceMembership(before, { operation: 'delete-column', columnId: 5, position: { unassigned: false, columnId: 6 } });
  assert.deepEqual(moved.state.core.members.slice(0, 2).map(m => [m.column_id, m.sorting]), [[6, '9007199254740994'], [6, '9007199254740995']]);
  assert.equal(moved.state.core.columns.length, 1); assert.equal(moved.state.core.columns[0].default, true); assert.deepEqual(moved.state.endpoints, before.endpoints);
  const cleared = advanceMembership(before, { operation: 'delete-column', columnId: 5, position: unassigned });
  assert.ok(cleared.state.core.members.slice(0, 2).every(m => m.unassigned && m.column_id === null && m.sorting === '0'));
  denied(() => advanceMembership(before, { operation: 'delete-column', columnId: 5, position: { unassigned: false, columnId: 5 } }));
});

test('Project deletion preserves original endpoint identities and other memberships for independent post-delete verification', () => {
  const c = membershipContextFixture(); c.other_memberships = [{ ...membershipRowFixture(4, 10, null), project_id: 9 }];
  const before = membershipSnapshot([c]), deleted = advanceMembership(before, { operation: 'delete-project' }); assert.equal(deleted.willChange, true);
  assert.equal(deleted.state.core.exists, false); assert.equal(deleted.state.core.project, null); assert.deepEqual(deleted.state.core.members, []); assert.deepEqual(deleted.state.core.columns, []);
  assert.deepEqual(deleted.state.endpoints, before.endpoints); denied(() => advanceMembership(deleted.state, { operation: 'detach', targetId: 10 }));
});

test('native snapshot refuses conflicting overlapping proof content or other memberships across selections', () => {
  for (const mode of ['proof', 'body', 'rank', 'other']) {
    const a = membershipContextFixture(13), b = membershipContextFixture(14);
    if (mode === 'proof') b.projects_write = false; if (mode === 'body') b.issues[0].content_sha256 = 'c'.repeat(64); if (mode === 'rank') b.members[0].sorting = '1';
    if (mode === 'other') b.other_memberships = [{ ...membershipRowFixture(4, 10, null), project_id: 9 }];
    denied(() => membershipSnapshot([a, b]));
  }
});
