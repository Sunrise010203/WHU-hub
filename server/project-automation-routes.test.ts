import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from './app';
import { automationHTTPFixture, automationHTTPFlags } from './project-automation-http.test-fixture';
import { projectFieldBody } from './project-custom-fields';
test('automation HTTP defaults closed authenticates first and status has no native write or event consumption', async t => {
  const off = await automationHTTPFixture(t, { WEB_PROJECTS_AUTOMATION_CONFIG_ENABLED: 'false' }); assert.equal((await off.send('GET', '', undefined, {})).statusCode, 401); assert.equal((await off.send('GET')).statusCode, 503); assert.equal(existsSync(off.files.events), false);
  const f = await automationHTTPFixture(t); const r = await f.send('GET'); assert.equal(r.statusCode, 200, r.body); assert.equal(r.json().actorId, 4); assert.equal(r.json().workerManagedExternally, true); assert.equal(r.json().policy, undefined); assert.equal((await f.send('HEAD')).body, ''); assert.equal(f.state.requests.filter(s => s.includes('events/reliable') || s.startsWith('POST /api')).length, 0);
});
test('worker binding controls both automation discovery and HTTP writes', async t => {
  const f = await automationHTTPFixture(t, { PROJECT_AUTOMATION_BINDINGS: '1:2:4,1:3:5' });
  const me = await f.app.inject({ url: '/api/portal/v1/me', headers: f.headers });
  assert.deepEqual(me.json().collaborationFeatures.projectAutomation.boards, [{ repositoryId: 1, projectId: 2 }]);
  const wrongBoard = await f.app.inject({ method: 'POST', url: '/api/portal/v1/repos/1/projects/3/automation/configure', headers: f.headers, payload: f.input() });
  assert.equal(wrongBoard.statusCode, 404, wrongBoard.body);
  assert.equal(wrongBoard.json().error.code, 'PROJECT_AUTOMATION_NOT_CONFIGURED');
  assert.equal((await f.send('POST', '/configure', f.input())).statusCode, 200);
  const unbound = await automationHTTPFixture(t, { PROJECT_AUTOMATION_BINDINGS: '1:2:5' });
  const otherMe = await unbound.app.inject({ url: '/api/portal/v1/me', headers: unbound.headers });
  assert.equal(otherMe.json().collaborationFeatures.projectAutomation, undefined);
  const rejected = await unbound.send('POST', '/configure', unbound.input());
  assert.equal(rejected.statusCode, 404, rejected.body);
  assert.equal(unbound.fields.automation(unbound.scope), undefined);
});
test('automation HTTP explicitly configures current actor and supports rule field CAS without automatic dispatch', async t => {
  const f = await automationHTTPFixture(t); let r = await f.send('POST', '/configure', f.input({ assignee: { id: 4, login: 'writer' } })); assert.equal(r.statusCode, 200, r.body); assert.equal(r.json().policy.revision, 1); assert.equal(r.json().policy.actor, 4); assert.equal(r.json().policy.assignee.login, 'writer');
  for (const extra of [{ revision: 0 }, { fieldRevision: 99 }]) { r = await f.send('POST', '/configure', f.input(extra)); assert.equal(r.statusCode, 409, r.body); }
  r = await f.send('POST', '/configure', f.input({ enabled: false })); assert.equal(r.statusCode, 200, r.body); assert.equal(r.json().policy.enabled, false); assert.equal(r.json().policy.assignee, undefined); assert.equal(f.state.requests.filter(s => s.startsWith('POST /api')).length, 0); assert.equal(f.fields.revision(f.scope), 0);
});
test('automation HTTP rejects unconfirmed actor substitution credentials queries duplicate JSON and CSRF', async t => {
  const f = await automationHTTPFixture(t);
  for (const extra of [{ confirm: false }, { actorId: 9 }, { token: 'PRIVATE' }, { iterations: ['bad'] }, { iterations: [], defaults: false }, { assignee: { id: 4, login: 'writer', token: 'bad' } }]) { const r = await f.send('POST', '/configure', f.input(extra)); assert.ok([400, 403, 422].includes(r.statusCode), r.body); }
  for (const body of ['{"revision":0,"revision":0}', Buffer.from([0xff]), ' '.repeat(4097)]) { const r = await f.send('POST', '/configure', body, { ...f.headers, 'content-type': 'application/json' }); assert.ok([400, 413].includes(r.statusCode), r.body); }
  assert.equal((await f.send('POST', '/configure', f.input(), { ...f.headers, origin: 'http://attacker.invalid' })).statusCode, 403); assert.equal((await f.send('GET', '?force=true')).statusCode, 400); assert.equal(f.fields.automation(f.scope), undefined);
});
test('automation HTTP rejects other actor before inbox consumption and current permission loss without leaking policy', async t => {
  const f = await automationHTTPFixture(t); const count = f.state.requests.filter(s => s.includes('/events/reliable')).length; f.fields.configureAutomation(f.scope, 0, 0, { actor: 9, stream: 'a'.repeat(64), epoch: 'A'.repeat(26), after: 0, enabled: true, defaults: true, iterations: [] });
  const r = await f.send('POST', '/configure', f.input()); assert.equal(r.statusCode, 409, r.body); assert.equal(f.state.requests.filter(s => s.includes('/events/reliable')).length, count); f.state.denied = true; const denied = await f.send('GET'); assert.equal(denied.statusCode, 404); assert.doesNotMatch(denied.body, /stream|epoch|PRIVATE|defaults/);
});
test('automation HTTP feature validation rejects invalid flags missing persistence static and aliased paths without creating event storage', async () => {
  for (const extra of [{ WEB_PROJECTS_AUTOMATION_CONFIG_ENABLED: 'yes' }, { WEB_PROJECTS_AUTOMATION_CONFIG_ENABLED: 'true' }, { ...automationHTTPFlags, PROJECT_FIELDS_DB_PATH: ':memory:', PROJECT_EVENT_DB_PATH: ':memory:' }, { ...automationHTTPFlags, PROJECT_FIELDS_DB_PATH: path.resolve('public/forbidden-fields.sqlite'), PROJECT_EVENT_DB_PATH: path.resolve('public/forbidden-events.sqlite') }]) await assert.rejects(createApp({ env: { MODE: 'demo', ...extra }, staticRoot: false }));
});
test('automation HTTP rejects field change during configuration and preserves the independently committed manual field', async t => {
  const f = await automationHTTPFixture(t); let changed = false;
  f.state.hook = p => { if (!changed && p.endsWith('/events/reliable')) { changed = true; f.fields.field(f.scope, undefined, 'create', projectFieldBody({ revision: 0, name: 'Points', type: 'number' }, 'create')); } };
  const r = await f.send('POST', '/configure', f.input()); assert.equal(r.statusCode, 409, r.body); assert.equal(changed, true); assert.equal(f.fields.automation(f.scope), undefined); assert.equal(f.fields.revision(f.scope), 1);
});
test('automation HTTP configuration committed before current writer loss reports uncertain and never compensates or dispatches', async t => {
  const f = await automationHTTPFixture(t);
  f.state.hook = p => { if (f.fields.automation(f.scope) && p.endsWith('/membership/reliable')) f.repo.permissions.push = false; };
  const r = await f.send('POST', '/configure', f.input()); assert.equal(r.statusCode, 409, r.body); assert.equal(r.json().error.code, 'PROJECT_AUTOMATION_CONFIG_UNCERTAIN'); assert.equal(f.fields.automation(f.scope)!.revision, 1); assert.equal(f.state.requests.filter(s => s.startsWith('POST /api')).length, 0);
  f.state.hook = undefined; f.repo.permissions.push = true; assert.equal((await f.send('GET')).json().policy.revision, 1);
});
test('automation HTTP pending acknowledgement is explicit current read-only observation and preserves field effect and UNKNOWN', async t => {
  const f = await automationHTTPFixture(t); assert.equal((await f.send('POST', '/configure', f.input())).statusCode, 200);
  const state = f.fields.field(f.scope, undefined, 'create', projectFieldBody({ revision: 0, name: 'Points', type: 'number' }, 'create')), id = state.fields[0].id, rule = f.fields.automation(f.scope)!;
  const result = f.fields.applyAutomationEvent(f.scope, rule, state.revision, { key: 'd'.repeat(64), ordinal: 1, nativeRevision: 'a'.repeat(64) }, { id: 10, number: 10, kind: 'issue' }, () => ({ [id]: 5 }), () => {}); f.fields.finishAutomation(f.scope, result.receipt, false);
  const before = f.fields.get(f.scope), input = { actorId: 4, confirm: true, eventKey: result.receipt.key, ruleRevision: rule.revision, fieldRevision: before.revision };
  for (const change of [{ confirm: false }, { fieldRevision: 999 }, { ruleRevision: 999 }, { eventKey: 'bad' }]) { const r = await f.send('POST', '/acknowledge', { ...input, ...change }); assert.ok([400, 409].includes(r.statusCode), r.body); assert.equal(f.fields.pendingAutomation(f.scope)!.status, 'unknown'); }
  const r = await f.send('POST', '/acknowledge', input); assert.equal(r.statusCode, 200, r.body); assert.equal(r.json().repeatsEffect, false); assert.equal(r.json().receipt.resolution.priorStatus, 'unknown'); assert.equal(r.json().receipt.resolution.originalAuthorizationCertified, false); assert.deepEqual(f.fields.get(f.scope), before); assert.equal(f.fields.pendingAutomation(f.scope), undefined); assert.equal(f.state.requests.filter(s => s.startsWith('POST /api')).length, 0);
});
test('automation HTTP global web-write switch leaves status readable but refuses configuration', async t => {
  const f = await automationHTTPFixture(t, { WEB_WRITE_ENABLED: 'false' }); assert.equal((await f.send('GET')).statusCode, 200); const r = await f.send('POST', '/configure', f.input()); assert.equal(r.statusCode, 503, r.body); assert.equal(r.json().error.code, 'WEB_WRITE_DISABLED'); assert.equal(f.fields.automation(f.scope), undefined);
});
test('automation HTTP logout while current native status is in flight cannot return an authorized policy snapshot', async t => {
  const f = await automationHTTPFixture(t); assert.equal((await f.send('POST', '/configure', f.input())).statusCode, 200); let logout = true;
  f.state.hook = async p => { if (logout && p.endsWith('/membership/reliable')) { logout = false; const response = await f.app.inject({ method: 'POST', url: '/auth/logout', headers: f.headers }); assert.equal(response.statusCode, 200, response.body); } };
  const r = await f.send('GET'); assert.equal(logout, false); assert.equal(r.statusCode, 401, r.body); assert.doesNotMatch(r.body, /stream|epoch|PRIVATE|defaults/);
});
test('automation HTTP revocation at final awaited upstream response cannot return previously observed policy', async t => {
  const f = await automationHTTPFixture(t); assert.equal((await f.send('POST', '/configure', f.input())).statusCode, 200);
  const start = f.state.requests.length; assert.equal((await f.send('GET')).statusCode, 200); const requestCount = f.state.requests.length - start; let reads = 0, revoked = false;
  f.state.hook = () => { if (++reads === requestCount) { revoked = true; f.repo.permissions.push = false; } };
  const r = await f.send('GET'); assert.equal(revoked, true); assert.equal(r.statusCode, 409, r.body); assert.doesNotMatch(r.body, /stream|epoch|PRIVATE|defaults/);
});
test('automation HTTP logout after configuration commit reports uncertainty while keeping committed policy', async t => {
  const f = await automationHTTPFixture(t); let logout = true;
  f.state.hook = async p => { if (logout && f.fields.automation(f.scope) && p.endsWith('/membership/reliable')) { logout = false; const response = await f.app.inject({ method: 'POST', url: '/auth/logout', headers: f.headers }); assert.equal(response.statusCode, 200, response.body); } };
  const r = await f.send('POST', '/configure', f.input()); assert.equal(logout, false); assert.equal(r.statusCode, 409, r.body); assert.equal(r.json().error.code, 'PROJECT_AUTOMATION_CONFIG_UNCERTAIN'); assert.equal(f.fields.automation(f.scope)!.revision, 1);
});
test('automation HTTP rejects realpath static and symlink database aliases before creating either database', async t => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'automation-storage-')), serving = path.join(dir, 'static'), alias = path.join(dir, 'alias'); mkdirSync(serving); symlinkSync(serving, alias, process.platform === 'win32' ? 'junction' : 'dir'); t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = path.join(serving, 'state.sqlite'), viaAlias = path.join(alias, 'state.sqlite');
  await assert.rejects(createApp({ env: { MODE: 'demo', ...automationHTTPFlags, PROJECT_EVENT_DB_PATH: viaAlias, PROJECT_FIELDS_DB_PATH: path.join(dir, 'fields.sqlite') }, staticRoot: serving }), /publicly served/);
  await assert.rejects(createApp({ env: { MODE: 'demo', ...automationHTTPFlags, PROJECT_EVENT_DB_PATH: viaAlias, PROJECT_FIELDS_DB_PATH: file }, staticRoot: false }), /distinct dedicated/);
  assert.equal(existsSync(file), false); assert.equal(existsSync(path.join(dir, 'fields.sqlite')), false);
});
test('automation HTTP unavailable Windows drive root rejects instead of looping during canonical path resolution', async () => {
  if (process.platform !== 'win32') return;
  const drive = ['Z', 'Y', 'X', 'W', 'V'].find(d => !existsSync(d + ':\\')); assert.ok(drive, 'fixture needs an actually unavailable drive');
  await assert.rejects(createApp({ env: { MODE: 'demo', ...automationHTTPFlags, PROJECT_EVENT_DB_PATH: drive + ':\\automation-events.sqlite', PROJECT_FIELDS_DB_PATH: path.resolve('.runtime/unused-automation-fields.sqlite') }, staticRoot: false }), /Cannot resolve automation database path/);
});
