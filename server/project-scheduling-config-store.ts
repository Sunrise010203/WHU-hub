import type { ProjectSchedulingActor, ProjectSchedulingBinding, ProjectSchedulingDefinition, SavedProjectScheduling } from '../shared/project-scheduling-config';
import { DatabaseSync } from 'node:sqlite';
import { isDeepStrictEqual } from 'node:util';
import { missing, PortalError } from './domain';
import { metadataBodyId, metadataInput, metadataText } from './issue-metadata';
import { savedRoadmapDefinition } from './project-saved-roadmaps';
import { projectResourceSchedulingDefinition } from './project-resource-scheduling';

const invalid = () => new PortalError(400, 'INVALID_PROJECT_SCHEDULING_CONFIG', '持久排程配置、目标绑定或版本无效。');
export const schedulingConfigChanged = () => new PortalError(409, 'PROJECT_SCHEDULING_CONFIG_CHANGED', '排程配置版本或状态已变化，请按原ID重新读取，不要盲目重建或重试。');
const capacity = () => new PortalError(429, 'PROJECT_SCHEDULING_CONFIG_CAPACITY', '排程配置或不可变历史已达上限（含归档），不会覆写旧版本。');
const corrupt = () => new PortalError(502, 'INVALID_PROJECT_SCHEDULING_STORE', '持久排程配置或不可变历史不完整，不会猜测、修补或返回部分配置。');
function uuid(raw: string) { if (typeof raw !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(raw)) throw invalid(); return raw; }
function actor(raw: ProjectSchedulingActor) { metadataInput(raw, ['id', 'login']); metadataBodyId(raw.id); if (typeof raw.login !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/.test(raw.login)) throw invalid(); return { ...raw }; }
function binding(raw: ProjectSchedulingBinding) {
  metadataInput(raw, ['repositoryId', 'projectId', 'projectCreatedUnix', 'projectCreatorId', 'ownerId', 'ownerType', 'owner', 'name', 'createdAt']);
  for (const n of [raw.repositoryId, raw.projectId, raw.ownerId]) metadataBodyId(n);
  if ([raw.projectCreatedUnix, raw.projectCreatorId].some(n => !Number.isSafeInteger(n) || n < 0) || !['individual', 'organization'].includes(raw.ownerType) || typeof raw.owner !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/.test(raw.owner) || typeof raw.name !== 'string' || !raw.name || Buffer.byteLength(raw.name) > 255 || /[\\/?#\x00-\x1f\x7f-\x9f]/.test(raw.name) || ['.', '..'].includes(raw.name) || typeof raw.createdAt !== 'string' || !Number.isFinite(Date.parse(raw.createdAt))) throw invalid();
  return { repositoryId: raw.repositoryId, projectId: raw.projectId, projectCreatedUnix: raw.projectCreatedUnix, projectCreatorId: raw.projectCreatorId, ownerId: raw.ownerId, ownerType: raw.ownerType, owner: raw.owner, name: raw.name, createdAt: raw.createdAt };
}
const scope = (anchor: ProjectSchedulingBinding) => JSON.stringify(binding(anchor));
function revision(raw: number) { if (!Number.isSafeInteger(raw) || raw < 1 || raw >= Number.MAX_SAFE_INTEGER) throw invalid(); return raw; }
function name(raw: string) { const value = metadataText(raw, 160); if (/[\x80-\x9f]/.test(value)) throw invalid(); return value; }
export function projectSchedulingDefinition(raw: unknown): ProjectSchedulingDefinition {
  const value = metadataInput(raw, ['planning', 'scheduling']), planning = savedRoadmapDefinition(value.planning), scheduling = projectResourceSchedulingDefinition(value.scheduling);
  const repositories = new Set(planning.targets.map(t => t.repositoryId));
  for (const task of scheduling.tasks) {
    if (!/^[1-9]\d*:[1-9]\d*$/.test(task.key)) throw invalid(); const [repo, issue] = task.key.split(':').map(Number);
    if (!Number.isSafeInteger(repo) || !Number.isSafeInteger(issue) || !repositories.has(repo)) throw invalid();
  }
  const result = { planning, scheduling }; if (Buffer.byteLength(JSON.stringify(result)) > 28 * 1024) throw new PortalError(413, 'PROJECT_SCHEDULING_CONFIG_LIMIT', '完整排程配置超过28KiB上限。'); return result;
}
function targets(anchor: ProjectSchedulingBinding, definition: ProjectSchedulingDefinition, raw: ProjectSchedulingBinding[]) {
  if (!Array.isArray(raw) || raw.length !== definition.planning.targets.length) throw invalid(); const result = raw.map(binding), repositories = new Map<number, string>();
  for (const [i, b] of result.entries()) {
    const target = definition.planning.targets[i]; if (b.repositoryId !== target.repositoryId || b.projectId !== target.projectId) throw invalid();
    const { projectId: _project, projectCreatedUnix: _created, projectCreatorId: _creator, ...repo } = b;
    const identity = JSON.stringify(repo), old = repositories.get(b.repositoryId); if (old !== undefined && old !== identity) throw invalid(); repositories.set(b.repositoryId, identity);
  }
  if (!result.some(b => isDeepStrictEqual(b, binding(anchor)))) throw invalid(); return result;
}
const schema = {
  project_scheduling_meta: 'CREATE TABLE project_scheduling_meta(origin TEXT NOT NULL, version INTEGER NOT NULL)',
  project_scheduling_revisions: 'CREATE TABLE project_scheduling_revisions(scope TEXT NOT NULL,id TEXT NOT NULL,revision INTEGER NOT NULL CHECK(revision BETWEEN 1 AND 100),data TEXT NOT NULL,PRIMARY KEY(scope,id,revision))',
  project_scheduling_heads: 'CREATE TABLE project_scheduling_heads(scope TEXT NOT NULL,id TEXT NOT NULL,revision INTEGER NOT NULL,PRIMARY KEY(scope,id),FOREIGN KEY(scope,id,revision) REFERENCES project_scheduling_revisions(scope,id,revision))',
  project_scheduling_no_update: "CREATE TRIGGER project_scheduling_no_update BEFORE UPDATE ON project_scheduling_revisions BEGIN SELECT RAISE(ABORT,'immutable scheduling revision'); END",
  project_scheduling_no_delete: "CREATE TRIGGER project_scheduling_no_delete BEFORE DELETE ON project_scheduling_revisions BEGIN SELECT RAISE(ABORT,'immutable scheduling revision'); END",
  project_scheduling_head_cas: "CREATE TRIGGER project_scheduling_head_cas BEFORE UPDATE ON project_scheduling_heads WHEN NEW.scope!=OLD.scope OR NEW.id!=OLD.id OR NEW.revision!=OLD.revision+1 OR NOT EXISTS(SELECT 1 FROM project_scheduling_revisions WHERE scope=NEW.scope AND id=NEW.id AND revision=NEW.revision) BEGIN SELECT RAISE(ABORT,'invalid scheduling head advance'); END",
  project_scheduling_head_no_delete: "CREATE TRIGGER project_scheduling_head_no_delete BEFORE DELETE ON project_scheduling_heads BEGIN SELECT RAISE(ABORT,'immutable scheduling identity'); END",
};
export class ProjectSchedulingConfigs {
  private db: DatabaseSync;
  private active = false;
  constructor(file: string, private origin: string) {
    const url = new URL(origin); if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || /[?#\r\n\0]/.test(origin)) throw Error('Invalid scheduling origin');
    this.db = new DatabaseSync(file);
    try {
      this.db.exec('PRAGMA busy_timeout=3000; PRAGMA foreign_keys=ON; BEGIN IMMEDIATE;');
      const names = this.db.prepare("SELECT name FROM sqlite_schema WHERE type='table' ORDER BY name").all().map(r => r.name);
      if (names.length && JSON.stringify(names) !== JSON.stringify(['project_scheduling_heads', 'project_scheduling_meta', 'project_scheduling_revisions'])) throw Error('Unsupported scheduling database schema');
      if (!names.length) {
        this.db.exec(Object.values(schema).join(';') + ';');
        this.db.prepare('INSERT INTO project_scheduling_meta VALUES(?,1)').run(origin);
      }
      this.schema();
      this.db.exec('COMMIT; PRAGMA journal_mode=WAL;');
    } catch (error) { try { this.db.exec('ROLLBACK'); } catch {} this.db.close(); throw error; }
  }
  close() { this.db.close(); }
  private schema() {
    const meta = this.db.prepare('SELECT origin,version FROM project_scheduling_meta').all(); if (meta.length !== 1 || meta[0].origin !== this.origin || meta[0].version !== 1) throw Error('Scheduling database origin or schema mismatch');
    const objects = this.db.prepare("SELECT name,sql FROM sqlite_schema WHERE name NOT LIKE 'sqlite_%'").all();
    if (objects.length !== Object.keys(schema).length || objects.some(r => !Object.hasOwn(schema, String(r.name)) || r.sql !== schema[String(r.name) as keyof typeof schema])) throw Error('Scheduling database schema protections changed');
  }
  history(anchor: ProjectSchedulingBinding, id: string): SavedProjectScheduling[] {
    if (!this.active) return this.transaction(() => this.history(anchor, id), false);
    const key = scope(anchor); uuid(id);
    const rows = this.db.prepare('SELECT revision,data FROM project_scheduling_revisions WHERE scope=? AND id=? ORDER BY revision').all(key, id), head = this.db.prepare('SELECT revision FROM project_scheduling_heads WHERE scope=? AND id=?').get(key, id);
    if (!rows.length && !head) throw missing(); if (!head || !rows.length || rows.length > 100 || head.revision !== rows.length) throw corrupt();
    try {
      const values = rows.map((r, i) => {
        const v = JSON.parse(String(r.data)) as SavedProjectScheduling;
        metadataInput(v, ['schemaVersion','id','revision','name','archived','anchor','bindings','definition','createdBy','updatedBy','createdAt','updatedAt']);
        if (r.revision !== i + 1 || v.revision !== i + 1 || v.id !== id || v.schemaVersion !== 1 || typeof v.archived !== 'boolean' || scope(v.anchor) !== key || typeof v.createdAt !== 'string' || !Number.isFinite(Date.parse(v.createdAt)) || typeof v.updatedAt !== 'string' || !Number.isFinite(Date.parse(v.updatedAt))) throw corrupt();
        actor(v.createdBy); actor(v.updatedBy); name(v.name); const definition = projectSchedulingDefinition(v.definition); targets(v.anchor, definition, v.bindings);
        if (!isDeepStrictEqual(definition, v.definition)) throw corrupt(); return v;
      });
      for (const [i, v] of values.entries()) {
        const first = values[0], previous = values[i-1]; if (!isDeepStrictEqual(first.createdBy, v.createdBy) || first.createdAt !== v.createdAt || i === 0 && v.archived || previous && previous.archived && v.archived) throw corrupt();
      }
      return values;
    } catch { throw corrupt(); }
  }
  get(anchor: ProjectSchedulingBinding, id: string): SavedProjectScheduling { return this.history(anchor, id).at(-1)!; }
  private transaction<T>(run: () => T, write = true) {
    this.db.exec('BEGIN IMMEDIATE'); this.active = true;
    try { this.schema(); const value = run(); this.db.exec('COMMIT'); return value; }
    catch (error) {
      let rolledBack = false; try { this.db.exec('ROLLBACK'); rolledBack = true; } catch {}
      if (write && !rolledBack) throw new PortalError(409, 'PROJECT_SCHEDULING_CONFIG_UNCERTAIN', '排程配置可能已保存，请按原ID读取版本核对，不会假回滚或自动重试。'); throw error;
    } finally { this.active = false; }
  }
  create(anchor: ProjectSchedulingBinding, id: string, by: ProjectSchedulingActor, input: { name: string; definition: ProjectSchedulingDefinition }, bindings: ProjectSchedulingBinding[], assertCurrent = () => {}): SavedProjectScheduling {
    const key = scope(anchor); uuid(id); const owner = actor(by), definition = projectSchedulingDefinition(input.definition), selected = targets(anchor, definition, bindings), title = name(input.name);
    return this.transaction(() => {
      if (this.db.prepare('SELECT 1 FROM project_scheduling_heads WHERE scope=? AND id=?').get(key, id) || this.db.prepare('SELECT 1 FROM project_scheduling_revisions WHERE scope=? AND id=?').get(key, id)) throw schedulingConfigChanged();
      if (Number(this.db.prepare('SELECT COUNT(*) AS n FROM project_scheduling_heads WHERE scope=?').get(key)!.n) >= 100) throw capacity();
      const now = new Date().toISOString(), value: SavedProjectScheduling = { schemaVersion: 1, id, revision: 1, name: title, archived: false, anchor: binding(anchor), bindings: selected, definition, createdBy: owner, updatedBy: owner, createdAt: now, updatedAt: now };
      assertCurrent(); this.db.prepare('INSERT INTO project_scheduling_revisions VALUES(?,?,1,?)').run(key, id, JSON.stringify(value)); this.db.prepare('INSERT INTO project_scheduling_heads VALUES(?,?,1)').run(key, id); assertCurrent(); return structuredClone(value);
    });
  }
  change(anchor: ProjectSchedulingBinding, id: string, expected: number, by: ProjectSchedulingActor, action: 'update' | 'archive' | 'restore', input?: { name: string; definition: ProjectSchedulingDefinition; bindings: ProjectSchedulingBinding[] }, assertCurrent = () => {}): SavedProjectScheduling {
    const key = scope(anchor); uuid(id); revision(expected); const owner = actor(by); if (!['update','archive','restore'].includes(action) || action === 'update' && !input || action !== 'update' && input) throw invalid();
    const replacement = input ? { name: name(input.name), definition: projectSchedulingDefinition(input.definition) } : undefined;
    const selected = replacement ? targets(anchor, replacement.definition, input!.bindings) : undefined;
    return this.transaction(() => {
      const old = this.get(anchor, id); if (old.revision !== expected || old.archived !== (action === 'restore')) throw schedulingConfigChanged(); if (old.revision >= 100) throw capacity();
      const next: SavedProjectScheduling = { ...old, ...replacement, ...(selected ? { bindings: selected } : {}), revision: expected + 1, archived: action === 'archive', updatedBy: owner, updatedAt: new Date().toISOString() };
      assertCurrent(); this.db.prepare('INSERT INTO project_scheduling_revisions VALUES(?,?,?,?)').run(key, id, next.revision, JSON.stringify(next));
      if (this.db.prepare('UPDATE project_scheduling_heads SET revision=? WHERE scope=? AND id=? AND revision=?').run(next.revision, key, id, expected).changes !== 1) throw schedulingConfigChanged(); assertCurrent(); return structuredClone(next);
    });
  }
}
