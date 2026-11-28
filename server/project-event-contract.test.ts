import test from 'node:test';
import assert from 'node:assert/strict';
import { parseProjectEventPage, type MemberFact, type IssueFact } from './project-event-contract';
import { eventSelection, eventResponse, projectEventPageFixture, issueEventFact } from './project-event.test-fixture';

test('event decoder produces typed facts and preserves full signed int64 ranks without rounding', () => {
  const page = projectEventPageFixture(); page.baseline[2].data = page.baseline[2].data.replace('"sorting":0', '"sorting":9223372036854775807').replace('"time_estimate":60', '"time_estimate":-9223372036854775808');
  const value = parseProjectEventPage(eventResponse(page), eventSelection);
  assert.equal((value.baseline[2].fact as MemberFact).sorting, '9223372036854775807'); assert.equal((value.baseline[2].fact as MemberFact).time_estimate, '-9223372036854775808'); assert.equal((value.events[0].after as IssueFact).is_closed, true);
});
test('event decoder requires successful guarded byte response and exact cache proof', () => {
  for (const edit of [(r: any) => r.status = 201, (r: any) => r.headers.delete('x-gitea-project-events'), (r: any) => r.headers.set('cache-control', 'public'), (r: any) => r.data = JSON.stringify(projectEventPageFixture()), (r: any) => r.data = projectEventPageFixture()]) { const r = eventResponse(); edit(r); assert.throws(() => parseProjectEventPage(r, eventSelection)); }
});
test('event decoder binds actor repository epoch coverage and exact initial versus continuation', () => {
  for (const edit of [{ actor_id: 8 }, { repository_id: 2 }, { capability: 'old-v1' }, { baseline_present: false }, { epoch: 'bad' }, { coverage_observed_unix: 0 }, { sequence: 1 }]) assert.throws(() => parseProjectEventPage(eventResponse({ ...projectEventPageFixture(), ...edit }), eventSelection));
  const page = projectEventPageFixture(); assert.throws(() => parseProjectEventPage(eventResponse(page), { ...eventSelection, cursor: page.next_cursor, epoch: page.epoch, coverageObservedUnix: 100 }));
  page.baseline_present = false; page.baseline = []; const s = { ...eventSelection, cursor: page.next_cursor, epoch: page.epoch, coverageObservedUnix: 100 };
  assert.doesNotThrow(() => parseProjectEventPage(eventResponse(page), s));
  for (const edit of [{ epoch: 'B'.repeat(26) }, { coverage_observed_unix: 99 }]) assert.throws(() => parseProjectEventPage(eventResponse({ ...page, ...edit }), s));
});
test('event decoder rejects duplicate keys outer and inert nested facts, invalid UTF8 and fractional rounded identity', () => {
  const r = eventResponse(), raw = r.data.toString();
  for (const data of [Buffer.from(raw.replace('"actor_id":4', '"actor_id":4,"actor_id":4')), Buffer.from(raw.replace('"actor_id":4', '"actor_id":4.0000000000000001')), Buffer.from([0xff])]) assert.throws(() => parseProjectEventPage({ ...r, data }, eventSelection));
  const p = projectEventPageFixture(); p.events[0].after_data = p.events[0].after_data.replace('"id":10', '"id":10,"id":10'); assert.throws(() => parseProjectEventPage(eventResponse(p), eventSelection));
});
test('event decoder rejects unknown fields, kinds, bad transition shapes and identical before-after', () => {
  for (const edit of [{ kind: 'issue.future' }, { kind: 'column.imported' }, { before_data: 'null' }, { after_data: 'null' }, { before_data: projectEventPageFixture().events[0].after_data }, { sequence: 2 }, { observed_unix: 0 }]) { const p = projectEventPageFixture(); Object.assign(p.events[0], edit); assert.throws(() => parseProjectEventPage(eventResponse(p), eventSelection)); }
  for (const edit of [{ kind: 'issue.created', before_data: 'null', after_data: JSON.stringify(issueEventFact()) }, { kind: 'issue.imported', before_data: 'null' }, { kind: 'issue.deleted', after_data: 'null' }]) { const p = projectEventPageFixture(); Object.assign(p.events[0], edit); assert.doesNotThrow(() => parseProjectEventPage(eventResponse(p), eventSelection)); }
});
test('event decoder rejects foreign or mismatched identities and impossible personal project projection', () => {
  for (const edit of [{ repo_id: 2 }, { id: 11 }, { index: 4 }, { is_pull: true }, { has_merged: true }, { assignee_ids: [5, 5] }, { assignee_ids: [6, 5] }, { unknown: true }]) { const p = projectEventPageFixture(); p.events[0].after_data = JSON.stringify({ ...JSON.parse(p.events[0].after_data), ...edit }); assert.throws(() => parseProjectEventPage(eventResponse(p), eventSelection)); }
  for (const edit of [{ owner_id: 4 }, { type: 1 }]) { const p = projectEventPageFixture(); p.baseline[0].data = JSON.stringify({ ...JSON.parse(p.baseline[0].data), ...edit }); assert.throws(() => parseProjectEventPage(eventResponse(p), eventSelection)); }
});
test('event decoder requires complete unique baseline relationships and does not invent Issue knowledge', () => {
  for (const change of [(p: any) => p.baseline.pop(), (p: any) => p.baseline.splice(0, 1), (p: any) => p.baseline.splice(1, 1), (p: any) => p.baseline.push(p.baseline[0]), (p: any) => p.baseline[2].data = p.baseline[2].data.replace('"issue_known":true', '"issue_known":false'), (p: any) => p.baseline[2].data = p.baseline[2].data.replace('"issue_index":3', '"issue_index":4')]) {
    const p = projectEventPageFixture(); change(p); if (p.baseline.length === 2 && p.baseline[0].kind === 'project' && p.baseline[1].kind === 'issue') assert.doesNotThrow(() => parseProjectEventPage(eventResponse(p), eventSelection)); else assert.throws(() => parseProjectEventPage(eventResponse(p), eventSelection));
  }
});
test('event decoder bounds raw page arrays and nested int64s without truncating or treating empty as caught up', () => {
  const p = projectEventPageFixture(); p.events = []; p.caught_up = false; assert.equal(parseProjectEventPage(eventResponse(p), eventSelection).caught_up, false);
  for (const edit of [{ events: Array(101).fill(projectEventPageFixture().events[0]) }, { baseline: Array(10001).fill(p.baseline[0]) }, { next_cursor: 'not+base64' }, { next_cursor: 'A'.repeat(2049) }]) assert.throws(() => parseProjectEventPage(eventResponse({ ...p, ...edit }), eventSelection));
  p.baseline[2].data = p.baseline[2].data.replace('"sorting":0', '"sorting":9223372036854775808'); assert.throws(() => parseProjectEventPage(eventResponse(p), eventSelection));
  for (const raw of ['"0"', '0.0', '0e0', '-0', 'null']) { const p = projectEventPageFixture(); p.baseline[2].data = p.baseline[2].data.replace('"sorting":0', '"sorting":' + raw); assert.throws(() => parseProjectEventPage(eventResponse(p), eventSelection)); }
});
