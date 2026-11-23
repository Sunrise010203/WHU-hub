import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync } from 'node:fs';
import os from 'node:os';
import { DatabaseSync } from 'node:sqlite';
import { createApp } from './app';
import { burndownHTTPFixture, burndownHTTPFlags } from './project-burndown-http.test-fixture';

test('burndown authenticates first and is separately default-off', async t => {
  const f = await burndownHTTPFixture(t, { WEB_PROJECTS_BURNDOWN_ENABLED: 'false' });
  assert.equal((await f.send(undefined, { origin: f.env.PORTAL_ORIGIN })).statusCode, 403);
  const session = await f.app.inject('/api/portal/v1/me'), cookie = String(session.headers['set-cookie']).split(';')[0];
  assert.equal((await f.send(f.input, { cookie, origin: f.env.PORTAL_ORIGIN, 'x-csrf-token': session.json().csrfToken })).statusCode, 401);
  assert.equal((await f.send()).statusCode, 503); assert.equal(f.state.feeds, 0);
});
test('burndown registered HTTP returns actual count and native seconds without business writes or sensitive history', async t => {
  const f = await burndownHTTPFixture(t); const before = f.fields.get(f.scope), r = await f.send(); assert.equal(r.statusCode, 200, r.body); assert.equal(r.json().chart.points[0].remaining, '1');
  assert.equal((await f.send({ ...f.input, metric: { type: 'native-estimate' } })).json().chart.points[0].remaining, '60'); assert.ok(f.state.feeds >= 6);
  assert.equal(r.headers['cache-control'], 'no-store, private'); assert.equal(r.headers.vary, 'Cookie'); assert.doesNotMatch(r.body, /PRIVATE|accessToken|before_data|next_cursor|binding|sqlite/); assert.deepEqual(f.fields.get(f.scope), before); assert.ok(f.state.requests.every(p => !p.startsWith('POST /api/')));
  for (const method of ['GET', 'HEAD'] as const) { const count = f.state.feeds; assert.equal((await f.app.inject({ method, url: '/api/portal/v1/repos/1/projects/2/burndown/preview', headers: f.headers })).statusCode, 404); assert.equal(f.state.feeds, count); }
});
test('burndown validates strict byte input metric dates query CSRF and forbids client history', async t => {
  const f = await burndownHTTPFixture(t);
  for (const body of [{}, { ...f.input, token: 'secret' }, { ...f.input, events: [] }, { ...f.input, metric: { type: 'field', fieldId: 'invalid' } }, { ...f.input, metric: { type: 'count', actorId: 4 } }, { ...f.input, to: '2099-01-01' }, '{"from":"x","from":"y"}', Buffer.from([0xff]), ' '.repeat(4097)]) assert.ok([400, 413].includes((await f.send(body, { ...f.headers, 'content-type': 'application/json' })).statusCode));
  assert.equal((await f.send(f.input, f.headers, '?force=true')).statusCode, 400); assert.equal((await f.send(f.input, { ...f.headers, origin: 'http://attacker.invalid' })).statusCode, 403); assert.equal(f.state.feeds, 0);
});
test('burndown uses actual SQL historical values and refuses missing weights instead of current defaults', async t => {
  const f = await burndownHTTPFixture(t); const field = f.fields.field(f.scope, undefined, 'create', { revision: 0, name: 'Points', type: 'number' }).fields[0].id, body = { ...f.input, metric: { type: 'field', fieldId: field } };
  assert.equal((await f.send(body)).statusCode, 409); f.fields.values(f.scope, 1, { id: 10, number: 3, kind: 'issue' }, { [field]: 5 }); const r = await f.send(body); assert.equal(r.statusCode, 200, r.body); assert.equal(r.json().chart.points[0].remaining, '5'); assert.equal(f.fields.revision(f.scope), 2);
});
test('burndown detects actual native estimate-only change at its fresh final horizon', async t => {
  const f = await burndownHTTPFixture(t), issue = JSON.parse(f.raw.baseline.find(b => b.kind === 'issue')!.data);
  f.state.page = (p, read) => read === 3 ? { ...p, events: [{ key: 'e'.repeat(64), kind: 'issue.updated', project_id: 0, issue_id: 10, before_data: JSON.stringify(issue), after_data: JSON.stringify({ ...issue, time_estimate: 120 }), observed_unix: Math.floor(Date.now() / 1000) }] } : p;
  const r = await f.send({ ...f.input, metric: { type: 'native-estimate' } }); assert.equal(r.statusCode, 409, r.body); assert.equal(r.json().error.code, 'PROJECT_BURNDOWN_CHANGED'); assert.doesNotMatch(r.body, /points|remaining/);
});
test('burndown refuses current membership and closed-state disagreement even with unchanged feed', async t => {
  const f = await burndownHTTPFixture(t); f.native.issues[0].issue.state = 'closed'; const r = await f.send(); assert.equal(r.statusCode, 409, r.body); assert.doesNotMatch(r.body, /points|remaining/);
});
test('burndown final asynchronous authorization cannot revive logout or return revoked history', async t => {
  const f = await burndownHTTPFixture(t); f.state.hook = p => { if (f.state.feeds >= 2 && p.endsWith('/membership/reliable')) f.state.denied = true; };
  const r = await f.send(); assert.ok([404, 409].includes(r.statusCode), r.body); assert.doesNotMatch(r.body, /points|remaining|epoch/);
});
test('burndown SQL change during final feed read rejects instead of returning a mixed revision', async t => {
  const f = await burndownHTTPFixture(t), field = f.fields.field(f.scope, undefined, 'create', { revision: 0, name: 'Points', type: 'number' }).fields[0].id; f.fields.values(f.scope, 1, { id: 10, number: 3, kind: 'issue' }, { [field]: 5 });
  f.state.hook = p => { if (f.state.feeds === 2 && p.endsWith('/events/reliable')) f.fields.values(f.scope, 2, { id: 10, number: 3, kind: 'issue' }, { [field]: 9 }); };
  const r = await f.send({ ...f.input, metric: { type: 'field', fieldId: field } }); assert.equal(r.statusCode, 409, r.body); assert.equal(f.fields.revision(f.scope), 3);
});
test('burndown refuses malformed feed and incomplete bounded catch-up without returning partial chart', async t => {
  const f = await burndownHTTPFixture(t); f.state.page = p => ({ ...p, caught_up: false }); const r = await f.send(); assert.equal(r.statusCode, 413, r.body); assert.doesNotMatch(r.body, /points|remaining/);
});
test('burndown startup requires dependencies private persistent and distinct storage', async () => {
  for (const extra of [{ WEB_PROJECTS_BURNDOWN_ENABLED: 'yes' }, { WEB_PROJECTS_BURNDOWN_ENABLED: 'true' }, { ...burndownHTTPFlags, PROJECT_BURNDOWN_DB_PATH: ':memory:', PROJECT_FIELDS_DB_PATH: ':memory:' }, { ...burndownHTTPFlags, PROJECT_BURNDOWN_DB_PATH: path.resolve('public/forbidden-burndown.sqlite'), PROJECT_FIELDS_DB_PATH: path.resolve('public/forbidden-fields.sqlite') }]) await assert.rejects(createApp({ env: { MODE: 'demo', ...extra }, staticRoot: false }));
});
test('burndown metric type is a primitive enum, never a coerced array or object', async t => {
  const f = await burndownHTTPFixture(t);
  for (const type of [['count'], { toString: 0 }, { type: 'count' }, null, 1]) { const r = await f.send({ ...f.input, metric: { type } }); assert.equal(r.statusCode, 400, r.body); }
  assert.equal(f.state.feeds, 0);
});

for (const type of ['multi_select', 'iteration', 'recurring_iteration', 'formula', 'required'] as const) test('burndown preserves disabled '+type+' gates even for archived historical definitions', async t => {
  const f = await burndownHTTPFixture(t), points = f.fields.field(f.scope, undefined, 'create', { revision: 0, name: 'Points', type: 'number' }).fields[0].id;
  let state = f.fields.values(f.scope, 1, { id: 10, number: 3, kind: 'issue' }, { [points]: 5 });
  if (type === 'required') state = f.fields.required(f.scope, points, state.revision, true, () => {});
  else {
    const extra = type === 'formula' ? { formula: { op: 'multiply', left: { fieldId: points }, right: 2 } } : type === 'iteration' ? { iterations: [{ name: 'Sprint', startDate: '2026-11-01', endDate: '2026-12-01' }] } : type === 'recurring_iteration' ? { recurrence: { startDate: '2026-11-01', durationDays: 7, gapDays: 0 } } : { options: ['Blue'] };
    state = f.fields.field(f.scope, undefined, 'create', { revision: state.revision, name: 'Historical', type, ...extra }); state = f.fields.field(f.scope, state.fields[1].id, 'archive', { revision: state.revision });
  }
  const r = await f.send({ ...f.input, metric: { type: 'field', fieldId: points } }); assert.equal(r.statusCode, 503, r.body); assert.doesNotMatch(r.body, /points|remaining/);
  assert.equal((await f.send()).statusCode, 200, 'native count must not read unrelated SQL history');
});
test('burndown logout during a native observation cannot return chart or durable facts', async t => {
  const f = await burndownHTTPFixture(t); let logout = true;
  f.state.hook = async p => { if (logout && f.state.feeds >= 2 && p.endsWith('/membership/reliable')) { logout = false; assert.equal((await f.app.inject({ method: 'POST', url: '/auth/logout', headers: f.headers })).statusCode, 200); } };
  const r = await f.send(); assert.equal(logout, false); assert.equal(r.statusCode, 401, r.body); assert.doesNotMatch(r.body, /points|remaining|epoch/);
});
test('burndown last awaited native repo request rejects actual final read revocation', async t => {
  const f = await burndownHTTPFixture(t); const before = f.state.requests.length; assert.equal((await f.send()).statusCode, 200); const count = f.state.requests.length - before; let reads = 0, revoked = false;
  f.state.hook = p => { if (++reads === count) { assert.equal(p, '/api/v1/repositories/1'); revoked = true; f.state.denied = true; } };
  const r = await f.send(); assert.equal(revoked, true); assert.equal(r.statusCode, 404, r.body); assert.doesNotMatch(r.body, /points|remaining|epoch/);
});
test('burndown two actual HTTP readers race durable cursor CAS with one winner and no retry', async t => {
  const f = await burndownHTTPFixture(t); let entered = 0, release!: () => void; const gate = new Promise<void>(resolve => { release = resolve; });
  f.state.hook = async p => { if (p.endsWith('/events/reliable') && entered < 2) { if (++entered === 2) release(); await gate; } };
  const responses = await Promise.all([f.send(), f.send()]); assert.equal(entered, 2); assert.deepEqual(responses.map(r => r.statusCode).sort(), [200, 409]); assert.ok(responses.find(r => r.statusCode === 409)!.json().error.code.includes('CHECKPOINT'));
});
test('burndown only read permission and closed archived Project remain readable', async t => {
  const f = await burndownHTTPFixture(t); f.repo.archived = true; f.native.projects_write = false; f.native.project!.is_closed = true;
  const b = f.raw.baseline.find(b => b.kind === 'project')!; b.data = JSON.stringify({ ...JSON.parse(b.data), is_closed: true }); const r = await f.send(); assert.equal(r.statusCode, 200, r.body);
});
test('burndown storage rejects real junction static paths database aliases and missing drive roots', async t => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'burndown-storage-')), serving = path.join(dir, 'static'), alias = path.join(dir, 'alias'); mkdirSync(serving); symlinkSync(serving, alias, process.platform === 'win32' ? 'junction' : 'dir'); t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = path.join(serving, 'state.sqlite'), viaAlias = path.join(alias, 'state.sqlite');
  await assert.rejects(createApp({ env: { MODE: 'demo', ...burndownHTTPFlags, PROJECT_BURNDOWN_DB_PATH: viaAlias, PROJECT_FIELDS_DB_PATH: path.join(dir, 'fields.sqlite') }, staticRoot: serving }), /publicly served/);
  await assert.rejects(createApp({ env: { MODE: 'demo', ...burndownHTTPFlags, PROJECT_BURNDOWN_DB_PATH: viaAlias, PROJECT_FIELDS_DB_PATH: file }, staticRoot: false }), /distinct dedicated/); assert.equal(existsSync(file), false);
  if (process.platform === 'win32') { const drive = ['Z', 'Y', 'X', 'W', 'V'].find(d => !existsSync(d + ':\\')); assert.ok(drive); await assert.rejects(createApp({ env: { MODE: 'demo', ...burndownHTTPFlags, PROJECT_BURNDOWN_DB_PATH: drive + ':\\burndown.sqlite', PROJECT_FIELDS_DB_PATH: path.join(dir, 'fields.sqlite') }, staticRoot: false }), /Cannot resolve burndown database path/); }
});
test('burndown final native close-reopen ABA rejects even when current closed/count return to the same values', async t => {
  const f = await burndownHTTPFixture(t), issue = JSON.parse(f.raw.baseline.find(b => b.kind === 'issue')!.data), closed = { ...issue, is_closed: true, closed_unix: Math.floor(Date.now() / 1000) };
  f.state.page = (p, read) => read === 3 ? { ...p, events: [
    { key: 'e'.repeat(64), kind: 'issue.updated', project_id: 0, issue_id: 10, before_data: JSON.stringify(issue), after_data: JSON.stringify(closed), observed_unix: Math.floor(Date.now() / 1000) },
    { key: 'f'.repeat(64), kind: 'issue.updated', project_id: 0, issue_id: 10, before_data: JSON.stringify(closed), after_data: JSON.stringify(issue), observed_unix: Math.floor(Date.now() / 1000) },
  ] } : p;
  const r = await f.send(); assert.equal(r.statusCode, 409, r.body); assert.equal(r.json().error.code, 'PROJECT_BURNDOWN_CHANGED');
});
test('burndown completes an old horizon then opens a new one before calculation, not stale caught-up data', async t => {
  const f = await burndownHTTPFixture(t), issue = JSON.parse(f.raw.baseline.find(b => b.kind === 'issue')!.data);
  f.state.page = (p, read) => read === 1 ? { ...p, caught_up: false } : read === 3 ? { ...p, events: [{ key: 'e'.repeat(64), kind: 'issue.updated', project_id: 0, issue_id: 10, before_data: JSON.stringify(issue), after_data: JSON.stringify({ ...issue, time_estimate: 120 }), observed_unix: Math.floor(Date.now() / 1000) }] } : p;
  const r = await f.send({ ...f.input, metric: { type: 'native-estimate' } }); assert.equal(r.statusCode, 200, r.body); assert.equal(r.json().chart.points[0].remaining, '120'); assert.equal(f.state.feeds, 4);
});
test('burndown real enabled formula history returns its actual computed weight and read leaves SQL unchanged', async t => {
  const f = await burndownHTTPFixture(t, { WEB_PROJECTS_FORMULAS_ENABLED: 'true' }), points = f.fields.field(f.scope, undefined, 'create', { revision: 0, name: 'Points', type: 'number' }).fields[0].id;
  let state = f.fields.values(f.scope, 1, { id: 10, number: 3, kind: 'issue' }, { [points]: 5 }); state = f.fields.field(f.scope, undefined, 'create', { revision: state.revision, name: 'Double', type: 'formula', formula: { op: 'multiply', left: { fieldId: points }, right: 2 } });
  const before = f.fields.history(f.scope), r = await f.send({ ...f.input, metric: { type: 'field', fieldId: state.fields[1].id } }); assert.equal(r.statusCode, 200, r.body); assert.equal(r.json().chart.points[0].remaining, '10'); assert.deepEqual(f.fields.history(f.scope), before);
});
test('burndown missing durable manifest cannot infer a new history or return a shortened chart', async t => {
  const f = await burndownHTTPFixture(t); assert.equal((await f.send()).statusCode, 200); const db = new DatabaseSync(f.files.events);
  try { db.exec('DELETE FROM project_event_history_heads'); const r = await f.send(); assert.equal(r.statusCode, 409, r.body); assert.equal(r.json().error.code, 'PROJECT_EVENT_HISTORY_UNAVAILABLE'); assert.equal(db.prepare('SELECT count(*) AS n FROM project_event_history_heads').get()!.n, 0); } finally { db.close(); }
});
