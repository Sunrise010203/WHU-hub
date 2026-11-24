import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { issueEditingFixture } from './issue-editing.test-fixture';

const route = '/api/portal/v1/social/users/member/contributions';
const scopes = ['public-only', 'read:issue', 'read:repository', 'read:user'];
const readToken = 'a'.repeat(40);
const date = (time: number) => new Date(time + 8 * 3_600_000).toISOString().slice(0, 10);

async function fixture(t: Parameters<typeof issueEditingFixture>[0]) {
  const directory = mkdtempSync(path.join(tmpdir(), 'whu-contributions-')), dbPath = path.join(directory, 'public.sqlite');
  const f = await issueEditingFixture(t, { WEB_PUBLIC_CONTRIBUTIONS_ENABLED: 'true', PUBLIC_CONTRIBUTIONS_DB_PATH: dbPath, PUBLIC_CONTRIBUTIONS_READ_TOKEN: readToken });
  t.after(async () => { await f.app.close(); rmSync(directory, { recursive: true, force: true }); });
  const state = { hidden: false, visibility: 'public', deleted: false, invalidReader: false, total: undefined as string | undefined, failFeed: false, events: [] as Array<Record<string, unknown>>, now: Date.now(), writes: 0 };
  f.repo.private = false;
  const created = () => ({ ...f.state.issue, number: 1, user: { id: 2, login: 'member' }, created_at: new Date(state.now).toISOString() });
  f.state.hook = (nativePath, method, search) => {
    if (nativePath === '/api/v1/token') return Response.json({ scopes: state.invalidReader ? ['all'] : scopes });
    if (nativePath === '/api/v1/user/settings') return Response.json({ hide_activity: state.hidden });
    if (nativePath === '/api/v1/users/member') return Response.json({ id: 2, login: 'member', type: 'User', visibility: state.visibility });
    if (nativePath.endsWith('/activities/feeds')) {
      if (state.failFeed) return new Response(null, { status: 500 });
      const page = Number(new URLSearchParams(search).get('page'));
      const rows = state.hidden || f.repo.private ? [] : state.events;
      return Response.json(rows.slice((page - 1) * 50, page * 50), { headers: { 'x-total-count': state.total ?? String(rows.length) } });
    }
    if (nativePath === '/api/v1/repos/owner/target/issues' && method === 'POST') {
      state.writes++;
      state.events.push({ id: state.writes, user_id: 2, act_user_id: 2, repo_id: 10, repo: { id: 10, private: f.repo.private }, is_private: false, created: new Date(state.now).toISOString(), op_type: 'create_issue', content: '1|DO-NOT-EXPOSE' });
      return Response.json(created(), { status: 201 });
    }
    const number = Number(nativePath.match(/^\/api\/v1\/repos\/owner\/target\/issues\/(\d+)$/)?.[1]);
    if (number) {
      const event = state.events.find(item => typeof item.content === 'string' && item.content.startsWith(`${number}|`));
      return state.deleted || !event ? new Response(null, { status: 404 }) : Response.json({ ...created(), number, created_at: event.created });
    }
  };
  const get = () => f.app.inject({ url: route, headers: f.headers });
  return { ...f, state, get, dbPath };
}

test('confirmed creations produce count-only days; no backfill, private repo, hidden profile or deleted target counting', async t => {
  const f = await fixture(t);
  assert.equal((await f.get()).json().days.at(-1).count, 0);
  f.state.hidden = true;
  assert.equal((await f.send('POST', '/issues', { title: 'Hidden issue' })).statusCode, 200);
  f.state.hidden = false;
  assert.equal((await f.get()).json().days.at(-1).count, 0);
  await f.send('POST', '/issues', { title: 'Public issue' });
  await f.send('POST', '/issues', { title: 'Duplicate native target' });
  const result = await f.get(); assert.equal(result.statusCode, 200, result.body);
  const chart = result.json();
  assert.equal(chart.scope, 'confirmed-portal-issue-pr-creations');
  assert.equal(chart.days.length, 30);
  assert.deepEqual(chart.days.at(-1), { date: date(f.state.now), count: 1 });
  assert.equal(chart.days[0].count, null);
  assert.doesNotMatch(result.body, /DO-NOT-EXPOSE|repo|actor|PRIVATE/);
  for (const mode of ['hidden', 'private', 'deleted'] as const) {
    if (mode === 'private') f.repo.private = true; else f.state[mode] = true;
    assert.equal((await f.get()).json().days.at(-1).count, 0);
    if (mode === 'private') f.repo.private = false; else f.state[mode] = false;
  }
  f.state.visibility = 'limited';
  assert.equal((await f.get()).statusCode, 404);
});

test('an unverified reader or malformed, incomplete or failing upstream never emits a chart', async t => {
  const f = await fixture(t);
  await f.send('POST', '/issues', { title: 'Public issue' });
  for (const mode of ['invalidReader', 'failFeed'] as const) {
    f.state[mode] = true;
    const result = await f.get(); assert.equal(result.statusCode, 503, result.body); assert.equal(result.json().days, undefined);
    f.state[mode] = false;
  }
  f.state.total = '200';
  assert.equal((await f.get()).statusCode, 503);
  f.state.total = undefined;
  f.state.events.push(f.state.events[0]);
  assert.equal((await f.get()).statusCode, 503);
  assert.equal(f.writes().length, 1);
});

test('uses Shanghai day boundaries and rejects partial ledgers beyond the bounded proof budget', async t => {
  const f = await fixture(t), db = new DatabaseSync(f.dbPath);
  try {
    const current = Date.now(), midnight = Math.floor((current + 8 * 3_600_000) / 86_400_000) * 86_400_000 - 8 * 3_600_000;
    db.prepare('UPDATE contribution_origins SET started=?').run(midnight - 86_400_000);
    const add = db.prepare('INSERT INTO contribution_events VALUES(?,?,?,?,?,?)');
    for (const [index, time] of [[1, midnight - 1], [2, midnight]]) {
      add.run(index, 2, 10, 'issues', 1 + index, time);
      f.state.events.push({ id: index, user_id: 2, act_user_id: 2, repo_id: 10, repo: { id: 10, private: false }, is_private: false, created: new Date(time).toISOString(), op_type: 'create_issue', content: `${1 + index}|fixture` });
    }
    const result = await f.get(); assert.equal(result.statusCode, 200, result.body);
    assert.deepEqual(result.json().days.slice(-2), [{ date: date(midnight - 1), count: 1 }, { date: date(midnight), count: 1 }]);
    for (let index = 3; index <= 41; index++) add.run(index, 2, 10, 'issues', index + 1, midnight);
    assert.equal((await f.get()).statusCode, 503);
  } finally { db.close(); }
});
