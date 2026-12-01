import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { crc32 } from 'node:zlib';
import type { FastifyInstance } from 'fastify';
import { GiteaAdapter, OAUTH_SCOPE_STRING } from './gitea';
import { PortalError } from './domain';
import { createApp } from './app';
import { publishWebChanges, validateWebChange, webWriteEnabled, publishBinaryChanges, validateBinaryChange, validateInitialBranchChange } from './web-changes';
import { BINARY_CHANGE_MAX_BYTES } from '../shared/version-lifecycle';
import { EMPTY_WEB_BASE } from '../shared/web-edit';
import { readWebZip } from './web-zip';
import { codeLanguage, highlightCode } from '../src/code-highlighting';

const origin = 'http://127.0.0.1:4180', base = 'a'.repeat(40);
const identity = { user: { id: 1, login: 'writer', name: 'Writer' }, accessToken: 'fake-web-user-token' };
const config = { giteaUrl: 'http://127.0.0.1:3980', clientId: 'fake-client', clientSecret: 'fake-secret', portalOrigin: origin };
const repository = { id: 1, owner: 'writer', name: 'repo', description: '', visibility: 'private' as const, language: '', updatedAt: '', stars: 0, defaultBranch: 'main', htmlUrl: '', topics: [], permissions: { read: true, write: true, admin: true } };
const blob = (content: string | Buffer) => { const bytes = Buffer.from(content); return createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex'); };
const input = (extra = {}) => ({ baseBranch: 'main', baseSha: base, newBranch: 'web/edit-example', message: 'Test web change', files: [{ operation: 'update', path: 'README.md', content: 'updated\r\n' }], ...extra });
const failure = (code: string, status?: number) => (error: unknown) => error instanceof PortalError && error.code === code && (status === undefined || error.status === status);
function storedZip(files: Array<{ path: string; content?: string | Buffer; mode?: number }>) {
  const local: Buffer[] = [], directory: Buffer[] = [];
  let offset = 0;
  for (const { path, content, mode } of files) {
    const name = Buffer.from(path), bytes = Buffer.from(content ?? ''), checksum = crc32(bytes);
    const header = Buffer.alloc(30), entry = Buffer.alloc(46);
    header.writeUInt32LE(0x04034b50);
    header.writeUInt16LE(20, 4); header.writeUInt16LE(0x800, 6);
    header.writeUInt32LE(checksum, 14); header.writeUInt32LE(bytes.length, 18); header.writeUInt32LE(bytes.length, 22);
    header.writeUInt16LE(name.length, 26);
    entry.writeUInt32LE(0x02014b50);
    entry.writeUInt16LE(0x314, 4); entry.writeUInt16LE(20, 6); entry.writeUInt16LE(0x800, 8);
    entry.writeUInt32LE(checksum, 16); entry.writeUInt32LE(bytes.length, 20); entry.writeUInt32LE(bytes.length, 24);
    entry.writeUInt16LE(name.length, 28);
    if (mode) entry.writeUInt32LE(mode * 65536, 38);
    entry.writeUInt32LE(offset, 42);
    local.push(header, name, bytes); directory.push(entry, name);
    offset += header.length + name.length + bytes.length;
  }
  const index = Buffer.concat(directory), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(index.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...local, index, end]);
}

test('ZIP preview preserves nested text and binary, and rejects unsafe or oversized entries atomically', async () => {
  const safe = storedZip([{ path: 'src/' }, { path: 'src/子目录/main.java', content: 'class Main {}\r\n' },
    { path: 'assets/icon.bin', content: Buffer.from([0, 255]) }]);
  assert.deepEqual((await readWebZip(safe)).files, [
    { path: 'src/子目录/main.java', bytes: 15, text: 'class Main {}\r\n' },
    { path: 'assets/icon.bin', bytes: 2, contentBase64: 'AP8=' },
  ]);
  for (const files of [
    [{ path: '../outside.txt', content: 'x' }],
    [{ path: 'docs/link', content: 'readme.md', mode: 0o120000 }],
    [{ path: 'SRC/a.ts' }, { path: 'src/b.ts' }],
    [{ path: 'docs' }, { path: 'docs/readme.md' }],
    [{ path: '.gitea/workflows/task.yml' }],
  ]) await assert.rejects(readWebZip(storedZip(files)), failure('INVALID_WEB_ZIP'));
  await assert.rejects(readWebZip(storedZip([{ path: 'large.txt', content: Buffer.alloc(49 * 1024) }])), failure('WEB_ZIP_LIMIT'));
  const corrupt = Buffer.from(safe);
  corrupt[30 + Buffer.byteLength('src/') + 30 + Buffer.byteLength('src/子目录/main.java')] ^= 1;
  await assert.rejects(readWebZip(corrupt), failure('INVALID_WEB_ZIP'));
});

test('empty initialization requires an explicit empty base and a create-only batch', () => {
  const valid = { baseBranch: 'main', baseSha: EMPTY_WEB_BASE, message: 'first', confirm: true,
    files: [{ operation: 'create', path: 'src/hello.py', content: 'print(1)\n' }] };
  assert.equal(validateInitialBranchChange(valid).baseSha, EMPTY_WEB_BASE);
  assert.throws(() => validateInitialBranchChange({ ...valid, baseSha: base }), failure('INVALID_CHANGE'));
  assert.throws(() => validateInitialBranchChange({ ...valid, files: [{ ...valid.files[0], operation: 'update' }] }), failure('INVALID_CHANGE'));
});

test('source highlighting resolves fallback filenames and renders colored tokens', async () => {
  for (const [path, language, content] of [
    ['Main.java', 'java', 'public class Main {}'],
    ['main.cpp', 'cpp', 'int main() { return 0; }'],
    ['test.c', 'c', 'int main() { return 0; }'],
    ['main.py', 'python', 'def main(): return 1'],
    ['main.js', 'javascript', 'const main = 1;'],
    ['main.go', 'go', 'package main'],
  ] as const) {
    assert.equal(codeLanguage('Text', path), language);
    const tokens = await highlightCode(content, language, 'light');
    assert.ok(tokens.flat().length > 1 && tokens.flat().some(token => token.color));
  }
  assert.equal(codeLanguage('C++'), 'cpp');
  assert.equal(codeLanguage('text', 'README.txt'), undefined);
});
type Entry = { path: string; type: string; mode: string; sha: string; size?: number };

function fixture() {
  const calls: Array<{ path: string; method: string; body: any }> = [], branches = new Map([['main', base]]), blobs = new Map<string, Buffer>();
  const entry = (path: string, content: string | Buffer, mode = '100644'): Entry => { const bytes = Buffer.from(content), sha = blob(bytes); blobs.set(sha, bytes); return { path, type: mode === '160000' ? 'commit' : 'blob', mode, sha, size: bytes.length }; };
  const original = [entry('README.md', 'original\r\n'), entry('remove.txt', 'remove me\n'), entry('link', 'README.md', '120000'), entry('module', 'submodule', '160000')];
  const trees = new Map<string, Entry[]>(), commits = new Map<string, { sha: string; commit: { tree: { sha: string } }; parents: Array<{ sha: string }> }>();
  let sequence = 0;
  const commit = (sha: string, entries: Entry[], parents: string[]) => { const tree = createHash('sha1').update(JSON.stringify(entries)).digest('hex'); trees.set(tree, structuredClone(entries)); commits.set(sha, { sha, commit: { tree: { sha: tree } }, parents: parents.map(sha => ({ sha })) }); };
  commit(base, original, []);
  const state = { writable: true, readable: true, accessCalls: 0, hook: undefined as undefined | ((path: string, init?: RequestInit) => Response | undefined | Promise<Response | undefined>) };
  const fetcher: typeof fetch = async (url, init) => {
    const parsed = new URL(String(url)), path = parsed.pathname, method = init?.method || 'GET', body = init?.body && path !== '/login/oauth/access_token' ? JSON.parse(String(init.body)) : undefined;
    calls.push({ path, method, body });
    const overridden = await state.hook?.(path, init); if (overridden) return overridden;
    if (path === '/login/oauth/access_token') return Response.json({ access_token: identity.accessToken, expires_in: 3600, token_type: 'bearer', scope: OAUTH_SCOPE_STRING });
    assert.equal(new Headers(init?.headers).get('authorization'), `Bearer ${identity.accessToken}`);
    if (path === '/api/v1/user') return Response.json({ id: 1, login: 'writer' });
    if (path === '/api/v1/repositories/1') return state.readable ? Response.json({ id: 1, owner: { login: 'writer' }, name: 'repo', private: true, default_branch: 'main', permissions: { pull: true, push: state.writable, admin: true } }) : new Response(null, { status: 404 });
    if (path.startsWith('/api/v1/repositories/')) return new Response(null, { status: 404 });
    const suffix = path.replace('/api/v1/repos/writer/repo', '');
    if (suffix.startsWith('/branches/') && method === 'GET') { const name = decodeURIComponent(suffix.slice('/branches/'.length)), sha = branches.get(name); return sha ? Response.json({ name, commit: { id: sha } }) : new Response(null, { status: 404 }); }
    if (suffix.startsWith('/git/commits/')) { const data = commits.get(suffix.split('/').at(-1)!); return data ? Response.json(data) : new Response(null, { status: 404 }); }
    if (suffix.startsWith('/git/trees/')) { const entries = trees.get(suffix.split('/').at(-1)!); assert.ok(entries); return Response.json({ tree: entries, truncated: false, total_count: entries.length }); }
    if (suffix.startsWith('/git/blobs/')) { const bytes = blobs.get(suffix.split('/').at(-1)!); assert.ok(bytes); return Response.json({ content: bytes.toString('base64'), encoding: 'base64', size: bytes.length }); }
    if (suffix === '/branches' && method === 'POST') {
      if (branches.has(body.new_branch_name)) return new Response(null, { status: 409 });
      assert.ok(commits.has(body.old_ref_name)); branches.set(body.new_branch_name, body.old_ref_name);
      return Response.json({ name: body.new_branch_name, commit: { id: body.old_ref_name } }, { status: 201 });
    }
    if (suffix === '/contents' && method === 'POST') {
      assert.equal(body.force_push, false); assert.equal(body.new_branch, undefined); assert.equal(body.author, undefined); assert.equal(body.committer, undefined);
      const parent = branches.get(body.branch)!; assert.ok(parent); const entries = structuredClone(trees.get(commits.get(parent)!.commit.tree.sha)!);
      for (const change of body.files) {
        const index = entries.findIndex(entry => entry.path === change.path);
        if (change.operation === 'create') { assert.equal(index, -1); entries.push(entry(change.path, Buffer.from(change.content, 'base64'))); }
        else { assert.equal(change.sha, entries[index].sha); if (change.operation === 'delete') entries.splice(index, 1); else entries[index] = entry(change.path, Buffer.from(change.content, 'base64'), entries[index].mode); }
      }
      const sha = createHash('sha1').update(`commit-${++sequence}`).digest('hex'); commit(sha, entries, [parent]); branches.set(body.branch, sha);
      return Response.json({ commit: { sha } }, { status: 201 });
    }
    throw new Error(`Unexpected fixture request: ${method} ${path}`);
  };
  const adapter = new GiteaAdapter(config, fetcher);
  const access = async () => { state.accessCalls++; if (!state.readable) throw new PortalError(404, 'NOT_FOUND', 'Unavailable'); return { identity, repo: { ...repository, permissions: { ...repository.permissions, write: state.writable } } }; };
  return { adapter, fetcher, access, state, calls, branches, trees, commits, blobs, original };
}

test('web change input is strict, Unicode-safe, bounded and never accepts commands or identity overrides', () => {
  assert.equal(validateWebChange(input()).files[0].path, 'README.md');
  assert.equal(validateWebChange(input({ files: [{ operation: 'create', path: 'docs/设计 说明.md', content: '\uFEFF你好\r\n' }] })).files.length, 1);
  for (const path of ['../x', '/x', 'a\\b', 'a//b', '.Git/config', 'a/.git/hooks/x', '.github/workflows/ci.yml', '.GITEA/WORKFLOWS/ci.yml', '.forgejo/workflows/ci.yml', '.gitmodules', 'a/NUL.txt', 'a./b', 'a:b', 'x\0y']) assert.throws(() => validateWebChange(input({ files: [{ operation: 'create', path, content: 'x' }] })), failure('INVALID_CHANGE'), path);
  for (const extra of [{ force_push: true }, { author: {} }, { files: [] }, { files: [{ operation: 'update', path: 'README.md', content: '\ud800' }] }, { files: [{ operation: 'create', path: 'x', content: 'x\0y' }] }, { files: [{ operation: 'delete', path: 'x', content: 'x' }] }, { files: [{ operation: 'upload', path: 'x', content: 'x' }] }, { newBranch: 'main' }, { newBranch: 'HEAD' }, { newBranch: 'feature/.bad' }, { newBranch: 'feature.lock' }, { newBranch: 'refs/heads/feature' }, { newBranch: 'bad\ud800' }, { baseSha: 'short' }, { message: ' ' }, { message: '\ud800' }]) assert.throws(() => validateWebChange(input(extra)));
  for (const files of [[{ operation: 'create', path: 'A.txt', content: 'a' }, { operation: 'create', path: 'a.txt', content: 'b' }], [{ operation: 'create', path: 'a', content: 'a' }, { operation: 'create', path: 'a/b', content: 'b' }]]) assert.throws(() => validateWebChange(input({ files })), failure('INVALID_CHANGE'));
  assert.throws(() => validateWebChange(input({ files: [{ operation: 'create', path: 'x', content: '你'.repeat(17000) }] })), failure('CHANGE_TOO_LARGE', 413));
  assert.throws(() => validateWebChange(input({ files: Array.from({ length: 5 }, (_, n) => ({ operation: 'create', path: `${n}.txt`, content: 'x'.repeat(48 * 1024) })) })), failure('CHANGE_TOO_LARGE', 413));
  assert.throws(() => validateWebChange(input({ files: Array.from({ length: 9 }, (_, n) => ({ operation: 'create', path: `${n}.txt`, content: '' })) })), failure('INVALID_CHANGE'));
  assert.throws(() => validateWebChange(input({ files: [{ operation: 'create', path: 'Dir/a', content: 'a' }, { operation: 'create', path: 'dir/b', content: 'b' }] })), failure('INVALID_CHANGE'));
});

test('web writes are opt-in and malformed enable flags fail closed', () => {
  assert.equal(webWriteEnabled({}), false); assert.equal(webWriteEnabled({ WEB_WRITE_ENABLED: 'false' }), false); assert.equal(webWriteEnabled({ WEB_WRITE_ENABLED: 'true' }), true);
  assert.throws(() => webWriteEnabled({ WEB_WRITE_ENABLED: 'yes' }));
});
test('binary changes require canonical bounded base64 and explicit confirmation without widening text writes', () => {
  const raw = input({ files: [{ operation: 'create', path: 'data.bin', contentBase64: 'AP+A' }], confirm: true });
  assert.equal(validateBinaryChange(raw).files[0].path, 'data.bin');
  for (const contentBase64 of ['A', 'AA', 'AA= ', 'AA==\n', 'AB==', 'data:application/octet-stream;base64,AA==']) assert.throws(() => validateBinaryChange({ ...raw, files: [{ operation: 'create', path: 'data.bin', contentBase64 }] }));
  assert.throws(() => validateBinaryChange({ ...raw, confirm: false }));
  assert.throws(() => validateBinaryChange({ ...raw, files: [{ operation: 'create', path: '.git/config', contentBase64: '' }] }));
  assert.throws(() => validateWebChange(raw), failure('INVALID_CHANGE'));
});
test('binary validation accepts exactly 100 MB and rejects a byte over either decoded budget', () => {
  assert.equal(BINARY_CHANGE_MAX_BYTES, 100_000_000);
  const atLimit = 'AAAA'.repeat(Math.floor(BINARY_CHANGE_MAX_BYTES / 3)) + 'AA==';
  const file = { operation: 'create', path: 'data.bin', contentBase64: atLimit };
  const raw = input({ confirm: true, files: [file] });
  assert.equal(validateBinaryChange(raw).files.length, 1);
  assert.throws(() => validateBinaryChange({ ...raw, files: [{ ...file, contentBase64: atLimit.slice(0, -4) + 'AAA=' }] }), failure('CHANGE_TOO_LARGE', 413));
  assert.throws(() => validateBinaryChange({ ...raw, files: [file, { ...file, path: 'extra.bin', contentBase64: 'AA==' }] }), failure('CHANGE_TOO_LARGE', 413));
});
test('binary upload/update/delete reuses the atomic pinned commit and exact tree/mode checks', async () => {
  const f = fixture(), raw = input({ confirm: true, files: [{ operation: 'create', path: 'data.bin', contentBase64: 'AP+ADQo=' }, { operation: 'update', path: 'README.md', contentBase64: 'AP8=' }, { operation: 'delete', path: 'remove.txt' }] });
  const result = await publishBinaryChanges(f.adapter, raw, f.access); assert.equal(f.branches.get('main'), base);
  const native = f.calls.filter(c => c.method === 'POST'); assert.equal(native.length, 2); assert.equal(native[1].body.files[0].content, 'AP+ADQo='); assert.equal(result.files.length, 3);
  const second = await publishBinaryChanges(f.adapter, { ...raw, baseBranch: result.branch, baseSha: result.commitSha, newBranch: 'binary/next', files: [{ operation: 'update', path: 'data.bin', contentBase64: '/wAB' }] }, f.access); assert.notEqual(second.commitSha, result.commitSha);
});
test('binary upload rejects no-op, source aliases and old binary via the text API; lost binary receipt never retries', async () => {
  const f = fixture(), raw = input({ confirm: true, files: [{ operation: 'create', path: 'data.bin', contentBase64: 'AP8=' }] });
  const result = await publishBinaryChanges(f.adapter, raw, f.access);
  await assert.rejects(publishWebChanges(f.adapter, { ...input(), baseBranch: result.branch, baseSha: result.commitSha, newBranch: 'text/no-binary', files: [{ operation: 'update', path: 'data.bin', content: 'text' }] }, f.access), failure('UNSUPPORTED_EDIT'));
  await assert.rejects(publishBinaryChanges(f.adapter, { ...raw, baseBranch: result.branch, baseSha: result.commitSha, newBranch: 'binary/noop', files: [{ operation: 'update', path: 'data.bin', contentBase64: 'AP8=' }] }, f.access), failure('NO_CHANGES'));
  f.state.hook = (path, init) => { if (path.endsWith('/contents') && init?.method === 'POST') throw Error('lost binary reply'); };
  await assert.rejects(publishBinaryChanges(f.adapter, { ...raw, newBranch: 'binary/unknown' }, f.access), failure('WRITE_OUTCOME_UNKNOWN'));
  assert.equal(f.calls.filter(c => c.path.endsWith('/contents') && c.method === 'POST').length, 2);
});

test('web write creates one pinned branch and atomic Unicode update/create/delete, never touching main', async () => {
  const f = fixture();
  const request = validateWebChange(input({ files: [{ operation: 'update', path: 'README.md', content: '\uFEFFupdated\r\n' }, { operation: 'delete', path: 'remove.txt' }, { operation: 'create', path: 'docs/设计 说明.md', content: '你好\n' }] }));
  const result = await publishWebChanges(f.adapter, request, f.access);
  assert.equal(f.branches.get('main'), base); assert.equal(f.branches.get(request.newBranch), result.commitSha); assert.equal(result.baseSha, base);
  const writes = f.calls.filter(call => call.method === 'POST'); assert.equal(writes.length, 2);
  assert.deepEqual(writes[0].body, { new_branch_name: request.newBranch, old_ref_name: base });
  assert.equal(writes[1].body.files[0].sha, blob('original\r\n')); assert.equal(Buffer.from(writes[1].body.files[0].content, 'base64').toString(), '\uFEFFupdated\r\n');
  assert.deepEqual(result.files, request.files.map(({ operation, path }) => ({ operation, path }))); assert.ok(f.state.accessCalls >= 3);
});

test('read-only, empty and inaccessible repositories cannot write', async () => {
  const f = fixture(); f.state.writable = false;
  await assert.rejects(publishWebChanges(f.adapter, validateWebChange(input()), f.access), failure('INSUFFICIENT_PERMISSION', 403));
  await assert.rejects(publishWebChanges(f.adapter, validateWebChange(input()), async () => ({ identity, repo: { ...repository, empty: true } })), failure('UNSUPPORTED_EDIT', 422));
  await assert.rejects(publishWebChanges(f.adapter, validateWebChange(input()), async () => ({ identity, repo: { ...repository, archived: true } })), failure('REPOSITORY_READ_ONLY', 422));
  f.state.readable = false; await assert.rejects(publishWebChanges(f.adapter, validateWebChange(input()), f.access), failure('NOT_FOUND', 404));
  assert.equal(f.calls.filter(call => call.method === 'POST').length, 0);
});

test('stale base and pre-existing target are rejected without remote writes', async () => {
  const f = fixture(); f.branches.set('main', 'b'.repeat(40));
  await assert.rejects(publishWebChanges(f.adapter, validateWebChange(input()), f.access), failure('STALE_BASE', 409));
  f.branches.set('main', base); f.branches.set('web/edit-example', base);
  await assert.rejects(publishWebChanges(f.adapter, validateWebChange(input()), f.access), failure('BRANCH_EXISTS', 409));
  assert.equal(f.calls.filter(call => call.method === 'POST').length, 0);
});

test('a base advance during binary preparation rejects before creating a branch', async () => {
  const f = fixture(), moved = 'b'.repeat(40);
  f.state.hook = path => { if (path.includes('/git/trees/')) f.branches.set('main', moved); };
  const payload = input({ confirm: true, files: [{ operation: 'update', path: 'README.md', contentBase64: 'AA==' }] });
  await assert.rejects(publishBinaryChanges(f.adapter, payload, f.access), failure('STALE_BASE', 409));
  assert.equal(f.calls.filter(call => call.method === 'POST').length, 0);
  assert.deepEqual([...f.branches], [['main', moved]]);
});

test('binary, links, submodules, missing edits, case aliases and file ancestors fail before branch creation', async () => {
  for (const files of [[{ operation: 'update', path: 'link', content: 'x' }], [{ operation: 'delete', path: 'module' }], [{ operation: 'update', path: 'missing.txt', content: 'x' }], [{ operation: 'create', path: 'readme.md', content: 'x' }], [{ operation: 'create', path: 'link/child.txt', content: 'x' }], [{ operation: 'create', path: 'README.md', content: 'x' }]]) {
    const f = fixture(); await assert.rejects(publishWebChanges(f.adapter, validateWebChange(input({ files })), f.access), (e: unknown) => e instanceof PortalError && e.status === 422); assert.equal(f.calls.filter(call => call.method === 'POST').length, 0);
  }
  for (const bytes of [Buffer.from([0, 1]), Buffer.from([0xff]), Buffer.alloc(48 * 1024 + 1, 65)]) {
    const f = fixture(), item = f.original[0]; const old = item.sha; f.blobs.set(old, bytes);
    f.state.hook = path => path.endsWith(`/git/blobs/${old}`) ? Response.json({ encoding: 'base64', content: bytes.toString('base64'), size: bytes.length }) : undefined;
    await assert.rejects(publishWebChanges(f.adapter, validateWebChange(input()), f.access)); assert.equal(f.calls.filter(call => call.method === 'POST').length, 0);
  }
});

test('no-op changes, incomplete trees and cumulative old-file budgets do not create branches', async () => {
  const f = fixture(); await assert.rejects(publishWebChanges(f.adapter, validateWebChange(input({ files: [{ operation: 'update', path: 'README.md', content: 'original\r\n' }] })), f.access), failure('NO_CHANGES', 422));
  f.state.hook = path => path.includes('/git/trees/') ? Response.json({ tree: f.original, truncated: true, total_count: 1001 }) : undefined;
  await assert.rejects(publishWebChanges(f.adapter, validateWebChange(input()), f.access), failure('UNSUPPORTED_EDIT', 422));
  assert.equal(f.calls.filter(call => call.method === 'POST').length, 0);
  const large = fixture(), entries = large.trees.get(large.commits.get(base)!.commit.tree.sha)!, bytes = Buffer.alloc(48 * 1024, 65), sha = blob(bytes);
  large.blobs.set(sha, bytes);
  const files = Array.from({ length: 5 }, (_, index) => { const path = `old-${index}.txt`; entries.push({ path, type: 'blob', mode: '100644', sha, size: bytes.length }); return { operation: 'delete', path }; });
  await assert.rejects(publishWebChanges(large.adapter, validateWebChange(input({ files })), large.access), failure('CHANGE_TOO_LARGE', 413));
  assert.equal(large.calls.filter(call => call.method === 'POST').length, 0);
});

test('moving base after branch creation never changes the pinned parent or overwrites main', async () => {
  const f = fixture(); let branchMade = false;
  f.state.hook = (path, init) => { if (path.endsWith('/branches') && init?.method === 'POST') branchMade = true; if (branchMade && path.includes('/branches/web')) f.branches.set('main', 'b'.repeat(40)); return undefined; };
  const result = await publishWebChanges(f.adapter, validateWebChange(input()), f.access);
  assert.equal(f.branches.get('main'), 'b'.repeat(40)); assert.equal(f.commits.get(result.commitSha)!.parents[0].sha, base);
});

test('two simultaneous same-name submissions cannot both commit or overwrite the winner', async () => {
  const f = fixture(), request = validateWebChange(input());
  const results = await Promise.allSettled([publishWebChanges(f.adapter, request, f.access), publishWebChanges(f.adapter, request, f.access)]);
  assert.equal(results.filter(result => result.status === 'fulfilled').length, 1);
  const loser = results.find(result => result.status === 'rejected') as PromiseRejectedResult; assert.equal(loser.reason.status, 409);
  assert.equal(f.calls.filter(call => call.path.endsWith('/contents') && call.method === 'POST').length, 1); assert.equal(f.branches.get('main'), base);
});

test('revocation after branch creation stops before file writes and leaves only the known empty branch', async () => {
  const f = fixture(); f.state.hook = (path, init) => { if (path.endsWith('/branches') && init?.method === 'POST') f.state.writable = false; return undefined; };
  await assert.rejects(publishWebChanges(f.adapter, validateWebChange(input()), f.access), failure('INSUFFICIENT_PERMISSION', 403));
  assert.equal(f.branches.get('web/edit-example'), base); assert.equal(f.calls.filter(call => call.path.endsWith('/contents')).length, 0);
});

test('new branch moved by another writer before submission is never overwritten', async () => {
  const f = fixture(); let created = false;
  f.state.hook = (path, init) => {
    if (path.endsWith('/branches') && init?.method === 'POST') created = true;
    if (created && path.includes('/branches/web')) return Response.json({ name: 'web/edit-example', commit: { id: 'c'.repeat(40) } });
    return undefined;
  };
  await assert.rejects(publishWebChanges(f.adapter, validateWebChange(input()), f.access), failure('WRITE_CONFLICT', 409));
  assert.equal(f.calls.filter(call => call.path.endsWith('/contents')).length, 0);
});

test('UTF-8 BOM and executable mode are preserved while directory case aliases are rejected', async () => {
  const f = fixture(), original = f.trees.get(f.commits.get(base)!.commit.tree.sha)![0], bytes = Buffer.from('\uFEFFold\r\n');
  original.sha = blob(bytes); original.size = bytes.length; original.mode = '100755'; f.blobs.set(original.sha, bytes);
  const result = await publishWebChanges(f.adapter, input(), f.access);
  assert.equal(f.trees.get(f.commits.get(result.commitSha)!.commit.tree.sha)!.find(entry => entry.path === 'README.md')!.mode, '100755');
  const other = fixture(); other.trees.get(other.commits.get(base)!.commit.tree.sha)!.push({ path: 'Dir', type: 'tree', mode: '040000', sha: 'e'.repeat(40) });
  await assert.rejects(publishWebChanges(other.adapter, input({ files: [{ operation: 'create', path: 'dir/new.txt', content: 'x' }] }), other.access), failure('UNSUPPORTED_EDIT', 422));
  assert.equal(other.calls.filter(call => call.method === 'POST').length, 0);
});

test('audit failure blocks pre-write or marks post-write uncertain; audit contains no file text', async () => {
  const before = fixture();
  await assert.rejects(publishWebChanges(before.adapter, input(), before.access, () => { throw new Error('audit unavailable'); }));
  assert.equal(before.calls.filter(call => call.method === 'POST').length, 0);
  const after = fixture(), events: unknown[][] = [];
  await assert.rejects(publishWebChanges(after.adapter, input(), after.access, (...event) => { events.push(event); if (event[0] === 'web.change.created') throw new Error('audit unavailable'); }), failure('WRITE_OUTCOME_UNKNOWN', 503));
  assert.equal(after.calls.filter(call => call.path.endsWith('/contents')).length, 1);
  assert.ok(events.some(event => event[0] === 'web.change.uncertain')); assert.ok(!JSON.stringify(events).includes('updated'));
});

test('untrusted branch creation outcomes never trigger retry, cleanup or file writes', async () => {
  for (const outcome of ['timeout', 'redirect', 'wrong-sha', 'denied', 'validation'] as const) {
    const f = fixture(); f.state.hook = (path, init) => {
      if (!path.endsWith('/branches') || init?.method !== 'POST') return undefined;
      if (outcome === 'timeout') throw new Error('fake upstream secret must not leak');
      if (outcome === 'redirect') return new Response(null, { status: 302, headers: { location: 'https://untrusted.invalid' } });
      if (outcome === 'denied' || outcome === 'validation') return new Response('fake detail never exposed', { status: outcome === 'denied' ? 403 : 422 });
      return Response.json({ name: 'web/edit-example', commit: { id: 'b'.repeat(40) } }, { status: 201 });
    };
    await assert.rejects(publishWebChanges(f.adapter, validateWebChange(input()), f.access), failure('WRITE_OUTCOME_UNKNOWN', 503));
    assert.equal(f.calls.filter(call => call.method === 'POST').length, 1); assert.equal(f.calls.filter(call => call.method === 'DELETE').length, 0);
  }
});

test('contents failure or timeout is unknown, never retried or reported successful', async () => {
  for (const status of [0, 403, 422, 500]) {
    const f = fixture(); f.state.hook = (path, init) => { if (path.endsWith('/contents') && init?.method === 'POST') { if (!status) throw new Error('timeout fake-secret'); return new Response('fake secret response', { status }); } return undefined; };
    await assert.rejects(publishWebChanges(f.adapter, validateWebChange(input()), f.access), error => failure('WRITE_OUTCOME_UNKNOWN', 503)(error) && !(error as Error).message.includes('secret'));
    assert.equal(f.calls.filter(call => call.path.endsWith('/contents')).length, 1); assert.equal(f.branches.get('main'), base); assert.equal(f.branches.get('web/edit-example'), base);
  }
});

test('unexpected parent, output tree, advanced target or forged contents response fails closed', async () => {
  for (const variant of ['parent', 'tree', 'head', 'sha'] as const) {
    const f = fixture(); let written = false;
    f.state.hook = (path, init) => {
      if (path.endsWith('/contents') && init?.method === 'POST') { written = true; if (variant === 'sha') return Response.json({ commit: { sha: '../not-sha' } }, { status: 201 }); }
      if (written && path.includes('/git/commits/')) { const data = f.commits.get(path.split('/').at(-1)!); if (variant === 'parent' && data) return Response.json({ ...data, parents: [{ sha: 'c'.repeat(40) }] }); }
      if (written && path.includes('/git/trees/') && variant === 'tree') return Response.json({ tree: f.original, truncated: false, total_count: f.original.length });
      if (written && path.includes('/branches/web') && variant === 'head') return Response.json({ name: 'web/edit-example', commit: { id: 'c'.repeat(40) } });
      return undefined;
    };
    await assert.rejects(publishWebChanges(f.adapter, validateWebChange(input()), f.access), failure('WRITE_OUTCOME_UNKNOWN', 503));
    assert.equal(f.calls.filter(call => call.method === 'DELETE').length, 0); assert.equal(f.branches.get('main'), base);
  }
});

async function portal(t: { after(fn: () => Promise<unknown>): void }, enabled = 'true', env: NodeJS.ProcessEnv = {}) {
  const f = fixture(), app = await createApp({ env: { MODE: 'gitea', NODE_ENV: 'test', PORTAL_ORIGIN: origin, GITEA_URL: config.giteaUrl, GITEA_CLIENT_ID: config.clientId, GITEA_CLIENT_SECRET: config.clientSecret, WEB_WRITE_ENABLED: enabled, ...env }, fetch: f.fetcher, staticRoot: false }); t.after(() => app.close());
  const cookie = (res: { headers: Record<string, unknown> }) => String(res.headers['set-cookie']).split(';')[0];
  const begin = await app.inject('/auth/login'), state = new URL(String(begin.headers.location)).searchParams.get('state');
  const finish = await app.inject({ url: `/auth/callback?code=fake&state=${state}`, headers: { cookie: cookie(begin) } }); assert.equal(finish.statusCode, 302);
  const me = await app.inject({ url: '/api/portal/v1/me', headers: { cookie: cookie(finish) } });
  return { ...f, app, headers: { cookie: cookie(finish), origin, 'x-csrf-token': me.json().csrfToken } };
}
test('binary route is independently gated, own-session/CSRF bound, strict and still denies revoked writes', async t => {
  const url = '/api/portal/v1/repos/1/binary-changes', payload = input({ confirm: true, files: [{ operation: 'create', path: 'upload.bin', contentBase64: 'AP8=' }] });
  const disabled = await portal(t); assert.equal((await disabled.app.inject({ method: 'POST', url, headers: disabled.headers, payload })).statusCode, 503);
  const f = await portal(t, 'true', { WEB_BINARY_WRITE_ENABLED: 'true' });
  assert.equal((await f.app.inject({ method: 'POST', url, headers: { ...f.headers, 'x-csrf-token': 'bad' }, payload })).statusCode, 403);
  assert.equal((await f.app.inject({ method: 'POST', url: url + '?force=true', headers: f.headers, payload })).statusCode, 400);
  f.state.writable = false; assert.equal((await f.app.inject({ method: 'POST', url, headers: f.headers, payload })).statusCode, 403); f.state.writable = true;
  const result = await f.app.inject({ method: 'POST', url, headers: f.headers, payload }); assert.equal(result.statusCode, 201, result.body); assert.equal(result.headers['cache-control'], 'no-store, private');
});
test('upload reconciliation only confirms the exact direct child tree and never writes upstream', async t => {
  const f = await portal(t, 'true', { WEB_BINARY_WRITE_ENABLED: 'true' });
  const url = '/api/portal/v1/repos/1/changes/reconcile';
  const bytes = Buffer.from([0, 255]);
  const payload = { branch: 'web/edit-example', baseSha: base, files: [{ operation: 'update', path: 'README.md', blobSha: blob(bytes) }] };
  const check = (data: object = payload) => f.app.inject({ method: 'POST', url, headers: f.headers, payload: data });
  assert.deepEqual((await check()).json(), { branch: payload.branch, baseSha: base, state: 'unknown', commitSha: null });
  f.branches.set(payload.branch, base);
  assert.equal((await check()).json().state, 'unknown');
  f.branches.delete(payload.branch);
  const originalFetcher = f.fetcher;
  let loseReply = true;
  const adapter = new GiteaAdapter(config, async (url, init) => {
    const response = await originalFetcher(url, init);
    if (loseReply && init?.method === 'POST' && new URL(String(url)).pathname.endsWith('/contents')) {
      loseReply = false; throw Error('Lost response after fixture committed');
    }
    return response;
  });
  await assert.rejects(publishBinaryChanges(adapter, input({ confirm: true, files: [{ operation: 'update', path: 'README.md', contentBase64: bytes.toString('base64') }] }), f.access), failure('WRITE_OUTCOME_UNKNOWN', 503));
  const head = f.branches.get(payload.branch)!;
  const commitsBefore = f.calls.filter(call => call.method === 'POST').length;
  f.state.writable = false;
  assert.deepEqual((await check()).json(), { branch: payload.branch, baseSha: base, state: 'confirmed', commitSha: head });
  assert.equal((await check({ ...payload, files: [{ ...payload.files[0], blobSha: blob('other bytes') }] })).json().state, 'unknown');
  assert.equal((await check({ ...payload, files: [payload.files[0], payload.files[0]] })).statusCode, 400);
  const commit = f.commits.get(head)!;
  const tree = f.trees.get(commit.commit.tree.sha)!;
  tree.push({ path: 'extra.txt', sha: blob('unrelated'), type: 'blob', mode: '100644' });
  assert.equal((await check()).json().state, 'unknown');
  tree.pop();
  commit.parents.push({ sha: base });
  assert.equal((await check()).json().state, 'unknown');
  commit.parents.pop();
  f.state.hook = path => path.includes('/git/trees/') ? Response.json({ tree, truncated: false }) : undefined;
  assert.equal((await check()).json().state, 'unknown');
  f.state.hook = undefined;
  assert.equal(f.calls.filter(call => call.method === 'POST').length, commitsBefore);
  assert.equal(f.branches.get('main'), base);
  assert.equal((await f.app.inject({ method: 'POST', url, headers: { ...f.headers, 'x-csrf-token': 'bad' }, payload })).statusCode, 403);
  f.state.readable = false;
  assert.equal((await check()).statusCode, 404);
  f.state.readable = true;
  let loggedOut = false;
  f.state.hook = async path => {
    if (!loggedOut && path.includes('/git/trees/')) {
      loggedOut = true;
      await f.app.inject({ method: 'POST', url: '/auth/logout', headers: f.headers });
    }
  };
  assert.equal((await check()).statusCode, 401);
  assert.ok(loggedOut);
  assert.equal(f.calls.filter(call => call.method === 'POST').length, commitsBefore);
});

test('ZIP preview requires write access and CSRF, and preview alone leaves Git unchanged', async t => {
  const f = await portal(t, 'true');
  const url = '/api/portal/v1/repos/1/zip-preview';
  const payload = storedZip([{ path: 'src/sample.py', content: 'print(1)\n' }]);
  const headers = { ...f.headers, 'content-type': 'application/zip' };
  assert.equal((await f.app.inject({ method: 'POST', url, headers: { ...headers, 'x-csrf-token': 'bad' }, payload })).statusCode, 403);
  f.state.writable = false;
  assert.equal((await f.app.inject({ method: 'POST', url, headers, payload })).statusCode, 403);
  f.state.writable = true;
  const preview = await f.app.inject({ method: 'POST', url, headers, payload });
  assert.equal(preview.statusCode, 200, preview.body);
  assert.deepEqual(preview.json().files, [{ path: 'src/sample.py', bytes: 9, text: 'print(1)\n' }]);
  assert.equal(f.calls.some(call => call.method === 'POST' && call.path.startsWith('/api/v1/repos/')), false);
  const initialized = await f.app.inject({ method: 'POST', url: '/api/portal/v1/repos/1/changes/initial', headers: f.headers,
    payload: { baseBranch: 'main', baseSha: EMPTY_WEB_BASE, message: 'initial', confirm: true, files: [{ operation: 'create', path: 'src/new.py', content: 'print(2)' }] } });
  assert.equal(initialized.json().error.code, 'STALE_BASE');
});
test('binary route can write documents above the old HTTP limit without reading old blob contents', async t => {
  const f = await portal(t, 'true', { WEB_BINARY_WRITE_ENABLED: 'true' });
  const url = '/api/portal/v1/repos/1/binary-changes', document = Buffer.alloc(1024 * 1024, 42);
  const payload = input({ confirm: true, files: [{ operation: 'update', path: 'README.md', contentBase64: document.toString('base64') }] });
  const result = await f.app.inject({ method: 'POST', url, headers: f.headers, payload });
  assert.equal(result.statusCode, 201, result.body);
  assert.ok(f.blobs.get(blob(document))?.equals(document));
  assert.ok(!f.calls.some(call => call.path.includes('/git/blobs/')));
  assert.equal(f.branches.get('main'), base);
});
test('binary validation observes logout before dispatch; a write already dispatched is unknown, not retried', async t => {
  for (const late of [false, true]) {
    const f = await portal(t, 'true', { WEB_BINARY_WRITE_ENABLED: 'true' }); let revoked = false;
    f.state.hook = async (path, init) => { if (!revoked && (late ? path.endsWith('/contents') && init?.method === 'POST' : path.includes('/git/trees/'))) { revoked = true; await f.app.inject({ method: 'POST', url: '/auth/logout', headers: f.headers }); } };
    const result = await f.app.inject({ method: 'POST', url: '/api/portal/v1/repos/1/binary-changes', headers: f.headers, payload: input({ confirm: true, files: [{ operation: 'create', path: 'late.bin', contentBase64: 'AP8=' }] }) });
    assert.equal(result.statusCode, late ? 503 : 401, result.body); if (late) assert.equal(result.json().error.code, 'WRITE_OUTCOME_UNKNOWN');
    assert.equal(f.calls.filter(c => c.path.endsWith('/contents') && c.method === 'POST').length, late ? 1 : 0);
  }
});

test('web change route reuses OAuth/session/CSRF, returns 201 and ignores no permission checks', async t => {
  const f = await portal(t); const res = await f.app.inject({ method: 'POST', url: '/api/portal/v1/repos/1/changes', headers: f.headers, payload: input() });
  assert.equal(res.statusCode, 201, res.body); assert.equal(res.json().baseSha, base); assert.equal(res.headers['cache-control'], 'no-store, private');
  assert.ok(!res.body.includes(identity.accessToken)); assert.equal(f.branches.get('main'), base);
});

test('web change route rejects anonymous, cross-origin, read-only, revoked and cross-repo writes', async t => {
  const f = await portal(t), url = '/api/portal/v1/repos/1/changes';
  const anon = await f.app.inject('/api/portal/v1/me'), anonCookie = String(anon.headers['set-cookie']).split(';')[0];
  assert.equal((await f.app.inject({ method: 'POST', url, headers: { cookie: anonCookie, origin, 'x-csrf-token': anon.json().csrfToken }, payload: input() })).statusCode, 401);
  assert.equal((await f.app.inject({ method: 'POST', url, headers: { ...f.headers, origin: 'https://evil.invalid' }, payload: input() })).statusCode, 403);
  assert.equal((await f.app.inject({ method: 'POST', url, headers: { ...f.headers, 'x-csrf-token': 'wrong' }, payload: input() })).statusCode, 403);
  f.state.writable = false; assert.equal((await f.app.inject({ method: 'POST', url, headers: f.headers, payload: input() })).statusCode, 403);
  f.state.readable = false; assert.equal((await f.app.inject({ method: 'POST', url, headers: f.headers, payload: input() })).statusCode, 404);
  f.state.readable = true; f.state.writable = true;
  assert.equal((await f.app.inject({ method: 'POST', url: '/api/portal/v1/repos/2/changes', headers: f.headers, payload: input() })).statusCode, 404);
  assert.equal((await f.app.inject({ method: 'POST', url: '/api/portal/v1/repos/0/changes', headers: f.headers, payload: input() })).statusCode, 400);
  assert.equal(f.calls.filter(call => call.method === 'POST' && call.path.startsWith('/api/v1/repos/')).length, 0);
});

test('disabled Gitea and Demo never pretend to publish; large requests are bounded', async t => {
  const f = await portal(t, 'false'), url = '/api/portal/v1/repos/1/changes';
  const disabled = await f.app.inject({ method: 'POST', url, headers: f.headers, payload: input() }); assert.equal(disabled.statusCode, 503); assert.equal(disabled.json().error.code, 'WEB_WRITE_DISABLED');
  const demo: FastifyInstance = await createApp({ env: { MODE: 'demo', NODE_ENV: 'test', PORTAL_ORIGIN: origin, WEB_WRITE_ENABLED: 'true' }, staticRoot: false }); t.after(() => demo.close());
  const anon = await demo.inject('/api/portal/v1/me'), cookie = String(anon.headers['set-cookie']).split(';')[0];
  const login = await demo.inject({ method: 'POST', url: '/auth/demo', headers: { cookie, origin, 'x-csrf-token': anon.json().csrfToken }, payload: { login: 'lin' } });
  assert.equal((await demo.inject({ method: 'POST', url, headers: { cookie: String(login.headers['set-cookie']).split(';')[0], origin, 'x-csrf-token': login.json().csrfToken }, payload: input() })).json().error.code, 'WEB_WRITE_DISABLED');
  assert.equal((await f.app.inject({ method: 'POST', url, headers: f.headers, payload: { ...input(), message: 'x'.repeat(1024 * 1024 + 1) } })).statusCode, 413);
});

test('logging out during validation or maintenance mode prevents native web writes', async t => {
  const f = await portal(t); let loggedOut = false;
  f.state.hook = async path => { if (!loggedOut && path.includes('/git/trees/')) { loggedOut = true; await f.app.inject({ method: 'POST', url: '/auth/logout', headers: f.headers }); } return undefined; };
  const res = await f.app.inject({ method: 'POST', url: '/api/portal/v1/repos/1/changes', headers: f.headers, payload: input() });
  assert.equal(res.statusCode, 401); assert.equal(f.calls.filter(call => call.method === 'POST' && call.path.endsWith('/branches')).length, 0);
  const maintained = await createApp({ env: { MODE: 'demo', NODE_ENV: 'test', PORTAL_ORIGIN: origin, MAINTENANCE_MODE: 'true' }, staticRoot: false }); t.after(() => maintained.close());
  const anon = await maintained.inject('/api/portal/v1/me');
  assert.equal((await maintained.inject({ method: 'POST', url: '/api/portal/v1/repos/1/changes', headers: { cookie: String(anon.headers['set-cookie']).split(';')[0], origin, 'x-csrf-token': anon.json().csrfToken }, payload: input() })).statusCode, 503);
});
