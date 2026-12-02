import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { CodeSnapshotIndex, decodeSnapshotMaterial, type SnapshotIdentity } from './code-snapshot-index';

const origin = 'http://127.0.0.1:4696';
const identity: SnapshotIdentity = { repositoryId: 7, ownerId: 8, commitSha: '1'.repeat(40), treeSha: '2'.repeat(40) };
const keyword = '固定.-[x] "原文"';
const blob = (data: Buffer) => createHash('sha1').update(`blob ${data.length}\0`).update(data).digest('hex');
const source = (scope = identity, contents: Record<string, string | Buffer> = {
  'src/文件.ts': `\ufefffirst\r${keyword}\r\nlast`, 'src/fold.ts': keyword.replace('x', 'X'), 'bin.dat': Buffer.from(keyword + '\0'),
  'src/empty.txt': '', 'src/repeated.ts': `\ufefffirst\r${keyword}\r\nlast`,
}) => {
  const blobs: Record<string, string> = {};
  const files = Object.entries(contents).map(([path, raw]) => {
    const data = Buffer.from(raw), sha = blob(data);
    blobs[sha] = data.toString('base64');
    return { path, sha, size: data.length };
  });
  return { repository_id: scope.repositoryId, commit_sha: scope.commitSha, tree_sha: scope.treeSha,
    files, blobs, complete: true, symlinks: 1, submodules: 1 };
};

test('a persisted search index has exact Unicode hits, CR line numbers, binary exclusion and repository/commit namespaces', t => {
  const dir = mkdtempSync(path.join(tmpdir(), 'code-snapshot-index-test-'));
  t.after(() => rmSync(dir, { recursive:true, force:true, maxRetries:3 }));
  const file = path.join(dir, 'index.sqlite');
  const first = new CodeSnapshotIndex(file, origin);
  try {
    const material = decodeSnapshotMaterial(source(), identity);
    assert.equal(material.files,5);
    assert.equal(material.text.length,4);
    assert.equal(material.symlinks,1);
    first.replace(identity,material);
    const next = { ...identity, commitSha:'3'.repeat(40) };
    first.replace(next,decodeSnapshotMaterial(source(next, {'src/文件.ts':'advanced'}),next));
    assert.deepEqual(first.lookup(next,keyword)?.matches,[]);
    for (const scope of [{...identity,repositoryId:42}, {...identity,ownerId:42},{...identity,treeSha:'4'.repeat(40)}]) {
      assert.equal(first.lookup(scope,keyword),undefined);
    }
  } finally { first.close(); }
  const reopened = new CodeSnapshotIndex(file,origin);
  try {
    assert.deepEqual(reopened.lookup(identity,keyword)?.matches.map(m=>[m.path,m.line,m.text]), [
      ['src/repeated.ts',2,keyword],['src/文件.ts',2,keyword]]);
    assert.equal(reopened.lookup(identity,'固定')?.matches.length,3);
    assert.equal(reopened.lookup(identity,'"')?.matches.length,3);
    assert.throws(() => new CodeSnapshotIndex(file,'https://example.invalid'), /different native origin/);
  } finally { reopened.close(); }
});

test('a fixed snapshot expires and count/byte caps evict old entries without leaking previous hits', () => {
  let now = 1800000000000;
  const index = new CodeSnapshotIndex(':memory:',origin,()=>now);
  try {
    const material = decodeSnapshotMaterial(source(),identity);
    for (let repositoryId=1; repositoryId<=14; repositoryId++) index.replace({...identity,repositoryId},material);
    assert.equal(index.lookup({...identity,repositoryId:2},keyword),undefined);
    assert.equal(index.lookup({...identity,repositoryId:3},keyword)?.matches.length,2);
    now += 8 * 86400000;
    assert.equal(index.lookup(identity,keyword),undefined);
    assert.equal(index.lookup({...identity,repositoryId:14},keyword),undefined);
    index.replace(identity,material);
    assert.equal(index.lookup(identity,keyword)?.matches.length,2);
    for (let repositoryId=20; repositoryId<25; repositoryId++) {
      index.replace({...identity,repositoryId},{...material,bytes:8*1024*1024});
    }
    assert.equal(index.lookup(identity,keyword),undefined);
    assert.equal(index.lookup({...identity,repositoryId:20},keyword),undefined);
    assert.equal(index.lookup({...identity,repositoryId:21},keyword)?.matches.length,2);
  } finally { index.close(); }
});

for (const defect of ['tree mismatch','malformed blob','traversal','duplicate','oversize'] as const) {
  test('invalid native snapshot material fails closed: ' + defect, () => {
    const raw = source();
    if (defect==='tree mismatch') raw.tree_sha='0'.repeat(40);
    if (defect==='malformed blob') raw.blobs[raw.files[0].sha]='AAAA';
    if (defect==='traversal') raw.files[0].path='../outside';
    if (defect==='duplicate') raw.files.push(raw.files[0]);
    if (defect==='oversize') raw.files[0].size=65537;
    assert.throws(() => decodeSnapshotMaterial(raw,identity), (error: unknown) =>
      (error as { status?: number }).status === (defect==='oversize' ? 413 : 502));
  });
}
