import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { IndependentDiscussions, discussionCommand, type DiscussionCommand } from './independent-discussions';

const origin = 'http://127.0.0.1:3980', scope = { repoId: 10, createdAt: '2026-01-01T00:00:00.000Z' }, space = JSON.stringify([scope.repoId, scope.createdAt]);
const admin = { id: 1, login: 'owner', write: true, admin: true }, member = { id: 2, login: 'reader', write: false, admin: false }, peer = { ...member, id: 3, login: 'peer' };
const code = (s: string) => (e: any) => e.code === s;
function setup(t: { after(fn: () => void): void }, file = ':memory:', reports = true) {
  const db = new IndependentDiscussions(file, origin, true, false, true, true, reports); t.after(() => db.close());
  const send = (action: DiscussionCommand['action'], body: Record<string, unknown>, target?: string, actor = admin, replyId?: string, currentScope = scope) => db.change(currentScope, actor, discussionCommand(action, { revision: db.revision(currentScope), ...body }, target, replyId));
  send('settings', { enabled: true }); const c = send('category', { name: 'Questions', kind: 'question' }), p = send('topic', { categoryId: c.categoryId, title: 'PRIVATE-TITLE', body: 'PRIVATE-BODY' }, undefined, member);
  const r = send('reply', { body: 'PRIVATE-ROOT', parentId: null }, p.topicId), child = send('reply', { body: 'PRIVATE-CHILD', parentId: r.replyId }, p.topicId, peer);
  send('answer', { replyId: r.replyId }, p.topicId, member); send('subscription', { subscribed: true }, p.topicId, peer);
  const report = (actor = member, replyId?: string) => send('report-create', { reason: 'abuse', detail: 'PRIVATE-REPORT\r\nSubmitted reason.' }, p.topicId, actor, replyId);
  const transition = (reportId: string, status: string, actor = admin) => send('report-state', { status, note: 'PRIVATE-NOTE ' + status }, reportId, actor);
  return { db, sql: (db as any).db as DatabaseSync, send, report, transition, topicId: p.topicId!, categoryId: c.categoryId!, replyId: r.replyId!, childId: child.replyId! };
}
const oldRows = (db: DatabaseSync) => Object.fromEntries(['categories', 'topics', 'replies', 'answers', 'history', 'tags', 'topic_tags', 'subscriptions', 'notifications'].map(name => [name, db.prepare('SELECT * FROM discussion_' + name + ' ORDER BY rowid').all()]));

test('visible topic root and second-level reply reporting is private and changes neither content history answer nor subscriptions', t => {
  const f = setup(t), before = oldRows(f.sql), ids = [f.report().reportId!, f.report(member, f.replyId).reportId!, f.report(member, f.childId).reportId!];
  const own = f.db.reports(scope, member, 1); assert.equal(own.reports.total, 3);
  assert.equal(own.reports.items[0].replyId, f.childId); assert.equal(own.reports.items[0].targetVersion, 1);
  assert.equal(f.db.reports(scope, peer, 1).reports.total, 0); assert.equal(f.db.reports(scope, admin, 1).reports.total, 0);
  assert.equal(f.db.reports(scope, admin, 1, undefined, true).reports.total, 3);
  for (const id of ids) { const d = f.db.report(scope, member, id, 1); assert.equal(d.report.status, 'pending'); assert.equal(d.report.detail, 'PRIVATE-REPORT\r\nSubmitted reason.'); assert.equal(Object.hasOwn(d, 'events'), false); assert.equal(Object.hasOwn(d.report, 'reporterId'), false); }
  assert.deepEqual(oldRows(f.sql), before); assert.equal(f.db.inbox(scope, peer, 1).notifications.total, 0);
  assert.doesNotMatch(JSON.stringify(f.db.detail(scope, f.topicId, 1)), /PRIVATE-REPORT|reporterId|reports/);
});

test('administrator triage resolve dismiss and reopen retain an ordered private history while own status has no reviewer notes', t => {
  const f = setup(t), id = f.report().reportId!;
  for (const status of ['reviewing', 'pending', 'resolved', 'reviewing', 'dismissed', 'reviewing', 'resolved']) f.transition(id, status);
  const own = f.db.report(scope, member, id, 1), d = f.db.report(scope, admin, id, 1, true);
  assert.equal(own.report.status, 'resolved'); assert.doesNotMatch(JSON.stringify(own), /PRIVATE-NOTE|actorId|reporterId|events/);
  assert.equal(d.report.reporterId, member.id); assert.equal(d.events!.total, 8); assert.equal(d.events!.items[0].version, 8); assert.equal(d.events!.items.at(-1)!.status, 'pending'); assert.equal(d.events!.items[0].note, 'PRIVATE-NOTE resolved');
  const before = f.db.revision(scope); for (const status of ['resolved', 'pending', 'dismissed']) assert.throws(() => f.transition(id, status), code(status === 'resolved' ? 'DISCUSSIONS_NO_CHANGE' : 'DISCUSSIONS_REPORT_TRANSITION'));
  assert.equal(f.db.revision(scope), before);
});

test('normal submission cannot reveal hidden topic reply or parent tree even as admin; original reporter retains only own submitted data', t => {
  const f = setup(t), topicReport = f.report().reportId!, replyReport = f.report(member, f.childId).reportId!;
  f.send('moderate-reply', { hidden: true }, f.topicId, admin, f.replyId);
  for (const actor of [member, admin]) for (const replyId of [f.replyId, f.childId]) assert.throws(() => f.report(actor, replyId), code('NOT_FOUND'));
  f.send('moderate-topic', { field: 'hidden', value: true }, f.topicId);
  assert.throws(() => f.report(admin), code('NOT_FOUND')); assert.equal(f.db.reports(scope, member, 1).reports.total, 2);
  for (const id of [topicReport, replyReport]) { assert.equal(f.db.report(scope, member, id, 1).report.id, id); assert.throws(() => f.db.report(scope, admin, id, 1), code('NOT_FOUND')); assert.throws(() => f.db.report(scope, peer, id, 1), code('NOT_FOUND')); assert.equal(f.db.report(scope, admin, id, 1, true).report.reporterId, member.id); }
  assert.throws(() => f.db.reports(scope, member, 1, undefined, true), code('DISCUSSIONS_PERMISSION'));
  f.transition(topicReport, 'dismissed'); assert.equal(f.db.report(scope, member, topicReport, 1).report.status, 'dismissed');
});

test('closed locked and category-archived visible content can still be reported without unmoderating or changing its version', t => {
  const f = setup(t); f.send('moderate-topic', { field: 'locked', value: true }, f.topicId); f.send('moderate-topic', { field: 'closed', value: true }, f.topicId); f.send('archive', {}, f.categoryId);
  const before = oldRows(f.sql); f.report(); assert.deepEqual(oldRows(f.sql), before);
});

test('one active report per reporter target rejects duplicates atomically and permits a new complaint only after conclusion', t => {
  const f = setup(t), a = f.report(), before = f.db.revision(scope); assert.throws(() => f.report(), code('DISCUSSIONS_REPORT_EXISTS')); assert.equal(f.db.revision(scope), before);
  f.report(peer); f.report(member, f.replyId); f.transition(a.reportId!, 'resolved'); const b = f.report(); assert.notEqual(b.reportId, a.reportId);
  assert.throws(() => f.transition(a.reportId!, 'reviewing'), code('DISCUSSIONS_REPORT_EXISTS')); assert.equal(f.db.report(scope, member, a.reportId!, 1).report.status, 'resolved');
});

test('nonadmin writer cannot triage and unknown cross-topic cross-space targets or reports disclose nothing', t => {
  const f = setup(t), id = f.report().reportId!; assert.throws(() => f.transition(id, 'resolved', { ...peer, write: true }), code('DISCUSSIONS_PERMISSION'));
  for (const foreign of [randomUUID(), f.replyId]) { assert.throws(() => f.send('report-create', { reason: 'spam', detail: 'Synthetic' }, foreign, member), code('NOT_FOUND')); assert.throws(() => f.db.report(scope, member, foreign, 1), code('NOT_FOUND')); }
  const s = { ...scope, repoId: 11 }; f.send('settings', { enabled: true }, undefined, admin, undefined, s);
  assert.throws(() => f.db.report(s, member, id, 1), code('NOT_FOUND')); assert.throws(() => f.db.report(s, admin, id, 1, true), code('NOT_FOUND'));
  const p = f.send('topic', { categoryId: f.categoryId, title: 'Other', body: 'Other' }); assert.throws(() => f.send('report-create', { reason: 'other', detail: 'Other' }, p.topicId, member, f.replyId), code('NOT_FOUND'));
});

test('real twenty-row pagination status filter and event pagination use the same authorised set and stable order', t => {
  const f = setup(t); for (let i = 0; i < 23; i++) { const r = f.report(); f.transition(r.reportId!, i % 2 ? 'dismissed' : 'resolved'); }
  const one = f.db.reports(scope, member, 1), two = f.db.reports(scope, member, 2); assert.equal(one.reports.total, 23); assert.equal(one.reports.items.length, 20); assert.equal(two.reports.items.length, 3); assert.equal(new Set([...one.reports.items, ...two.reports.items].map(r => r.id)).size, 23);
  assert.equal(f.db.reports(scope, member, 1, 'resolved').reports.total, 12); assert.equal(f.db.reports(scope, peer, 1).reports.total, 0);
  const id = one.reports.items[0].id; for (let i = 0; i < 24; i++) f.transition(id, i % 2 ? 'resolved' : 'reviewing');
  const events = f.db.report(scope, admin, id, 1, true).events!, later = f.db.report(scope, admin, id, 2, true).events!; assert.equal(events.total, 26); assert.equal(events.items.length, 20); assert.equal(later.items.length, 6); assert.equal(later.items.at(-1)!.version, 1);
});

for (const point of ['INSERT INTO discussion_reports', 'INSERT INTO discussion_report_events', 'UPDATE discussion_spaces SET revision=revision+1']) test('submission '+point+' failure rolls back the complete report event and revision', t => {
  const f = setup(t), before = f.db.revision(scope), prepare = f.sql.prepare.bind(f.sql);
  f.sql.prepare = sql => { if (sql.startsWith(point)) throw Error('injected report failure'); return prepare(sql); };
  try { assert.throws(() => f.report(), /injected report failure/); } finally { f.sql.prepare = prepare; }
  assert.equal(f.db.revision(scope), before); assert.equal(f.db.reports(scope, member, 1).reports.total, 0);
});

test('transition event or shared CAS failure cannot leave changed status or partial history', t => {
  const f = setup(t), id = f.report().reportId!, before = f.db.report(scope, admin, id, 1, true), prepare = f.sql.prepare.bind(f.sql);
  for (const point of ['INSERT INTO discussion_report_events', 'UPDATE discussion_spaces SET revision=revision+1']) {
    f.sql.prepare = sql => { if (sql.startsWith(point)) throw Error('injected transition failure'); return prepare(sql); };
    try { assert.throws(() => f.transition(id, 'resolved'), /injected transition failure/); } finally { f.sql.prepare = prepare; }
    assert.deepEqual(f.db.report(scope, admin, id, 1, true), before);
  }
});

test('COMMIT acknowledgement loss reports unknown while one report and its initial event persist, without retry', t => {
  const f = setup(t), before = f.db.revision(scope), exec = f.sql.exec.bind(f.sql); let hit = false;
  f.sql.exec = sql => { exec(sql); if (sql === 'COMMIT' && !hit) { hit = true; throw Error('lost acknowledgement'); } };
  try { assert.throws(() => f.report(), code('DISCUSSIONS_WRITE_UNCERTAIN')); } finally { f.sql.exec = exec; }
  const r = f.db.reports(scope, member, 1); assert.equal(r.revision, before + 1); assert.equal(r.reports.total, 1); assert.equal(f.db.report(scope, admin, r.reports.items[0].id, 1, true).events!.total, 1);
});

test('existing schema4 needs explicit offline upgrade, preserved rows and flag-off schema5 continue old notification transactions', t => {
  const root = path.resolve('.runtime'); mkdirSync(root, { recursive: true }); const dir = mkdtempSync(path.join(root, 'reports-migration-')), file = path.join(dir, 'source.sqlite');
  const f = setup(t, file, false), before = oldRows(f.sql); assert.throws(() => new IndependentDiscussions(file, origin, true, false, true, true, true), /offline backup/);
  f.sql.exec('PRAGMA wal_checkpoint(TRUNCATE)'); copyFileSync(file, path.join(dir, 'backup.sqlite'));
  const b = new IndependentDiscussions(file, origin, true, true, true, true, true); t.after(() => b.close()); assert.deepEqual(oldRows((b as any).db), before); assert.equal((b as any).db.prepare('SELECT version FROM discussion_origin').get().version, 5);
  assert.throws(() => f.db.catalog(scope, 1), code('DISCUSSIONS_SCHEMA_CHANGED'));
  const off = new IndependentDiscussions(file, origin, true, false, false, false, false); t.after(() => off.close()); const r = b.change(scope, member, discussionCommand('report-create', { revision: b.revision(scope), reason: 'spam', detail: 'Synthetic' }, f.topicId));
  assert.throws(() => off.reports(scope, member, 1), code('DISCUSSIONS_REPORTS_DISABLED')); off.change(scope, admin, discussionCommand('reply', { revision: off.revision(scope), body: 'Still recorded', parentId: null }, f.topicId));
  assert.equal(b.inbox(scope, peer, 1).notifications.total, 1); assert.equal(b.report(scope, member, r.reportId!, 1).report.detail, 'Synthetic');
  t.after(() => { assert.equal(path.dirname(dir), root); rmSync(dir, { recursive: true }); });
});

test('100 active reports per reporter accepts the exact boundary and resolution releases capacity without erasing complaints', t => {
  const f = setup(t), first = f.report().reportId!; f.report(member, f.replyId); f.report(member, f.childId);
  for (let i = 0; i < 97; i++) { const r = f.send('reply', { body: 'Synthetic capacity target', parentId: null }, f.topicId); f.report(member, r.replyId); }
  assert.equal(f.db.reports(scope, member, 1).reports.total, 100);
  const target = f.send('reply', { body: 'Overflow target', parentId: null }, f.topicId).replyId!;
  const revision = f.db.revision(scope); assert.throws(() => f.report(member, target), code('DISCUSSIONS_LIMIT')); assert.equal(f.db.revision(scope), revision);
  f.transition(first, 'resolved'); f.report(member, target); assert.equal(f.db.reports(scope, member, 1).reports.total, 101);
  assert.throws(() => f.transition(first, 'reviewing'), code('DISCUSSIONS_LIMIT'));
});

test('50 report events is an exact preserved-history ceiling, not silent pruning', t => {
  const f = setup(t), id = f.report().reportId!; for (let i = 0; i < 49; i++) f.transition(id, i % 2 ? 'pending' : 'reviewing');
  const before = f.db.report(scope, admin, id, 1, true); assert.equal(before.events!.total, 50);
  assert.throws(() => f.transition(id, 'resolved'), code('DISCUSSIONS_LIMIT')); assert.deepEqual(f.db.report(scope, admin, id, 1, true), before);
});

test('retained 10000-report service fixture cannot be exceeded even by a different reporter', t => {
  const f = setup(t), id = f.report().reportId!;
  const insert = f.sql.prepare("INSERT INTO discussion_reports SELECT ?,space,topic,reply,?,target_version,reason,detail,'pending',1,created_revision,created,updated FROM discussion_reports WHERE id=?");
  const event = f.sql.prepare("INSERT INTO discussion_report_events SELECT space,?,1,'pending',?,NULL,created,created_revision FROM discussion_reports WHERE id=?");
  f.sql.exec('BEGIN'); for (let i = 0; i < 9999; i++) { const next = randomUUID(); insert.run(next, i + 100, id); event.run(next, i + 100, id); } f.sql.exec('COMMIT');
  const revision = f.db.revision(scope); assert.equal(f.db.reports(scope, admin, 1, undefined, true).reports.total, 10000);
  assert.throws(() => f.report(peer), code('DISCUSSIONS_LIMIT')); assert.equal(f.db.revision(scope), revision);
});

test('aggregate private-text byte budget rejects whole new report or transition at the exact 32MiB boundary in a service fixture', t => {
  const f = setup(t), id = f.report().reportId!, bytes = 32 * 1024 * 1024;
  // Only an aggregate-capacity fixture: not an HTTP-created report or a native acceptance claim.
  f.sql.prepare('UPDATE discussion_reports SET detail=? WHERE id=?').run('x'.repeat(bytes - 1), id);
  const revision = f.db.revision(scope); f.send('report-state', { status: 'resolved', note: 'x' }, id);
  assert.equal(f.db.revision(scope), revision + 1);
  assert.throws(() => f.send('report-state', { status: 'reviewing', note: 'x' }, id), code('DISCUSSIONS_LIMIT'));
  assert.throws(() => f.report(peer), code('DISCUSSIONS_LIMIT')); assert.equal(f.db.revision(scope), revision + 1);
});

test('two independent SQLite connections sharing one expected revision permit exactly one complaint commit', t => {
  const root = path.resolve('.runtime'); mkdirSync(root, { recursive: true }); const dir = mkdtempSync(path.join(root, 'reports-cas-')), file = path.join(dir, 'source.sqlite'), f = setup(t, file);
  const other = new IndependentDiscussions(file, origin, true, false, true, true, true); t.after(() => other.close());
  const revision = f.db.revision(scope), a = discussionCommand('report-create', { revision, reason: 'spam', detail: 'First' }, f.topicId), b = discussionCommand('report-create', { revision, reason: 'abuse', detail: 'Other' }, f.topicId, f.replyId);
  f.db.change(scope, member, a); assert.throws(() => other.change(scope, member, b), code('DISCUSSIONS_CHANGED')); assert.equal(other.reports(scope, member, 1).reports.total, 1);
  t.after(() => { assert.equal(path.dirname(dir), root); rmSync(dir, { recursive: true }); });
});

test('partial report migration DDL failure preserves schema4 and all old rows with no leaked table', t => {
  const root = path.resolve('.runtime'); mkdirSync(root, { recursive: true }); const dir = mkdtempSync(path.join(root, 'reports-ddl-')), file = path.join(dir, 'source.sqlite'), f = setup(t, file, false), before = oldRows(f.sql), exec = DatabaseSync.prototype.exec;
  DatabaseSync.prototype.exec = function(sql) { if (sql.startsWith('CREATE TABLE discussion_reports')) { exec.call(this, sql.split('CREATE UNIQUE INDEX')[0]); throw Error('partial report DDL'); } return exec.call(this, sql); };
  try { assert.throws(() => new IndependentDiscussions(file, origin, true, true, true, true, true), /partial report DDL/); } finally { DatabaseSync.prototype.exec = exec; }
  assert.equal(f.sql.prepare('SELECT version FROM discussion_origin').get()!.version, 4); assert.equal(f.sql.prepare("SELECT name FROM sqlite_master WHERE name='discussion_reports'").get(), undefined); assert.deepEqual(oldRows(f.sql), before);
  t.after(() => { assert.equal(path.dirname(dir), root); rmSync(dir, { recursive: true }); });
});

for (const version of [1, 2, 3]) test('explicit stopped-schema'+version+' upgrade to5 preserves every pre-existing column and rejects an implicit upgrade', t => {
  const root = path.resolve('.runtime'); mkdirSync(root, { recursive: true }); const dir = mkdtempSync(path.join(root, 'reports-version-')), file = path.join(dir, 'source.sqlite');
  const a = new IndependentDiscussions(file, origin, version >= 2, false, version >= 3); const send = (action: DiscussionCommand['action'], body: any) => a.change(scope, admin, discussionCommand(action, { revision: a.revision(scope), ...body }));
  send('settings', { enabled: true }); const c = send('category', { name: 'Original', kind: 'conversation' }); send('topic', { categoryId: c.categoryId, title: 'Original', body: 'Original' });
  const sql = (a as any).db as DatabaseSync, before = Object.fromEntries(sql.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name<>'discussion_origin'").all().map(r => [String(r.name), sql.prepare('SELECT * FROM '+r.name+' ORDER BY rowid').all()]));
  a.close(); copyFileSync(file, path.join(dir, 'backup.sqlite'));
  assert.throws(() => new IndependentDiscussions(file, origin, true, false, false, false, true), /offline backup/);
  const b = new IndependentDiscussions(file, origin, true, true, false, false, true); t.after(() => b.close()); const after = (b as any).db as DatabaseSync;
  assert.equal(after.prepare('SELECT version FROM discussion_origin').get()!.version, 5);
  for (const [table, rows] of Object.entries(before)) for (const [i, row] of rows.entries()) { const next = after.prepare('SELECT * FROM '+table+' ORDER BY rowid').all()[i]; for (const [column, value] of Object.entries(row)) assert.deepEqual(next[column], value); }
  assert.equal(b.reports(scope, admin, 1).reports.total, 0); t.after(() => { assert.equal(path.dirname(dir), root); rmSync(dir, { recursive: true }); });
});
