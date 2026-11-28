import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CampusStore } from './campus-store';
import { DemoAdapter } from './demo';
import { PagesPublisher } from './pages-service';
import type { PagesSource } from '../shared/campus';
import { PortalError } from './domain';

const reader = { user: { id: 0, login: 'pages-reader', name: 'Pages' } };
function fixture(path?: string) {
  const store = new CampusStore(path), adapter = new DemoAdapter();
  let sha = 'a'.repeat(40), bad: boolean | PortalError = false, reads = 0;
  const tree = adapter.tree.bind(adapter);
  adapter.tree = async (...args) => ({ ...await tree(...args), commitSha: sha });
  adapter.snapshot = async (_identity, id) => {
    reads++;
    await adapter.repo(reader, id);
    const html = Buffer.from(`<h1>${sha}</h1>`);
    return { entries: [{ path: 'docs/index.html', name: 'index.html', size: html.length, type: 'file' as const }], truncated: false,
      readFile: async () => { throw Error('not used'); }, readBytes: async () => { if (bad) throw bad instanceof PortalError ? bad : Error('provider-token-must-not-leak'); return html; } };
  };
  const publisher = new PagesPublisher(adapter, store, async () => reader);
  const source: PagesSource = { repositoryId: 1, revision: randomUUID(), branch: 'main', directory: 'docs', enabled: true, repositoryOwner: 'luojia-lab', repositoryOwnerId: null, configuredBy: 1, updatedAt: new Date().toISOString(), checkedAt: null, lastCommitSha: null };
  store.saveSource(source, null);
  return { store, adapter, publisher, source, get reads() { return reads; }, change(next: string, fail: boolean | PortalError = false) { sha = next.repeat(40); bad = fail; } };
}

const unavailable = new PortalError(502, 'UPSTREAM_UNAVAILABLE', 'provider-token-must-not-leak');
const busy = new PortalError(503, 'UPSTREAM_BUSY', 'provider-token-must-not-leak');

test('pages branch retries a pinned transient failure without losing its plan on branch lookup failure', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: 0 });
  const f = fixture(); t.after(() => f.store.close());
  await f.publisher.deploy(1, 'source');
  const prior = f.store.active(1);
  f.change('b', unavailable); await f.publisher.tick();
  assert.equal(f.store.active(1), prior);
  assert.equal(f.reads, 2);
  assert.match(f.store.runs(1)[0].log.at(-1)!, /第 1 次.*1 分钟/);
  t.mock.timers.tick(59_999);
  f.change('b'); await f.publisher.tick();
  assert.equal(f.reads, 2);
  assert.equal(f.store.runs(1).length, 2);
  t.mock.timers.tick(1);
  const tree = f.adapter.tree.bind(f.adapter);
  f.adapter.tree = async () => { throw busy; };
  await f.publisher.tick();
  assert.equal(f.reads, 2);
  assert.equal(f.store.source(1)?.lastCommitSha, 'b'.repeat(40));
  f.adapter.tree = tree;
  await f.publisher.tick();
  assert.equal(f.reads, 3);
  assert.notEqual(f.store.active(1), prior);
  assert.equal(f.store.runs(1)[0].status, 'succeeded');
  assert.ok(!JSON.stringify(f.store.runs(1)).includes('provider-token'));
  await f.publisher.tick(); assert.equal(f.reads, 3);
});

test('pages branch caps transient failures at two retries, with no early attempt or restart of the budget', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: 0 });
  const f = fixture(); t.after(() => f.store.close());
  f.change('b', busy);
  await f.publisher.deploy(1, 'source');
  t.mock.timers.tick(60_000); await f.publisher.tick();
  assert.equal(f.reads, 2);
  assert.match(f.store.runs(1)[0].log.at(-1)!, /第 2 次.*5 分钟/);
  t.mock.timers.tick(299_999); await f.publisher.tick();
  assert.equal(f.reads, 2);
  t.mock.timers.tick(1); await f.publisher.tick();
  assert.equal(f.reads, 3);
  assert.match(f.store.runs(1)[0].log.at(-1)!, /已达上限/);
  const tree = f.adapter.tree.bind(f.adapter);
  f.adapter.tree = async () => { throw unavailable; };
  await f.publisher.tick(); f.adapter.tree = tree;
  t.mock.timers.tick(600_000); await f.publisher.tick();
  assert.equal(f.reads, 3);
  assert.equal(f.store.active(1), null);
  f.change('b'); await f.publisher.deploy(1, 'manual');
  assert.equal(f.reads, 4);
  assert.ok(f.store.active(1));
});

test('pages branch cancels pending retry when the target or source changes, or an administrator intervenes', async t => {
  for (const event of ['next-commit', 'new-source', 'manual', 'pause', 'withdraw', 'permanent-failure'] as const) await t.test(event, async t => {
    t.mock.timers.enable({ apis: ['Date'], now: 0 });
    const f = fixture(); t.after(() => f.store.close());
    await f.publisher.deploy(1, 'source');
    const prior = f.store.active(1);
    f.change('b', busy); await f.publisher.tick();
    assert.equal(f.reads, 2);
    switch (event) {
      case 'next-commit': f.change('c'); await f.publisher.tick(); break;
      case 'new-source':
        f.store.saveSource({ ...f.source, revision: randomUUID() }, f.source.revision);
        f.change('b'); await f.publisher.deploy(1, 'source');
        break;
      case 'manual': await f.publisher.deploy(1, 'manual'); break;
      case 'pause': f.store.pauseSource(1); break;
      case 'withdraw': f.adapter.setVisibility(1, 'private'); await f.publisher.tick(); break;
      case 'permanent-failure': f.change('b', new PortalError(400, 'INDEX_REQUIRED', 'fixture')); t.mock.timers.tick(60_000); await f.publisher.tick(); break;
    }
    const expectedReads = ['next-commit', 'new-source', 'manual', 'permanent-failure'].includes(event) ? 3 : 2;
    assert.equal(f.reads, expectedReads);
    const active = f.store.active(1);
    if (event === 'next-commit' || event === 'new-source') assert.notEqual(active, prior);
    else assert.equal(active, event === 'withdraw' ? null : prior);
    t.mock.timers.tick(600_000); await f.publisher.tick();
    assert.equal(f.reads, expectedReads);
    assert.equal(f.store.active(1), active);
  });
});

test('pages branch waits across SQLite restart and consumes a due retry before fetching files', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: 0 });
  const dir = mkdtempSync(join(tmpdir(), 'pages-branch-retry-')), path = join(dir, 'campus.sqlite'), f = fixture(path);
  let store = f.store;
  t.after(() => { store.close(); rmSync(dir, { recursive: true, force: true }); });
  await f.publisher.deploy(1, 'source');
  f.change('b', busy); await f.publisher.tick();
  store.close(); store = new CampusStore(path);
  let publisher = new PagesPublisher(f.adapter, store, async () => reader); publisher.recover();
  t.mock.timers.tick(59_999); await publisher.tick(); assert.equal(f.reads, 2);
  t.mock.timers.tick(1);
  let reachedSnapshot: () => void = () => {};
  const started = new Promise<void>(resolve => { reachedSnapshot = resolve; });
  const snapshot = f.adapter.snapshot.bind(f.adapter);
  let finishRead: () => void = () => {};
  const gate = new Promise<void>(resolve => { finishRead = resolve; });
  f.adapter.snapshot = async (...args) => { reachedSnapshot(); await gate; return snapshot(...args); };
  f.change('b');
  const inFlight = publisher.tick();
  await Promise.race([started, inFlight]);
  f.adapter.snapshot = snapshot;
  try {
    assert.equal(store.runs(1)[0].status, 'running');
    // Simulate a crash after dispatch by reopening the persisted state while the original snapshot is blocked.
    const reopened = new CampusStore(path);
    try {
      const restarted = new PagesPublisher(f.adapter, reopened, async () => reader); restarted.recover();
      assert.equal(reopened.runs(1)[0].status, 'failed');
      t.mock.timers.tick(600_000); await restarted.tick(); assert.equal(f.reads, 2);
    } finally { reopened.close(); }
  } finally { finishRead(); await inFlight; }
});

test('pages branch: first deploy, unchanged dedupe, native branch updates, failure retains old release and safe log', async t => {
  const f = fixture(); t.after(() => f.store.close());
  await f.publisher.deploy(1, 'source');
  const first = f.store.active(1); assert.ok(first);
  assert.match(f.store.siteFile(1, 'index.html')!.bytes.toString(), /aaaa/);
  await f.publisher.tick(); assert.equal(f.store.runs(1).length, 1);
  f.change('b'); await f.publisher.tick(); assert.notEqual(f.store.active(1), first);
  const second = f.store.active(1); assert.match(f.store.siteFile(1, 'index.html')!.bytes.toString(), /bbbb/);
  f.change('c', true); await f.publisher.tick();
  assert.equal(f.store.active(1), second); assert.equal(f.store.runs(1)[0].status, 'failed');
  assert.ok(!JSON.stringify(f.store.runs(1)).includes('provider-token'));
  await f.publisher.tick(); assert.equal(f.store.runs(1).length, 3, 'unchanged failed commit does not retry every poll');
  f.change('c'); await f.publisher.deploy(1, 'manual'); assert.equal(f.store.runs(1)[0].status, 'succeeded');
});

test('pages branch: pause, rollback and withdraw cannot be overwritten by an in-flight deploy', async t => {
  const f = fixture(); t.after(() => f.store.close()); await f.publisher.deploy(1, 'source');
  const active = f.store.active(1), original = f.adapter.snapshot.bind(f.adapter);
  f.change('b'); f.adapter.snapshot = async (...args) => { const value = await original(...args); f.store.pauseSource(1); return value; };
  await f.publisher.deploy(1, 'manual');
  assert.equal(f.store.active(1), active); assert.equal(f.store.runs(1)[0].status, 'cancelled');
  await f.publisher.tick(); assert.equal(f.store.runs(1).length, 2);
  assert.throws(() => f.store.saveSource(f.source, 'stale-revision'), /发布源已变化/);
});

test('pages branch: private/deleted/policy-changed source is withdrawn and paused, never copied', async t => {
  const f = fixture(); t.after(() => f.store.close()); await f.publisher.deploy(1, 'source');
  f.adapter.setVisibility(1, 'private'); await f.publisher.tick();
  assert.equal(f.store.active(1), null); assert.equal(f.store.source(1)!.enabled, false);
  assert.equal(f.store.runs(1)[0].status, 'failed');
});

test('pages branch: missing branch retains previous release and does not claim permission revocation', async t => {
  const f = fixture(); t.after(() => f.store.close()); await f.publisher.deploy(1, 'source');
  const active = f.store.active(1);
  f.adapter.tree = async () => { throw new PortalError(404, 'NOT_FOUND', 'missing branch'); };
  await f.publisher.tick(); assert.equal(f.store.active(1), active); assert.equal(f.store.source(1)!.enabled, true);
  assert.match(f.store.runs(1)[0].log.at(-1)!, /旧公开版本保持不变/);
});

test('pages branch: SQLite restart preserves source and safe logs; interrupted run requires explicit retry', () => {
  const dir = mkdtempSync(join(tmpdir(), 'pages-branch-')), path = join(dir, 'campus.sqlite'), f = fixture();
  try {
    let store = new CampusStore(path); store.saveSource(f.source, null);
    store.saveRun({ id: 'interrupted', repositoryId: 1, sourceRevision: f.source.revision, branch: 'main', directory: 'docs', commitSha: null, trigger: 'source', status: 'running', startedAt: new Date().toISOString(), finishedAt: null, deploymentId: null, log: ['读取公开文件。'] });
    store.close(); store = new CampusStore(path);
    const publisher = new PagesPublisher(f.adapter, store, async () => reader); publisher.recover();
    assert.deepEqual(store.source(1), f.source); assert.equal(store.runs(1)[0].status, 'failed');
    assert.match(store.runs(1)[0].log.at(-1)!, /重启/); store.close();
    assert.ok(!readFileSync(path).includes(Buffer.from('accessToken')));
  } finally { f.store.close(); rmSync(dir, { recursive: true, force: true }); }
});
