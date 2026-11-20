import test from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, existsSync, linkSync, mkdtempSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';
import { IndependentDiscussions, discussionCommand, type DiscussionCommand } from './independent-discussions';
import { planDiscussionRetention, applyDiscussionRetention, verifyDiscussionRetention, type RetentionPolicy } from '../scripts/discussions-notification-retention';
import { databaseInventory } from '../ops/runtime-policy';
import { createManagedBackup, restoreManagedBackup } from '../scripts/managed-backup';

const origin = 'http://127.0.0.1:3980', scope = { repoId: 10, createdAt: '2026-01-01T00:00:00.000Z' }, space = JSON.stringify([scope.repoId, scope.createdAt]);
const owner = { id: 1, login: 'owner', write: true, admin: true }, reader = { id: 2, login: 'reader', write: false, admin: false }, peer = { ...reader, id: 3, login: 'peer' };
const policy: RetentionPolicy = { origin, ...scope, before: '2026-11-10T00:00:00.000Z', state: 'read' };
const sha = (file: string) => createHash('sha256').update(readFileSync(file)).digest('hex');
const dump = (file: string) => { const db = new DatabaseSync(file, { readOnly: true }); try { return Object.fromEntries(db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all().map(r => [String(r.name), db.prepare('SELECT * FROM ' + r.name + ' ORDER BY rowid').all()])); } finally { db.close(); } };
function fixture(t: { after(f: () => void): void }) {
  const base = path.resolve('.runtime'); mkdirSync(base, { recursive: true }); const root = mkdtempSync(path.join(base, 'discussion-retention-')), file = path.join(root, 'source.sqlite'), output = path.join(root, 'artifact');
  t.after(() => { assert.equal(path.dirname(path.resolve(root)), base); rmSync(root, { recursive: true }); });
  const db = new IndependentDiscussions(file, origin, true, false, true, true);
  const send = (action: DiscussionCommand['action'], body: Record<string, unknown>, target?: string, actor = owner, s = scope) => db.change(s, actor, discussionCommand(action, { revision: db.revision(s), ...body }, target));
  send('settings', { enabled: true }); const c = send('category', { name: 'PRIVATE', kind: 'question' }), p = send('topic', { categoryId: c.categoryId, title: 'PRIVATE', body: 'PRIVATE' });
  send('subscription', { subscribed: true }, p.topicId, reader); send('subscription', { subscribed: true }, p.topicId, peer);
  for (let i = 0; i < 3; i++) send('reply', { body: 'PRIVATE-' + i, parentId: null }, p.topicId);
  const sql = (db as any).db as DatabaseSync;
  sql.prepare('UPDATE discussion_notifications SET created=?').run('2026-11-01T00:00:00.000Z'); sql.prepare('UPDATE discussion_notifications SET is_read=1 WHERE recipient=2').run();
  const revision = db.revision(scope); db.close();
  return { root, file, output, topicId: p.topicId!, revision };
}

test('protected retention exports selected metadata and creates candidate without changing source or other copies', async t => {
  const f = fixture(t), original = dump(f.file), hash = sha(f.file);
  const preview = await planDiscussionRetention(f.file, f.output, policy, true); assert.equal(preview.selectedRows, 3); assert.equal(preview.totalRows, 6);
  assert.doesNotMatch(readFileSync(path.join(f.output, 'notifications.json'), 'utf8'), /PRIVATE|body|title|login|email|accessToken/);
  const applied = await applyDiscussionRetention(f.output, preview.confirmation, true); assert.equal(applied.deletedRows, 3); assert.equal(applied.revision, f.revision + 1); assert.equal(sha(f.file), hash); assert.deepEqual(dump(f.file), original);
  const after = dump(applied.database); for (const [table, rows] of Object.entries(original)) if (!['discussion_notifications', 'discussion_spaces'].includes(table)) assert.deepEqual(after[table], rows);
  assert.equal(after.discussion_notifications.length, 3); assert.ok(after.discussion_notifications.every(row => row.recipient === 3)); assert.equal(after.discussion_spaces[0].revision, f.revision + 1);
  const verified = await verifyDiscussionRetention(f.file, f.output, preview.confirmation, true); assert.equal(verified.sourceGenerationMatches, true); assert.equal(verified.deletedRows, 3);
});

test('managed database inventory requires and retains the dedicated discussion file even when its API flags are off', () => {
  const env = { SECURITY_DB_PATH: '/data/security.sqlite', CAMPUS_DB_PATH: '/data/campus.sqlite', WEB_INDEPENDENT_DISCUSSIONS_ENABLED: 'true' };
  assert.throws(() => databaseInventory(env));
  assert.ok(databaseInventory({ ...env, DISCUSSIONS_DB_PATH: '/data/discussions.sqlite' }).some(d => d.key === 'DISCUSSIONS_DB_PATH'));
  assert.ok(databaseInventory({ ...env, WEB_INDEPENDENT_DISCUSSIONS_ENABLED: 'false', DISCUSSIONS_DB_PATH: '/data/discussions.sqlite' }).some(d => d.key === 'DISCUSSIONS_DB_PATH'));
});

test('cutoff is strict and read policy preserves unread while explicit all includes hidden recipients with disabled space', async t => {
  const f = fixture(t), db = new IndependentDiscussions(f.file, origin, true, false, false, true), sql = (db as any).db as DatabaseSync;
  db.change(scope, owner, discussionCommand('moderate-topic', { revision: f.revision, field: 'hidden', value: true }, f.topicId));
  db.change(scope, owner, discussionCommand('settings', { revision: f.revision + 1, enabled: false }));
  sql.prepare('UPDATE discussion_notifications SET created=? WHERE recipient=2 AND id=(SELECT min(id) FROM discussion_notifications WHERE recipient=2)').run(policy.before); db.close();
  const first = await planDiscussionRetention(f.file, f.output, policy, true); assert.equal(first.selectedRows, 2); await applyDiscussionRetention(f.output, first.confirmation, true);
  const all = await planDiscussionRetention(f.file, path.join(f.root, 'all'), { ...policy, state: 'all' }, true); assert.equal(all.selectedRows, 5); const applied = await applyDiscussionRetention(path.join(f.root, 'all'), all.confirmation, true);
  const after = dump(applied.database); assert.equal(after.discussion_notifications.length, 1); assert.equal(after.discussion_notifications[0].created, policy.before); assert.equal(after.discussion_spaces[0].enabled, 0); assert.equal(after.discussion_topics[0].hidden, 1);
});

for (const field of ['origin', 'repoId', 'createdAt', 'before', 'state', 'extra'] as const) test('retention rejects invalid policy ' + field + ' before creating output', async t => {
  const f = fixture(t), bad: any = { ...policy };
  if (field === 'origin') bad.origin = 'http://user:secret@127.0.0.1:3980'; else if (field === 'repoId') bad.repoId = '10'; else if (field === 'createdAt') bad.createdAt = 'not-a-date'; else if (field === 'before') bad.before = '2999-01-01T00:00:00.000Z'; else if (field === 'state') bad.state = 'unread'; else bad.extra = true;
  await assert.rejects(planDiscussionRetention(f.file, f.output, bad, true)); assert.equal(existsSync(f.output), false);
});

test('stopped attestation exact incarnation and source origin are mandatory; no new folder for rejected plans', async t => {
  const f = fixture(t);
  for (const [p, stopped] of [[policy, false], [{ ...policy, repoId: 99 }, true], [{ ...policy, origin: 'http://other.invalid' }, true], [{ ...policy, createdAt: '2026-01-02T00:00:00.000Z' }, true]] as const) await assert.rejects(planDiscussionRetention(f.file, f.output, p, stopped));
  assert.equal(existsSync(f.output), false); const preview = await planDiscussionRetention(f.file, f.output, policy, true);
  await assert.rejects(applyDiscussionRetention(f.output, preview.confirmation, false)); await assert.rejects(verifyDiscussionRetention(f.file, f.output, preview.confirmation, false)); assert.equal(existsSync(path.join(f.output, 'after.sqlite')), false);
});

test('zero selection is export preview only and existing artifact or candidate is never overwritten', async t => {
  const f = fixture(t), zero = await planDiscussionRetention(f.file, f.output, { ...policy, before: '2026-01-01T00:00:00.000Z' }, true);
  assert.equal(zero.selectedRows, 0); await assert.rejects(applyDiscussionRetention(f.output, zero.confirmation, true)); assert.equal(existsSync(path.join(f.output, 'after.sqlite')), false);
  await assert.rejects(planDiscussionRetention(f.file, f.output, policy, true));
  const out = path.join(f.root, 'selected'), preview = await planDiscussionRetention(f.file, out, policy, true); await applyDiscussionRetention(out, preview.confirmation, true); const before = sha(path.join(out, 'after.sqlite'));
  await assert.rejects(applyDiscussionRetention(out, preview.confirmation, true)); assert.equal(sha(path.join(out, 'after.sqlite')), before);
});

for (const file of ['plan.json', 'notifications.json', 'before.sqlite'] as const) test('retention rejects altered ' + file + ' and wrong confirmation before any candidate', async t => {
  const f = fixture(t), preview = await planDiscussionRetention(f.file, f.output, policy, true);
  await assert.rejects(applyDiscussionRetention(f.output, '0'.repeat(64), true));
  const target = path.join(f.output, file); if (file === 'before.sqlite') { const db = new DatabaseSync(target); db.exec('UPDATE discussion_topics SET body=\'altered\''); db.close(); } else writeFileSync(target, readFileSync(target).toString() + '\n');
  await assert.rejects(applyDiscussionRetention(f.output, preview.confirmation, true)); assert.equal(existsSync(path.join(f.output, 'after.sqlite')), false);
});

test('candidate verification binds original source path and any source-table change including unrelated space prevents adoption', async t => {
  const f = fixture(t), preview = await planDiscussionRetention(f.file, f.output, policy, true); await applyDiscussionRetention(f.output, preview.confirmation, true);
  await assert.rejects(verifyDiscussionRetention(path.join(f.output, 'before.sqlite'), f.output, preview.confirmation, true));
  const db = new IndependentDiscussions(f.file, origin, true, false, false, true), other = { ...scope, repoId: 11 };
  db.change(other, owner, discussionCommand('settings', { revision: 0, enabled: true })); db.close();
  await assert.rejects(verifyDiscussionRetention(f.file, f.output, preview.confirmation, true), /Source generation changed/);
});

test('candidate tamper with recomputed receipt hashes cannot broaden the confirmed deletion or change body', async t => {
  const f = fixture(t), preview = await planDiscussionRetention(f.file, f.output, policy, true), applied = await applyDiscussionRetention(f.output, preview.confirmation, true);
  const db = new DatabaseSync(applied.database); db.exec("UPDATE discussion_topics SET body='malicious extra change'");
  const h = createHash('sha256'); h.update(JSON.stringify(db.prepare('SELECT type,name,tbl_name,sql FROM sqlite_master ORDER BY type,name').all()));
  const orders: Record<string, string> = { discussion_origin: 'id', discussion_spaces: 'id', discussion_categories: 'id', discussion_topics: 'id', discussion_replies: 'id', discussion_answers: 'topic', discussion_history: 'kind,target,version', discussion_tags: 'id', discussion_topic_tags: 'topic,tag', discussion_subscriptions: 'space,topic,actor', discussion_notifications: 'recipient,id' };
  for (const [table, order] of Object.entries(orders)) { h.update('\n' + table + '\n'); for (const row of db.prepare('SELECT * FROM ' + table + ' ORDER BY ' + order).iterate()) h.update(JSON.stringify(row) + '\n'); } db.close();
  const receipt = path.join(f.output, 'receipt.json'), value = JSON.parse(readFileSync(receipt, 'utf8')); value.candidateSha256 = sha(applied.database); value.candidateGeneration = h.digest('hex'); writeFileSync(receipt, JSON.stringify(value));
  await assert.rejects(verifyDiscussionRetention(f.file, f.output, preview.confirmation, true));
});

for (const kind of ['foreign-table', 'trigger', 'schema', 'origin', 'foreign-key'] as const) test('invalid ' + kind + ' database fails closed without export', async t => {
  const f = fixture(t), db = new DatabaseSync(f.file);
  if (kind === 'foreign-table') db.exec('CREATE TABLE foreign_data(id INTEGER)');
  else if (kind === 'trigger') db.exec('CREATE TRIGGER unsafe AFTER DELETE ON discussion_notifications BEGIN DELETE FROM discussion_subscriptions; END');
  else if (kind === 'schema') db.exec('UPDATE discussion_origin SET version=3');
  else if (kind === 'origin') db.exec("UPDATE discussion_origin SET origin='http://other.invalid'");
  else db.exec("PRAGMA foreign_keys=OFF; UPDATE discussion_notifications SET topic='00000000-0000-4000-8000-000000000001'");
  db.close(); await assert.rejects(planDiscussionRetention(f.file, f.output, policy, true)); assert.equal(existsSync(f.output), false);
});

test('protected paths reject relative static hardlinked and junction ancestors without touching source', async t => {
  const f = fixture(t), before = sha(f.file);
  await assert.rejects(planDiscussionRetention('relative.sqlite', f.output, policy, true)); await assert.rejects(planDiscussionRetention(f.file, 'relative', policy, true));
  const pub = path.join(f.root, 'public'); mkdirSync(pub); await assert.rejects(planDiscussionRetention(f.file, path.join(pub, 'artifact'), policy, true));
  const alias = path.join(f.root, 'alias.sqlite'); linkSync(f.file, alias); await assert.rejects(planDiscussionRetention(alias, f.output, policy, true)); rmSync(alias);
  const linked = path.join(f.root, 'linked'); symlinkSync(f.root, linked, process.platform === 'win32' ? 'junction' : 'dir'); await assert.rejects(planDiscussionRetention(f.file, path.join(linked, 'artifact'), policy, true)); rmSync(linked);
  assert.equal(sha(f.file), before);
});

for (const point of ['DELETE', 'revision', 'commit-ack'] as const) test('retention ' + point + ' failure never changes original and incomplete candidate cannot verify', async t => {
  const f = fixture(t), preview = await planDiscussionRetention(f.file, f.output, policy, true), source = sha(f.file), prepare = DatabaseSync.prototype.prepare, exec = DatabaseSync.prototype.exec; let deletes = 0;
  DatabaseSync.prototype.prepare = function(query: string) { const s = prepare.call(this, query); if (point !== 'commit-ack' && (query.startsWith('DELETE FROM discussion_notifications') || query.startsWith('UPDATE discussion_spaces SET revision'))) { const run = s.run.bind(s); s.run = ((...args: any[]) => { if (point === 'revision' && query.startsWith('UPDATE') || point === 'DELETE' && query.startsWith('DELETE') && ++deletes === 2) throw Error('injected output SQL failure'); return run(...args); }) as any; } return s; };
  DatabaseSync.prototype.exec = function(query: string) { exec.call(this, query); if (point === 'commit-ack' && query === 'COMMIT' && existsSync(path.join(f.output, 'after.sqlite'))) throw Error('injected ACK loss'); };
  try { await assert.rejects(applyDiscussionRetention(f.output, preview.confirmation, true)); } finally { DatabaseSync.prototype.prepare = prepare; DatabaseSync.prototype.exec = exec; }
  assert.equal(sha(f.file), source); assert.equal(existsSync(path.join(f.output, 'receipt.json')), false); assert.equal(dump(path.join(f.output, 'after.sqlite')).discussion_notifications.length, point === 'commit-ack' ? 3 : 6); await assert.rejects(verifyDiscussionRetention(f.file, f.output, preview.confirmation, true));
});

test('full100000 offline retained rows recover capacity and adopted candidate keeps subscriptions and permits new delivery', async t => {
  const f = fixture(t), db = new DatabaseSync(f.file); db.prepare(`WITH RECURSIVE n(x) AS (VALUES(1) UNION ALL SELECT x+1 FROM n WHERE x<99994) INSERT INTO discussion_notifications(id,space,topic,recipient,actor,action,revision,created) SELECT printf('00000000-0000-4000-8000-%012x',x),?,?,4,1,'reply',1000+x,'2026-11-01T00:00:00.000Z' FROM n`).run(space, f.topicId); db.exec('UPDATE discussion_spaces SET revision=200000'); db.close();
  const preview = await planDiscussionRetention(f.file, f.output, { ...policy, state: 'all' }, true); assert.equal(preview.totalRows, 100000); assert.equal(preview.selectedRows, 100000);
  const applied = await applyDiscussionRetention(f.output, preview.confirmation, true); await verifyDiscussionRetention(f.file, f.output, preview.confirmation, true);
  const candidate = new IndependentDiscussions(applied.database, origin, true, false, false, true);
  try { assert.equal(candidate.inbox(scope, reader, 1).notifications.total, 0); candidate.change(scope, owner, discussionCommand('reply', { revision: applied.revision, body: 'After retention', parentId: null }, f.topicId)); assert.equal(candidate.inbox(scope, reader, 1).notifications.total, 1); assert.equal(candidate.inbox(scope, peer, 1).notifications.total, 1); assert.equal(candidate.subscription(scope, reader, f.topicId).subscribed, true); } finally { candidate.close(); }
});

test('managed backup restores real schema4 retained candidate with flags off and explicit new-path adoption', async t => {
  const f = fixture(t), preview = await planDiscussionRetention(f.file, f.output, { ...policy, state: 'all' }, true), applied = await applyDiscussionRetention(f.output, preview.confirmation, true);
  const sources = { portal: path.join(f.root, 'portal'), gitea: path.join(f.root, 'gitea'), config: path.join(f.root, 'config'), keys: path.join(f.root, 'keys') }; for (const dir of Object.values(sources)) mkdirSync(dir);
  for (const name of ['security.sqlite', 'campus.sqlite']) { const db = new DatabaseSync(path.join(sources.portal, name)); db.exec('CREATE TABLE proof(id INTEGER)'); db.close(); }
  copyFileSync(applied.database, path.join(sources.portal, 'discussions.sqlite')); writeFileSync(path.join(sources.gitea, 'fixture.txt'), 'isolated fixture, not actual Gitea restore'); writeFileSync(path.join(sources.keys, 'fixture.txt'), 'isolated fixture');
  const environmentFile = path.join(sources.config, 'production.env'); writeFileSync(environmentFile, 'SECURITY_DB_PATH=/data/security.sqlite\nCAMPUS_DB_PATH=/data/campus.sqlite\nDISCUSSIONS_DB_PATH=/data/discussions.sqlite\nWEB_INDEPENDENT_DISCUSSIONS_ENABLED=false\n');
  const backup = path.join(f.root, 'managed'), restore = path.join(f.root, 'restored'); const saved = await createManagedBackup({ version: 1, environmentFile, externalDatabase: 'none', sources }, backup, true); assert.ok(saved.databases.includes('DISCUSSIONS_DB_PATH'));
  const restored = await restoreManagedBackup(backup, restore); assert.ok(restored.databases.includes('DISCUSSIONS_DB_PATH')); const candidate = new IndependentDiscussions(path.join(restore, 'portal/discussions.sqlite'), origin, true, false, false, true);
  try { assert.equal(candidate.inbox(scope, reader, 1).notifications.total, 0); assert.equal(candidate.inbox(scope, peer, 1).notifications.total, 0); assert.equal(candidate.detail(scope, f.topicId, 1).replies.total, 3); } finally { candidate.close(); }
});

test('real CLI subprocess requires explicit policy and stopped flags, prints counts not private metadata, and verifies candidate', t => {
  const f = fixture(t), script = path.resolve('scripts/discussions-notification-retention.ts'), run = (...args: string[]) => spawnSync(process.execPath, ['--import', 'tsx', script, ...args], { encoding: 'utf8', timeout: 30000 });
  const bad = run('plan', '--database', f.file); assert.equal(bad.status, 1); assert.doesNotMatch(bad.stderr + bad.stdout, /PRIVATE|accessToken|recipientId/);
  const planned = run('plan', '--database', f.file, '--output', f.output, '--origin', origin, '--repo-id', '10', '--created-at', scope.createdAt, '--before', policy.before, '--state', 'all', '--stopped'); assert.equal(planned.status, 0, planned.stderr); const preview = JSON.parse(planned.stdout); assert.equal(preview.selectedRows, 6); assert.doesNotMatch(planned.stdout, /PRIVATE|recipientId|actorId/);
  const applied = run('apply', '--input', f.output, '--confirm', preview.confirmation, '--stopped'); assert.equal(applied.status, 0, applied.stderr);
  const verified = run('verify', '--database', f.file, '--input', f.output, '--confirm', preview.confirmation, '--stopped'); assert.equal(verified.status, 0, verified.stderr); assert.equal(JSON.parse(verified.stdout).automaticAdoption, false);
  const duplicate = run('apply', '--input', f.output, '--confirm', preview.confirmation, '--stopped', '--stopped'); assert.equal(duplicate.status, 1);
});

test('retention never removes other-space notifications or advances another-space revision', async t => {
  const f = fixture(t), db = new IndependentDiscussions(f.file, origin, true, false, false, true), other = { ...scope, repoId: 11 };
  const send = (action: DiscussionCommand['action'], body: Record<string, unknown>, target?: string, actor = owner) => db.change(other, actor, discussionCommand(action, { revision: db.revision(other), ...body }, target));
  send('settings', { enabled: true }); const c = send('category', { name: 'Other', kind: 'question' }), p = send('topic', { categoryId: c.categoryId, title: 'Other', body: 'Other' }); send('subscription', { subscribed: true }, p.topicId, reader); send('reply', { body: 'Other', parentId: null }, p.topicId); db.close();
  const original = dump(f.file), preview = await planDiscussionRetention(f.file, f.output, { ...policy, state: 'all' }, true), applied = await applyDiscussionRetention(f.output, preview.confirmation, true), after = dump(applied.database);
  assert.equal(preview.selectedRows, 6); assert.deepEqual(after.discussion_notifications, original.discussion_notifications.filter(n => n.space !== space)); assert.deepEqual(after.discussion_spaces.filter(s => s.id !== space), original.discussion_spaces.filter(s => s.id !== space));
});

test('revision overflow boundary is rejected before any snapshot directory', async t => {
  const f = fixture(t), sql = new DatabaseSync(f.file); sql.prepare('UPDATE discussion_spaces SET revision=?').run(Number.MAX_SAFE_INTEGER - 1); sql.close();
  await assert.rejects(planDiscussionRetention(f.file, f.output, policy, true)); assert.equal(existsSync(f.output), false);
});

test('receipt file output conflict after real commit leaves source and intervening file intact and candidate unadoptable', async t => {
  const f = fixture(t), preview = await planDiscussionRetention(f.file, f.output, policy, true), before = sha(f.file), close = DatabaseSync.prototype.close, receipt = path.join(f.output, 'receipt.json');
  DatabaseSync.prototype.close = function() { close.call(this); if (existsSync(path.join(f.output, 'after.sqlite')) && !existsSync(receipt)) writeFileSync(receipt, 'intervening-file', { flag: 'wx' }); };
  try { await assert.rejects(applyDiscussionRetention(f.output, preview.confirmation, true)); } finally { DatabaseSync.prototype.close = close; }
  assert.equal(sha(f.file), before); assert.equal(readFileSync(receipt, 'utf8'), 'intervening-file'); assert.equal(dump(path.join(f.output, 'after.sqlite')).discussion_notifications.length, 3); await assert.rejects(verifyDiscussionRetention(f.file, f.output, preview.confirmation, true));
});

test('SQLite consistent snapshot excludes uncommitted WAL changes; stopped flag is expressly not process detection', async t => {
  const f = fixture(t), writer = new IndependentDiscussions(f.file, origin, true, false, false, true), sql = (writer as any).db as DatabaseSync;
  try {
    sql.exec("BEGIN IMMEDIATE; UPDATE discussion_topics SET body='UNCOMMITTED-PRIVATE'");
    const preview = await planDiscussionRetention(f.file, f.output, policy, true), snapshot = dump(path.join(f.output, 'before.sqlite')); assert.equal(snapshot.discussion_topics[0].body, 'PRIVATE');
    sql.exec('ROLLBACK'); await applyDiscussionRetention(f.output, preview.confirmation, true); await verifyDiscussionRetention(f.file, f.output, preview.confirmation, true);
  } finally { try { sql.exec('ROLLBACK'); } catch { /* Already rolled back by the test body. */ } writer.close(); }
});
