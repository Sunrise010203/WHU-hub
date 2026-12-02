import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import type { Repository } from '../shared/contracts';
import { blameJobHash, type BlameJob } from '../shared/blame-worker';
import { missing, type Identity } from './domain';
import { fileBlame } from './file-blame';
import { GiteaAdapter } from './gitea';

const sha = 'a'.repeat(40);
const sourcePath = 'docs/带 空格.txt';
function fixture() {
  const identity: Identity = { user: { id: 3, login: 'reader', name: 'Reader' }, accessToken: 'synthetic' };
  const repo = { id: 4, ownerId: 5, owner: 'lab', name: 'trail',
    visibility: 'private', archived: false, permissions: { read: true, write: false, admin: false } } as Repository;
  const state = { source: Buffer.from('\uFEFFalpha\r\nbeta\n'), denied: false, malformed: false };
  const hits: string[] = [];
  const adapter = new GiteaAdapter({ giteaUrl: 'http://gitea.invalid', portalOrigin: 'http://portal.invalid', clientId: '', clientSecret: '' },
    async url => {
      const req = new URL(String(url));
      hits.push(req.pathname);
      if (req.pathname.endsWith('/git/commits/' + sha)) return Response.json({ sha });
      assert.equal(req.searchParams.get('ref'), sha);
      assert.ok(decodeURIComponent(req.pathname).endsWith('/contents/' + sourcePath));
      const data = state.source;
      const hash = createHash('sha1').update(`blob ${data.length}\0`).update(data).digest('hex');
      return Response.json({ path: sourcePath, type: 'file', sha: state.malformed ? sha : hash,
        size: data.byteLength, encoding: 'base64', content: data.toString('base64') });
    });
  const access = async () => {
    if (state.denied) throw missing();
    return { identity, repo };
  };
  const good = (job: BlameJob) => ({ version: 1, nonce: job.nonce, jobHash: blameJobHash(job), complete: true,
    lines: Array.from({ length: job.lineCount }, (_, index) => ({ line: index + 1, commitSha: sha })) });
  const execute = (worker: (job: BlameJob) => Promise<unknown>) =>
    fileBlame(adapter, repo.id, sha, sourcePath, async () => identity, access, worker);
  return { state, hits, good, execute };
}

test('file blame pins the native source, includes the BOM in the proof and returns only line attribution', async () => {
  const { state, hits, good, execute } = fixture();
  const result = await execute(async job => {
    assert.equal(job.lineCount, 2);
    assert.equal(job.size, state.source.byteLength);
    assert.equal(job.contentHash, createHash('sha256').update(state.source).digest('hex'));
    assert.equal(job.repo.name, 'trail');
    assert.equal(job.path, sourcePath);
    return good(job);
  });
  assert.equal(hits.length, 4);
  assert.deepEqual(result, { commitSha: sha, path: sourcePath, complete: true,
    lines: [{ line: 1, commitSha: sha }, { line: 2, commitSha: sha }] });
});

test('file blame fails closed for unbound worker output, changed content and lost permission', async () => {
  const { state, good, execute } = fixture();
  await assert.rejects(execute(async job => ({ ...good(job), nonce: 'b'.repeat(48) })), { code: 'FILE_BLAME_UNAVAILABLE' });
  await assert.rejects(execute(async job => {
    state.source = Buffer.from('new file\n');
    return good(job);
  }), { code: 'FILE_BLAME_CHANGED' });
  await assert.rejects(execute(async job => {
    state.denied = true;
    return good(job);
  }), { code: 'NOT_FOUND' });
  state.denied = false;
  state.malformed = true;
  let called = false;
  await assert.rejects(execute(async () => { called = true; }), { code: 'INVALID_FILE_BLAME_SOURCE' });
  assert.equal(called, false);
});
