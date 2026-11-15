// Disposable native investigation only. No portal route, OAuth acceptance, or public-contribution promise.
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { chromium } from '@playwright/test';
import { OAUTH_SCOPES, type GiteaAdapter } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';
import type { Identity } from '../server/domain';
import { setSocialFixtureVisibility } from './verify-social-gate';

export async function verifyContributionHeatmapGate(adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, member: Identity, reader: Identity, passwords: Map<string, string>, work: string) {
  const observations: Record<string, any> = {}, checks: string[] = []; let completed = false;
  const send = async (suffix: string, actor: Identity | null = member, method = 'GET', body?: unknown) => {
    const r = await fetch(adapter.config.giteaUrl + suffix, { method, redirect: 'manual', signal: AbortSignal.timeout(10000), headers: { ...(actor ? { Authorization: 'Bearer ' + actor.accessToken } : {}), ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    const raw = await r.text(); return { status: r.status, data: raw ? JSON.parse(raw) : null };
  };
  const source = '/api/v1/users/' + member.user.login;
  const viewers = { self: member, owner, unrelated: reader, anonymous: null };
  const heatmap = async () => { const out: Record<string, any> = {}; for (const [name, actor] of Object.entries(viewers)) out[name] = await send(source + '/heatmap', actor); return out; };
  const snapshot = async () => ({ at: new Date().toISOString(), heatmap: await heatmap(), settings: await send('/api/v1/user/settings'), profiles: { self: await send(source), unrelated: await send(source, reader) }, feeds: { self: await send(source + '/activities/feeds?only-performed-by=true&page=1&limit=50'), unrelated: await send(source + '/activities/feeds?only-performed-by=true&page=1&limit=50', reader) } });
  try {
    const schema = await fetch(adapter.config.giteaUrl + '/swagger.v1.json').then(r => r.json());
    const operation = schema.paths['/users/{username}/heatmap']; assert.ok(operation?.get);
    observations.schema = { path: operation, response: schema.responses.UserHeatmapData, definitions: Object.fromEntries(Object.entries(schema.definitions).filter(([name]) => /Heatmap|UserSettings|User$|^TimeStamp$/.test(name))) };
    observations.initial = await snapshot();
    const publicRepo = await service.create(owner, { name: 'heatmap-public', description: '', visibility: 'campus' }), privateRepo = await service.create(owner, { name: 'heatmap-private', description: '', visibility: 'private' });
    const root = (r: typeof publicRepo) => `/api/v1/repos/${r.owner}/${r.name}`;
    for (const r of [publicRepo, privateRepo]) await service.setMember(owner, r, member.user.login, 'write');
    const refs = async () => { const out = []; for (const r of [publicRepo, privateRepo]) out.push(await send(root(r) + '/git/refs', owner)); return out; };
    const refsBefore = await refs();
    observations.fixture = { sourceId: member.user.id, ownerId: owner.user.id, readerId: reader.user.id, publicRepoId: publicRepo.id, privateRepoId: privateRepo.id, readerPrivateRepo: await send(root(privateRepo), reader) };
    assert.equal(observations.fixture.readerPrivateRepo.status, 404);
    observations.afterRepositories = await snapshot();
    const issue = await send(root(publicRepo) + '/issues', member, 'POST', { title: 'Synthetic public heatmap Issue', body: 'Public fixture' }); assert.equal(issue.status, 201);
    observations.afterPublicIssue = await snapshot();
    assert.equal((await send(root(publicRepo) + '/issues/' + issue.data.number + '/comments', member, 'POST', { body: 'Public fixture comment' })).status, 201);
    observations.afterPublicComment = await snapshot();
    const secret = await send(root(privateRepo) + '/issues', member, 'POST', { title: 'Synthetic private heatmap Issue', body: 'Private fixture' }); assert.equal(secret.status, 201);
    observations.afterPrivateIssue = await snapshot();
    assert.equal((await send(root(privateRepo) + '/issues/' + secret.data.number + '/comments', member, 'POST', { body: 'Private fixture comment' })).status, 201);
    observations.afterPrivateComment = await snapshot();
    checks.push('stage-separated real public/private Issue and comment events with self/owner/unrelated/anonymous heatmap, performed feed, profiles and native settings');

    assert.equal((await send(root(publicRepo), owner, 'PATCH', { has_issues: false })).status, 200);
    observations.issuesDisabled = { ...(await snapshot()), repo: await send(root(publicRepo), owner) }; assert.equal(observations.issuesDisabled.repo.data.has_issues, false);
    assert.equal((await send(root(publicRepo), owner, 'PATCH', { has_issues: true })).status, 200);

    const hidden = await send('/api/v1/user/settings', member, 'PATCH', { hide_activity: true }); assert.equal(hidden.status, 200);
    observations.hidden = await snapshot(); assert.equal(observations.hidden.settings.data.hide_activity, true);
    assert.equal((await send(root(publicRepo) + '/issues/' + issue.data.number + '/comments', member, 'POST', { body: 'Public event while activity hidden' })).status, 201);
    observations.hiddenNewEvent = await snapshot();
    assert.equal((await send('/api/v1/user/settings', member, 'PATCH', { hide_activity: false })).status, 200);
    observations.unhidden = await snapshot(); assert.equal(observations.unhidden.settings.data.hide_activity, false);
    checks.push('actual hide_activity settings readback and events while hidden, followed by restoration; public profile exposure recorded separately');

    assert.equal((await send(root(publicRepo), owner, 'PATCH', { private: true })).status, 200);
    observations.repoPrivate = { ...(await snapshot()), readerRepo: await send(root(publicRepo), reader) }; assert.equal(observations.repoPrivate.readerRepo.status, 404);
    assert.equal((await send(root(publicRepo), owner, 'PATCH', { private: false })).status, 200);
    observations.repoPublicAgain = { ...(await snapshot()), readerRepo: await send(root(publicRepo), reader) }; assert.equal(observations.repoPublicAgain.readerRepo.data.private, false);
    await service.setMember(owner, privateRepo, member.user.login, null);
    observations.membershipRevoked = { ...(await snapshot()), sourcePrivateRepo: await send(root(privateRepo)) }; assert.equal(observations.membershipRevoked.sourcePrivateRepo.status, 404);
    checks.push('current repository public/private/public transition and private membership revocation, not just embedded historical action privacy');

    const browser = await chromium.launch({ channel: process.platform === 'win32' ? 'msedge' : undefined, headless: true });
    try {
      const page = await browser.newPage(); await page.goto(adapter.config.giteaUrl + '/user/login');
      await page.getByRole('textbox', { name: /用户名或邮箱|Username or Email/ }).fill(member.user.login); await page.getByLabel(/^(密码|Password)$/).fill(passwords.get(member.user.login)!); await page.getByRole('button', { name: /^(登录|Sign In)$/ }).click(); await page.waitForURL(u => !u.pathname.includes('/login'));
      observations.sourceVisibility = {};
      for (const visibility of ['limited', 'private', 'public']) {
        await setSocialFixtureVisibility(page, adapter.config.giteaUrl, visibility);
        observations.sourceVisibility[visibility] = await snapshot(); assert.equal(observations.sourceVisibility[visibility].profiles.self.data.visibility, visibility);
      }
    } finally { await browser.close(); }
    observations.refsAfter = await refs(); observations.refsBefore = refsBefore; assert.deepEqual(observations.refsAfter, refsBefore);
    checks.push('actual limited/private/public source settings and all viewer heatmaps recorded; repository refs unchanged');

    // Native semantics regression, NOT permission to relabel these aggregates as public contributions.
    const total = (stage: any, viewer: string) => {
      const r = stage.heatmap[viewer]; assert.equal(r.status, 200); assert.ok(Array.isArray(r.data));
      return r.data.reduce((sum: number, row: any) => { assert.deepEqual(Object.keys(row).sort(), ['contributions', 'timestamp']); assert.ok(Number.isSafeInteger(row.timestamp) && row.timestamp > 0); assert.ok(Number.isSafeInteger(row.contributions) && row.contributions >= 0); return sum + row.contributions; }, 0);
    };
    const expected: Record<string, number[]> = { initial: [0, 0, 0], afterRepositories: [0, 0, 0], afterPublicIssue: [1, 1, 1], afterPublicComment: [2, 2, 2], afterPrivateIssue: [3, 3, 2], afterPrivateComment: [4, 4, 2], issuesDisabled: [4, 4, 2], hidden: [4, 0, 0], hiddenNewEvent: [5, 0, 0], unhidden: [5, 5, 3], repoPrivate: [5, 5, 0], repoPublicAgain: [5, 5, 3], membershipRevoked: [3, 5, 3] };
    observations.totals = {};
    for (const [stage, totals] of Object.entries(expected)) {
      observations.totals[stage] = ['self', 'owner', 'unrelated'].map(viewer => total(observations[stage], viewer)); assert.deepEqual(observations.totals[stage], totals, stage);
      assert.equal(observations[stage].heatmap.anonymous.status, 403, 'this isolated instance requires sign-in to view APIs');
    }
    for (const visibility of ['limited', 'public']) assert.deepEqual(['self', 'owner', 'unrelated'].map(viewer => total(observations.sourceVisibility[visibility], viewer)), [3, 5, 3]);
    assert.equal(total(observations.sourceVisibility.private, 'self'), 3); for (const viewer of ['owner', 'unrelated']) assert.equal(observations.sourceVisibility.private.heatmap[viewer].status, 404);
    assert.equal(observations.repoPublicAgain.feeds.unrelated.status, 200); assert.deepEqual(observations.repoPublicAgain.feeds.unrelated.data, []);
    assert.ok(observations.repoPublicAgain.feeds.self.data.filter((r: any) => r.repo_id === publicRepo.id).every((r: any) => r.is_private && !r.repo.private));
    observations.decision = { publicContributionWrapper: 'NO_GO', reasons: ['viewer-accessible private contributions are mixed into the same unqualified total', 're-publication resurrects heatmap counts while performed feed retains historical private markers', 'disabled Issue unit still contributes without repository or action dimensions for independent qualification'], fullContributionFeature: 'NOT_COMPLETE', alternativeRoutesExhausted: false };
    checks.push('asserted native count/privacy counterexamples including disabled Issues; no public wrapper capability claimed');
    completed = true; return `Contribution heatmap native: ${checks.length} groups; product decision requires privacy/count analysis`;
  } finally { writeFileSync(path.join(work, 'contribution-heatmap-native.json'), JSON.stringify({ completed, checks, observations, scope: 'NATIVE_GATE_ONLY', exactScopes: [...OAUTH_SCOPES], productEnabled: false, realOAuth: false }, null, 2)); }
}
