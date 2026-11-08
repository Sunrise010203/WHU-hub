import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import path from 'node:path';
import { chromium, type Page } from '@playwright/test';
import { createApp } from '../server/app';
import { OAUTH_SCOPES, type GiteaAdapter } from '../server/gitea';
import type { Identity } from '../server/domain';
import { GiteaCollaboration } from '../server/collaboration';

export async function verifyRepositoryLifecyclePortal(adapter: GiteaAdapter, owner: Identity, recipient: Identity, passwords: Map<string, string>, work: string) {
  const origin = 'http://127.0.0.1:4496', migrationOrigin = 'http://127.0.0.1:4497', checks: string[] = [], service = new GiteaCollaboration(adapter);
  const send = async (actor: Identity, url: string, method = 'GET', body?: unknown) => (await adapter.request<any>(url, actor, { method, ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) })).data;
  const native = (repo: { owner: string; name: string }) => `/api/v1/repos/${repo.owner}/${repo.name}`;
  const { data: oauth } = await adapter.request<{ client_id: string; client_secret: string }>('/api/v1/user/applications/oauth2', owner, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Isolated lifecycle OAuth', redirect_uris: [origin + '/auth/callback'], confidential_client: true }) });
  const source = await service.create(owner, { name: 'lifecycle-import-source', description: 'fictional isolated fixture only', visibility: 'private' });
  const binary = Buffer.from([0, 255, 128, 1, 2, 13, 10]);
  await send(owner, native(source) + '/contents/binary.dat', 'POST', { branch: 'main', message: 'binary import fixture', content: binary.toString('base64') });
  await send(owner, native(source) + '/branches', 'POST', { new_branch_name: 'second', old_branch_name: 'main' });
  await send(owner, native(source) + '/tags', 'POST', { tag_name: 'v-test', target: 'main' });
  const refView = async (repo: { owner: string; name: string }) => ({ branches: (await send(owner, native(repo) + '/branches')).map((b: any) => ({ name: b.name, sha: b.commit.id })), tags: (await send(owner, native(repo) + '/tags')).map((tag: any) => ({ name: tag.name, sha: tag.commit.sha })) });
  let cloneRequests = 0, forbiddenRequests = 0;
  const forbidden = createServer((_req, res) => { forbiddenRequests++; res.writeHead(200).end('must never be reached'); });
  await new Promise<void>((resolve, reject) => { forbidden.once('error', reject); forbidden.listen(4498, '127.0.0.1', resolve); });
  // Disposable fixture Git server: exposes only the freshly created source, not arbitrary native URLs.
  const mirror = createServer(async (req, res) => {
    try {
      const url = new URL(req.url!, migrationOrigin), expected = `/${source.owner}/${source.name}.git`;
      if (url.pathname.startsWith(`/${source.owner}/redirect.git/`)) { res.writeHead(302, { Location: 'http://127.0.0.1:4498/private.git/info/refs?service=git-upload-pack' }).end(); return; }
      if (![(expected + '/info/refs'), (expected + '/git-upload-pack')].includes(url.pathname) || !['GET', 'POST'].includes(req.method!)) { res.writeHead(404).end(); return; }
      cloneRequests++;
      const chunks: Buffer[] = []; let size = 0;
      for await (const chunk of req) { size += chunk.length; if (size > 1024 * 1024) throw Error('fixture request too big'); chunks.push(Buffer.from(chunk)); }
      const response = await fetch(adapter.config.giteaUrl + url.pathname + url.search, { method: req.method, redirect: 'error', headers: { Authorization: `Bearer ${owner.accessToken}`, 'Content-Type': req.headers['content-type'] || 'application/octet-stream', 'Accept-Encoding': 'identity', ...(req.headers['git-protocol'] ? { 'Git-Protocol': String(req.headers['git-protocol']) } : {}) }, ...(req.method === 'POST' ? { body: Buffer.concat(chunks) } : {}), signal: AbortSignal.timeout(15_000) });
      const bytes = Buffer.from(await response.arrayBuffer()); if (bytes.length > 8 * 1024 * 1024) throw Error('fixture response too big');
      res.writeHead(response.status, { 'Content-Type': response.headers.get('content-type') || 'application/octet-stream' }); res.end(bytes);
    } catch { res.writeHead(502).end(); }
  });
  await new Promise<void>((resolve, reject) => { mirror.once('error', reject); mirror.listen(4497, '127.0.0.1', resolve); });
  const probe = { writes: 0, lose: false };
  const baseEnv = { MODE: 'gitea', NODE_ENV: 'test', PORT: '4496', PORTAL_ORIGIN: origin, GITEA_URL: adapter.config.giteaUrl, GITEA_CLIENT_ID: oauth.client_id, GITEA_CLIENT_SECRET: oauth.client_secret, WEB_REPOSITORY_LIFECYCLE_ENABLED: 'true', WEB_REPOSITORY_IMPORT_ENABLED: 'true', WEB_REPOSITORY_IMPORT_ORIGINS: migrationOrigin, WEB_REPOSITORY_IMPORT_EGRESS_POLICY: 'native-restricted', REPOSITORY_LIFECYCLE_DB_PATH: path.join(work, 'lifecycle-journal.sqlite'), SECURITY_DB_PATH: path.join(work, 'lifecycle-audit.sqlite') };
  const makeApp = (env = {}) => createApp({ env: { ...baseEnv, ...env }, staticRoot: false, fetch: async (url, init) => {
    const p = new URL(String(url)).pathname, mutation = !!init?.method && init.method !== 'GET' && (p.startsWith('/api/v1/repos/') || p === '/api/v1/repos/migrate');
    if (mutation) probe.writes++;
    const response = await fetch(url, init);
    if (mutation && probe.lose && response.ok) { probe.lose = false; await response.arrayBuffer(); throw Error('Test transport discarded applied native response'); }
    return response;
  } });
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  const login = async (page: Page, actor: Identity) => {
    const start = await page.request.get(origin + '/auth/login', { maxRedirects: 0 }); assert.equal(start.status(), 302);
    const url = new URL(start.headers().location); assert.deepEqual(url.searchParams.get('scope')!.split(' '), [...OAUTH_SCOPES]);
    const callback = page.waitForResponse(r => r.url().startsWith(origin + '/auth/callback?'));
    await page.goto(url.href);
    const username = page.getByRole('textbox', { name: /用户名或邮箱|Username or Email/ });
    const consent = page.getByRole('button', { name: /授权|Authorize/ });
    let next = await Promise.race([callback.then(() => 'callback'), username.waitFor({ state: 'visible' }).then(() => 'login'), consent.waitFor({ state: 'visible' }).then(() => 'consent')]);
    if (next === 'login') {
      await username.fill(actor.user.login); await page.getByLabel(/^(密码|Password)$/).fill(passwords.get(actor.user.login)!); await page.getByRole('button', { name: /^(登录|Sign In)$/ }).click();
      next = await Promise.race([callback.then(() => 'callback'), consent.waitFor({ state: 'visible' }).then(() => 'consent')]);
    }
    if (next === 'consent') await consent.click();
    assert.equal((await callback).status(), 302); await page.waitForURL(origin + '/');
    const me = await (await page.request.get(origin + '/api/portal/v1/me')).json(); assert.equal(me.user.id, actor.user.id);
    return { origin, 'x-csrf-token': me.csrfToken };
  };
  const base = '/api/portal/v1/';
  let app = await makeApp(), complete = false;
  try {
    await app.listen({ host: '127.0.0.1', port: 4496 });
    const oc = await browser.newContext(), rc = await browser.newContext(), op = await oc.newPage(), rp = await rc.newPage();
    let oh = await login(op, owner); const rh = await login(rp, recipient);
    const post = async (page: Page, headers: Record<string, string>, route: string, data: unknown, expected = 200) => { const response = await page.request.post(origin + base + route, { headers, data }); assert.equal(response.status(), expected, await response.text()); return response.json(); };
    const ownerPost = (route: string, data: unknown, expected = 200) => post(op, oh, route, data, expected);
    const confirm = (repo: { owner: string; name: string }, extra = {}) => ({ operationId: randomUUID(), owner: repo.owner, name: repo.name, confirm: true, ...extra });
    checks.push('two ordinary real browser OAuth sessions retain exactly original product scopes');
    const importInput = { operationId: randomUUID(), name: 'lifecycle-imported', cloneUrl: `${migrationOrigin}/${source.owner}/${source.name}.git`, confirm: true };
    const importedOp = await ownerPost('repos/import', importInput); assert.equal(importedOp.state, 'completed'); assert.ok(cloneRequests > 0);
    const imported = await adapter.repo(owner, importedOp.repositoryId); assert.equal(imported.visibility, 'private'); assert.deepEqual(await refView(imported), await refView(source));
    const commits = async (repo: typeof imported) => (await send(owner, native(repo) + '/commits?sha=main')).map((c: any) => c.sha);
    assert.deepEqual(await commits(imported), await commits(source)); assert.ok((await commits(imported)).length >= 2);
    const importedBytes = await send(owner, native(imported) + '/contents/binary.dat?ref=main'); assert.deepEqual(Buffer.from(importedBytes.content, 'base64'), binary);
    const writeCount = probe.writes; await ownerPost('repos/import', importInput); assert.equal(probe.writes, writeCount);
    checks.push('real native Git migration through fixture-only authenticated-source bridge preserves both branches, tag SHAs, binary blob and full Git objects; replay causes zero native writes (no production Internet/egress certification)');
    const mark = confirm(imported, { expectedTemplate: false, template: true }); await ownerPost(`repos/${imported.id}/template`, mark);
    const generatedOp = await ownerPost(`repos/${imported.id}/generate`, confirm(imported, { newName: 'lifecycle-generated' }));
    const generated = await adapter.repo(owner, generatedOp.repositoryId); assert.equal(generated.visibility, 'private');
    assert.deepEqual(Buffer.from((await send(owner, native(generated) + '/contents/binary.dat?ref=main')).content, 'base64'), binary);
    checks.push('owner template mark and native generation copy binary default-branch contents to independent private repo, without hooks/webhooks');
    const issue = await service.open(owner, imported, 'issues', { title: 'preserve issue', body: 'original body' });
    await service.comment(owner, imported, issue.number, 'preserve comment');
    await send(owner, native(imported) + '/contents/proposal.txt', 'POST', { branch: 'second', message: 'draft fixture', content: Buffer.from('proposal').toString('base64') });
    const pull = await service.open(owner, imported, 'pulls', { title: 'preserve PR', body: 'preserve PR body', head: 'second', base: 'main' });
    await service.setMember(owner, imported, recipient.user.login, 'admin');
    const release = await send(owner, native(imported) + '/releases', 'POST', { tag_name: 'v-test', name: 'preserve release', body: 'release body', draft: true });
    const refs = await refView(imported), issueBefore = await send(owner, native(imported) + `/issues/${issue.number}`), commentsBefore = await send(owner, native(imported) + `/issues/${issue.number}/comments`);
    const pullBefore = await send(owner, native(imported) + `/pulls/${pull.number}`), releaseBefore = await send(owner, native(imported) + `/releases/${release.id}`);
    const begin = probe.writes;
    await post(rp, rh, `repos/${imported.id}/recycle`, confirm(imported, { expectedArchived: false }), 403);
    await ownerPost(`repos/${imported.id}/recycle`, { ...confirm(imported, { expectedArchived: false }), confirm: false }, 400);
    await ownerPost(`repos/${imported.id}/recycle?force=true`, confirm(imported, { expectedArchived: false }), 400);
    await ownerPost(`repos/${imported.id}/recycle`, confirm(imported, { expectedArchived: 'false' }), 400);
    await ownerPost(`repos/${imported.id}/recycle`, confirm(imported, { expectedArchived: false, private: false }), 400);
    const rejectedCsrf = await op.request.post(origin + base + `repos/${imported.id}/recycle`, { headers: { ...oh, origin: 'https://evil.example' }, data: confirm(imported, { expectedArchived: false }) }); assert.equal(rejectedCsrf.status(), 403);
    assert.equal((await op.request.get(origin + base + `repos/${imported.id}/lifecycle?x=1`)).status(), 400);
    assert.equal((await op.request.fetch(origin + base + `repos/${imported.id}/lifecycle`, { method: 'HEAD', data: '{}' })).status(), 400);
    assert.equal(probe.writes, begin);
    checks.push('native admin collaborator is not owner; explicit confirmation, strict types/fields/query, Origin/CSRF and HEAD body checks reject before any mutation');
    const deletion = confirm(imported, { expectedArchived: false }); probe.lose = true;
    await ownerPost(`repos/${imported.id}/recycle`, deletion, 503); assert.equal(probe.writes, begin + 1);
    const opState = await (await op.request.get(origin + base + `repository-operations/${deletion.operationId}`)).json(); assert.equal(opState.state, 'uncertain');
    await ownerPost(`repository-operations/${deletion.operationId}/reconcile`, { confirm: true }); assert.equal(probe.writes, begin + 1);
    for (const route of [`repos/${imported.id}`, `repos/${imported.id}/lifecycle`, `repos/${imported.id}/tree?ref=main`, `repos/${imported.id}/issues`]) assert.equal((await op.request.get(origin + base + route)).status(), 404, route);
    const listed = await (await op.request.get(origin + base + 'repos?scope=mine')).json(); assert.ok(!listed.items.some((r: any) => r.id === imported.id));
    const binResponse = await op.request.get(origin + base + 'repository-recycle-bin'); assert.equal(binResponse.headers()['cache-control'], 'no-store, private');
    const entry = (await binResponse.json()).items.find((r: any) => r.repositoryId === imported.id); assert.equal(entry.version, deletion.operationId);
    assert.equal((await (await rp.request.get(origin + base + 'repository-recycle-bin')).json()).items.length, 0);
    checks.push('lost applied recycle response is503 with durable journal; explicit reconciliation is read-only; ordinary detail/tree/issues/list access is excluded and bin is owner-only/private');
    await app.close(); app = await makeApp({ WEB_REPOSITORY_LIFECYCLE_ENABLED: 'false', WEB_REPOSITORY_IMPORT_ENABLED: 'false' });
    await app.listen({ host: '127.0.0.1', port: 4496 }); oh = await login(op, owner);
    assert.equal((await op.request.get(origin + base + `repos/${imported.id}`)).status(), 404);
    await ownerPost(`repository-recycle-bin/${imported.id}/restore`, confirm(imported, { version: entry.version, restoreName: imported.name }), 503);
    await app.close(); app = await makeApp(); await app.listen({ host: '127.0.0.1', port: 4496 }); oh = await login(op, owner);
    const duplicate = await service.create(owner, { name: imported.name, description: 'occupy old name using another new fixture', visibility: 'private' }); assert.notEqual(duplicate.id, imported.id);
    await ownerPost(`repository-recycle-bin/${imported.id}/restore`, confirm(imported, { version: entry.version, restoreName: imported.name }), 409);
    const restoreName = 'lifecycle-recovered';
    await ownerPost(`repository-recycle-bin/${imported.id}/restore`, confirm(imported, { version: entry.version, restoreName }));
    const restored = await adapter.repo(owner, imported.id); assert.equal(restored.name, restoreName); assert.equal(restored.visibility, 'private'); assert.equal(restored.archived, false);
    assert.deepEqual(await refView(restored), refs);
    assert.equal((await send(owner, native(restored) + `/issues/${issue.number}`)).id, issueBefore.id);
    assert.equal((await send(owner, native(restored) + `/issues/${issue.number}`)).body, issueBefore.body);
    assert.deepEqual((await send(owner, native(restored) + `/issues/${issue.number}/comments`)).map((r: any) => ({ id: r.id, body: r.body })), commentsBefore.map((r: any) => ({ id: r.id, body: r.body })));
    const restoredPull = await send(owner, native(restored) + `/pulls/${pull.number}`); assert.equal(restoredPull.id, pullBefore.id); assert.equal(restoredPull.state, pullBefore.state); assert.equal(restoredPull.body, pullBefore.body);
    const releaseAfter = await send(owner, native(restored) + `/releases/${release.id}`);
    for (const key of ['id', 'tag_name', 'name', 'body', 'draft', 'created_at']) assert.equal(releaseAfter[key], releaseBefore[key]);
    assert.equal((await adapter.repo(recipient, restored.id)).permissions.admin, true);
    assert.deepEqual(Buffer.from((await send(owner, native(restored) + '/contents/binary.dat?ref=main')).content, 'base64'), binary);
    checks.push('journal and exclusion survive process restart and disabled flag; occupied original name409 does not overwrite another repo; explicit alternate-name private restore retains ID/refs/binary/Issue/comments/PR/release/member permission');
    const transfer = (repo: typeof generated) => confirm(repo, { newOwner: recipient.user.login, newOwnerId: recipient.user.id });
    await ownerPost(`repos/${generated.id}/transfer`, transfer(generated));
    // New recipient session after portal restart, without privileged token delegation.
    const newRh = await login(rp, recipient);
    await post(rp, newRh, `repos/${generated.id}/transfer/reject`, confirm(generated, { recipientId: recipient.user.id }));
    await ownerPost(`repos/${generated.id}/transfer`, transfer(generated));
    await post(rp, newRh, `repos/${generated.id}/transfer/accept`, confirm(generated, { recipientId: recipient.user.id }));
    assert.equal((await adapter.repo(recipient, generated.id)).ownerId, recipient.user.id);
    checks.push('real sender/recipient OAuth transfer request, recipient reject, repeat distinct request and recipient accept retain native ID and change actual ownership');
    const finalDelete = confirm(restored, { expectedArchived: false }); await ownerPost(`repos/${restored.id}/recycle`, finalDelete);
    const purge = confirm(restored, { version: finalDelete.operationId, permanentlyDelete: true });
    await ownerPost(`repository-recycle-bin/${restored.id}/purge`, { ...purge, permanentlyDelete: false }, 400);
    await ownerPost(`repository-recycle-bin/${restored.id}/purge`, purge);
    await assert.rejects(adapter.repo(owner, restored.id));
    await ownerPost(`repository-recycle-bin/${restored.id}/restore`, confirm(restored, { version: finalDelete.operationId, restoreName }), 404);
    checks.push('separate double-confirmed irreversible native DELETE removes only the disposable fixture; product does not pretend purge has undelete');
    const redirected = { operationId: randomUUID(), name: 'lifecycle-redirect-denied', cloneUrl: `${migrationOrigin}/${source.owner}/redirect.git`, confirm: true };
    await ownerPost('repos/import', redirected, 503);
    await assert.rejects(send(owner, '/api/v1/repos/migrate', 'POST', { repo_name: 'lifecycle-forbidden-direct', repo_owner: owner.user.login, clone_addr: `http://127.0.0.1:4498/${source.owner}/forbidden.git`, private: true, service: 'git' }));
    assert.equal(forbiddenRequests, 0, 'native migration policy must block redirect and disallowed-port egress before connecting');
    checks.push('native strict migration egress denies redirected and direct unapproved port, with zero requests reaching the trap server; production DNS/TLS/firewall configuration remains separately required');
    // Leave a separate retained fixture for the stopped-instance backup/restore drill.
    await send(owner, native(duplicate) + '/contents/binary.dat', 'POST', { branch: 'main', message: 'offline recovery fixture', content: binary.toString('base64') });
    const recoveryIssue = await service.open(owner, duplicate, 'issues', { title: 'offline recovery issue', body: 'retained offline body' });
    const recoveryComment = await service.comment(owner, duplicate, recoveryIssue.number, 'retained offline comment');
    await service.setMember(owner, duplicate, recipient.user.login, 'read');
    const recoveryRefs = await refView(duplicate), recoveryDelete = confirm(duplicate, { expectedArchived: false });
    await ownerPost(`repos/${duplicate.id}/recycle`, recoveryDelete);
    const recoveryEntry = (await (await op.request.get(origin + base + 'repository-recycle-bin')).json()).items.find((r: any) => r.repositoryId === duplicate.id);
    const recoveryNativeIssue = await send(owner, `/api/v1/repos/${recoveryEntry.owner}/${recoveryEntry.storedName}/issues/${recoveryIssue.number}`);
    writeFileSync(path.join(work, 'repository-recovery-fixture.json'), JSON.stringify({ entry: recoveryEntry, refs: recoveryRefs, issueNumber: recoveryIssue.number, issueId: recoveryNativeIssue.id, issueBody: 'retained offline body', commentId: recoveryComment.id, commentBody: 'retained offline comment', binary: binary.toString('base64') }, null, 2));
    complete = true;
  } finally {
    await app.close(); await browser.close(); await new Promise<void>(resolve => mirror.close(() => resolve())); await new Promise<void>(resolve => forbidden.close(() => resolve()));
    writeFileSync(path.join(work, 'repository-lifecycle-portal-report.json'), JSON.stringify({ timestamp: new Date().toISOString(), complete, isolated: true, realOAuth: true, scopes: [...OAUTH_SCOPES], nativeWrites: probe.writes, cloneRequests, forbiddenRequests, responseLoss: 'TEST_TRANSPORT_DISCARDS_SUCCESSFUL_APPLIED_NATIVE_REPLY', checks, productionEgressCertified: false, productionDisasterRecoveryCertified: false }, null, 2));
  }
  return `${checks.length} real OAuth lifecycle groups`;
}
