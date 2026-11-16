import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { IndependentDiscussions, discussionCommand, type DiscussionCommand } from './independent-discussions';
import { planDiscussionRetention, applyDiscussionRetention, verifyDiscussionRetention, type RetentionPolicy } from '../scripts/discussions-notification-retention';
import { createManagedBackup, restoreManagedBackup } from '../scripts/managed-backup';

const origin = 'http://127.0.0.1:3980', scope = { repoId: 10, createdAt: '2026-01-01T00:00:00.000Z' }, admin = { id: 1, login: 'owner', write: true, admin: true }, member = { id: 2, login: 'reader', write: false, admin: false };
const policy: RetentionPolicy = { origin, ...scope, before: '2026-11-10T00:00:00.000Z', state: 'all' };
const sha = (p: string) => createHash('sha256').update(readFileSync(p)).digest('hex');
const dump = (file: string) => { const db = new DatabaseSync(file, { readOnly: true }); try { return Object.fromEntries(db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all().map(r => [String(r.name), db.prepare('SELECT * FROM '+r.name+' ORDER BY rowid').all()])); } finally { db.close(); } };
function fixture(t: { after(f: () => void): void }) {
  const base = path.resolve('.runtime'); mkdirSync(base, { recursive: true }); const root = mkdtempSync(path.join(base, 'reports-retention-')), file = path.join(root, 'source.sqlite'), output = path.join(root, 'artifact');
  t.after(() => { assert.equal(path.dirname(root), base); rmSync(root, { recursive: true }); });
  const db = new IndependentDiscussions(file, origin, true, false, true, true, true);
  const send = (action: DiscussionCommand['action'], body: any, target?: string, actor = admin) => db.change(scope, actor, discussionCommand(action, { revision: db.revision(scope), ...body }, target));
  send('settings', { enabled: true }); const c = send('category', { name: 'Synthetic', kind: 'conversation' }), p = send('topic', { categoryId: c.categoryId, title: 'PRIVATE-TITLE', body: 'PRIVATE-BODY' });
  send('subscription', { subscribed: true }, p.topicId, member); send('reply', { parentId: null, body: 'PRIVATE-REPLY' }, p.topicId);
  const reportId = send('report-create', { reason: 'abuse', detail: 'PRIVATE-REPORT' }, p.topicId, member).reportId!;
  send('report-state', { status: 'resolved', note: 'PRIVATE-MODERATOR-NOTE' }, reportId);
  const sql = (db as any).db as DatabaseSync; sql.prepare('UPDATE discussion_notifications SET created=?').run('2026-11-01T00:00:00.000Z'); db.close();
  return { root, file, output, reportId, topicId: p.topicId! };
}

test('schema5 retention candidate preserves both private report tables byte-for-field and never includes private data in metadata export', async t => {
  const f = fixture(t), original = dump(f.file), source = sha(f.file), preview = await planDiscussionRetention(f.file, f.output, policy, true), applied = await applyDiscussionRetention(f.output, preview.confirmation, true);
  assert.equal(preview.selectedRows, 1); assert.equal(sha(f.file), source); const after = dump(applied.database);
  for (const [table, rows] of Object.entries(original)) if (!['discussion_spaces','discussion_notifications'].includes(table)) assert.deepEqual(after[table], rows);
  assert.equal(after.discussion_reports.length, 1); assert.equal(after.discussion_report_events.length, 2); assert.doesNotMatch(readFileSync(path.join(f.output, 'notifications.json'), 'utf8'), /PRIVATE|reporter|detail|note/);
  assert.equal((await verifyDiscussionRetention(f.file, f.output, preview.confirmation, true)).sourceGenerationMatches, true);
});

test('private report-note source change without any space revision update invalidates retention adoption', async t => {
  const f = fixture(t), preview = await planDiscussionRetention(f.file, f.output, policy, true); await applyDiscussionRetention(f.output, preview.confirmation, true);
  const db = new DatabaseSync(f.file); db.prepare('UPDATE discussion_report_events SET note=? WHERE note IS NOT NULL').run('Different private note'); db.close();
  await assert.rejects(verifyDiscussionRetention(f.file, f.output, preview.confirmation, true), /Source generation changed/);
});

test('forging receipt hashes after altering candidate private report rows cannot authorize extra changes', async t => {
  const f = fixture(t), preview = await planDiscussionRetention(f.file, f.output, policy, true), applied = await applyDiscussionRetention(f.output, preview.confirmation, true), db = new DatabaseSync(applied.database);
  db.exec("UPDATE discussion_reports SET detail='Altered private submission'");
  const orders = { discussion_origin: 'id', discussion_spaces: 'id', discussion_categories: 'id', discussion_topics: 'id', discussion_replies: 'id', discussion_answers: 'topic', discussion_history: 'kind,target,version', discussion_tags: 'id', discussion_topic_tags: 'topic,tag', discussion_subscriptions: 'space,topic,actor', discussion_notifications: 'recipient,id', discussion_reports: 'id', discussion_report_events: 'report,version' };
  const h = createHash('sha256'); h.update(JSON.stringify(db.prepare('SELECT type,name,tbl_name,sql FROM sqlite_master ORDER BY type,name').all()));
  for (const [table, order] of Object.entries(orders)) { h.update('\n'+table+'\n'); for (const row of db.prepare('SELECT * FROM '+table+' ORDER BY '+order).iterate()) h.update(JSON.stringify(row)+'\n'); } db.close();
  const receipt = path.join(f.output, 'receipt.json'), value = JSON.parse(readFileSync(receipt, 'utf8')); value.candidateSha256 = sha(applied.database); value.candidateGeneration = h.digest('hex'); writeFileSync(receipt, JSON.stringify(value));
  await assert.rejects(verifyDiscussionRetention(f.file, f.output, preview.confirmation, true));
});

test('managed whole-database backup and new-path restore preserve schema5 report detail private triage events and original discussion rows with flags off', async t => {
  const f = fixture(t), before = dump(f.file), sources = { portal: path.join(f.root,'portal'), gitea: path.join(f.root,'gitea'), config: path.join(f.root,'config'), keys: path.join(f.root,'keys') };
  for (const dir of Object.values(sources)) mkdirSync(dir);
  for (const name of ['security.sqlite','campus.sqlite']) { const db = new DatabaseSync(path.join(sources.portal,name)); db.exec('CREATE TABLE proof(id INTEGER)'); db.close(); }
  copyFileSync(f.file,path.join(sources.portal,'discussions.sqlite')); writeFileSync(path.join(sources.gitea,'fixture.txt'),'isolated fixture, not actual native backup'); writeFileSync(path.join(sources.keys,'fixture.txt'),'isolated fixture');
  const environmentFile=path.join(sources.config,'production.env'); writeFileSync(environmentFile,'SECURITY_DB_PATH=/data/security.sqlite\nCAMPUS_DB_PATH=/data/campus.sqlite\nDISCUSSIONS_DB_PATH=/data/discussions.sqlite\nWEB_INDEPENDENT_DISCUSSIONS_ENABLED=false\n');
  const backup=path.join(f.root,'backup'), restored=path.join(f.root,'restored'); await createManagedBackup({ version:1, environmentFile, externalDatabase:'none', sources },backup,true); await restoreManagedBackup(backup,restored);
  const file=path.join(restored,'portal/discussions.sqlite'); assert.deepEqual(dump(file),before);
  const off=new IndependentDiscussions(file,origin,true,false,false,false,false);
  try { assert.throws(()=>off.reports(scope,member,1),(e:any)=>e.code==='DISCUSSIONS_REPORTS_DISABLED'); assert.equal(off.detail(scope,f.topicId,1).topic.body,'PRIVATE-BODY'); } finally { off.close(); }
  const on=new IndependentDiscussions(file,origin,true,false,false,true,true);
  try { assert.equal(on.report(scope,member,f.reportId,1).report.detail,'PRIVATE-REPORT'); assert.equal(on.report(scope,admin,f.reportId,1,true).events!.items[0].note,'PRIVATE-MODERATOR-NOTE'); assert.equal(on.inbox(scope,member,1).notifications.total,1); } finally { on.close(); }
});
