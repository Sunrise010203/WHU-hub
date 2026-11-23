import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from './app';
import { fieldRuleHTTPFixture, fieldRuleHTTPFlags } from './project-field-rule-http.test-fixture';

test('field rule HTTP defaults closed, authenticates first and GET/HEAD do not consume or dispatch', async t => {
  const off = await fieldRuleHTTPFixture(t, { WEB_PROJECTS_FIELD_RULES_CONFIG_ENABLED: 'false' }); assert.equal((await off.send('GET', '', undefined, {})).statusCode, 401); assert.equal((await off.send('GET')).statusCode, 503); assert.equal(existsSync(off.files.events), false);
  const f = await fieldRuleHTTPFixture(t), before = f.fields.history(f.scope), r = await f.send('GET'); assert.equal(r.statusCode, 200, r.body); assert.equal(r.json().actorId, 4); assert.equal(r.json().workerManagedExternally, true); assert.equal(r.json().policy, undefined); assert.equal((await f.send('HEAD')).body, ''); assert.deepEqual(f.fields.history(f.scope), before); assert.equal(f.state.requests.filter(s => s.includes('/events/reliable') || s.startsWith('POST /api')).length, 0);
});

test('field rule HTTP configures typed current actor policy with double CAS and pauses closed archived Project', async t => {
  const f = await fieldRuleHTTPFixture(t); let r = await f.send('POST', '/configure', f.input()); assert.equal(r.statusCode, 200, r.body); assert.equal(r.json().policy.actor, 4); assert.deepEqual(r.json().policy.rules, f.rules);
  for (const extra of [{ revision: 0 }, { fieldRevision: 99 }]) { r = await f.send('POST', '/configure', f.input(extra)); assert.equal(r.statusCode, 409, r.body); }
  f.native.project!.is_closed = true; f.repo.archived = true; r = await f.send('POST', '/configure', f.input({ enabled: false })); assert.equal(r.statusCode, 200, r.body); assert.equal(r.json().policy.enabled, false); assert.equal(f.fields.revision(f.scope), 1); assert.equal(f.fields.pendingFieldRule(f.scope), undefined); assert.ok(f.state.requests.every(s => !s.startsWith('POST /api')));
});

test('field rule HTTP rejects strict input, unknown keys, credentials, duplicates, invalid UTF8 and CSRF', async t => {
  const f = await fieldRuleHTTPFixture(t);
  for (const extra of [{ confirm: false }, { actorId: 9 }, { token: 'SECRET' }, { enabled: 'true' }, { rules: [] }, { rules: [{ ...f.rules[0], script: 'evil()' }] }, { rules: [{ ...f.rules[0], actions: [{ fieldId: f.fieldId, mode: 'fill-missing', value: 'bad number' }] }] }]) { const r = await f.send('POST', '/configure', f.input(extra)); assert.ok([400, 403].includes(r.statusCode), r.body); }
  for (const body of ['{"revision":0,"revision":0}', Buffer.from([0xff]), ' '.repeat(32769)]) { const r = await f.send('POST', '/configure', body, { ...f.headers, 'content-type': 'application/json' }); assert.ok([400, 413].includes(r.statusCode), r.body); }
  assert.equal((await f.send('GET', '?force=true')).statusCode, 400); assert.equal((await f.send('POST', '/configure', f.input(), { ...f.headers, origin: 'http://attacker.invalid' })).statusCode, 403); assert.equal(f.fields.fieldRulePolicy(f.scope), undefined);
});

test('field rule HTTP rejects another actor before feed consumption and permission loss leaks no policy', async t => {
  const f = await fieldRuleHTTPFixture(t); f.fields.configureFieldRules(f.scope, 0, 1, { actor: 9, stream: 'a'.repeat(64), epoch: 'A'.repeat(26), after: 0, enabled: true, rules: f.rules });
  const r = await f.send('POST', '/configure', f.input()); assert.equal(r.statusCode, 409, r.body); assert.equal(f.state.requests.filter(s => s.includes('/events/reliable')).length, 0); f.state.denied = true; const denied = await f.send('GET'); assert.equal(denied.statusCode, 404); assert.doesNotMatch(denied.body, /stream|epoch|SECRET|rules/);
});

test('field rule HTTP field mutation during catchup fails CAS and retains only independent manual edit', async t => {
  const f = await fieldRuleHTTPFixture(t); let changed = false; f.state.hook = p => { if (!changed && p.endsWith('/events/reliable')) { changed = true; f.fields.field(f.scope, undefined, 'create', { revision: 1, name: 'Manual', type: 'text' }); } };
  const r = await f.send('POST', '/configure', f.input()); assert.equal(r.statusCode, 409, r.body); assert.equal(changed, true); assert.equal(f.fields.fieldRulePolicy(f.scope), undefined); assert.equal(f.fields.revision(f.scope), 2);
});

test('field rule HTTP committed configuration before revoke reports uncertain without compensation', async t => {
  const f = await fieldRuleHTTPFixture(t); f.state.hook = p => { if (f.fields.fieldRulePolicy(f.scope) && p.endsWith('/membership/reliable')) f.repo.permissions.push = false; };
  const r = await f.send('POST', '/configure', f.input()); assert.equal(r.statusCode, 409, r.body); assert.equal(r.json().error.code, 'PROJECT_FIELD_RULE_CONFIG_UNCERTAIN'); assert.equal(f.fields.fieldRulePolicy(f.scope)!.revision, 1); assert.equal(f.fields.revision(f.scope), 1);
  f.state.hook = undefined; f.repo.permissions.push = true; assert.equal((await f.send('GET')).json().policy.revision, 1);
});

test('field rule HTTP refuses implicit takeover from enabled old engine', async t => {
  const f = await fieldRuleHTTPFixture(t); f.fields.configureAutomation(f.scope, 0, 1, { actor: 4, stream: 'a'.repeat(64), epoch: 'A'.repeat(26), after: 0, enabled: true, defaults: true, iterations: [] });
  const r = await f.send('POST', '/configure', f.input()); assert.equal(r.statusCode, 409, r.body); assert.equal(r.json().error.code, 'PROJECT_FIELD_RULE_ENGINE_CONFLICT'); assert.equal(f.fields.fieldRulePolicy(f.scope), undefined); assert.equal(f.fields.automation(f.scope)!.enabled, true);
});

test('field rule HTTP UNKNOWN acknowledgement while paused closed/archive is explicit and read-only', async t => {
  const f = await fieldRuleHTTPFixture(t); assert.equal((await f.send('POST', '/configure', f.input())).statusCode, 200); const policy = f.fields.fieldRulePolicy(f.scope)!;
  const result = f.fields.applyFieldRuleEvent(f.scope, policy, 1, { key: 'd'.repeat(64), ordinal: 1, nativeRevision: 'a'.repeat(64) }, { id: 10, number: 10, kind: 'issue' }, 'closed', () => {}); f.fields.finishFieldRule(f.scope, result.receipt, false);
  f.native.project!.is_closed = true; f.repo.archived = true; assert.equal((await f.send('POST', '/configure', f.input({ enabled: false }))).statusCode, 200);
  const input = { actorId: 4, confirm: true, eventKey: result.receipt.key, ruleRevision: 2, fieldRevision: 2 }, h = f.fields.history(f.scope), before = f.fields.get(f.scope), feeds = f.state.requests.filter(s => s.includes('/events/reliable')).length;
  for (const extra of [{ confirm: false }, { actorId: 9 }, { ruleRevision: 999 }, { fieldRevision: 999 }, { eventKey: 'bad' }]) { const r = await f.send('POST', '/acknowledge', { ...input, ...extra }); assert.ok([400, 403, 409].includes(r.statusCode), r.body); assert.equal(f.fields.pendingFieldRule(f.scope)!.status, 'unknown'); }
  const r = await f.send('POST', '/acknowledge', input); assert.equal(r.statusCode, 200, r.body); assert.equal(r.json().receipt.resolution.priorStatus, 'unknown'); assert.equal(r.json().originalAuthorizationCertified, false); assert.equal(r.json().repeatsEffect, false); assert.deepEqual(f.fields.get(f.scope), before); assert.deepEqual(f.fields.history(f.scope), h); assert.equal(f.state.requests.filter(s => s.includes('/events/reliable')).length, feeds); assert.equal(f.fields.pendingFieldRule(f.scope), undefined);
});

test('field rule HTTP WEB_WRITE off allows status but refuses configure and acknowledge', async t => {
  const f = await fieldRuleHTTPFixture(t, { WEB_WRITE_ENABLED: 'false' }); assert.equal((await f.send('GET')).statusCode, 200); for (const suffix of ['/configure', '/acknowledge']) assert.equal((await f.send('POST', suffix, f.input())).json().error.code, 'WEB_WRITE_DISABLED'); assert.equal(f.fields.fieldRulePolicy(f.scope), undefined);
});

test('field rule HTTP logout during status and after commit cannot return a certified snapshot', async t => {
  for (const commit of [false, true]) {
    const f = await fieldRuleHTTPFixture(t); let logout = true; f.state.hook = async p => { if (logout && (!commit || f.fields.fieldRulePolicy(f.scope)) && p.endsWith('/membership/reliable')) { logout = false; assert.equal((await f.app.inject({ method: 'POST', url: '/auth/logout', headers: f.headers })).statusCode, 200); } };
    const r = commit ? await f.send('POST', '/configure', f.input()) : await f.send('GET'); assert.equal(logout, false); assert.equal(r.statusCode, commit ? 409 : 401, r.body); if (commit) { assert.equal(r.json().error.code, 'PROJECT_FIELD_RULE_CONFIG_UNCERTAIN'); assert.equal(f.fields.fieldRulePolicy(f.scope)!.revision, 1); } else assert.doesNotMatch(r.body, /stream|epoch|rules/);
  }
});

test('field rule HTTP final awaited repository revocation rejects status and does not leak rules', async t => {
  const f = await fieldRuleHTTPFixture(t); assert.equal((await f.send('POST', '/configure', f.input())).statusCode, 200); const n = f.state.requests.length; assert.equal((await f.send('GET')).statusCode, 200); const count = f.state.requests.length - n; let reads = 0, revoked = false;
  f.state.hook = () => { if (++reads === count) { revoked = true; f.repo.permissions.push = false; } }; const r = await f.send('GET'); assert.equal(revoked, true); assert.equal(r.statusCode, 403, r.body); assert.doesNotMatch(r.body, /stream|epoch|rules/);
});

test('field rule HTTP validates strict independent flag, dependencies and explicit private persistent paths', async () => {
  for (const extra of [{ WEB_PROJECTS_FIELD_RULES_CONFIG_ENABLED: 'yes' }, { WEB_PROJECTS_FIELD_RULES_CONFIG_ENABLED: 'true' }, { ...fieldRuleHTTPFlags, PROJECT_EVENT_DB_PATH: ':memory:', PROJECT_FIELDS_DB_PATH: ':memory:' }, { ...fieldRuleHTTPFlags, PROJECT_EVENT_DB_PATH: path.resolve('public/rules-events.sqlite'), PROJECT_FIELDS_DB_PATH: path.resolve('public/rules-fields.sqlite') }]) await assert.rejects(createApp({ env: { MODE: 'demo', ...extra }, staticRoot: false }));
});

test('field rule HTTP rejects actual junction static exposure and database aliases before files are created', async t => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'rule-http-storage-')), serving = path.join(dir, 'static'), alias = path.join(dir, 'alias'); mkdirSync(serving); symlinkSync(serving, alias, process.platform === 'win32' ? 'junction' : 'dir'); t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = path.join(serving, 'state.sqlite'), viaAlias = path.join(alias, 'state.sqlite'), other = path.join(dir, 'fields.sqlite');
  await assert.rejects(createApp({ env: { MODE: 'demo', ...fieldRuleHTTPFlags, PROJECT_EVENT_DB_PATH: viaAlias, PROJECT_FIELDS_DB_PATH: other }, staticRoot: serving }), /publicly served/);
  await assert.rejects(createApp({ env: { MODE: 'demo', ...fieldRuleHTTPFlags, PROJECT_EVENT_DB_PATH: viaAlias, PROJECT_FIELDS_DB_PATH: file }, staticRoot: false }), /distinct dedicated/); assert.equal(existsSync(file), false); assert.equal(existsSync(other), false);
});

test('field rule HTTP simultaneous writers have exactly one CAS winner and no field effect', async t => {
  const f = await fieldRuleHTTPFixture(t), input = f.input(), history = f.fields.history(f.scope);
  const replies = await Promise.all([f.send('POST', '/configure', input), f.send('POST', '/configure', input)]); assert.deepEqual(replies.map(r => r.statusCode).sort(), [200, 409]); assert.equal(f.fields.fieldRulePolicy(f.scope)!.revision, 1); assert.deepEqual(f.fields.history(f.scope), history); assert.equal(f.fields.pendingFieldRule(f.scope), undefined);
});

test('field rule HTTP final configuration authorization rejects precommit revoke without policy', async t => {
  const probe = await fieldRuleHTTPFixture(t); let beforeCommit = 0; probe.state.hook = () => { if (!probe.fields.fieldRulePolicy(probe.scope)) beforeCommit++; }; assert.equal((await probe.send('POST', '/configure', probe.input())).statusCode, 200);
  assert.ok(beforeCommit > 0); const f = await fieldRuleHTTPFixture(t); let reads = 0; f.state.hook = () => { if (++reads === beforeCommit) f.repo.permissions.push = false; };
  const r = await f.send('POST', '/configure', f.input()); assert.ok([403, 409].includes(r.statusCode), r.body); assert.equal(f.fields.fieldRulePolicy(f.scope), undefined); assert.equal(f.fields.revision(f.scope), 1);
});

test('field rule HTTP paused unchanged configuration can disable after target field archival', async t => {
  const f = await fieldRuleHTTPFixture(t); assert.equal((await f.send('POST', '/configure', f.input())).statusCode, 200); f.fields.field(f.scope, f.fieldId, 'archive', { revision: 1 });
  const r = await f.send('POST', '/configure', f.input({ enabled: false })); assert.equal(r.statusCode, 200, r.body); assert.equal(r.json().policy.enabled, false); assert.equal(f.fields.revision(f.scope), 2);
});

test('field rule HTTP unavailable Windows drive root rejects without looping or creating storage', async () => {
  if (process.platform !== 'win32') return;
  const drive = ['Z', 'Y', 'X', 'W', 'V'].find(d => !existsSync(d + ':\\')); assert.ok(drive);
  await assert.rejects(createApp({ env: { MODE: 'demo', ...fieldRuleHTTPFlags, PROJECT_EVENT_DB_PATH: drive + ':\\rules-events.sqlite', PROJECT_FIELDS_DB_PATH: path.resolve('.runtime/unused-rules-fields.sqlite') }, staticRoot: false }), /Cannot resolve field rule database path/);
});

test('field rule HTTP acknowledgement committed before logout reports uncertainty and never replays', async t => {
  const f = await fieldRuleHTTPFixture(t); assert.equal((await f.send('POST', '/configure', f.input())).statusCode, 200); const p = f.fields.fieldRulePolicy(f.scope)!;
  const { receipt } = f.fields.applyFieldRuleEvent(f.scope, p, 1, { key: 'd'.repeat(64), ordinal: 1, nativeRevision: 'a'.repeat(64) }, { id: 10, number: 10, kind: 'issue' }, 'closed', () => {}); f.fields.finishFieldRule(f.scope, receipt, false); const history = f.fields.history(f.scope); let logout = true;
  f.state.hook = async () => { if (logout && !f.fields.pendingFieldRule(f.scope)) { logout = false; assert.equal((await f.app.inject({ method: 'POST', url: '/auth/logout', headers: f.headers })).statusCode, 200); } };
  const r = await f.send('POST', '/acknowledge', { actorId: 4, confirm: true, eventKey: receipt.key, ruleRevision: 1, fieldRevision: 2 }); assert.equal(logout, false); assert.equal(r.statusCode, 409, r.body); assert.equal(r.json().error.code, 'PROJECT_FIELD_RULE_CONFIG_UNCERTAIN'); assert.equal(f.fields.pendingFieldRule(f.scope), undefined); assert.deepEqual(f.fields.history(f.scope), history); assert.equal(f.fields.get(f.scope).cards[10].values[f.fieldId], 5);
});

test('field rule HTTP cannot switch from a paused old engine with UNKNOWN outcome', async t => {
  const f = await fieldRuleHTTPFixture(t), p = f.fields.configureAutomation(f.scope, 0, 1, { actor: 4, stream: 'a'.repeat(64), epoch: 'A'.repeat(26), after: 0, enabled: true, defaults: true, iterations: [] });
  const { receipt } = f.fields.applyAutomationEvent(f.scope, p, 1, { key: 'e'.repeat(64), ordinal: 1, nativeRevision: 'a'.repeat(64) }, { id: 10, number: 10, kind: 'issue' }, () => ({ [f.fieldId]: 9 }), () => {}); f.fields.finishAutomation(f.scope, receipt, false); f.fields.configureAutomation(f.scope, 1, 2, { ...p, enabled: false }); const before = f.fields.history(f.scope);
  const r = await f.send('POST', '/configure', f.input()); assert.equal(r.statusCode, 409, r.body); assert.equal(r.json().error.code, 'PROJECT_FIELD_RULE_ENGINE_CONFLICT'); assert.equal(f.fields.fieldRulePolicy(f.scope), undefined); assert.equal(f.fields.pendingAutomation(f.scope)!.status, 'unknown'); assert.deepEqual(f.fields.history(f.scope), before);
});
