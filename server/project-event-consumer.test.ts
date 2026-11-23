import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { GiteaAdapter, OAUTH_SCOPES } from './gitea';
import type { Repository } from '../shared/contracts';
import type { Identity } from './domain';
import { ProjectEventStore } from './project-event-store';
import { consumeProjectEventPage } from './project-event-consumer';
import { projectEventPageFixture, eventHeaders } from './project-event.test-fixture';

function fixture(t: { after(fn: () => void): void }) {
  const dir = mkdtempSync(path.join(tmpdir(), 'event-consumer-')), file = path.join(dir, 'portal.sqlite'), store = new ProjectEventStore(file), db = new DatabaseSync(file);
  t.after(() => { db.close(); store.close(); rmSync(dir, { recursive: true, force: true }); });
  const identity: Identity = { user: { id: 4, login: 'reader', name: 'Reader', avatarUrl: '' }, accessToken: 'PRIVATE-TOKEN', oauthScopes: [...OAUTH_SCOPES] };
  const repo: Repository = { id: 1, ownerId: 5, ownerType: 'individual', owner: 'owner', name: 'source', description: '', createdAt: '2026-01-01T00:00:00Z', visibility: 'private', language: '', updatedAt: '', stars: 0, defaultBranch: 'main', htmlUrl: '', topics: [], permissions: { read: true, write: false, admin: false }, archived: false, projectsEnabled: true, issuesEnabled: true, pullsEnabled: true };
  const state = { accesses: 0, requests: [] as string[], hook: async () => {}, accessHook: () => {}, response: () => Response.json(projectEventPageFixture(), { headers: eventHeaders() }) };
  const adapter = new GiteaAdapter({ giteaUrl: 'http://native.local', portalOrigin: 'http://portal.local', clientId: '', clientSecret: '' }, async (url, init) => { assert.equal(new Headers(init?.headers).get('Authorization'), 'Bearer PRIVATE-TOKEN'); assert.equal(init?.method || 'GET', 'GET'); state.requests.push(String(url)); await state.hook(); return state.response(); });
  const access = async () => { state.accesses++; state.accessHook(); return { identity, repo }; };
  const run = () => consumeProjectEventPage(adapter, 1, access, store), version = () => Number(db.prepare('SELECT coalesce(max(version),0) AS n FROM project_event_streams').get()!.n);
  return { identity, repo, state, adapter, access, store, db, file, run, version };
}
test('event consumer uses only authenticated GET and continues empty raw-filtered pages with durable cursor', async t => {
  const f = fixture(t), p = projectEventPageFixture(); p.events = []; p.caught_up = false; f.state.response = () => Response.json(p, { headers: eventHeaders() });
  assert.deepEqual(await f.run(), { version: 1, caughtUp: false }); p.baseline_present = false; p.baseline = []; p.next_cursor = Buffer.alloc(130, 2).toString('base64url');
  await f.run(); assert.equal(f.version(), 2); assert.ok(new URL(f.state.requests[1]).searchParams.get('cursor')); assert.equal(f.db.prepare('SELECT count(*) AS n FROM project_event_baselines').get()!.n, 3);
});
test('event consumer never advances on current logout membership or any unit revocation after fetch', async t => {
  for (const edit of [(f: ReturnType<typeof fixture>) => f.repo.permissions.read = false, (f: ReturnType<typeof fixture>) => f.repo.projectsEnabled = false, (f: ReturnType<typeof fixture>) => f.repo.issuesEnabled = false, (f: ReturnType<typeof fixture>) => f.repo.pullsEnabled = false, (f: ReturnType<typeof fixture>) => f.identity.accessToken = 'CHANGED', (f: ReturnType<typeof fixture>) => f.identity.oauthScopes = []]) {
    const f = fixture(t); f.state.hook = async () => { edit(f); }; await assert.rejects(f.run()); assert.equal(f.version(), 0);
  }
});
test('event consumer rejects final authorization change, actor substitution, origin and repository change', async t => {
  for (const edit of [(f: ReturnType<typeof fixture>) => f.repo.archived = true, (f: ReturnType<typeof fixture>) => f.repo.ownerId = 6, (f: ReturnType<typeof fixture>) => f.identity.user.id = 8, (f: ReturnType<typeof fixture>) => f.adapter.config.giteaUrl = 'http://other.local']) {
    const f = fixture(t); f.state.accessHook = () => { if (f.state.accesses === 4) edit(f); }; await assert.rejects(f.run()); assert.equal(f.version(), 0);
  }
});
test('event consumer rejects old capability malformed feed and bad cursor response without initial fallback', async t => {
  const f = fixture(t); await f.run(); const cursor = f.db.prepare('SELECT cursor FROM project_event_streams').get()!.cursor;
  for (const status of [400, 404, 409, 413, 500]) { f.state.response = () => Response.json({ message: 'unavailable' }, { status }); await assert.rejects(f.run()); assert.equal(f.version(), 1); assert.equal(new URL(f.state.requests.at(-1)!).searchParams.get('cursor'), cursor); }
  f.state.response = () => Response.json({ ...projectEventPageFixture(), capability: 'old' }, { headers: eventHeaders() }); await assert.rejects(f.run()); assert.equal(f.version(), 1);
});
test('concurrent event consumers fetch same page but only one atomically commits and no blind retry', async t => {
  const f = fixture(t); let waiting = 0, ready!: () => void; const barrier = new Promise<void>(resolve => { ready = resolve; }); f.state.hook = async () => { if (++waiting === 2) ready(); await barrier; };
  const result = await Promise.allSettled([f.run(), f.run()]); assert.equal(result.filter(r => r.status === 'fulfilled').length, 1); assert.equal(f.version(), 1); assert.equal(f.state.requests.length, 2); assert.equal(f.db.prepare('SELECT count(*) AS n FROM project_event_inbox').get()!.n, 1);
});
test('event consumer restores current read authorization and resumes backlog but blocks epoch change', async t => {
  const f = fixture(t); await f.run(); f.repo.permissions.read = false; await assert.rejects(f.run()); assert.equal(f.state.requests.length, 1);
  f.repo.permissions.read = true; const p = projectEventPageFixture(); p.baseline_present = false; p.baseline = []; f.state.response = () => Response.json(p, { headers: eventHeaders() }); await f.run(); assert.equal(f.version(), 2);
  p.epoch = 'B'.repeat(26); await assert.rejects(f.run()); assert.equal(f.version(), 2); assert.equal(f.db.prepare('SELECT count(*) AS n FROM project_event_baselines').get()!.n, 3);
});
