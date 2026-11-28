// Real four-scope OAuth against new disposable repositories; no mocked native responses.
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { chromium } from '@playwright/test';
import { createApp } from '../server/app';
import { OAUTH_SCOPES, type GiteaAdapter } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';
import type { Identity } from '../server/domain';
import { prepareMarkdownIssueFixture } from './verify-markdown-issue-apply-gate';

export async function verifyMarkdownIssueApplyPortal(adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, member: Identity, passwords: Map<string, string>, work: string) {
  const f = await prepareMarkdownIssueFixture(adapter, service, owner, member, true), origin = adapter.config.portalOrigin, api = origin + '/api/portal/v1', route = '/repos/' + f.repo.id + '/issue-markdown-templates';
  const checks: string[] = [], errors: string[] = [], evidence: Record<string, any> = {}, writes: any[] = [], nativeApiRequests: any[] = []; let completed = false, phase = 'startup', revokeAfterCreate = false, editDescriptionAfterRead = false;
  const { data: oauth } = await adapter.request<any>('/api/v1/user/applications/oauth2', owner, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Markdown Issue application acceptance', confidential_client: true, redirect_uris: [origin + '/auth/callback'] }) });
  const dbPath = path.join(work, 'markdown-issue-security.sqlite'), app = await createApp({ env: { MODE: 'gitea', NODE_ENV: 'test', PORTAL_ORIGIN: origin, GITEA_URL: adapter.config.giteaUrl, GITEA_CLIENT_ID: oauth.client_id, GITEA_CLIENT_SECRET: oauth.client_secret, WEB_ISSUE_TEMPLATES_ENABLED: 'true', WEB_ISSUE_MARKDOWN_APPLY_ENABLED: 'true', WEB_ISSUE_FORMS_ENABLED: 'true', AGENT_ENABLED: 'false', SECURITY_DB_PATH: dbPath, CAMPUS_DB_PATH: path.join(work, 'campus.sqlite') }, fetch: async (url, init) => {
    assert.equal(new URL(String(url)).origin, new URL(adapter.config.giteaUrl).origin);
    const p = new URL(String(url)).pathname, m = init?.method || 'GET', r = await fetch(url, init);
    if (p.startsWith('/api/')) nativeApiRequests.push({ method: m, path: p, status: r.status });
    if (editDescriptionAfterRead && p === f.root + '/issue_templates' && r.status === 200) {
      editDescriptionAfterRead = false; const file = await f.send('/contents/' + f.fileName + '?ref=main');
      await f.send('/contents/' + f.fileName, 'PUT', { branch: 'main', sha: file.sha, message: 'Fixture actual description change between successful catalog reads', content: Buffer.from(f.source.replace('Second line', 'Changed description line')).toString('base64') });
    }
    if (p.startsWith('/api/') && !['GET', 'HEAD'].includes(m)) { assert.equal(m, 'POST'); assert.equal(p, f.root + '/issues'); const body = JSON.parse(String(init!.body)); assert.deepEqual(Object.keys(body).sort(), ['body', 'title']); writes.push({ method: m, path: p, keys: Object.keys(body).sort(), status: r.status }); if (revokeAfterCreate && r.status === 201) { revokeAfterCreate = false; await service.setMember(owner, f.repo, member.user.login, null); } }
    return r;
  } }), browser = await chromium.launch({ channel: process.platform === 'win32' ? 'msedge' : undefined, headless: true });
  const login = async (actor: Identity) => {
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } }), page = await context.newPage(); page.setDefaultTimeout(20000); page.on('pageerror', e => errors.push(e.message));
    const r = await page.request.get(origin + '/auth/login', { maxRedirects: 0 }), target = new URL(r.headers().location); assert.equal(r.status(), 302); assert.deepEqual(target.searchParams.get('scope')!.split(' '), [...OAUTH_SCOPES]);
    const callback = page.waitForResponse(r => r.url().startsWith(origin + '/auth/callback?')); await page.goto(target.href); await page.getByRole('textbox', { name: /用户名或邮箱|Username or Email/ }).fill(actor.user.login); await page.getByLabel(/^(密码|Password)$/).fill(passwords.get(actor.user.login)!); await page.getByRole('button', { name: /^(登录|Sign In)$/ }).click();
    const consent = page.getByRole('button', { name: /授权|Authorize/ }); if (await Promise.race([callback.then(() => 'callback'), consent.waitFor({ state: 'visible' }).then(() => 'consent')]) === 'consent') await consent.click(); assert.equal((await callback).status(), 302); await page.waitForURL(origin + '/'); const me = await (await page.request.get(api + '/me')).json(); assert.equal(me.user.id, actor.user.id); return { page, headers: { Origin: origin, 'X-CSRF-Token': me.csrfToken } };
  };
  const call = async (s: Awaited<ReturnType<typeof login>>, path: string, method = 'GET', body?: any, status = 200) => { const r = await s.page.request.fetch(api + path, { method, headers: s.headers, ...(body === undefined ? {} : { data: body }) }); assert.equal(r.status(), status, (await r.text()).slice(0, 200)); assert.equal(r.headers()['cache-control'], 'no-store, private'); return r.json(); };
  const step = async (name: string, fn: () => Promise<void>) => { phase = name; await fn(); checks.push(name); console.log('PASS Markdown Issue OAuth: ' + name); };
  const input = (revision: string) => ({ fileName: f.fileName, expectedRevision: revision, title: ' Edited 测试 report ', body: f.template.content + '\r\n**Explicit edit** {{no-interpolation}}\r\n' }), submit = (revision: string) => ({ ...input(revision), confirm: true, nonAtomic: true });
  const refs = async () => (await f.send('/git/refs')).map((r: any) => [r.ref, r.object.sha]), minimal = (r: any) => ({ id: r.id, number: r.number, title: r.title, body: r.body, state: r.state, labels: r.labels, assignees: r.assignees, milestone: r.milestone });
  let expectedRefs = await refs(); const preserved = minimal(f.preserved);
  try {
    await app.listen({ host: '127.0.0.1', port: Number(new URL(origin).port) }); const a = await login(owner), b = await login(member);
    await step('native multiline Markdown and form descriptions preserve plain text across old catalog and form preview with no product writes or resource fetches', async () => {
      const n = writes.length, old = await call(b, '/repos/' + f.repo.id + '/issue-templates'), markdown = old.templates.find((t: any) => t.fileName === f.fileName), forms = await call(b, '/repos/' + f.repo.id + '/issue-forms');
      assert.equal(markdown.about, f.about); assert.equal(markdown.content, f.template.content); assert.equal(forms.forms[0].about, 'First form line\nSecond form line');
      const preview = await call(b, '/repos/' + f.repo.id + '/issue-forms/preview', 'POST', { fileName: forms.forms[0].fileName, expectedRevision: forms.revision, title: 'Explicit form', answers: { details: 'Explicit details' } });
      assert.equal(preview.body, '### Details\n\nExplicit details'); assert.equal(writes.length, n); evidence.multilineDescriptions = { markdown: markdown.about, form: forms.forms[0].about, preview: preview.body };
    });
    await step('four-scope read member previews explicit edited Markdown and creates title/body only without applying real hints', async () => {
      assert.equal((await adapter.repo(member, f.repo.id)).permissions.write, false); const own = await call(a, route), s = await call(b, route); assert.notEqual(own.revision, s.revision); assert.equal(s.templates.length, 2); assert.ok(s.templates.every((t: any) => t.format === 'markdown'));
      await call(b, route + '/submit', 'POST', submit(own.revision), 409); const preview = await call(b, route + '/preview', 'POST', input(s.revision)); assert.equal(preview.title, 'Edited 测试 report'); assert.equal(preview.body, input(s.revision).body); const r = await call(b, route + '/submit', 'POST', submit(s.revision), 201);
      assert.deepEqual(r.issue, { id: r.issue.id, number: r.issue.number, title: preview.title, body: preview.body, state: 'open' }); assert.equal(r.nonAtomic, true); const raw = await f.send('/issues/' + r.issue.number); assert.deepEqual(raw.labels, []); assert.equal(raw.assignees, null); assert.equal(raw.ref, ''); assert.equal(raw.user.id, member.user.id); assert.equal(raw.body, preview.body); assert.deepEqual(await refs(), expectedRefs);
      evidence.firstSubmitted = r.issue; evidence.nativeTemplateHints = { labels: f.template.labels, assignees: f.template.assignees, ref: f.template.ref }; evidence.readMember = true; evidence.hintsNotApplied = true;
    });
    await step('actual description Git edit between two successful native catalogs returns conflict without partial content or product writes', async () => {
      const n = writes.length; editDescriptionAfterRead = true; const r = await call(b, route, 'GET', undefined, 409); assert.equal(r.error.code, 'ISSUE_TEMPLATES_CHANGED'); assert.equal(writes.length, n);
      assert.ok(!JSON.stringify(r).includes('Changed description line')); const fresh = await call(b, route); assert.ok(fresh.templates.find((t: any) => t.fileName === f.fileName).about.includes('Changed description line')); expectedRefs = await refs(); evidence.actualDescriptionChange = true;
    });
    await step('simple Markdown template requires explicit title and supports deliberately empty body rather than hidden defaults', async () => {
      const s = await call(b, route), fileName = s.templates.find((t: any) => t.fileName.endsWith('/simple.md')).fileName, v = { fileName, expectedRevision: s.revision, title: 'Explicit empty body', body: '' };
      const preview = await call(b, route + '/preview', 'POST', v); assert.equal(preview.body, ''); const r = await call(b, route + '/submit', 'POST', { ...v, confirm: true, nonAtomic: true }, 201); assert.equal(r.issue.body, ''); assert.equal((await f.send('/issues/' + r.issue.number)).body, ''); evidence.explicitEmptyBody = true;
    });
    await step('strict metadata and stale revisions deny before dispatch; actual template Git edit requires fresh catalog and explicit reconfirmation', async () => {
      const s = await call(b, route), n = writes.length; for (const extra of [{ labels: [1] }, { assignees: [owner.user.login] }, { ref: 'main' }, { answers: {} }, { confirm: false }, { nonAtomic: false }, { body: null }, { title: 'x'.repeat(201) }]) await call(b, route + '/submit', 'POST', { ...submit(s.revision), ...extra }, Object.hasOwn(extra, 'title') ? 413 : 400);
      const file = await f.send('/contents/' + f.fileName + '?ref=main'); await f.send('/contents/' + f.fileName, 'PUT', { branch: 'main', sha: file.sha, message: 'Explicit CRLF frontmatter fixture', content: Buffer.from(f.source.replace(/\r?\n/g, '\r\n')).toString('base64') });
      const fallback = await call(b, route), raw = (await f.send('/issue_templates')).find((t: any) => t.file_name === f.fileName), projected = fallback.templates.find((t: any) => t.fileName === f.fileName);
      assert.equal(raw.content, f.source.replace(/\r?\n/g, '\r\n')); assert.equal(raw.labels, null); assert.equal(raw.assignees, null);
      assert.equal(projected.content, f.template.content); assert.equal(projected.about, f.about); assert.deepEqual(projected.labels, f.template.labels); assert.equal(projected.title, f.template.title); assert.equal(projected.ref, f.template.ref);
      const explicit = { fileName: f.fileName, expectedRevision: fallback.revision, title: 'Explicit repaired template', body: projected.content };
      assert.equal((await call(b, route + '/preview', 'POST', explicit)).body, projected.content); await call(b, route + '/submit', 'POST', submit(s.revision), 409);
      evidence.crlfFrontmatterRepairedWithoutSourceWrite = { about: projected.about, labels: projected.labels, content: projected.content }; const current = await f.send('/contents/' + f.fileName + '?ref=main');
      assert.equal(Buffer.from(current.content, 'base64').toString(), f.source.replace(/\r?\n/g, '\r\n'));
      await f.send('/contents/' + f.fileName, 'PUT', { branch: 'main', sha: current.sha, message: 'Explicit fixture Markdown change and LF frontmatter restore', content: Buffer.from(f.source.replace('Describe 测试.', 'Changed 测试.')).toString('base64') }); expectedRefs = await refs(); await call(b, route + '/preview', 'POST', input(s.revision), 409); await call(b, route + '/submit', 'POST', submit(s.revision), 409); assert.equal(writes.length, n);
      const fresh = await call(b, route); await call(b, route + '/submit', 'POST', submit(fresh.revision), 201); assert.equal(writes.length, n + 1); assert.deepEqual(await refs(), expectedRefs); evidence.actualTemplateChange = true;
    });
    await step('archive and disabled Issue unit deny creation; archive preview stays readable and actual membership revocation hides catalog', async () => {
      const s = await call(b, route), n = writes.length; await f.send('', 'PATCH', { archived: true }); const archived = await call(b, route); await call(b, route + '/preview', 'POST', input(archived.revision)); await call(b, route + '/submit', 'POST', submit(archived.revision), 409); await f.send('', 'PATCH', { archived: false }); await f.send('', 'PATCH', { has_issues: false }); await call(b, route + '/submit', 'POST', submit(s.revision), 422); await f.send('', 'PATCH', { has_issues: true }); await service.setMember(owner, f.repo, member.user.login, null); await call(b, route, 'GET', undefined, 404); await call(b, route + '/submit', 'POST', submit(s.revision), 404); await call(a, route); await service.setMember(owner, f.repo, member.user.login, 'read'); assert.equal(writes.length, n); evidence.actualRevocation = true;
    });
    await step('real201 followed by fixture revocation returns uncertain503 with exactly one persisted Issue and no retry or deletion', async () => {
      const s = await call(b, route), n = writes.length, before = (await f.send('/issues?state=all&type=issues')).map((i: any) => i.id); revokeAfterCreate = true; const r = await call(b, route + '/submit', 'POST', submit(s.revision), 503); assert.equal(r.error.code, 'ISSUE_MARKDOWN_SUBMIT_UNCERTAIN'); assert.equal(writes.length, n + 1); await call(b, route, 'GET', undefined, 404);
      const created = (await f.send('/issues?state=all&type=issues')).filter((i: any) => !before.includes(i.id)); assert.equal(created.length, 1); assert.equal(created[0].body, input(s.revision).body); await service.setMember(owner, f.repo, member.user.login, 'read'); await call(b, route); evidence.uncertainPersistedIssue = { id: created[0].id, number: created[0].number }; evidence.realFixtureRevocationAfter201 = true; evidence.noCompensation = true;
    });
    await step('query HEAD CSRF logout legacy template shape and disabled form submission remain unchanged without extra writes', async () => {
      const s = await call(b, route), v = submit(s.revision), n = writes.length; await call(b, route + '/submit?ref=main', 'POST', v, 400); assert.equal((await b.page.request.post(api + route + '/submit', { data: v })).status(), 403); assert.equal((await b.page.request.get(api + route + '/submit', { headers: b.headers })).status(), 404); const h = await b.page.request.head(api + route, { headers: b.headers }); assert.equal(h.status(), 200); assert.equal(await h.text(), '');
      const old = await call(b, '/repos/' + f.repo.id + '/issue-templates'); assert.deepEqual(Object.keys(old).sort(), ['complete', 'nonAtomic', 'templates']); assert.equal(old.templates.length, 3); await call(b, '/repos/' + f.repo.id + '/issue-forms/submit', 'POST', {}, 503);
      await b.page.request.post(origin + '/auth/logout', { headers: b.headers }); await call(b, route, 'GET', undefined, 401); await call(b, route + '/submit', 'POST', v, 403); await call(a, route); assert.equal(writes.length, n); assert.deepEqual(errors, []);
    });
    assert.deepEqual(await refs(), expectedRefs); assert.deepEqual(minimal(await f.send('/issues/' + f.preserved.number)), preserved); assert.equal(writes.length, 4); evidence.preservedOriginalIssueAndRefs = true; completed = true;
  } finally {
    await browser.close(); await app.close(); if (completed) { const db = new DatabaseSync(dbPath, { readOnly: true }); try { const rows = db.prepare('SELECT event,detail FROM security_audit ORDER BY id').all(); assert.equal(rows.length, 3); for (const r of rows) { assert.equal(r.event, 'issue_markdown.submitted'); assert.match(String(r.detail), /^\d+:\d+:non-atomic$/); } evidence.idOnlyAudit = rows; } finally { db.close(); } }
    writeFileSync(path.join(work, 'markdown-issue-apply-portal.json'), JSON.stringify({ completed, phase, checks, evidence, errors, nativeApiRequests, productNativeWrites: writes, realOAuth: true, exactScopes: OAUTH_SCOPES, mockedResponses: false, fixtureNativeRevocation: true, seededBusinessRows: false, newUi: false, productionEnabled: false }, null, 2));
  }
  return `Markdown Issue application real OAuth: ${checks.length} groups`;
}
