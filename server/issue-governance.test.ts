import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from './app';
import { issueEditingFixture, discussionRow } from './issue-editing.test-fixture';
import { GiteaAdapter } from './gitea';
import { MetadataContext } from './issue-metadata';
import { changeIssueGovernance, issueGovernance } from './issue-governance';

const flags = { WEB_ISSUE_RELATIONS_ENABLED: 'true', WEB_ISSUE_GOVERNANCE_ENABLED: 'true' }, prefix = '/issues/1/governance';
async function fixture(t: { after(fn: () => Promise<void>): void }, env: NodeJS.ProcessEnv = flags) {
  const f = await issueEditingFixture(t, env); f.repo.permissions.admin = true;
  const rows: Record<number, any> = { 1: f.state.issue, 2: { ...discussionRow(), id: 22, number: 2, pull_request: {} }, 3: { ...discussionRow(), id: 23, number: 3 }, 4: { ...discussionRow(), id: 24, number: 4 } };
  for (const row of Object.values(rows)) Object.assign(row, { repository: { id: 10, owner: 'owner', name: 'target' }, pin_order: 0 });
  const extra = { pins: [] as number[], dependencies: { 1: [3], 3: [], 4: [1] } as Record<number, number[]>, before: undefined as undefined | ((p: string, m: string, search: string) => Response | void), after: undefined as undefined | (() => void), list: undefined as undefined | ((p: string, search: string) => unknown) };
  f.state.hook = (p, m, search) => {
    const override = extra.before?.(p, m, search); if (override) return override; if (f.state.denied) return;
    if (p.endsWith('/issues/pinned')) return Response.json(extra.pins.map(n => rows[n]));
    const match = /\/issues\/(\d+)(?:\/(dependencies|blocks|lock|pin))?$/.exec(p); if (!match) return;
    const n = Number(match[1]), action = match[2], row = rows[n]; if (!row) return new Response(null, { status: 404 });
    if (!action) return Response.json(row);
    if (action === 'dependencies' || action === 'blocks') {
      if (extra.list) return Response.json(extra.list(p, search));
      const numbers = action === 'dependencies' ? extra.dependencies[n] || [] : Object.keys(extra.dependencies).map(Number).filter(k => extra.dependencies[k].includes(n)), page = Number(new URLSearchParams(search).get('page') || 1);
      return Response.json(numbers.slice((page - 1) * 50, page * 50).map(i => rows[i]));
    }
    if (action === 'lock') row.is_locked = m === 'PUT';
    if (action === 'pin') { if (m === 'POST') extra.pins.push(n); else extra.pins = extra.pins.filter(i => i !== n); }
    extra.after?.(); return new Response(null, { status: 204 });
  };
  return { ...f, rows, extra, writes: () => f.calls.filter(c => ['PATCH', 'PUT', 'POST', 'DELETE'].includes(c.method) && c.path.startsWith('/api/v1/repos/')) };
}
const snapshot = async (f: Awaited<ReturnType<typeof fixture>>) => { const r = await f.send('GET', prefix); assert.equal(r.statusCode, 200, r.body); return r.json(); };
const input = (s: any, action: 'locked' | 'pinned', value = true) => ({ expectedRevision: s.revision, confirm: true, nonAtomic: true, [action]: value });

test('Issue relation/governance modules are independently default-off and strict flags', async t => {
  const f = await fixture(t, {}); for (const p of ['/issues/1/relations', prefix]) assert.equal((await f.send('GET', p)).statusCode, 503);
  assert.equal((await f.send('POST', prefix + '/lock', {})).statusCode, 503); assert.equal(f.writes().length, 0);
  for (const key of Object.keys(flags)) await assert.rejects(createApp({ env: { MODE: 'demo', [key]: 'yes' }, staticRoot: false }), new RegExp(key));
  const read = await fixture(t, { WEB_ISSUE_RELATIONS_ENABLED: 'true' }); assert.equal((await read.send('GET', '/issues/1/relations')).statusCode, 200); assert.equal((await read.send('GET', prefix)).statusCode, 503);
});
test('relations preserve native directions, project no body/URLs/users, permit readonly and archived reads', async t => {
  const f = await fixture(t); f.repo.permissions.push = false; f.repo.permissions.admin = false; f.repo.archived = true;
  const r = await f.send('GET', '/issues/1/relations'); assert.equal(r.statusCode, 200, r.body); const s = r.json(); assert.deepEqual(s.dependencies.map((r: any) => r.number), [3]); assert.deepEqual(s.blocks.map((r: any) => r.number), [4]); assert.equal(s.complete, true); assert.equal(s.nonAtomic, true); assert.doesNotMatch(r.body, /PRIVATE-ORIGINAL-BODY|repository|user|http:/); assert.equal(f.writes().length, 0);
});
test('relations refuse PR/foreign relations, malformed rows, duplicates, disabled units and revoked access', async t => {
  for (const kind of ['foreign', 'pull', 'duplicate', 'badTitle', 'badId', 'badNumber', 'missingRepo']) {
    const f = await fixture(t); if (kind === 'foreign') f.rows[3].repository.id = 99; if (kind === 'pull') f.rows[3].pull_request = {}; if (kind === 'duplicate') f.extra.dependencies[1] = [3, 3]; if (kind === 'badTitle') f.rows[3].title = '\ud800'; if (kind === 'badId') f.rows[3].id = 0; if (kind === 'badNumber') f.rows[3].number = 0; if (kind === 'missingRepo') delete f.rows[3].repository;
    assert.equal((await f.send('GET', '/issues/1/relations')).statusCode, ['foreign', 'pull'].includes(kind) ? 422 : 502, kind); assert.equal(f.writes().length, 0);
  }
  const f = await fixture(t); f.repo.has_issues = false; assert.equal((await f.send('GET', '/issues/1/relations')).statusCode, 422); f.repo.has_issues = true; f.state.denied = true; assert.equal((await f.send('GET', '/issues/1/relations')).statusCode, 404);
});
test('relations require complete bounded pagination and stable double observations, not truncation', async t => {
  const f = await fixture(t); const many = Array.from({ length: 100 }, (_, i) => ({ ...f.rows[3], id: 100 + i, number: 100 + i }));
  f.extra.list = (p, search) => p.endsWith('/blocks') ? [] : many.slice((Number(new URLSearchParams(search).get('page')) - 1) * 50, Number(new URLSearchParams(search).get('page')) * 50);
  assert.equal((await f.send('GET', '/issues/1/relations')).json().dependencies.length, 100);
  f.extra.list = p => p.endsWith('/blocks') ? [] : many.slice(0, 50); assert.equal((await f.send('GET', '/issues/1/relations')).statusCode, 502);
  f.extra.list = (p, search) => p.endsWith('/blocks') ? [] : many.slice((Number(new URLSearchParams(search).get('page')) - 1) * 50, Number(new URLSearchParams(search).get('page')) * 50).concat(new URLSearchParams(search).get('page') === '3' ? [{ ...f.rows[3], id: 999, number: 999 }] : []); assert.equal((await f.send('GET', '/issues/1/relations')).statusCode, 413);
  f.extra.list = undefined; let n = 0; f.extra.before = (p, m) => { if (p.endsWith('/dependencies') && m === 'GET' && ++n === 2) f.rows[3].title = 'Changed'; }; assert.equal((await f.send('GET', '/issues/1/relations')).statusCode, 409);
});
test('governance requires current admin even for author/write; archived/disabled/PR never dispatch', async t => {
  const f = await fixture(t); f.repo.permissions.admin = false; assert.equal((await f.send('GET', prefix)).statusCode, 403); f.repo.permissions.admin = true;
  const s = await snapshot(f); f.repo.archived = true; assert.equal((await f.send('POST', prefix + '/lock', input(s, 'locked'))).statusCode, 409); f.repo.archived = false; f.repo.has_issues = false; assert.equal((await f.send('POST', prefix + '/pin', input(s, 'pinned'))).statusCode, 422);
  f.repo.has_issues = true; assert.equal((await f.send('GET', '/issues/2/governance')).statusCode, 404); assert.equal(f.writes().length, 0);
});
test('governance lock/unlock and pin/unpin dispatch only the narrow native operations', async t => {
  const f = await fixture(t); f.extra.pins = [4]; const before = structuredClone(f.rows[1]);
  for (const [action, field, value] of [['lock', 'locked', true], ['lock', 'locked', false], ['pin', 'pinned', true], ['pin', 'pinned', false]] as const) {
    const s = await snapshot(f); assert.equal(s.nonAtomic, true); const r = await f.send('POST', prefix + '/' + action, input(s, field, value)); assert.equal(r.statusCode, 200, r.body); assert.equal(r.json()[field], value); assert.equal(r.headers['cache-control'], 'no-store, private');
  }
  assert.deepEqual(f.extra.pins, [4]); assert.deepEqual(f.rows[1], before); assert.deepEqual(f.writes().map(c => [c.method, c.path.split('/').at(-1), c.body]), [['PUT', 'lock', {}], ['DELETE', 'lock', undefined], ['POST', 'pin', undefined], ['DELETE', 'pin', undefined]]);
});
test('governance inputs and HTTP boundaries are strict; no-op and stale revisions do not write', async t => {
  const f = await fixture(t), s = await snapshot(f), value = input(s, 'locked');
  for (const key of Object.keys(value)) { const v: any = { ...value }; delete v[key]; assert.equal((await f.send('POST', prefix + '/lock', v)).statusCode, 400); }
  for (const extra of [{ nonAtomic: false }, { confirm: false }, { locked: 'true' }, { expectedRevision: 'x' }, { reason: 'spam' }, { pinned: true }, { force: true }, { title: 'bad' }]) assert.equal((await f.send('POST', prefix + '/lock', { ...value, ...extra })).statusCode, 400);
  assert.equal((await f.send('POST', prefix + '/lock', input(s, 'locked', false))).statusCode, 409); f.rows[1].body = 'Concurrent body'; assert.equal((await f.send('POST', prefix + '/lock', value)).statusCode, 409);
  for (const p of [prefix, '/issues/1/relations']) { assert.equal((await f.send('GET', p + '?x=1')).statusCode, 400); for (const method of ['GET', 'HEAD'] as const) assert.equal((await f.send(method, p, {})).statusCode, 400); }
  assert.equal((await f.app.inject('/api/portal/v1/repos/10' + prefix)).statusCode, 401); assert.equal((await f.send('POST', prefix + '/lock', value, { ...f.headers, 'x-csrf-token': '' })).statusCode, 403); assert.equal((await f.send('POST', prefix + '/lock', { ...value, reason: 'x'.repeat(17000) })).statusCode, 413); assert.equal(f.writes().length, 0);
});
test('governance double precheck detects changed pins, lock, metadata and late admin revocation', async t => {
  for (const kind of ['pins', 'locked', 'metadata', 'role', 'actor', 'unit']) {
    const f = await fixture(t), s = await snapshot(f); let n = 0;
    f.extra.before = (p, m) => { if (p.endsWith('/issues/1') && m === 'GET' && ++n === 2) { if (kind === 'pins') f.extra.pins = [3]; if (kind === 'locked') f.rows[1].is_locked = true; if (kind === 'metadata') f.rows[1].labels = []; if (kind === 'role') f.repo.permissions.admin = false; if (kind === 'actor') f.state.actor = 3; if (kind === 'unit') f.repo.has_issues = false; } };
    assert.equal((await f.send('POST', prefix + '/pin', input(s, 'pinned'))).statusCode, kind === 'role' ? 403 : kind === 'actor' ? 401 : kind === 'unit' ? 422 : 409, kind); assert.equal(f.writes().length, 0);
  }
});
test('governance malformed upstream pins/lock and pagination anomalies never become success', async t => {
  for (const kind of ['locked', 'pins', 'foreign', 'duplicate', 'number']) {
    const f = await fixture(t); if (kind === 'locked') delete f.rows[1].is_locked; if (kind === 'pins') f.extra.before = p => p.endsWith('/issues/pinned') ? Response.json({}) : undefined; if (kind === 'foreign') { f.extra.pins = [3]; f.rows[3].repository.id = 99; } if (kind === 'duplicate') f.extra.pins = [3, 3]; if (kind === 'number') f.rows[1].number = 9;
    assert.equal((await f.send('GET', prefix)).statusCode, kind === 'foreign' ? 422 : 502, kind); assert.equal(f.writes().length, 0);
  }
});
test('governance every dispatched error/readback failure is unknown and never retried or compensated', async t => {
  for (const action of ['lock', 'pin'] as const) for (const kind of ['network', '403', '404', '500', 'text', 'metadata', 'locked', 'pins', 'revoked', 'actor']) {
    const f = await fixture(t), s = await snapshot(f); f.extra.pins = [];
    if (/^\d+$/.test(kind)) f.extra.before = (p, m) => p.endsWith('/' + action) && m !== 'GET' ? new Response(null, { status: Number(kind) }) : undefined;
    else f.extra.after = () => { if (kind === 'network') throw Error('reply lost'); if (kind === 'text') f.rows[1].body = 'Changed'; if (kind === 'metadata') f.rows[1].labels = []; if (kind === 'locked') f.rows[1].is_locked = action === 'lock' ? false : true; if (kind === 'pins') f.extra.pins = action === 'pin' ? [] : [3]; if (kind === 'revoked') f.state.denied = true; if (kind === 'actor') f.state.actor = 3; };
    const r = await f.send('POST', prefix + '/' + action, input(s, action === 'lock' ? 'locked' : 'pinned')); assert.equal(r.statusCode, 503, action + kind); assert.equal(r.json().error.code, 'ISSUE_GOVERNANCE_UNCERTAIN'); assert.equal(f.writes().length, 1); assert.doesNotMatch(r.body, /PRIVATE-ORIGINAL-BODY/);
  }
});
test('governance writes are denied in maintenance mode', async t => {
  const f = await fixture(t, { ...flags, MAINTENANCE_MODE: 'true' }), s = await snapshot(f); assert.equal((await f.send('POST', prefix + '/lock', input(s, 'locked'))).statusCode, 503); assert.equal(f.writes().length, 0);
});
test('locking an already pinned Issue permits native updatedAt advancement without treating it as another pin change', async t => {
  const f = await fixture(t); f.extra.pins = [4, 1]; const s = await snapshot(f); f.extra.after = () => { f.rows[1].updated_at = '2026-11-12T00:00:00Z'; };
  const r = await f.send('POST', prefix + '/lock', input(s, 'locked')); assert.equal(r.statusCode, 200, r.body); assert.deepEqual(r.json().pins.map((p: any) => p.number), [4, 1]); assert.equal(r.json().locked, true);
});
test('governance rejects a pin entry reusing source identity with a mismatched number', async t => {
  const f = await fixture(t); f.extra.pins = [3]; f.rows[3].id = f.rows[1].id; assert.equal((await f.send('GET', prefix)).statusCode, 502);
});
test('relation response is discarded after final source change, session change or revocation', async t => {
  for (const kind of ['source', 'actor', 'revoke']) {
    const f = await fixture(t); let n = 0; f.extra.before = (p, m) => { if (p.endsWith('/issues/1') && m === 'GET' && ++n === 2) { if (kind === 'source') f.rows[1].body = 'Late content'; if (kind === 'actor') f.state.actor = 3; if (kind === 'revoke') f.state.denied = true; } };
    const r = await f.send('GET', '/issues/1/relations'); assert.equal(r.statusCode, kind === 'source' ? 409 : kind === 'actor' ? 401 : 404); assert.doesNotMatch(r.body, /PRIVATE-ORIGINAL-BODY/);
  }
});
test('governance audit is ID-only and failed audit cannot return definite write success', async t => {
  for (const action of ['lock', 'pin'] as const) for (const fail of [false, true]) {
    const f = await fixture(t), adapter = new GiteaAdapter({ giteaUrl: 'http://127.0.0.1:3980', clientId: '', clientSecret: '', portalOrigin: 'http://127.0.0.1:4180' }, f.fetcher), identity = { user: { id: 2, login: 'member', name: 'Member' }, accessToken: 'fixture-editing-token' }, events: unknown[][] = [];
    const c = await MetadataContext.open(adapter, 10, async () => ({ identity, repo: await adapter.repo(identity, 10) }), (...e: unknown[]) => { events.push(e); if (fail) throw Error('audit unavailable'); }, false), s = await issueGovernance(c, 1), v = input(s, action === 'lock' ? 'locked' : 'pinned');
    if (fail) await assert.rejects(changeIssueGovernance(c, 1, action, v), (e: any) => e.code === 'ISSUE_GOVERNANCE_UNCERTAIN'); else await changeIssueGovernance(c, 1, action, v);
    assert.equal(events.length, 1); assert.doesNotMatch(JSON.stringify(events), /PRIVATE-ORIGINAL-BODY|Original title|fixture-editing-token/); assert.equal(f.writes().length, 1);
  }
});
