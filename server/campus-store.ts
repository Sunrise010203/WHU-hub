import { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';
import type { CampusClaim, CampusReview, CampusSubmissionDetail, CampusTask, CourseLibrary, PagesRun, PagesSource, StaticDeployment } from '../shared/campus';
import type { User } from '../shared/contracts';
import { PortalError } from './domain';

export class CampusStore {
  private db: DatabaseSync;
  constructor(path = ':memory:') {
    this.db = new DatabaseSync(path);
    this.db.exec(`PRAGMA busy_timeout=3000; PRAGMA journal_mode=WAL;
      CREATE TABLE IF NOT EXISTS campus_tasks(id TEXT PRIMARY KEY,teacher INTEGER NOT NULL,kind TEXT NOT NULL,data TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS campus_workbench_bindings(task TEXT NOT NULL,student INTEGER NOT NULL,repo INTEGER NOT NULL,PRIMARY KEY(task,student));
      CREATE TABLE IF NOT EXISTS campus_course_history(task TEXT NOT NULL, revision TEXT NOT NULL,data TEXT NOT NULL,PRIMARY KEY(task,revision));
      CREATE TABLE IF NOT EXISTS campus_claims(task TEXT NOT NULL,student INTEGER NOT NULL,data TEXT NOT NULL,PRIMARY KEY(task,student));
      CREATE TABLE IF NOT EXISTS campus_submissions(id TEXT PRIMARY KEY,task TEXT NOT NULL,student INTEGER NOT NULL,request TEXT NOT NULL,digest TEXT NOT NULL,data TEXT NOT NULL,UNIQUE(student,request));
      CREATE INDEX IF NOT EXISTS campus_submissions_task ON campus_submissions(task,student);
      CREATE INDEX IF NOT EXISTS campus_submissions_recent ON campus_submissions(task);
      CREATE TABLE IF NOT EXISTS campus_reviews(id TEXT PRIMARY KEY,submission TEXT NOT NULL,data TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS campus_reviews_submission ON campus_reviews(submission);
      CREATE TABLE IF NOT EXISTS static_sites(repo INTEGER PRIMARY KEY,active TEXT);
      CREATE TABLE IF NOT EXISTS static_deployments(id TEXT PRIMARY KEY,repo INTEGER NOT NULL,data TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS static_deployments_repo ON static_deployments(repo);
      CREATE TABLE IF NOT EXISTS static_files(deployment TEXT NOT NULL,path TEXT NOT NULL,mime TEXT NOT NULL,bytes BLOB NOT NULL,PRIMARY KEY(deployment,path));
      CREATE TABLE IF NOT EXISTS pages_sources(repo INTEGER PRIMARY KEY,data TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS pages_runs(id TEXT PRIMARY KEY,repo INTEGER NOT NULL,data TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS pages_agent_projects(actor INTEGER NOT NULL,name TEXT NOT NULL,repo INTEGER NOT NULL,PRIMARY KEY(actor,name));
      CREATE INDEX IF NOT EXISTS pages_runs_repo ON pages_runs(repo);`);
  }
  agentProject(actor: number, name: string) {
    const row = this.db.prepare('SELECT repo FROM pages_agent_projects WHERE actor=? AND name=?').get(actor, name);
    return row ? Number(row.repo) : undefined;
  }
  rememberAgentProject(actor: number, name: string, repo: number) {
    this.db.prepare('INSERT INTO pages_agent_projects VALUES(?,?,?)').run(actor, name, repo);
  }
  task(id: string): CampusTask | undefined {
    const row = this.db.prepare('SELECT data FROM campus_tasks WHERE id=?').get(id);
    return row ? JSON.parse(String(row.data)) : undefined;
  }
  createTask(task: CampusTask) { this.db.prepare('INSERT INTO campus_tasks VALUES(?,?,?,?)').run(task.id, task.teacher.id, task.kind, JSON.stringify(task)); }
  bindWorkbench(task: string, student: number, repo: number) {
    this.db.prepare('INSERT INTO campus_workbench_bindings VALUES(?,?,?) ON CONFLICT(task,student) DO UPDATE SET repo=excluded.repo').run(task, student, repo);
  }
  workbenchBinding(task: string, student: number) {
    return this.db.prepare('SELECT repo FROM campus_workbench_bindings WHERE task=? AND student=?').get(task, student)?.repo;
  }
  courseLibrary(task: string): CourseLibrary {
    const row = this.db.prepare('SELECT data FROM campus_course_history WHERE task=? ORDER BY rowid DESC LIMIT 1').get(task);
    return row ? JSON.parse(String(row.data)) : { revision: '', version: null, label: '', assistants: [], tips: [] };
  }
  saveCourseLibrary(task: string, value: CourseLibrary, expected: string) {
    const result = this.db.prepare("INSERT INTO campus_course_history SELECT ?,?,? WHERE COALESCE((SELECT revision FROM campus_course_history WHERE task=? ORDER BY rowid DESC LIMIT 1),'')=?")
      .run(task, value.revision, JSON.stringify(value), task, expected);
    if (!result.changes) throw new PortalError(409, 'COURSE_VERSION_CHANGED', '踩坑库已经变化，请刷新后重新核对。');
  }
  closeTask(task: CampusTask, closed: boolean) {
    const next = { ...task, closed };
    this.db.prepare('UPDATE campus_tasks SET data=? WHERE id=?').run(JSON.stringify(next), task.id); return next;
  }
  editTaskCriteria(task: CampusTask, criteria: string) {
    const next = { ...task, criteria };
    const updated = this.db.prepare('UPDATE campus_tasks SET data=? WHERE id=? AND data=?').run(JSON.stringify(next), task.id, JSON.stringify(task));
    if (!updated.changes) throw new PortalError(409, 'TASK_CHANGED', '作业已变化，请刷新后重新核对。');
    return next;
  }
  tasks(user: User, kind: string, page: number, teacher: boolean) {
    const rows = this.db.prepare(`SELECT data FROM campus_tasks WHERE kind=? AND
      (teacher=? AND ? OR kind='challenge' OR EXISTS(SELECT 1 FROM json_each(data,'$.students') WHERE value=?)) ORDER BY rowid DESC LIMIT 21 OFFSET ?`).all(kind, user.id, Number(teacher), user.login.toLowerCase(), (page - 1) * 20);
    return { items: rows.slice(0, 20).map(row => JSON.parse(String(row.data)) as CampusTask), page, hasMore: rows.length > 20 };
  }
  claimed(task: string, student: number) { return !!this.db.prepare('SELECT 1 FROM campus_claims WHERE task=? AND student=?').get(task, student); }
  claim(task: string, student: User) {
    const value: CampusClaim = { student, createdAt: new Date().toISOString() };
    this.db.prepare('INSERT OR IGNORE INTO campus_claims VALUES(?,?,?)').run(task, student.id, JSON.stringify(value));
  }
  claims(task: string, page: number) {
    const rows = this.db.prepare('SELECT data FROM campus_claims WHERE task=? ORDER BY rowid LIMIT 21 OFFSET ?').all(task, (page - 1) * 20);
    return { items: rows.slice(0, 20).map(row => JSON.parse(String(row.data)) as CampusClaim), page, hasMore: rows.length > 20 };
  }
  replay(student: number, request: string, digest: string): CampusSubmissionDetail | undefined {
    const row = this.db.prepare('SELECT id,digest FROM campus_submissions WHERE student=? AND request=?').get(student, request);
    if (!row) return;
    if (row.digest !== digest) throw new PortalError(409, 'SUBMISSION_REPLAY_CONFLICT', '同一次提交的内容发生变化，请刷新并重新确认。');
    return this.submission(String(row.id));
  }
  submit(value: CampusSubmissionDetail, request: string, digest: string) {
    const replay = this.replay(value.student.id, request, digest); if (replay) return replay;
    this.db.prepare('INSERT INTO campus_submissions VALUES(?,?,?,?,?,?)').run(value.id, value.taskId, value.student.id, request, digest, JSON.stringify(value));
    return value;
  }
  submission(id: string): CampusSubmissionDetail | undefined {
    const row = this.db.prepare('SELECT data FROM campus_submissions WHERE id=?').get(id);
    if (!row) return;
    const value: CampusSubmissionDetail = JSON.parse(String(row.data));
    value.reviews = this.db.prepare('SELECT data FROM campus_reviews WHERE submission=? ORDER BY rowid').all(id).map(row => JSON.parse(String(row.data)));
    return value;
  }
  submissions(task: string, student: number | null, page: number) {
    const rows = student === null
      ? this.db.prepare('SELECT id,data FROM campus_submissions WHERE task=? ORDER BY rowid DESC LIMIT 21 OFFSET ?').all(task, (page - 1) * 20)
      : this.db.prepare('SELECT id,data FROM campus_submissions WHERE task=? AND student=? ORDER BY rowid DESC LIMIT 21 OFFSET ?').all(task, student, (page - 1) * 20);
    const selected = rows.slice(0, 20), reviews = new Map<string, CampusReview[]>();
    if (selected.length) {
      const ids = selected.map(row => String(row.id));
      for (const row of this.db.prepare(`SELECT submission,data FROM campus_reviews WHERE submission IN (${ids.map(() => '?').join(',')}) ORDER BY submission,rowid`).iterate(...ids)) {
        const id = String(row.submission), values = reviews.get(id) || [];
        values.push(JSON.parse(String(row.data))); reviews.set(id, values);
      }
    }
    return { items: selected.map(row => {
      const { files: _, ...summary } = JSON.parse(String(row.data)) as CampusSubmissionDetail;
      return { ...summary, reviews: reviews.get(String(row.id)) || [] };
    }), page, hasMore: rows.length > 20 };
  }
  review(submission: string, value: CampusReview) { this.db.prepare('INSERT INTO campus_reviews VALUES(?,?,?)').run(value.id, submission, JSON.stringify(value)); }
  active(repo: number): string | null { return (this.db.prepare('SELECT active FROM static_sites WHERE repo=?').get(repo)?.active as string) || null; }
  deployments(repo: number): StaticDeployment[] {
    return this.db.prepare('SELECT data FROM static_deployments WHERE repo=? ORDER BY rowid DESC').all(repo).map(row => JSON.parse(String(row.data)));
  }
  source(repo: number): PagesSource | null {
    const row = this.db.prepare('SELECT data FROM pages_sources WHERE repo=?').get(repo);
    return row ? JSON.parse(String(row.data)) : null;
  }
  sources(): PagesSource[] { return this.db.prepare('SELECT data FROM pages_sources').all().map(row => JSON.parse(String(row.data))); }
  saveSource(value: PagesSource, expected: string | null) {
    const result = expected === null
      ? this.db.prepare('INSERT INTO pages_sources VALUES(?,?) ON CONFLICT(repo) DO NOTHING').run(value.repositoryId, JSON.stringify(value))
      : this.db.prepare("UPDATE pages_sources SET data=? WHERE repo=? AND json_extract(data,'$.revision')=?").run(JSON.stringify(value), value.repositoryId, expected);
    if (!result.changes) throw new PortalError(409, 'SOURCE_CHANGED', '发布源已变化，请刷新后重新确认。');
  }
  pauseSource(repo: number) {
    const source = this.source(repo);
    if (source) this.saveSource({ ...source, enabled: false, retry: undefined, revision: randomUUID(), updatedAt: new Date().toISOString() }, source.revision);
  }
  checked(source: PagesSource, sha: string | null, retry: PagesSource['retry']) {
    const current = this.source(source.repositoryId);
    if (current?.revision !== source.revision) return false;
    this.saveSource({ ...current, checkedAt: new Date().toISOString(), lastCommitSha: sha, retry }, source.revision);
    return true;
  }
  runs(repo: number): PagesRun[] { return this.db.prepare('SELECT data FROM pages_runs WHERE repo=? ORDER BY rowid DESC').all(repo).map(row => JSON.parse(String(row.data))); }
  saveRun(run: PagesRun) {
    this.db.prepare('INSERT INTO pages_runs VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data').run(run.id, run.repositoryId, JSON.stringify(run));
    this.db.prepare('DELETE FROM pages_runs WHERE repo=? AND id NOT IN(SELECT id FROM pages_runs WHERE repo=? ORDER BY rowid DESC LIMIT 20)').run(run.repositoryId, run.repositoryId);
  }
  publish(value: StaticDeployment, files: Array<{ path: string; mime: string; bytes: Buffer }>, expected: string | null, guard?: { mode: 'branch'; revision: string } | { mode: 'fixed'; revision: string | null; first?: boolean }) {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      if (this.active(value.repositoryId) !== expected) throw new PortalError(409, 'SITE_CHANGED', '站点状态已变化，请刷新后重新确认。');
      if (guard) {
        const source = this.source(value.repositoryId);
        if ((source?.revision ?? null) !== guard.revision || guard.mode === 'branch' && !source?.enabled) throw new PortalError(409, 'SOURCE_CHANGED', '发布源已变化，请刷新后重新确认。');
        if (guard.mode === 'fixed' && guard.first && this.deployments(value.repositoryId).length) throw new PortalError(409, 'SITE_CHANGED', '项目已有发布记录，请改用已有项目发布。');
      }
      this.db.prepare('INSERT INTO static_deployments VALUES(?,?,?)').run(value.id, value.repositoryId, JSON.stringify(value));
      const insert = this.db.prepare('INSERT INTO static_files VALUES(?,?,?,?)');
      for (const file of files) insert.run(value.id, file.path, file.mime, file.bytes);
      this.db.prepare('INSERT INTO static_sites VALUES(?,?) ON CONFLICT(repo) DO UPDATE SET active=excluded.active').run(value.repositoryId, value.id);
      for (const old of this.deployments(value.repositoryId).slice(5)) {
        this.db.prepare('DELETE FROM static_files WHERE deployment=?').run(old.id);
        this.db.prepare('DELETE FROM static_deployments WHERE id=?').run(old.id);
      }
      if (guard?.mode === 'fixed') this.pauseSource(value.repositoryId);
      this.db.exec('COMMIT');
    } catch (error) { this.db.exec('ROLLBACK'); throw error; }
  }
  activate(repo: number, id: string | null, expected: string | null) {
    if (this.active(repo) !== expected) throw new PortalError(409, 'SITE_CHANGED', '站点状态已变化，请刷新后重新确认。');
    if (id && !this.deployments(repo).some(item => item.id === id)) throw new PortalError(404, 'NOT_FOUND', '发布版本不存在。');
    this.db.prepare('INSERT INTO static_sites VALUES(?,?) ON CONFLICT(repo) DO UPDATE SET active=excluded.active').run(repo, id);
  }
  siteFile(repo: number, path: string): { bytes: Buffer; mime: string } | undefined {
    const id = this.active(repo); if (!id) return;
    const row = this.db.prepare('SELECT bytes,mime FROM static_files WHERE deployment=? AND path=?').get(id, path);
    return row ? { bytes: Buffer.from(row.bytes as Uint8Array), mime: String(row.mime) } : undefined;
  }
  close() { this.db.close(); }
}
