import { DatabaseSync } from 'node:sqlite';
import { PortalError } from './domain';
import { validEventCursor, type ProjectEventPage } from './project-event-contract';

export interface EventStream { id: string; binding: string; actor: number; repository: number }
export interface EventCheckpoint { version: number; epoch: string; coverageObservedUnix: number; cursor: string; caughtUp: boolean }
const conflict = () => new PortalError(409, 'PROJECT_EVENT_CHECKPOINT_CHANGED', '事件覆盖、来源或消费位置已变化，已停止消费；不会重新建立基线或重播。');
export class ProjectEventStore {
  private db: DatabaseSync;
  constructor(file: string) {
    this.db = new DatabaseSync(file, { timeout: 3000 });
    this.db.exec(`PRAGMA busy_timeout=3000; PRAGMA journal_mode=WAL;
      CREATE TABLE IF NOT EXISTS project_event_streams(id TEXT PRIMARY KEY, binding TEXT NOT NULL, actor INTEGER NOT NULL, repo INTEGER NOT NULL, version INTEGER NOT NULL, epoch TEXT NOT NULL, observed INTEGER NOT NULL, cursor TEXT NOT NULL, caught INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS project_event_baselines(stream TEXT NOT NULL, key TEXT NOT NULL, payload TEXT NOT NULL, PRIMARY KEY(stream,key));
      CREATE TABLE IF NOT EXISTS project_event_inbox(stream TEXT NOT NULL, key TEXT NOT NULL, ordinal INTEGER NOT NULL, payload TEXT NOT NULL, PRIMARY KEY(stream,key), UNIQUE(stream,ordinal));`);
  }
  checkpoint(stream: EventStream): EventCheckpoint | undefined {
    const row = this.db.prepare('SELECT * FROM project_event_streams WHERE id=?').get(stream.id);
    if (!row) return;
    if (row.binding !== stream.binding || row.actor !== stream.actor || row.repo !== stream.repository) throw conflict();
    return { version: Number(row.version), epoch: String(row.epoch), coverageObservedUnix: Number(row.observed), cursor: String(row.cursor), caughtUp: row.caught === 1 };
  }
  tip(stream: EventStream) {
    const checkpoint = this.checkpoint(stream); if (!checkpoint?.caughtUp) throw conflict();
    return { epoch: checkpoint.epoch, after: Number(this.db.prepare('SELECT coalesce(max(ordinal),0) AS n FROM project_event_inbox WHERE stream=?').get(stream.id)!.n) };
  }
  next(stream: EventStream, epoch: string, after: number) {
    const checkpoint = this.checkpoint(stream); if (!checkpoint || checkpoint.epoch !== epoch || !Number.isSafeInteger(after) || after < 0) throw conflict();
    const row = this.db.prepare('SELECT ordinal,key,payload FROM project_event_inbox WHERE stream=? AND ordinal>? ORDER BY ordinal LIMIT 1').get(stream.id, after);
    if (row) { if (row.ordinal !== after + 1) throw conflict(); return { ordinal: Number(row.ordinal), key: String(row.key), payload: String(row.payload) }; }
  }
  commit(stream: EventStream, expectedVersion: number, page: ProjectEventPage) {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const old = this.checkpoint(stream);
      if (!Number.isSafeInteger(expectedVersion) || expectedVersion < 0 || expectedVersion >= Number.MAX_SAFE_INTEGER || (old?.version || 0) !== expectedVersion || page.actor_id !== stream.actor || page.repository_id !== stream.repository || page.baseline_present !== !old || !validEventCursor(page.next_cursor) || old && (old.epoch !== page.epoch || old.coverageObservedUnix !== page.coverage_observed_unix) || old && page.baseline.length !== 0) throw conflict();
      if (!old) {
        this.db.prepare('INSERT INTO project_event_streams VALUES(?,?,?,?,0,?,?,?,0)').run(stream.id, stream.binding, stream.actor, stream.repository, page.epoch, page.coverage_observed_unix, page.next_cursor);
        const insert = this.db.prepare('INSERT INTO project_event_baselines VALUES(?,?,?)');
        for (const b of page.baseline) { const { fact, ...payload } = b; insert.run(stream.id, b.key, JSON.stringify(payload)); }
      }
      let ordinal = Number(this.db.prepare('SELECT coalesce(max(ordinal),0) AS n FROM project_event_inbox WHERE stream=?').get(stream.id)!.n);
      for (const e of page.events) {
        const { before, after, ...payload } = e, raw = JSON.stringify(payload), prior = this.db.prepare('SELECT payload FROM project_event_inbox WHERE stream=? AND key=?').get(stream.id, e.key);
        if (prior) { if (prior.payload !== raw) throw conflict(); }
        else this.db.prepare('INSERT INTO project_event_inbox VALUES(?,?,?,?)').run(stream.id, e.key, ++ordinal, raw);
      }
      this.db.prepare('UPDATE project_event_streams SET version=?,cursor=?,caught=? WHERE id=?').run(expectedVersion + 1, page.next_cursor, page.caught_up ? 1 : 0, stream.id);
      this.db.exec('COMMIT');
      return { version: expectedVersion + 1, caughtUp: page.caught_up };
    } catch (e) { this.db.exec('ROLLBACK'); throw e; }
  }
  close() { this.db.close(); }
}
