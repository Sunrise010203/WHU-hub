import { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';
import { PortalError } from './domain';
import { projectEventBaselineRelations, storedProjectBaseline, storedProjectEvent, validEventCursor, type ProjectEventPage, type EventBaseline, type EventRecord } from './project-event-contract';

export interface EventStream { id: string; binding: string; actor: number; repository: number }
export interface EventCheckpoint { version: number; epoch: string; coverageObservedUnix: number; cursor: string; caughtUp: boolean }
export interface ProjectEventHistory { stream: EventStream; checkpoint: EventCheckpoint; baseline: EventBaseline[]; events: Array<{ ordinal: number; event: EventRecord }>; head: { ordinal: number; hash: string } }
const historyInvalid = () => new PortalError(409, 'PROJECT_EVENT_HISTORY_UNAVAILABLE', '完整原生历史没有已认证的覆盖、基线或连续事件；不会重新基线或猜测缺失事实。');
const historyLimit = () => new PortalError(413, 'PROJECT_EVENT_HISTORY_LIMIT', '完整原生历史超过10000基线/10000事件或16MiB；不会截断。');
const digest = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const conflict = () => new PortalError(409, 'PROJECT_EVENT_CHECKPOINT_CHANGED', '事件覆盖、来源或消费位置已变化，已停止消费；不会重新建立基线或重播。');
export class ProjectEventStore {
  private db: DatabaseSync;
  constructor(file: string) {
    this.db = new DatabaseSync(file, { timeout: 3000 });
    this.db.exec(`PRAGMA busy_timeout=3000; PRAGMA journal_mode=WAL;
      CREATE TABLE IF NOT EXISTS project_event_streams(id TEXT PRIMARY KEY, binding TEXT NOT NULL, actor INTEGER NOT NULL, repo INTEGER NOT NULL, version INTEGER NOT NULL, epoch TEXT NOT NULL, observed INTEGER NOT NULL, cursor TEXT NOT NULL, caught INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS project_event_baselines(stream TEXT NOT NULL, key TEXT NOT NULL, payload TEXT NOT NULL, PRIMARY KEY(stream,key));
      CREATE TABLE IF NOT EXISTS project_event_inbox(stream TEXT NOT NULL, key TEXT NOT NULL, ordinal INTEGER NOT NULL, payload TEXT NOT NULL, PRIMARY KEY(stream,key), UNIQUE(stream,ordinal));
      CREATE TABLE IF NOT EXISTS project_event_history_heads(stream TEXT PRIMARY KEY,baseline_count INTEGER NOT NULL,baseline_hash TEXT NOT NULL,ordinal INTEGER NOT NULL,hash TEXT NOT NULL,checkpoint_hash TEXT NOT NULL);`);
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
  private baselineHash(stream: EventStream, checkpoint: EventCheckpoint, rows: Array<Record<string, unknown>>) { return digest([stream.id, stream.binding, stream.actor, stream.repository, checkpoint.epoch, checkpoint.coverageObservedUnix, rows.map(r => [r.key, r.payload])]); }
  private eventHash(stream: EventStream, ordinal: number, key: string, payload: string, previous: string) { return digest([stream.id, ordinal, key, payload, previous]); }
  history(stream: EventStream, expectedVersion: number): ProjectEventHistory {
    this.db.exec('BEGIN');
    try {
      const checkpoint = this.checkpoint(stream), head = this.db.prepare('SELECT * FROM project_event_history_heads WHERE stream=?').get(stream.id);
      if (!checkpoint?.caughtUp || !Number.isSafeInteger(expectedVersion) || expectedVersion < 1 || checkpoint.version !== expectedVersion || !head || head.checkpoint_hash !== digest(checkpoint)) throw historyInvalid();
      if (Number(head.baseline_count) > 10000 || Number(head.ordinal) > 10000) throw historyLimit();
      const rows = this.db.prepare('SELECT key,payload FROM project_event_baselines WHERE stream=? ORDER BY key LIMIT 10001').all(stream.id);
      if (rows.length > 10000) throw historyLimit(); if (rows.length !== head.baseline_count || this.baselineHash(stream, checkpoint, rows) !== head.baseline_hash) throw historyInvalid();
      let bytes = Buffer.byteLength(JSON.stringify(rows)), previous = String(head.baseline_hash), ordinal = 0;
      if (bytes > 16 * 1024 * 1024) throw historyLimit();
      const baseline = rows.map(r => { const b = storedProjectBaseline(String(r.payload), stream.repository); if (b.key !== r.key) throw historyInvalid(); return b; }); projectEventBaselineRelations(baseline);
      const events: ProjectEventHistory['events'] = [];
      for (const row of this.db.prepare('SELECT ordinal,key,payload FROM project_event_inbox WHERE stream=? ORDER BY ordinal').iterate(stream.id)) {
        bytes += Buffer.byteLength(JSON.stringify(row)); if (bytes > 16 * 1024 * 1024 || events.length >= 10000) throw historyLimit();
        if (row.ordinal !== ++ordinal) throw historyInvalid(); const event = storedProjectEvent(String(row.payload), stream.repository); if (event.key !== row.key) throw historyInvalid();
        previous = this.eventHash(stream, ordinal, String(row.key), String(row.payload), previous); events.push({ ordinal, event });
      }
      if (ordinal !== head.ordinal || previous !== head.hash) throw historyInvalid();
      const result = { stream, checkpoint, baseline, events, head: { ordinal, hash: previous } };
      if (Buffer.byteLength(JSON.stringify(result)) > 16 * 1024 * 1024) throw historyLimit();
      this.db.exec('COMMIT'); return result;
    } catch (e) { this.db.exec('ROLLBACK'); throw e; }
  }
  commit(stream: EventStream, expectedVersion: number, page: ProjectEventPage) {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const old = this.checkpoint(stream);
      if (!Number.isSafeInteger(expectedVersion) || expectedVersion < 0 || expectedVersion >= Number.MAX_SAFE_INTEGER || (old?.version || 0) !== expectedVersion || page.actor_id !== stream.actor || page.repository_id !== stream.repository || page.baseline_present !== !old || !validEventCursor(page.next_cursor) || old && (old.epoch !== page.epoch || old.coverageObservedUnix !== page.coverage_observed_unix) || old && page.baseline.length !== 0) throw conflict();
      const proof = this.db.prepare('SELECT * FROM project_event_history_heads WHERE stream=?').get(stream.id);
      if (!old && (proof || this.db.prepare('SELECT 1 FROM project_event_baselines WHERE stream=? LIMIT 1').get(stream.id) || this.db.prepare('SELECT 1 FROM project_event_inbox WHERE stream=? LIMIT 1').get(stream.id))) throw historyInvalid();
      let chain: string | undefined, baselineHash: string | undefined, baselineCount = 0;
      if (old && proof) {
        const rows = this.db.prepare('SELECT key,payload FROM project_event_baselines WHERE stream=? ORDER BY key').all(stream.id), stats = this.db.prepare('SELECT count(*) AS n,coalesce(max(ordinal),0) AS last FROM project_event_inbox WHERE stream=?').get(stream.id)!;
        baselineHash = this.baselineHash(stream, old, rows); baselineCount = rows.length;
        if (proof.checkpoint_hash !== digest(old) || proof.baseline_count !== baselineCount || proof.baseline_hash !== baselineHash || proof.ordinal !== stats.n || proof.ordinal !== stats.last) throw historyInvalid();
        chain = String(proof.hash);
      }
      if (!old) {
        this.db.prepare('INSERT INTO project_event_streams VALUES(?,?,?,?,0,?,?,?,0)').run(stream.id, stream.binding, stream.actor, stream.repository, page.epoch, page.coverage_observed_unix, page.next_cursor);
        const insert = this.db.prepare('INSERT INTO project_event_baselines VALUES(?,?,?)');
        for (const b of page.baseline) { const { fact, ...payload } = b; insert.run(stream.id, b.key, JSON.stringify(payload)); }
        const rows = this.db.prepare('SELECT key,payload FROM project_event_baselines WHERE stream=? ORDER BY key').all(stream.id);
        baselineCount = rows.length; baselineHash = this.baselineHash(stream, { version: 0, epoch: page.epoch, coverageObservedUnix: page.coverage_observed_unix, cursor: page.next_cursor, caughtUp: false }, rows); chain = baselineHash;
      }
      let ordinal = Number(this.db.prepare('SELECT coalesce(max(ordinal),0) AS n FROM project_event_inbox WHERE stream=?').get(stream.id)!.n);
      for (const e of page.events) {
        const { before, after, ...payload } = e, raw = JSON.stringify(payload), prior = this.db.prepare('SELECT payload FROM project_event_inbox WHERE stream=? AND key=?').get(stream.id, e.key);
        if (prior) { if (prior.payload !== raw) throw conflict(); }
        else { this.db.prepare('INSERT INTO project_event_inbox VALUES(?,?,?,?)').run(stream.id, e.key, ++ordinal, raw); if (chain !== undefined) chain = this.eventHash(stream, ordinal, e.key, raw, chain); }
      }
      this.db.prepare('UPDATE project_event_streams SET version=?,cursor=?,caught=? WHERE id=?').run(expectedVersion + 1, page.next_cursor, page.caught_up ? 1 : 0, stream.id);
      if (chain !== undefined) {
        const checkpoint = this.checkpoint(stream)!;
        this.db.prepare('INSERT INTO project_event_history_heads VALUES(?,?,?,?,?,?) ON CONFLICT(stream) DO UPDATE SET ordinal=excluded.ordinal,hash=excluded.hash,checkpoint_hash=excluded.checkpoint_hash').run(stream.id, baselineCount, baselineHash!, ordinal, chain, digest(checkpoint));
      }
      this.db.exec('COMMIT');
      return { version: expectedVersion + 1, caughtUp: page.caught_up };
    } catch (e) { this.db.exec('ROLLBACK'); throw e; }
  }
  close() { this.db.close(); }
}
