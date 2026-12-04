import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PublicationReviewStore } from './publication-review-store';
import type { PublicationReview } from '../shared/publication-review';

const author = { id: 1, login: 'author' }, reviewer = { id: 2, login: 'reviewer' };
const firstSha = 'a'.repeat(40), newSha = 'b'.repeat(40);
const candidate = (repoId: number, commit = firstSha) => ({
  repoId, repository: 'author/repo-' + repoId, applicant: author, branch: 'main', commit,
});
const publish = (store: PublicationReviewStore, review: PublicationReview) =>
  store.transition(store.transition(review, 'publishing', reviewer), 'published', reviewer);

test('discovery takes approval time only from the latest actually published round', t => {
  const store = new PublicationReviewStore(':memory:');
  t.after(() => store.close());
  const firstApproved = store.transition(store.submit(candidate(1)), 'approved', reviewer);
  assert.deepEqual(store.discoveryCandidates(), []);
  const first = publish(store, firstApproved);
  store.submit(candidate(2));
  store.transition(store.submit(candidate(3)), 'rejected', reviewer);
  store.transition(store.submit(candidate(4)), 'publishing', reviewer);
  const later = store.transition(store.submit({
    ...candidate(1, newSha), source: { repoId: 5, repository: 'author/repo-5', branch: 'main', baseCommit: first.commit },
  }), 'approved', reviewer);
  const approvedAt = (id: number) => store.history(1).events.find(event => event.reviewId === id && event.status === 'approved')!.at;
  assert.deepEqual(store.discoveryCandidates(), [1]);
  assert.deepEqual(store.discoveryPublication(1), { repoId: 1, commit: firstSha, approvedAt: approvedAt(first.id), downloads: 0 });
  assert.equal(store.hasPublishedSnapshot(1, newSha), false);
  assert.equal(store.hasPublishedSnapshot(2, firstSha), false);
  assert.equal(store.hasPublishedSnapshot(5, newSha), false);
  publish(store, later);
  assert.deepEqual(store.discoveryPublication(1), { repoId: 1, commit: newSha, approvedAt: approvedAt(later.id), downloads: 0 });
  assert.equal(store.hasPublishedSnapshot(1, firstSha), true);
  assert.equal(store.hasPublishedSnapshot(1, newSha), true);
});

test('every suspension state hides discovery and ZIP eligibility; restoring preserves counts', t => {
  const store = new PublicationReviewStore(':memory:');
  t.after(() => store.close());
  publish(store, store.transition(store.submit(candidate(1)), 'approved', reviewer));
  store.recordZipDownload(1);
  for (const state of ['suspending', 'suspended', 'restoring'] as const) {
    store.saveSuspension(1, { repoId: 1, private: false, archived: true, state });
    assert.deepEqual(store.discoveryCandidates(), []);
    assert.equal(store.discoveryPublication(1), undefined);
    assert.equal(store.hasPublishedSnapshot(1, firstSha), false);
  }
  store.saveSuspension(1, null);
  assert.equal(store.discoveryPublication(1)?.downloads, 1);
  assert.equal(store.hasPublishedSnapshot(1, firstSha), true);
});

test('multistage discovery uses the final approval of the published submission', t => {
  const store = new PublicationReviewStore(':memory:');
  t.after(() => store.close());
  const pending = store.submit({ ...candidate(1), workflow: { stage: 'youth_league' } });
  const youth = store.decideStage(pending, 'approved', { id: 3, login: 'youth' }, '');
  const committee = store.decideStage(youth, 'approved', { id: 4, login: 'committee' }, '');
  const terminal = store.decideStage(committee, 'approved', { id: 5, login: 'campus' }, '');
  assert.equal(terminal.status, 'approved');
  assert.deepEqual(store.discoveryCandidates(), []);
  publish(store, terminal);
  const events = store.history(1).events.filter(event => event.reviewId === terminal.id);
  assert.deepEqual(events.filter(event => event.decision === 'approved').map(event => event.status), ['pending', 'pending', 'approved']);
  assert.deepEqual(store.discoveryPublication(1), {
    repoId: 1, commit: firstSha, approvedAt: events.find(event => event.status === 'approved')!.at, downloads: 0,
  });
});

test('ZIP totals survive reopened SQLite connections without changing the publication ledger', t => {
  const directory = mkdtempSync(join(tmpdir(), 'whu-home-highlights-')), file = join(directory, 'publication.sqlite');
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  let store = new PublicationReviewStore(file);
  publish(store, store.transition(store.submit(candidate(1)), 'approved', reviewer));
  const before = store.history(1);
  store.recordZipDownload(1);
  const concurrent = new PublicationReviewStore(file);
  concurrent.recordZipDownload(1);
  concurrent.close();
  store.close();

  // Legacy imports can have a published row without its approval event.
  const db = new DatabaseSync(file);
  db.prepare("DELETE FROM publish_review_events WHERE json_extract(event, '$.status')='approved'").run();
  db.close();
  store = new PublicationReviewStore(file);
  try {
    assert.deepEqual(store.history(1), { reviews: before.reviews, events: before.events.filter(event => event.status !== 'approved') });
    assert.deepEqual(store.discoveryPublication(1), { repoId: 1, commit: firstSha, approvedAt: null, downloads: 2 });
  } finally { store.close(); }
});
