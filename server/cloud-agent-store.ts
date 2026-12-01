import { createCipheriv, createDecipheriv, randomBytes, randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import type { AgentChange, AgentTask } from '../shared/contracts';
import { PortalError } from './domain';

export interface CloudPolicy { revision: number; issues: boolean; reviews: boolean; drafts: boolean }
export interface CloudPull { id: number; number: number; headRepo: number; baseRepo: number; base: string; head: string; baseSha: string; headSha: string }
export interface CloudIssue {
  number: number; issueVersion: string; base: string; baseSha: string; paths: string[];
  actorLogin: string; instruction: string; verify: boolean;
  draftProof?: { issueId: number; issueUpdated: number; titleHash: string; bodyHash: string };
}
type Selection = { repo: number; owner: number; policy: number; binding: string; repository: string } &
  ({ kind: 'review'; pull: CloudPull } | { kind: 'issue'; issue: CloudIssue });
export interface CloudResult {
  summary?: string; changes?: AgentChange[]; digest?: string; verification?: AgentTask['verification'];
  body?: string; reviewId?: number; pullNumber?: number; headSha?: string;
}
type Finished = 'proposal' | 'published' | 'reviewed' | 'no-findings' | 'failed' | 'uncertain';
type State = Finished | 'queued' | 'running' | 'cancelled' | 'publishing' | 'reconciling';
export type CloudJob = Selection & { id: string; created: number; state: State; lease: string | null; result?: CloudResult; reason?: string };
interface Row {
  id: string; repo: number; owner: number; kind: Selection['kind']; policy: number; state: State;
  created: number; lease: string | null; input: string; result: string | null; reason: string | null;
}
const stale = () => new PortalError(409, 'CLOUD_AGENT_CHANGED', '任务、当前权限或仓库策略已变化。');
const enabled = (job: Selection, p: CloudPolicy) => p.revision === job.policy && (job.kind === 'issue' ? p.issues : p.reviews);

export class CloudAgentStore {
  private readonly db: DatabaseSync;
  constructor(path: string, private readonly key: Buffer) {
    if (key.length !== 32) throw new Error('Cloud Agent requires a 32-byte encryption key');
    this.db = new DatabaseSync(path);
    this.db.exec(`PRAGMA journal_mode=WAL; PRAGMA busy_timeout=3000;
      CREATE TABLE IF NOT EXISTS cloud_policy(repo INTEGER PRIMARY KEY, revision INTEGER NOT NULL, repository TEXT NOT NULL, issues INTEGER NOT NULL, reviews INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS cloud_jobs(id TEXT PRIMARY KEY, repo INTEGER NOT NULL, owner INTEGER NOT NULL, kind TEXT NOT NULL,
        policy INTEGER NOT NULL, dedup TEXT NOT NULL, created INTEGER NOT NULL, state TEXT NOT NULL, lease TEXT, until INTEGER,
        input TEXT NOT NULL, result TEXT, reason TEXT, UNIQUE(repo,kind,dedup));
      CREATE INDEX IF NOT EXISTS cloud_jobs_ready ON cloud_jobs(state,until,repo,created);`);
    this.db.exec('BEGIN IMMEDIATE');
    try {
      if (!this.db.prepare('PRAGMA table_info(cloud_policy)').all().some(column => column.name === 'drafts')) {
        this.db.exec('ALTER TABLE cloud_policy ADD COLUMN drafts INTEGER NOT NULL DEFAULT 0');
      }
      this.db.exec('COMMIT');
    } catch (error) { this.db.exec('ROLLBACK'); this.db.close(); throw error; }
  }
  private seal(id: string, purpose: string, value: unknown) {
    const iv = randomBytes(12), cipher = createCipheriv('aes-256-gcm', this.key, iv);
    cipher.setAAD(Buffer.from(id + ':' + purpose));
    const data = Buffer.concat([cipher.update(JSON.stringify(value), 'utf8'), cipher.final()]);
    return Buffer.concat([iv, cipher.getAuthTag(), data]).toString('base64');
  }
  private read<T>(id: string, purpose: string, value: string): T {
    const bytes = Buffer.from(value, 'base64'), d = createDecipheriv('aes-256-gcm', this.key, bytes.subarray(0, 12));
    d.setAAD(Buffer.from(id + ':' + purpose)); d.setAuthTag(bytes.subarray(12, 28));
    return JSON.parse(Buffer.concat([d.update(bytes.subarray(28)), d.final()]).toString('utf8')) as T;
  }
  private project(row: Row): CloudJob {
    const input = this.read<Selection>(row.id, 'selection', row.input);
    if (input.repo !== row.repo || input.owner !== row.owner || input.kind !== row.kind || input.policy !== row.policy) throw stale();
    return { ...input, id: row.id, created: row.created, state: row.state, lease: row.lease,
      result: row.result ? this.read<CloudResult>(row.id, 'result', row.result) : undefined, reason: row.reason ?? undefined };
  }
  policy(repo: number, repository?: string): CloudPolicy {
    const p = this.db.prepare('SELECT revision,repository,issues,reviews,drafts FROM cloud_policy WHERE repo=?').get(repo);
    const bound = repository === undefined || p?.repository === repository;
    return { revision: Number(p?.revision ?? 0), issues: bound && p?.issues === 1, reviews: bound && p?.reviews === 1, drafts: bound && p?.drafts === 1 };
  }
  setPolicy(repo: number, expected: number, next: Omit<CloudPolicy, 'revision' | 'drafts'> & { drafts?: boolean }, repository: string) {
    const drafts = next.issues && next.drafts === true;
    this.db.prepare("INSERT OR IGNORE INTO cloud_policy(repo,revision,repository,issues,reviews) VALUES(?,0,'',0,0)").run(repo);
    const row = this.db.prepare('UPDATE cloud_policy SET revision=revision+1, repository=?, issues=?, reviews=?, drafts=? WHERE repo=? AND revision=? RETURNING revision')
      .get(repository, Number(next.issues), Number(next.reviews), Number(drafts), repo, expected);
    if (!row) throw stale();
    return { ...next, drafts, revision: Number(row.revision) };
  }
  enqueue(input: Selection, dedup: string) {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      if (!enabled(input, this.policy(input.repo, input.repository))) throw stale();
      const same = this.db.prepare('SELECT * FROM cloud_jobs WHERE repo=? AND kind=? AND dedup=?').get(input.repo, input.kind, dedup);
      if (same) { const existing = this.project(same as unknown as Row); this.db.exec('COMMIT'); return existing; }
      const room = this.db.prepare("SELECT (SELECT count(*) FROM cloud_jobs) < 5000 AND (SELECT count(*) FROM cloud_jobs WHERE repo=? AND state IN ('queued','running','publishing','reconciling')) < 20 AS ok").get(input.repo);
      if (room?.ok !== 1) throw new PortalError(429, 'CLOUD_AGENT_CAPACITY', '云端任务队列已满。');
      const id = randomUUID();
      const row = this.db.prepare("INSERT INTO cloud_jobs(id,repo,owner,kind,policy,dedup,created,state,input) VALUES(?,?,?,?,?,?,?,'queued',?) RETURNING *")
        .get(id, input.repo, input.owner, input.kind, input.policy, dedup, Date.now(), this.seal(id, 'selection', input)) as unknown as Row;
      const job = this.project(row); this.db.exec('COMMIT'); return job;
    } catch (error) { this.db.exec('ROLLBACK'); throw error; }
  }
  get(id: string, repo: number) {
    const row = this.db.prepare('SELECT * FROM cloud_jobs WHERE id=? AND repo=?').get(id, repo);
    return row ? this.project(row as unknown as Row) : null;
  }
  list(repo: number, actor: number, admin: boolean) {
    return (this.db.prepare("SELECT * FROM cloud_jobs WHERE repo=? AND ((kind='issue' AND owner=?) OR (kind='review' AND ?)) ORDER BY rowid DESC LIMIT 30")
      .all(repo, actor, Number(admin)) as unknown as Row[]).map(row => this.project(row));
  }
  claim(now: number, duration: number) {
    const row = this.db.prepare(`UPDATE cloud_jobs SET lease=?, until=?,
      state=CASE WHEN state IN ('publishing','reconciling') THEN 'reconciling' ELSE 'running' END WHERE id=(
        SELECT j.id FROM cloud_jobs j WHERE (j.state='queued' OR (j.state IN ('running','publishing','reconciling') AND j.until <= ?))
        AND NOT EXISTS (SELECT 1 FROM cloud_jobs a WHERE a.repo=j.repo AND a.state IN ('running','publishing','reconciling') AND a.until>?)
        ORDER BY CASE j.state WHEN 'queued' THEN 1 ELSE 0 END, j.rowid LIMIT 1) RETURNING *`)
      .get(randomUUID(), now + duration, now, now);
    return row ? this.project(row as unknown as Row) : null;
  }
  active(job: CloudJob, now: number) {
    const row = this.db.prepare("SELECT state FROM cloud_jobs WHERE id=? AND lease=? AND until>? AND state IN ('running','publishing','reconciling')").get(job.id, job.lease, now);
    if (!row || row.state === 'running' && !enabled(job, this.policy(job.repo, job.repository))) throw stale();
  }
  beginPublish(job: CloudJob, result: CloudResult, now: number) {
    if (job.kind === 'issue' && (!job.issue.draftProof || !result.verification?.passed || !result.digest)) throw stale();
    const row = this.db.prepare(`UPDATE cloud_jobs SET state='publishing', result=? WHERE id=? AND kind=? AND state='running' AND lease=? AND until>?
      AND EXISTS (SELECT 1 FROM cloud_policy p WHERE p.repo=cloud_jobs.repo AND p.revision=cloud_jobs.policy AND p.repository=?
        AND ((cloud_jobs.kind='review' AND p.reviews=1) OR (cloud_jobs.kind='issue' AND p.issues=1 AND p.drafts=1)))`)
      .run(this.seal(job.id, 'result', result), job.id, job.kind, job.lease, now, job.repository);
    if (row.changes !== 1) throw stale();
  }
  needsReadback(job: CloudJob) {
    this.db.prepare("UPDATE cloud_jobs SET until=0 WHERE id=? AND lease=? AND state='publishing'").run(job.id, job.lease);
  }
  finish(job: CloudJob, state: Finished, now: number, result?: CloudResult, reason?: string) {
    this.db.prepare(`UPDATE cloud_jobs SET state=?, result=coalesce(?,result), reason=?, lease=NULL, until=NULL WHERE id=? AND lease=? AND until>?
      AND (state='running' OR (state IN ('publishing','reconciling') AND ? IN ('published','reviewed','uncertain')))`)
      .run(state, result ? this.seal(job.id, 'result', result) : null, reason ?? null, job.id, job.lease, now, state);
  }
  cancel(id: string, repo: number, owner: number) {
    return this.db.prepare("UPDATE cloud_jobs SET state='cancelled', lease=NULL, until=NULL WHERE id=? AND repo=? AND owner=? AND state IN ('queued','running')")
      .run(id, repo, owner).changes === 1;
  }
  close() { this.db.close(); }
}
