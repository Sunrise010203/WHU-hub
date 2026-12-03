import { DatabaseSync } from 'node:sqlite';
import type { PublicationActor, PublicationEvent, PublicationReview, PublicationStatus } from '../shared/publication-review';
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
  pendingSource(repo: number) {
    const row = this.db.prepare(`SELECT * FROM publish_reviews WHERE status IN ('pending','approved','publishing')
      AND json_extract(candidate, '$.source.repoId')=? LIMIT 1`).get(repo);
    return row && this.review(row);
  }
  nativeRules() {
    const rows = this.db.prepare(`SELECT r.* FROM publish_reviews r
      JOIN (SELECT repo, MAX(id) id FROM publish_reviews GROUP BY repo) latest ON latest.id=r.id`).all();
    const rules: Record<string, { ownerId: number; state: 'pending' | 'published' | 'suspended' }> = {};
    for (const row of rows) {
      const review = this.review(row);
      if (review.status !== 'rejected' || review.source) {
        rules[review.repoId] = { ownerId: review.applicant.id, state: review.status === 'published' || review.source ? 'published' : 'pending' };
      }
      if (review.source && review.status !== 'published' && review.status !== 'rejected') {
        rules[review.source.repoId] = { ownerId: review.applicant.id, state: 'pending' };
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
  private event(repo: number, reviewId: number, status: PublicationStatus, actor: PublicationActor, comment: string) {
    const event: PublicationEvent = { reviewId, status, actor, at: new Date().toISOString(), comment };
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
