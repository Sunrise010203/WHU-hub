import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { chromium, type Browser, type BrowserContext } from '@playwright/test';
import { createApp } from '../server/app';
import { OAUTH_SCOPES, type GiteaAdapter } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';
import { PortalError, type Identity } from '../server/domain';
import type { Repository } from '../shared/contracts';
import type { IsolatedReviewContext } from '../shared/isolated-pull-review';
import { withBareGit } from '../server/git-process';

export async function verifyIsolatedReviewPortal(adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, author: Identity, reviewer: Identity, reader: Identity, outsider: Identity, passwords: Map<string, string>, work: string) {
  const origin = adapter.config.portalOrigin, checks: string[] = [], evidence: Record<string, any> = {}, requests: Array<{ path: string; method: string; status: number | null; fields: string[] }> = [];
  let completed = false, afterNative: 'lost' | 'revoke' | 'retarget' | undefined;
  const root = (r: Repository) => `/api/v1/repos/${encodeURIComponent(r.owner)}/${encodeURIComponent(r.name)}`;
  const native = async (who: Identity, r: Repository, suffix: string, body?: unknown, method = body === undefined ? 'GET' : 'POST') => (await adapter.request<any>(root(r) + suffix, who, { method, ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) })).data;
  const target = await service.create(owner, { name: 'isolated-review-root', description: 'Synthetic v2 OAuth acceptance', visibility: 'private' });
  for (const who of [author, reader]) await service.setMember(owner, target, who.user.login, 'read');
  await service.setMember(owner, target, reviewer.user.login, 'write');
  const fork = async (who: Identity, r: Repository, name: string) => {
    const accepted = await native(who, r, '/forks', { name }); let value = await adapter.repo(who, accepted.id);
    for (let i = 0; value.empty && i < 80; i++) { await new Promise(resolve => setTimeout(resolve, 100)); value = await adapter.repo(who, accepted.id); }
    assert.equal(value.empty, false); assert.equal(value.parentId, r.id); return value;
  };
  const middle = await fork(reader, target, 'isolated-review-middle');
  for (const who of [author, owner]) await service.setMember(reader, middle, who.user.login, 'read');
  await service.setMember(reader, middle, reviewer.user.login, 'write');
  const source = await fork(author, middle, 'isolated-review-leaf');
  for (const who of [owner, reader, reviewer]) await service.setMember(author, source, who.user.login, 'read');
  await native(author, source, '/contents/review.txt', { branch: 'main', message: 'Synthetic review content', content: Buffer.from('SELECTED-ONE\nSELECTED-TWO\n').toString('base64') });
  const makePull = (r: Repository) => native(author, r, '/pulls', { title: 'Synthetic isolated review', base: 'main', head: `${source.owner}:main` });
  const pull = await makePull(target), middlePull = await makePull(middle);
  const readyStatus = () => {
    const db = new DatabaseSync(path.join(work, 'data/gitea.db'), { readOnly: true });
    try { return (db.prepare('SELECT status FROM pull_request WHERE id=?').get(pull.id) as { status: number }).status; } finally { db.close(); }
  };
  const hidden = await native(reviewer, target, `/pulls/${pull.number}/reviews`, { event: 'PENDING', commit_id: pull.head.sha, body: 'HIDDEN-BODY-SENTINEL', comments: [{ path: 'review.txt', new_position: 1, old_position: 0, body: 'HIDDEN-LINE-SENTINEL' }] });
  const hiddenRows = () => {
    const db = new DatabaseSync(path.join(work, 'data/gitea.db'), { readOnly: true });
    try { return { review: db.prepare('SELECT * FROM review WHERE id=?').get(hidden.id), comments: db.prepare('SELECT * FROM comment WHERE review_id=? ORDER BY id').all(hidden.id) }; } finally { db.close(); }
  };
  const pendingBefore = hiddenRows(), hash = (v: unknown) => createHash('sha256').update(JSON.stringify(v)).digest('hex');
  evidence.hiddenBeforeSha256 = hash(pendingBefore);
  const oauth = (await adapter.request<any>('/api/v1/user/applications/oauth2', owner, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Isolated review v2 acceptance', confidential_client: true, redirect_uris: [origin + '/auth/callback'] }) })).data;
  const app = await createApp({ env: { MODE: 'gitea', NODE_ENV: 'test', PORTAL_ORIGIN: origin, GITEA_URL: adapter.config.giteaUrl, GITEA_CLIENT_ID: oauth.client_id, GITEA_CLIENT_SECRET: oauth.client_secret, WEB_ISOLATED_PULL_REVIEWS_ENABLED: 'true', WEB_FORK_REVIEWS_ENABLED: 'true', WEB_FORK_REVIEW_WRITE_ENABLED: 'true', WEB_FORK_DIFF_ENABLED: 'true', WEB_FORK_MERGE_ENABLED: 'true', SECURITY_DB_PATH: path.join(work, 'isolated-review-security.sqlite'), CAMPUS_DB_PATH: path.join(work, 'isolated-review-campus.sqlite') }, fetch: async (url, init) => {
    const p = new URL(String(url)).pathname, method = init?.method || 'GET';
    const request = { path: p, method, status: null as number | null, fields: p.startsWith('/api/v1/repos/') && init?.body ? Object.keys(JSON.parse(String(init.body))).sort() : [] };
    if (p.startsWith('/api/v1/repos/')) requests.push(request);
    const response = await fetch(url, init); request.status = response.status;
    if (p.endsWith('/reviews/isolated') && afterNative === 'retarget' && method === 'GET') {
      afterNative = undefined; await native(owner, target, `/pulls/${pull.number}`, { base: 'alternate' }, 'PATCH'); evidence.actualPublicRetarget = true;
    }
    if (p.endsWith('/reviews/isolated') && method === 'POST' && response.status === 201) {
      const action = afterNative; afterNative = undefined;
      if (action === 'lost') { await response.body?.cancel(); evidence.actualWriteResponseLost = true; throw Error('Synthetic lost response after actual201'); }
      if (action === 'revoke') { await service.setMember(author, source, reviewer.user.login, null); evidence.actualSourceRevokedAfter201 = true; }
    }
    return response;
  } });
  let browser: Browser | undefined;
  const contexts: BrowserContext[] = [];
  const step = async (label: string, fn: () => Promise<void>) => { await fn(); checks.push(label); console.log('PASS isolated review OAuth: ' + label); };
  const count = () => requests.filter(r => r.method !== 'GET').length;
  try {
    browser = await chromium.launch({ channel: process.platform === 'win32' ? 'msedge' : undefined, headless: true });
    evidence.browserVersion = browser.version();
    await app.listen({ host: '127.0.0.1', port: Number(new URL(origin).port) });
    const login = async (who: Identity) => {
      const context = await browser!.newContext(), page = await context.newPage(); contexts.push(context);
      const start = await page.request.get(origin + '/auth/login', { maxRedirects: 0 }), url = new URL(start.headers().location);
      assert.deepEqual(url.searchParams.get('scope')!.split(' '), [...OAUTH_SCOPES]);
      const callback = page.waitForResponse(r => r.url().startsWith(origin + '/auth/callback?'));
      await page.goto(url.href); await page.getByRole('textbox', { name: /用户名或邮箱|Username or Email/ }).fill(who.user.login);
      await page.getByLabel(/^(密码|Password)$/).fill(passwords.get(who.user.login)!);
      await page.getByRole('button', { name: /^(登录|Sign In)$/ }).click();
      const consent = page.getByRole('button', { name: /授权|Authorize/ });
      if (await Promise.race([callback.then(() => 'callback'), consent.waitFor({ state: 'visible' }).then(() => 'consent')]) === 'consent') await consent.click();
      assert.equal((await callback).status(), 302); await page.waitForURL(origin + '/');
      const me = await (await page.request.get(origin + '/api/portal/v1/me')).json(); assert.equal(me.user.id, who.user.id);
      const headers = { Origin: origin, 'X-CSRF-Token': me.csrfToken };
      return { page, headers, async post(route: string, data: unknown, expected: number) {
        const r = await page.request.post(origin + '/api/portal/v1' + route, { headers, data, timeout: 90000 }), body = await r.text();
        assert.equal(r.status(), expected, body.slice(0, 400)); assert.equal(r.headers()['cache-control'], 'no-store, private');
        assert.doesNotMatch(body, /HIDDEN|SELECTED|Bearer|access_token|html_url/); return r.json();
      } };
    };
    const sessions = new Map<number, Awaited<ReturnType<typeof login>>>();
    for (const who of [owner, author, reviewer, reader, outsider]) sessions.set(who.user.id, await login(who));
    evidence.realOAuthActors = [...sessions.keys()];
    const route = (r: Repository, p: any) => `/repos/${r.id}/pulls/${p.number}/isolated-review`;
    const input = async (who: Identity, r: Repository, p: any, event = 'APPROVED') => {
      const response = await sessions.get(who.user.id)!.page.request.get(origin + '/api/portal/v1' + route(r, p) + '/context');
      assert.equal(response.status(), 200, (await response.text()).slice(0, 400)); assert.equal(response.headers()['cache-control'], 'no-store, private');
      const c: IsolatedReviewContext = await response.json(); assert.equal(c.pullRequestId, p.id); assert.equal(c.number, p.number); assert.equal(c.baseRepoId, r.id);
      assert.deepEqual(Object.keys(c).sort(), ['pullRequestId', 'baseRepoId', 'headRepoId', 'baseBranch', 'headBranch', 'baseSha', 'headSha', 'number', 'capability', 'nonAtomic'].sort());
      evidence.portalOnlyBootstrap = true;
      return { pullRequestId: c.pullRequestId, headRepoId: c.headRepoId, baseBranch: c.baseBranch, headBranch: c.headBranch, baseSha: c.baseSha, headSha: c.headSha, event, body: 'Only selected review body', comments: [{ path: 'review.txt', body: 'Only selected new-side line', oldPosition: 0, newPosition: 2 }, { path: 'README.md', body: 'Only selected old-side line', oldPosition: 1, newPosition: 0 }] };
    };
    const submit = async (who: Identity, r: Repository, p: any, event = 'APPROVED') => {
      const s = sessions.get(who.user.id)!, data = await input(who, r, p, event), preview = await s.post(route(r, p) + '/preview', data, 200);
      return s.post(route(r, p), { ...data, expectedRevision: preview.revision, confirm: true, nonAtomic: true }, 201);
    };
    await step('five nonadmin actors use real four-scope OAuth; old collection writes remain blocked', async () => {
      for (const who of [owner, author, reviewer, reader, outsider]) assert.equal((await adapter.request<any>('/api/v1/user', who)).data.is_admin, false);
      const before = count(), s = sessions.get(reviewer.user.id)!;
      await s.post(route(target, pull).replace('/isolated-review', '/fork-reviews'), await input(reviewer, target, pull), 422);
      await s.post(`/repos/${target.id}/pulls/${pull.number}/reviews`, { event: 'APPROVED', body: 'blocked', commit: pull.head.sha }, 422);
      assert.equal(count(), before); assert.deepEqual(hiddenRows(), pendingBefore);
    });
    await step('writer submits isolated exact old/new-side lines through indirect and intermediate Fork targets', async () => {
      const first = await submit(reviewer, target, pull), second = await submit(reviewer, middle, middlePull, 'COMMENT');
      assert.notEqual(first.reviewId, hidden.id); assert.notEqual(second.reviewId, hidden.id);
      assert.equal(first.commentsCount, 2); assert.equal(first.commitBound, true); assert.deepEqual(hiddenRows(), pendingBefore);
    });
    await step('owner approval, read-member comment/nonofficial approval, author rejection and outsider denial preserve native roles', async () => {
      await submit(owner, target, pull, 'REQUEST_CHANGES'); await submit(owner, target, pull); await submit(reader, target, pull, 'COMMENT');
      await submit(reader, target, pull, 'REQUEST_CHANGES');
      const nonofficial = await submit(reader, target, pull), actual = await native(owner, target, `/pulls/${pull.number}/reviews/${nonofficial.reviewId}`);
      assert.equal(actual.official, false);
      const before = count(); await sessions.get(author.user.id)!.post(route(target, pull) + '/preview', await input(author, target, pull), 403);
      const denied = await sessions.get(outsider.user.id)!.page.request.get(origin + '/api/portal/v1' + route(target, pull) + '/context'); assert.equal(denied.status(), 404);
      await sessions.get(outsider.user.id)!.post(route(target, pull) + '/preview', await input(reviewer, target, pull), 404); assert.equal(count(), before);
    });
    await step('same-repository PR uses the same explicit v2 contract without a fabricated Fork', async () => {
      await native(owner, target, '/branches', { new_branch_name: 'same-repo', old_branch_name: 'main' });
      await native(owner, target, '/contents/review.txt', { branch: 'same-repo', message: 'Synthetic same-repo content', content: Buffer.from('same one\nsame two\n').toString('base64') });
      const p = await native(owner, target, '/pulls', { title: 'Synthetic same-repo review', base: 'main', head: 'same-repo' });
      const result = await submit(reviewer, target, p); assert.equal(result.headRepoId, target.id); assert.equal(result.baseRepoId, target.id);
    });
    await step('real pre-dispatch source revocation and same-SHA public retarget cause no native POST', async () => {
      const s = sessions.get(reviewer.user.id)!, data = await input(reviewer, target, pull), preview = await s.post(route(target, pull) + '/preview', data, 200), before = count();
      await service.setMember(author, source, reviewer.user.login, null);
      await s.post(route(target, pull), { ...data, expectedRevision: preview.revision, confirm: true, nonAtomic: true }, 404);
      await service.setMember(author, source, reviewer.user.login, 'read');
      await native(owner, target, '/branches', { new_branch_name: 'alternate', old_branch_name: 'main' });
      afterNative = 'retarget'; await s.post(route(target, pull) + '/preview', data, 409); assert.equal(afterNative, undefined);
      assert.equal(count(), before); await native(owner, target, `/pulls/${pull.number}`, { base: 'main' }, 'PATCH');
    });
    await step('actual201 then lost response or committed source revocation is503 unknown, never replayed', async () => {
      for (const action of ['lost', 'revoke'] as const) {
        const s = sessions.get(reviewer.user.id)!, data = await input(reviewer, target, pull, 'COMMENT'), preview = await s.post(route(target, pull) + '/preview', data, 200), before = count();
        afterNative = action;
        const result = await s.post(route(target, pull), { ...data, expectedRevision: preview.revision, confirm: true, nonAtomic: true }, 503);
        assert.equal(result.error.code, 'ISOLATED_REVIEW_OUTCOME_UNKNOWN'); assert.equal(count(), before + 1); assert.equal(afterNative, undefined);
        if (action === 'revoke') await service.setMember(author, source, reviewer.user.login, 'read');
        assert.deepEqual(hiddenRows(), pendingBefore);
      }
    });
    await step('new head invalidates old portal preview and protection approval, fresh isolated approval allows portal merge', async () => {
      const s = sessions.get(reviewer.user.id)!, old = await input(reviewer, target, pull), preview = await s.post(route(target, pull) + '/preview', old, 200), before = count();
      await native(owner, target, '/branch_protections', { rule_name: 'main', enable_push: false, required_approvals: 1, block_admin_merge_override: true });
      await withBareGit({ origin: adapter.config.giteaUrl, token: author.accessToken! }, async git => {
        const run = async (args: string[], input?: Buffer) => { const r = await git.run(args, input); assert.equal(r.code, 0, r.err.toString()); return r.out.toString().trim(); };
        const remote = `${adapter.config.giteaUrl}/${source.owner}/${source.name}.git`;
        await run(['fetch', '--quiet', '--no-tags', '--no-recurse-submodules', remote, 'refs/heads/main']);
        assert.equal(await run(['rev-parse', 'FETCH_HEAD']), old.headSha);
        const tree = await run(['rev-parse', old.headSha + '^{tree}']);
        const next = await run(['-c', 'user.name=Synthetic', '-c', 'user.email=synthetic@example.invalid', 'commit-tree', tree, '-p', old.headSha], Buffer.from('Synthetic same-tree new head\n'));
        assert.notEqual(next, old.headSha); assert.equal(await run(['rev-parse', next + '^{tree}']), tree);
        await run(['push', '--porcelain', '--no-verify', '--no-thin', `--force-with-lease=refs/heads/main:${old.headSha}`, remote, `${next}:refs/heads/main`]);
        evidence.sameTreeNewHead = next;
      });
      let current = await native(reviewer, target, `/pulls/${pull.number}`);
      for (let i = 0; current.head.sha === old.headSha || current.mergeable !== true || readyStatus() !== 2; i++) { assert.ok(i < 120); await new Promise(resolve => setTimeout(resolve, 100)); current = await native(reviewer, target, `/pulls/${pull.number}`); }
      assert.equal(current.head.sha, evidence.sameTreeNewHead);
      await s.post(route(target, pull), { ...old, expectedRevision: preview.revision, confirm: true, nonAtomic: true }, 409); assert.equal(count(), before);
      await assert.rejects(native(owner, target, `/pulls/${pull.number}/merge`, { do: 'merge', head_commit_id: current.head.sha }), e => e instanceof PortalError && e.upstreamStatus === 405);
      evidence.oldApprovalNativeStatus = 405;
      assert.equal((await native(owner, target, '/branches/main')).commit.id, old.baseSha);
      await submit(reviewer, target, current);
      for (let i = 0; i < 120; i++) { current = await native(owner, target, `/pulls/${pull.number}`); if (current.mergeable === true && readyStatus() === 2) break; assert.ok(i < 119); await new Promise(resolve => setTimeout(resolve, 100)); }
      const result = await sessions.get(owner.user.id)!.post(`/repos/${target.id}/pulls/${pull.number}/fork-merge`, { headRepoId: source.id, baseSha: current.base.sha, headSha: current.head.sha, baseBranch: current.base.ref, headBranch: current.head.ref, method: 'merge', confirm: true }, 200);
      assert.equal(result.merged, true);
      const merged = await native(owner, target, `/pulls/${pull.number}`), commit = await native(owner, target, '/git/commits/' + merged.merge_commit_sha);
      assert.equal(merged.merged, true); assert.equal(commit.parents[1].sha, current.head.sha); assert.deepEqual(hiddenRows(), pendingBefore);
      evidence.mergedHead = current.head.sha; evidence.mergeCommit = merged.merge_commit_sha;
    });
    await step('audit is metadata-only, exact mutation allowlist and logout leave hidden database rows unchanged', async () => {
      const db = new DatabaseSync(path.join(work, 'isolated-review-security.sqlite'), { readOnly: true });
      try {
        const rows = db.prepare("SELECT event,actor,detail FROM security_audit WHERE event LIKE 'isolated-review.%' ORDER BY id").all() as Array<{ event: string; actor: string; detail: string }>;
        evidence.auditCounts = Object.fromEntries(['started', 'completed', 'uncertain'].map(s => [s, rows.filter(r => r.event.endsWith('.' + s)).length]));
        assert.equal(evidence.auditCounts.uncertain, 2); assert.equal(evidence.auditCounts.started, evidence.auditCounts.completed + 2);
        assert.doesNotMatch(JSON.stringify(rows), /HIDDEN|SELECTED|Only selected|Bearer|access_token|http:/);
      } finally { db.close(); }
      assert.ok(requests.filter(r => r.method !== 'GET').every(r => r.method === 'POST' && /\/pulls\/\d+\/(?:reviews\/isolated|merge)$/.test(r.path)));
      assert.deepEqual(hiddenRows(), pendingBefore); evidence.hiddenAfterSha256 = hash(hiddenRows());
      const s = sessions.get(reviewer.user.id)!, saved = await input(reviewer, middle, middlePull); assert.equal((await s.page.request.post(origin + '/auth/logout', { headers: s.headers })).status(), 200);
      const anonymous = await s.page.request.get(origin + '/api/portal/v1/me'), me = await anonymous.json();
      const response = await s.page.request.post(origin + '/api/portal/v1' + route(middle, middlePull) + '/preview', { headers: { Origin: origin, 'X-CSRF-Token': me.csrfToken }, data: saved }); assert.equal(response.status(), 401);
    });
    completed = true; return `Isolated review v2: ${checks.length} real four-scope OAuth groups, hidden draft unchanged and protected portal merge`;
  } finally {
    for (const c of contexts) await c.close(); await browser?.close(); await app.close();
    writeFileSync(path.join(work, 'isolated-review-portal.json'), JSON.stringify({ completed, realOAuth: true, checks, evidence, requests, scopes: OAUTH_SCOPES, legacyCollectionWrite: 'NO_GO', fullThreads: false, gitDbAtomicity: false, pushed: false, mergedMain: false, productionEnabled: false }, null, 2));
  }
}
