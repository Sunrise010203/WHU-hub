import test from 'node:test';
import assert from 'node:assert/strict';
import { automationHTTPFixture } from './project-automation-http.test-fixture';
import { projectAutomationRecoveryInput } from './project-automation-recovery-input';
import { randomUUID, createHash } from 'node:crypto';
import { projectEventPageFixture, eventHeaders } from './project-event.test-fixture';
import { SecurityStore } from './security-store';
import { DatabaseSync } from 'node:sqlite';
import Fastify from 'fastify';
import { projectAutomationRecoveryRoutes } from './project-automation-recovery-routes';
import { GiteaAdapter } from './gitea';
import { automationHTTPFlags } from './project-automation-http.test-fixture';
import { mkdtempSync, mkdirSync, symlinkSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const target = { id: 8, login: 'target' };
async function fixture(t: { after(fn: () => Promise<void>): void }, flags: NodeJS.ProcessEnv = {}) {
  const f = await automationHTTPFixture(t, { WEB_PROJECTS_AUTOMATION_RECOVERY_ENABLED: 'true', ...flags });
  f.fields.field(f.scope, undefined, 'create', { revision: 0, name: 'Points', type: 'number' });
  f.fields.configureAutomation(f.scope, 0, 1, { actor: 4, stream: 'b'.repeat(64), epoch: 'A'.repeat(26), after: 0, defaults: true, iterations: [], enabled: true }); f.repo.permissions.admin = true;
  f.state.respond = u => { if (u.pathname === '/api/v1/users/target') return Response.json(target); if (u.pathname.endsWith('/events/reliable')) { const p = projectEventPageFixture(); p.baseline = u.searchParams.has('cursor') ? [] : [p.baseline[0]]; if (p.baseline[0]) p.baseline[0].data = JSON.stringify({ ...JSON.parse(p.baseline[0].data), description_sha256: createHash('sha256').update('').digest('hex') }); return Response.json({ ...p, actor_id: f.user.id, baseline_present: !u.searchParams.has('cursor'), events: [] }, { headers: eventHeaders() }); } return undefined; };
  const send = (method: 'GET' | 'POST' | 'HEAD', suffix = '', payload?: unknown, headers: Record<string, string> = f.headers) => f.send(method, '/recoveries' + suffix, payload, headers);
  const common = (extra: Record<string, unknown> = {}) => ({ actorId: f.user.id, confirm: true, fieldRevision: 1, revision: 1, ...extra });
  const prepareInput = () => ({ actorId: f.user.id, confirm: true, fieldRevision: 1, fixedRevision: 1, genericRevision: 0, target, reason: 'Source actor unavailable' });
  const prepare = async () => { const r = await send('POST', '/prepare', prepareInput()); assert.equal(r.statusCode, 200, r.body); return r.json().recovery.id as string; };
  const reviewResolve = async (id: string) => { const review = await send('POST', '/' + id + '/review', common()); assert.equal(review.statusCode, 200, review.body); const resolved = await send('POST', '/' + id + '/resolve', common({ reviewId: review.json().latestReview.id, pending: [], handoffs: [], reason: 'Preserve current facts without replay' })); assert.equal(resolved.statusCode, 200, resolved.body); return resolved.json(); };
  const login = async (id: number, name: string) => { f.user.id = id; f.user.login = name; const start = await f.app.inject('/auth/login'), nonce = new URL(String(start.headers.location)).searchParams.get('state'), cookie = (r: any) => String(r.headers['set-cookie']).split(';')[0]; const response = await f.app.inject({ url: '/auth/callback?code=fixture&state=' + nonce, headers: { cookie: cookie(start) } }); assert.equal(response.statusCode, 302); const c = cookie(response), me = await f.app.inject({ url: '/api/portal/v1/me', headers: { cookie: c } }); return { cookie: c, origin: f.env.PORTAL_ORIGIN, 'x-csrf-token': me.json().csrfToken }; };
  return { ...f, send, common, prepareInput, prepare, reviewResolve, login };
}

test('recovery strict input accepts only explicit original-actor confirmation and exact per-item decisions', () => {
  const common = { actorId: 9, confirm: true, fieldRevision: 0, revision: 1 }, reviewId = randomUUID();
  assert.equal(projectAutomationRecoveryInput({ actorId: 9, confirm: true, fieldRevision: 0, fixedRevision: 1, genericRevision: 0, target, reason: 'Unavailable' }, 9, 'prepare').action, 'prepare');
  assert.equal(projectAutomationRecoveryInput({ ...common, reviewId, pending: [], handoffs: [], reason: 'No replay' }, 9, 'resolve').action, 'resolve');
  assert.equal(projectAutomationRecoveryInput({ ...common, reviewId, resolutionId: randomUUID(), skipBacklog: true }, 9, 'accept').action, 'accept');
  for (const bad of [{ ...common, confirm: false }, { ...common, actorId: 8 }, { ...common, token: 'PRIVATE' }, { ...common, revision: '1' }]) assert.throws(() => projectAutomationRecoveryInput(bad, 9, 'review'));
  for (const bad of [{ engine: 'other', key: 'e'.repeat(64), action: 'preserve-current-no-replay' }, { engine: 'fixed', key: 'e'.repeat(64), action: 'acknowledge' }, { engine: 'fixed', key: 'e'.repeat(64), action: 'preserve-current-no-replay', token: 'PRIVATE' }]) assert.throws(() => projectAutomationRecoveryInput({ ...common, reviewId, pending: [bad], handoffs: [], reason: 'No replay' }, 9, 'resolve'));
});

test('public current admin prepares/reviews/resolves and specified target accepts disabled without public native dispatch', async t => {
  const f = await fixture(t), h = f.fields.history(f.scope), id = await f.prepare(), facts = await f.reviewResolve(id), headers = await f.login(8, 'target'); f.repo.permissions.admin = false;
  assert.equal((await f.send('GET', '/' + id, undefined, headers)).statusCode, 200); assert.equal((await f.send('HEAD', '/' + id, undefined, headers)).body, '');
  const r = await f.send('POST', '/' + id + '/accept', f.common({ reviewId: facts.latestReview.id, resolutionId: facts.latestResolution.id, skipBacklog: true }), headers); assert.equal(r.statusCode, 200, r.body); assert.equal(r.json().recovery.status, 'accepted'); assert.equal(r.json().latestAcceptance.remainsPaused, true); assert.equal(r.json().workerManagedExternally, true); assert.equal(f.fields.automation(f.scope)!.actor, 8); assert.equal(f.fields.automation(f.scope)!.enabled, false); assert.deepEqual(f.fields.history(f.scope), h); assert.ok(f.state.requests.every(p => !/^(POST|PATCH|DELETE) \/api\/v1\/repos\//.test(p)));
});

test('recovery authenticates before default-off and WEB_WRITE blocks every mutation without touching policy', async t => {
  const f = await fixture(t, { WEB_PROJECTS_AUTOMATION_RECOVERY_ENABLED: 'false' }); assert.equal((await f.send('GET', '/bad', undefined, {})).statusCode, 401); assert.equal((await f.send('GET', '/bad')).statusCode, 503);
  const off = await fixture(t); const p = off.fields.automation(off.scope); const noCSRF = await off.send('POST', '/prepare', off.prepareInput(), { ...off.headers, origin: 'https://evil.invalid' }); assert.equal(noCSRF.statusCode, 403); assert.deepEqual(off.fields.automation(off.scope), p);
});

test('strict recovery body rejects unknown/duplicate keys, bad UTF8, oversize, stale versions, wrong actor and unsafe queries', async t => {
  const f = await fixture(t); for (const extra of [{ token: 'PRIVATE' }, { confirm: false }, { actorId: 8 }, { fixedRevision: 0 }, { fieldRevision: 2 }, { target: { ...target, token: 'PRIVATE' } }]) { const r = await f.send('POST', '/prepare', { ...f.prepareInput(), ...extra }); assert.ok([400, 403, 409, 422].includes(r.statusCode), r.body); }
  for (const b of ['{"actorId":4,"actorId":4}', Buffer.from([0xff]), ' '.repeat(32769)]) assert.ok([400, 413].includes((await f.send('POST', '/prepare', b, { ...f.headers, 'content-type': 'application/json' })).statusCode));
  const id = await f.prepare(); assert.equal((await f.send('GET', '/' + id + '?force=1')).statusCode, 400); assert.equal((await f.send('GET')).statusCode, 404);
});

test('ordinary writer cannot recover, admin cannot accept for target and close/archive still permit explicit cancellation', async t => {
  const f = await fixture(t); f.repo.permissions.admin = false; assert.equal((await f.send('POST', '/prepare', f.prepareInput())).statusCode, 403); f.repo.permissions.admin = true; const id = await f.prepare(), facts = await f.reviewResolve(id);
  const refused = await f.send('POST', '/' + id + '/accept', f.common({ reviewId: facts.latestReview.id, resolutionId: facts.latestResolution.id, skipBacklog: true })); assert.equal(refused.statusCode, 409); f.native.project!.is_closed = true; f.repo.archived = true;
  const r = await f.send('POST', '/' + id + '/cancel', f.common()); assert.equal(r.statusCode, 200, r.body); assert.equal(r.json().recovery.status, 'cancelled'); assert.equal(f.fields.automation(f.scope)!.enabled, false);
});

test('recovery remains available when both legacy automation and its HTTP configuration are disabled', async t => {
  const f = await fixture(t, { WEB_PROJECTS_AUTOMATION_ENABLED: 'false', WEB_PROJECTS_AUTOMATION_CONFIG_ENABLED: 'false' }), id = await f.prepare(); await f.reviewResolve(id); assert.equal(f.fields.automation(f.scope)!.enabled, false);
});

test('WEB_WRITE gate rejects each recovery mutation but still permits authenticated status', async t => {
  const f = await fixture(t, { WEB_WRITE_ENABLED: 'false' }), policy = f.fields.automation(f.scope);
  for (const action of ['prepare', 'review', 'resolve', 'cancel', 'accept']) { const r = await f.send('POST', action === 'prepare' ? '/prepare' : '/' + randomUUID() + '/' + action, {}); assert.equal(r.statusCode, 503); assert.equal(r.json().error.code, 'WEB_WRITE_DISABLED'); }
  assert.deepEqual(f.fields.automation(f.scope), policy);
  const recovery = f.fields.prepareAutomationRecovery(f.scope, 1, 0, 1, { id: 4, login: 'writer' }, target, 'Explicit fixture pause', f.native.revision);
  assert.equal((await f.send('GET', '/' + recovery.id)).statusCode, 200);
});

test('recovery requires distinct absolute private persistent paths and resolves real junction/static aliases', async t => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'recovery-private-')), served = path.join(dir, 'served'), alias = path.join(dir, 'alias'); mkdirSync(served); symlinkSync(served, alias, process.platform === 'win32' ? 'junction' : 'dir');
  t.after(async () => { rmSync(dir, { recursive: true, force: true }); });
  const base: NodeJS.ProcessEnv = { ...automationHTTPFlags, WEB_PROJECTS_AUTOMATION_CONFIG_ENABLED: 'false', WEB_PROJECTS_AUTOMATION_RECOVERY_ENABLED: 'true', PROJECT_EVENT_DB_PATH: path.join(dir, 'events.sqlite'), PROJECT_FIELDS_DB_PATH: path.join(dir, 'fields.sqlite') };
  const adapter = new GiteaAdapter({ giteaUrl: 'http://127.0.0.1:1', clientId: '', clientSecret: '', portalOrigin: '' });
  for (const extra of [{ PROJECT_EVENT_DB_PATH: undefined }, { PROJECT_EVENT_DB_PATH: 'relative.sqlite' }, { PROJECT_FIELDS_DB_PATH: ':memory:' }, { PROJECT_EVENT_DB_PATH: base.PROJECT_FIELDS_DB_PATH }, { SECURITY_DB_PATH: base.PROJECT_FIELDS_DB_PATH }, { PROJECT_EVENT_DB_PATH: path.resolve('public/recovery-forbidden.sqlite') }, { PROJECT_EVENT_DB_PATH: path.join(alias, 'forbidden.sqlite') }]) {
    const app = Fastify(); try { assert.throws(() => projectAutomationRecoveryRoutes(app, adapter, { env: { ...base, ...extra }, staticRoots: [served], current: async () => { throw Error('Not expected'); }, access: async () => { throw Error('Not expected'); }, audit: () => { throw Error('Not expected'); } })); } finally { await app.close(); }
  }
});

test('recovery accepts its explicit 32KiB body budget and rejects missing target double confirmation without consuming feed', async t => {
  const f = await fixture(t), r = await f.send('POST', '/prepare', ' '.repeat(5000) + JSON.stringify(f.prepareInput()), { ...f.headers, 'content-type': 'application/json' }); assert.equal(r.statusCode, 200, r.body); const id = r.json().recovery.id, facts = await f.reviewResolve(id), headers = await f.login(8, 'target'); f.repo.permissions.admin = false;
  const n = f.state.requests.filter(p => p.includes('/events/reliable')).length;
  for (const extra of [{}, { skipBacklog: false }, { confirm: false, skipBacklog: true }, { actorId: 4, skipBacklog: true }]) { const r = await f.send('POST', '/' + id + '/accept', f.common({ reviewId: facts.latestReview.id, resolutionId: facts.latestResolution.id, ...extra }), headers); assert.ok([400, 403].includes(r.statusCode), r.body); }
  assert.equal(f.state.requests.filter(p => p.includes('/events/reliable')).length, n); assert.equal(f.fields.automationRecoveryAcceptance(f.scope, id), undefined);
});

test('two public target accepts have exactly one winner and no implicit enable or replay', async t => {
  const f = await fixture(t), id = await f.prepare(), facts = await f.reviewResolve(id), headers = await f.login(8, 'target'); f.repo.permissions.admin = false;
  const input = f.common({ reviewId: facts.latestReview.id, resolutionId: facts.latestResolution.id, skipBacklog: true }), results = await Promise.all([f.send('POST', '/' + id + '/accept', input, headers), f.send('POST', '/' + id + '/accept', input, headers)]);
  assert.deepEqual(results.map(r => r.statusCode).sort(), [200, 409]); assert.equal(f.fields.automation(f.scope)!.enabled, false); assert.equal(f.fields.automationRecovery(f.scope, id)!.status, 'accepted');
});

for (const kind of ['audit-failure', 'field-drift'] as const) test(`saved HTTP recovery followed by ${kind} is durable UNCERTAIN and is not silently retried`, async t => {
  const f = await fixture(t), audit = SecurityStore.prototype.audit; let calls = 0;
  SecurityStore.prototype.audit = function (...args) { if (args[1] === 'projects.automation.recovery.prepare') { calls++; if (kind === 'audit-failure') throw Error('Private audit failure'); f.fields.field(f.scope, undefined, 'create', { revision: 1, name: 'Changed after commit', type: 'number' }); } return audit.apply(this, args); };
  t.after(async () => { SecurityStore.prototype.audit = audit; }); const r = await f.send('POST', '/prepare', f.prepareInput()); assert.equal(r.statusCode, 409, r.body); assert.equal(r.json().error.code, 'PROJECT_AUTOMATION_RECOVERY_UNCERTAIN'); assert.equal(calls, 1); assert.equal(f.fields.automation(f.scope)!.enabled, false);
  const db = new DatabaseSync(f.files.fields); try { assert.equal((db.prepare('SELECT COUNT(*) n FROM project_automation_recovery_records').get() as any).n, 1); } finally { db.close(); }
  assert.doesNotMatch(r.body, /Private audit|PRIVATE-TOKEN/);
});

for (const action of ['prepare', 'review', 'resolve', 'cancel', 'accept'] as const) for (const drift of ['logout', 'revocation'] as const) test(`HTTP ${action} committed before ${drift} is durable UNCERTAIN`, async t => {
  const f = await fixture(t); let id = '', headers = f.headers, facts: any;
  if (action !== 'prepare') id = await f.prepare();
  if (action === 'accept') { facts = await f.reviewResolve(id); headers = await f.login(8, 'target'); f.repo.permissions.admin = false; }
  if (action === 'resolve') { const r = await f.send('POST', '/' + id + '/review', f.common()); assert.equal(r.statusCode, 200); facts = r.json(); }
  let changed = false; f.state.hook = async p => {
    if (changed || !p.endsWith('/membership/reliable')) return; const db = new DatabaseSync(f.files.fields); let saved: boolean;
    try { saved = action === 'prepare' ? !!db.prepare('SELECT 1 FROM project_automation_recovery_records').get() : action === 'review' ? !!f.fields.latestAutomationRecoveryReview(f.scope, id) : action === 'resolve' ? !!f.fields.latestAutomationRecoveryResolution(f.scope, id) : f.fields.automationRecovery(f.scope, id)!.status === (action === 'cancel' ? 'cancelled' : 'accepted'); } finally { db.close(); }
    if (saved) { changed = true; if (drift === 'logout') assert.equal((await f.app.inject({ method: 'POST', url: '/auth/logout', headers })).statusCode, 200); else f.repo.permissions.push = false; }
  };
  const body = action === 'prepare' ? f.prepareInput() : f.common(action === 'accept' ? { reviewId: facts.latestReview.id, resolutionId: facts.latestResolution.id, skipBacklog: true } : action === 'resolve' ? { reviewId: facts.latestReview.id, pending: [], handoffs: [], reason: 'No replay' } : {});
  const r = await f.send('POST', action === 'prepare' ? '/prepare' : '/' + id + '/' + action, body, headers); assert.equal(changed, true); assert.equal(r.statusCode, 409, r.body); assert.equal(r.json().error.code, 'PROJECT_AUTOMATION_RECOVERY_UNCERTAIN'); assert.equal(f.fields.automation(f.scope)!.enabled, false);
});
