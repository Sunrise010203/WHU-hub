import test from 'node:test';
import assert from 'node:assert/strict';
import { gitAppendConfig, supportsFilteredFetch, classifyLeasePush, gitAppendAvailable } from './git-append';
import { GiteaAdapter } from './gitea';

test('append config is opt-in and accepts no malformed runtime flag or relative executable', () => {
  assert.equal(gitAppendConfig({}), undefined);
  assert.equal(gitAppendConfig({ AUTO_PR_APPEND_ENABLED: 'false' }), undefined);
  assert.equal(gitAppendConfig({ AUTO_PR_APPEND_ENABLED: 'true' })?.executable, 'git');
  assert.throws(() => gitAppendConfig({ AUTO_PR_APPEND_ENABLED: 'yes' }));
  assert.throws(() => gitAppendConfig({ AUTO_PR_APPEND_ENABLED: 'true', AUTO_PR_GIT_PATH: '../git' }));
});
const packet = (value: string) => Buffer.from((Buffer.byteLength(value) + 4).toString(16).padStart(4, '0') + value);
test('partial fetch requires complete protocol-v2 packet capabilities, not text fragments or fallback', () => {
  const valid = Buffer.concat([packet('# service=git-upload-pack\n'), Buffer.from('0000'), packet('version 2\n'), packet('fetch=shallow wait-for-done filter\n'), Buffer.from('0000')]);
  assert.equal(supportsFilteredFetch(valid), true);
  assert.equal(supportsFilteredFetch(Buffer.from('fetch=filter')), false);
  assert.equal(supportsFilteredFetch(valid.subarray(0, -1)), false);
  assert.equal(supportsFilteredFetch(Buffer.concat([packet('version 2\n'), packet('fetch=shallow\n'), Buffer.from('0000')])), false);
});
test('lease output distinguishes exact target acceptance, explicit rejection, no-op and unknown without exposing stderr', () => {
  const sha = 'a'.repeat(40), ref = 'refs/heads/auto-pr/student';
  assert.equal(classifyLeasePush(0, `To https://git.invalid/repo\n \t${sha}:${ref}\t1234567..abcdef0\nDone\n`, sha, ref), 'accepted');
  assert.equal(classifyLeasePush(1, `!\t${sha}:${ref}\t[rejected] (stale info)\n`, sha, ref), 'stale');
  assert.equal(classifyLeasePush(0, `=\t${sha}:${ref}\t[up to date]\n`, sha, ref), 'stale');
  assert.equal(classifyLeasePush(1, `!\t${sha}:${ref}\t[remote rejected] (pre-receive hook declined)\n`, sha, ref), 'rejected');
  assert.equal(classifyLeasePush(0, ` \t${sha}:refs/heads/main\taccepted\n`, sha, ref), 'unknown');
  assert.equal(classifyLeasePush(128, '', sha, ref), 'unknown');
  assert.equal(classifyLeasePush(0, `*\t${sha}:${ref}\t[new branch]\n`, sha, ref, true), 'accepted');
  assert.equal(classifyLeasePush(0, `*\t${sha}:${ref}\t[new branch]\n`, sha, ref), 'unknown');
  assert.equal(classifyLeasePush(0, ` \t${sha}:${ref}\taccepted\n`, sha, ref, true), 'unknown');
});

test('capability requires authenticated native filter, usable Git and writable initialized PR policy', async () => {
  const identity = { user: { id: 7, login: 'student', name: '' }, accessToken: 'user-oauth' };
  const repo = { id: 3, owner: 'teacher', name: 'homework', visibility: 'private' as const, description: '', language: '', updatedAt: '', stars: 0, defaultBranch: 'main', htmlUrl: '', topics: [], permissions: { read: true, write: true, admin: false } };
  let filtered = true, calls = 0;
  const adapter = new GiteaAdapter({ giteaUrl: 'https://gitea.example', portalOrigin: 'https://portal.example', clientId: 'c', clientSecret: 's' }, async (url, init) => {
    calls++; assert.equal(new URL(String(url)).pathname, '/teacher/homework.git/info/refs');
    assert.equal(new Headers(init?.headers).get('Authorization'), 'Bearer user-oauth');
    assert.equal(new Headers(init?.headers).get('Git-Protocol'), 'version=2');
    return new Response(Buffer.concat([packet('version 2\n'), packet(filtered ? 'fetch=shallow filter\n' : 'fetch=shallow\n'), Buffer.from('0000')]));
  });
  assert.equal(await gitAppendAvailable(adapter, identity, repo), false); assert.equal(calls, 0);
  for (const change of [{ archived: true }, { empty: true }, { pullsEnabled: false }, { permissions: { ...repo.permissions, write: false } }]) {
    assert.equal(await gitAppendAvailable(adapter, identity, { ...repo, ...change }, { executable: 'git' }), false);
  }
  assert.equal(calls, 0);
  filtered = false; assert.equal(await gitAppendAvailable(adapter, identity, repo, { executable: 'git' }), false);
  filtered = true; assert.equal(await gitAppendAvailable(adapter, identity, repo, { executable: 'nonexistent-luojia-git-executable' }), false);
  assert.equal(await gitAppendAvailable(adapter, identity, repo, { executable: 'git' }), true);
});
