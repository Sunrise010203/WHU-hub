import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { createServer, type Socket } from 'node:net';
import { createServer as createHttpServer } from 'node:http';
import { gitEnvironment, withBareGit } from './git-process';

test('Git environment excludes inherited credentials, config, proxies, tracing and execution hooks', () => {
  const env = gitEnvironment('https://gitea.example', 'secret-user-oauth', 'C:/isolated', { PATH: process.env.PATH, GIT_TRACE: '1', GIT_CONFIG_COUNT: '99', HTTPS_PROXY: 'https://evil.invalid', GIT_SSH_COMMAND: 'evil', TOKEN: 'secret' });
  assert.equal(env.GIT_TRACE, undefined); assert.equal(env.HTTPS_PROXY, undefined); assert.equal(env.TOKEN, undefined); assert.equal(env.GIT_SSH_COMMAND, undefined);
  assert.equal(env.GIT_TERMINAL_PROMPT, '0'); assert.equal(env.GIT_CONFIG_NOSYSTEM, '1');
  const values = Array.from({ length: Number(env.GIT_CONFIG_COUNT) }, (_, i) => [env[`GIT_CONFIG_KEY_${i}`], env[`GIT_CONFIG_VALUE_${i}`]]);
  assert.ok(values.some(([key, value]) => key === 'credential.helper' && value === ''));
  assert.ok(values.some(([key, value]) => key === 'http.followRedirects' && value === 'false'));
  assert.ok(values.some(([key, value]) => key === 'protocol.allow' && value === 'never'));
  assert.ok(values.some(([key, value]) => key === 'http.https://gitea.example/.extraHeader' && value === 'Authorization: Bearer secret-user-oauth'));
});
test('temporary Git is bare, runs plumbing without checkout, and is removed after success/failure', async () => {
  let path = '';
  await withBareGit({ origin: 'http://127.0.0.1:4580', token: 'fake' }, async git => {
    path = git.directory;
    const bare = await git.run(['rev-parse', '--is-bare-repository']); assert.equal(bare.code, 0); assert.equal(bare.out.toString().trim(), 'true');
    assert.ok(!readFileSync(path + '/config', 'utf8').includes('Authorization'));
    const blob = await git.run(['hash-object', '-w', '--stdin'], Buffer.from('你好\r\n')); assert.equal(blob.code, 0); assert.match(blob.out.toString().trim(), /^[a-f0-9]{40}$/);
    assert.equal(existsSync(path + '/README.md'), false);
  });
  assert.equal(existsSync(path), false);
  await assert.rejects(withBareGit({ origin: 'http://127.0.0.1:4580', token: 'fake' }, async git => { path = git.directory; throw new Error('fixture'); }), /fixture/);
  assert.equal(existsSync(path), false);
});
test('Git refuses credential URLs, remote cleartext, paths and missing runtime without exposing tokens', async () => {
  for (const origin of ['http://external.example', 'file:///tmp/repo', 'https://user:secret@host', 'https://host/path', 'https://host?secret=x']) await assert.rejects(withBareGit({ origin, token: 'secret' }, async () => {}));
  await assert.rejects(withBareGit({ origin: 'https://gitea.example', token: 'secret', executable: 'nonexistent-luojia-git-executable' }, async () => {}), (e: unknown) => e instanceof Error && !e.message.includes('secret') && !e.message.includes('spawn'));
});

test('Git output overflow and stalled transport terminate and remove only their temporary bare directory', async t => {
  const sockets = new Set<Socket>(), server = createServer(socket => { sockets.add(socket); socket.on('error', () => {}); socket.on('close', () => sockets.delete(socket)); });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => { for (const socket of sockets) socket.destroy(); await new Promise<void>(resolve => server.close(() => resolve())); });
  const address = server.address(); assert.ok(address && typeof address === 'object');
  let directory = '';
  const unavailable = (e: unknown) => e instanceof Error && e.message === '安全 Git 运行时不可用，请联系管理员。';
  await assert.rejects(withBareGit({ origin: 'http://127.0.0.1', token: 'never-log-this' }, async git => {
    directory = git.directory;
    await git.run(['ls-remote', `http://127.0.0.1:${address.port}/fixture.git`], undefined, 200);
  }), unavailable);
  assert.equal(existsSync(directory), false);
  const started = Date.now();
  await assert.rejects(withBareGit({ origin: 'http://127.0.0.1', token: 'never-log-this' }, async git => {
    directory = git.directory;
    await git.run(['cat-file', '--batch'], Buffer.from(('x'.repeat(600) + '\n').repeat(4000)));
  }), unavailable);
  assert.ok(Date.now() - started < 15000, 'output cap must fire before the 30-second command timeout');
  assert.equal(existsSync(directory), false);
});

test('lost receive-pack response is not replayed by libcurl on a reused HTTP connection', async () => {
  const packet = (line: string) => Buffer.from((Buffer.byteLength(line) + 4).toString(16).padStart(4, '0') + line);
  let updates = 0;
  const server = createHttpServer(async (request, response) => {
    assert.equal(request.headers.authorization, 'Bearer fixture-user-oauth');
    assert.equal(request.headers.connection, 'close');
    if (request.method === 'GET') {
      response.setHeader('Content-Type', 'application/x-git-receive-pack-advertisement');
      response.end(Buffer.concat([packet('# service=git-receive-pack\n'), Buffer.from('0000'), packet('0'.repeat(40) + ' capabilities^{}\0report-status\n'), Buffer.from('0000')]));
      return;
    }
    for await (const _ of request) { /* Consume the push, then lose its reply. */ }
    updates++; response.destroy();
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const address = server.address(); assert.ok(address && typeof address === 'object');
  try {
    const origin = `http://127.0.0.1:${address.port}`;
    await withBareGit({ origin, token: 'fixture-user-oauth' }, async git => {
      const tree = await git.run(['mktree'], Buffer.from('')); assert.equal(tree.code, 0);
      const commit = await git.run(['-c', 'user.name=fixture', '-c', 'user.email=fixture@example.invalid', 'commit-tree', tree.out.toString().trim()], Buffer.from('fixture\n')); assert.equal(commit.code, 0);
      const push = await git.run(['push', '--porcelain', origin + '/fixture.git', `${commit.out.toString().trim()}:refs/heads/fixture`]);
      assert.notEqual(push.code, 0); assert.equal(updates, 1);
    });
  } finally { server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); }
});
