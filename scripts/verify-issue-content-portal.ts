// Real OAuth against fresh Gitea; API editing plus existing read UI, not a new editor UI.
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { chromium, expect } from '@playwright/test';
import { createApp } from '../server/app';
import { OAUTH_SCOPES, type GiteaAdapter } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';
import type { Identity } from '../server/domain';

export async function verifyIssueContentPortal(adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, member: Identity, passwords: Map<string, string>, work: string) {
  const origin = adapter.config.portalOrigin, api = origin + '/api/portal/v1', checks: string[] = [], errors: string[] = [], evidence: Record<string, any> = {}, screenshots: string[] = [];
  const { data: oauth } = await adapter.request<any>('/api/v1/user/applications/oauth2', owner, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Issue milestone acceptance', confidential_client: true, redirect_uris: [origin + '/auth/callback'] }) });
  const dbPath = path.join(work, 'editing-security.sqlite');
  const app = await createApp({ env: { MODE: 'gitea', NODE_ENV: 'test', PORTAL_ORIGIN: origin, GITEA_URL: adapter.config.giteaUrl, GITEA_CLIENT_ID: oauth.client_id, GITEA_CLIENT_SECRET: oauth.client_secret, WEB_ISSUE_MILESTONES_ENABLED: 'true', WEB_MILESTONE_LIFECYCLE_ENABLED: 'true', WEB_DISCUSSION_CONTENT_ENABLED: 'true', AGENT_ENABLED: 'false', SECURITY_DB_PATH: dbPath, CAMPUS_DB_PATH: path.join(work, 'campus.sqlite') } });
  const browser = await chromium.launch({ channel: process.platform === 'win32' ? 'msedge' : undefined, headless: true }); let completed = false, phase = 'startup';
  const step = async (name: string, run: () => Promise<void>) => { phase = name; await run(); checks.push(name); console.log('PASS Issue/milestone OAuth: ' + name); };
  const login = async (actor: Identity) => {
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } }), page = await context.newPage(); page.setDefaultTimeout(20000); page.on('pageerror', e => errors.push(e.message));
    const r = await page.request.get(origin + '/auth/login', { maxRedirects: 0 }), target = new URL(r.headers().location); assert.equal(r.status(), 302); assert.deepEqual(target.searchParams.get('scope')!.split(' '), [...OAUTH_SCOPES]);
    const callback = page.waitForResponse(r => r.url().startsWith(origin + '/auth/callback?'));
    await page.goto(target.href); await page.getByRole('textbox', { name: /用户名或邮箱|Username or Email/ }).fill(actor.user.login); await page.getByLabel(/^(密码|Password)$/).fill(passwords.get(actor.user.login)!); await page.getByRole('button', { name: /^(登录|Sign In)$/ }).click();
    const consent = page.getByRole('button', { name: /授权|Authorize/ }); if (await Promise.race([callback.then(() => 'callback'), consent.waitFor({ state: 'visible' }).then(() => 'consent')]) === 'consent') await consent.click();
    assert.equal((await callback).status(), 302); await page.waitForURL(origin + '/'); const me = await (await page.request.get(api + '/me')).json(); assert.equal(me.user.id, actor.user.id); return { page, headers: { Origin: origin, 'X-CSRF-Token': me.csrfToken } };
  };
  const call = async (session: Awaited<ReturnType<typeof login>>, route: string, method = 'GET', data?: unknown, status = 200) => { const r = await session.page.request.fetch(api + route, { method, headers: session.headers, ...(data === undefined ? {} : { data }) }); assert.equal(r.status(), status, `${method} ${route}: ${r.status()} ${(await r.text()).slice(0, 150)}`); return r.json(); };
  try {
    await app.listen({ host: '127.0.0.1', port: Number(new URL(origin).port) });
    const a = await login(owner), b = await login(member), repo = await service.create(owner, { name: 'issue-milestone-oauth', description: '', visibility: 'private' }); evidence.repoId = repo.id;
    await service.setMember(owner, repo, member.user.login, 'write'); assert.equal((await adapter.repo(member, repo.id)).permissions.admin, false);
    const root = `/api/v1/repos/${repo.owner}/${repo.name}`, portal = `/repos/${repo.id}`, native = async (p: string, method = 'GET', data?: unknown, actor = owner) => (await adapter.request<any>(root + p, actor, { method, ...(data === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) }) })).data;
    const issue = await native('/issues', 'POST', { title: 'Member issue', body: 'Original body' }, member), other = await native('/issues', 'POST', { title: 'Owner issue', body: 'Owner body' });
    await native('/branches', 'POST', { new_branch_name: 'topic', old_branch_name: 'main' }); await native('/contents/fixture.txt', 'POST', { branch: 'topic', message: 'Fixture diff', content: Buffer.from('private fixture\n').toString('base64') }, member);
    const pr = await native('/pulls', 'POST', { title: 'Member PR', body: 'Original PR body', base: 'main', head: 'topic' }, member), milestone = await native('/milestones', 'POST', { title: 'Managed milestone', description: 'Original' }), anchor = await native('/milestones', 'POST', { title: 'Keep anchor' }), label = await native('/labels', 'POST', { name: 'keep', color: '112233' });
    for (const row of [issue, pr]) { await native(`/issues/${row.number}`, 'PATCH', { milestone: milestone.id, assignees: [owner.user.login] }); await native(`/issues/${row.number}/labels`, 'POST', { labels: [label.id] }); }
    const refState = async () => (await native('/git/refs')).map((r: any) => [r.ref, r.object.type, r.object.sha]).sort(), refsBefore = await refState();
    const metadata = (r: any) => [r.user.id, r.state, r.labels?.map((l: any) => l.id) ?? [], r.assignees?.map((u: any) => u.id) ?? [], r.milestone?.id ?? null, r.head?.sha ?? null, r.base?.sha ?? null];
    const contentPath = (kind: string, number: number) => portal + `/${kind}/${number}/content`;
    const edit = (s: any, title: string, body = '# Updated content\n\n**PRIVATE-EDITED-CONTENT**') => ({ expectedRevision: s.revision, confirm: true, nonAtomic: true, title, body });
    await step('owner edits member Issue/PR and nonadmin writer edits owner Issue; raw metadata and refs are preserved', async () => {
      for (const [kind, row, session] of [['issues', issue, a], ['pulls', pr, a], ['issues', other, b]] as const) {
        const p = contentPath(kind, row.number), before = await native(`/${kind}/${row.number}`), s = await call(session, p); await call(session, p, 'PATCH', edit(s, 'Writer-visible edited title'));
        const after = await native(`/${kind}/${row.number}`); assert.equal(after.title, 'Writer-visible edited title'); assert.ok(after.body.includes('PRIVATE-EDITED-CONTENT')); assert.deepEqual(metadata(after), metadata(before)); await call(session, p, 'PATCH', edit(s, 'Stale'), 409);
      }
      assert.deepEqual(await refState(), refsBefore); evidence.nonAdminNonauthorEdit = true;
    });
    await step('readonly author edits own Issue/PR and closed Issue; readonly nonauthor cannot obtain snapshots or write', async () => {
      await service.setMember(owner, repo, member.user.login, 'read');
      for (const [kind, row] of [['issues', issue], ['pulls', pr]] as const) { const p = contentPath(kind, row.number), s = await call(b, p); await call(b, p, 'PATCH', edit(s, 'Author final ' + kind)); }
      const deniedPath = contentPath('issues', other.number); await call(b, deniedPath, 'GET', undefined, 403); const ownerSnap = await call(a, deniedPath); await call(b, deniedPath, 'PATCH', edit(ownerSnap, 'Denied'), 403);
      await native(`/issues/${issue.number}`, 'PATCH', { state: 'closed' }); const p = contentPath('issues', issue.number), s = await call(b, p), r = await call(b, p, 'PATCH', edit(s, 'Closed author final issue')); assert.equal(r.discussion.state, 'closed');
      await call(b, portal + `/milestones/${milestone.id}/management`, 'GET', undefined, 403); await service.setMember(owner, repo, member.user.login, 'write'); evidence.readonlyAuthorButNotNonauthor = true;
    });
    const mp = portal + `/milestones/${milestone.id}`, milestoneEdit = (s: any, dueDate: string | null) => ({ expectedRevision: s.revision, confirm: true, nonAtomic: true, title: 'Managed edited milestone', description: 'New\n\tdescription', dueDate });
    await step('owner sets calendar date, writer clears it; closed milestone edits preserve state and native deadline semantics', async () => {
      let s = await call(a, mp + '/management'), r = await call(a, mp + '/management', 'PATCH', milestoneEdit(s, '2026-12-04')); assert.equal(r.milestone.dueDate, '2026-12-04'); assert.ok((await native('/milestones/' + milestone.id)).due_on.startsWith('2026-12-04T23:59:59'));
      await call(a, mp + '/management', 'PATCH', milestoneEdit(s, null), 409); s = await call(b, mp + '/management'); r = await call(b, mp + '/management', 'PATCH', milestoneEdit(s, null)); assert.equal(r.milestone.dueOn, null); assert.equal((await native('/milestones/' + milestone.id)).due_on, null);
      await call(a, mp, 'PATCH', { state: 'closed' }); s = await call(a, mp + '/management'); r = await call(a, mp + '/management', 'PATCH', milestoneEdit(s, '2026-12-05')); assert.equal(r.milestone.state, 'closed'); assert.equal(r.milestone.dueDate, '2026-12-05'); evidence.deadline = { calendarDateOnly: true, nullClears: true, closedStatePreserved: true };
    });
    await step('writer deletes milestone definition; Issue/PR bindings clear without changing other fields or refs', async () => {
      const before = await Promise.all([issue, pr].map(r => native('/issues/' + r.number))), s = await call(b, mp + '/management'), value = { expectedRevision: s.revision, confirm: true, nonAtomic: true };
      await call(b, mp + '/delete', 'POST', value, 400); const r = await call(b, mp + '/delete', 'POST', { ...value, confirmDetach: true }); assert.equal(r.deleted, true); await call(a, mp + '/management', 'GET', undefined, 404);
      for (const original of before) { const after = await native('/issues/' + original.number); assert.equal(after.milestone, null); for (const key of ['title', 'body', 'state']) assert.equal(after[key], original[key]); assert.deepEqual(after.labels, original.labels); assert.deepEqual(after.assignees, original.assignees); }
      assert.equal((await native('/milestones/' + anchor.id)).id, anchor.id); assert.deepEqual(await refState(), refsBefore); evidence.deletion = { issueAndPrDetached: true, otherMetadataAndRefsPreserved: true };
    });
    await step('disabled Issue/PR units reject portal content writes before native dispatch', async () => {
      for (const [kind, unit, row] of [['issues', 'has_issues', issue], ['pulls', 'has_pull_requests', pr]] as const) {
        const p = contentPath(kind, row.number), s = await call(a, p); await native('', 'PATCH', { [unit]: false }); await call(a, p, 'PATCH', edit(s, 'Denied by unit guard'), 422); await native('', 'PATCH', { [unit]: true });
        assert.equal((await native(`/${kind}/${row.number}`)).title, kind === 'issues' ? 'Closed author final issue' : 'Author final pulls');
      }
    });
    await step('existing desktop/mobile read UI renders edited Markdown; new management capability remains API-only', async () => {
      await a.page.goto(origin + `/repo/${repo.id}/issues/${issue.number}`); await expect(a.page.getByRole('heading', { name: /Closed author final issue/ })).toBeVisible(); await expect(a.page.locator('.collab-markdown strong').first()).toHaveText('PRIVATE-EDITED-CONTENT');
      await a.page.evaluate(() => window.scrollTo(0, 0)); await a.page.screenshot({ path: path.join(work, 'edited-issue-desktop.png'), fullPage: true }); screenshots.push('edited-issue-desktop.png');
      await b.page.setViewportSize({ width: 375, height: 812 }); await b.page.goto(origin + `/repo/${repo.id}/pulls/${pr.number}`); await expect(b.page.getByRole('heading', { name: /Author final pulls/ })).toBeVisible(); await expect(b.page.getByText(/门户暂不支持提交审核：原生服务可能同时发布/)).toBeVisible(); assert.ok(await b.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
      await b.page.evaluate(() => window.scrollTo(0, 0)); await b.page.screenshot({ path: path.join(work, 'edited-pr-mobile.png'), fullPage: true }); screenshots.push('edited-pr-mobile.png');
    });
    await step('revocation invalidates even author access, clears private UI, and logout rejects editor reads', async () => {
      await service.setMember(owner, repo, member.user.login, null); await call(b, contentPath('issues', issue.number), 'GET', undefined, 404); await b.page.reload(); await expect(b.page.getByRole('alert').first()).toBeVisible(); await expect(b.page.locator('body')).not.toContainText('PRIVATE-EDITED-CONTENT');
      await a.page.getByRole('button', { name: '退出登录', exact: true }).click(); await call(a, contentPath('issues', issue.number), 'GET', undefined, 401); assert.deepEqual(errors, []);
    });
    completed = true;
  } finally {
    await browser.close(); await app.close();
    if (completed) { const db = new DatabaseSync(dbPath, { readOnly: true }); try { const rows = db.prepare("SELECT event,actor,detail FROM security_audit WHERE repo=? AND event IN ('discussion.content.edited','issue_milestone.edited','issue_milestone.deleted') ORDER BY id").all(evidence.repoId); assert.equal(rows.length, 10); assert.doesNotMatch(JSON.stringify(rows), /PRIVATE-EDITED-CONTENT|New\\n|description/); evidence.audit = rows; } finally { db.close(); } }
    writeFileSync(path.join(work, 'issue-content-portal.json'), JSON.stringify({ completed, phase, checks, evidence, errors, screenshots, exactScopes: OAUTH_SCOPES, realOAuth: true, mocked: false, seededBusinessRows: false, newEditorUi: false, productionEnabled: false }, null, 2));
  }
  return `Issue/milestone real OAuth: ${checks.length} groups; new editing API-only plus existing read UI`;
}
