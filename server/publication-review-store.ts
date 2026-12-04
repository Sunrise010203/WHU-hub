import { DatabaseSync } from 'node:sqlite';
import { publicationStages, type PublicationActor, type PublicationEvent, type PublicationReview, type PublicationStatus } from '../shared/publication-review';
import { PortalError } from './domain';

export const publicationChanged = () => new PortalError(409, 'PUBLICATION_CHANGED', '发布状态或候选版本已变化，请刷新后核对。');
type Candidate = Omit<PublicationReview, 'id' | 'status'>;
export interface Suspension { repoId: number; private: boolean; archived: boolean; state: 'suspending' | 'suspended' | 'restoring' }
export interface PublicationDiscovery {
  discoveryCandidates(): number[];
  discoveryPublication(repoId: number): { repoId: number; commit: string; approvedAt: string | null; downloads: number } | undefined;
  hasPublishedSnapshot(repoId: number, commit: string): boolean;
  recordZipDownload(repoId: number): void;
}

export class PublicationReviewStore implements PublicationDiscovery {
  private db: DatabaseSync;
  constructor(file: string) {
    this.db = new DatabaseSync(file);
    this.db.exec(`
      PRAGMA busy_timeout = 5000;
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS publish_reviews (
        id INTEGER PRIMARY KEY, repo INTEGER NOT NULL, status TEXT NOT NULL, candidate TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS publish_review_repo ON publish_reviews(repo, id DESC);
      CREATE INDEX IF NOT EXISTS publish_pending_source ON publish_reviews(json_extract(candidate, '$.source.repoId'))
        WHERE status IN ('pending','approved','publishing');
      CREATE TABLE IF NOT EXISTS publish_review_events (
        id INTEGER PRIMARY KEY, repo INTEGER NOT NULL, event TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS publish_event_repo ON publish_review_events(repo, id);
      CREATE TABLE IF NOT EXISTS publish_suspensions (repo INTEGER PRIMARY KEY, data TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS repository_zip_downloads (repo INTEGER PRIMARY KEY, total INTEGER NOT NULL CHECK (total >= 0));
      CREATE TABLE IF NOT EXISTS publish_account_suspensions (user INTEGER PRIMARY KEY, state TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS publish_original_authors (repo INTEGER PRIMARY KEY, user INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS publish_admin_events (
        id INTEGER PRIMARY KEY, event TEXT NOT NULL, target INTEGER NOT NULL, actor TEXT NOT NULL,
        at TEXT NOT NULL, reason TEXT NOT NULL
      );
    `);
  }
  close() { this.db.close(); }
  transaction<T>(work: () => T): T {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const result = work();
      this.db.exec('COMMIT');
      return result;
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }
  private review = (row: Record<string, unknown>): PublicationReview => ({
    ...(JSON.parse(String(row.candidate)) as Candidate), id: Number(row.id), status: row.status as PublicationStatus,
  });
  history(repo: number) {
    return {
      reviews: this.db.prepare('SELECT * FROM publish_reviews WHERE repo=? ORDER BY id DESC').all(repo).map(this.review),
      events: this.db.prepare('SELECT event FROM publish_review_events WHERE repo=? ORDER BY id').all(repo).map(row => JSON.parse(String(row.event)) as PublicationEvent),
    };
  }
  latest(repo: number) {
    const row = this.db.prepare('SELECT * FROM publish_reviews WHERE repo=? ORDER BY id DESC LIMIT 1').get(repo);
    return row && this.review(row);
  }
  published(repo: number) {
    const row = this.db.prepare("SELECT * FROM publish_reviews WHERE repo=? AND status='published' ORDER BY id DESC LIMIT 1").get(repo);
    return row && this.review(row);
  }
  discoveryCandidates() {
    return this.db.prepare("SELECT DISTINCT repo FROM publish_reviews WHERE status='published' AND repo NOT IN (SELECT repo FROM publish_suspensions) ORDER BY repo")
      .all().map(row => Number(row.repo));
  }
  discoveryPublication(repoId: number) {
    const review = this.published(repoId);
    if (!review || this.suspension(repoId)) return undefined;
    const approval = this.db.prepare(`SELECT json_extract(event, '$.at') AS at FROM publish_review_events
      WHERE repo=? AND json_extract(event, '$.reviewId')=? AND json_extract(event, '$.status')='approved'
      ORDER BY id DESC LIMIT 1`).get(repoId, review.id)?.at;
    const total = this.db.prepare('SELECT total FROM repository_zip_downloads WHERE repo=?').get(repoId)?.total;
    return { repoId, commit: review.commit, approvedAt: typeof approval === 'string' && Number.isFinite(Date.parse(approval)) ? approval : null, downloads: Number(total ?? 0) };
  }
  hasPublishedSnapshot(repoId: number, commit: string) {
    return !this.suspension(repoId) && !!this.db.prepare(
      "SELECT 1 FROM publish_reviews WHERE repo=? AND status='published' AND json_extract(candidate, '$.commit')=? LIMIT 1",
    ).get(repoId, commit);
  }
  recordZipDownload(repoId: number) {
    this.db.prepare(`INSERT INTO repository_zip_downloads(repo,total) VALUES(?,1)
      ON CONFLICT(repo) DO UPDATE SET total=total+1`).run(repoId);
  }
  originalAuthor(repo: number): number | undefined {
    const row = this.db.prepare(`SELECT * FROM publish_reviews WHERE repo=? AND status='published'
      AND json_type(candidate, '$.source') IS NULL ORDER BY id LIMIT 1`).get(repo);
    if (row) return this.review(row).applicant.id;
    const confirmed = this.db.prepare('SELECT user FROM publish_original_authors WHERE repo=?').get(repo);
    return confirmed ? Number(confirmed.user) : undefined;
  }
  confirmOriginalAuthor(repo: number, user: number, by: PublicationActor, reason: string) {
    return this.transaction(() => {
      if (!this.published(repo) || this.originalAuthor(repo) || this.latest(repo)?.status === 'publishing') throw publicationChanged();
      this.db.prepare('INSERT INTO publish_original_authors(repo,user) VALUES(?,?)').run(repo, user);
      this.audit('publication.original-author.confirm', repo, by, JSON.stringify({ user, reason }));
    });
  }
  migrateOpenReviews() {
    this.transaction(() => {
      if (this.db.prepare(`SELECT 1 FROM publish_reviews WHERE status='publishing'
        AND json_type(candidate, '$.workflow') IS NULL LIMIT 1`).get()) {
        throw Error('Complete interrupted legacy publications before enabling multistage review');
      }
      const legacy = this.db.prepare(`SELECT * FROM publish_reviews WHERE status IN ('pending','approved')
        AND json_type(candidate, '$.workflow') IS NULL`).all().map(this.review);
      for (const review of legacy) {
        const { id, status: _status, ...candidate } = review;
        candidate.workflow = { stage: 'youth_league', ...(review.source && {
          originalAuthorId: this.originalAuthor(review.repoId), targetOwnerId: review.applicant.id,
        }) };
        this.db.prepare("UPDATE publish_reviews SET status='pending',candidate=? WHERE id=?").run(JSON.stringify(candidate), id);
        this.event(review.repoId, id, 'pending', review.applicant, '', { stage: 'youth_league' });
      }
    });
  }
  hasMultistageReviews() {
    return !!this.db.prepare("SELECT 1 FROM publish_reviews WHERE json_type(candidate, '$.workflow')='object' LIMIT 1").get();
  }
  hasOriginalReview(user: number) {
    return !!this.db.prepare(`SELECT 1 FROM publish_reviews WHERE status='pending'
      AND json_type(candidate,'$.workflow')='object'
      AND COALESCE(json_extract(candidate,'$.workflow.originalAuthorId'),
        (SELECT user FROM publish_original_authors WHERE repo=publish_reviews.repo))=? LIMIT 1`).get(user);
  }
  pendingSource(repo: number) {
    const row = this.db.prepare(`SELECT * FROM publish_reviews WHERE status IN ('pending','approved','publishing')
      AND json_extract(candidate, '$.source.repoId')=? LIMIT 1`).get(repo);
    return row && this.review(row);
  }
  restrictedSource(repo: number) {
    const active = this.pendingSource(repo);
    if (active) return active;
    const row = this.db.prepare(`SELECT * FROM publish_reviews WHERE json_extract(candidate,'$.source.repoId')=?
      ORDER BY id DESC LIMIT 1`).get(repo);
    if (!row) return;
    const latest = this.review(row);
    return latest.status === 'rejected' && latest.workflow ? latest : undefined;
  }
  nativeRules() {
    const rows = this.db.prepare(`SELECT r.* FROM publish_reviews r
      JOIN (SELECT repo, MAX(id) id FROM publish_reviews GROUP BY repo) latest ON latest.id=r.id`).all();
    const rules: Record<string, { ownerId: number; state: 'pending' | 'revision' | 'published' | 'suspended' }> = {};
    for (const row of rows) {
      const review = this.review(row);
      if (review.status !== 'rejected' || review.source || review.workflow) {
        const state = review.status === 'published' || review.source ? 'published' : review.status === 'rejected' ? 'revision' : 'pending';
        rules[review.repoId] = { ownerId: review.workflow?.targetOwnerId ?? review.applicant.id, state };
      }
    }
    const sources = this.db.prepare(`SELECT r.* FROM publish_reviews r JOIN (
      SELECT MAX(id) id FROM publish_reviews WHERE json_type(candidate, '$.source')='object'
      GROUP BY json_extract(candidate,'$.source.repoId')) recent ON recent.id=r.id`).all();
    for (const row of sources) {
      const review = this.review(row), id = review.source!.repoId;
      if (review.status !== 'published' && (review.status !== 'rejected' || review.workflow) && !rules[id]) {
        rules[id] = { ownerId: review.applicant.id, state: review.status === 'rejected' ? 'revision' : 'pending' };
      }
    }
    for (const row of this.db.prepare('SELECT repo FROM publish_suspensions').all()) {
      const repoId = String(row.repo);
      rules[repoId] = { ownerId: rules[repoId]?.ownerId ?? 0, state: 'suspended' };
    }
    return rules;
  }
  queue(before: number) {
    return this.db.prepare(`SELECT * FROM publish_reviews WHERE id < ? AND status IN ('pending','approved','publishing')
      ORDER BY id DESC LIMIT 30`).all(before).map(this.review);
  }
  private event(repo: number, reviewId: number, status: PublicationStatus, actor: PublicationActor, comment: string,
    workflow: Pick<PublicationEvent, 'stage' | 'decision'> = {}) {
    const event: PublicationEvent = { reviewId, status, actor, at: new Date().toISOString(), comment, ...workflow };
    this.db.prepare('INSERT INTO publish_review_events(repo,event) VALUES(?,?)').run(repo, JSON.stringify(event));
  }
  submit(candidate: Candidate) {
    return this.transaction(() => {
      const latest = this.latest(candidate.repoId);
      if (this.suspension(candidate.repoId) || latest && latest.status !== 'rejected' && !(candidate.source && latest.status === 'published')) throw publicationChanged();
      if (candidate.source) {
        const sourceId = candidate.source.repoId;
        const ownLatest = this.latest(sourceId);
        if (sourceId === candidate.repoId || this.published(candidate.repoId)?.commit !== candidate.source.baseCommit ||
            ownLatest && ownLatest.status !== 'rejected' || this.pendingSource(sourceId) || this.suspension(sourceId)) throw publicationChanged();
      }
      const id = Number(this.db.prepare('INSERT INTO publish_reviews(repo,status,candidate) VALUES(?,?,?)')
        .run(candidate.repoId, 'pending', JSON.stringify(candidate)).lastInsertRowid);
      this.event(candidate.repoId, id, 'pending', candidate.applicant, '');
      return { ...candidate, id, status: 'pending' as const };
    });
  }
  decideStage(review: PublicationReview, decision: 'approved' | 'rejected', by: PublicationActor, comment: string): PublicationReview {
    return this.transaction(() => {
      const current = this.latest(review.repoId), workflow = current?.workflow;
      if (!current || !workflow || !review.workflow || current.id !== review.id || current.commit !== review.commit ||
          current.status !== 'pending' || workflow.stage !== review.workflow.stage || this.suspension(review.repoId)) throw publicationChanged();
      const stages = publicationStages(!!current.source);
      const index = stages.indexOf(workflow.stage);
      if (index < 0) throw publicationChanged();
      const next = decision === 'approved' ? stages[index + 1] : undefined;
      const status = next ? 'pending' : decision;
      const { id, status: _status, ...candidate } = current;
      candidate.workflow = { ...workflow, stage: next ?? workflow.stage };
      this.db.prepare('UPDATE publish_reviews SET status=?,candidate=? WHERE id=?').run(status, JSON.stringify(candidate), id);
      this.event(review.repoId, id, status, by, comment, { stage: workflow.stage, decision });
      return { ...candidate, id, status };
    });
  }
  transition(review: PublicationReview, status: PublicationStatus, actor: PublicationActor, comment = '') {
    return this.transaction(() => {
      if (this.latest(review.repoId)?.id !== review.id || this.suspension(review.repoId)) throw publicationChanged();
      const result = this.db.prepare('UPDATE publish_reviews SET status=? WHERE id=? AND status=?').run(status, review.id, review.status);
      if (result.changes !== 1) throw publicationChanged();
      this.event(review.repoId, review.id, status, actor, comment);
      return { ...review, status };
    });
  }
  suspension(repoId: number): Suspension | undefined {
    const row = this.db.prepare('SELECT data FROM publish_suspensions WHERE repo=?').get(repoId);
    return row && JSON.parse(String(row.data)) as Suspension;
  }
  saveSuspension(repoId: number, value: Suspension | null) {
    if (!value) this.db.prepare('DELETE FROM publish_suspensions WHERE repo=?').run(repoId);
    else this.db.prepare('INSERT OR REPLACE INTO publish_suspensions(repo,data) VALUES(?,?)').run(repoId, JSON.stringify(value));
  }
  accountSuspended(id: number) {
    return !!this.db.prepare('SELECT user FROM publish_account_suspensions WHERE user=?').get(id);
  }
  saveAccountSuspension(id: number, suspended: boolean) {
    if (suspended) this.db.prepare("INSERT OR IGNORE INTO publish_account_suspensions(user,state) VALUES(?,'suspended')").run(id);
    else this.db.prepare('DELETE FROM publish_account_suspensions WHERE user=?').run(id);
  }
  audit(event: string, target: number, actor: PublicationActor, reason: string) {
    this.db.prepare('INSERT INTO publish_admin_events(event,target,actor,at,reason) VALUES(?,?,?,?,?)')
      .run(event, target, JSON.stringify(actor), new Date().toISOString(), reason);
  }
}
