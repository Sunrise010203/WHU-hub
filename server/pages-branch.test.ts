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
function fixture() {
  const store = new CampusStore(), adapter = new DemoAdapter();
  let sha = 'a'.repeat(40), bad = false;
  const tree = adapter.tree.bind(adapter);
  adapter.tree = async (...args) => ({ ...await tree(...args), commitSha: sha });
  adapter.snapshot = async (_identity, id) => {
    await adapter.repo(reader, id);
    const html = Buffer.from(`<h1>${sha}</h1>`);
    return { entries: [{ path: 'docs/index.html', name: 'index.html', size: html.length, type: 'file' as const }], truncated: false,
      readFile: async () => { throw Error('not used'); }, readBytes: async () => { if (bad) throw Error('provider-token-must-not-leak'); return html; } };
  };
  const publisher = new PagesPublisher(adapter, store, async () => reader);
  const source: PagesSource = { repositoryId: 1, revision: randomUUID(), branch: 'main', directory: 'docs', enabled: true, repositoryOwner: 'luojia-lab', repositoryOwnerId: null, configuredBy: 1, updatedAt: new Date().toISOString(), checkedAt: null, lastCommitSha: null };
  store.saveSource(source, null);
  return { store, adapter, publisher, source, change(next: string, fail = false) { sha = next.repeat(40); bad = fail; } };
}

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
