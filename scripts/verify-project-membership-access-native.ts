import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { chromium } from '@playwright/test';
import { createApp } from '../server/app';
import { OAUTH_SCOPES, type GiteaAdapter } from '../server/gitea';
import { PortalError, type Identity } from '../server/domain';
import { openMembershipSession } from '../server/project-membership-reliable';
import { parseMembershipContext } from '../server/project-membership-contract';

export async function verifyProjectMembershipAccessNative(adapter: GiteaAdapter, owner: Identity, writer: Identity, codeWriter: Identity, passwords: Map<string, string>, work: string) {
  const native = adapter.config.giteaUrl, origin = adapter.config.portalOrigin, checks: string[] = [], statuses: number[] = [];
  const fixture = async (p: string, method = 'GET', body?: unknown) => (await adapter.request<any>('/api/v1' + p, owner, { method, ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) })).data;
  const org = await fixture('/orgs', 'POST', { username: 'membership-access-org', visibility: 'private' });
  const repo = await fixture(`/orgs/${org.username}/repos`, 'POST', { name: 'unit-access', private: true, auto_init: true });
  const root = `/repos/${org.username}/${repo.name}`;
  const units = (projectsWrite: boolean) => ({ 'repo.code': projectsWrite ? 'read' : 'write', 'repo.issues': 'read', 'repo.pulls': 'read', 'repo.projects': projectsWrite ? 'write' : 'read' });
  const teams: { id: number; name: string }[] = [];
  for (const [actor, projectsWrite] of [[writer, true], [codeWriter, false]] as const) {
    const team = await fixture(`/orgs/${org.username}/teams`, 'POST', { name: projectsWrite ? 'project-writers' : 'code-writers', units_map: units(projectsWrite), includes_all_repositories: false, can_create_org_repo: false });
    await fixture(`/teams/${team.id}/members/${actor.user.login}`, 'PUT');
    await fixture(`/teams/${team.id}/repos/${org.username}/${repo.name}`, 'PUT'); teams.push(team);
  }
  const project = await fixture(root + '/projects', 'POST', { title: 'Unit-specific access proof', template_type: 'none', card_type: 'text_only' });
  const issue = await fixture(root + '/issues', 'POST', { title: 'Independent Issue read', body: 'PRIVATE-SYNTHETIC-ACCESS-ISSUE' });
  await fixture(root + '/branches', 'POST', { old_branch_name: repo.default_branch, new_branch_name: 'access-fixture' });
  await fixture(root + '/contents/access.txt', 'POST', { branch: 'access-fixture', message: 'Synthetic access fixture', content: Buffer.from('Synthetic\n').toString('base64') });
  const pull = await fixture(root + '/pulls', 'POST', { title: 'Independent Pull read', body: 'PRIVATE-SYNTHETIC-ACCESS-PULL', base: repo.default_branch, head: 'access-fixture' });
  const pr = await fixture(root + '/issues/' + pull.number), refs = await fixture(root + '/git/refs');
  const oauth = await fixture('/user/applications/oauth2', 'POST', { name: 'Project unit access acceptance', confidential_client: true, redirect_uris: [origin + '/auth/callback'] });
  const live = new Map<number, Identity>(), errors: string[] = [];
  const app = await createApp({ env: { MODE: 'gitea', NODE_ENV: 'test', PORTAL_ORIGIN: origin, GITEA_URL: native, GITEA_CLIENT_ID: oauth.client_id, GITEA_CLIENT_SECRET: oauth.client_secret, AGENT_ENABLED: 'false', SECURITY_DB_PATH: path.join(work, 'membership-access-security.sqlite'), CAMPUS_DB_PATH: path.join(work, 'membership-access-campus.sqlite') }, fetch: async (url, init) => {
    assert.equal(new URL(String(url)).origin, new URL(native).origin); const response = await fetch(url, init);
    if (new URL(String(url)).pathname === '/api/v1/user' && response.status === 200) {
      const data = await response.clone().json(), actor = [writer, codeWriter].find(a => a.user.id === data.id), header = new Headers(init?.headers).get('Authorization');
      if (actor && header?.startsWith('Bearer ')) live.set(actor.user.id, { ...structuredClone(actor), accessToken: header.slice(7), oauthScopes: [...OAUTH_SCOPES] });
    }
    return response;
  } });
  const browser = await chromium.launch({ channel: process.platform === 'win32' ? 'msedge' : undefined, headless: true });
  let completed = false, phase = 'login', decoded = 0;
  const step = async (name: string, run: () => Promise<void>) => { phase = name; await run(); checks.push(name); console.log('PASS membership access OAuth: ' + name); };
  const login = async (actor: Identity) => {
    const page = await browser.newPage(); page.setDefaultTimeout(20000); page.on('pageerror', err => errors.push(err.message));
    const response = await page.request.get(origin + '/auth/login', { maxRedirects: 0 }), target = new URL(response.headers().location);
    assert.equal(response.status(), 302); assert.deepEqual(target.searchParams.get('scope')!.split(' '), [...OAUTH_SCOPES]);
    const callback = page.waitForResponse(r => r.url().startsWith(origin + '/auth/callback?'));
    await page.goto(target.href); await page.getByRole('textbox', { name: /用户名或邮箱|Username or Email/ }).fill(actor.user.login); await page.getByLabel(/^(密码|Password)$/).fill(passwords.get(actor.user.login)!); await page.getByRole('button', { name: /^(登录|Sign In)$/ }).click();
    const consent = page.getByRole('button', { name: /授权|Authorize/ });
    if (await Promise.race([callback.then(() => 'callback'), consent.waitFor({ state: 'visible' }).then(() => 'consent')]) === 'consent') await consent.click();
    assert.equal((await callback).status(), 302); await page.waitForURL(origin + '/');
    assert.equal((await (await page.request.get(origin + '/api/portal/v1/me')).json()).user.id, actor.user.id); assert.ok(live.get(actor.user.id));
  };
  const session = (actor: Identity) => openMembershipSession(adapter, repo.id, project.id, async id => ({ identity: live.get(actor.user.id)!, repo: await adapter.repo(live.get(actor.user.id)!, id) }));
  const write = async (actor: Identity, context: any, operation: string, targetId: number, status = 200) => {
    const response = await fetch(native + '/api/v1' + root + `/projects/${project.id}/membership/reliable`, { method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(20000), headers: { Authorization: 'Bearer ' + live.get(actor.user.id)!.accessToken, 'Content-Type': 'application/json' }, body: JSON.stringify({ operation, target_id: targetId, ...(operation === 'attach' ? { position: { unassigned: true, column_id: 0 } } : {}), expected_revision: context.revision }) });
    const data = new Uint8Array(await response.arrayBuffer()); statuses.push(response.status); assert.equal(response.status, status, Buffer.from(data).toString('utf8').slice(0, 500));
    if (status !== 200) { assert.equal(response.headers.get('X-Gitea-Project-Membership-Access'), null); return; }
    const parsed = parseMembershipContext({ status: response.status, headers: response.headers, data }, { repositoryId: repo.id, owner: org.username, repository: repo.name, projectId: project.id, targetId }); decoded++; return parsed;
  };
  try {
    await app.listen({ host: '127.0.0.1', port: Number(new URL(origin).port) }); await login(writer); await login(codeWriter);
    await step('real custom team Projects write with Code Issue and Pull read permits native Issue and PR membership', async () => {
      const r = await adapter.repo(live.get(writer.user.id)!, repo.id); assert.equal(r.permissions.write, false); assert.equal(r.permissions.admin, false);
      for (const node of [issue, pr]) {
        const s = await session(writer), read = await s.observe([node.id]); assert.equal(read.contexts[0].projects_write, true);
        await s.writable(read.contexts, 'attach'); const after = await write(writer, read.contexts[0], 'attach', node.id);
        assert.equal(after!.members.find(m => m.issue_id === node.id)!.unassigned, true);
      }
    });
    await step('Code push alone proves no Projects write and both portal authorization and native POST reject it', async () => {
      assert.equal((await adapter.repo(live.get(codeWriter.user.id)!, repo.id)).permissions.write, true);
      const s = await session(codeWriter), read = await s.observe([issue.id]); assert.equal(read.contexts[0].projects_write, false);
      await assert.rejects(() => s.writable(read.contexts, 'detach'), e => e instanceof PortalError && e.status === 403);
      await write(codeWriter, read.contexts[0], 'detach', issue.id, 403);
    });
    await step('real unit-only downgrade changes actor revision and rejects old portal confirmation and native dispatch', async () => {
      const s = await session(writer), before = await s.observe([issue.id]);
      await fixture(`/teams/${teams[0].id}`, 'PATCH', { name: teams[0].name, units_map: { ...units(true), 'repo.projects': 'read' } });
      const current = await (await session(writer)).observe([issue.id]); assert.equal(current.contexts[0].projects_write, false); assert.notEqual(current.contexts[0].revision, before.contexts[0].revision);
      await assert.rejects(() => s.writable(before.contexts, 'detach'), e => e instanceof PortalError && e.code === 'PROJECT_MEMBERSHIP_CHANGED');
      await write(writer, before.contexts[0], 'detach', issue.id, 403);
      assert.deepEqual(current.contexts[0].members, before.contexts[0].members);
      await fixture(`/teams/${teams[0].id}`, 'PATCH', { name: teams[0].name, units_map: units(true) });
      const restored = await (await session(writer)).observe([issue.id]); assert.equal(restored.contexts[0].projects_write, true);
    });
    await step('permission probes and denied mutations preserve native members Issue PR contents and refs', async () => {
      for (const node of [issue, pr]) {
        const current = await fixture(root + '/issues/' + node.number);
        assert.equal(current.id, node.id); assert.equal(current.body, node.body); assert.equal(current.title, node.title); assert.equal(current.state, node.state); assert.equal(current.ref, node.ref);
      }
      const current = await (await session(writer)).observe([0]); assert.deepEqual(current.contexts[0].members.map(m => m.issue_id).sort((a, b) => a - b), [issue.id, pr.id].sort((a, b) => a - b));
      assert.deepEqual(await fixture(root + '/git/refs'), refs); assert.deepEqual(errors, []); assert.equal(decoded, 2);
    });
    completed = true;
  } finally {
    await browser.close(); await app.close();
    writeFileSync(path.join(work, 'project-membership-access-native.json'), JSON.stringify({ scope: 'NATIVE_UNIT_ACCESS_PROOF_AND_PORTAL_SESSION_ONLY_NOT_HTTP_WRITER_OR_UNKNOWN', completed, phase, checks, scopes: [...OAUTH_SCOPES], statuses, decodedSuccessfulWrites: decoded, deployed: false }, null, 2));
  }
  return { scenario: 'PROJECT_MEMBERSHIP_ACCESS_NATIVE_OAUTH', checks };
}
