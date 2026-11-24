import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { automationHTTPFixture } from './project-automation-http.test-fixture';
import { projectEventPageFixture, eventHeaders } from './project-event.test-fixture';

const target = { id: 8, login: 'target' };
async function fixture(t: { after(fn: () => Promise<void>): void }, flags: NodeJS.ProcessEnv = {}) {
  const f = await automationHTTPFixture(t, { WEB_PROJECTS_AUTOMATION_HANDOFF_ENABLED: 'true', ...flags });
  f.fields.field(f.scope, undefined, 'create', { revision: 0, name: 'Points', type: 'number' });
  f.state.respond = u => {
    if (u.pathname === '/api/v1/users/target') return Response.json(target);
    if (u.pathname.startsWith('/api/v1/users/')) return new Response(null, { status: 404 });
    if (u.pathname.endsWith('/events/reliable')) {
      const p = projectEventPageFixture(); p.baseline = u.searchParams.has('cursor') ? [] : [p.baseline[0]];
      if (p.baseline[0]) p.baseline[0].data = JSON.stringify({ ...JSON.parse(p.baseline[0].data), description_sha256: createHash('sha256').update('').digest('hex') });
      return Response.json({ ...p, actor_id: f.user.id, baseline_present: !u.searchParams.has('cursor'), events: [] }, { headers: eventHeaders() });
    }
  };
  const sourceHeaders = f.headers;
  async function login(id: number, login: string) {
    f.user.id = id; f.user.login = login;
    const cookieOf = (r: any) => String(r.headers['set-cookie']).split(';')[0], start = await f.app.inject('/auth/login'), nonce = new URL(String(start.headers.location)).searchParams.get('state');
    const logged = await f.app.inject({ url: '/auth/callback?code=fixture&state=' + nonce, headers: { cookie: cookieOf(start) } }); assert.equal(logged.statusCode, 302, logged.body);
    const cookie = cookieOf(logged), me = await f.app.inject({ url: '/api/portal/v1/me', headers: { cookie } }); return { cookie, origin: f.env.PORTAL_ORIGIN, 'x-csrf-token': me.json().csrfToken };
  }
  const input = (extra: Record<string, unknown> = {}) => ({ actorId: f.user.id, revision: 1, fieldRevision: 1, confirm: true, ...extra });
  const pause = async () => { let r = await f.send('POST', '/configure', f.input()); assert.equal(r.statusCode, 200, r.body); r = await f.send('POST', '/configure', f.input({ enabled: false })); assert.equal(r.statusCode, 200, r.body); };
  const offer = () => f.send('POST', '/handoffs/offer', input({ revision: 2, to: target }), sourceHeaders);
  return { ...f, sourceHeaders, login, handoffInput: input, pause, offer };
}

test('public handoff source offer and target-session accept preserve policy paused and keep normal actor isolation', async t => {
  const f = await fixture(t); await f.pause(); const h = f.fields.history(f.scope), r = await f.offer(); assert.equal(r.statusCode, 200, r.body); const offer = r.json().handoff, url = '/handoffs/' + offer.id;
  const headers = await f.login(8, 'target'); assert.equal((await f.send('GET', url, undefined, headers)).statusCode, 200); assert.equal((await f.send('HEAD', url, undefined, headers)).body, ''); assert.equal((await f.send('GET', '', undefined, headers)).statusCode, 409);
  const accepted = await f.send('POST', url + '/accept', f.handoffInput({ skipBacklog: true }), headers); assert.equal(accepted.statusCode, 200, accepted.body); assert.equal(accepted.json().handoff.status, 'accepted'); assert.equal(accepted.json().workerManagedExternally, true); assert.equal(f.fields.automation(f.scope)!.actor, 8); assert.equal(f.fields.automation(f.scope)!.enabled, false); assert.deepEqual(f.fields.history(f.scope), h);
  assert.equal((await f.send('POST', '/configure', f.input(), headers)).statusCode, 200); await f.login(4, 'writer'); assert.equal((await f.send('GET', '', undefined, f.sourceHeaders)).statusCode, 409);
});

test('handoff entry defaults off, authenticates first and write gate never changes existing offer', async t => {
  const off = await fixture(t, { WEB_PROJECTS_AUTOMATION_HANDOFF_ENABLED: 'false' }); assert.equal((await off.send('GET', '/handoffs/not-an-id', undefined, {})).statusCode, 401); assert.equal((await off.send('GET', '/handoffs/not-an-id')).statusCode, 503);
  const f = await fixture(t, { WEB_WRITE_ENABLED: 'false' }); for (const suffix of ['/handoffs/offer', '/handoffs/00000000-0000-4000-8000-000000000000/accept', '/handoffs/00000000-0000-4000-8000-000000000000/cancel']) assert.equal((await f.send('POST', suffix, {})).json().error.code, 'WEB_WRITE_DISABLED'); assert.equal(f.fields.automation(f.scope), undefined);
});

test('fixed handoff accepts its explicit 32KiB input while legacy configuration keeps 4KiB and offered policy is frozen', async t => {
  const f = await fixture(t); await f.pause();
  const legacy = await f.send('POST', '/configure', ' '.repeat(4097) + JSON.stringify(f.input()), { ...f.headers, 'content-type': 'application/json' }); assert.equal(legacy.statusCode, 413);
  const offered = await f.send('POST', '/handoffs/offer', ' '.repeat(5000) + JSON.stringify(f.handoffInput({ revision: 2, to: target })), { ...f.headers, 'content-type': 'application/json' }); assert.equal(offered.statusCode, 200, offered.body);
  assert.equal((await f.send('POST', '/configure', f.input({ enabled: false }))).statusCode, 409); assert.equal(f.fields.automation(f.scope)!.enabled, false);
});

test('strict handoff HTTP rejects stale versions, unknown keys, credentials, no confirmations and wrong target without consuming effects', async t => {
  const f = await fixture(t); await f.pause(); const h = f.fields.history(f.scope);
  for (const extra of [{ confirm: false }, { actorId: 9 }, { token: 'SECRET' }, { revision: 0 }, { fieldRevision: 2 }, { to: { ...target, login: 'renamed' } }, { to: { ...target, token: 'SECRET' } }]) { const r = await f.send('POST', '/handoffs/offer', f.handoffInput({ revision: 2, to: target, ...extra })); assert.ok([400, 403, 404, 409, 422].includes(r.statusCode), r.body); }
  for (const body of ['{"revision":2,"revision":2}', Buffer.from([0xff]), ' '.repeat(32769)]) { const r = await f.send('POST', '/handoffs/offer', body, { ...f.headers, 'content-type': 'application/json' }); assert.ok([400, 413].includes(r.statusCode), r.body); }
  assert.equal((await f.send('POST', '/handoffs/offer', f.handoffInput({ revision: 2, to: target }), { ...f.headers, origin: 'https://evil.invalid' })).statusCode, 403);
  const offered = await f.offer(); assert.equal(offered.statusCode, 200, offered.body); const id = offered.json().handoff.id, headers = await f.login(8, 'target');
  for (const extra of [{ skipBacklog: false }, {}, { confirm: false, skipBacklog: true }, { actorId: 4, skipBacklog: true }, { revision: 9, skipBacklog: true }]) { const r = await f.send('POST', '/handoffs/' + id + '/accept', f.handoffInput(extra), headers); assert.ok([400, 403, 409].includes(r.statusCode), r.body); }
  assert.equal((await f.send('GET', '/handoffs/' + id + '?force=1', undefined, headers)).statusCode, 400); assert.deepEqual(f.fields.history(f.scope), h); assert.equal(f.fields.automation(f.scope)!.actor, 4);
});

test('no handoff enumeration or admin takeover; revoked current writer never receives policy', async t => {
  const f = await fixture(t); await f.pause(); const r = await f.offer(); assert.equal(r.statusCode, 200, r.body); const id = r.json().handoff.id, headers = await f.login(99, 'owner'); f.repo.permissions.admin = true;
  const denied = await f.send('GET', '/handoffs/' + id, undefined, headers); assert.equal(denied.statusCode, 409); assert.doesNotMatch(denied.body, /sourcePolicy|stream|epoch|rules|PRIVATE/); assert.equal((await f.send('GET', '/handoffs', undefined, headers)).statusCode, 404);
  const recipient = await f.login(8, 'target'); f.repo.permissions.push = false; assert.equal((await f.send('GET', '/handoffs/' + id, undefined, recipient)).statusCode, 403); assert.equal(f.fields.automation(f.scope)!.actor, 4);
});

test('source cancellation is terminal and remains available with closed/archived project', async t => {
  const f = await fixture(t); await f.pause(); const r = await f.offer(); assert.equal(r.statusCode, 200, r.body); const id = r.json().handoff.id; f.native.project!.is_closed = true; f.repo.archived = true;
  const n = f.state.requests.filter(p => p.includes('/events/reliable')).length, cancelled = await f.send('POST', '/handoffs/' + id + '/cancel', f.handoffInput()); assert.equal(cancelled.statusCode, 200, cancelled.body); assert.equal(cancelled.json().handoff.status, 'cancelled'); assert.equal(f.state.requests.filter(p => p.includes('/events/reliable')).length, n); assert.equal(f.fields.automation(f.scope)!.enabled, false);
});

test('simultaneous public acceptance requests have one winner and no field/native dispatch', async t => {
  const f = await fixture(t); await f.pause(); const offered = await f.offer(); assert.equal(offered.statusCode, 200, offered.body); const id = offered.json().handoff.id, headers = await f.login(8, 'target'), h = f.fields.history(f.scope);
  const input = f.handoffInput({ skipBacklog: true }), r = await Promise.all([f.send('POST', '/handoffs/' + id + '/accept', input, headers), f.send('POST', '/handoffs/' + id + '/accept', input, headers)]);
  assert.deepEqual(r.map(v => v.statusCode).sort(), [200, 409]); assert.equal(f.fields.automationHandoff(f.scope, id)!.status, 'accepted'); assert.deepEqual(f.fields.history(f.scope), h); assert.equal(f.fields.pendingAutomation(f.scope), undefined);
});

for (const action of ['offer', 'cancel', 'accept'] as const) test(`handoff ${action} committed before logout reports uncertainty rather than a certified state`, async t => {
  const f = await fixture(t); await f.pause(); let id = '', headers = f.sourceHeaders;
  if (action !== 'offer') { const offered = await f.offer(); assert.equal(offered.statusCode, 200, offered.body); id = offered.json().handoff.id; }
  if (action === 'accept') headers = await f.login(8, 'target'); let logout = true;
  f.state.hook = async p => {
    if (!logout || !p.endsWith('/membership/reliable')) return;
    const db = new DatabaseSync(f.files.fields); let saved: boolean; try { saved = action === 'offer' ? !!db.prepare("SELECT 1 FROM project_automation_handoff_records WHERE status='offered'").get() : f.fields.automationHandoff(f.scope, id)!.status === (action === 'cancel' ? 'cancelled' : 'accepted'); } finally { db.close(); }
    if (saved) { logout = false; assert.equal((await f.app.inject({ method: 'POST', url: '/auth/logout', headers })).statusCode, 200); }
  };
  const r = action === 'offer' ? await f.offer() : await f.send('POST', '/handoffs/' + id + '/' + action, f.handoffInput(action === 'accept' ? { skipBacklog: true } : {}), headers);
  assert.equal(logout, false); assert.equal(r.statusCode, 409, r.body); assert.equal(r.json().error.code, 'PROJECT_AUTOMATION_HANDOFF_UNCERTAIN'); assert.equal(f.fields.automation(f.scope)!.actor, action === 'accept' ? 8 : 4);
});

for (const action of ['offer', 'cancel', 'accept'] as const) test(`handoff ${action} saved before revoke reports possibly-saved, with no compensation or effect retry`, async t => {
  const f = await fixture(t); await f.pause(); let id = '', headers = f.sourceHeaders;
  if (action !== 'offer') { const r = await f.offer(); assert.equal(r.statusCode, 200, r.body); id = r.json().handoff.id; }
  if (action === 'accept') headers = await f.login(8, 'target'); let committed = false;
  f.state.hook = p => { const handoff = id ? f.fields.automationHandoff(f.scope, id) : undefined; if (p.endsWith('/membership/reliable') && (action === 'offer' ? (() => { const db = new DatabaseSync(f.files.fields); try { return !!db.prepare("SELECT 1 FROM project_automation_handoff_records WHERE status='offered'").get(); } finally { db.close(); } })() : handoff?.status === (action === 'cancel' ? 'cancelled' : 'accepted'))) { committed = true; f.repo.permissions.push = false; } };
  const r = action === 'offer' ? await f.offer() : await f.send('POST', '/handoffs/' + id + '/' + action, f.handoffInput(action === 'accept' ? { skipBacklog: true } : {}), headers);
  assert.equal(committed, true); assert.equal(r.statusCode, 409, r.body); assert.equal(r.json().error.code, 'PROJECT_AUTOMATION_HANDOFF_UNCERTAIN'); assert.equal(f.fields.automation(f.scope)!.actor, action === 'accept' ? 8 : 4); assert.equal(f.fields.automation(f.scope)!.enabled, false); assert.equal(f.fields.pendingAutomation(f.scope), undefined);
});
