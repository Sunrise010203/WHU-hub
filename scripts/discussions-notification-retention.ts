import { createHash } from 'node:crypto';
import { createReadStream, constants } from 'node:fs';
import { chmod, copyFile, lstat, mkdir, readFile, realpath, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { pathToFileURL } from 'node:url';

export interface RetentionPolicy { origin: string; repoId: number; createdAt: string; before: string; state: 'read' | 'all' }
interface Manifest { version: 1; source: string; policy: RetentionPolicy; space: string; revision: number; totalRows: number; selectedRows: number; generation: string; snapshotSha256: string; exportSha256: string }
interface Receipt { version: 1; confirmation: string; deletedRows: number; revision: number; candidateSha256: string; candidateGeneration: string }
const tables: Record<string, string> = { discussion_origin: 'id', discussion_spaces: 'id', discussion_categories: 'id', discussion_topics: 'id', discussion_replies: 'id', discussion_answers: 'topic', discussion_history: 'kind,target,version', discussion_tags: 'id', discussion_topic_tags: 'topic,tag', discussion_subscriptions: 'space,topic,actor', discussion_notifications: 'recipient,id' };
const reportTables = { discussion_reports: 'id', discussion_report_events: 'report,version' };
const tableOrder = (db: DatabaseSync) => db.prepare('SELECT version FROM discussion_origin WHERE id=1').get()?.version === 5 ? { ...tables, ...reportTables } : tables;
const invalid = () => new Error('Invalid or changed retention input/artifact; source is never modified.');
const encode = (value: unknown) => Buffer.from(JSON.stringify(value, null, 2) + '\n');
const digest = (value: string | Buffer) => createHash('sha256').update(value).digest('hex');
const safeInteger = (n: unknown) => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0 && n < Number.MAX_SAFE_INTEGER;
const timestamp = (v: unknown): v is string => typeof v === 'string' && /^(?!0000)\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(v) && Number.isFinite(Date.parse(v)) && new Date(v).toISOString() === v;
const uuid = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(v);
function object(v: unknown, keys: string[]): asserts v is Record<string, unknown> { if (!v || typeof v !== 'object' || Array.isArray(v) || Object.keys(v).length !== keys.length || Object.keys(v).some(k => !keys.includes(k))) throw invalid(); }
function policy(raw: unknown): RetentionPolicy {
  object(raw, ['origin', 'repoId', 'createdAt', 'before', 'state']);
  if (typeof raw.origin !== 'string' || raw.origin.length > 2048 || !safeInteger(raw.repoId) || raw.repoId === 0 || !timestamp(raw.createdAt) || !timestamp(raw.before) || Date.parse(raw.before) > Date.now() || !['read', 'all'].includes(raw.state as string)) throw invalid();
  const url = new URL(raw.origin); if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) throw invalid();
  return { origin: raw.origin, repoId: raw.repoId as number, createdAt: raw.createdAt, before: raw.before, state: raw.state as 'read' | 'all' };
}
const within = (parent: string, child: string) => { const rel = path.relative(parent, child); return !rel || rel !== '..' && !rel.startsWith('..' + path.sep) && !path.isAbsolute(rel); };
async function plain(file: string, directory: boolean) {
  if (typeof file !== 'string' || !path.isAbsolute(file) || file.split(/[\\/]/).some(p => /^(?:public|dist|\.\.?)$/i.test(p))) throw invalid();
  for (let cursor = path.resolve(file); ; cursor = path.dirname(cursor)) { const s = await lstat(cursor); if (s.isSymbolicLink()) throw invalid(); if (path.dirname(cursor) === cursor) break; }
  const s = await lstat(file);
  if (directory ? !s.isDirectory() : !s.isFile() || s.nlink !== 1) throw invalid();
  return realpath(file);
}
async function absent(file: string) { try { await lstat(file); } catch (e) { if ((e as NodeJS.ErrnoException).code === 'ENOENT') return; throw e; } throw invalid(); }
async function fresh(file: string) { if (!path.isAbsolute(file)) throw invalid(); await absent(file); return path.join(await plain(path.dirname(file), true), path.basename(file)); }
async function hash(file: string) { const h = createHash('sha256'); for await (const chunk of createReadStream(file)) h.update(chunk); return h.digest('hex'); }
async function bytes(file: string, max = 64 * 1024 * 1024) { await plain(file, false); if ((await lstat(file)).size > max) throw invalid(); return readFile(file); }
async function json(file: string) { return JSON.parse((await bytes(file, 64 * 1024)).toString('utf8')) as unknown; }
function open(file: string, readOnly = true) { const db = new DatabaseSync(file, { readOnly }); try { db.exec('PRAGMA busy_timeout=3000; PRAGMA foreign_keys=ON; PRAGMA trusted_schema=OFF'); return db; } catch (e) { db.close(); throw e; } }
function validate(db: DatabaseSync, p: RetentionPolicy) {
  const objects = db.prepare("SELECT type,name FROM sqlite_master WHERE name NOT LIKE 'sqlite_%'").all();
  const names = objects.filter(o => o.type === 'table').map(o => String(o.name));
  if (!names.includes('discussion_origin')) throw invalid();
  const expected = tableOrder(db);
  if (objects.some(o => !['table', 'index'].includes(String(o.type))) || names.length !== Object.keys(expected).length || names.some(n => !Object.hasOwn(expected, n))) throw invalid();
  const origin = db.prepare('SELECT origin,version FROM discussion_origin WHERE id=1').get();
  if (origin?.origin !== p.origin || ![4, 5].includes(Number(origin.version)) || Object.values(db.prepare('PRAGMA quick_check(1)').get()!)[0] !== 'ok' || db.prepare('PRAGMA foreign_key_check').get()) throw invalid();
}
function generation(db: DatabaseSync, retention?: { space: string; revision: number; selected: Record<string, unknown>[] }) {
  const h = createHash('sha256'); h.update(JSON.stringify(db.prepare('SELECT type,name,tbl_name,sql FROM sqlite_master ORDER BY type,name').all()));
  const selected = new Set(retention?.selected.map(n => JSON.stringify([n.recipient, n.id])));
  for (const [table, order] of Object.entries(tableOrder(db))) {
    h.update('\n' + table + '\n');
    for (const row of db.prepare('SELECT * FROM ' + table + ' ORDER BY ' + order).iterate()) {
      if (retention && table === 'discussion_notifications' && row.space === retention.space && selected.has(JSON.stringify([row.recipient, row.id]))) continue;
      h.update(JSON.stringify(retention && table === 'discussion_spaces' && row.id === retention.space ? { ...row, revision: retention.revision + 1 } : row) + '\n');
    }
  }
  return h.digest('hex');
}
function selection(db: DatabaseSync, p: RetentionPolicy) {
  const space = JSON.stringify([p.repoId, p.createdAt]), state = db.prepare('SELECT * FROM discussion_spaces WHERE id=? AND repo=? AND created=?').get(space, p.repoId, p.createdAt);
  if (!state || !safeInteger(state.revision) || Number(state.revision) >= Number.MAX_SAFE_INTEGER - 1) throw invalid();
  const rows = db.prepare('SELECT id,topic,reply,recipient,actor,action,revision,created,is_read FROM discussion_notifications WHERE space=? ORDER BY recipient,id LIMIT 100001').all(space);
  if (rows.length > 100000) throw invalid();
  const actions = ['reply', 'edit-topic', 'edit-reply', 'restore-topic', 'restore-reply', 'answer', 'move-topic', 'topic-tags', 'moderate-topic'];
  for (const n of rows) if (!uuid(n.id) || !uuid(n.topic) || n.reply !== null && !uuid(n.reply) || !safeInteger(n.recipient) || n.recipient === 0 || !safeInteger(n.actor) || n.actor === 0 || !safeInteger(n.revision) || n.revision === 0 || !timestamp(n.created) || ![0, 1].includes(Number(n.is_read)) || !actions.includes(String(n.action))) throw invalid();
  const selected = rows.filter(n => String(n.created) < p.before && (p.state === 'all' || n.is_read === 1));
  const exported = encode({ version: 1, space, notifications: selected.map(n => ({ id: n.id, topicId: n.topic, replyId: n.reply, recipientId: n.recipient, actorId: n.actor, action: n.action, eventRevision: n.revision, createdAt: n.created, read: n.is_read === 1 })) });
  return { space, revision: Number(state.revision), totalRows: rows.length, selectedRows: selected.length, selected, exported };
}
async function artifact(input: string, confirmation: string) {
  const root = await plain(input, true), manifestBytes = await bytes(path.join(root, 'plan.json'), 64 * 1024);
  if (!/^[0-9a-f]{64}$/.test(confirmation) || digest(manifestBytes) !== confirmation) throw invalid();
  const raw: unknown = JSON.parse(manifestBytes.toString('utf8'));
  object(raw, ['version', 'source', 'policy', 'space', 'revision', 'totalRows', 'selectedRows', 'generation', 'snapshotSha256', 'exportSha256']);
  if (typeof raw.source !== 'string' || !path.isAbsolute(raw.source)) throw invalid();
  const p = policy(raw.policy), snapshot = await plain(path.join(root, 'before.sqlite'), false);
  if (raw.version !== 1 || await hash(snapshot) !== raw.snapshotSha256) throw invalid();
  const db = open(snapshot);
  try {
    db.exec('BEGIN'); validate(db, p); const current = selection(db, p), logical = generation(db);
    const expected: Manifest = { version: 1, source: raw.source, policy: p, space: current.space, revision: current.revision, totalRows: current.totalRows, selectedRows: current.selectedRows, generation: logical, snapshotSha256: String(raw.snapshotSha256), exportSha256: digest(current.exported) };
    if (!encode(expected).equals(manifestBytes) || !(await bytes(path.join(root, 'notifications.json'))).equals(current.exported)) throw invalid();
    const expectedGeneration = generation(db, current);
    db.exec('COMMIT'); return { root, snapshot, manifest: expected, current, expectedGeneration };
  } finally { db.close(); }
}
function stopped(value: boolean) { if (value !== true) throw new Error('All writers must be stopped explicitly; this is operator attestation, not detection.'); }

export async function planDiscussionRetention(database: string, output: string, raw: RetentionPolicy, allWritersStopped: boolean) {
  stopped(allWritersStopped); const p = policy(raw), source = await plain(database, false), destination = await fresh(output);
  if (within(source, destination) || within(destination, source) || /^(?:public|dist)$/i.test(path.basename(destination))) throw invalid();
  const db = open(source); let snapshot = '';
  try {
    validate(db, p); selection(db, p);
    await mkdir(destination, { mode: 0o700 }); snapshot = path.join(destination, 'before.sqlite');
    db.prepare('VACUUM INTO ?').run(snapshot); await chmod(snapshot, 0o600);
  } finally { db.close(); }
  const copy = open(snapshot);
  try {
    copy.exec('BEGIN'); validate(copy, p); const current = selection(copy, p), logical = generation(copy); copy.exec('COMMIT');
    const manifest: Manifest = { version: 1, source, policy: p, space: current.space, revision: current.revision, totalRows: current.totalRows, selectedRows: current.selectedRows, generation: logical, snapshotSha256: await hash(snapshot), exportSha256: digest(current.exported) };
    await writeFile(path.join(destination, 'notifications.json'), current.exported, { flag: 'wx', mode: 0o600 });
    const plan = encode(manifest); await writeFile(path.join(destination, 'plan.json'), plan, { flag: 'wx', mode: 0o600 });
    return { confirmation: digest(plan), selectedRows: current.selectedRows, totalRows: current.totalRows, revision: current.revision };
  } finally { copy.close(); }
}

export async function applyDiscussionRetention(input: string, confirmation: string, allWritersStopped: boolean) {
  stopped(allWritersStopped); const a = await artifact(input, confirmation);
  if (!a.current.selectedRows) throw new Error('No selected rows; preview only.');
  const database = path.join(a.root, 'after.sqlite'), receipt = path.join(a.root, 'receipt.json'); await absent(database); await absent(receipt);
  await copyFile(a.snapshot, database, constants.COPYFILE_EXCL); await chmod(database, 0o600);
  const db = open(database, false);
  try {
    db.exec('PRAGMA journal_mode=DELETE; BEGIN IMMEDIATE'); validate(db, a.manifest.policy);
    if (generation(db) !== a.manifest.generation) throw invalid();
    const remove = db.prepare('DELETE FROM discussion_notifications WHERE space=? AND recipient=? AND id=?');
    for (const n of a.current.selected) if (remove.run(a.current.space, n.recipient, n.id).changes !== 1) throw invalid();
    if (db.prepare('UPDATE discussion_spaces SET revision=revision+1 WHERE id=? AND revision=?').run(a.current.space, a.current.revision).changes !== 1) throw invalid();
    if (db.prepare('PRAGMA foreign_key_check').get()) throw invalid();
    db.exec('COMMIT');
  } catch (error) { try { db.exec('ROLLBACK'); } catch { /* COMMIT may already have happened; never adopt a partial artifact. */ } throw new Error('Candidate unconfirmed; original untouched, do not adopt or blindly retry this artifact.', { cause: error }); }
  finally { db.close(); }
  const check = open(database); let logical: string;
  try { validate(check, a.manifest.policy); logical = generation(check); if (logical !== a.expectedGeneration) throw invalid(); } finally { check.close(); }
  const result: Receipt = { version: 1, confirmation, deletedRows: a.current.selectedRows, revision: a.current.revision + 1, candidateSha256: await hash(database), candidateGeneration: logical };
  await writeFile(receipt, encode(result), { flag: 'wx', mode: 0o600 });
  return { database, deletedRows: result.deletedRows, revision: result.revision };
}

export async function verifyDiscussionRetention(database: string, input: string, confirmation: string, allWritersStopped: boolean) {
  stopped(allWritersStopped); const source = await plain(database, false), a = await artifact(input, confirmation), raw = await json(path.join(a.root, 'receipt.json'));
  if (path.relative(source, a.manifest.source) !== '') throw invalid();
  object(raw, ['version', 'confirmation', 'deletedRows', 'revision', 'candidateSha256', 'candidateGeneration']);
  if (raw.version !== 1 || raw.confirmation !== confirmation || raw.deletedRows !== a.current.selectedRows || raw.revision !== a.current.revision + 1 || raw.candidateGeneration !== a.expectedGeneration || !a.current.selectedRows) throw invalid();
  const candidate = await plain(path.join(a.root, 'after.sqlite'), false);
  if (await hash(candidate) !== raw.candidateSha256) throw invalid();
  const copy = open(candidate);
  try { copy.exec('BEGIN'); validate(copy, a.manifest.policy); const after = selection(copy, a.manifest.policy); if (generation(copy) !== raw.candidateGeneration || after.selectedRows !== 0 || after.totalRows !== a.current.totalRows - a.current.selectedRows || after.revision !== raw.revision) throw invalid(); copy.exec('COMMIT'); } finally { copy.close(); }
  const db = open(source);
  try { db.exec('BEGIN'); validate(db, a.manifest.policy); if (generation(db) !== a.manifest.generation) throw new Error('Source generation changed; do not adopt stale candidate. Create a new plan after stopping all writers.'); db.exec('COMMIT'); } finally { db.close(); }
  return { database: candidate, deletedRows: a.current.selectedRows, revision: Number(raw.revision), sourceGenerationMatches: true, automaticAdoption: false };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const [command, ...args] = process.argv.slice(2), values: Record<string, string | boolean> = {};
    const keys = command === 'plan' ? ['--database', '--output', '--origin', '--repo-id', '--created-at', '--before', '--state', '--stopped'] : command === 'apply' ? ['--input', '--confirm', '--stopped'] : command === 'verify' ? ['--database', '--input', '--confirm', '--stopped'] : [];
    if (!keys.length) throw invalid();
    for (let i = 0; i < args.length; i++) { const key = args[i]; if (!keys.includes(key) || Object.hasOwn(values, key)) throw invalid(); if (key === '--stopped') values[key] = true; else { const value = args[++i]; if (!value || value.startsWith('--')) throw invalid(); values[key] = value; } }
    if (Object.keys(values).length !== keys.length || values['--stopped'] !== true) throw invalid();
    const s = (name: string) => { const value = values[name]; if (typeof value !== 'string') throw invalid(); return value; };
    if (command === 'plan' && !/^[1-9]\d*$/.test(s('--repo-id'))) throw invalid();
    const result = command === 'plan' ? await planDiscussionRetention(s('--database'), s('--output'), { origin: s('--origin'), repoId: Number(s('--repo-id')), createdAt: s('--created-at'), before: s('--before'), state: s('--state') as RetentionPolicy['state'] }, true) : command === 'apply' ? await applyDiscussionRetention(s('--input'), s('--confirm'), true) : await verifyDiscussionRetention(s('--database'), s('--input'), s('--confirm'), true);
    console.log(JSON.stringify({ ok: true, ...result }));
  } catch { console.error('Retention failed. Original source is never modified. Check stopped writers, exact policy/confirmation, fresh protected paths and artifact integrity; do not adopt partial or stale output.'); process.exitCode = 1; }
}
