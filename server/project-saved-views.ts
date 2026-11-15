import { projectCustomViewQuery } from './project-custom-view';
import { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';
import type { SavedProjectView } from '../shared/project-saved-views';
import { missing, PortalError } from './domain';
import { metadataInput, metadataText } from './issue-metadata';
import { projectViewQuery } from './project-view';

export const savedViewConflict = () => new PortalError(409, 'SAVED_VIEW_CHANGED', '保存视图版本或状态已变化，请重新读取。');
export const savedViewInvalid = () => new PortalError(400, 'INVALID_SAVED_VIEW', '保存视图请求格式无效。');
export type SavedViewScope = { key: string; repoId: number; projectId: number; actor: { id: number; login: string } };
type Stored = Omit<SavedProjectView, 'filters'>;
export function savedViewQuery(raw: unknown, allowCustom = false, allowCombined = false, allowMembership = false, allowMultiSelect = false, allowIterations = false): { query: Record<string, string>; filters: SavedProjectView['filters'] } {
  const filters = allowCustom ? projectCustomViewQuery(raw, allowCombined, allowMembership, allowMultiSelect, allowIterations) : projectViewQuery(raw, true, allowMembership), query: Record<string, string> = { kind: filters.kind, state: filters.state, sort: filters.sort };
  if (filters.includeUnassigned) query.includeUnassigned = 'true';
  if (filters.placement) query.placement = filters.placement;
  if (filters.combinedWhere) query.combinedWhere = JSON.stringify(filters.combinedWhere);
  if (filters.customWhere) query.customWhere = JSON.stringify(filters.customWhere);
  if (filters.customSort) query.customSort = filters.customSort.fieldId + ':' + filters.customSort.direction;
  if (filters.q) query.q = filters.q;
  if (filters.columnId !== null) query.columnId = String(filters.columnId);
  for (const [field, ids, mode] of [['labels', 'labelIds', 'labelMode'], ['assignees', 'assigneeIds', 'assigneeMode']] as const) {
    const value = filters[field]; if (value === 'none') query[ids] = 'none'; else if (value) { query[ids] = value.ids.join(','); query[mode] = value.mode; }
  }
  if (filters.milestones !== undefined) query.milestoneIds = filters.milestones === 'none' ? 'none' : filters.milestones.join(',');
  if (filters.where !== undefined) query.where = JSON.stringify(filters.where);
  if (Buffer.byteLength(JSON.stringify(query)) > 8192) throw savedViewInvalid();
  return { query, filters };
}
export function savedViewBody(raw: unknown, create: boolean, allowCustom = false, allowCombined = false, allowMembership = false, allowMultiSelect = false, allowIterations = false) {
  const body = metadataInput(raw, create ? ['name', 'visibility', 'query'] : ['revision', 'name', 'query']);
  if (typeof body.name !== 'string' || /[\x00-\x1f\x7f-\x9f]/.test(body.name)) throw savedViewInvalid();
  const name = metadataText(body.name, 160);
  if (body.query === undefined) throw savedViewInvalid();
  const { query } = savedViewQuery(body.query, allowCustom, allowCombined, allowMembership, allowMultiSelect, allowIterations);
  if (create && body.visibility !== 'personal' && body.visibility !== 'shared') throw savedViewInvalid();
  return { name, query, visibility: body.visibility as Stored['visibility'], ...(create ? {} : { revision: savedViewRevision(body.revision) }) };
}
export function savedViewRevision(value: unknown) { if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1 || value >= Number.MAX_SAFE_INTEGER) throw savedViewInvalid(); return value; }

export class ProjectSavedViews {
  private db: DatabaseSync;
  constructor(file: string, origin: string) {
    this.db = new DatabaseSync(file);
    let transaction = false;
    try {
      this.db.exec('PRAGMA busy_timeout=3000; PRAGMA journal_mode=WAL;');
      this.db.exec('BEGIN IMMEDIATE'); transaction = true;
      this.db.exec(`CREATE TABLE IF NOT EXISTS project_view_origin (id INTEGER PRIMARY KEY CHECK(id=1), origin TEXT NOT NULL, version INTEGER NOT NULL);
        CREATE TABLE IF NOT EXISTS project_saved_views (id TEXT PRIMARY KEY, scope TEXT NOT NULL, project INTEGER NOT NULL, owner TEXT NOT NULL, visibility TEXT NOT NULL, archived INTEGER NOT NULL, revision INTEGER NOT NULL, data TEXT NOT NULL);
        CREATE INDEX IF NOT EXISTS project_views_scope ON project_saved_views(scope,project,visibility,owner,archived);`);
      const stored = this.db.prepare('SELECT origin,version FROM project_view_origin WHERE id=1').get();
      if (stored && (stored.origin !== origin || stored.version !== 1)) throw Error('Project views database belongs to another Gitea origin or unsupported schema');
      this.db.prepare('INSERT OR IGNORE INTO project_view_origin VALUES(1,?,1)').run(origin);
      this.db.exec('COMMIT');
    } catch (error) { try { if (transaction) this.db.exec('ROLLBACK'); } finally { this.db.close(); } throw error; }
  }
  close() { this.db.close(); }
  private owner(scope: SavedViewScope) { return JSON.stringify([scope.actor.id, scope.actor.login]); }
  private project(raw: string): SavedProjectView {
    const value = JSON.parse(raw) as Stored;
    return { ...value, ...savedViewQuery(value.query, true, true, true, true, true) };
  }
  get(scope: SavedViewScope, id: string): SavedProjectView {
    const row = this.db.prepare("SELECT data FROM project_saved_views WHERE id=? AND scope=? AND project=? AND (visibility='shared' OR owner=?)").get(id, scope.key, scope.projectId, this.owner(scope));
    if (!row) throw missing(); return this.project(String(row.data));
  }
  list(scope: SavedViewScope, archived: boolean, page: number) {
    const rows = this.db.prepare("SELECT data FROM project_saved_views WHERE scope=? AND project=? AND archived=? AND (visibility='shared' OR owner=?) ORDER BY rowid DESC LIMIT 21 OFFSET ?").all(scope.key, scope.projectId, Number(archived), this.owner(scope), (page - 1) * 20);
    return { items: rows.slice(0, 20).map(row => this.project(String(row.data))), page, hasMore: rows.length > 20 };
  }
  create(scope: SavedViewScope, input: { name: string; query: Record<string, string>; visibility: Stored['visibility'] }) {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const owner = this.owner(scope), count = this.db.prepare("SELECT COUNT(*) AS n FROM project_saved_views WHERE scope=? AND project=? AND visibility=? AND (visibility='shared' OR owner=?)").get(scope.key, scope.projectId, input.visibility, owner)!;
      if (Number(count.n) >= 100) throw new PortalError(429, 'SAVED_VIEW_LIMIT', '此Project的个人或共享保存视图已达100条上限（含归档）。');
      const now = new Date().toISOString(), value: Stored = { schemaVersion: 1, id: randomUUID(), repoId: scope.repoId, projectId: scope.projectId, creator: { ...scope.actor }, ...input, revision: 1, archived: false, createdAt: now, updatedAt: now };
      this.db.prepare('INSERT INTO project_saved_views VALUES(?,?,?,?,?,?,?,?)').run(value.id, scope.key, scope.projectId, owner, input.visibility, 0, 1, JSON.stringify(value));
      const result = this.project(JSON.stringify(value)); this.db.exec('COMMIT'); return result;
    } catch (error) { this.db.exec('ROLLBACK'); throw error; }
  }
  change(scope: SavedViewScope, id: string, revision: number, action: 'update' | 'archive' | 'restore', input?: { name: string; query: Record<string, string> }) {
    const old = this.get(scope, id);
    if (old.revision !== revision || old.archived !== (action === 'restore')) throw savedViewConflict();
    const { filters: _filters, ...stored } = old, next: Stored = { ...stored, ...(action === 'update' ? { name: input!.name, query: input!.query } : { archived: action === 'archive' }), revision: revision + 1, updatedAt: new Date().toISOString() };
    const result = this.project(JSON.stringify(next));
    if (!this.db.prepare('UPDATE project_saved_views SET revision=?,archived=?,data=? WHERE id=? AND scope=? AND project=? AND revision=? AND archived=?').run(next.revision, Number(next.archived), JSON.stringify(next), id, scope.key, scope.projectId, revision, Number(old.archived)).changes) throw savedViewConflict();
    return result;
  }
}
