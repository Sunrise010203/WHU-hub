import { randomBytes } from 'node:crypto';
import { closeSync, lstatSync, mkdirSync, openSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { PortalError } from './domain';
import { portalSessionDatabasePath } from './account-session-path';

export interface PortalSessionProof { managementId: string; userId: number; bootId: string; createdAt: number; expiresAt: number }
export interface PortalSessionRecord extends PortalSessionProof { revokedAt: number | null }
export interface PortalSessionBinding { origin: string; clientId: string }
const expired = () => new PortalError(401, 'SESSION_EXPIRED', '登录已失效，请重新登录。');
const missing = () => new PortalError(404, 'NOT_FOUND', '会话不存在或不可管理。');
function unavailable(cause: unknown, unknownOutcome = false) {
  const error = new PortalError(503, unknownOutcome ? 'WRITE_OUTCOME_UNKNOWN' : 'SESSION_DIRECTORY_UNAVAILABLE', unknownOutcome ? '会话变更结果无法确认，请只读核对原管理编号，不要自动重试。' : '会话私有目录暂时不可用，不会恢复旧身份或绕过撤销检查。');
  Object.defineProperty(error, 'cause', { value: cause }); return error;
}
const id = (value: unknown): value is string => typeof value === 'string' && /^[A-Za-z0-9_-]{32}$/.test(value);
const positive = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
function proof(value: PortalSessionProof) {
  if (!value || Object.keys(value).length !== 5 || Object.keys(value).some(k => !['managementId', 'userId', 'bootId', 'createdAt', 'expiresAt'].includes(k)) || !id(value.managementId) || !id(value.bootId) || !positive(value.userId) || !positive(value.createdAt) || !positive(value.expiresAt) || value.expiresAt <= value.createdAt) throw unavailable('Invalid private session proof');
}
function record(row: Record<string, unknown>): PortalSessionRecord {
  const value = { managementId: row.management_id as string, userId: row.user_id as number, bootId: row.boot_id as string, createdAt: row.created_at as number, expiresAt: row.expires_at as number };
  proof(value); if (row.revoked_at !== null && !positive(row.revoked_at)) throw unavailable('Invalid private session terminal state');
  return { ...value, revokedAt: row.revoked_at as number | null };
}
const schema = {
  portal_session_meta: 'CREATE TABLE portal_session_meta(id INTEGER PRIMARY KEY CHECK(id=1),version INTEGER NOT NULL,store_id TEXT NOT NULL,origin TEXT NOT NULL,client_id TEXT NOT NULL,enabled INTEGER NOT NULL CHECK(enabled=1))',
  portal_sessions: 'CREATE TABLE portal_sessions(management_id TEXT PRIMARY KEY NOT NULL,user_id INTEGER NOT NULL,boot_id TEXT NOT NULL,created_at INTEGER NOT NULL,expires_at INTEGER NOT NULL,revoked_at INTEGER)',
  portal_session_events: 'CREATE TABLE portal_session_events(id INTEGER PRIMARY KEY,actor_user_id INTEGER NOT NULL,actor_management_id TEXT NOT NULL,management_id TEXT NOT NULL,operation TEXT NOT NULL,count INTEGER NOT NULL,created_at INTEGER NOT NULL)',
  portal_sessions_owner: 'CREATE INDEX portal_sessions_owner ON portal_sessions(user_id,created_at DESC,management_id)',
};

export class PortalSessionStore {
  private db!: DatabaseSync;
  private file: string;
  private fileIdentity: { dev: bigint; ino: bigint };
  private binding: PortalSessionBinding;
  private storeId = '';
  constructor(file: string, binding: PortalSessionBinding, enabled = true, private staticRoots: string[] = []) {
    const origin = new URL(binding.origin);
    if (!['http:', 'https:'].includes(origin.protocol) || origin.username || origin.password || origin.pathname !== '/' || origin.search || origin.hash || !binding.clientId || binding.clientId.trim() !== binding.clientId || /[\x00-\x1f\x7f]/.test(binding.clientId)) throw Error('Invalid portal session binding');
    this.binding = { origin: origin.origin, clientId: binding.clientId };
    this.file = portalSessionDatabasePath({ PORTAL_SESSION_DB_PATH: file }, staticRoots);
    if (enabled) {
      mkdirSync(path.dirname(this.file), { recursive: true, mode: 0o700 });
      try { closeSync(openSync(this.file, 'wx', 0o600)); } catch (error) { if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error; }
    }
    const initial = lstatSync(this.file, { bigint: true }); this.fileIdentity = { dev: initial.dev, ino: initial.ino };
    try {
      this.db = new DatabaseSync(this.file, { readOnly: !enabled });
      this.db.exec('PRAGMA busy_timeout=3000');
      if (!enabled) throw Error('Cannot disable an existing shared portal session directory');
      this.db.exec('BEGIN IMMEDIATE');
      const names = this.db.prepare("SELECT name FROM sqlite_schema WHERE name NOT LIKE 'sqlite_%'").all();
      if (!names.length) {
        this.db.exec(Object.values(schema).join(';') + ';');
        this.db.prepare('INSERT INTO portal_session_meta VALUES(1,1,?,?,?,1)').run(randomBytes(24).toString('base64url'), this.binding.origin, this.binding.clientId);
      }
      const objects = this.db.prepare("SELECT name,sql FROM sqlite_schema WHERE name NOT LIKE 'sqlite_%'").all();
      if (objects.length !== Object.keys(schema).length || objects.some(r => !Object.hasOwn(schema, String(r.name)) || r.sql !== schema[String(r.name) as keyof typeof schema])) throw Error('Unsupported portal session schema');
      const meta = this.db.prepare('SELECT * FROM portal_session_meta').all();
      if (meta.length !== 1 || !id(meta[0].store_id)) throw Error('Invalid portal session binding');
      this.storeId = meta[0].store_id; this.guard();
      this.db.exec('COMMIT; PRAGMA journal_mode=WAL'); this.guard();
    } catch (error) { try { this.db?.exec('ROLLBACK'); } catch {} this.db?.close(); throw unavailable(error); }
  }
  close() { this.db.close(); }
  private guard() {
    const now = lstatSync(this.file, { bigint: true });
    if (!now.isFile() || now.nlink !== 1n || now.dev !== this.fileIdentity.dev || now.ino !== this.fileIdentity.ino || portalSessionDatabasePath({ PORTAL_SESSION_DB_PATH: this.file }, this.staticRoots) !== this.file) throw Error('Portal session file identity changed');
    const rows = this.db.prepare('SELECT id,version,store_id,origin,client_id,enabled FROM portal_session_meta').all();
    if (rows.length !== 1 || rows[0].id !== 1 || rows[0].version !== 1 || rows[0].enabled !== 1 || rows[0].store_id !== this.storeId || rows[0].origin !== this.binding.origin || rows[0].client_id !== this.binding.clientId) throw Error('Portal session directory binding changed');
  }
  private read<T>(run: () => T): T {
    try { this.guard(); const result = run(); this.guard(); return result; }
    catch (error) {
      try { this.guard(); } catch (cause) { throw unavailable(cause); }
      if (error instanceof PortalError) throw error; throw unavailable(error);
    }
  }
  private write<T>(run: () => T): T {
    let begun = false, committing = false, committed = false;
    try {
      this.guard(); this.db.exec('BEGIN IMMEDIATE'); begun = true; this.guard();
      const result = run(); this.guard(); committing = true; this.db.exec('COMMIT'); committed = true; this.guard(); return result;
    } catch (error) {
      let rolledBack = false; if (begun && !committed) { try { this.db.exec('ROLLBACK'); rolledBack = true; } catch {} }
      if (committed || begun && !rolledBack) throw unavailable(error, true);
      try { this.guard(); } catch (cause) { throw unavailable(cause); }
      if (error instanceof PortalError && !committing) throw error;
      throw unavailable(error);
    }
  }
  register(value: PortalSessionProof) {
    proof(value); if (value.expiresAt <= Date.now()) throw expired();
    this.write(() => { this.db.prepare('INSERT INTO portal_sessions VALUES(?,?,?,?,?,NULL)').run(value.managementId, value.userId, value.bootId, value.createdAt, value.expiresAt); });
  }
  assertActive(value: PortalSessionProof) {
    proof(value);
    this.read(() => {
      const row = this.db.prepare('SELECT * FROM portal_sessions WHERE management_id=?').get(value.managementId);
      if (!row) throw expired(); const stored = record(row);
      if (stored.userId !== value.userId || stored.bootId !== value.bootId || stored.createdAt !== value.createdAt || stored.expiresAt !== value.expiresAt || stored.revokedAt !== null || stored.expiresAt <= Date.now()) throw expired();
    });
  }
  get(userId: number, managementId: string): PortalSessionRecord {
    if (!positive(userId) || !id(managementId)) throw missing();
    return this.read(() => { const row = this.db.prepare('SELECT * FROM portal_sessions WHERE user_id=? AND management_id=?').get(userId, managementId); if (!row) throw missing(); return record(row); });
  }
  list(userId: number, page: number) {
    if (!positive(userId) || !Number.isSafeInteger(page) || page < 1 || page > 10000) throw unavailable('Invalid private session page');
    return this.read(() => {
      const rows = this.db.prepare('SELECT * FROM portal_sessions WHERE user_id=? AND revoked_at IS NULL AND expires_at>? ORDER BY created_at DESC,management_id LIMIT 21 OFFSET ?').all(userId, Date.now(), (page - 1) * 20);
      return { items: rows.slice(0, 20).map(record), hasMore: rows.length > 20 };
    });
  }
  revoke(actor: PortalSessionProof, target: { id: string; others?: never } | { others: true; id?: never }) {
    proof(actor); if (target.others !== true && !id(target.id) || target.others === true && target.id !== undefined) throw missing();
    return this.write(() => {
      this.assertActive(actor); if (!target.others) this.get(actor.userId, target.id);
      const now = Date.now(), where = 'user_id=? AND revoked_at IS NULL AND expires_at>? AND management_id' + (target.others ? '!=?' : '=?'), targetId = target.others ? actor.managementId : target.id;
      const rows = this.db.prepare('SELECT * FROM portal_sessions WHERE ' + where).all(actor.userId, now, targetId).map(record);
      const changed = this.db.prepare('UPDATE portal_sessions SET revoked_at=? WHERE ' + where).run(now, actor.userId, now, targetId).changes;
      if (changed !== rows.length) throw Error('Portal session revocation changed unexpectedly');
      if (rows.length) this.db.prepare("INSERT INTO portal_session_events(actor_user_id,actor_management_id,management_id,operation,count,created_at) VALUES(?,?,?,'revoked',?,?)").run(actor.userId, actor.managementId, targetId, rows.length, now);
      return { revoked: rows.length, currentRevoked: rows.some(r => r.managementId === actor.managementId) };
    });
  }
}
