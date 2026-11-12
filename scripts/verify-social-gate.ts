// Disposable native discovery only, not portal/OAuth product acceptance.
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { chromium, type Page } from '@playwright/test';
import type { GiteaAdapter } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';
import type { Identity } from '../server/domain';

export async function setSocialFixtureVisibility(page: Page, origin: string, visibility: string) {
  await page.goto(origin + '/user/settings');
  const dropdown = page.locator('.ui.dropdown').filter({ has: page.locator('input[name="visibility"]') });
  const items = await dropdown.locator('.item[data-value]').evaluateAll(els => els.map(e => ({ text: e.textContent, value: e.getAttribute('data-value') })));
  const patterns: Record<string, RegExp> = { public: /公开|Public/i, limited: /受限|Limited|有限|限制/i, private: /私有|Private|私密/i }, item = items.find(e => patterns[visibility].test(e.text || ''));
  assert.ok(item?.value, JSON.stringify(items)); await dropdown.click(); await dropdown.locator(`.item[data-value="${item.value}"]`).click();
  await Promise.all([page.waitForResponse(r => r.url() === origin + '/user/settings' && r.request().method() === 'POST'), page.getByRole('button', { name: /更新信息|Update Profile/i }).click()]);
}

export async function verifySocialGate(adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, member: Identity, reader: Identity, low: Identity, passwords: Map<string, string>, work: string) {
  const observations: Record<string, any> = {}, checks: string[] = []; let completed = false;
  const send = async (p: string, method = 'GET', body?: unknown, actor = member, headers = {}) => {
    const r = await fetch(adapter.config.giteaUrl + p, { method, redirect: 'manual', signal: AbortSignal.timeout(10000), headers: { Authorization: `Bearer ${actor.accessToken}`, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), ...headers }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    const raw = await r.text(); return { status: r.status, data: raw ? JSON.parse(raw) : null };
  };
  try {
    const spec = await send('/swagger.v1.json'); assert.equal(spec.status, 200);
    observations.schema = Object.fromEntries(Object.entries(spec.data.paths).filter(([p]) => /\/user\/(starred|following|settings)|\/users\/\{username\}$/.test(p)).map(([p, v]) => [p, Object.keys(v as object)]));
    observations.userDefinition = spec.data.definitions.User; observations.settingsDefinition = spec.data.definitions.UserSettingsOptions;
    const repo = await service.create(owner, { name: 'social-native', description: '', visibility: 'private' }); observations.repoId = repo.id;
    await service.setMember(owner, repo, member.user.login, 'read'); await service.setMember(owner, repo, reader.user.login, 'read');
    const root = `/api/v1/repos/${repo.owner}/${repo.name}`, star = `/api/v1/user/starred/${repo.owner}/${repo.name}`, following = `/api/v1/user/following/${owner.user.login}`;
    const refs = async () => (await send(root + '/git/refs')).data.map((r: any) => [r.ref, r.object.sha]);
    const refsBefore = await refs(), watchBefore = await send(root + '/subscription');
    assert.equal((await send(star)).status, 404); assert.equal((await send(star, 'PUT', undefined, low)).status, 403);
    assert.equal((await send(star, 'PUT', undefined, member, { 'If-Match': '"wrong"' })).status, 204); assert.equal((await send(star)).status, 204);
    observations.starRepeat = (await send(star, 'PUT')).status; assert.equal(observations.starRepeat, 204);
    assert.equal((await send(root, 'PATCH', { archived: true }, owner)).status, 200);
    observations.archivedUnstar = (await send(star, 'DELETE')).status; assert.equal(observations.archivedUnstar, 204); assert.equal((await send(star)).status, 404);
    observations.archivedStar = (await send(star, 'PUT')).status; assert.equal(observations.archivedStar, 204);
    assert.deepEqual(await refs(), refsBefore); assert.deepEqual(await send(root + '/subscription'), watchBefore);
    checks.push('read-only member star/unstar including archived; no CAS; refs/subscription unchanged');
    assert.equal((await send(root, 'PATCH', { archived: false }, owner)).status, 200);
    assert.equal((await send(root + '/collaborators/' + member.user.login, 'DELETE', undefined, owner)).status, 204);
    observations.revoked = { repo: (await send(root)).status, star: (await send(star)).status, unstar: (await send(star, 'DELETE')).status };
    assert.equal(observations.revoked.repo, 404); checks.push('revoked private repository and native relationship visibility recorded');
    assert.equal((await send(following)).status, 404); assert.equal((await send(following, 'PUT', undefined, low)).status, 403);
    assert.equal((await send(following, 'PUT', undefined, member, { 'If-Match': '"wrong"' })).status, 204); assert.equal((await send(following)).status, 204);
    observations.followRepeat = (await send(following, 'PUT')).status; assert.equal(observations.followRepeat, 204);
    assert.equal((await send(following, 'DELETE')).status, 204); assert.equal((await send(following)).status, 404);
    observations.selfFollow = (await send(`/api/v1/user/following/${member.user.login}`, 'PUT')).status;
    checks.push('follow/unfollow status, low-scope refusal, repeat, self-follow and non-CAS observed');
    observations.visibility = {};
    const browser = await chromium.launch({ channel: process.platform === 'win32' ? 'msedge' : undefined, headless: true });
    try {
    const page = await browser.newPage(); await page.goto(adapter.config.giteaUrl + '/user/login');
    await page.getByRole('textbox', { name: /用户名或邮箱|Username or Email/ }).fill(owner.user.login); await page.getByLabel(/^(密码|Password)$/).fill(passwords.get(owner.user.login)!); await page.getByRole('button', { name: /^(登录|Sign In)$/ }).click();
    await page.waitForURL(url => !url.pathname.includes('/login')); await page.goto(adapter.config.giteaUrl + '/user/settings');
    for (const visibility of ['public', 'limited', 'private']) {
      const patch = await send('/api/v1/user/settings', 'PATCH', { visibility }, owner);
      const afterPatch = await send('/api/v1/users/' + owner.user.login, 'GET', undefined, owner);
      await setSocialFixtureVisibility(page, adapter.config.giteaUrl, visibility);
      const settings = await send('/api/v1/users/' + owner.user.login, 'GET', undefined, owner);
      const profile = await send(`/api/v1/users/${owner.user.login}`);
      observations.visibility[visibility] = { patch: patch.status, afterSettingsPatchVisibility: afterPatch.data.visibility, fixtureVisibilityChangedThroughNativeUi: true, settings: settings.data, profile: profile.data, profileStatus: profile.status, follow: (await send(following, 'PUT')).status, relation: (await send(following)).status };
      assert.equal(patch.status, 200); assert.equal(settings.data.visibility, visibility);
      await send(following, 'DELETE');
    }
    assert.equal(observations.visibility.limited.afterSettingsPatchVisibility, 'public'); assert.equal(observations.visibility.private.afterSettingsPatchVisibility, 'limited');
    } finally { await browser.close(); }
    checks.push('public/limited/private settings and authenticated target profile/follow behavior recorded'); completed = true;
    return `Social native: ${checks.length} groups; API-only discovery, product privacy must be stricter`;
  } finally { writeFileSync(path.join(work, 'social-native.json'), JSON.stringify({ completed, checks, observations, productionEnabled: false, scope: 'NATIVE_ONLY' }, null, 2)); }
}
