import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ProjectEventStore } from './project-event-store';
import { parseProjectEventPage } from './project-event-contract';
import { projectEventPageFixture, eventResponse, eventSelection } from './project-event.test-fixture';
const stream = { id: 'a'.repeat(64), binding: 'b'.repeat(64), actor: 4, repository: 1 };
const first = () => parseProjectEventPage(eventResponse(), eventSelection);
function continuation(store: ProjectEventStore) { const c = store.checkpoint(stream)!, p = projectEventPageFixture(); p.baseline_present = false; p.baseline = []; p.next_cursor = Buffer.alloc(130, 2).toString('base64url'); return parseProjectEventPage(eventResponse(p), { ...eventSelection, cursor: c.cursor, epoch: c.epoch, coverageObservedUnix: c.coverageObservedUnix }); }
test('event inbox atomically persists immutable baseline events and cursor across connections and restart', t => {
  const dir = mkdtempSync(path.join(tmpdir(), 'event-inbox-')), file = path.join(dir, 'portal.sqlite');
  const a = new ProjectEventStore(file), b = new ProjectEventStore(file); t.after(() => { b.close(); rmSync(dir, { recursive: true, force: true }); }); const page = first();
  a.commit(stream, 0, page); assert.equal(b.checkpoint(stream)!.version, 1); assert.throws(() => b.commit(stream, 0, page)); a.close();
  const restarted = new ProjectEventStore(file); restarted.commit(stream, 1, continuation(restarted)); assert.equal(restarted.checkpoint(stream)!.version, 2); restarted.close();
  const db = new DatabaseSync(file); assert.equal(db.prepare('SELECT count(*) AS n FROM project_event_baselines').get()!.n, 3); assert.equal(db.prepare('SELECT count(*) AS n FROM project_event_inbox').get()!.n, 1); db.close();
  assert.doesNotMatch(readFileSync(file).toString(), /accessToken|Authorization|Bearer /);
});
test('event inbox storage failure rolls back all facts and cursor, including its first install', t => {
  const dir = mkdtempSync(path.join(tmpdir(), 'event-rollback-')), file = path.join(dir, 'portal.sqlite'); const s = new ProjectEventStore(file); const db = new DatabaseSync(file); t.after(() => { db.close(); s.close(); rmSync(dir, { recursive: true, force: true }); });
  db.exec("CREATE TRIGGER reject_event BEFORE INSERT ON project_event_inbox BEGIN SELECT RAISE(ABORT,'synthetic inbox failure'); END"); assert.throws(() => s.commit(stream, 0, first())); assert.equal(s.checkpoint(stream), undefined); assert.equal(db.prepare('SELECT count(*) AS n FROM project_event_baselines').get()!.n, 0);
  db.exec('DROP TRIGGER reject_event'); s.commit(stream, 0, first()); const before = s.checkpoint(stream), p = continuation(s); p.events[0].key = 'e'.repeat(64);
  db.exec("CREATE TRIGGER reject_checkpoint BEFORE UPDATE ON project_event_streams BEGIN SELECT RAISE(ABORT,'synthetic checkpoint failure'); END"); assert.throws(() => s.commit(stream, 1, p)); assert.deepEqual(s.checkpoint(stream), before); assert.equal(db.prepare('SELECT count(*) AS n FROM project_event_inbox').get()!.n, 1);
});
test('event inbox rejects changed epoch binding actor repository baseline and conflicting repeated key', () => {
  const s = new ProjectEventStore(':memory:'); try {
    s.commit(stream, 0, first()); const c = s.checkpoint(stream);
    for (const edit of [{ binding: 'c'.repeat(64) }, { actor: 8 }, { repository: 2 }]) assert.throws(() => s.checkpoint({ ...stream, ...edit }));
    for (const edit of [{ epoch: 'B'.repeat(26) }, { actor_id: 8 }, { repository_id: 2 }, { coverage_observed_unix: 101 }, { baseline_present: true }]) assert.throws(() => s.commit(stream, 1, { ...continuation(s), ...edit }));
    const p = continuation(s); p.events[0].observed_unix++; assert.throws(() => s.commit(stream, 1, p)); assert.deepEqual(s.checkpoint(stream), c);
  } finally { s.close(); }
});
test('event inbox advances empty filtered pages without claiming caught-up or a second baseline', () => {
  const s = new ProjectEventStore(':memory:'); try { const p = first(); p.events = []; p.caught_up = false; s.commit(stream, 0, p); const c = continuation(s); c.events = []; c.caught_up = false; s.commit(stream, 1, c); assert.equal(s.checkpoint(stream)!.caughtUp, false); assert.equal(s.checkpoint(stream)!.cursor, c.next_cursor); } finally { s.close(); }
});
