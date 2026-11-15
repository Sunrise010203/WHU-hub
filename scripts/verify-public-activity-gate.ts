import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { chromium } from '@playwright/test';
import type { GiteaAdapter } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';
import type { Identity } from '../server/domain';
import { setSocialFixtureVisibility } from './verify-social-gate';
import { PUBLIC_ACTIVITY_TYPES } from '../shared/public-activity';

export async function preparePublicActivityFixture(adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, member: Identity) {
  const publicRepo = await service.create(owner, { name: 'activity-public', description: '', visibility: 'campus' }), privateRepo = await service.create(owner, { name: 'activity-private', description: '', visibility: 'private' });
  for (const repo of [publicRepo, privateRepo]) await service.setMember(owner, repo, member.user.login, 'write');
  const send = async (suffix: string, actor = member, method = 'GET', body?: unknown) => { const r = await fetch(adapter.config.giteaUrl + suffix, { method, redirect: 'manual', signal: AbortSignal.timeout(10000), headers: { Authorization: 'Bearer ' + actor.accessToken, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }); const raw = await r.text(); return { status: r.status, data: raw ? JSON.parse(raw) : null, total: r.headers.get('x-total-count') }; };
  const root = (repo: typeof publicRepo) => `/api/v1/repos/${repo.owner}/${repo.name}`;
  const issue = await send(root(publicRepo) + '/issues', member, 'POST', { title: 'Synthetic public activity Issue', body: 'PRIVATE-ACTIVITY-CONTENT-NOT-FOR-PROJECTION' }); assert.equal(issue.status, 201);
  for (let n = 0; n < 21; n++) assert.equal((await send(root(publicRepo) + '/issues/' + issue.data.number + '/comments', member, 'POST', { body: 'Synthetic public comment ' + n })).status, 201);
  const secret = await send(root(privateRepo) + '/issues', member, 'POST', { title: 'SECRET-PRIVATE-ISSUE', body: 'SECRET-PRIVATE-CONTENT' }); assert.equal(secret.status, 201);
  assert.equal((await send(root(publicRepo) + '/issues/' + issue.data.number + '/comments', owner, 'POST', { body: 'Different actor comment' })).status, 201);
  return { publicRepo, privateRepo, issue: issue.data, secret: secret.data, root, send };
}
export async function verifyPublicActivityGate(adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, member: Identity, passwords: Map<string, string>, work: string) {
  const checks: string[] = [], observations: Record<string, any> = {}; let completed = false;
  try {
    const f = await preparePublicActivityFixture(adapter, service, owner, member), base = '/api/v1/users/' + member.user.login + '/activities/feeds';
    const schema = await fetch(adapter.config.giteaUrl + '/swagger.v1.json').then(r => r.json()); observations.schema = { paths: Object.fromEntries(Object.entries(schema.paths).filter(([p]) => p.includes('activities/feeds'))), definitions: Object.fromEntries(Object.entries(schema.definitions).filter(([name]) => /Activity|Action/.test(name))) };
    assert.deepEqual(schema.definitions.Activity.properties.op_type.enum, [...PUBLIC_ACTIVITY_TYPES]);
    observations.windows = []; for (let page = 1; page <= 3; page++) { const r = await f.send(base + '?only-performed-by=true&page=' + page + '&limit=20'); observations.windows.push(r); assert.equal(r.status, 200); assert.ok(Array.isArray(r.data)); }
    observations.ownerView = await f.send(base + '?only-performed-by=true&page=1&limit=20', owner); observations.mixedView = await f.send(base + '?only-performed-by=false&page=1&limit=20', member);
    assert.deepEqual(observations.windows.map((r: any) => r.data.length), [20, 3, 0]);
    for (const r of observations.windows) for (const row of r.data) { assert.equal(row.user_id, member.user.id); assert.equal(row.act_user_id, member.user.id); assert.equal(row.act_user.id, member.user.id); }
    assert.ok(observations.windows[0].data.some((r: any) => r.is_private && r.repo_id === f.privateRepo.id));
    const ownerBase = '/api/v1/users/' + owner.user.login + '/activities/feeds';
    observations.ownerPerformed = await f.send(ownerBase + '?only-performed-by=true&page=1&limit=20', owner); observations.ownerReceived = await f.send(ownerBase + '?only-performed-by=false&page=1&limit=20', owner);
    assert.ok(observations.ownerPerformed.data.some((r: any) => r.op_type === 'create_repo')); assert.ok(observations.ownerPerformed.data.every((r: any) => r.act_user_id === owner.user.id)); assert.ok(observations.ownerReceived.data.some((r: any) => r.act_user_id === member.user.id));
    checks.push('four-scope own and other-user activities plus only-performed-by and actual pagination recorded with real public/private repository Issue/comment events');
    await f.send(f.root(f.publicRepo), owner, 'PATCH', { private: true }); observations.repoPrivate = await f.send(base + '?only-performed-by=true&page=1&limit=20'); await f.send(f.root(f.publicRepo), owner, 'PATCH', { private: false });
    observations.repoPublicAgain = await f.send(f.root(f.publicRepo), owner); observations.stickyPrivacy = await f.send(base + '?only-performed-by=true&page=1&limit=20');
    assert.equal(observations.repoPublicAgain.data.private, false); assert.ok(observations.stickyPrivacy.data.some((r: any) => r.repo_id === f.publicRepo.id)); assert.ok(observations.stickyPrivacy.data.filter((r: any) => r.repo_id === f.publicRepo.id).every((r: any) => r.is_private && !r.repo.private));
    await service.setMember(owner, f.privateRepo, member.user.login, null); observations.privateRepoRevoked = await f.send(base + '?only-performed-by=true&page=1&limit=20');
    checks.push('actual repository privacy and private membership revocation feed behavior recorded rather than trusting embedded snapshots');
    const browser = await chromium.launch({ channel: process.platform === 'win32' ? 'msedge' : undefined, headless: true });
    try {
      const page = await browser.newPage(); await page.goto(adapter.config.giteaUrl + '/user/login'); await page.getByRole('textbox', { name: /用户名或邮箱|Username or Email/ }).fill(member.user.login); await page.getByLabel(/^(密码|Password)$/).fill(passwords.get(member.user.login)!); await page.getByRole('button', { name: /^(登录|Sign In)$/ }).click(); await page.waitForURL(u => !u.pathname.includes('/login'));
      observations.sourcePrivacy = {};
      for (const visibility of ['limited', 'private', 'public']) { await setSocialFixtureVisibility(page, adapter.config.giteaUrl, visibility); observations.sourcePrivacy[visibility] = await f.send(base + '?only-performed-by=true&page=1&limit=20', owner); }
      assert.equal(observations.sourcePrivacy.limited.status, 200); assert.deepEqual(observations.sourcePrivacy.limited.data, []); assert.equal(observations.sourcePrivacy.private.status, 404); assert.equal(observations.sourcePrivacy.public.status, 200);
      assert.equal((await f.send(f.root(f.publicRepo) + '/issues/' + f.issue.number + '/comments', member, 'POST', { body: 'Fresh public action after privacy restoration' })).status, 201);
      observations.freshPublic = await f.send(base + '?only-performed-by=true&page=1&limit=20', owner); assert.ok(observations.freshPublic.data.some((r: any) => r.repo_id === f.publicRepo.id && !r.is_private && r.op_type === 'comment_issue'));
    } finally { await browser.close(); }
    checks.push('limited/private/public source visibility exposure recorded through actual native settings and other-user four-scope reads');
    completed = true; return `Public activity native: ${checks.length} groups`;
  } finally { writeFileSync(path.join(work, 'public-activity-native.json'), JSON.stringify({ completed, checks, observations, scope: 'NATIVE_GATE_ONLY' }, null, 2)); }
}
