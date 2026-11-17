import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { withBareGit, type BareGit } from './git-process';
import { inspectForkConflicts, resolveForkConflicts, validateForkConflictChoices } from './fork-conflict-git';

const local = (run: (git: BareGit) => Promise<void>) => withBareGit({ origin: 'http://127.0.0.1', token: 'synthetic' }, run);
async function ok(git: BareGit, args: string[], input?: Buffer) { const r = await git.run(args, input); assert.equal(r.code, 0, r.err.toString()); return r.out.toString().trim(); }
async function commit(git: BareGit, files: Record<string, string | Buffer>, parents: string[] = [], modes: Record<string, string> = {}) {
  await ok(git, ['read-tree', '--empty']); const rows: string[] = [];
  for (const [p, bytes] of Object.entries(files)) { const sha = modes[p] === '160000' ? String(bytes) : await ok(git, ['hash-object', '-w', '--no-filters', '--stdin'], Buffer.from(bytes)); rows.push(`${modes[p] ?? '100644'} ${sha}\t${p}\0`); }
  await ok(git, ['update-index', '-z', '--index-info'], Buffer.from(rows.sort().join('')));
  const tree = await ok(git, ['write-tree']);
  return ok(git, ['-c', 'user.name=fixture', '-c', 'user.email=fixture@example.invalid', 'commit-tree', tree, ...parents.flatMap(p => ['-p', p])], Buffer.from('Synthetic conflict fixture\n'));
}
const fail = (code: string) => (e: unknown) => e instanceof Error && 'code' in e && e.code === code;
const content = (path: string, text: string, mode: '100644' | '100755' = '100644') => ({ path, action: 'content' as const, mode, contentBase64: Buffer.from(text).toString('base64') });

test('conflict Git returns exact inert stage bytes, resolves explicit content and preserves both nonconflicting changes', () => local(async git => {
  const p = '目录/设计 文本.txt', base = await commit(git, { [p]: 'base\r\n', 'keep.txt': 'keep\r\n' });
  const upstream = await commit(git, { [p]: 'upstream\r\n', 'keep.txt': 'keep\r\n', 'upstream.txt': 'upstream-only' }, [base]);
  const fork = await commit(git, { [p]: 'fork\r\n', 'keep.txt': 'keep\r\n', 'fork.txt': 'fork-only' }, [base]);
  const read = await inspectForkConflicts(git, upstream, fork); assert.equal(read.conflicts.length, 1);
  const entry = read.conflicts[0]; assert.equal(entry.path, p);
  for (const side of ['base', 'fork', 'upstream'] as const) { assert.equal(entry[side]?.mode, '100644'); assert.equal(Buffer.from(entry[side]!.contentBase64!, 'base64').toString(), side + '\r\n'); }
  assert.equal('treeSha' in read, false);
  const resolved = await resolveForkConflicts(git, upstream, fork, [content(p, 'explicit 中文\r\n')]);
  assert.equal((await git.run(['show', resolved.treeSha + ':' + p])).out.toString(), 'explicit 中文\r\n');
  for (const [name, text] of [['keep.txt', 'keep\r\n'], ['upstream.txt', 'upstream-only'], ['fork.txt', 'fork-only']]) assert.equal((await git.run(['show', resolved.treeSha + ':' + name])).out.toString(), text);
  const child = await ok(git, ['-c', 'user.name=fixture', '-c', 'user.email=fixture@example.invalid', 'commit-tree', resolved.treeSha, '-p', fork, '-p', upstream], Buffer.from('Explicit resolution\n'));
  assert.equal(await ok(git, ['rev-list', '--parents', '-n', '1', child]), `${child} ${fork} ${upstream}`); assert.equal(await ok(git, ['for-each-ref']), ''); assert.equal(existsSync(join(git.directory, '目录')), false);
}));

test('conflict Git handles exact side, explicit deletion, binary bytes and executable mode without normalization', () => local(async git => {
  const base = await commit(git, { 'a.bin': Buffer.from([0, 1]), 'b.txt': 'base', 'script.sh': 'base' });
  const upstream = await commit(git, { 'a.bin': Buffer.from([0, 2]), 'b.txt': 'upstream', 'script.sh': 'upstream' }, [base]);
  const fork = await commit(git, { 'a.bin': Buffer.from([0, 3]), 'b.txt': 'fork', 'script.sh': 'fork' }, [base]);
  const resolved = await resolveForkConflicts(git, upstream, fork, [{ path: 'a.bin', action: 'upstream' }, { path: 'b.txt', action: 'delete' }, content('script.sh', '#!/bin/sh\r\nexit 0\r\n', '100755')]);
  assert.deepEqual((await git.run(['show', resolved.treeSha + ':a.bin'])).out, Buffer.from([0, 2]));
  assert.equal((await git.run(['cat-file', '-e', resolved.treeSha + ':b.txt'])).code, 128); assert.match(await ok(git, ['ls-tree', resolved.treeSha]), /100755 blob [a-f0-9]{40}\tscript.sh/);
  assert.equal(existsSync(join(git.directory, 'script.sh')), false);
}));

test('conflict Git supports add/add and modify/delete stages and rejects selecting an absent stage', () => local(async git => {
  const base = await commit(git, { 'deleted.txt': 'base' });
  const upstream = await commit(git, { 'new.txt': 'upstream', 'deleted.txt': 'changed' }, [base]);
  const fork = await commit(git, { 'new.txt': 'fork' }, [base]);
  const read = await inspectForkConflicts(git, upstream, fork); assert.equal(read.conflicts.length, 2);
  assert.equal(read.conflicts.find(c => c.path === 'new.txt')?.base, undefined); assert.equal(read.conflicts.find(c => c.path === 'deleted.txt')?.fork, undefined);
  await assert.rejects(resolveForkConflicts(git, upstream, fork, [{ path: 'new.txt', action: 'base' }, { path: 'deleted.txt', action: 'delete' }]), fail('INVALID_FORK_CONFLICT_CHOICE'));
  const resolved = await resolveForkConflicts(git, upstream, fork, [{ path: 'new.txt', action: 'fork' }, { path: 'deleted.txt', action: 'upstream' }]);
  assert.equal((await git.run(['show', resolved.treeSha + ':new.txt'])).out.toString(), 'fork'); assert.equal((await git.run(['show', resolved.treeSha + ':deleted.txt'])).out.toString(), 'changed');
}));

test('conflict Git requires every conflict exactly once and cannot alter an unrelated file', () => local(async git => {
  const base = await commit(git, { 'a.txt': 'base', 'keep.txt': 'keep' });
  const upstream = await commit(git, { 'a.txt': 'upstream', 'keep.txt': 'keep' }, [base]), fork = await commit(git, { 'a.txt': 'fork', 'keep.txt': 'keep' }, [base]);
  for (const choices of [[], [content('other.txt', 'bad')], [content('a.txt', 'one'), content('a.txt', 'two')], [content('a.txt', 'one'), content('keep.txt', 'bad')]]) await assert.rejects(resolveForkConflicts(git, upstream, fork, choices), fail('INVALID_FORK_CONFLICT_CHOICE'));
}));

test('conflict Git validates canonical base64, path, mode and byte limits before creating candidate objects', () => local(async git => {
  const base = await commit(git, { 'a': 'base' }), upstream = await commit(git, { 'a': 'upstream' }, [base]), fork = await commit(git, { 'a': 'fork' }, [base]);
  for (const choice of [{ ...content('a', 'ok'), contentBase64: 'YQ' }, { ...content('a', 'ok'), contentBase64: 'YR==' }, { ...content('a', 'ok'), mode: '120000' }, content('../a', 'bad'), { ...content('a', 'ok'), extra: true }, content('a', 'x'.repeat(65537))]) await assert.rejects(resolveForkConflicts(git, upstream, fork, [choice as any]), fail('INVALID_FORK_CONFLICT_CHOICE'));
  await assert.rejects(inspectForkConflicts(git, base, fork), fail('FORK_CONFLICT_NOT_PRESENT'));
}));

test('conflict Git retains selected symlink and missing gitlink as inert objects and never fetches a submodule', () => local(async git => {
  const modes = { link: '120000', external: '160000' }, base = await commit(git, { link: 'base-target', external: '1'.repeat(40) }, [], modes);
  const upstream = await commit(git, { link: 'upstream-target', external: '2'.repeat(40) }, [base], modes), fork = await commit(git, { link: 'fork-target', external: '3'.repeat(40) }, [base], modes);
  const read = await inspectForkConflicts(git, upstream, fork); assert.equal(read.conflicts.find(c => c.path === 'external')?.fork?.contentBase64, undefined);
  const resolved = await resolveForkConflicts(git, upstream, fork, [{ path: 'link', action: 'upstream' }, { path: 'external', action: 'fork' }]);
  assert.match(await ok(git, ['ls-tree', resolved.treeSha]), new RegExp(`160000 commit ${'3'.repeat(40)}\\texternal`));
  assert.match(await ok(git, ['ls-tree', resolved.treeSha]), /120000 blob [a-f0-9]{40}\tlink/); assert.equal(existsSync(join(git.directory, 'link')), false); assert.equal(existsSync(join(git.directory, 'external')), false);
}));

test('conflict Git keeps repository union/custom attributes disabled during both inspect and resolve', () => local(async git => {
  const sentinel = join(git.directory, 'USER_CODE_RAN').replaceAll('\\', '/');
  await ok(git, ['config', 'merge.fixture.driver', `echo executed > '${sentinel}'`]);
  for (const driver of ['union', 'fixture']) {
    const attrs = `*.txt merge=${driver} filter=fixture text eol=lf\n`;
    const base = await commit(git, { '.gitattributes': attrs, 'a.txt': 'base\r\n' }), upstream = await commit(git, { '.gitattributes': attrs, 'a.txt': 'upstream\r\n' }, [base]), fork = await commit(git, { '.gitattributes': attrs, 'a.txt': 'fork\r\n' }, [base]);
    await ok(git, ['config', 'attr.tree', upstream]);
    const read = await inspectForkConflicts(git, upstream, fork); assert.equal(read.conflicts.length, 1);
    const resolved = await resolveForkConflicts(git, upstream, fork, [content('a.txt', 'explicit\r\n')]); assert.equal((await git.run(['show', resolved.treeSha + ':a.txt'])).out.toString(), 'explicit\r\n');
  }
  assert.equal(existsSync(sentinel), false);
}));

test('conflict Git retains full-history and object budgets rather than treating incomplete history as a conflict', () => local(async git => {
  const base = await commit(git, { a: 'base' }), upstream = await commit(git, { a: 'upstream' }, [base]), fork = await commit(git, { a: 'fork' }, [base]);
  writeFileSync(join(git.directory, 'shallow'), upstream + '\n'); await assert.rejects(inspectForkConflicts(git, upstream, fork), fail('FORK_SYNC_GIT_LIMIT'));
}));

test('conflict Git resolves directory/file paths explicitly without erasing the nonconflicting directory', () => local(async git => {
  const base = await commit(git, { keep: 'unchanged' }), upstream = await commit(git, { keep: 'unchanged', node: 'flat-file' }, [base]), fork = await commit(git, { keep: 'unchanged', 'node/child': 'nested-file' }, [base]);
  const read = await inspectForkConflicts(git, upstream, fork); assert.ok(read.conflicts.length > 0);
  const resolved = await resolveForkConflicts(git, upstream, fork, read.conflicts.map(c => ({ path: c.path, action: 'delete' })));
  assert.equal((await git.run(['show', resolved.treeSha + ':node/child'])).out.toString(), 'nested-file'); assert.equal((await git.run(['show', resolved.treeSha + ':keep'])).out.toString(), 'unchanged');
}));

test('conflict input budgets cover aggregate decoded bytes, path count and unsafe Git names', () => {
  assert.throws(() => validateForkConflictChoices(Array.from({ length: 5 }, (_, i) => content('file' + i, 'x'.repeat(65536)))), fail('INVALID_FORK_CONFLICT_CHOICE'));
  assert.throws(() => validateForkConflictChoices(Array.from({ length: 33 }, (_, i) => ({ path: 'file' + i, action: 'fork' }))), fail('INVALID_FORK_CONFLICT_CHOICE'));
  for (const path of ['.git/config', 'nested/.GIT/HEAD', '\ud800.txt', 'a\0b']) assert.throws(() => validateForkConflictChoices([content(path, 'no')]));
  assert.equal(validateForkConflictChoices([content('empty.txt', '')])[0].action, 'content');
});

test('conflict stage byte budget refuses an oversized response instead of returning a partial conflict set', () => local(async git => {
  const files = (prefix: string) => Object.fromEntries(['a', 'b', 'c'].map(p => [p, prefix + 'x'.repeat(65536 - prefix.length)]));
  const base = await commit(git, files('base')), upstream = await commit(git, files('upstream'), [base]), fork = await commit(git, files('fork'), [base]);
  await assert.rejects(inspectForkConflicts(git, upstream, fork), fail('FORK_CONFLICT_LIMIT'));
}));
