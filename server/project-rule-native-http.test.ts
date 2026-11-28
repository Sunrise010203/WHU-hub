import test from 'node:test';
import assert from 'node:assert/strict';
import { fieldRuleHTTPFixture } from './project-field-rule-http.test-fixture';
import { membershipContextFixture } from './project-membership-native.test-fixture';

test('public native rule configuration is separately gated and never dispatches; strict rule payload rejects credentials', async t => {
  const off = await fieldRuleHTTPFixture(t), rules = [{ ...off.rules[0], actions: [], assignee: { id: 4, login: 'writer' } }];
  let r = await off.send('POST', '/configure', off.input({ rules })); assert.equal(r.statusCode, 503, r.body); assert.equal(r.json().error.code, 'PROJECT_FIELD_RULE_NATIVE_ACTIONS_DISABLED'); assert.equal(off.fields.fieldRulePolicy(off.scope), undefined);
  const f = await fieldRuleHTTPFixture(t, { WEB_PROJECTS_FIELD_RULE_NATIVE_ACTIONS_ENABLED: 'true' }), n = f.state.requests.length;
  for (const assignee of [{ id: 4, login: 'writer', token: 'PRIVATE' }, { login: 'writer' }, { id: 4, login: 'writer ' }, null]) { r = await f.send('POST', '/configure', f.input({ rules: [{ ...rules[0], assignee }] })); assert.equal(r.statusCode, 422, r.body); }
  r = await f.send('POST', '/configure', f.input({ rules })); assert.equal(r.statusCode, 200, r.body); assert.deepEqual(r.json().policy.rules, rules); assert.deepEqual((await f.send('GET')).json().policy.rules, rules);
  assert.equal(f.fields.pendingFieldRule(f.scope), undefined); assert.equal((await f.send('POST', '/tick', {})).statusCode, 404); assert.ok(f.state.requests.slice(n).every(p => p.startsWith('GET ')));
});

for (const kind of ['issue', 'pull'] as const) test(`public native ${kind} UNKNOWN can pause and acknowledge current full set after member left with native flag off`, async t => {
  const f = await fieldRuleHTTPFixture(t); let r = await f.send('POST', '/configure', f.input()); assert.equal(r.statusCode, 200, r.body); const p = f.fields.fieldRulePolicy(f.scope)!, rules = [{ ...f.rules[0], kind, actions: [], assignee: { id: 4, login: 'writer' } }];
  const policy = f.fields.configureFieldRules(f.scope, 1, 1, { ...p, rules }), assignment = { expected_revision: 'a'.repeat(64), member_id: 7, target_id: 10, assignee_id: 4, assignee_login: 'writer', number: 3, kind };
  const receipt = f.fields.applyFieldRuleEvent(f.scope, policy, 1, { key: 'd'.repeat(64), ordinal: policy.after + 1, nativeRevision: 'a'.repeat(64), assignment }, { id: 10, number: 3, kind }, rules[0].trigger, () => {}).receipt; f.fields.finishFieldRule(f.scope, receipt, false);
  f.repo.archived = true; f.native.project!.is_closed = true;
  const issue = membershipContextFixture(10).issues.find(i => i.issue.id === 10)!; issue.issue.number = 3; issue.issue.kind = kind; let wrongKind = false, changed = false;
  f.state.respond = u => {
    if (u.pathname.endsWith('/membership/reliable') && u.searchParams.get('target_id') === '10') return Response.json({ ...f.native, repository_archived: true, target_id: 10, issues: [issue] }, { headers: { 'X-Gitea-Project-Membership': 'guarded-v1', 'X-Gitea-Project-Membership-Access': 'unit-v1', 'Cache-Control': 'no-store, private' } });
    if (u.pathname.endsWith('/issues/3')) return Response.json({ id: changed ? 11 : 10, number: 3, pull_request: (kind === 'pull') !== wrongKind ? {} : null, assignees: [{ id: 9, login: 'manual' }, { id: 4, login: 'writer' }] });
  };
  r = await f.send('POST', '/configure', f.input({ rules, enabled: false })); assert.equal(r.statusCode, 200, r.body); const status = (await f.send('GET')).json(); assert.equal(status.pending.status, 'unknown'); assert.deepEqual(status.pending.assignment, assignment);
  const ack = { actorId: 4, confirm: true, eventKey: receipt.key, fieldRevision: 1, ruleRevision: 3 }, h = f.fields.history(f.scope), n = f.state.requests.length;
  wrongKind = true; assert.equal((await f.send('POST', '/acknowledge', ack)).statusCode, 409); wrongKind = false; changed = true; assert.equal((await f.send('POST', '/acknowledge', ack)).statusCode, 409); changed = false;
  r = await f.send('POST', '/acknowledge', ack); assert.equal(r.statusCode, 200, r.body); assert.equal(r.json().repeatsEffect, false); assert.equal(r.json().originalAuthorizationCertified, false); assert.deepEqual(r.json().receipt.assignment, assignment); assert.deepEqual(r.json().receipt.resolution.assignment, { assigneeIds: [4, 9], memberPresent: false }); assert.deepEqual(f.fields.history(f.scope), h); assert.ok(f.state.requests.slice(n).every(p => p.startsWith('GET ')));
});
