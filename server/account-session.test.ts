import test from 'node:test';
import assert from 'node:assert/strict';
import { accountHttpFixture, accountRoot as root, deferred } from './account-test-support';

test('session list uses independent public handles, lists own sessions only and never returns credentials', async t => {
  const f = await accountHttpFixture(); t.after(() => f.app.close()); const a = await f.login(), b = await f.login(), other = await f.login('bob');
  const response = await f.app.inject({ url: root + '/sessions', headers: a }); assert.equal(response.statusCode, 200, response.body);
  assert.equal(response.json().items.length, 2); assert.equal(response.json().items.filter((s: any) => s.current).length, 1);
  for (const item of response.json().items) {
    assert.deepEqual(Object.keys(item).sort(), ['createdAt', 'current', 'expiresAt', 'id']); assert.notEqual(item.id, a.cookie.split('=')[1]); assert.notEqual(item.id, b.cookie.split('=')[1]); assert.ok(Date.parse(item.expiresAt) > Date.parse(item.createdAt));
  }
  assert.equal((await f.app.inject({ url: root + '/sessions', headers: other })).json().items.length, 1);
  assert.equal((await f.app.inject({ url: root + '/sessions?owner=bob', headers: a })).statusCode, 400);
});
test('revoke individual/other/current sessions immediately invalidates old cookies but not foreign sessions', async t => {
  const f = await accountHttpFixture(); t.after(() => f.app.close()); const a = await f.login(), b = await f.login(), other = await f.login('bob');
  const list = (await f.app.inject({ url: root + '/sessions', headers: a })).json().items, second = list.find((s: any) => !s.current);
  assert.equal((await f.app.inject({ method: 'DELETE', url: root + '/sessions/' + second.id, headers: other, payload: { confirm: true } })).statusCode, 404);
  assert.equal((await f.app.inject({ method: 'DELETE', url: root + '/sessions/' + second.id, headers: { cookie: a.cookie }, payload: { confirm: true } })).statusCode, 403);
  assert.equal((await f.app.inject({ method: 'DELETE', url: root + '/sessions/' + second.id, headers: a, payload: { confirm: true } })).statusCode, 200);
  assert.equal((await f.app.inject({ url: root + '/profile', headers: b })).statusCode, 401);
  assert.equal((await f.app.inject({ url: root + '/profile', headers: other })).statusCode, 200);
  const c = await f.login();
  const revoked = await f.app.inject({ method: 'POST', url: root + '/sessions/revoke-others', headers: a, payload: { confirm: true } }); assert.equal(revoked.statusCode, 200, revoked.body); assert.equal(revoked.json().revoked, 1);
  assert.equal((await f.app.inject({ url: root + '/profile', headers: c })).statusCode, 401);
  const current = list.find((s: any) => s.current);
  assert.equal((await f.app.inject({ method: 'DELETE', url: root + '/sessions/' + current.id, headers: a, payload: { confirm: true } })).statusCode, 200);
  assert.equal((await f.app.inject({ url: root + '/profile', headers: a })).statusCode, 401);
});
test('revocation stops an authentication already waiting on upstream, including existing non-account routes', async t => {
  for (const url of [root + '/profile', '/api/portal/v1/repos', '/api/portal/v1/me']) {
    const f = await accountHttpFixture(); t.after(() => f.app.close()); const a = await f.login(), b = await f.login();
    const target = (await f.app.inject({ url: root + '/sessions', headers: a })).json().items.find((s: any) => !s.current);
    const entered = deferred(), resume = deferred(); let blocked = false;
    f.controls.userRead = async () => { if (!blocked) { blocked = true; entered.resolve(); await resume.promise; } };
    const pending = f.app.inject({ url, headers: b }); const running = pending.then(r => r); await entered.promise;
    const revoke = await f.app.inject({ method: 'DELETE', url: root + '/sessions/' + target.id, headers: a, payload: { confirm: true } }); assert.equal(revoke.statusCode, 200, revoke.body); resume.resolve();
    const result = await running;
    if (url.endsWith('/me')) { assert.equal(result.statusCode, 200); assert.equal(result.json().user, null); }
    else assert.equal(result.statusCode, 401, result.body);
  }
});
test('revocation before write dispatch blocks it; revocation after dispatch produces unknown outcome, not success', async t => {
  for (const late of [false, true]) {
    const f = await accountHttpFixture(); t.after(() => f.app.close()); const a = await f.login(), b = await f.login();
    const p = (await f.app.inject({ url: root + '/profile', headers: b })).json(), target = (await f.app.inject({ url: root + '/sessions', headers: a })).json().items.find((s: any) => !s.current);
    const entered = deferred(), resume = deferred(); let blocked = false;
    f.controls[late ? 'write' : 'profileRead'] = async () => { if (!blocked) { blocked = true; entered.resolve(); await resume.promise; } };
    const pending = f.app.inject({ method: 'PATCH', url: root + '/profile', headers: b, payload: { expectedRevision: p.revision, changes: { fullName: 'Late' }, confirm: true } }); const running = pending.then(r => r); await entered.promise;
    assert.equal((await f.app.inject({ method: 'DELETE', url: root + '/sessions/' + target.id, headers: a, payload: { confirm: true } })).statusCode, 200); resume.resolve();
    const result = await running; assert.equal(result.statusCode, late ? 503 : 401, result.body); if (late) assert.equal(result.json().error.code, 'WRITE_OUTCOME_UNKNOWN'); assert.equal(f.writes, late ? 1 : 0);
  }
});
test('session writes obey consent, maintenance and feature gates', async t => {
  for (const env of [{}, { WEB_ACCOUNT_WRITE_ENABLED: 'false' }, { MAINTENANCE_MODE: 'true' }]) {
    const f = await accountHttpFixture(env); t.after(() => f.app.close()); const headers = await f.login();
    const r = await f.app.inject({ method: 'POST', url: root + '/sessions/revoke-others', headers, payload: {} }); assert.equal(r.statusCode, Object.keys(env).length ? 503 : 400, r.body);
  }
});
test('expired sessions are unusable and not listed; the fixed session page contains at most 20 entries', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  const f = await accountHttpFixture(); t.after(() => f.app.close()); const expired = await f.login();
  t.mock.timers.tick(9 * 60 * 60 * 1000);
  assert.equal((await f.app.inject({ url: root + '/profile', headers: expired })).statusCode, 401);
  const current = await f.login();
  assert.equal((await f.app.inject({ url: root + '/sessions', headers: current })).json().items.length, 1);
  for (let i = 0; i < 20; i++) await f.login();
  const first = (await f.app.inject({ url: root + '/sessions', headers: current })).json(); assert.equal(first.items.length, 20); assert.equal(first.hasMore, true);
  const second = (await f.app.inject({ url: root + '/sessions?page=2', headers: current })).json(); assert.equal(second.items.length, 1); assert.equal(second.hasMore, false);
  assert.equal(new Set([...first.items, ...second.items].map((s: any) => s.id)).size, 21);
  assert.equal((await f.app.inject({ url: root + '/sessions?page=0', headers: current })).statusCode, 400);
});
