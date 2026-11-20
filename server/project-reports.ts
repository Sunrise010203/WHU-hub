import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { PROJECT_REPORT_REASONS, PROJECT_REPORT_STATUSES, type ProjectModerationReport, type ProjectReport, type ProjectReportEvent, type ProjectReportReason, type ProjectReportStatus } from '../shared/project-reports';
import type { DemoAdapter } from './demo';
import { missing, PortalError, type Identity } from './domain';
import { GiteaAdapter } from './gitea';
import { metadataFlag, metadataId, type MetadataAccess, type MetadataAudit } from './issue-metadata';
import { requireManagementGrant } from './management-auth';

const active = "status IN ('pending','reviewing')";
const invalid = () => new PortalError(400, 'INVALID_PROJECT_REPORT', '举报参数无效。');
const denied = () => new PortalError(403, 'PROJECT_REPORT_MODERATION_DENIED', '仅指定平台受理人可查看或处理项目举报。');
const stale = () => new PortalError(409, 'PROJECT_REPORT_CHANGED', '项目或举报状态已变化，请重新读取。');
const duplicate = () => new PortalError(409, 'PROJECT_REPORT_EXISTS', '你对该项目已有未结案举报。');
const limit = () => new PortalError(413, 'PROJECT_REPORT_LIMIT', '举报或处理记录达到上限，未写入。');
const positive = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
const uuid = (id: string) => { if (!/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(id)) throw invalid(); return id; };
const text = (value: unknown) => {
  if (typeof value !== 'string' || !value.trim() || Buffer.byteLength(value) > 2048 || Buffer.from(value).toString('utf8') !== value || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/.test(value)) throw invalid();
  return value;
};
function fields(raw: unknown, names: string[]) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || Object.keys(raw).some(key => !names.includes(key))) throw invalid();
  return raw as Record<string, unknown>;
}
function status(value: unknown): ProjectReportStatus {
  if (!PROJECT_REPORT_STATUSES.includes(value as ProjectReportStatus)) throw invalid();
  return value as ProjectReportStatus;
}
function resolved(file: string): string {
  const full = path.resolve(file);
  return existsSync(full) ? realpathSync(full) : path.join(resolved(path.dirname(full)), path.basename(full));
}
type Row = { id: string; repo: number; incarnation: string; owner: string; name: string; reporter: number; reason: ProjectReportReason; detail: string; status: ProjectReportStatus; version: number; created: string; updated: string };
function project(row: Row, moderation: true): ProjectModerationReport;
function project(row: Row, moderation: false): ProjectReport;
function project(row: Row, moderation: boolean): ProjectReport;
function project(row: Row, moderation: boolean): ProjectReport {
  return { id: row.id, repoId: row.repo, reason: row.reason, detail: row.detail, status: row.status, version: row.version, createdAt: row.created, updatedAt: row.updated,
    ...(moderation ? { reporterId: row.reporter, projectAtSubmission: { owner: row.owner, name: row.name, createdAt: row.incarnation } } : {}) };
}

export function projectReportRoutes(app: FastifyInstance, adapter: GiteaAdapter | DemoAdapter, options: {
  env: NodeJS.ProcessEnv; staticRoot: string | false; current(request: FastifyRequest): Promise<Identity>; access(request: FastifyRequest, id: number): ReturnType<MetadataAccess>; audit: MetadataAudit;
}) {
  const enabled = metadataFlag(options.env, 'WEB_PROJECT_REPORTS_ENABLED');
  const repoRoot = '/api/portal/v1/repos/:id/reports', moderatorRoot = '/api/portal/v1/moderation/project-reports';
  const routes = [
    ['GET', repoRoot, 'own-list'], ['GET', repoRoot + '/:reportId', 'own-detail'], ['POST', repoRoot, 'create'],
    ['GET', moderatorRoot, 'queue'], ['GET', moderatorRoot + '/:reportId', 'moderator-detail'], ['POST', moderatorRoot + '/:reportId/state', 'state'],
  ] as const;
  let db: DatabaseSync | undefined;
  const operators = new Set<number>();
  if (enabled) {
    if (options.env.NODE_ENV === 'production') throw Error('Project reports are not approved for production');
    if (!(adapter instanceof GiteaAdapter)) throw Error('Project reports require Gitea');
    const ids = options.env.PROJECT_REPORT_MODERATOR_IDS?.split(',') ?? [];
    if (!ids.length || ids.length > 20 || ids.some(id => !/^[1-9]\d*$/.test(id) || !positive(Number(id))) || new Set(ids).size !== ids.length) throw Error('Project reports require explicit PROJECT_REPORT_MODERATOR_IDS');
    for (const id of ids) operators.add(Number(id));
    const file = options.env.PROJECT_REPORT_DB_PATH;
    if (!file || !path.isAbsolute(file)) throw Error('Project reports require an absolute PROJECT_REPORT_DB_PATH');
    const target = resolved(file);
    for (const root of ['public', 'dist', ...(options.staticRoot ? [options.staticRoot] : [])]) {
      const relative = path.relative(resolved(root), target);
      if (!relative || relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative)) throw Error('Project reports database must not be served as static content');
    }
    for (const [name, value] of Object.entries(options.env)) {
      if (name !== 'PROJECT_REPORT_DB_PATH' && name.endsWith('_DB_PATH') && value && value !== ':memory:') {
        const other = resolved(value);
        if ([other, other + '-wal', other + '-shm'].some(file => [target, target + '-wal', target + '-shm'].some(own => path.relative(file, own) === ''))) throw Error('Project reports require a dedicated database');
      }
    }
    mkdirSync(path.dirname(target), { recursive: true });
    const store = db = new DatabaseSync(target);
    try {
      store.exec('PRAGMA foreign_keys=ON; PRAGMA busy_timeout=3000; BEGIN IMMEDIATE;');
      const tables = store.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").all();
      if (tables.length && (tables.length !== 3 || !['project_report_origin','project_reports','project_report_events'].every(name => tables.some(row => row.name === name)))) throw Error('Project reports require a dedicated database');
      store.exec(`CREATE TABLE IF NOT EXISTS project_report_origin (id INTEGER PRIMARY KEY CHECK(id=1), origin TEXT NOT NULL) STRICT;
        CREATE TABLE IF NOT EXISTS project_reports (id TEXT PRIMARY KEY, repo INTEGER NOT NULL, incarnation TEXT NOT NULL, owner TEXT NOT NULL, name TEXT NOT NULL, reporter INTEGER NOT NULL, reason TEXT NOT NULL, detail TEXT NOT NULL, status TEXT NOT NULL, version INTEGER NOT NULL, created TEXT NOT NULL, updated TEXT NOT NULL) STRICT;
        CREATE UNIQUE INDEX IF NOT EXISTS project_reports_active ON project_reports(repo,incarnation,reporter) WHERE ${active};
        CREATE TABLE IF NOT EXISTS project_report_events (report TEXT NOT NULL REFERENCES project_reports(id), version INTEGER NOT NULL, status TEXT NOT NULL, actor INTEGER NOT NULL, note TEXT, created TEXT NOT NULL, PRIMARY KEY(report,version)) STRICT;`);
      if (!tables.length) store.prepare('INSERT INTO project_report_origin VALUES(1,?)').run(adapter.config.giteaUrl);
      if (store.prepare('SELECT origin FROM project_report_origin WHERE id=1').get()?.origin !== adapter.config.giteaUrl) throw Error('Project reports database belongs to another Gitea origin');
      store.exec('COMMIT');
    } catch (error) { store.close(); throw error; }
    app.addHook('onClose', async () => store.close());
  }
  for (const [method, url, operation] of routes) app.route({ method, url, bodyLimit: 8192, handler: async request => {
    const identity = await options.current(request);
    if (!db) throw new PortalError(503, 'PROJECT_REPORTS_DISABLED', '项目举报入口尚未开放。');
    requireManagementGrant(identity, 'write:user');
    const actor = { id: identity.user.id, login: identity.user.login, token: identity.accessToken, scopes: JSON.stringify([...identity.oauthScopes!].sort()) };
    if (!positive(actor.id) || !actor.token) throw new PortalError(401, 'SESSION_EXPIRED', '登录已失效，请重新登录。');
    const moderation = operation === 'queue' || operation === 'moderator-detail' || operation === 'state';
    if (moderation && !operators.has(actor.id)) throw denied();
    const checkActor = (current: Identity) => {
      requireManagementGrant(current, 'write:user');
      if (current !== identity || current.user.id !== actor.id || current.user.login !== actor.login || current.accessToken !== actor.token || JSON.stringify([...current.oauthScopes!].sort()) !== actor.scopes) throw new PortalError(401, 'SESSION_EXPIRED', '登录已失效，请重新登录。');
    };
    const params = request.params as Record<string, string>, list = operation === 'own-list' || operation === 'queue';
    const query = fields(request.query, list ? ['page', 'status'] : []);
    const page = query.page === undefined ? 1 : metadataId(query.page);
    if (page > 50 || method === 'GET' && (request.body !== undefined || Number(request.headers['content-length'] || 0) > 0 || request.headers['transfer-encoding'] !== undefined)) throw invalid();
    const filter = query.status === undefined ? undefined : status(query.status);
    const reportId = params.reportId === undefined ? undefined : uuid(params.reportId);
    const id = moderation ? undefined : metadataId(params.id);
    const checkRepo = async (repoId: number) => {
      const current = await options.access(request, repoId);
      checkActor(current.identity);
      const repo = current.repo, created = Date.parse(repo.createdAt ?? '');
      if (repo.id !== repoId || !repo.permissions.read) throw missing();
      const raw = repo.createdAt;
      const match = typeof raw === 'string' ? raw.match(/^((?!0000)\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.(\d{1,3}))?(Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/) : null;
      const local = match ? match[1] + '.' + (match[2] ?? '').padEnd(3, '0') + 'Z' : '';
      if (!match || !Number.isFinite(Date.parse(local)) || new Date(local).toISOString() !== local || !Number.isFinite(created) || !/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,99}$/.test(repo.owner) || !repo.name || /[\\/\x00-\x1f\x7f]/.test(repo.name)) throw new PortalError(502, 'INVALID_PROJECT_REPORT_TARGET', '代码服务未确认项目身份。');
      return { id: repoId, incarnation: new Date(created).toISOString(), owner: repo.owner, name: repo.name, visibility: repo.visibility };
    };
    const repo = id === undefined ? undefined : await checkRepo(id);
    const check = async () => {
      if (repo && JSON.stringify(await checkRepo(repo.id)) !== JSON.stringify(repo)) throw stale();
      checkActor(await options.current(request));
    };
    const owns = repo ? 'repo=? AND incarnation=? AND reporter=?' : '1=1', own = repo ? [repo.id, repo.incarnation, actor.id] : [];
    const getRow = () => {
      const row = db!.prepare('SELECT * FROM project_reports WHERE id=? AND ' + owns).get(reportId!, ...own) as Row | undefined;
      if (!row) throw missing(); return row;
    };
    if (method === 'GET') {
      await check();
      if (list) {
        const where = owns + (filter ? ' AND status=?' : ''), bindings = [...own, ...(filter ? [filter] : [])];
        const items = (db.prepare(`SELECT * FROM project_reports WHERE ${where} ORDER BY created DESC,id LIMIT 20 OFFSET ?`).all(...bindings, (page - 1) * 20) as Row[]).map(row => project(row, moderation));
        return { items, page, pageSize: 20, total: Number(db.prepare(`SELECT count(*) AS total FROM project_reports WHERE ${where}`).get(...bindings)?.total) };
      }
      const report = project(getRow(), moderation);
      if (!moderation) return { report };
      const events = db.prepare('SELECT version,status,actor AS actorId,note,created AS createdAt FROM project_report_events WHERE report=? ORDER BY version DESC').all(report.id) as unknown as ProjectReportEvent[];
      return { report, events };
    }
    const input = fields(request.body, operation === 'create' ? ['reason', 'detail'] : ['version', 'status', 'note']);
    const reason = input.reason as ProjectReportReason, body = text(operation === 'create' ? input.detail : input.note);
    if (operation === 'create' && !PROJECT_REPORT_REASONS.includes(reason) || operation === 'state' && !positive(input.version)) throw invalid();
    const desired = operation === 'state' ? status(input.status) : 'pending';
    await check();
    const now = new Date().toISOString();
    let report: ProjectReport;
    let commitAttempted = false;
    db.exec('BEGIN IMMEDIATE');
    try {
      if (repo) {
        if (db.prepare(`SELECT id FROM project_reports WHERE ${owns} AND ${active}`).get(...own)) throw duplicate();
        if (Number(db.prepare(`SELECT count(*) AS n FROM project_reports WHERE reporter=? AND ${active}`).get(actor.id)?.n) >= 100) throw limit();
        if (Number(db.prepare('SELECT count(*) AS n FROM project_reports').get()?.n) >= 1000) throw limit();
        const newId = randomUUID();
        db.prepare("INSERT INTO project_reports VALUES(?,?,?,?,?,?,?,?,'pending',1,?,?)").run(newId, repo.id, repo.incarnation, repo.owner, repo.name, actor.id, reason, body, now, now);
        db.prepare("INSERT INTO project_report_events VALUES(?,1,'pending',?,NULL,?)").run(newId, actor.id, now);
        report = project(db.prepare('SELECT * FROM project_reports WHERE id=?').get(newId) as Row, false);
      } else {
        const row = getRow(), terminal = row.status === 'resolved' || row.status === 'dismissed';
        if (row.version !== input.version || terminal && desired !== 'reviewing') throw stale();
        if (row.status === desired) throw new PortalError(422, 'PROJECT_REPORT_NO_CHANGE', '举报状态没有变化。');
        if (row.version >= 20) throw limit();
        if (terminal) {
          if (db.prepare(`SELECT id FROM project_reports WHERE repo=? AND incarnation=? AND reporter=? AND ${active}`).get(row.repo, row.incarnation, row.reporter)) throw duplicate();
          if (Number(db.prepare(`SELECT count(*) AS n FROM project_reports WHERE reporter=? AND ${active}`).get(row.reporter)?.n) >= 100) throw limit();
        }
        db.prepare('UPDATE project_reports SET status=?,version=version+1,updated=? WHERE id=?').run(desired, now, row.id);
        db.prepare('INSERT INTO project_report_events VALUES(?,?,?,?,?,?)').run(row.id, row.version + 1, desired, actor.id, body, now);
        report = project({ ...row, status: desired, version: row.version + 1, updated: now }, true);
      }
      commitAttempted = true; db.exec('COMMIT');
    } catch (error) {
      try { db.exec('ROLLBACK'); } catch { commitAttempted = true; }
      if (commitAttempted) throw new PortalError(503, 'PROJECT_REPORT_WRITE_UNCERTAIN', '举报操作结果待核对，请先查看原记录，不要自动重发。');
      throw error;
    }
    try {
      options.audit('project-reports.' + operation, report.repoId, actor.id, JSON.stringify({ reportId: report.id, version: report.version, status: report.status }));
      await check();
      if (db.prepare('SELECT version FROM project_reports WHERE id=?').get(report.id)?.version !== report.version) throw stale();
    } catch { throw new PortalError(503, 'PROJECT_REPORT_WRITE_UNCERTAIN', '举报操作结果待核对，请先查看原记录，不要自动重发。'); }
    return { report };
  } });
}
