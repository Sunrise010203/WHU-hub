// Only called by verify-collaboration's brand-new isolated instance; all portal writes use real OAuth.
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import type { ForkAccepted, ForkStatus, ForkPullResult } from '../shared/contracts';
import type { GiteaAdapter } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';
import type { Identity } from '../server/domain';

export async function verifyForks(page: Page, portal: string, adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, contributor: Identity, password: string, work: string) {
  const checks: string[] = [], statuses: Record<string, number[]> = {}, snapshots: Record<string, number | string> = {};
  const repo = await service.create(owner, { name: 'isolated-portal-forks', description: 'Disposable actual OAuth Fork test', visibility: 'private' });
  const url = `${portal}/api/portal/v1/repos/${repo.id}`, nativeRoot = `/api/v1/repos/${encodeURIComponent(repo.owner)}/${encodeURIComponent(repo.name)}`;
  const native = async <T>(root: string, suffix: string, actor = owner, body?: unknown) => (await adapter.request<T>(root + suffix, actor, body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })).data;
  const baseline = (await native<{ commit: { id: string } }>(nativeRoot, '/branches/main')).commit.id; snapshots.baseSha = baseline; snapshots.repoId = repo.id;
  const browser = page.context().browser(); assert.ok(browser); const context = await browser.newContext();
  try {
    const reader = await context.newPage(); await reader.goto(`${portal}/auth/login`);
    await reader.getByRole('textbox', { name: /用户名或邮箱|Username or Email/ }).fill(contributor.user.login);
    await reader.getByLabel(/^(密码|Password)$/).fill(password); await reader.getByRole('button', { name: /^(登录|Sign In)$/ }).click();
    const authorize = reader.getByRole('button', { name: /授权|Authorize/ });
    await Promise.race([reader.waitForURL(`${portal}/`), authorize.waitFor()]); if (new URL(reader.url()).origin !== portal) await authorize.click(); await reader.waitForURL(`${portal}/`);
    const me = await (await reader.request.get(`${portal}/api/portal/v1/me`)).json(); assert.equal(me.user.id, contributor.user.id);
    const ownerMe = await (await page.request.get(`${portal}/api/portal/v1/me`)).json(); assert.equal(ownerMe.user.id, owner.user.id);
    const headers = { Origin: portal, 'X-CSRF-Token': me.csrfToken }, ownerHeaders = { Origin: portal, 'X-CSRF-Token': ownerMe.csrfToken };
    const post = (suffix: string, data: unknown, base = url) => reader.request.post(base + suffix, { headers, data });
    const unauthorized = await post('/forks', { name: 'forbidden-before-membership' }); assert.equal(unauthorized.status(), 404);
    await service.setMember(owner, repo, contributor.user.login, 'read');
    const csrf = await reader.request.post(url + '/forks', { headers: { ...headers, 'X-CSRF-Token': 'wrong' }, data: { name: 'csrf-forbidden' } }); assert.equal(csrf.status(), 403);
    checks.push('second actual OAuth identity cannot Fork inaccessible private upstream or bypass CSRF');
    const collision = await service.create(contributor, { name: 'isolated-portal-fork-collision', description: 'Disposable unrelated target', visibility: 'private' });
    assert.equal((await post('/forks', { name: collision.name })).status(), 409);
    assert.equal((await adapter.repo(contributor, collision.id)).fork, false);
    checks.push('same-name unrelated private repository is rejected and never adopted as a Fork');
    const created = await post('/forks', { name: 'isolated-portal-fork-owned' }); assert.equal(created.status(), 202, await created.text());
    const accepted = await created.json() as ForkAccepted; snapshots.forkId = accepted.forkRepoId; assert.equal(accepted.state, 'accepted'); assert.equal(accepted.sourceRepoId, repo.id);
    let ready: ForkStatus | undefined;
    for (let i = 0; i < 40; i++) {
      const response = await reader.request.get(`${url}/forks/${accepted.forkRepoId}`); assert.equal(response.status(), 200, await response.text());
      ready = await response.json() as ForkStatus; if (ready.state === 'ready') break; assert.equal(ready.state, 'pending'); await new Promise(resolve => setTimeout(resolve, 250));
    }
    assert.equal(ready?.state, 'ready'); assert.equal((ready as Extract<ForkStatus, { state: 'ready' }>).headSha, baseline);
    const fork = await adapter.repo(contributor, accepted.forkRepoId); assert.equal(fork.parentId, repo.id); assert.equal(fork.ownerId, contributor.user.id); assert.equal(fork.visibility, 'private'); assert.equal(fork.fork, true);
    const forkRoot = `/api/v1/repos/${encodeURIComponent(fork.owner)}/${encodeURIComponent(fork.name)}`;
    assert.equal((await post('/forks', { name: fork.name })).status(), 409);
    checks.push('read-only upstream OAuth creates one private personal Fork, receives accepted ID, verifies ready SHA and duplicate rejection');
    const raceRepo = await service.create(owner, { name: 'isolated-portal-fork-race', description: 'Disposable same-name Fork race', visibility: 'private' });
    await service.setMember(owner, raceRepo, contributor.user.login, 'read'); const raceUrl = `${portal}/api/portal/v1/repos/${raceRepo.id}`;
    const forkRace = await Promise.all([post('/forks', { name: 'isolated-portal-fork-race-owned' }, raceUrl), post('/forks', { name: 'isolated-portal-fork-race-owned' }, raceUrl)]);
    statuses.forkRace = forkRace.map(result => result.status()); assert.equal(forkRace.filter(result => result.status() === 202).length, 1); assert.equal(forkRace.filter(result => [409, 503].includes(result.status())).length, 1);
    const forkWinner = await forkRace.find(result => result.status() === 202)!.json() as ForkAccepted;
    const actualFork = await adapter.repo(contributor, forkWinner.forkRepoId); assert.equal(actualFork.parentId, raceRepo.id); assert.equal(actualFork.ownerId, contributor.user.id);
    checks.push('concurrent same-name Fork requests have exactly one accepted response and matching final native identity; loser is not retried');
    const changed = await native<{ commit: { sha: string } }>(forkRoot, '/contents/contribution.txt', contributor, { branch: 'main', message: 'Disposable contribution only in personal Fork', content: Buffer.from('Fork contribution\n').toString('base64') });
    const headSha = changed.commit.sha; snapshots.headSha = headSha;
    const input = (extra = {}) => ({ title: 'Portal cross-Fork contribution', body: 'Private OAuth proposal text must not enter audit', baseBranch: 'main', baseSha: baseline, headRepoId: fork.id, headBranch: 'main', headSha, ...extra });
    const old = await post('/pulls', { title: 'Old route remains guarded', base: 'main', head: `${contributor.user.login}:main` }); assert.equal(old.status(), 403);
    const opened = await post('/fork-pulls', input()); assert.equal(opened.status(), 201, await opened.text()); const pull = await opened.json() as ForkPullResult; snapshots.pullNumber = pull.number;
    assert.equal(pull.baseRepoId, repo.id); assert.equal(pull.headRepoId, fork.id); assert.equal(pull.headSha, headSha); assert.equal(pull.baseSha, baseline); assert.equal(pull.base, pull.head);
    const detail = await reader.request.get(`${url}/pulls/${pull.number}`); assert.equal(detail.status(), 200, await detail.text()); assert.equal((await detail.json()).headRepoId, fork.id);
    const list = await reader.request.get(url + '/pulls'); assert.equal(list.status(), 200); assert.equal((await list.json()).items[0].baseRepoId, repo.id);
    const nativePull = await native<{ base: { repo: { id: number }; sha: string }; head: { repo: { id: number }; sha: string }; allow_maintainer_edit: boolean }>(nativeRoot, `/pulls/${pull.number}`);
    assert.equal(nativePull.base.repo.id, repo.id); assert.equal(nativePull.head.repo.id, fork.id); assert.equal(nativePull.head.sha, headSha); assert.equal(nativePull.allow_maintainer_edit, false);
    checks.push('read-only upstream creates a real cross-Fork PR with same-name branches, exact dual repo IDs/SHAs and no maintainer-edit grant; old route still requires upstream write');
    assert.equal((await post('/fork-pulls', input())).status(), 409); assert.equal((await post('/fork-pulls', input({ headSha: baseline }))).status(), 409);
    checks.push('duplicate open PR and stale expected source SHA are rejected without automatic adoption or merge');
    await native(forkRoot, '/branches', contributor, { new_branch_name: 'race-pr', old_ref_name: headSha });
    const raceChange = await native<{ commit: { sha: string } }>(forkRoot, '/contents/race.txt', contributor, { branch: 'race-pr', message: 'New branch for PR race', content: Buffer.from('race fixture\n').toString('base64') });
    const raceInput = input({ headBranch: 'race-pr', headSha: raceChange.commit.sha }), prRace = await Promise.all([post('/fork-pulls', raceInput), post('/fork-pulls', raceInput)]);
    statuses.pullRace = prRace.map(result => result.status()); assert.equal(prRace.filter(result => result.status() === 201).length, 1); assert.equal(prRace.filter(result => [409, 503].includes(result.status())).length, 1);
    const winner = await prRace.find(result => result.status() === 201)!.json() as ForkPullResult;
    const all = await native<Array<{ number: number; head: { ref: string; repo: { id: number }; sha: string } }>>(nativeRoot, '/pulls?state=all&limit=20');
    const raced = all.filter(pr => pr.head.repo.id === fork.id && pr.head.ref === 'race-pr'); assert.equal(raced.length, 1); assert.equal(raced[0].number, winner.number); assert.equal(raced[0].head.sha, raceChange.commit.sha);
    checks.push('concurrent identical cross-Fork PR requests have one success and one matching actual PR, no hidden second creation');
    const pullRoot = `${url}/pulls/${pull.number}`;
    assert.equal((await reader.request.get(`${pullRoot}/diff?head=${headSha}&base=${baseline}`)).status(), 422);
    assert.equal((await reader.request.get(`${pullRoot}/reviews`)).status(), 422);
    assert.equal((await reader.request.post(`${pullRoot}/reviews`, { headers, data: { event: 'COMMENT', body: 'Cross-Fork review remains unsupported', commit: headSha } })).status(), 422);
    const ownerWithoutSource = await page.request.get(pullRoot); assert.equal(ownerWithoutSource.status(), 404);
    await service.setMember(contributor, fork, owner.user.login, 'read');
    assert.equal((await adapter.repo(owner, fork.id)).permissions.read, true);
    checks.push('upstream ownership alone does not authorize private Fork metadata; portal hides PR until fixture owner explicitly grants source read access');
    const ownerDetail = await page.request.get(pullRoot); assert.equal(ownerDetail.status(), 200, await ownerDetail.text());
    assert.equal((await page.request.post(pullRoot + '/merge', { headers: ownerHeaders, data: { method: 'merge', head: headSha } })).status(), 422);
    const ai = await post('/ai-collaboration', { task: 'pr-summary', number: pull.number, head: headSha, base: baseline, consent: true }); assert.equal(ai.status(), 422); assert.equal((await ai.json()).error.code, 'UNSUPPORTED_FORK_PULL');
    checks.push('both OAuth identities read correctly attributed PR metadata; unsupported cross-Fork Diff/review/merge/AI refuse explicitly rather than read head in target repo');
    await service.setMember(owner, repo, contributor.user.login, null);
    assert.equal((await reader.request.get(`${url}/forks/${fork.id}`)).status(), 404); assert.equal((await post('/fork-pulls', input())).status(), 404); assert.equal((await reader.request.get(pullRoot)).status(), 404);
    const retained = await adapter.repo(contributor, fork.id); assert.equal(retained.id, fork.id); assert.equal(retained.visibility, 'private');
    checks.push('revocation denies next portal status/PR read/create even though the personal private Fork is retained; no cleanup deletion');
    const audit = await (await page.request.get(url + '/security/audit')).json(); assert.ok(audit.items.some((item: { event: string }) => item.event === 'fork.create.created')); assert.ok(audit.items.some((item: { event: string }) => item.event === 'fork.pull.created')); assert.ok(!JSON.stringify(audit).includes('Private OAuth proposal text'));
    assert.equal((await native<{ commit: { id: string } }>(nativeRoot, '/branches/main')).commit.id, baseline);
    checks.push('metadata audit records both write actions without proposal text and upstream main never changes');
    return `B portal Forks: ${checks.length} real OAuth checks (private Fork/readiness, names/races, dual-repo PR, strict consumers, metadata audit and revocation; NO UI/sync/delete/automatic merge)`;
  } finally {
    await context.close(); writeFileSync(path.join(work, 'portal-forks-report.json'), JSON.stringify({ timestamp: new Date().toISOString(), isolated: true, realOAuth: true, realGitea: true, frontendImplemented: false, modelOrRunnerUsed: false, checks, statuses, snapshots }, null, 2));
  }
}
