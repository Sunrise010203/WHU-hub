import test from 'node:test';
import assert from 'node:assert/strict';
import { issueEditingFixture } from './issue-editing.test-fixture';
import { createApp } from './app';
import { wikiHistoryBodyFlags, wikiHistoricalSha } from './wiki-history-body';
import { wikiGitHead, wikiGitFile, wikiHistoricalText } from './wiki-history-git';

const flags = { WEB_WIKI_ENABLED: 'true', WEB_WIKI_HISTORY_ENABLED: 'true', WEB_WIKI_HISTORY_BODY_ENABLED: 'true' };
const path = '/wiki/pages/Home/history/' + 'a'.repeat(40);
test('fixed historical body route exists independently of restore and applies current Wiki unit authorization before Git', async t => {
  const f = await issueEditingFixture(t, flags); f.repo.has_wiki = false;
  const r = await f.send('GET', path); assert.equal(r.statusCode, 422, r.body); assert.equal(r.json().error.code, 'WIKI_UNIT_DISABLED'); assert.equal(f.writes().length, 0);
});
test('fixed historical body and restore flags are independent strict booleans with explicit dependencies', async t => {
  const f = await issueEditingFixture(t, { WEB_WIKI_ENABLED: 'true' }); assert.equal((await f.send('GET', path)).statusCode, 503);
  assert.equal((await f.send('POST', '/wiki/pages/Home/history/restore', {})).statusCode, 503);
});

test('history flags dependencies and absolute Git path are validated without enabling generic web or Unicode writes', async t => {
  for (const env of [{ WEB_WIKI_HISTORY_BODY_ENABLED: 'true' }, { WEB_WIKI_HISTORY_RESTORE_ENABLED: 'true' }, { ...flags, WEB_WIKI_HISTORY_BODY_ENABLED: 'yes' }, { ...flags, WEB_WIKI_HISTORY_RESTORE_ENABLED: 'true' }, { WEB_WIKI_GIT_PATH: 'git.exe' }]) await assert.rejects(createApp({ env: { MODE: 'demo', ...env }, staticRoot: false }), /WEB_WIKI/);
  const f = wikiHistoryBodyFlags(flags); assert.equal(f.body, true); assert.equal(f.restore, false); assert.equal(f.write, false); assert.equal(f.unicodeWrite, false);
});

test('historical body strict name SHA query GET HEAD input and current read unit checks precede any Git object read', async t => {
  const f = await issueEditingFixture(t, flags); f.repo.has_wiki = false;
  for (const method of ['GET', 'HEAD'] as const) {
    for (const suffix of [path + '?ref=main', path + '?page=1', '/wiki/pages/Home/history/' + '0'.repeat(40), '/wiki/pages/Home/history/HEAD', '/wiki/pages/Home/history/' + 'A'.repeat(40), '/wiki/pages/bad%2Fname/history/' + 'a'.repeat(40)]) assert.equal((await f.send(method, suffix)).statusCode, 400, suffix);
    assert.equal((await f.send(method, path, {})).statusCode, 400);
  }
  assert.equal((await f.app.inject('/api/portal/v1/repos/10' + path)).statusCode, 401); assert.equal(f.writes().length, 0);
});

test('restore is denied for read members archived repos maintenance and invalid CSRF or Origin before Git dispatch', async t => {
  const env = { ...flags, WEB_WIKI_WRITE_ENABLED: 'true', WEB_WIKI_HISTORY_RESTORE_ENABLED: 'true' }, f = await issueEditingFixture(t, env), url = '/wiki/pages/Home/history/restore';
  f.repo.permissions.push = false; assert.equal((await f.send('POST', url, {})).statusCode, 403); f.repo.permissions.push = true; f.repo.archived = true; assert.equal((await f.send('POST', url, {})).statusCode, 409);
  for (const headers of [{ ...f.headers, origin: 'http://foreign.invalid' }, { ...f.headers, 'x-csrf-token': 'invalid' }]) assert.equal((await f.send('POST', url, {}, headers)).statusCode, 403);
  const m = await issueEditingFixture(t, { ...env, MAINTENANCE_MODE: 'true' }); assert.equal((await m.send('POST', url, {})).json().error.code, 'MAINTENANCE');
  assert.equal((await f.send('POST', url + '?ref=master', {})).statusCode, 400); assert.equal(f.writes().length, 0);
});

test('fixed historical SHA is full lower-case nonzero and never a ref path or revision expression', () => {
  assert.equal(wikiHistoricalSha('a'.repeat(40)), 'a'.repeat(40));
  for (const v of [null, 1, 'HEAD', 'a'.repeat(39), '0'.repeat(40), 'A'.repeat(40), 'a'.repeat(40) + ':Home.md', 'a'.repeat(40) + '\n']) assert.throws(() => wikiHistoricalSha(v));
});

test('Git HEAD advertisement must have exactly one safe branch and one full nonzero SHA', () => {
  assert.deepEqual(wikiGitHead(Buffer.from('ref: refs/heads/wiki-main\tHEAD\n' + 'a'.repeat(40) + '\tHEAD\n')), { ref: 'refs/heads/wiki-main', headSha: 'a'.repeat(40) });
  for (const ref of ['refs/tags/x', 'refs/heads/../x', 'refs/heads/a^b', 'refs/heads/a@{b']) assert.throws(() => wikiGitHead(Buffer.from('ref: ' + ref + '\tHEAD\n' + 'a'.repeat(40) + '\tHEAD\n')));
  for (const raw of ['', 'a'.repeat(40) + '\tHEAD\n', 'ref: refs/heads/main\tHEAD\n' + '0'.repeat(40) + '\tHEAD\n', 'ref: refs/heads/main\tHEAD\n' + 'a'.repeat(40) + '\tHEAD\nextra', 'ref: refs/heads/main\tHEAD\n' + 'a'.repeat(40) + '\tHEAD\n\n']) assert.throws(() => wikiGitHead(Buffer.from(raw)));
});

test('complete Git tree target is exactly one regular canonical file and includes directory entries in its budget', () => {
  const row = (mode = '100644', type = 'blob', name = 'Home.md') => `${mode} ${type} ${'a'.repeat(40)}\t${name}\0`;
  assert.deepEqual(wikiGitFile(Buffer.from(row('040000', 'tree', 'dir') + row()), 'Home.md'), { mode: '100644', blob: 'a'.repeat(40) });
  assert.equal(wikiGitFile(Buffer.from(row('100755')), 'Home.md').mode, '100755');
  for (const raw of [row('120000'), row('160000', 'commit'), row() + row(), row('040000', 'blob'), row('100644', 'tree'), row().slice(0, -1), row('100644', 'blob', 'Other.md')]) assert.throws(() => wikiGitFile(Buffer.from(raw), 'Home.md'));
  assert.throws(() => wikiGitFile(Buffer.from(Array.from({ length: 1000 }, (_, n) => row('100644', 'blob', n === 0 ? 'Home.md' : 'p' + n + '.md')).join('')), 'Home.md'), (e: any) => e.status === 413);
});

test('historical text retains empty CRLF UTF8 and exact32768 bytes without decoding invalid bytes or controls', () => {
  for (const body of ['', '中文\r\n\t正文\r\n', 'x'.repeat(32768)]) assert.equal(wikiHistoricalText(Buffer.from(body)), body);
  for (const raw of [Buffer.from([255]), Buffer.from('x\0'), Buffer.from('\u0085'), Buffer.from('x'.repeat(32769))]) assert.throws(() => wikiHistoricalText(raw));
});
