import { DatabaseSync } from 'node:sqlite';
import type { AuditEvent, SecurityJob, SecurityReport } from '../shared/contracts';
import { PortalError } from './domain';

type Row = Record<string, any>;
export class SecurityStore {
  private db: DatabaseSync;
  constructor(path = ':memory:') {
    this.db = new DatabaseSync(path);
    this.db.exec(`PRAGMA journal_mode=WAL; PRAGMA busy_timeout=3000;
      CREATE TABLE IF NOT EXISTS security_jobs(id INTEGER PRIMARY KEY,repo INTEGER NOT NULL,sha TEXT NOT NULL,source TEXT NOT NULL,state TEXT NOT NULL,attempts INTEGER NOT NULL DEFAULT 0,due INTEGER NOT NULL,created TEXT NOT NULL,finished TEXT,error TEXT,report TEXT);
      CREATE UNIQUE INDEX IF NOT EXISTS security_active ON security_jobs(repo,sha) WHERE state IN ('queued','running','retry');
      CREATE INDEX IF NOT EXISTS security_jobs_repo ON security_jobs(repo);
      CREATE TABLE IF NOT EXISTS security_deliveries(repo INTEGER NOT NULL,delivery TEXT NOT NULL,digest TEXT NOT NULL,job INTEGER,PRIMARY KEY(repo,delivery));
      CREATE INDEX IF NOT EXISTS security_deliveries_digest ON security_deliveries(repo,digest);
      CREATE TABLE IF NOT EXISTS security_audit(id INTEGER PRIMARY KEY,repo INTEGER NOT NULL,event TEXT NOT NULL,actor TEXT NOT NULL,sha TEXT NOT NULL,job INTEGER,created TEXT NOT NULL,detail TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS security_audit_repo ON security_audit(repo);`);
    // No browser OAuth credentials are persisted; interrupted manual scans must be requested again.
    const interrupted = this.db.prepare("SELECT * FROM security_jobs WHERE state IN ('queued','running','retry') AND (source='manual' OR attempts>=3 OR state='running')").all() as Row[];
    this.db.exec("UPDATE security_jobs SET state='failed',error='服务重启中断了手动扫描或已用尽重试，请重新扫描。',finished=datetime('now') WHERE state IN ('queued','running','retry') AND (source='manual' OR attempts>=3); UPDATE security_jobs SET state='retry',due=0 WHERE source='webhook' AND state='running' AND attempts<3;");
    for (const row of interrupted) this.audit(row.repo, 'scan.recovered', 'scanner', row.sha, row.id, row.source === 'webhook' && row.attempts < 3 ? '重启后重新排队。' : '重启后终止，请人工重新扫描。');
  }
  private job(row: Row): SecurityJob {
    return { id: row.id, repoId: row.repo, commitSha: row.sha, state: row.state, attempts: row.attempts, createdAt: row.created, ...(row.finished ? { finishedAt: row.finished } : {}), ...(row.error ? { error: row.error } : {}), ...(row.report ? { report: JSON.parse(row.report) } : {}) };
  }
  audit(repo: number, event: string, actor: string, sha = '', job: number | null = null, detail = '') {
    this.db.prepare('INSERT INTO security_audit(repo,event,actor,sha,job,created,detail) VALUES(?,?,?,?,?,?,?)').run(repo, event, actor, sha, job, new Date().toISOString(), detail);
  }
  events(repo: number, page = 1): { items: AuditEvent[]; hasMore: boolean } {
    const rows = this.db.prepare('SELECT * FROM security_audit WHERE repo=? ORDER BY id DESC LIMIT 21 OFFSET ?').all(repo, (page - 1) * 20) as Row[];
    return { items: rows.slice(0, 20).map(row => ({ id: row.id, event: row.event, actor: row.actor, commitSha: row.sha, jobId: row.job, createdAt: row.created, detail: row.detail })), hasMore: rows.length > 20 };
  }
  jobs(repo: number): SecurityJob[] { return (this.db.prepare('SELECT * FROM security_jobs WHERE repo=? ORDER BY id DESC LIMIT 20').all(repo) as Row[]).map(row => this.job(row)); }
  get(id: number): SecurityJob | undefined { const row = this.db.prepare('SELECT * FROM security_jobs WHERE id=?').get(id) as Row | undefined; return row && this.job(row); }
  enqueue(repo: number, sha: string, source: 'manual' | 'webhook', actor: string, delivery?: { id: string; digest: string; event?: string }): { job: SecurityJob; duplicate: boolean } {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      if (delivery) {
        const previous = this.db.prepare('SELECT * FROM security_deliveries WHERE repo=? AND delivery=?').get(repo, delivery.id) as Row | undefined;
        if (previous) {
          if (previous.digest !== delivery.digest) throw new PortalError(409, 'DELIVERY_CONFLICT', '同一投递编号的内容发生变化。');
          const job = this.get(previous.job)!; this.db.exec('COMMIT'); return { job, duplicate: true };
        }
        // The signature binds the body, not the transport delivery ID.
        const identical = this.db.prepare('SELECT job FROM security_deliveries WHERE repo=? AND digest=? ORDER BY rowid LIMIT 1').get(repo, delivery.digest) as Row | undefined;
        if (identical) {
          const job = this.get(identical.job)!; this.db.exec('COMMIT'); return { job, duplicate: true };
        }
      }
      let row = this.db.prepare("SELECT * FROM security_jobs WHERE repo=? AND sha=? AND state IN ('queued','running','retry')").get(repo, sha) as Row | undefined;
      if (!row) {
        const count = this.db.prepare("SELECT COUNT(*) AS count FROM security_jobs WHERE state IN ('queued','running','retry')").get() as Row;
        if (count.count >= 100) throw new PortalError(503, 'SCAN_QUEUE_FULL', '扫描队列已满，请稍后重试。');
        const result = this.db.prepare("INSERT INTO security_jobs(repo,sha,source,state,due,created) VALUES(?,?,?,'queued',?,?)").run(repo, sha, source, Date.now(), new Date().toISOString());
        row = this.db.prepare('SELECT * FROM security_jobs WHERE id=?').get(Number(result.lastInsertRowid)) as Row;
        this.audit(repo, 'scan.queued', actor, sha, row.id, source);
      }
      if (delivery) {
        this.db.prepare('INSERT INTO security_deliveries(repo,delivery,digest,job) VALUES(?,?,?,?)').run(repo, delivery.id, delivery.digest, row.id);
        this.audit(repo, 'webhook.accepted', actor, sha, row.id, `${delivery.event ? delivery.event + ':' : ''}${delivery.id}`);
      }
      this.db.exec('COMMIT'); return { job: this.job(row), duplicate: false };
    } catch (error) { this.db.exec('ROLLBACK'); throw error; }
  }
  claim(id?: number, now = Date.now()): SecurityJob | undefined {
    const row = this.db.prepare(`SELECT * FROM security_jobs WHERE state IN ('queued','retry') AND attempts<3 AND due<=? AND ${id === undefined ? "source='webhook'" : 'id=?'} ORDER BY id LIMIT 1`).get(...(id === undefined ? [now] : [now, id])) as Row | undefined;
    if (!row) return;
    const result = this.db.prepare("UPDATE security_jobs SET state='running',attempts=attempts+1 WHERE id=? AND state IN ('queued','retry')").run(row.id);
    return result.changes ? this.get(row.id) : undefined;
  }
  saveReport(id: number, report: SecurityReport) { this.db.prepare('UPDATE security_jobs SET report=? WHERE id=?').run(JSON.stringify(report), id); }
  finish(job: SecurityJob) {
    this.db.prepare("UPDATE security_jobs SET state='done',finished=?,error=NULL WHERE id=?").run(new Date().toISOString(), job.id);
    this.audit(job.repoId, 'scan.completed', 'scanner', job.commitSha, job.id);
  }
  fail(job: SecurityJob, retry: boolean) {
    const again = retry && job.attempts < 3;
    const message = again ? '扫描或状态发布暂时失败，将退避重试。' : '扫描或状态发布失败，请检查机器账号、代码服务和配置后重新扫描。';
    this.db.prepare('UPDATE security_jobs SET state=?,error=?,due=?,finished=? WHERE id=?').run(again ? 'retry' : 'failed', message, Date.now() + 1000 * 2 ** job.attempts, again ? null : new Date().toISOString(), job.id);
    this.audit(job.repoId, again ? 'scan.retry' : 'scan.failed', 'scanner', job.commitSha, job.id, message);
  }
  close() { this.db.close(); }
}
