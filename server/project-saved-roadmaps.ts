import type { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';
import type { ProjectPortfolioRequest } from '../shared/project-portfolio';
import type { SavedProjectRoadmap } from '../shared/project-saved-roadmaps';
import { missing, PortalError } from './domain';
import { metadataInput, metadataText } from './issue-metadata';
import { projectPortfolioInput } from './project-portfolio';
import { savedViewQuery, savedViewRevision, type SavedViewScope } from './project-saved-views';
import { projectViewsDatabase } from './project-view-database';

export const savedRoadmapInvalid = () => new PortalError(400, 'INVALID_SAVED_ROADMAP', '保存路线图请求格式无效。');
export const savedRoadmapChanged = () => new PortalError(409, 'SAVED_ROADMAP_CHANGED', '保存路线图版本或状态已变化，请重新读取。');
export type SavedRoadmapBinding = { repositoryId: number; projectId: number; ownerId: number; owner: string; name: string };
export type SavedRoadmapRecord = { value: SavedProjectRoadmap; bindings: SavedRoadmapBinding[] };
type Stored = SavedProjectRoadmap & { bindings: SavedRoadmapBinding[] };

export function savedRoadmapDefinition(raw: unknown): ProjectPortfolioRequest {
  const parsed = projectPortfolioInput(raw, { WEB_PROJECTS_COMBINED_FILTERS_ENABLED: 'true', WEB_PROJECTS_MULTI_SELECT_ENABLED: 'true', WEB_PROJECTS_ITERATIONS_ENABLED: 'true', WEB_PROJECTS_RECURRING_ENABLED: 'true' }), original = (raw as ProjectPortfolioRequest).targets;
  const value = { windowStart: parsed[0].options.windowStart, windowEnd: parsed[0].options.windowEnd, scale: parsed[0].options.scale, targets: parsed.map((t, i) => ({ repositoryId: t.repositoryId, projectId: t.projectId, source: t.options.source, query: savedViewQuery({ ...original[i].query, includeUnassigned: 'true' }, true, true, true, true, true).query })) };
  if (Buffer.byteLength(JSON.stringify(value)) > 24 * 1024) throw savedRoadmapInvalid(); return value;
}
export function savedRoadmapBody(raw: unknown, create: boolean) {
  const body = metadataInput(raw, create ? ['name', 'visibility', 'definition'] : ['revision', 'name', 'definition']);
  if (typeof body.name !== 'string' || /[\x00-\x1f\x7f-\x9f]/.test(body.name)) throw savedRoadmapInvalid();
  const name = metadataText(body.name, 160), definition = savedRoadmapDefinition(body.definition);
  if (create && body.visibility !== 'personal' && body.visibility !== 'shared') throw savedRoadmapInvalid();
  return { name, definition, visibility: body.visibility as SavedProjectRoadmap['visibility'], ...(create ? {} : { revision: savedViewRevision(body.revision) }) };
}
export class ProjectSavedRoadmaps {
  private db: DatabaseSync;
  constructor(file: string, origin: string) {
    this.db = projectViewsDatabase(file, origin);
    try { this.db.exec(`BEGIN IMMEDIATE;
      CREATE TABLE IF NOT EXISTS project_saved_roadmaps(id TEXT PRIMARY KEY,scope TEXT NOT NULL,project INTEGER NOT NULL,owner TEXT NOT NULL,visibility TEXT NOT NULL,archived INTEGER NOT NULL,revision INTEGER NOT NULL,data TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS project_roadmaps_scope ON project_saved_roadmaps(scope,project,visibility,owner,archived);
      COMMIT;`); } catch (error) { this.db.close(); throw error; }
  }
  close() { this.db.close(); }
  private owner(scope: SavedViewScope) { return JSON.stringify([scope.actor.id, scope.actor.login]); }
  private project(raw: string): SavedRoadmapRecord { const { bindings, ...value } = JSON.parse(raw) as Stored; return { value: { ...value, definition: savedRoadmapDefinition(value.definition) }, bindings }; }
  get(scope: SavedViewScope, id: string): SavedRoadmapRecord {
    const row = this.db.prepare("SELECT data FROM project_saved_roadmaps WHERE id=? AND scope=? AND project=? AND (visibility='shared' OR owner=?)").get(id, scope.key, scope.projectId, this.owner(scope));
    if (!row) throw missing(); return this.project(String(row.data));
  }
  candidates(scope: SavedViewScope, archived: boolean, page: number) {
    return this.db.prepare("SELECT data FROM project_saved_roadmaps WHERE scope=? AND project=? AND archived=? AND (visibility='shared' OR owner=?) ORDER BY rowid DESC LIMIT 21 OFFSET ?").all(scope.key, scope.projectId, Number(archived), this.owner(scope), (page - 1) * 20).map(r => this.project(String(r.data)));
  }
  create(scope: SavedViewScope, input: { name: string; definition: ProjectPortfolioRequest; visibility: SavedProjectRoadmap['visibility'] }, bindings: SavedRoadmapBinding[]) {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const owner = this.owner(scope), count = this.db.prepare("SELECT COUNT(*) AS n FROM project_saved_roadmaps WHERE scope=? AND project=? AND visibility=? AND (visibility='shared' OR owner=?)").get(scope.key, scope.projectId, input.visibility, owner)!;
      if (Number(count.n) >= 100) throw new PortalError(429, 'SAVED_ROADMAP_CAPACITY', '此Project的个人或共享路线图配置已达100条上限（含归档）。');
      const now = new Date().toISOString(), value: Stored = { schemaVersion: 1, id: randomUUID(), repoId: scope.repoId, projectId: scope.projectId, creator: { ...scope.actor }, visibility: input.visibility, name: input.name, definition: input.definition, bindings, revision: 1, archived: false, createdAt: now, updatedAt: now };
      this.db.prepare('INSERT INTO project_saved_roadmaps VALUES(?,?,?,?,?,?,?,?)').run(value.id, scope.key, scope.projectId, owner, value.visibility, 0, 1, JSON.stringify(value));
      const record = this.project(JSON.stringify(value)); this.db.exec('COMMIT'); return record;
    } catch (error) { this.db.exec('ROLLBACK'); throw error; }
  }
  change(scope: SavedViewScope, id: string, revision: number, action: 'update' | 'archive' | 'restore', input?: { name: string; definition: ProjectPortfolioRequest; bindings: SavedRoadmapBinding[] }) {
    const old = this.get(scope, id); if (old.value.revision !== revision || old.value.archived !== (action === 'restore')) throw savedRoadmapChanged();
    const next: Stored = { ...old.value, bindings: old.bindings, ...(action === 'update' ? { name: input!.name, definition: input!.definition, bindings: input!.bindings } : { archived: action === 'archive' }), revision: revision + 1, updatedAt: new Date().toISOString() };
    const result = this.project(JSON.stringify(next));
    if (!this.db.prepare('UPDATE project_saved_roadmaps SET revision=?,archived=?,data=? WHERE id=? AND scope=? AND project=? AND revision=? AND archived=?').run(next.revision, Number(next.archived), JSON.stringify(next), id, scope.key, scope.projectId, revision, Number(old.value.archived)).changes) throw savedRoadmapChanged(); return result;
  }
}
