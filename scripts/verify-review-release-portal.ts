// Real OAuth and built UI against a fresh native fixture. No routing mocks or seeded business rows.
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { chromium, expect } from '@playwright/test';
import { createApp } from '../server/app';
import { OAUTH_SCOPES, type GiteaAdapter } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';
import type { Identity } from '../server/domain';

export async function verifyReviewReleasePortal(adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, writer: Identity, passwords: Map<string, string>, work: string) {
  const origin = adapter.config.portalOrigin, api = origin + '/api/portal/v1', checks: string[] = [], errors: string[] = [], evidence: Record<string, any> = {}, screenshots: string[] = [];
  const { data: oauth } = await adapter.request<any>('/api/v1/user/applications/oauth2', owner, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Review Release acceptance', confidential_client: true, redirect_uris: [origin + '/auth/callback'] }) });
  const dbPath = path.join(work, 'review-release-security.sqlite');
  const app = await createApp({ env: { MODE: 'gitea', NODE_ENV: 'test', PORTAL_ORIGIN: origin, GITEA_URL: adapter.config.giteaUrl, GITEA_CLIENT_ID: oauth.client_id, GITEA_CLIENT_SECRET: oauth.client_secret, WEB_RELEASES_ENABLED: 'true', WEB_RELEASE_MANAGE_ENABLED: 'true', AGENT_ENABLED: 'false', SECURITY_DB_PATH: dbPath, CAMPUS_DB_PATH: path.join(work, 'campus.sqlite') } });
  const browser = await chromium.launch({ channel: process.platform === 'win32' ? 'msedge' : undefined, headless: true }); let completed = false, phase = 'startup';
  const step = async (name: string, run: () => Promise<void>) => { phase = name; await run(); checks.push(name); console.log('PASS review/release OAuth: ' + name); };
  const login = async (actor: Identity) => {
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } }), page = await context.newPage(); page.setDefaultTimeout(20000); page.on('pageerror', e => errors.push(e.message));
    const r = await page.request.get(origin + '/auth/login', { maxRedirects: 0 }), target = new URL(r.headers().location); assert.equal(r.status(), 302); assert.deepEqual(target.searchParams.get('scope')!.split(' '), [...OAUTH_SCOPES]);
    const callback = page.waitForResponse(r => r.url().startsWith(origin + '/auth/callback?'));
    await page.goto(target.href); await page.getByRole('textbox', { name: /用户名或邮箱|Username or Email/ }).fill(actor.user.login); await page.getByLabel(/^(密码|Password)$/).fill(passwords.get(actor.user.login)!); await page.getByRole('button', { name: /^(登录|Sign In)$/ }).click();
    const consent = page.getByRole('button', { name: /授权|Authorize/ }); if (await Promise.race([callback.then(() => 'callback'), consent.waitFor({ state: 'visible' }).then(() => 'consent')]) === 'consent') await consent.click();
    assert.equal((await callback).status(), 302); await page.waitForURL(origin + '/');
    const me = await (await page.request.get(api + '/me')).json(); assert.equal(me.user.id, actor.user.id); return { page, headers: { Origin: origin, 'X-CSRF-Token': me.csrfToken } };
  };
  const call = async (session: Awaited<ReturnType<typeof login>>, route: string, method = 'GET', data?: unknown, status = 200) => {
    const r = await session.page.request.fetch(api + route, { method, headers: session.headers, ...(data === undefined ? {} : { data }) }); assert.equal(r.status(), status, `${method} ${route}: ${r.status()} ${(await r.text()).slice(0, 150)}`); return r.json();
  };
  try {
    await app.listen({ host: '127.0.0.1', port: Number(new URL(origin).port) });
    const a = await login(owner), b = await login(writer), repo = await service.create(owner, { name: 'review-release-oauth', description: '', visibility: 'private' }); evidence.repoId = repo.id;
    await service.setMember(owner, repo, writer.user.login, 'write'); assert.equal((await adapter.repo(writer, repo.id)).permissions.admin, false);
    const root = `/api/v1/repos/${repo.owner}/${repo.name}`, portal = `/repos/${repo.id}`, native = async (suffix: string, method = 'GET', data?: unknown, actor = owner) => (await adapter.request<any>(root + suffix, actor, { method, ...(data === undefined ? {} : data instanceof FormData ? { body: data } : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) }) })).data;
    const baseline = (await native('/branches/main')).commit.id;
    await native('/branches', 'POST', { new_branch_name: 'topic', old_branch_name: 'main' });
    await native('/contents/review.txt', 'POST', { branch: 'topic', message: 'Native review fixture', content: Buffer.from('private fixture\n').toString('base64') }, writer);
    const pr = await native('/pulls', 'POST', { title: 'Pending draft must remain private', base: 'main', head: 'topic' }, writer), rp = `/pulls/${pr.number}/reviews`;
    const pending = await native(rp, 'POST', { event: 'PENDING', body: 'PRIVATE-PENDING-FIXTURE', commit_id: pr.head.sha, comments: [{ path: 'review.txt', new_position: 1, old_position: 0, body: 'UNSEEN-OAUTH-LINE' }] });
    const reviewBefore = await native(`${rp}/${pending.id}`), commentsBefore = await native(`${rp}/${pending.id}/comments`);
    await step('real same-repo UI explains unavailable reviews; direct OAuth submissions do not publish existing native drafts', async () => {
      for (const session of [a, b]) {
        await session.page.goto(origin + `/repo/${repo.id}/pulls/${pr.number}`); await expect(session.page.getByText(/门户暂不支持提交审核：原生服务可能同时发布/)).toBeVisible(); await expect(session.page.getByRole('button', { name: '提交审核', exact: true })).toHaveCount(0); await expect(session.page.getByLabel('PR 文件差异')).toContainText('+private fixture');
        for (const event of ['COMMENT', 'APPROVED', 'REQUEST_CHANGES']) { const r = await call(session, portal + rp, 'POST', { event, body: 'Explicit text only', commit: pr.head.sha }, 422); assert.equal(r.error.code, 'REVIEW_DRAFT_ISOLATION_UNSUPPORTED'); }
      }
      assert.deepEqual(await native(`${rp}/${pending.id}`), reviewBefore); assert.deepEqual(await native(`${rp}/${pending.id}/comments`), commentsBefore);
      await a.page.getByLabel('评论内容', { exact: true }).fill('Ordinary discussion is not approval'); await a.page.getByRole('button', { name: '发表评论', exact: true }).click(); await expect(a.page.locator('.collab-comments')).toContainText('Ordinary discussion is not approval');
      assert.equal((await native(`/issues/${pr.number}/comments`))[0].body, 'Ordinary discussion is not approval'); assert.equal((await native(`${rp}/${pending.id}`)).state, 'PENDING');
      await a.page.evaluate(() => window.scrollTo(0, 0));
      const shot = 'review-draft-safe-ui.png'; await a.page.screenshot({ path: path.join(work, shot), fullPage: true }); screenshots.push(shot);
      evidence.review = { blockedEventsPerRole: 3, unchangedNativePendingAndLineComments: true, ordinaryDiscussionNotApproval: true };
    });
    const rows: any[] = [], refs = async () => (await native('/git/refs')).map((r: any) => [r.ref, r.object.type, r.object.sha]).sort();
    await step('OAuth owner and ordinary writer edit draft/published Releases while author, publication state, tags and assets stay fixed', async () => {
      for (const draft of [true, false]) {
        const name = draft ? 'light' : 'annotated'; await native('/tags', 'POST', { tag_name: name, target: baseline, ...(draft ? {} : { message: 'Annotated fixture' }) });
        const row = await native('/releases', 'POST', { tag_name: name, name, body: 'Original', prerelease: false, draft });
        const form = new FormData(); form.append('attachment', new Blob(['Synthetic attachment, never executed']), 'fixture.txt'); const asset = await native(`/releases/${row.id}/assets`, 'POST', form); rows.push({ ...row, assetId: asset.id });
        const p = portal + `/releases/${row.id}`, before = await call(a, p + '/management'); assert.equal(before.assetCount, 1);
        for (const [session, label] of [[a, 'Owner'], [b, 'Writer']] as const) {
          const snap = await call(session, p + '/management'), edited = await call(session, p, 'PATCH', { expectedRevision: snap.revision, confirm: true, nonAtomic: true, name: `${label} edited ${name}`, body: 'Safe explicit fields', prerelease: true });
          assert.equal(edited.release.draft, draft); assert.equal(edited.release.author.id, owner.user.id); assert.deepEqual(edited.release.tag, snap.release.tag); assert.equal(edited.assetCount, 1);
        }
        await call(a, p, 'PATCH', { expectedRevision: before.revision, confirm: true, nonAtomic: true, name: 'Stale', body: '', prerelease: false }, 409);
        const stored = await native(`/releases/${row.id}`); assert.equal(stored.body, 'Safe explicit fields'); assert.equal(stored.author.id, owner.user.id); assert.equal(stored.draft, draft); assert.equal(stored.assets[0].id, asset.id);
      }
      evidence.releaseEdits = { ownerAndNonAdminWriter: true, draftAndPublished: true, originalAuthorPreserved: true, assetsPreserved: true, uiAvailable: false };
    });
    await step('readonly cannot get management snapshots/edit/delete; draft remains hidden and publication action stays disabled', async () => {
      await service.setMember(owner, repo, writer.user.login, 'read');
      for (const row of rows) {
        const p = portal + `/releases/${row.id}`, snapshot = await call(a, p + '/management'), input = { expectedRevision: snapshot.revision, confirm: true, nonAtomic: true };
        await call(b, p + '/management', 'GET', undefined, 403); await call(b, p, 'PATCH', { ...input, name: 'Denied', body: '', prerelease: false }, 403); await call(b, p + '/delete', 'POST', { ...input, confirmDeleteAssets: true }, 403);
        await call(b, p, 'GET', undefined, row.draft ? 404 : 200);
      }
      await call(a, portal + `/releases/${rows[0].id}/publish`, 'POST', { expected: 'no', confirm: true }, 503); await service.setMember(owner, repo, writer.user.login, 'write');
    });
    await step('OAuth writer deletes draft and owner deletes published Release; attachments disappear but all refs and tags stay fixed', async () => {
      const before = await refs();
      for (const [index, row] of rows.entries()) {
        const session = index === 0 ? b : a, p = portal + `/releases/${row.id}`, snap = await call(session, p + '/management');
        await call(session, p + '/delete', 'POST', { expectedRevision: snap.revision, confirm: true, nonAtomic: true }, 400);
        const r = await call(session, p + '/delete', 'POST', { expectedRevision: snap.revision, confirm: true, nonAtomic: true, confirmDeleteAssets: true }); assert.equal(r.deleted, true); await call(a, p, 'GET', undefined, 404);
        await assert.rejects(native(`/releases/${row.id}/assets/${row.assetId}`)); assert.equal((await native('/tags/' + row.tag_name)).commit.sha, baseline);
      }
      assert.deepEqual(await refs(), before); evidence.deletion = { writerDeletedDraft: true, ownerDeletedPublished: true, assetsDeleted: true, refsUnchanged: true, uiAvailable: false };
    });
    await step('revocation hides management/API context; logout invalidates private reads and UI has no runtime errors', async () => {
      await service.setMember(owner, repo, writer.user.login, null); await call(b, portal + '/releases/1/management', 'GET', undefined, 404);
      await b.page.goto(origin + `/repo/${repo.id}/pulls/${pr.number}`); await expect(b.page.getByRole('alert').first()).toBeVisible(); await expect(b.page.locator('body')).not.toContainText('private fixture');
      await a.page.getByRole('button', { name: '退出登录', exact: true }).click(); await call(a, portal + '/releases', 'GET', undefined, 401); assert.deepEqual(errors, []);
    });
    completed = true;
  } finally {
    await browser.close(); await app.close();
    if (completed) {
      const db = new DatabaseSync(dbPath, { readOnly: true }); try {
        const rows = db.prepare("SELECT event,actor,detail FROM security_audit WHERE repo=? AND event IN ('release.edited','release.deleted') ORDER BY id").all(evidence.repoId); assert.equal(rows.length, 6); assert.ok(!JSON.stringify(rows).includes('Safe explicit fields')); evidence.audit = rows;
      } finally { db.close(); }
    }
    writeFileSync(path.join(work, 'review-release-portal.json'), JSON.stringify({ completed, phase, checks, evidence, errors, screenshots, realOAuth: true, exactScopes: OAUTH_SCOPES, mocked: false, seededBusinessRows: false, releaseUiImplemented: false, safeReviewSubmissionImplemented: false, productionEnabled: false }, null, 2));
  }
  return `review/release real OAuth: ${checks.length} groups; review safety UI and Release API-only slice`;
}
