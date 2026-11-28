import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { withBareGit, type BareGit } from './git-process';
import { prepareForkSyncGit } from './fork-sync-git';

const local = (run: (git: BareGit) => Promise<void>) => withBareGit({ origin: 'http://127.0.0.1', token: 'synthetic' }, run);
async function ok(git: BareGit, args: string[], bytes?: Buffer) {
  const result = await git.run(args, bytes); assert.equal(result.code, 0, result.err.toString()); return result.out.toString().trim();
}
async function commit(git: BareGit, files: Record<string, string | Buffer>, parents: string[] = [], modes: Record<string, string> = {}) {
  const rows: string[] = []; await ok(git, ['read-tree', '--empty']);
  for (const [name, body] of Object.entries(files)) {
    const id = await ok(git, ['hash-object', '-w', '--no-filters', '--stdin'], Buffer.from(body));
    rows.push(`${modes[name] ?? '100644'} ${id}\t${name}\0`);
  }
  await ok(git, ['update-index', '-z', '--index-info'], Buffer.from(rows.sort().join('')));
  const tree = await ok(git, ['write-tree']);
  return ok(git, ['-c', 'user.name=fixture', '-c', 'user.email=fixture@example.invalid', 'commit-tree', tree, ...parents.flatMap(p => ['-p', p])], Buffer.from('Synthetic fixture\n'));
}
const code = (expected: string) => (error: unknown) => error instanceof Error && 'code' in error && error.code === expected;

test('sync Git distinguishes identical, ahead and fast-forward without creating refs or commits', () => local(async git => {
  const base = await commit(git, { 'a.txt': 'base\n' }), next = await commit(git, { 'a.txt': 'next\n' }, [base]);
  assert.deepEqual(await prepareForkSyncGit(git, base, base), { state: 'identical', headSha: base });
  assert.deepEqual(await prepareForkSyncGit(git, base, next), { state: 'fork-ahead', headSha: next });
  assert.deepEqual(await prepareForkSyncGit(git, next, base), { state: 'fast-forward', headSha: next });
  assert.equal(await ok(git, ['for-each-ref']), '');
}));

test('sync Git merges disjoint changes in the same file, keeping line endings and both normal parents available', () => local(async git => {
  const text = 'one\r\ntwo\r\nthree\r\nfour\r\nfive\r\n';
  const base = await commit(git, { 'a.txt': text });
  const upstream = await commit(git, { 'a.txt': text.replace('one', 'UPSTREAM') }, [base]);
  const fork = await commit(git, { 'a.txt': text.replace('five', 'FORK') }, [base]);
  const result = await prepareForkSyncGit(git, upstream, fork); assert.equal(result.state, 'merge');
  assert.ok('treeSha' in result);
  const body = await git.run(['show', result.treeSha + ':a.txt']); assert.equal(body.out.toString(), text.replace('one', 'UPSTREAM').replace('five', 'FORK'));
  const merged = await ok(git, ['-c', 'user.name=fixture', '-c', 'user.email=fixture@example.invalid', 'commit-tree', result.treeSha, '-p', fork, '-p', upstream], Buffer.from('Confirmed synthetic merge\n'));
  assert.equal(await ok(git, ['rev-list', '--parents', '-n', '1', merged]), `${merged} ${fork} ${upstream}`);
  assert.equal(await ok(git, ['for-each-ref']), ''); assert.equal(existsSync(join(git.directory, 'a.txt')), false);
}));

test('sync Git reports real text and binary conflicts without returning a publishable marker tree', () => local(async git => {
  for (const binary of [false, true]) {
    const base = await commit(git, { 'a.txt': binary ? Buffer.from([0, 1]) : 'base\n' });
    const upstream = await commit(git, { 'a.txt': binary ? Buffer.from([0, 2]) : 'upstream\n' }, [base]);
    const fork = await commit(git, { 'a.txt': binary ? Buffer.from([0, 3]) : 'fork\n' }, [base]);
    assert.deepEqual(await prepareForkSyncGit(git, upstream, fork), { state: 'conflict' });
  }
  assert.equal(await ok(git, ['for-each-ref']), '');
}));

test('sync Git does not honor committed union/custom drivers, filters or executable hooks', () => local(async git => {
  const sentinel = join(git.directory, 'USER_CODE_RAN').replaceAll('\\', '/');
  const command = `echo executed > '${sentinel}'`;
  await ok(git, ['config', 'merge.fixture.driver', command]);
  await ok(git, ['config', 'filter.fixture.clean', command]);
  await ok(git, ['config', 'filter.fixture.smudge', command]);
  mkdirSync(join(git.directory, 'hooks'), { recursive: true });
  writeFileSync(join(git.directory, 'hooks', 'pre-merge-commit'), '#!/bin/sh\n' + command + '\n', { mode: 0o755 });
  for (const driver of ['union', 'fixture']) {
    const attrs = `*.txt merge=${driver} filter=fixture text eol=lf\n`;
    const base = await commit(git, { '.gitattributes': attrs, 'nested/.gitattributes': attrs, 'nested/a.txt': 'base\n' });
    const upstream = await commit(git, { '.gitattributes': attrs, 'nested/.gitattributes': attrs, 'nested/a.txt': 'upstream\n' }, [base]);
    const fork = await commit(git, { '.gitattributes': attrs, 'nested/.gitattributes': attrs, 'nested/a.txt': 'fork\n' }, [base]);
    // Set an attribute source explicitly: the quarantine must work even when Git loads it.
    await ok(git, ['config', 'attr.tree', upstream]);
    mkdirSync(join(git.directory, 'info'), { recursive: true }); writeFileSync(join(git.directory, 'info', 'attributes'), '');
    assert.match(await ok(git, ['check-attr', 'merge', '--', 'nested/a.txt']), new RegExp(`merge: ${driver}$`));
    // Controlled fixture only: prove the ordinary path really would hide this
    // conflict or execute the sentinel driver. Never run project-supplied code.
    assert.equal((await git.run(['merge-tree', '--write-tree', '--no-messages', fork, upstream])).code, 0);
    if (driver === 'fixture') { assert.equal(existsSync(sentinel), true); rmSync(sentinel); }
    assert.deepEqual(await prepareForkSyncGit(git, upstream, fork), { state: 'conflict' });
    assert.match(await ok(git, ['check-attr', 'merge', '--', 'nested/a.txt']), /merge: unspecified$/);
    assert.equal(existsSync(sentinel), false);
  }
}));

test('sync Git preserves executable and symlink modes as inert objects without checking out a project', () => local(async git => {
  const files = { 'script.sh': '#!/bin/sh\nexit 42\n', 'link': '../../outside', 'a.txt': 'base\n' };
  const modes = { 'script.sh': '100755', 'link': '120000' };
  const base = await commit(git, files, [], modes);
  const upstream = await commit(git, { ...files, 'a.txt': 'upstream\n' }, [base], modes);
  const fork = await commit(git, { ...files, 'fork.txt': 'fork\n' }, [base], modes);
  const result = await prepareForkSyncGit(git, upstream, fork); assert.ok('treeSha' in result);
  const tree = await ok(git, ['ls-tree', result.treeSha]); assert.match(tree, /100755 blob [a-f0-9]{40}\tscript.sh/); assert.match(tree, /120000 blob [a-f0-9]{40}\tlink/);
  assert.equal(existsSync(join(git.directory, 'script.sh')), false); assert.equal(existsSync(join(git.directory, 'link')), false);
}));

test('sync Git rejects unrelated and incomplete shallow histories rather than pretending to merge', () => local(async git => {
  const first = await commit(git, { 'a': 'one' }), second = await commit(git, { 'a': 'two' });
  await assert.rejects(prepareForkSyncGit(git, first, second), code('UNRELATED_FORK_HISTORY'));
  const child = await commit(git, { 'a': 'three' }, [first]); writeFileSync(join(git.directory, 'shallow'), child + '\n');
  await assert.rejects(prepareForkSyncGit(git, child, first), code('FORK_SYNC_GIT_LIMIT'));
}));

test('sync Git retains a gitlink without fetching or running its committed submodule update command', () => local(async git => {
  const sentinel = join(git.directory, 'SUBMODULE_CODE_RAN').replaceAll('\\', '/');
  const modules = await ok(git, ['hash-object', '-w', '--stdin'], Buffer.from(`[submodule "external"]\n path = external\n url = https://unreachable.invalid/private.git\n update = !echo executed > '${sentinel}'\n`));
  const gitlink = '1'.repeat(40);
  const make = async (body: string, parents: string[] = [], extra = '') => {
    const blob = await ok(git, ['hash-object', '-w', '--stdin'], Buffer.from(body));
    const tree = await ok(git, ['mktree', '--missing'], Buffer.from(`100644 blob ${modules}\t.gitmodules\n100644 blob ${blob}\ta.txt\n160000 commit ${gitlink}\texternal\n${extra}`));
    return ok(git, ['-c', 'user.name=fixture', '-c', 'user.email=fixture@example.invalid', 'commit-tree', tree, ...parents.flatMap(p => ['-p', p])], Buffer.from('Inert submodule fixture\n'));
  };
  const base = await make('base'), upstream = await make('upstream', [base]);
  const extra = await ok(git, ['hash-object', '-w', '--stdin'], Buffer.from('fork'));
  const fork = await make('base', [base], `100644 blob ${extra}\tfork.txt\n`), result = await prepareForkSyncGit(git, upstream, fork); assert.ok('treeSha' in result);
  assert.match(await ok(git, ['ls-tree', result.treeSha]), new RegExp(`160000 commit ${gitlink}\\texternal`)); assert.equal(existsSync(sentinel), false); assert.equal(existsSync(join(git.directory, 'external')), false);
}));

test('sync Git rejects oversized blobs and malformed/non-commit object input', () => local(async git => {
  const base = await commit(git, { 'a': 'base' });
  const large = await commit(git, { 'a': Buffer.alloc(65537, 97) }, [base]);
  await assert.rejects(prepareForkSyncGit(git, large, base), code('FORK_SYNC_GIT_LIMIT'));
  for (const id of ['--help', 'a'.repeat(39), '0'.repeat(40), base.toUpperCase()]) await assert.rejects(prepareForkSyncGit(git, id, base), code('INVALID_FORK_SYNC_GIT'));
  const blob = await ok(git, ['hash-object', '-w', '--stdin'], Buffer.from('not a commit'));
  await assert.rejects(prepareForkSyncGit(git, blob, base), code('INVALID_FORK_SYNC_GIT'));
}));

test('sync Git rejects missing promised objects without a lazy fetch or publishing anything', () => local(async git => {
  const absent = '1'.repeat(40);
  const tree = await ok(git, ['mktree', '--missing'], Buffer.from(`100644 blob ${absent}\ta.txt\n`));
  const head = await ok(git, ['-c', 'user.name=fixture', '-c', 'user.email=fixture@example.invalid', 'commit-tree', tree], Buffer.from('Missing object\n'));
  await assert.rejects(prepareForkSyncGit(git, head, head), code('FORK_SYNC_GIT_INCOMPLETE'));
  assert.equal(await ok(git, ['for-each-ref']), '');
}));

async function history(git: BareGit, parent: string, count: number, mutate = true) {
  const chunks: string[] = [], ref = `refs/heads/history-${count}-${mutate ? 'changed' : 'empty'}`;
  for (let i = 1; i <= count; i++) {
    const message = `Synthetic history ${i}\n`, body = `history ${i}\n`;
    chunks.push(`commit ${ref}\ncommitter fixture <fixture@example.invalid> ${1700000000 + i} +0000\ndata ${Buffer.byteLength(message)}\n${message}${i === 1 ? `from ${parent}\n` : ''}${mutate ? `M 100644 inline a.txt\ndata ${Buffer.byteLength(body)}\n${body}` : ''}\n`);
  }
  await ok(git, ['fast-import', '--quiet'], Buffer.from(chunks.join('')));
  return ok(git, ['rev-parse', ref]);
}

test('sync Git computes a real 1000-commit full history inside the unchanged object and byte budgets', () => local(async git => {
  const base = await commit(git, { 'a.txt': 'base\n' }), head = await history(git, base, 1000);
  assert.equal(await ok(git, ['rev-list', '--count', head]), '1001');
  const refs = await ok(git, ['show-ref']);
  assert.deepEqual(await prepareForkSyncGit(git, head, base), { state: 'fast-forward', headSha: head });
  assert.deepEqual(await prepareForkSyncGit(git, base, head), { state: 'fork-ahead', headSha: head });
  assert.equal(await ok(git, ['show-ref']), refs);
}));

test('sync Git finds a merge base beyond old depth128/256 without truncating the divergent graph', () => local(async git => {
  const base = await commit(git, { 'a.txt': 'base\n' }), head = await history(git, base, 1000);
  const fork = await commit(git, { 'a.txt': 'base\n', 'fork.txt': 'fork\n' }, [base]);
  const result = await prepareForkSyncGit(git, head, fork); assert.ok('treeSha' in result);
  assert.equal(await ok(git, ['show', result.treeSha + ':a.txt']), 'history 1000');
  assert.equal(await ok(git, ['show', result.treeSha + ':fork.txt']), 'fork');
  assert.equal(existsSync(join(git.directory, 'a.txt')), false);
}));

test('sync Git detects real conflicts across a 1000-commit parent closure without exposing markers', () => local(async git => {
  const base = await commit(git, { 'a.txt': 'base\n' }), head = await history(git, base, 1000);
  const fork = await commit(git, { 'a.txt': 'fork\n' }, [base]);
  assert.deepEqual(await prepareForkSyncGit(git, head, fork), { state: 'conflict' });
}));

test('long-history support still rejects the complete object budget and excessive parent closure', () => local(async git => {
  const base = await commit(git, { 'a.txt': 'base\n' }), head = await history(git, base, 1400);
  await assert.rejects(prepareForkSyncGit(git, head, base), code('FORK_SYNC_GIT_LIMIT'));
  const emptyHead = await history(git, base, 4097, false);
  await assert.rejects(prepareForkSyncGit(git, emptyHead, base), code('FORK_SYNC_GIT_LIMIT'));
}));
