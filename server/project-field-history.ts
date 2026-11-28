import type { DatabaseSync } from 'node:sqlite';
import { createHash, randomUUID } from 'node:crypto';
import { PortalError } from './domain';
import type { ProjectCustomState, ProjectFieldCard } from '../shared/project-custom-fields';

export interface ProjectFieldScope { key: string; projectId: number }
export type ProjectFieldHistoryOperation = 'field.create' | 'field.update' | 'field.archive' | 'field.restore' | 'required' | 'default' | 'initialize-defaults' | 'values' | 'values-batch' | 'automation.values' | 'automation.rules';
export interface ProjectFieldHistorySource { actor: number; ruleRevision: number; eventKey: string; eventOrdinal: number; nativeRevision: string; ruleIds?: string[] }
export interface ProjectFieldDelta {
  fields?: { before: ProjectCustomState['fields']; after: ProjectCustomState['fields'] };
  cards: Array<{ id: number; before: ProjectFieldCard | null; after: ProjectFieldCard | null }>;
}
export interface ProjectFieldHistoryEvent {
  revision: number; observedUnixMs: number; operation: ProjectFieldHistoryOperation; source?: ProjectFieldHistorySource;
  delta: ProjectFieldDelta; previousHash: string; hash: string; stateHash: string;
}
export interface ProjectFieldHistory {
  epoch: string; coverage: { observedUnixMs: number; fromRevision: number; prehistoryCertified: false };
  baseline: { state: ProjectCustomState; hash: string }; events: ProjectFieldHistoryEvent[];
  head: { revision: number; hash: string }; state: ProjectCustomState;
}

const unavailable = () => new PortalError(409, 'PROJECT_FIELD_HISTORY_UNAVAILABLE', '字段历史覆盖或连续性无效；不会重新建立基线或推算过去。');
const limit = () => new PortalError(413, 'PROJECT_FIELD_HISTORY_LIMIT', '完整字段历史超过10000变更或16MiB；不会截断或计算部分历史。');
const digest = (raw: string) => createHash('sha256').update(raw).digest('hex');
const empty = (): ProjectCustomState => ({ revision: 0, fields: [], cards: {} });
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const revision = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0 && n < Number.MAX_SAFE_INTEGER;
const observed = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n > 0;
const operations: readonly string[] = ['field.create', 'field.update', 'field.archive', 'field.restore', 'required', 'default', 'initialize-defaults', 'values', 'values-batch', 'automation.values', 'automation.rules'];
function state(raw: unknown): ProjectCustomState {
  try {
    const v = JSON.parse(String(raw));
    if (!v || !revision(v.revision) || !Array.isArray(v.fields) || !v.cards || typeof v.cards !== 'object' || Array.isArray(v.cards)) throw unavailable();
    return v;
  } catch { throw unavailable(); }
}
function delta(before: ProjectCustomState, after: ProjectCustomState): ProjectFieldDelta {
  const ids = [...new Set([...Object.keys(before.cards), ...Object.keys(after.cards)])].sort((a, b) => Number(a) - Number(b));
  return { ...(!same(before.fields, after.fields) ? { fields: { before: before.fields, after: after.fields } } : {}), cards: ids.filter(id => !same(before.cards[id], after.cards[id])).map(id => ({ id: Number(id), before: before.cards[id] ?? null, after: after.cards[id] ?? null })) };
}
type Row = Record<string, string | number | bigint | Uint8Array | null>;
interface Anchor { revision: number; observed: number; data: string; hash: string; headRevision: number; headHash: string }

// Internal store only: callers must establish current native authorization before any product exposure.
// All installation/append calls run inside the field owner's existing BEGIN IMMEDIATE transaction.
export class ProjectFieldHistoryStore {
  private epoch: string;
  private installed: number;
  constructor(private db: DatabaseSync, upgrade: boolean) {
    const tables = ['project_field_history_meta', 'project_field_history_baselines', 'project_field_history_events'];
    const triggers = ['project_field_journal_insert', 'project_field_journal_update', 'project_field_journal_delete'];
    const present = tables.filter(name => db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?").get(name));
    if (upgrade) {
      if (present.length) throw unavailable();
      db.exec(`CREATE TABLE project_field_history_meta(id INTEGER PRIMARY KEY CHECK(id=1),epoch TEXT NOT NULL,observed INTEGER NOT NULL);
        CREATE TABLE project_field_history_baselines(scope TEXT NOT NULL,project INTEGER NOT NULL,revision INTEGER NOT NULL,observed INTEGER NOT NULL,data TEXT NOT NULL,hash TEXT NOT NULL,head_revision INTEGER NOT NULL,head_hash TEXT NOT NULL,PRIMARY KEY(scope,project));
        CREATE TABLE project_field_history_events(scope TEXT NOT NULL,project INTEGER NOT NULL,revision INTEGER NOT NULL,observed INTEGER NOT NULL,operation TEXT NOT NULL,source TEXT,delta TEXT NOT NULL,state_hash TEXT NOT NULL,previous_hash TEXT NOT NULL,hash TEXT NOT NULL,PRIMARY KEY(scope,project,revision));`);
      db.prepare('INSERT INTO project_field_history_meta VALUES(1,?,?)').run(randomUUID(), Date.now());
      // Already-open schema-1 writers also see these SQLite triggers after migration.
      // History must advance first, within the same transaction as the document CAS.
      db.exec(`CREATE TRIGGER project_field_journal_insert BEFORE INSERT ON project_field_documents
        WHEN NEW.revision != 1 OR NOT EXISTS(SELECT 1 FROM project_field_history_baselines b JOIN project_field_history_events e ON e.scope=b.scope AND e.project=b.project AND e.revision=b.head_revision AND e.hash=b.head_hash WHERE b.scope=NEW.scope AND b.project=NEW.project AND b.revision=0 AND b.head_revision=NEW.revision)
        BEGIN SELECT RAISE(ABORT,'project field journal required'); END;
        CREATE TRIGGER project_field_journal_update BEFORE UPDATE ON project_field_documents
        WHEN NEW.scope != OLD.scope OR NEW.project != OLD.project OR NEW.revision != OLD.revision+1 OR NOT EXISTS(SELECT 1 FROM project_field_history_baselines b JOIN project_field_history_events e ON e.scope=b.scope AND e.project=b.project AND e.revision=b.head_revision AND e.hash=b.head_hash WHERE b.scope=NEW.scope AND b.project=NEW.project AND b.head_revision=NEW.revision)
        BEGIN SELECT RAISE(ABORT,'project field journal required'); END;
        CREATE TRIGGER project_field_journal_delete BEFORE DELETE ON project_field_documents
        BEGIN SELECT RAISE(ABORT,'project field journal deletion forbidden'); END;`);
    } else if (present.length !== tables.length || triggers.some(name => !db.prepare("SELECT name FROM sqlite_master WHERE type='trigger' AND name=?").get(name))) throw unavailable();
    const meta = db.prepare('SELECT epoch,observed FROM project_field_history_meta WHERE id=1').get();
    if (!meta || typeof meta.epoch !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(meta.epoch) || !observed(meta.observed)) throw unavailable();
    this.epoch = meta.epoch; this.installed = meta.observed;
    if (upgrade) {
      for (const row of db.prepare('SELECT scope,project,revision,data FROM project_field_documents').iterate()) {
        const current = state(row.data); if (current.revision !== row.revision) throw unavailable();
        this.insertBaseline({ key: String(row.scope), projectId: Number(row.project) }, current);
      }
      db.exec('UPDATE project_field_origin SET version=2 WHERE id=1');
    }
  }
  private checkMeta() {
    const meta = this.db.prepare('SELECT epoch,observed FROM project_field_history_meta WHERE id=1').get();
    if (meta?.epoch !== this.epoch || meta.observed !== this.installed) throw unavailable();
  }
  private baselineHash(scope: ProjectFieldScope, rev: number, time: number, data: string) { return digest(JSON.stringify([this.epoch, scope.key, scope.projectId, rev, time, data])); }
  private eventHash(scope: ProjectFieldScope, row: Row) { return digest(JSON.stringify([this.epoch, scope.key, scope.projectId, row.revision, row.observed, row.operation, row.source, row.delta, row.state_hash, row.previous_hash])); }
  private insertBaseline(scope: ProjectFieldScope, before: ProjectCustomState) {
    const raw = JSON.stringify(before), hash = this.baselineHash(scope, before.revision, this.installed, raw);
    this.db.prepare('INSERT INTO project_field_history_baselines VALUES(?,?,?,?,?,?,?,?)').run(scope.key, scope.projectId, before.revision, this.installed, raw, hash, before.revision, hash);
  }
  private anchor(scope: ProjectFieldScope, current: ProjectCustomState): Anchor {
    this.checkMeta();
    const row = this.db.prepare('SELECT * FROM project_field_history_baselines WHERE scope=? AND project=?').get(scope.key, scope.projectId);
    const stats = this.db.prepare('SELECT count(*) AS n,min(revision) AS first,max(revision) AS last FROM project_field_history_events WHERE scope=? AND project=?').get(scope.key, scope.projectId)!;
    if (!row) {
      if (!same(current, empty()) || stats.n !== 0) throw unavailable();
      const raw = JSON.stringify(current), hash = this.baselineHash(scope, 0, this.installed, raw);
      return { revision: 0, observed: this.installed, data: raw, hash, headRevision: 0, headHash: hash };
    }
    const base = state(row.data);
    if (!revision(row.revision) || base.revision !== row.revision || row.observed !== this.installed || row.hash !== this.baselineHash(scope, row.revision, this.installed, String(row.data)) || row.head_revision !== current.revision || !revision(row.head_revision) || row.head_revision < row.revision || stats.n !== row.head_revision - row.revision) throw unavailable();
    if (stats.n === 0) { if (row.head_hash !== row.hash || !same(base, current)) throw unavailable(); }
    else {
      if (stats.first !== row.revision + 1 || stats.last !== row.head_revision) throw unavailable();
      const last = this.db.prepare('SELECT * FROM project_field_history_events WHERE scope=? AND project=? AND revision=?').get(scope.key, scope.projectId, row.head_revision)!;
      if (last.hash !== row.head_hash || last.hash !== this.eventHash(scope, last) || last.state_hash !== digest(JSON.stringify(current))) throw unavailable();
    }
    return { revision: row.revision, observed: this.installed, data: String(row.data), hash: String(row.hash), headRevision: row.head_revision, headHash: String(row.head_hash) };
  }
  assertHead(scope: ProjectFieldScope, current: ProjectCustomState) { this.anchor(scope, current); }
  append(scope: ProjectFieldScope, before: ProjectCustomState, after: ProjectCustomState, operation: ProjectFieldHistoryOperation, source?: ProjectFieldHistorySource) {
    const anchor = this.anchor(scope, before);
    if (after.revision !== before.revision + 1 || !revision(after.revision) || !operations.includes(operation)) throw unavailable();
    if (!this.db.prepare('SELECT 1 FROM project_field_history_baselines WHERE scope=? AND project=?').get(scope.key, scope.projectId)) this.insertBaseline(scope, before);
    const row = { revision: after.revision, observed: Date.now(), operation, source: source ? JSON.stringify(source) : null, delta: JSON.stringify(delta(before, after)), state_hash: digest(JSON.stringify(after)), previous_hash: anchor.headHash };
    if (!observed(row.observed)) throw unavailable();
    const hash = this.eventHash(scope, row);
    this.db.prepare('INSERT INTO project_field_history_events VALUES(?,?,?,?,?,?,?,?,?,?)').run(scope.key, scope.projectId, row.revision, row.observed, operation, row.source, row.delta, row.state_hash, row.previous_hash, hash);
    if (!this.db.prepare('UPDATE project_field_history_baselines SET head_revision=?,head_hash=? WHERE scope=? AND project=? AND head_revision=? AND head_hash=?').run(after.revision, hash, scope.key, scope.projectId, before.revision, anchor.headHash).changes) throw unavailable();
  }
  read(scope: ProjectFieldScope, inTransaction = false): ProjectFieldHistory {
    if (inTransaction && !this.db.isTransaction) throw unavailable();
    if (!inTransaction) this.db.exec('BEGIN');
    try {
      const document = this.db.prepare('SELECT revision,data FROM project_field_documents WHERE scope=? AND project=?').get(scope.key, scope.projectId), current = document ? state(document.data) : empty();
      if (document && document.revision !== current.revision) throw unavailable();
      const anchor = this.anchor(scope, current), baseline = state(anchor.data), events: ProjectFieldHistoryEvent[] = [];
      if (anchor.headRevision - anchor.revision > 10000) throw limit();
      let result = structuredClone(baseline), previous = anchor.hash, bytes = Buffer.byteLength(anchor.data);
      for (const row of this.db.prepare('SELECT * FROM project_field_history_events WHERE scope=? AND project=? ORDER BY revision').iterate(scope.key, scope.projectId)) {
        bytes += Buffer.byteLength(JSON.stringify(row)); if (bytes > 16 * 1024 * 1024) throw limit();
        if (row.revision !== result.revision + 1 || !observed(row.observed) || !operations.includes(String(row.operation)) || row.previous_hash !== previous || row.hash !== this.eventHash(scope, row)) throw unavailable();
        let change: ProjectFieldDelta, source: ProjectFieldHistorySource | undefined;
        try { change = JSON.parse(String(row.delta)); source = row.source === null ? undefined : JSON.parse(String(row.source)); } catch { throw unavailable(); }
        if (!change || !Array.isArray(change.cards)) throw unavailable();
        if (change.fields) { if (!same(change.fields.before, result.fields) || !Array.isArray(change.fields.after)) throw unavailable(); result.fields = change.fields.after; }
        const seen = new Set<number>();
        for (const c of change.cards) {
          if (!Number.isSafeInteger(c.id) || c.id <= 0 || seen.has(c.id) || !same(c.before, result.cards[c.id] ?? null) || c.after !== null && c.after?.id !== c.id) throw unavailable();
          seen.add(c.id); if (c.after === null) delete result.cards[c.id]; else result.cards[c.id] = c.after;
        }
        result.revision++; if (digest(JSON.stringify(result)) !== row.state_hash) throw unavailable(); previous = String(row.hash);
        events.push({ revision: result.revision, observedUnixMs: row.observed, operation: row.operation as ProjectFieldHistoryOperation, ...(source ? { source } : {}), delta: change, previousHash: String(row.previous_hash), hash: previous, stateHash: String(row.state_hash) });
      }
      if (result.revision !== anchor.headRevision || previous !== anchor.headHash || !same(result, current)) throw unavailable();
      const history: ProjectFieldHistory = { epoch: this.epoch, coverage: { observedUnixMs: anchor.observed, fromRevision: anchor.revision, prehistoryCertified: false }, baseline: { state: baseline, hash: anchor.hash }, events, head: { revision: anchor.headRevision, hash: anchor.headHash }, state: current };
      if (Buffer.byteLength(JSON.stringify(history)) > 16 * 1024 * 1024) throw limit();
      if (!inTransaction) this.db.exec('COMMIT'); return history;
    } catch (e) { if (!inTransaction) this.db.exec('ROLLBACK'); throw e; }
  }
}
