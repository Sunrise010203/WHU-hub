import { DatabaseSync } from 'node:sqlite';
import type { RepositoryLifecycleKind, RepositoryOperation, RepositoryRecycleEntry } from '../shared/repository-lifecycle';
import { PortalError } from './domain';

export interface LifecycleRecord extends RepositoryOperation { actor: number; resource: string; input: string }
export interface BinRecord extends RepositoryRecycleEntry { ownerId: number; active: boolean }
const conflict = () => new PortalError(409, 'REPOSITORY_OPERATION_CONFLICT', '已有同名或同项目操作待核对，或操作编号已被使用；请查询原操作，不要重复提交。');

export class RepositoryLifecycleStore {
  private db: DatabaseSync;
  constructor(path: string) {
    this.db = new DatabaseSync(path, { timeout: 3000 });
    this.db.exec(`PRAGMA busy_timeout=3000; PRAGMA journal_mode=WAL;
      CREATE TABLE IF NOT EXISTS repository_operations(id TEXT PRIMARY KEY, actor INTEGER NOT NULL, resource TEXT NOT NULL, kind TEXT NOT NULL, input TEXT NOT NULL, state TEXT NOT NULL, repo INTEGER, created TEXT NOT NULL);
      CREATE UNIQUE INDEX IF NOT EXISTS repository_operation_lock ON repository_operations(resource) WHERE state IN ('pending','uncertain');
      CREATE TABLE IF NOT EXISTS repository_recycle(repo INTEGER PRIMARY KEY, owner INTEGER NOT NULL, active INTEGER NOT NULL, data TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS repository_recycle_owner_active ON repository_recycle(owner,active);`);
  }
  get(id: string): LifecycleRecord | undefined {
    const row = this.db.prepare('SELECT * FROM repository_operations WHERE id=?').get(id);
    if (!row) return;
    return { operationId: String(row.id), actor: Number(row.actor), resource: String(row.resource), kind: row.kind as RepositoryLifecycleKind, input: String(row.input), state: row.state as RepositoryOperation['state'], ...(row.repo ? { repositoryId: Number(row.repo) } : {}), createdAt: String(row.created) };
  }
  start(id: string, actor: number, resource: string, kind: RepositoryLifecycleKind, input: string, repo?: number): { record: LifecycleRecord; fresh: boolean } {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const existing = this.get(id);
      if (existing) {
        if (existing.actor !== actor || existing.resource !== resource || existing.kind !== kind || existing.input !== input) throw conflict();
        this.db.exec('COMMIT'); return { record: existing, fresh: false };
      }
      if (this.db.prepare("SELECT id FROM repository_operations WHERE resource=? AND state IN ('pending','uncertain')").get(resource)) throw conflict();
      if (['import', 'generate'].includes(kind)) {
        const count = this.db.prepare("SELECT COUNT(*) AS count FROM repository_operations WHERE kind IN ('import','generate') AND state IN ('pending','uncertain')").get()!;
        const own = this.db.prepare("SELECT id FROM repository_operations WHERE actor=? AND kind IN ('import','generate') AND state IN ('pending','uncertain')").get(actor);
        if (Number(count.count) >= 4 || own) throw new PortalError(503, 'REPOSITORY_CREATION_CAPACITY', '导入或模板创建尚未核对完成，暂时不能发起新任务。');
      }
      this.db.prepare("INSERT INTO repository_operations VALUES(?,?,?,?,?,'pending',?,?)").run(id, actor, resource, kind, input, repo ?? null, new Date().toISOString());
      this.db.exec('COMMIT'); return { record: this.get(id)!, fresh: true };
    } catch (error) { this.db.exec('ROLLBACK'); throw error; }
  }
  state(id: string, state: RepositoryOperation['state'], repo?: number) {
    this.db.prepare('UPDATE repository_operations SET state=?,repo=COALESCE(?,repo) WHERE id=?').run(state, repo ?? null, id);
  }
  bin(id: number): BinRecord | undefined {
    const row = this.db.prepare('SELECT * FROM repository_recycle WHERE repo=?').get(id);
    return row ? this.binRecord(row) : undefined;
  }
  private binRecord(row: Record<string, unknown>): BinRecord {
    return { ...JSON.parse(String(row.data)), ownerId: Number(row.owner), active: row.active === 1 };
  }
  putBin(entry: BinRecord) {
    this.db.prepare('INSERT INTO repository_recycle VALUES(?,?,?,?) ON CONFLICT(repo) DO UPDATE SET owner=excluded.owner,active=excluded.active,data=excluded.data').run(entry.repositoryId, entry.ownerId, entry.active ? 1 : 0, JSON.stringify(entry));
  }
  blocked(id: number) { return this.bin(id)?.active === true; }
  bins(owner: number, page: number): BinRecord[] {
    return (this.db.prepare('SELECT * FROM repository_recycle WHERE owner=? AND active=1 ORDER BY repo DESC LIMIT 21 OFFSET ?').all(owner, (page - 1) * 20)).map(row => this.binRecord(row));
  }
  close() { this.db.close(); }
}
