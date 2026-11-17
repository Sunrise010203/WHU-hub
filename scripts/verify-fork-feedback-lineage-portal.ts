// Real four-scope OAuth; native fixture reviews never stand in for safe product review submission.
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { chromium } from '@playwright/test';
import { createApp } from '../server/app';
import { OAUTH_SCOPES, type GiteaAdapter } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';
import type { Identity } from '../server/domain';
import type { Repository } from '../shared/contracts';
import { withBareGit } from '../server/git-process';

export async function verifyForkFeedbackLineagePortal(adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, middleOwner: Identity, leafOwner: Identity, actor: Identity, candidate: Identity, passwords: Map<string, string>, work: string) {
  const origin = adapter.config.portalOrigin, api = origin + '/api/portal/v1', checks: string[] = [], evidence: Record<string, any> = {}, requests: Array<{ path: string; method: string }> = [], pageErrors: string[] = [];
  let completed = false, phase = 'setup', revokeAfter: 'read' | 'reviewer' | 'resolution' | undefined;
  const root = (r: Repository) => `/api/v1/repos/${encodeURIComponent(r.owner)}/${encodeURIComponent(r.name)}`;
  const native = async (r: Repository, suffix: string, who = leafOwner, data?: unknown, method = data === undefined ? 'GET' : 'POST') => (await adapter.request<any>(root(r) + suffix, who, { method, ...(data === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) }) })).data;
  const head = async (r: Repository, branch = 'main') => (await native(r, '/branches/' + encodeURIComponent(branch))).commit.id as string;
  const add = async (r: Repository, file: string, text: string, who = leafOwner) => native(r, '/contents/' + file, who, { branch: 'main', message: 'Synthetic feedback fixture', content: Buffer.from(text).toString('base64') });
  const status = async (r: Repository) => { const response = await fetch(adapter.config.giteaUrl + '/api/v1/repositories/' + r.id, { headers: { Authorization: 'Bearer ' + actor.accessToken }, redirect: 'manual', signal: AbortSignal.timeout(10000) }); await response.body?.cancel(); return response.status; };
  const upstream = await service.create(owner, { name: 'feedback-root', description: 'Disposable private ancestor feedback', visibility: 'private' });
  for (const who of [middleOwner, leafOwner, candidate]) await service.setMember(owner, upstream, who.user.login, 'read'); await service.setMember(owner, upstream, actor.user.login, 'write');
  const fork = async (base: Repository, who: Identity, name: string) => { const accepted = await native(base, '/forks', who, { name }); let repo = await adapter.repo(who, accepted.id); for (let i = 0; i < 40 && repo.empty; i++) { await new Promise(resolve => setTimeout(resolve, 250)); repo = await adapter.repo(who, accepted.id); } assert.equal(repo.empty, false); assert.equal(repo.parentId, base.id); return repo; };
  const middle = await fork(upstream, middleOwner, 'feedback-middle');
  for (const who of [leafOwner, candidate]) await service.setMember(middleOwner, middle, who.user.login, 'read'); await service.setMember(middleOwner, middle, actor.user.login, 'write');
  await add(middle, 'middle.txt', 'PRIVATE-MIDDLE\n', middleOwner); const source = await fork(middle, leafOwner, 'feedback-leaf'); await service.setMember(leafOwner, source, actor.user.login, 'read'); await add(source, 'leaf.txt', 'PRIVATE-LEAF-ONE\nPRIVATE-LEAF-TWO\n');
  const fixtures = new Map<number, { pr: any; review: any }>();
  for (const base of [upstream, middle]) {
    const pr = await native(base, '/pulls', leafOwner, { title: 'Synthetic ancestor feedback', base: 'main', head: `${source.owner}:main`, allow_maintainer_edit: false });
    const review = await native(base, `/pulls/${pr.number}/reviews`, base.id === upstream.id ? owner : middleOwner, { event: 'COMMENT', body: 'PRIVATE-REVIEW', commit_id: pr.head.sha, comments: [1, 2].map(n => ({ path: 'leaf.txt', new_position: n, body: 'PRIVATE-LINE-' + n })) });
    fixtures.set(base.id, { pr, review });
  }
  const requestedBaseline = new Map<number, number[]>();
  const first = fixtures.get(upstream.id)!, pending = await native(upstream, `/pulls/${first.pr.number}/reviews`, actor, { event: 'PENDING', body: 'HIDDEN-PENDING', commit_id: first.pr.head.sha, comments: [{ path: 'leaf.txt', new_position: 1, body: 'HIDDEN-LINE' }] });
  const hidden = async () => [await native(upstream, `/pulls/${first.pr.number}/reviews/${pending.id}`, actor), await native(upstream, `/pulls/${first.pr.number}/reviews/${pending.id}/comments`, actor)];
  let hiddenBefore = await hidden(); const baseline = [await head(upstream), await head(middle), await head(source)]; assert.equal(hiddenBefore[0].state, 'PENDING'); assert.equal(hiddenBefore[1].length, 1);
  const oauth = (await adapter.request<any>('/api/v1/user/applications/oauth2', owner, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Fork feedback acceptance', confidential_client: true, redirect_uris: [origin + '/auth/callback'] }) })).data;
  const app = await createApp({ env: { MODE: 'gitea', NODE_ENV: 'test', PORTAL_ORIGIN: origin, GITEA_URL: adapter.config.giteaUrl, GITEA_CLIENT_ID: oauth.client_id, GITEA_CLIENT_SECRET: oauth.client_secret, WEB_PR_REVIEWER_REQUESTS_ENABLED: 'true', WEB_PR_REVIEWER_REQUEST_WRITE_ENABLED: 'true', WEB_PR_REVIEW_COMMENTS_ENABLED: 'true', WEB_PR_REVIEW_RESOLUTION_ENABLED: 'true', SECURITY_DB_PATH: path.join(work, 'feedback-security.sqlite'), CAMPUS_DB_PATH: path.join(work, 'campus.sqlite') }, fetch: async (url, init) => {
    const p = new URL(String(url)).pathname, method = init?.method || 'GET'; if (p.startsWith('/api/')) requests.push({ path: p, method }); const response = await fetch(url, init);
    if (revokeAfter && response.ok && (revokeAfter === 'read' ? method === 'GET' && p.endsWith(`/reviews/${first.review.id}/comments`) : revokeAfter === 'reviewer' ? method === 'POST' && p.endsWith('/requested_reviewers') : method === 'POST' && p.endsWith('/resolve'))) {
      const kind = revokeAfter; revokeAfter = undefined; const body = await response.clone().text(); if (kind === 'read') assert.ok(body.includes('PRIVATE-LINE'));
      await service.setMember(middleOwner, middle, actor.user.login, null); assert.equal(await status(middle), 404); evidence['actualRevocationAfter' + kind] = true;
    }
    return response;
  } });
  const browser = await chromium.launch({ channel: process.platform === 'win32' ? 'msedge' : undefined, headless: true });
  const step = async (label: string, run: () => Promise<void>) => { phase = label; await run(); checks.push(label); console.log('PASS Fork feedback OAuth: ' + label); };
  try {
    await app.listen({ host: '127.0.0.1', port: Number(new URL(origin).port) }); const page = await (await browser.newContext()).newPage(); page.setDefaultTimeout(25000); page.on('pageerror', error => pageErrors.push(error.message));
    const login = await page.request.get(origin + '/auth/login', { maxRedirects: 0 }), target = new URL(login.headers().location); assert.deepEqual(target.searchParams.get('scope')!.split(' '), [...OAUTH_SCOPES]); const callback = page.waitForResponse(r => r.url().startsWith(origin + '/auth/callback?'));
    await page.goto(target.href); await page.getByRole('textbox', { name: /用户名或邮箱|Username or Email/ }).fill(actor.user.login); await page.getByLabel(/^(密码|Password)$/).fill(passwords.get(actor.user.login)!); await page.getByRole('button', { name: /^(登录|Sign In)$/ }).click(); const consent = page.getByRole('button', { name: /授权|Authorize/ }); if (await Promise.race([callback.then(() => 'callback'), consent.waitFor({ state: 'visible' }).then(() => 'consent')]) === 'consent') await consent.click(); assert.equal((await callback).status(), 302); await page.waitForURL(origin + '/');
    const me = await (await page.request.get(api + '/me')).json(); assert.equal(me.user.id, actor.user.id); const headers = { Origin: origin, 'X-CSRF-Token': me.csrfToken };
    // Real login legitimately updates embedded account language/last_login, not review or comment content.
    const loggedHidden = await hidden(), expectedHidden = structuredClone(hiddenBefore);
    for (const [before, after] of [[expectedHidden[0].user, loggedHidden[0].user], ...expectedHidden[1].map((c: any, i: number) => [c.user, loggedHidden[1][i].user])]) { before.language = after.language; before.last_login = after.last_login; }
    assert.deepEqual(loggedHidden, expectedHidden); hiddenBefore = loggedHidden;
    const paths = (base: Repository, fixture = fixtures.get(base.id)!) => { const common = `/repos/${base.id}/pulls/${fixture.pr.number}`, version = { headRepoId: source.id, base: fixture.pr.base.sha, head: fixture.pr.head.sha }; return { common, version, reviewers: common + '/reviewer-requests', comments: common + `/reviews/${fixture.review.id}/line-comments`, query: '?' + new URLSearchParams({ ...version, headRepoId: String(source.id) }) }; };
    const get = async (url: string, expected = 200) => { const response = await page.request.get(api + url, { headers }), body = await response.text(); assert.equal(response.status(), expected, body.slice(0, 300)); assert.equal(response.headers()['cache-control'], 'no-store, private'); if (expected !== 200) assert.doesNotMatch(body, /PRIVATE|HIDDEN/); return response.json(); };
    const post = async (url: string, data: any, expected = 200) => { const response = await page.request.post(api + url, { headers, data }), body = await response.text(); assert.equal(response.status(), expected, body.slice(0, 300)); if (expected !== 200) assert.doesNotMatch(body, /PRIVATE|HIDDEN/); return response.json(); };
    const count = () => requests.filter(r => r.method !== 'GET').length;
    const reviewerBody = (p: ReturnType<typeof paths>, revision: string, action = 'add') => ({ ...p.version, action, login: candidate.user.login, reviewerId: candidate.user.id, expectedRevision: revision, nonAtomic: true, confirm: true });
    const resolutionBody = (p: ReturnType<typeof paths>, revision: string, action = 'resolve') => ({ ...p.version, action, expectedRevision: revision, nonAtomic: true, confirm: true });
    await step('nonowner writer reads both original and intermediate targets with complete personal candidates and submitted flat anchors', async () => {
      for (const base of [upstream, middle]) { const repo = await adapter.repo(actor, base.id); assert.equal(repo.permissions.write, true); assert.equal(repo.permissions.admin, false); const p = paths(base), reviewers = await get(p.reviewers + p.query), candidates = await get(p.reviewers + '/candidates' + p.query), comments = await get(p.comments + p.query); const actual = await native(base, '/pulls/' + fixtures.get(base.id)!.pr.number, actor); const ids = actual.requested_reviewers.map((r: any) => r.id).sort((a: number, b: number) => a - b); assert.deepEqual(reviewers.items.map((r: any) => r.id).sort((a: number, b: number) => a - b), ids); requestedBaseline.set(base.id, ids); assert.ok(candidates.items.some((r: any) => r.id === candidate.user.id)); assert.equal(comments.items.length, 2); assert.ok(comments.items.every((c: any) => c.reviewId === fixtures.get(base.id)!.review.id && c.anchor.commitSha === p.version.head)); assert.doesNotMatch(JSON.stringify(comments), /HIDDEN|threadId|parentId/); }
      assert.equal((await adapter.repo(actor, source.id)).permissions.write, false); assert.equal(count(), 0);
    });
    await step('one-person add and remove mutate only the selected native requested reviewer for both targets', async () => {
      for (const base of [upstream, middle]) { const p = paths(base), before = await get(p.reviewers + p.query), added = await post(p.reviewers, reviewerBody(p, before.revision)); assert.deepEqual(added.items.map((r: any) => r.id).sort((a: number, b: number) => a - b), [...requestedBaseline.get(base.id)!, candidate.user.id].sort((a, b) => a - b)); const actual = await native(base, '/pulls/' + fixtures.get(base.id)!.pr.number, actor); assert.deepEqual(actual.requested_reviewers.map((r: any) => r.id).sort((a: number, b: number) => a - b), [...requestedBaseline.get(base.id)!, candidate.user.id].sort((a, b) => a - b)); assert.deepEqual((await post(p.reviewers, reviewerBody(p, added.revision, 'remove'))).items.map((r: any) => r.id).sort((a: number, b: number) => a - b), requestedBaseline.get(base.id)); }
      assert.equal(count(), 4); assert.deepEqual(await hidden(), hiddenBefore);
    });
    await step('single-ID resolve and unresolve preserve the other root at its native anchor and never publish hidden draft lines', async () => {
      for (const base of [upstream, middle]) { const p = paths(base), before = await get(p.comments + p.query), selected = before.items[0], other = before.items[1], url = p.comments + '/' + selected.id + '/resolution', after = await post(url, resolutionBody(p, before.revision)); assert.equal(after.items.find((r: any) => r.id === selected.id).resolver.id, actor.user.id); assert.deepEqual(after.items.find((r: any) => r.id === other.id), other); const reopened = await post(url, resolutionBody(p, after.revision, 'unresolve')); assert.ok(reopened.items.every((r: any) => !r.resolved)); }
      assert.equal(count(), 8); assert.deepEqual(await hidden(), hiddenBefore);
    });
    await step('actual read-only downgrade rejects both writes; intermediate revocation rejects saved confirmations without dispatch', async () => {
      const p = paths(upstream), reviewer = await get(p.reviewers + p.query), comments = await get(p.comments + p.query), before = count();
      await service.setMember(owner, upstream, actor.user.login, 'read'); await get(p.reviewers + p.query); await get(p.comments + p.query); await post(p.reviewers, reviewerBody(p, reviewer.revision), 403); await post(p.comments + '/' + comments.items[0].id + '/resolution', resolutionBody(p, comments.revision), 403); await service.setMember(owner, upstream, actor.user.login, 'write');
      await service.setMember(middleOwner, middle, actor.user.login, null); assert.equal(await status(middle), 404); await get(p.reviewers + p.query, 404); await get(p.comments + p.query, 404); await post(p.reviewers, reviewerBody(p, reviewer.revision), 404); await post(p.comments + '/' + comments.items[0].id + '/resolution', resolutionBody(p, comments.revision), 404); assert.equal(count(), before); await service.setMember(middleOwner, middle, actor.user.login, 'write');
    });
    await step('full native comment retrieval followed by actual intermediate revocation releases no private line body', async () => {
      const p = paths(upstream); revokeAfter = 'read'; await get(p.comments + p.query, 404); assert.equal(revokeAfter, undefined); await service.setMember(middleOwner, middle, actor.user.login, 'write');
    });
    await step('actually applied reviewer addition followed by intermediate revocation stays503 unknown without replay', async () => {
      const p = paths(upstream), before = await get(p.reviewers + p.query), writes = count(); revokeAfter = 'reviewer'; const result = await post(p.reviewers, reviewerBody(p, before.revision), 503); assert.equal(result.error.code, 'WRITE_OUTCOME_UNKNOWN'); assert.equal(revokeAfter, undefined); assert.equal(count(), writes + 1);
      const actual = await native(upstream, '/pulls/' + first.pr.number, owner); assert.deepEqual(actual.requested_reviewers.map((r: any) => r.id).sort((a: number, b: number) => a - b), [...requestedBaseline.get(upstream.id)!, candidate.user.id].sort((a, b) => a - b)); await service.setMember(middleOwner, middle, actor.user.login, 'write');
    });
    await step('actually applied single-comment resolution followed by revocation stays503 unknown and retains only that resolver', async () => {
      const p = paths(upstream), before = await get(p.comments + p.query), writes = count(); revokeAfter = 'resolution'; const result = await post(p.comments + '/' + before.items[0].id + '/resolution', resolutionBody(p, before.revision), 503); assert.equal(result.error.code, 'WRITE_OUTCOME_UNKNOWN'); assert.equal(revokeAfter, undefined); assert.equal(count(), writes + 1); await service.setMember(middleOwner, middle, actor.user.login, 'write');
      const actual = await get(p.comments + p.query); assert.equal(actual.items[0].resolver.id, actor.user.id); assert.deepEqual(actual.items[1], before.items[1]); assert.deepEqual(await hidden(), hiddenBefore);
    });
    await step('deleted source internal PR ref and real exact-lease rewrite cannot authorize old feedback versions', async () => {
      for (const branch of ['deleted', 'rewritten']) {
        await native(source, '/branches', leafOwner, { new_branch_name: branch, old_branch_name: 'main' }); const pr = await native(upstream, '/pulls', leafOwner, { title: 'Synthetic source lifecycle', base: 'main', head: `${source.owner}:${branch}` });
        const fixture = { pr, review: first.review }, p = paths(upstream, fixture);
        if (branch === 'deleted') { await native(source, '/branches/deleted', leafOwner, undefined, 'DELETE'); const retained = await native(upstream, '/pulls/' + pr.number, actor); assert.equal(retained.state, 'open'); assert.equal(retained.head.ref, `refs/pull/${pr.number}/head`); }
        else await withBareGit({ origin: adapter.config.giteaUrl, token: leafOwner.accessToken! }, async git => { const run = async (args: string[]) => { const r = await git.run(args); assert.equal(r.code, 0, r.err.toString()); return r.out.toString().trim(); }; const remote = `${adapter.config.giteaUrl}/${source.owner}/${source.name}.git`; await run(['fetch', '--quiet', '--no-tags', '--no-recurse-submodules', '--filter=blob:limit=65537', remote, 'refs/heads/rewritten']); assert.equal(await run(['rev-parse', 'FETCH_HEAD']), pr.head.sha); const previous = await run(['rev-parse', 'FETCH_HEAD~1']); await run(['push', '--porcelain', '--no-verify', '--no-thin', `--force-with-lease=refs/heads/rewritten:${pr.head.sha}`, remote, `${previous}:refs/heads/rewritten`]); evidence.actualRewrittenHead = previous; });
        const before = count(); await get(p.reviewers + p.query, branch === 'deleted' ? 422 : 409); await get(p.comments + p.query, branch === 'deleted' ? 422 : 409); assert.equal(count(), before); if (branch === 'rewritten') assert.equal(await head(source, branch), evidence.actualRewrittenHead);
      }
    });
    await step('exact native mutation allowlist, primary heads, pending bytes and logout remain intact', async () => {
      const db = new DatabaseSync(path.join(work, 'feedback-security.sqlite'), { readOnly: true });
      try { const rows = db.prepare("SELECT event,actor,detail FROM security_audit WHERE event LIKE 'reviewer.%' OR event LIKE 'review-comment.%' ORDER BY id").all() as Array<{ event: string; actor: string; detail: string }>; const counts = Object.fromEntries(['started', 'completed', 'uncertain'].map(state => [state, rows.filter(r => r.event.endsWith('.' + state)).length])); assert.deepEqual(counts, { started: 10, completed: 8, uncertain: 2 }); assert.ok(rows.every(r => r.actor === String(actor.user.id))); assert.doesNotMatch(JSON.stringify(rows), /PRIVATE|HIDDEN|Bearer|http:|access_token/); evidence.auditCounts = counts; } finally { db.close(); }
      assert.equal(count(), 10); assert.ok(requests.filter(r => r.method !== 'GET').every(r => r.path.endsWith('/requested_reviewers') && ['POST', 'DELETE'].includes(r.method) || /\/pulls\/comments\/\d+\/(?:resolve|unresolve)$/.test(r.path) && r.method === 'POST')); assert.deepEqual([await head(upstream), await head(middle), await head(source)], baseline); assert.deepEqual(await hidden(), hiddenBefore); assert.deepEqual(pageErrors, []);
      assert.equal((await page.request.post(origin + '/auth/logout', { headers })).status(), 200); const p = paths(upstream); await get(p.reviewers + p.query, 401); await get(p.comments + p.query, 401);
    });
    completed = true; return `Fork lineage reviewer/flat-comment feedback: ${checks.length} real four-scope OAuth groups; NOT full threads, review writes or R01.6`;
  } finally { await browser.close(); await app.close(); writeFileSync(path.join(work, 'fork-feedback-lineage-portal.json'), JSON.stringify({ completed, phase, checks, evidence, requests, pageErrors, realOAuth: true, originalScopes: OAUTH_SCOPES, fullThreads: false, productReviewWrites: false, sourceCodeExecuted: false, modelOrRunnerUsed: false, fullR01_6: false }, null, 2)); }
}
