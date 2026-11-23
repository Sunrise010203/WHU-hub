import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { ProjectEventStore } from './project-event-store';
import { eventResponse, eventSelection, projectEventPageFixture } from './project-event.test-fixture';
import { parseProjectEventPage } from './project-event-contract';

const stream = { id: 'a'.repeat(64), binding: 'b'.repeat(64), actor: 4, repository: 1 };
const page = () => parseProjectEventPage(eventResponse(), eventSelection);
const invalid = (e: unknown) => ['PROJECT_EVENT_HISTORY_UNAVAILABLE', 'PROJECT_EVENT_CHECKPOINT_CHANGED'].includes((e as { code: string }).code);
function fixture(t: { after(fn: () => void): void }) {
  const dir = mkdtempSync(path.join(tmpdir(), 'event-history-')), file = path.join(dir, 'events.sqlite'), store = new ProjectEventStore(file), db = new DatabaseSync(file);
  t.after(() => { db.close(); store.close(); rmSync(dir, { recursive: true, force: true }); }); return { file, store, db };
}

test('complete native history is a stable decoded baseline and event chain bound to caught-up checkpoint', t => {
  const { store } = fixture(t); store.commit(stream, 0, page()); const h = store.history(stream, 1);
  assert.match(h.head.hash, /^[a-f0-9]{64}$/); assert.equal(h.head.ordinal, 1); assert.equal(h.baseline.length, 3); assert.equal(h.events[0].event.after!.id, 10); assert.equal((h.events[0].event.after as any).time_estimate, '60');
  assert.deepEqual(store.history(stream, 1), h); assert.equal(store.checkpoint(stream)!.version, 1);
});
test('history refuses uninitialized, unconsumed pages and a stale checkpoint version', t => {
  const { store } = fixture(t); assert.throws(() => store.history(stream, 0), invalid); const p = page(); p.caught_up = false; store.commit(stream, 0, p); assert.throws(() => store.history(stream, 1), invalid);
  p.baseline_present = false; p.baseline = []; p.caught_up = true; store.commit(stream, 1, p); assert.throws(() => store.history(stream, 1), invalid); assert.equal(store.history(stream, 2).events.length, 1);
});
for (const corruption of ['event-delete', 'event-edit', 'baseline-delete', 'baseline-edit', 'checkpoint-edit'] as const) test('complete native history rejects '+corruption+' instead of certifying a shortened or changed timeline', t => {
  const { store, db, file } = fixture(t); store.commit(stream, 0, page());
  if (corruption === 'event-delete') db.exec('DELETE FROM project_event_inbox');
  if (corruption === 'event-edit') { const p = projectEventPageFixture(); p.events[0].observed_unix++; db.prepare('UPDATE project_event_inbox SET payload=?').run(JSON.stringify(p.events[0])); }
  if (corruption === 'baseline-delete') db.exec("DELETE FROM project_event_baselines WHERE key='"+'c'.repeat(64)+"'");
  if (corruption === 'baseline-edit') { const p = projectEventPageFixture(); const b = p.baseline[0]; b.data = JSON.stringify({ ...JSON.parse(b.data), title: 'changed' }); db.prepare('UPDATE project_event_baselines SET payload=? WHERE key=?').run(JSON.stringify(b), b.key); }
  if (corruption === 'checkpoint-edit') db.exec('UPDATE project_event_streams SET observed=observed+1');
  assert.throws(() => store.history(stream, 1), invalid); const reopened = new ProjectEventStore(file); try { assert.throws(() => reopened.history(stream, 1), invalid); } finally { reopened.close(); }
});

test('missing stream with a residual history head is not a fresh install or permission to rebase', t => {
  const { store, db } = fixture(t); const p = page(); p.baseline = []; p.events = []; store.commit(stream, 0, p);
  const before = db.prepare('SELECT * FROM project_event_history_heads').all(); db.exec('DELETE FROM project_event_streams');
  assert.throws(() => store.commit(stream, 0, p), invalid); assert.deepEqual(db.prepare('SELECT * FROM project_event_history_heads').all(), before); assert.equal(store.checkpoint(stream), undefined);
});

test('head write failure atomically rolls back first install and a later event/checkpoint, never certifies an uncommitted event', t => {
  const { store, db } = fixture(t); db.exec("CREATE TRIGGER reject_head BEFORE INSERT ON project_event_history_heads BEGIN SELECT RAISE(ABORT,'head unavailable'); END");
  assert.throws(() => store.commit(stream, 0, page()), /head unavailable/); assert.equal(store.checkpoint(stream), undefined); assert.equal(db.prepare('SELECT count(*) AS n FROM project_event_baselines').get()!.n, 0); db.exec('DROP TRIGGER reject_head');
  store.commit(stream, 0, page()); const h = store.history(stream, 1), p = page(); p.baseline_present = false; p.baseline = []; p.events[0].key = 'f'.repeat(64);
  db.exec("CREATE TRIGGER reject_head BEFORE UPDATE ON project_event_history_heads BEGIN SELECT RAISE(ABORT,'head unavailable'); END"); assert.throws(() => store.commit(stream, 1, p), /head unavailable/); assert.deepEqual(store.history(stream, 1), h); assert.equal(db.prepare('SELECT count(*) AS n FROM project_event_inbox').get()!.n, 1);
});

test('duplicate native pages advance only checkpoint proof; immutable event chain and restart remain identical', t => {
  const { store, file } = fixture(t); store.commit(stream, 0, page()); const h = store.history(stream, 1), p = page(); p.baseline_present = false; p.baseline = [];
  store.commit(stream, 1, p); const next = store.history(stream, 2); assert.deepEqual(next.head, h.head); assert.deepEqual(next.events, h.events); assert.equal(next.checkpoint.version, 2);
  const reopened = new ProjectEventStore(file); try { assert.deepEqual(reopened.history(stream, 2), next); } finally { reopened.close(); }
});

test('an old stream without a committed manifest may continue its original consumer but is never upgraded by inference', t => {
  const { store, db } = fixture(t); store.commit(stream, 0, page()); db.exec('DELETE FROM project_event_history_heads');
  assert.throws(() => store.history(stream, 1), invalid); const p = page(); p.baseline_present = false; p.baseline = []; p.events = []; store.commit(stream, 1, p);
  assert.equal(store.checkpoint(stream)!.version, 2); assert.throws(() => store.history(stream, 2), invalid); assert.equal(db.prepare('SELECT count(*) AS n FROM project_event_history_heads').get()!.n, 0);
});

test('actual 10001 committed facts refuse a bounded complete history, no partial prefix or new baseline', () => {
  const store = new ProjectEventStore(':memory:');
  try {
    const initial = page(); initial.events = []; initial.caught_up = false; store.commit(stream, 0, initial); let version = 1;
    for (let after = 0; after < 10001; after += 100) {
      const p = projectEventPageFixture(); p.baseline_present = false; p.baseline = []; p.events = Array.from({ length: Math.min(100, 10001 - after) }, (_, k) => ({ ...p.events[0], key: createHash('sha256').update(String(after + k)).digest('hex') })); p.caught_up = after + p.events.length === 10001;
      const checkpoint = store.checkpoint(stream)!; store.commit(stream, version++, parseProjectEventPage(eventResponse(p), { ...eventSelection, cursor: checkpoint.cursor, epoch: checkpoint.epoch, coverageObservedUnix: checkpoint.coverageObservedUnix }));
    }
    assert.equal(store.checkpoint(stream)!.version, 102); assert.throws(() => store.history(stream, 102), (e: any) => e.code === 'PROJECT_EVENT_HISTORY_LIMIT'); assert.equal(store.tip(stream).after, 10001);
  } finally { store.close(); }
});

test('actor repository binding and version remain part of the complete read proof', t => {
  const { store } = fixture(t); store.commit(stream, 0, page());
  for (const edit of [{ actor: 8 }, { repository: 2 }, { binding: 'f'.repeat(64) }]) assert.throws(() => store.history({ ...stream, ...edit }, 1), invalid);
  for (const version of [0, 2, -1, 1.5, NaN]) assert.throws(() => store.history(stream, version), invalid);
});

test('a real committed 16MiB-scale history rejects whole rather than loading a truncated event prefix', () => {
  const store = new ProjectEventStore(':memory:');
  try {
    const raw = projectEventPageFixture(), issue = { ...JSON.parse(raw.events[0].before_data), assignee_ids: Array.from({ length: 3000 }, (_, i) => i + 1) };
    raw.baseline.find(b => b.kind === 'issue')!.data = JSON.stringify(issue); raw.events = []; raw.caught_up = false; store.commit(stream, 0, parseProjectEventPage(eventResponse(raw), eventSelection)); let version = 1;
    for (let after = 0; after < 650; after += 100) {
      const p = projectEventPageFixture(); p.baseline_present = false; p.baseline = []; p.events = Array.from({ length: Math.min(100, 650 - after) }, (_, k) => ({ ...p.events[0], key: createHash('sha256').update('large-'+(after + k)).digest('hex'), before_data: JSON.stringify({ ...issue, time_estimate: 60 + after + k }), after_data: JSON.stringify({ ...issue, time_estimate: 61 + after + k }) })); p.caught_up = after + p.events.length === 650;
      const checkpoint = store.checkpoint(stream)!; store.commit(stream, version++, parseProjectEventPage(eventResponse(p), { ...eventSelection, cursor: checkpoint.cursor, epoch: checkpoint.epoch, coverageObservedUnix: checkpoint.coverageObservedUnix }));
    }
    assert.equal(store.tip(stream).after, 650); assert.throws(() => store.history(stream, 8), (e: any) => e.code === 'PROJECT_EVENT_HISTORY_LIMIT');
  } finally { store.close(); }
});
