import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { chromium } from '@playwright/test';
import { createApp } from '../server/app';
import { OAUTH_SCOPES, type GiteaAdapter } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';
import type { Identity } from '../server/domain';
import type { DependencyNode } from '../shared/issue-dependencies';
import { parseDependencyContext } from '../server/issue-dependencies-contract';
import { projectDependencyClosure } from '../server/project-dependency-closure';

export async function verifyProjectRecursiveNative(adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, reader: Identity, passwords: Map<string, string>, work: string, restartNative: () => Promise<void>) {
  const origin = adapter.config.portalOrigin, native = adapter.config.giteaUrl;
  const source = await service.create(owner, { name: 'recursive-native-source', description: '', visibility: 'private' }), peer = await service.create(owner, { name: 'recursive-native-peer', description: '', visibility: 'private' });
  const roots = [source, peer].map(r => `/api/v1/repos/${r.owner}/${r.name}`), [root, other] = roots;
  const fixture = async (selected: string, suffix: string, method = 'GET', body?: unknown) => (await adapter.request<any>(selected + suffix, owner, { method, ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) })).data;
  for (const [i, repo] of [source, peer].entries()) { await service.setMember(owner, repo, reader.user.login, 'read'); await fixture(roots[i], '', 'PATCH', { has_issues: true, internal_tracker: { enable_issue_dependencies: true } }); }
  const a = await fixture(root, '/issues', 'POST', { title: 'Recursive root', body: 'PRIVATE-ROOT-BODY' }), b = await fixture(other, '/issues', 'POST', { title: 'Private middle', body: 'PRIVATE-PEER-BODY' });
  const base = (await fixture(other, '')).default_branch;
  await fixture(other, '/branches', 'POST', { new_branch_name: 'recursive-pull', old_branch_name: base });
  await fixture(other, '/contents/recursive.txt', 'POST', { branch: 'recursive-pull', message: 'Synthetic recursive PR', content: Buffer.from('Synthetic\n').toString('base64') });
  const pull = await fixture(other, '/pulls', 'POST', { title: 'Private recursive PR', body: 'PRIVATE-PULL-BODY', base, head: 'recursive-pull' }), pr = await fixture(other, '/issues/' + pull.number);
  const edge = async (selected: string, node: any, dependency: any, operation: 'add' | 'remove') => {
    const before = await fixture(selected, `/issues/${node.number}/dependencies/reliable?dependency_id=${dependency.id}`);
    await fixture(selected, `/issues/${node.number}/dependencies/reliable`, 'POST', { operation, dependency_id: dependency.id, expected_revision: before.revision });
  };
  await edge(root, a, b, 'add'); await edge(other, b, pr, 'add');
  const refs = await Promise.all(roots.map(r => fixture(r, '/git/refs')));
  const oauth = (await adapter.request<any>('/api/v1/user/applications/oauth2', owner, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Recursive reliable native read acceptance', confidential_client: true, redirect_uris: [origin + '/auth/callback'] }) })).data;
  let authorization: string | undefined, completed = false, phase = 'startup', successes = 0, decoded = 0;
  const checks: string[] = [], errors: string[] = [], requests: Array<{ path: string; status: number }> = [];
  const app = await createApp({ env: { MODE: 'gitea', NODE_ENV: 'test', PORTAL_ORIGIN: origin, GITEA_URL: native, GITEA_CLIENT_ID: oauth.client_id, GITEA_CLIENT_SECRET: oauth.client_secret, AGENT_ENABLED: 'false', SECURITY_DB_PATH: path.join(work, 'recursive-native-security.sqlite'), CAMPUS_DB_PATH: path.join(work, 'recursive-native-campus.sqlite') }, fetch: async (url, init) => {
    const result = await fetch(url, init);
    if (new URL(String(url)).pathname === '/api/v1/user' && result.ok && (await result.clone().json()).id === reader.user.id) authorization = new Headers(init?.headers).get('Authorization') || undefined;
    return result;
  } });
  const browser = await chromium.launch({ channel: process.platform === 'win32' ? 'msedge' : undefined, headless: true });
  const from = (row: any, repo: typeof source): DependencyNode => ({ id: row.id, repository_id: repo.id, owner: repo.owner, repository: repo.name, number: row.number, kind: row.id === pr.id ? 'pull' : 'issue', title: row.title, state: row.state });
  const read = async (n: DependencyNode, status = 200) => {
    const suffix = `/api/v1/repos/${encodeURIComponent(n.owner)}/${encodeURIComponent(n.repository)}/issues/${n.number}/dependencies/reliable?dependency_id=${n.id}`;
    const response = await fetch(native + suffix, { redirect: 'manual', signal: AbortSignal.timeout(20000), headers: { Authorization: authorization! } }), bytes = new Uint8Array(await response.arrayBuffer());
    requests.push({ path: suffix, status: response.status }); assert.equal(response.status, status, new TextDecoder().decode(bytes).slice(0, 500));
    if (status !== 200) { assert.equal(response.headers.get('X-Gitea-Issue-Dependencies'), null); assert.ok(!new TextDecoder().decode(bytes).includes('PRIVATE-')); return undefined!; }
    successes++; const value = parseDependencyContext({ status: response.status, headers: response.headers, data: bytes }, { repositoryId: n.repository_id, owner: n.owner, repository: n.repository, number: n.number, kind: n.kind, dependencyId: n.id }); decoded++;
    assert.equal(value.issue.id, n.id); assert.deepEqual(value.issue, value.dependency); return value;
  };
  const closure = () => projectDependencyClosure([from(a, source)], [source.id, peer.id], read);
  const step = async (name: string, run: () => Promise<void>) => { phase = name; await run(); checks.push(name); console.log('PASS recursive native OAuth: ' + name); };
  try {
    await app.listen({ host: '127.0.0.1', port: Number(new URL(origin).port) });
    const page = await browser.newPage(); page.setDefaultTimeout(20000); page.on('pageerror', e => errors.push(e.message));
    const redirect = await page.request.get(origin + '/auth/login', { maxRedirects: 0 }), target = new URL(redirect.headers().location); assert.equal(redirect.status(), 302); assert.deepEqual(target.searchParams.get('scope')!.split(' '), [...OAUTH_SCOPES]);
    const callback = page.waitForResponse(r => r.url().startsWith(origin + '/auth/callback?'));
    await page.goto(target.href); await page.getByRole('textbox', { name: /用户名或邮箱|Username or Email/ }).fill(reader.user.login); await page.getByLabel(/^(密码|Password)$/).fill(passwords.get(reader.user.login)!); await page.getByRole('button', { name: /^(登录|Sign In)$/ }).click();
    const consent = page.getByRole('button', { name: /授权|Authorize/ }); if (await Promise.race([callback.then(() => 'callback'), consent.waitFor({ state: 'visible' }).then(() => 'consent')]) === 'consent') await consent.click();
    assert.equal((await callback).status(), 302); await page.waitForURL(origin + '/'); assert.equal((await (await page.request.get(origin + '/api/portal/v1/me')).json()).user.id, reader.user.id); assert.ok(authorization);
    await step('four-scope nonadmin read-only actor reads self-candidate Issue and PR contexts and the full two-hop closure', async () => {
      for (const repo of [source, peer]) { const current = await adapter.repo(reader, repo.id); assert.equal(current.permissions.write, false); assert.equal(current.permissions.admin, false); }
      for (const n of [from(a, source), from(b, peer), from(pr, peer)]) await read(n);
      const v = await closure(); assert.deepEqual(v.nodes.map(n => n.id).sort((x, y) => x - y), [a.id, b.id, pr.id].sort((x, y) => x - y)); assert.deepEqual(v.edges, [{ from: b.id, to: a.id }, { from: pr.id, to: b.id }].sort((x, y) => x.from - y.from)); assert.equal(v.nodes.find(n => n.id === pr.id)!.kind, 'pull');
    });
    await step('actual state changes and dependency removal change the complete recursive result without cached edges', async () => {
      const before = await read(from(b, peer)); await fixture(other, '/issues/' + pr.number, 'PATCH', { state: 'closed' });
      const v = await closure(); assert.equal(v.nodes.find(n => n.id === pr.id)!.state, 'closed'); assert.notEqual((await read(from(b, peer))).revision, before.revision);
      await fixture(other, '/issues/' + pr.number, 'PATCH', { state: 'open' }); await edge(other, b, pr, 'remove'); assert.equal((await closure()).nodes.length, 2); await edge(other, b, pr, 'add'); assert.equal((await closure()).nodes.length, 3);
    });
    await step('a hidden transitive peer fails the whole context instead of silently dropping its edge', async () => {
      await service.setMember(owner, peer, reader.user.login, null); await read(from(a, source), 404); await read(from(b, peer), 404); await service.setMember(owner, peer, reader.user.login, 'read'); assert.equal((await closure()).nodes.length, 3);
    });
    await step('current Issue and PR unit changes hide the complete relation context and restoration revalidates it', async () => {
      await fixture(other, '', 'PATCH', { has_pull_requests: false }); await read(from(b, peer), 404); await fixture(other, '', 'PATCH', { has_pull_requests: true });
      await fixture(other, '', 'PATCH', { has_issues: false }); await read(from(a, source), 404); await fixture(other, '', 'PATCH', { has_issues: true }); assert.equal((await closure()).nodes.length, 3);
    });
    await step('native restart and read-only traversal preserve bodies states memberships and Git refs', async () => {
      await restartNative(); assert.equal((await closure()).nodes.length, 3);
      for (const [selected, old] of [[root, a], [other, b], [other, pr]] as const) { const now = await fixture(selected, '/issues/' + old.number); for (const key of ['id', 'title', 'body', 'state', 'projects']) assert.deepEqual(now[key], old[key]); }
      assert.equal((await fixture(other, '/pulls/' + pr.number)).merged, false); assert.deepEqual(await Promise.all(roots.map(r => fixture(r, '/git/refs'))), refs); assert.equal(successes, decoded); assert.deepEqual(errors, []);
    });
    completed = true; return `Recursive reliable native OAuth: ${checks.length} groups`;
  } finally {
    authorization = undefined; await browser.close(); await app.close();
    writeFileSync(path.join(work, 'project-recursive-native.json'), JSON.stringify({ completed, phase, checks, errors, requests, successes, decoded, realOAuth: true, exactScopes: [...OAUTH_SCOPES], mockedResponses: false, seededBusinessRows: false, readOnlyNativeConsumer: true, portalRecursiveHttpImplemented: false, fullR02_4: false, productionEnabled: false }, null, 2));
  }
}
