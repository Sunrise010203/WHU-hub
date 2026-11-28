import { DatabaseSync } from 'node:sqlite';
import type { DependencyOperation, DependencyOperationStep } from '../shared/issue-dependencies';
import { PortalError } from './domain';

type Step = Omit<DependencyOperationStep, 'status'> & { status: DependencyOperationStep['status'] | 'dispatching' };
export interface DependencyRecord { operationId: string; actor: number; repository: number; origin: string; digest: string; state: 'running' | DependencyOperation['state']; steps: Step[]; createdAt: string }
const conflict = () => new PortalError(409, 'ISSUE_DEPENDENCY_OPERATION_CONFLICT', '操作编号已绑定其它确认，或已越过派发边界；请只读核对原操作。');

export function dependencyOperation(record: DependencyRecord): DependencyOperation {
  return { operationId: record.operationId, state: record.state === 'running' ? 'unknown' : record.state, steps: record.steps.map(s => ({ ...s, status: s.status === 'dispatching' ? 'unknown' : s.status })), createdAt: record.createdAt };
}

export class IssueDependencyStore {
  private db: DatabaseSync;
  readonly available: boolean;
  constructor(file: string, create = true) {
    this.db = new DatabaseSync(file, { timeout: 3000, readOnly: !create });
    if (create) this.db.exec(`PRAGMA busy_timeout=3000; PRAGMA journal_mode=WAL;
      CREATE TABLE IF NOT EXISTS issue_dependency_operations(id TEXT PRIMARY KEY, actor INTEGER NOT NULL, repo INTEGER NOT NULL, origin TEXT NOT NULL, digest TEXT NOT NULL, state TEXT NOT NULL, steps TEXT NOT NULL, created TEXT NOT NULL);`);
    this.available = !!this.db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='issue_dependency_operations'").get();
  }
  get(id: string): DependencyRecord | undefined {
    const r = this.db.prepare('SELECT * FROM issue_dependency_operations WHERE id=?').get(id);
    if (r) return { operationId: String(r.id), actor: Number(r.actor), repository: Number(r.repo), origin: String(r.origin), digest: String(r.digest), state: r.state as DependencyRecord['state'], steps: JSON.parse(String(r.steps)), createdAt: String(r.created) };
  }
  start(input: Omit<DependencyRecord, 'state' | 'createdAt'>): boolean {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const existing = this.get(input.operationId);
      if (existing && (existing.actor !== input.actor || existing.repository !== input.repository || existing.origin !== input.origin || existing.digest !== input.digest)) throw conflict();
      if (!existing) this.db.prepare("INSERT INTO issue_dependency_operations VALUES(?,?,?,?,?,'running',?,?)").run(input.operationId, input.actor, input.repository, input.origin, input.digest, JSON.stringify(input.steps), new Date().toISOString());
      this.db.exec('COMMIT'); return !existing;
    } catch (e) { this.db.exec('ROLLBACK'); throw e; }
  }
  private change(id: string, update: (record: DependencyRecord) => void) {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const record = this.get(id); if (!record || record.state !== 'running') throw conflict(); update(record);
      this.db.prepare('UPDATE issue_dependency_operations SET state=?,steps=? WHERE id=?').run(record.state, JSON.stringify(record.steps), id);
      this.db.exec('COMMIT');
    } catch (e) { this.db.exec('ROLLBACK'); throw e; }
  }
  dispatch(id: string, index: number) { this.change(id, r => { if (r.steps[index]?.status !== 'not_dispatched') throw conflict(); r.steps[index].status = 'dispatching'; }); }
  verified(id: string, index: number) { this.change(id, r => { if (r.steps[index]?.status !== 'dispatching') throw conflict(); r.steps[index].status = 'verified'; }); }
  unchanged(id: string, index: number) { this.change(id, r => { if (r.steps[index]?.status !== 'not_dispatched') throw conflict(); r.steps[index].status = 'unchanged'; }); }
  unknown(id: string, index: number) { this.change(id, r => { r.state = 'unknown'; if (!r.steps[index]) throw conflict(); r.steps[index].status = 'unknown'; }); }
  finish(id: string, state: 'completed' | 'stopped') { this.change(id, r => { if (r.steps.some(s => s.status === 'dispatching') || state === 'completed' && r.steps.some(s => !['verified', 'unchanged'].includes(s.status))) throw conflict(); r.state = state; }); }
  close() { this.db.close(); }
}
