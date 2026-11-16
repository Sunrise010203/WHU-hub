// Every business response is forwarded from a fresh native instance; fault hooks use actual native revocation.
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { chromium, type Page } from '@playwright/test';
import { createApp } from '../server/app';
import { OAUTH_SCOPES, type GiteaAdapter } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';
import type { Identity } from '../server/domain';
import { prepareReleaseAssets, releaseAssetBytes } from './verify-release-assets-gate';

export async function verifyReleaseAssetDeletePortal(adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, member: Identity, passwords: Map<string, string>, work: string) {
  const origin = adapter.config.portalOrigin, api = origin + '/api/portal/v1', checks: string[] = [], errors: string[] = [], evidence: Record<string, any> = {}, nativeApiRequests: { method: string; path: string }[] = [];
  let completed = false, phase = 'startup', hook: undefined | ((p: string, method: string) => Promise<void>);
  const oauth = (await adapter.request<any>('/api/v1/user/applications/oauth2', owner, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Release asset deletion acceptance', confidential_client: true, redirect_uris: [origin + '/auth/callback'] }) })).data;
  const dbPath = path.join(work, 'release-asset-delete-security.sqlite');
  const app = await createApp({ env: { MODE: 'gitea', NODE_ENV: 'test', PORTAL_ORIGIN: origin, GITEA_URL: adapter.config.giteaUrl, GITEA_CLIENT_ID: oauth.client_id, GITEA_CLIENT_SECRET: oauth.client_secret, WEB_RELEASES_ENABLED: 'true', WEB_RELEASE_ASSETS_ENABLED: 'true', WEB_RELEASE_ASSET_DELETE_ENABLED: 'true', AGENT_ENABLED: 'false', SECURITY_DB_PATH: dbPath, CAMPUS_DB_PATH: path.join(work, 'campus.sqlite') }, fetch: async (url, init) => {
    const p = new URL(String(url)).pathname, method = init?.method || 'GET';
    if (p.startsWith('/api/v1/') || p.startsWith('/attachments/')) nativeApiRequests.push({ method, path: p });
    const response = await fetch(url, init); await hook?.(p, method); return response;
  } });
  const browser = await chromium.launch({ channel: process.platform === 'win32' ? 'msedge' : undefined, headless: true });
  const step = async (name: string, run: () => Promise<void>) => { phase = name; await run(); checks.push(name); console.log('PASS Release asset delete OAuth: ' + name); };
  const login = async (actor: Identity) => {
    const context = await browser.newContext(), page = await context.newPage(); page.setDefaultTimeout(20000); page.on('pageerror', e => errors.push(e.message));
    const start = await page.request.get(origin + '/auth/login', { maxRedirects: 0 }); assert.equal(start.status(), 302); const target = new URL(start.headers().location); assert.deepEqual(target.searchParams.get('scope')!.split(' '), [...OAUTH_SCOPES]);
    const callback = page.waitForResponse(r => r.url().startsWith(origin + '/auth/callback?')); await page.goto(target.href);
    await page.getByRole('textbox', { name: /用户名或邮箱|Username or Email/ }).fill(actor.user.login); await page.getByLabel(/^(密码|Password)$/).fill(passwords.get(actor.user.login)!); await page.getByRole('button', { name: /^(登录|Sign In)$/ }).click();
    const consent = page.getByRole('button', { name: /授权|Authorize/ }); if (await Promise.race([callback.then(() => 'callback'), consent.waitFor({ state: 'visible' }).then(() => 'consent')]) === 'consent') await consent.click();
    assert.equal((await callback).status(), 302); await page.waitForURL(origin + '/'); await page.waitForLoadState('networkidle'); const me = await (await page.request.get(api + '/me')).json(); assert.equal(me.user.id, actor.user.id);
    return { page, headers: { Origin: origin, 'X-CSRF-Token': me.csrfToken } };
  };
  const call = async (s: { page: Page; headers: Record<string, string> }, url: string, method = 'GET', data?: unknown, status = 200) => {
    const r = await s.page.request.fetch(api + url, { method, headers: s.headers, ...(data === undefined ? {} : { data }) }); assert.equal(r.status(), status, (await r.text()).slice(0, 250)); assert.equal(r.headers()['cache-control'], 'no-store, private'); return r.json();
  };
  const body = (revision: string) => ({ expectedRevision: revision, confirm: true, nonAtomic: true, irreversible: true });
  const projection = (rows: any[]) => rows.map(({ id, name, uuid, size, created_at }: any) => ({ id, name, uuid, size, created_at }));
  // A nested repository's counters/updated_at are native side effects, not PR content or ref identity.
  const pullProjection = (p: any) => ({ id: p.id, number: p.number, title: p.title, body: p.body, state: p.state, merged: p.merged, head: [p.head.repo_id, p.head.repo.id, p.head.repo.owner.id, p.head.repo.owner.login, p.head.label, p.head.ref, p.head.sha], base: [p.base.repo_id, p.base.repo.id, p.base.repo.owner.id, p.base.repo.owner.login, p.base.label, p.base.ref, p.base.sha] });
  try {
    await app.listen({ host: '127.0.0.1', port: Number(new URL(origin).port) });
    const a = await login(owner), b = await login(member), f = await prepareReleaseAssets(adapter, service, owner, member), repo = '/repos/' + f.repo.id, release = repo + '/releases/' + f.releases[0].id;
    const route = release + '/assets/' + f.assets[0].id + '/delete', draft = repo + '/releases/' + f.releases[1].id + '/assets/' + f.assets[1].id + '/delete';
    const refs = await f.send('/git/refs'), before = await f.send('/releases/' + f.releases[0].id), catalog = projection(before.assets), deleted: number[] = [];
    const issue = await f.send('/issues', 'POST', { title: 'Untouched Issue', body: 'Private original Issue' }), pullBranch = await f.send('/branches', 'POST', { old_branch_name: 'main', new_branch_name: 'untouched-pull' });
    assert.ok(pullBranch); await f.send('/contents/untouched.txt', 'POST', { branch: 'untouched-pull', message: 'Fixture PR', content: Buffer.from('private fixture\n').toString('base64') });
    const pull = await f.send('/pulls', 'POST', { title: 'Untouched PR', base: 'main', head: 'untouched-pull' }), preservedRefs = await f.send('/git/refs');
    assert.ok(preservedRefs.length >= refs.length);
    await step('real exact-four-scope nonadmin writer confirms target-bound published and draft deletion without byte reads', async () => {
      await call(b, route + '/manage', 'GET', undefined, 403); await service.setMember(owner, f.repo, member.user.login, 'write'); assert.equal((await adapter.repo(member, f.repo.id)).permissions.admin, false);
      const own = await call(a, route + '/manage'), mine = await call(b, route + '/manage'); assert.notEqual(own.revision, mine.revision); assert.equal(mine.irreversible, true); assert.doesNotMatch(JSON.stringify(mine), /PRIVATE|uuid|url|author|body|download_count/);
      await call(b, route, 'POST', body(own.revision), 409);
      const peerRoute = release + '/assets/' + f.publishedAssets[1].id + '/delete'; await call(b, peerRoute, 'POST', body(mine.revision), 409);
      for (const [url, asset] of [[route, f.assets[0]], [draft, f.assets[1]]] as const) {
        const s = await call(b, url + '/manage'), r = await call(b, url, 'POST', body(s.revision)); assert.deepEqual(r, { deleted: true, releaseId: url === draft ? f.releases[1].id : f.releases[0].id, assetId: asset.id, nonAtomic: true, irreversible: true }); deleted.push(asset.id);
        await call(b, url, 'POST', body(s.revision), 409); await call(b, url + '/manage', 'GET', undefined, 404);
      }
      assert.ok(!nativeApiRequests.some(r => r.path.startsWith('/attachments/'))); evidence.managementAndDeleteReadNoBytes = true; evidence.successfulDeletes = deleted;
    });
    await step('complete remaining catalog fixed Release tag refs and unrelated Issue PR survive; selected UUID no longer readable', async () => {
      const remaining = await f.send('/releases/' + f.releases[0].id); for (const k of ['id', 'name', 'body', 'draft', 'prerelease', 'tag_name', 'author']) assert.deepEqual(remaining[k], before[k]);
      assert.deepEqual(projection(remaining.assets), catalog.filter(x => x.id !== f.assets[0].id)); assert.deepEqual(remaining.assets.map((x: any) => x.download_count), before.assets.filter((x: any) => x.id !== f.assets[0].id).map((x: any) => x.download_count));
      const bytes = await fetch(adapter.config.giteaUrl + '/attachments/' + f.assets[0].uuid, { headers: { Authorization: 'Bearer ' + member.accessToken }, redirect: 'manual' }); assert.equal(bytes.status, 404); await bytes.arrayBuffer();
      const peer = await adapter.request<Uint8Array>('/attachments/' + f.publishedAssets[1].uuid, owner, {}, 'bytes'); assert.deepEqual(Buffer.from(peer.data), releaseAssetBytes);
      assert.deepEqual(await f.send('/issues/' + issue.number), issue); assert.deepEqual(await f.send('/git/refs'), preservedRefs); assert.deepEqual(pullProjection(await f.send('/pulls/' + pull.number)), pullProjection(pull));
      evidence.peerBytesCheckedOutsideProductDeletion = true; evidence.releasePeersIssuePullRefsPreserved = true;
    });
    const guarded = release + '/assets/' + f.publishedAssets[1].id + '/delete';
    await step('archive unit foreign binding downgrade and actual native revocation deny preview and mutation', async () => {
      const s = await call(b, guarded + '/manage'), v = body(s.revision);
      for (const [change, status] of [[{ archived: true }, 409], [{ has_releases: false }, 422]] as const) { await f.send('', 'PATCH', change); await call(b, guarded + '/manage', 'GET', undefined, status); await call(b, guarded, 'POST', v, status); await f.send('', 'PATCH', { archived: false, has_releases: true }); }
      await call(a, '/repos/' + f.foreign.id + '/releases/' + f.releases[0].id + '/assets/' + f.publishedAssets[1].id + '/delete/manage', 'GET', undefined, 404);
      const foreignRelease = repo + '/releases/' + f.releases[2].id + '/assets/' + f.publishedAssets[1].id + '/delete'; await call(b, foreignRelease + '/manage', 'GET', undefined, 404); await call(b, foreignRelease, 'POST', v, 409);
      await service.setMember(owner, f.repo, member.user.login, 'read'); await call(b, guarded, 'POST', v, 403); await service.setMember(owner, f.repo, member.user.login, 'write');
      await service.setMember(owner, f.repo, member.user.login, null); await call(b, guarded + '/manage', 'GET', undefined, 404); await call(b, guarded, 'POST', v, 404); await service.setMember(owner, f.repo, member.user.login, 'write'); evidence.actualRevocations = 1;
    });
    await step('actual native revocation inside final preflight causes zero DELETE requests and no attachment change', async () => {
      const s = await call(b, guarded + '/manage'), start = nativeApiRequests.length; let lists = 0;
      hook = async (p, method) => { if (method === 'GET' && p === f.root + '/releases/' + f.releases[0].id + '/assets' && ++lists === 2) { hook = undefined; await service.setMember(owner, f.repo, member.user.login, null); evidence.actualRevocations++; } };
      await call(b, guarded, 'POST', body(s.revision), 404); hook = undefined; assert.ok(!nativeApiRequests.slice(start).some(r => r.method === 'DELETE')); assert.ok((await f.send('/releases/' + f.releases[0].id + '/assets')).some((x: any) => x.id === f.publishedAssets[1].id));
      await service.setMember(owner, f.repo, member.user.login, 'write'); evidence.preflightRevocationNoDelete = true;
    });
    await step('actual native DELETE followed immediately by real revocation returns uncertain503 with independent owner readback and no replay', async () => {
      const s = await call(b, guarded + '/manage'), start = nativeApiRequests.length;
      hook = async (p, method) => { if (method === 'DELETE' && p.endsWith('/assets/' + f.publishedAssets[1].id)) { hook = undefined; await service.setMember(owner, f.repo, member.user.login, null); evidence.actualRevocations++; } };
      const unknown = await call(b, guarded, 'POST', body(s.revision), 503); hook = undefined; assert.equal(unknown.error.code, 'RELEASE_ASSET_DELETE_UNCERTAIN');
      assert.deepEqual(nativeApiRequests.slice(start).filter(r => r.method !== 'GET').map(r => r.method), ['DELETE']); assert.ok(!(await f.send('/releases/' + f.releases[0].id + '/assets')).some((x: any) => x.id === f.publishedAssets[1].id));
      await call(b, guarded + '/manage', 'GET', undefined, 404); await service.setMember(owner, f.repo, member.user.login, 'write'); await call(b, guarded, 'POST', body(s.revision), 409); evidence.unknownDeletedId = f.publishedAssets[1].id; evidence.uncertainIndependentlyVerified = true;
    });
    await step('strict confirmations CSRF Origin empty HEAD logout and independent flags remain enforced', async () => {
      const url = release + '/assets/' + f.publishedAssets[2].id + '/delete', s = await call(b, url + '/manage'), v = body(s.revision), head = await b.page.request.head(api + url + '/manage', { headers: b.headers }); assert.equal(head.status(), 200); assert.equal(await head.text(), '');
      for (const method of ['GET', 'HEAD']) assert.equal((await b.page.request.fetch(api + url + '/manage', { method, headers: b.headers, data: {} })).status(), 400);
      await call(b, url + '/manage?x=1', 'GET', undefined, 400); for (const key of ['confirm', 'nonAtomic', 'irreversible']) await call(b, url, 'POST', { ...v, [key]: false }, 400); await call(b, url, 'POST', { ...v, name: 'unexpected' }, 400);
      assert.equal((await b.page.request.post(api + url, { data: v })).status(), 403); assert.equal((await b.page.request.post(api + url, { data: v, headers: { ...b.headers, Origin: 'https://foreign.invalid' } })).status(), 403);
      for (const other of [release + '/assets/upload', release + '/assets/' + f.publishedAssets[2].id + '/rename', release + '/delete', release + '/publish']) await call(b, other, 'POST', {}, 503);
      await b.page.request.post(origin + '/auth/logout', { headers: b.headers }); await call(b, url + '/manage', 'GET', undefined, 401); await call(b, url, 'POST', v, 403); assert.deepEqual(errors, []);
    });
    assert.deepEqual(await f.send('/git/refs'), preservedRefs); assert.deepEqual(await f.send('/issues/' + issue.number), issue); assert.deepEqual(pullProjection(await f.send('/pulls/' + pull.number)), pullProjection(pull));
    const remaining = await f.send('/releases/' + f.releases[0].id); assert.deepEqual(projection(remaining.assets), catalog.filter(x => ![f.assets[0].id, f.publishedAssets[1].id].includes(x.id)));
    evidence.finalPublishedAssets = remaining.assets.length; completed = true;
  } finally {
    await browser.close(); await app.close();
    try { if (completed) { assert.deepEqual(errors, []); const db = new DatabaseSync(dbPath, { readOnly: true }); try { const rows = db.prepare('SELECT event,detail FROM security_audit ORDER BY id').all(); assert.deepEqual(rows.map(r => r.event), ['release_assets.deleted', 'release_assets.deleted']); for (const row of rows) assert.match(String(row.detail), /^\d+:\d+:non-atomic$/); evidence.idOnlyAudit = rows; } finally { db.close(); } } }
    catch (error) { completed = false; throw error; }
    finally { writeFileSync(path.join(work, 'release-asset-delete-portal.json'), JSON.stringify({ completed, phase, checks, evidence, errors, nativeApiRequests, realOAuth: true, exactScopes: OAUTH_SCOPES, mockedResponses: false, seededBusinessRows: false, newUi: false, productionEnabled: false }, null, 2)); }
  }
  return `Release asset deletion real OAuth ${checks.length} groups`;
}
