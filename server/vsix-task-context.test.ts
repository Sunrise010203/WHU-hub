import assert from 'node:assert/strict';
import test from 'node:test';
import type { Repository } from '../shared/contracts';
import { missing, type Identity } from './domain';
import type { GiteaAdapter } from './gitea';
import { decisionContext, issueTaskContext, issueVersion } from './vsix-task-context';

const A = 'a'.repeat(40), B = 'b'.repeat(40);
const repo = { id: 42, owner: 'student', name: 'example', htmlUrl: 'https://git.example/student/example', issuesEnabled: true, pullsEnabled: true } as Repository;
const actor = {} as Identity;
const fixture = (callback: (path: string, mode?: string) => unknown) => ({ request: async (path: string, _actor: Identity, _init: unknown, mode: string) => callback(path, mode) }) as GiteaAdapter;
const json = (data: unknown) => ({ data, headers: new Headers(), status: 200 });
const protectedRead = (kind: 'dependencies' | 'relations', data: unknown) => ({ data: Buffer.from(JSON.stringify(data)), status: 200, headers: new Headers({
  [`x-gitea-issue-${kind}`]: 'guarded-v1', 'cache-control': 'no-store, private', 'content-type': 'application/json',
}) });
const node = (id: number, number: number, kind = 'issue', repository_id = 42) => ({ id, repository_id, owner: 'student', repository: repository_id === 42 ? 'example' : 'private-secret', number, kind, title: 'Source', state: 'open' });

test('provenance pins the exact commit, emits only verified same-repo sources, and does not expose review or PR bodies', async () => {
  let sameRepo = true, hasPull = true;
  const a = fixture((path, mode) => {
    if (path.endsWith(`/git/commits/${A}`)) return json({ sha: A });
    if (path.endsWith(`/commits/${A}/pull`) && hasPull) return json({ number: 7, user: { id: 1, login: 'student' }, title: 'Implementation', body: 'Untrusted https://example.org', state: 'open', merged: false,
      base: { ref: 'main', sha: B, repo_id: 42 }, head: { ref: 'work', sha: B, repo_id: sameRepo ? 42 : 99 } });
    if (path.includes('/reviews?')) return json([{ commit_id: A, id: 2, state: 'APPROVED', body: 'private' }, { commit_id: B, id: 3, state: 'APPROVED' }, { commit_id: A, id: 4, state: 'PENDING', body: 'draft' }]);
    if (path.endsWith('/issues/7')) return json({ id: 11, number: 7, pull_request: {} });
    if (path.endsWith('/relations/reliable?target_id=11') && mode === 'bytes') {
      const issue = node(11, 7, 'pull');
      return protectedRead('relations', { capability: 'issue-relations-guarded-v1', issue, target: issue, complete: true,
        relations: [{ type: 'related', source: issue, target: node(20, 13) }], children: { open: 0, closed: 0, total: 0 },
        repository_archived: false, target_repository_archived: false, revision: 'a'.repeat(64) });
    }
    throw missing();
  });
  const sources = await decisionContext(a, actor, repo, { sha: A });
  assert.equal(sources.commitUrl, repo.htmlUrl + '/commit/' + A);
  assert.equal(sources.complete, true);
  assert.deepEqual(sources.evidence.map(x => [x.kind, x.path]), [['pull', '/repo/42/pulls/7'], ['issue', '/repo/42/issues/13'], ['review', '/repo/42/pulls/7']]);
  assert.doesNotMatch(JSON.stringify(sources), /example\.org|private|draft|审核 #3/);
  sameRepo = false;
  assert.deepEqual((await decisionContext(a, actor, repo, { sha: A })).evidence, []);
  hasPull = false;
  assert.equal((await decisionContext(a, actor, repo, { sha: A })).complete, false);
  await assert.rejects(decisionContext(a, actor, repo, { sha: B }));
  await assert.rejects(decisionContext(a, actor, repo, { sha: A, localPath: 'private.ts' }));
});

test('open PR fallback checks exact commit membership and rejects a head change during the read', async () => {
  let head = B;
  const pull = () => ({ number: 7, user: { id: 1, login: 'student' }, title: 'Implementation', state: 'open', merged: false,
    base: { ref: 'main', sha: B, repo_id: 42 }, head: { ref: 'work', sha: head, repo_id: 42 } });
  const a = fixture(path => {
    if (path.endsWith(`/git/commits/${A}`)) return json({ sha: A });
    if (path.includes('/pulls?')) return json([{ ...pull(), head: { ...pull().head, sha: B } }]);
    if (path.includes('/pulls/7/commits?')) return json([{ sha: A }]);
    if (path.endsWith('/pulls/7')) return json(pull());
    throw missing();
  });
  const result = await decisionContext(a, actor, repo, { sha: A });
  assert.equal(result.complete, false);
  assert.equal(result.evidence[0].path, '/repo/42/pulls/7');
  head = A;
  assert.deepEqual((await decisionContext(a, actor, repo, { sha: A })).evidence, []);
});

test('readiness distinguishes new requirements, closed issues, visible blockers and incomplete direct dependencies', async () => {
  let state = 'open', text = 'Original', able = true;
  const a = fixture((path, mode) => {
    if (path.endsWith('/issues/7')) return json({ id: 11, number: 7, title: 'Task', body: text, state, assignees: [{ login: 'student' }] });
    if (path.endsWith('/dependencies/reliable?dependency_id=11') && able && mode === 'bytes') {
      const issue = { ...node(11, 7), state };
      return protectedRead('dependencies', { capability: 'issue-dependencies-guarded-v1', issue, dependency: issue, complete: true,
        dependencies: [node(20, 13), node(21, 24, 'issue', 80)], blocks: [], repository_archived: false, dependencies_enabled: true, cross_repository_enabled: true, revision: 'a'.repeat(64) });
    }
    throw missing();
  });
  const initial = await issueTaskContext(a, actor, repo, 7);
  assert.equal(initial.version, issueVersion(42, 7, 'Task', 'Original'));
  assert.deepEqual(initial.assignees, ['student']);
  assert.match(initial.blocked.join(), /#13/);
  assert.match(initial.unknown.join(), /跨项目/);
  assert.doesNotMatch(JSON.stringify(initial), /private-secret|#24/);
  state = 'closed'; text = 'Updated'; able = false;
  const next = await issueTaskContext(a, actor, repo, 7);
  assert.notEqual(next.version, initial.version);
  assert.match(next.blocked.join(), /已关闭/);
  assert.match(next.unknown.join(), /无法完整/);
});
