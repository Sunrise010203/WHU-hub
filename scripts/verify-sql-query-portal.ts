// Fresh-instance API acceptance. Volume rows are explicitly synthetic, not independent native submissions/scans.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import net from 'node:net';
import { chromium, type Page } from '@playwright/test';
import { createApp } from '../server/app';
import { CampusStore } from '../server/campus-store';
import { SecurityStore } from '../server/security-store';
import { OAUTH_SCOPES, type GiteaAdapter } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';
import type { Identity } from '../server/domain';
import type { CampusSubmissionDetail } from '../shared/campus';

export async function verifySqlQueryPortal(adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, student: Identity, other: Identity, passwords: Map<string, string>, work: string) {
  const listener = net.createServer(); await new Promise<void>(resolve => listener.listen(0, '127.0.0.1', resolve)); const port = (listener.address() as net.AddressInfo).port; await new Promise<void>(resolve => listener.close(() => resolve()));
  const origin = `http://127.0.0.1:${port}`, base = origin + '/api/portal/v1', checks: string[] = [];
  const { data: oauth } = await adapter.request<any>('/api/v1/user/applications/oauth2', owner, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'SQL query acceptance', confidential_client: true, redirect_uris: [origin + '/auth/callback'] }) });
  const campusPath = path.join(work, 'query-campus.sqlite'), securityPath = path.join(work, 'query-security.sqlite');
  const env = { MODE: 'gitea', NODE_ENV: 'test', PORT: String(port), PORTAL_ORIGIN: origin, GITEA_URL: adapter.config.giteaUrl, GITEA_CLIENT_ID: oauth.client_id, GITEA_CLIENT_SECRET: oauth.client_secret, CAMPUS_TEACHER_LOGINS: owner.user.login, CAMPUS_DB_PATH: campusPath, SECURITY_DB_PATH: securityPath, WEB_REPOSITORY_LIFECYCLE_ENABLED: 'true', REPOSITORY_LIFECYCLE_DB_PATH: path.join(work, 'query-lifecycle.sqlite') };
  let app = await createApp({ env, staticRoot: false }), completed = false;
  const browser = await chromium.launch({ channel: process.platform === 'win32' ? 'msedge' : undefined, headless: true });
  const login = async (actor: Identity) => {
    const context = await browser.newContext(), page = await context.newPage(), start = await page.request.get(origin + '/auth/login', { maxRedirects: 0 }), target = new URL(start.headers().location);
    assert.deepEqual(target.searchParams.get('scope')!.split(' '), [...OAUTH_SCOPES]);
    const callback = page.waitForResponse(r => r.url().startsWith(origin + '/auth/callback?'));
    await page.goto(target.href); await page.getByRole('textbox', { name: /用户名或邮箱|Username or Email/ }).fill(actor.user.login); await page.getByLabel(/^(密码|Password)$/).fill(passwords.get(actor.user.login)!); await page.getByRole('button', { name: /^(登录|Sign In)$/ }).click();
    const consent = page.getByRole('button', { name: /授权|Authorize/ });
    if (await Promise.race([callback.then(() => 'callback'), consent.waitFor({ state: 'visible' }).then(() => 'consent')]) === 'consent') await consent.click();
    assert.equal((await callback).status(), 302); await page.waitForURL(origin + '/');
    const me = await (await page.request.get(base + '/me')).json(); assert.equal(me.user.id, actor.user.id);
    return { page, headers: { Origin: origin, 'X-CSRF-Token': me.csrfToken } };
  };
  const step = async (name: string, run: () => Promise<void>) => { await run(); checks.push(name); console.log('PASS SQL real OAuth: ' + name); };
  const read = async (page: Page, route: string, expected = 200) => { const r = await page.request.get(base + route); assert.equal(r.status(), expected, await r.text()); return r.json(); };
  const post = async (session: Awaited<ReturnType<typeof login>>, route: string, data: unknown, expected = 200) => { const r = await session.page.request.post(base + route, { headers: session.headers, data }); assert.equal(r.status(), expected, await r.text()); return r.json(); };
  try {
    await app.listen({ host: '127.0.0.1', port });
    const staff = await login(owner), learner = await login(student), peer = await login(other);
    const task = await post(staff, '/campus/tasks', { kind: 'assignment', title: 'SQL listing fixture', description: 'Synthetic volume with real snapshots', criteria: 'Isolation and current feedback', students: [student.user.login, other.user.login], deadline: null }, 201);
    const snapshots: CampusSubmissionDetail[] = [];
    await step('three actual exact-scope OAuth identities; two students submit real private native snapshots without granting repository access to the teacher', async () => {
      for (const [actor, session] of [[student, learner], [other, peer]] as const) {
        const { data: repo } = await adapter.request<any>('/api/v1/user/repos', actor, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'query-private-work', private: true, auto_init: true, default_branch: 'main', readme: 'Default' }) });
        const tree = await adapter.tree(actor, repo.id, 'main', '');
        snapshots.push(await post(session, `/campus/tasks/${task.id}/submissions`, { requestId: randomUUID(), repositoryId: repo.id, commitSha: tree.commitSha, paths: ['README.md'], note: 'Real native snapshot', confirm: true }, 201));
        await read(staff.page, `/repos/${repo.id}`, 404);
      }
    });
    await step('synthetic 42-row volume retains teacher/student pagination, current feedback order and no files; unrelated assignment remains hidden', async () => {
      const seed = new CampusStore(campusPath);
      try {
        for (const snapshot of snapshots) for (let i = 0; i < 20; i++) seed.submit({ ...snapshot, id: randomUUID(), reviews: [] }, randomUUID(), 'synthetic-volume');
        for (const row of seed.submissions(task.id, null, 1).items) for (const suffix of ['first', 'second']) seed.review(row.id, { id: randomUUID(), teacher: owner.user, verdict: 'accepted', feedback: 'CURRENT-' + suffix, createdAt: new Date().toISOString() });
      } finally { seed.close(); }
      for (const session of [learner, peer]) {
        const actor = session === learner ? student : other, first = await read(session.page, `/campus/tasks/${task.id}/submissions`), second = await read(session.page, `/campus/tasks/${task.id}/submissions?page=2`);
        assert.equal(first.items.length, 20); assert.equal(first.hasMore, true); assert.equal(second.items.length, 1); assert.equal(second.hasMore, false); assert.ok([...first.items, ...second.items].every((v: any) => v.student.id === actor.user.id)); assert.doesNotMatch(JSON.stringify(first), /"files"|"content"/);
      }
      const first = await read(staff.page, `/campus/tasks/${task.id}/submissions`), third = await read(staff.page, `/campus/tasks/${task.id}/submissions?page=3`);
      assert.equal(first.items.length, 20); assert.equal(first.hasMore, true); assert.equal(third.items.length, 2); assert.equal(third.hasMore, false); assert.ok(first.items.every((v: any) => v.reviews.map((r: any) => r.feedback).join(',') === 'CURRENT-first,CURRENT-second')); assert.doesNotMatch(JSON.stringify(first), /"files"|"content"/);
      const hidden = await post(staff, '/campus/tasks', { kind: 'assignment', title: 'Hidden assignment', description: 'Student-only audience', criteria: 'No other student', students: [student.user.login], deadline: null }, 201);
      await read(peer.page, `/campus/tasks/${hidden.id}/submissions`, 404);
    });
    await step('audit requires real repository admin, jobs retain native read authorization, sparse repository rows do not leak another repository events', async () => {
      const repo = await service.create(owner, { name: 'query-audit-repo', description: 'Synthetic audit rows, not a scan', visibility: 'private' }); await service.setMember(owner, repo, student.user.login, 'read');
      const seed = new SecurityStore(securityPath);
      try {
        const job = seed.enqueue(repo.id, 'a'.repeat(40), 'manual', 'synthetic-fixture').job; seed.finish(job);
        for (let i = 0; i < 43; i++) { seed.audit(repo.id, 'fixture-' + i, owner.user.login); seed.audit(999999, 'OTHER-REPOSITORY-SECRET', 'fixture'); }
      } finally { seed.close(); }
      const audit = await read(staff.page, `/repos/${repo.id}/security/audit`); assert.equal(audit.items.length, 20); assert.equal(audit.hasMore, true); assert.doesNotMatch(JSON.stringify(audit), /OTHER-REPOSITORY/);
      await read(learner.page, `/repos/${repo.id}/security/audit`, 403); await read(peer.page, `/repos/${repo.id}/security/audit`, 404);
      assert.equal((await read(learner.page, `/repos/${repo.id}/security/jobs`)).items.length, 1); await read(peer.page, `/repos/${repo.id}/security/jobs`, 404);
    });
    let recycledId = 0;
    await step('real native empty-repository recycle appears only in owner bin; read projection strips internal ownership/state metadata', async () => {
      const { data: repo } = await adapter.request<any>('/api/v1/user/repos', owner, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'query-recycle-repo', private: true, auto_init: false }) }); recycledId = repo.id;
      const operation = await post(staff, `/repos/${repo.id}/recycle`, { operationId: randomUUID(), owner: owner.user.login, name: repo.name, expectedArchived: false, confirm: true }); assert.equal(operation.state, 'completed');
      const bin = await read(staff.page, '/repository-recycle-bin'); assert.deepEqual(bin.items.map((v: any) => v.repositoryId), [repo.id]); assert.doesNotMatch(JSON.stringify(bin), /ownerId|"active"/);
      assert.deepEqual((await read(learner.page, '/repository-recycle-bin')).items, []); assert.deepEqual((await read(peer.page, '/repository-recycle-bin')).items, []);
    });
    await step('reopening indexed databases preserves native-backed recycle and course summaries while old sessions expire', async () => {
      await app.close(); app = await createApp({ env, staticRoot: false }); await app.listen({ host: '127.0.0.1', port });
      await read(staff.page, '/repository-recycle-bin', 401); const fresh = await login(owner);
      assert.deepEqual((await read(fresh.page, '/repository-recycle-bin')).items.map((v: any) => v.repositoryId), [recycledId]); assert.equal((await read(fresh.page, `/campus/tasks/${task.id}/submissions`)).items.length, 20);
    });
    completed = true;
  } finally { await browser.close(); await app.close(); writeFileSync(path.join(work, 'sql-query-portal-report.json'), JSON.stringify({ completed, realOAuth: true, realGitea: true, sqliteVolumeSeeded: true, actualNativeSnapshots: 2, actualNativeRecycles: 1, actualScannerOrRunner: false, frontendVerified: false, fullBusinessAcceptance: false, productionEnabled: false, checks }, null, 2)); }
  return `SQL query real OAuth: ${checks.length} groups; volume seeded; not full business acceptance`;
}
