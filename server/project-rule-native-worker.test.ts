import test from 'node:test';
import assert from 'node:assert/strict';
import { ProjectFieldRuleWorker, projectFieldRuleFeatures } from './project-field-rule-worker';
import { fieldRuleWorkerFixture, fieldRuleFlags } from './project-field-rule-worker.test-fixture';

const nativeFlags = { ...fieldRuleFlags, WEB_PROJECTS_FIELD_RULE_NATIVE_ACTIONS_ENABLED: 'true' };
function fixture(t: { after(fn: () => void): void }, pull = false) {
  const f = fieldRuleWorkerFixture(t), users = [{ id: 8, login: 'target' }, { id: 9, login: 'manual' }];
  const state = { ids: [] as number[], posts: 0, lose: false, after: undefined as undefined | (() => void), malformed: false, assignable: users, durable: false };
  f.rules[0] = { ...f.rules[0], kind: pull ? 'pull' : 'issue', actions: [], assignee: users[0] };
  if (pull) { f.native.issues[0].issue.kind = 'pull'; for (const b of f.raw.baseline.filter(b => b.kind !== 'project')) b.data = JSON.stringify({ ...JSON.parse(b.data), is_pull: true, ...(b.kind === 'issue' ? { pull_known: true } : {}) }); }
  f.state.row = row => ({ ...row, pull_request: pull ? { url: 'http://127.0.0.1:9999/api/v1/repos/owner/source/pulls/3' } : null, assignees: state.ids.map(id => users.find(u => u.id === id)!) });
  f.state.respond = (u, init) => {
    if (u.pathname.endsWith('/assignees')) return Response.json(state.assignable);
    if (u.pathname.endsWith('/membership/reliable')) { const target = Number(u.searchParams.get('target_id')); return Response.json({ ...f.native, target_id: target, issues: f.native.issues.filter(i => i.issue.id === target || f.native.members.some(m => m.issue_id === i.issue.id)) }, { headers: { 'X-Gitea-Project-Membership': 'guarded-v1', 'X-Gitea-Project-Membership-Access': 'unit-v1', 'Cache-Control': 'no-store, private' } }); }
    if (!u.pathname.endsWith('/assignee/reliable')) return;
    assert.equal(init?.method, 'POST'); state.posts++;
    const request = JSON.parse(String(init?.body)), pending = f.fields.pendingFieldRule(f.scope)!;
    assert.equal(pending?.status, 'applied'); assert.deepEqual(request, { expected_revision: pending.assignment!.expected_revision, member_id: 7, target_id: 10, assignee_id: 8, assignee_login: 'target' }); state.durable = true;
    const applied = state.ids.length === 0;
    if (applied) {
      state.ids = [8]; f.native.issues[0].updated_unix = 102; f.native.revision = 'f'.repeat(64);
      const before = JSON.parse([...f.raw.events].reverse().find(e => e.kind.startsWith('issue.'))?.after_data ?? f.raw.baseline.find(b => b.kind === 'issue')!.data), after = { ...before, assignee_ids: [8] };
      f.raw.events.push({ key: 'e'.repeat(64), kind: 'issue.updated', project_id: 0, issue_id: 10, before_data: JSON.stringify(before), after_data: JSON.stringify(after), observed_unix: 102 });
    }
    state.after?.(); if (state.lose) throw Error('response lost after commit');
    return Response.json({ capability: 'project-assignee-empty-v1', member_id: 7, assignee_id: 8, assignee_login: 'target', applied, assignee_ids: state.ids, membership: { ...f.native, target_id: 10 } }, { headers: { 'X-Gitea-Project-Assignee': state.malformed ? 'old' : 'empty-v1', 'Cache-Control': 'no-store, private' } });
  };
  const close = () => { const before = JSON.parse(f.raw.baseline.find(b => b.kind === 'issue')!.data), after = { ...before, is_closed: true, closed_unix: 101 }; f.native.issues[0].issue.state = 'closed'; f.raw.events = [{ key: 'd'.repeat(64), kind: 'issue.updated', project_id: 0, issue_id: 10, before_data: JSON.stringify(before), after_data: JSON.stringify(after), observed_unix: 101 }]; };
  const worker = new ProjectFieldRuleWorker(f.adapter, f.events, f.fields, 1, 2, f.access, projectFieldRuleFeatures(nativeFlags));
  return { ...f, worker, action: state, close };
}

test('native actions are independent strict default-off and require field rules', () => {
  assert.throws(() => projectFieldRuleFeatures({ WEB_PROJECTS_FIELD_RULE_NATIVE_ACTIONS_ENABLED: 'yes' }));
  assert.throws(() => projectFieldRuleFeatures({ WEB_PROJECTS_FIELD_RULE_NATIVE_ACTIONS_ENABLED: 'true' }));
});

test('native flag off rejects enabling or ticking even unmatched stored native rules, but permits pause', async t => {
  const f = fixture(t), off = new ProjectFieldRuleWorker(f.adapter, f.events, f.fields, 1, 2, f.access, projectFieldRuleFeatures(fieldRuleFlags));
  await assert.rejects(off.configure(0, 1, f.rules, true), (e: any) => e.code === 'PROJECT_FIELD_RULE_NATIVE_ACTIONS_DISABLED'); assert.equal(f.fields.fieldRulePolicy(f.scope), undefined);
  await f.worker.configure(0, 1, f.rules, true); await assert.rejects(off.tick(), (e: any) => e.code === 'PROJECT_FIELD_RULE_NATIVE_ACTIONS_DISABLED'); assert.equal(f.action.posts, 0);
  assert.equal((await off.configure(1, 1, f.rules, false)).enabled, false); assert.equal((await off.tick()).state, 'disabled');
});

for (const pull of [false, true]) test(`${pull ? 'PR' : 'Issue'} close persists native-only intent before one POST, proves exact own feed append and creates no fake history`, async t => {
  const f = fixture(t, pull), h = f.fields.history(f.scope); await f.worker.configure(0, 1, f.rules, true); f.close();
  assert.equal((await f.worker.tick()).effect, 'verified'); assert.deepEqual(f.action.ids, [8]); assert.equal(f.action.posts, 1); assert.equal(f.action.durable, true); assert.equal(f.fields.pendingFieldRule(f.scope), undefined); assert.deepEqual(f.fields.history(f.scope), h);
  assert.equal((await f.worker.tick()).effect, 'ignored'); assert.equal((await f.worker.tick()).state, 'idle'); assert.equal(f.action.posts, 1);
});

test('preexisting manual assignee is preserved with no invented native event', async t => {
  const f = fixture(t); f.action.ids = [9]; const b = f.raw.baseline.find(b => b.kind === 'issue')!; b.data = JSON.stringify({ ...JSON.parse(b.data), assignee_ids: [9] }); await f.worker.configure(0, 1, f.rules, true); f.close();
  assert.equal((await f.worker.tick()).effect, 'verified'); assert.deepEqual(f.action.ids, [9]); assert.equal(f.raw.events.length, 1); assert.equal(f.action.posts, 1);
});

test('current assignable exact identity is required before consuming native or mixed effect', async t => {
  const f = fixture(t); f.rules[0].actions = [{ fieldId: f.id, mode: 'fill-missing', value: 5 }]; await f.worker.configure(0, 1, f.rules, true); f.close(); f.action.assignable = [{ id: 8, login: 'renamed' }];
  await assert.rejects(f.worker.tick()); assert.equal(f.action.posts, 0); assert.equal(f.fields.fieldRulePolicy(f.scope)!.after, 0); assert.equal(f.fields.revision(f.scope), 1);
});

test('lost native response leaves durable UNKNOWN and restored/restarted worker cannot redispatch; flag-off closed archive ack is read-only', async t => {
  const f = fixture(t); await f.worker.configure(0, 1, f.rules, true); f.close(); f.action.lose = true; assert.equal((await f.worker.tick()).state, 'unknown'); assert.deepEqual(f.action.ids, [8]); const p = f.fields.pendingFieldRule(f.scope)!;
  const off = new ProjectFieldRuleWorker(f.adapter, f.events, f.fields, 1, 2, f.access, projectFieldRuleFeatures(fieldRuleFlags));
  assert.equal((await f.worker.tick()).state, 'unknown'); assert.equal(f.action.posts, 1); f.native.project!.is_closed = true; f.repo.archived = true; f.native.repository_archived = true; f.native.members = [];
  await off.configure(1, 1, f.rules, false); const n = f.state.requests.length, h = f.fields.history(f.scope), ack = await off.acknowledge(p.key, 1, 2, true);
  assert.equal(ack.status, 'acknowledged'); assert.deepEqual(ack.assignment, p.assignment); assert.deepEqual(ack.resolution!.assignment, { assigneeIds: [8], memberPresent: false }); assert.equal(ack.resolution!.originalAuthorizationCertified, false); assert.deepEqual(f.fields.history(f.scope), h); assert.ok(f.state.requests.slice(n).every(p => p.startsWith('GET '))); assert.equal(f.action.posts, 1);
});

test('post-intent policy pause stops dispatch and leaves UNKNOWN instead of retrying', async t => {
  const f = fixture(t); await f.worker.configure(0, 1, f.rules, true); f.close(); let paused = false;
  f.state.hook = () => { if (!paused && f.fields.pendingFieldRule(f.scope)) { paused = true; const p = f.fields.fieldRulePolicy(f.scope)!; f.fields.configureFieldRules(f.scope, p.revision, 1, { ...p, enabled: false }); } };
  assert.equal((await f.worker.tick()).state, 'unknown'); assert.equal(f.action.posts, 0); assert.equal(f.fields.pendingFieldRule(f.scope)!.status, 'unknown');
});

for (const variant of ['extra-fact', 'assignee-ABA', 'field-drift', 'unit-revoked', 'bad-response', 'no-feed-proof']) test(`native ${variant} after dispatch cannot certify and never retries`, async t => {
  const f = fixture(t); await f.worker.configure(0, 1, f.rules, true); f.close(); f.action.malformed = variant === 'bad-response';
  f.action.after = () => {
    if (variant === 'extra-fact') { const e = f.raw.events.at(-1)!; f.raw.events.push({ ...e, key: 'f'.repeat(64), before_data: e.after_data, after_data: JSON.stringify({ ...JSON.parse(e.after_data), time_estimate: 120 }) }); }
    if (variant === 'assignee-ABA') { const e = f.raw.events.at(-1)!; f.raw.events.push({ ...e, key: 'f'.repeat(64), before_data: e.after_data, after_data: e.before_data }, { ...e, key: '1'.repeat(64) }); }
    if (variant === 'field-drift') f.fields.values(f.scope, 1, { id: 10, number: 3, kind: 'issue' }, { [f.id]: 9 });
    if (variant === 'unit-revoked') f.native.projects_write = false;
    if (variant === 'no-feed-proof') f.raw.events.pop();
  };
  assert.equal((await f.worker.tick()).state, 'unknown'); const p = f.fields.pendingFieldRule(f.scope)!; assert.equal(p.status, 'unknown'); assert.equal(f.action.posts, 1); f.action.after = undefined; f.native.projects_write = true;
  assert.equal((await f.worker.tick()).state, 'unknown'); assert.equal(f.action.posts, 1); if (['extra-fact', 'assignee-ABA', 'field-drift', 'no-feed-proof'].includes(variant)) assert.deepEqual(p.assignmentResult?.assigneeIds, [8]);
});

test('actual decoded member-added supports one native assignment with field effect in same durable receipt', async t => {
  const f = fixture(t), member = f.native.members[0], baseline = f.raw.baseline.pop()!; f.native.members = []; f.rules[0].trigger = 'member-added'; f.rules[0].actions = [{ fieldId: f.id, mode: 'fill-missing', value: 5 }];
  await f.worker.configure(0, 1, f.rules, true); f.native.members = [member]; f.raw.events = [{ key: 'd'.repeat(64), kind: 'membership.created', project_id: 2, issue_id: 10, before_data: 'null', after_data: baseline.data, observed_unix: 101 }];
  assert.equal((await f.worker.tick()).effect, 'verified'); assert.equal(f.action.posts, 1); assert.equal(f.fields.get(f.scope).cards[10].values[f.id], 5); assert.equal(f.fields.history(f.scope).events.at(-1)!.source!.ruleIds![0], f.rules[0].id);
});

test('actual decoded reopen native trigger does not require a new member or fabricate closed trigger', async t => {
  const f = fixture(t), b = f.raw.baseline.find(b => b.kind === 'issue')!; b.data = JSON.stringify({ ...JSON.parse(b.data), is_closed: true, closed_unix: 100 }); f.native.issues[0].issue.state = 'closed'; f.rules[0].trigger = 'reopened';
  await f.worker.configure(0, 1, f.rules, true); const before = JSON.parse(b.data); f.native.issues[0].issue.state = 'open'; f.raw.events = [{ key: 'd'.repeat(64), kind: 'issue.updated', project_id: 0, issue_id: 10, before_data: b.data, after_data: JSON.stringify({ ...before, is_closed: false, closed_unix: 0 }), observed_unix: 101 }];
  assert.equal((await f.worker.tick()).effect, 'verified'); assert.equal(f.action.posts, 1);
});

for (const conflict of [false, true]) test(`actual closed+merged PR rules ${conflict ? 'conflict before any partial effect' : 'deduplicate same native assignee'}`, async t => {
  const f = fixture(t, true); f.rules.push({ ...f.rules[0], id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', trigger: 'merged', assignee: conflict ? { id: 9, login: 'manual' } : f.rules[0].assignee });
  await f.worker.configure(0, 1, f.rules, true); f.close(); f.raw.events[0].after_data = JSON.stringify({ ...JSON.parse(f.raw.events[0].after_data), has_merged: true, merged_unix: 101 });
  if (conflict) { await assert.rejects(f.worker.tick(), (e: any) => e.code === 'PROJECT_FIELD_RULE_CONFLICT'); assert.equal(f.action.posts, 0); assert.equal(f.fields.fieldRulePolicy(f.scope)!.after, 0); assert.equal(f.fields.pendingFieldRule(f.scope), undefined); }
  else { assert.equal((await f.worker.tick()).effect, 'verified'); assert.equal(f.action.posts, 1); }
});

test('current assignee readback drift after valid proof preserves proof as UNKNOWN without overwriting manual value', async t => {
  const f = fixture(t); await f.worker.configure(0, 1, f.rules, true); f.close();
  f.state.hook = p => { if (p.endsWith('/issues/3') && f.action.posts > 0) f.action.ids = [9]; };
  assert.equal((await f.worker.tick()).state, 'unknown'); const pending = f.fields.pendingFieldRule(f.scope)!; assert.equal(pending.assignmentResult!.applied, true); assert.deepEqual(pending.assignmentResult!.assigneeIds, [8]); assert.deepEqual(f.action.ids, [9]); assert.equal(f.action.posts, 1);
  f.state.hook = undefined; assert.equal((await f.worker.tick()).state, 'unknown'); assert.equal(f.action.posts, 1);
});
