// Existing paths, real four-scope OAuth. No mocked responses or direct business-row writes.
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { chromium } from '@playwright/test';
import { createApp } from '../server/app';
import { OAUTH_SCOPES, type GiteaAdapter } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';
import type { Identity } from '../server/domain';
import { prepareIssueFormPresentationFixture } from './verify-issue-form-presentation-gate';

export async function verifyIssueFormPresentationPortal(adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, member: Identity, passwords: Map<string, string>, work: string) {
  const f = await prepareIssueFormPresentationFixture(adapter, service, owner, member), origin = adapter.config.portalOrigin, api = origin + '/api/portal/v1', base = '/repos/' + f.repo.id, route = base + '/issue-forms', meta = base + '/issue-template-metadata', dbPath = path.join(work, 'form-presentation-security.sqlite');
  const checks: string[] = [], errors: string[] = [], writes: any[] = [], evidence: Record<string, any> = {}, screenshots: string[] = []; let completed = false, phase = 'startup', revoke = false;
  const { data: oauth } = await adapter.request<any>('/api/v1/user/applications/oauth2', owner, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Form presentation acceptance', confidential_client: true, redirect_uris: [origin + '/auth/callback'] }) });
  const app = await createApp({ env: { MODE: 'gitea', NODE_ENV: 'test', PORTAL_ORIGIN: origin, GITEA_URL: adapter.config.giteaUrl, GITEA_CLIENT_ID: oauth.client_id, GITEA_CLIENT_SECRET: oauth.client_secret, WEB_ISSUE_TEMPLATES_ENABLED: 'true', WEB_ISSUE_FORMS_ENABLED: 'true', WEB_ISSUE_FORM_PRESENTATION_ENABLED: 'true', WEB_ISSUE_FORM_SUBMIT_ENABLED: 'true', WEB_ISSUE_TEMPLATE_METADATA_ENABLED: 'true', AGENT_ENABLED: 'false', SECURITY_DB_PATH: dbPath, CAMPUS_DB_PATH: path.join(work, 'campus.sqlite') }, fetch: async (url, init) => {
    const p = new URL(String(url)).pathname, m = init?.method || 'GET', r = await fetch(url, init);
    if (p.startsWith('/api/') && !['GET', 'HEAD'].includes(m)) {
      assert.equal(m, 'POST'); assert.equal(p, f.root + '/issues'); const body = JSON.parse(String(init!.body)); writes.push({ method: m, path: p, keys: Object.keys(body).sort(), status: r.status });
      if (revoke && r.status === 201) { revoke = false; await service.setMember(owner, f.repo, member.user.login, null); }
    }
    return r;
  } }), browser = await chromium.launch({ channel: process.platform === 'win32' ? 'msedge' : undefined, headless: true });
  const login = async (actor: Identity) => {
    const context = await browser.newContext(), page = await context.newPage(); page.setDefaultTimeout(20000); page.on('pageerror', e => errors.push(e.message));
    const r = await page.request.get(origin + '/auth/login', { maxRedirects: 0 }), target = new URL(r.headers().location); assert.equal(r.status(), 302); assert.deepEqual(target.searchParams.get('scope')!.split(' '), [...OAUTH_SCOPES]);
    const callback = page.waitForResponse(r => r.url().startsWith(origin + '/auth/callback?')); await page.goto(target.href); await page.getByRole('textbox', { name: /用户名或邮箱|Username or Email/ }).fill(actor.user.login); await page.getByLabel(/^(密码|Password)$/).fill(passwords.get(actor.user.login)!); await page.getByRole('button', { name: /^(登录|Sign In)$/ }).click();
    const consent = page.getByRole('button', { name: /授权|Authorize/ }); if (await Promise.race([callback.then(() => 'callback'), consent.waitFor({ state: 'visible' }).then(() => 'consent')]) === 'consent') await consent.click(); assert.equal((await callback).status(), 302); await page.waitForURL(origin + '/');
    const me = await (await page.request.get(api + '/me')).json(); assert.equal(me.user.id, actor.user.id); return { page, headers: { Origin: origin, 'X-CSRF-Token': me.csrfToken } };
  };
  type Session = Awaited<ReturnType<typeof login>>;
  const call = async (s: Session, p: string, method = 'GET', body?: any, status = 200) => { const r = await s.page.request.fetch(api + p, { method, headers: s.headers, ...(body === undefined ? {} : { data: body }) }); assert.equal(r.status(), status, (await r.text()).slice(0, 300)); assert.equal(r.headers()['cache-control'], 'no-store, private'); return r.json(); };
  const answers = { summary: 'Explicit summary', details: '  echo "<fake>"\r\n```\r\n````\n~~~\n  ', severity: [0], checks: [0], platforms: [2, 0] };
  const input = async (s: Session) => ({ fileName: f.fileName, expectedRevision: (await call(s, route)).revision, title: 'Presentation 测试', answers });
  const metadata = async (s: Session) => { const { expectedRevision, ...v } = await input(s); return { ...v, format: 'form', templateRevision: expectedRevision }; };
  const confirmed = async (s: Session, v: any) => ({ ...v, expectedRevision: (await call(s, meta + '/preview', 'POST', v)).revision, confirm: true, nonAtomic: true });
  const refs = async () => (await f.send('/git/refs')).data.map((r: any) => [r.ref, r.object.sha]); let expectedRefs = await refs();
  const step = async (name: string, run: () => Promise<void>) => { phase = name; await run(); checks.push(name); console.log('PASS form presentation OAuth: ' + name); };
  try {
    await app.listen({ host: '127.0.0.1', port: Number(new URL(origin).port) }); const a = await login(owner), b = await login(member);
    await step('exact-four-scope read actor sees actual render and scalar defaults, explicit fenced preview never applies default selections', async () => {
      assert.equal((await adapter.repo(member, f.repo.id)).permissions.write, false); const own = await call(a, route), c = await call(b, route); assert.notEqual(own.revision, c.revision);
      assert.equal(c.forms[0].fields[2].render, 'shell'); assert.equal(c.forms[0].fields[3].defaultIndex, 1); assert.equal(c.forms[0].fields[5].defaultIndex, 0);
      const p = await call(b, route + '/preview', 'POST', await input(b)); assert.ok(p.body.includes('`````shell\n' + answers.details + '\n`````')); assert.ok(p.body.includes('### Severity\n\nLow')); assert.ok(p.body.includes('Linux, Other')); assert.doesNotMatch(p.body, /Suggested text|### Severity\n\nHigh/);
      const summary = await call(b, base + '/issue-templates'); assert.equal(summary.templates[0].content, null); assert.doesNotMatch(JSON.stringify(summary), /defaultIndex|render/); evidence.actualReadMember = true; evidence.explicitPreviewBody = p.body;
    });
    await step('read actor creates one title-body Issue and writer metadata path creates matching code body and actual label assignee ref in one POST each', async () => {
      const v = await input(b), p = await call(b, route + '/preview', 'POST', v), r = await call(b, route + '/submit', 'POST', { ...v, confirm: true, nonAtomic: true }, 201), raw = (await f.send('/issues/' + r.issue.number)).data;
      assert.equal(raw.body, p.body); assert.deepEqual(raw.labels, []); assert.equal(raw.assignees, null); assert.equal(raw.ref, ''); assert.deepEqual(writes[0].keys, ['body', 'title']);
      await call(b, meta + '/preview', 'POST', await metadata(b), 403); await service.setMember(owner, f.repo, member.user.login, 'write');
      const m = await metadata(b), mp = await call(b, meta + '/preview', 'POST', m), created = await call(b, meta + '/submit', 'POST', await confirmed(b, m), 201), mr = (await f.send('/issues/' + created.issue.number)).data;
      assert.equal(mr.body, mp.body); assert.equal(mr.body, p.body); assert.deepEqual(mr.labels.map((l: any) => l.name), ['bug']); assert.deepEqual(mr.assignees.map((u: any) => u.login), [owner.user.login]); assert.equal(mr.ref, 'refs/heads/main'); assert.deepEqual(writes[1].keys, ['assignees', 'body', 'labels', 'ref', 'title']);
      assert.deepEqual(await refs(), expectedRefs); evidence.successfulIssues = [r.issue.number, created.issue.number]; evidence.matchingBodiesAndMetadata = true;
    });
    await step('required default choices need explicit answers on previews and both submissions with zero extra dispatch', async () => {
      const n = writes.length; for (const field of ['severity', 'platforms']) { const v = await input(b); v.answers = structuredClone(answers); delete (v.answers as any)[field]; for (const suffix of ['/preview', '/submit']) await call(b, route + suffix, 'POST', { ...v, ...(suffix === '/submit' ? { confirm: true, nonAtomic: true } : {}) }, 400);
        const { expectedRevision, ...rest } = v, m = { ...rest, format: 'form', templateRevision: expectedRevision }; await call(b, meta + '/preview', 'POST', m, 400); await call(b, meta + '/submit', 'POST', { ...m, expectedRevision, confirm: true, nonAtomic: true }, 400); }
      assert.equal(writes.length, n); evidence.noImplicitDefaults = true;
    });
    await step('real native render and default edits invalidate old ordinary and metadata proofs; fresh preview observes new full source', async () => {
      const v = await input(b), m = await metadata(b), saved = await confirmed(b, m), source = JSON.parse(f.source); source.body[2].attributes.render = 'text'; source.body[3].attributes.default = 0; await f.edit(source); expectedRefs = await refs(); const n = writes.length;
      await call(b, route + '/preview', 'POST', v, 409); await call(b, route + '/submit', 'POST', { ...v, confirm: true, nonAtomic: true }, 409); await call(b, meta + '/submit', 'POST', saved, 409);
      const c = await call(b, route); assert.equal(c.forms[0].fields[2].render, 'text'); assert.equal(c.forms[0].fields[3].defaultIndex, 0); const p = await call(b, route + '/preview', 'POST', await input(b)); assert.ok(p.body.includes('`````text\n')); assert.equal(writes.length, n); evidence.realSourceEdit = true;
    });
    await step('archive read-only preview, actual Issue unit disablement and private membership revocation preserve authority on existing paths', async () => {
      const n = writes.length; await f.send('', 'PATCH', { archived: true }); const v = await input(b); await call(b, route + '/preview', 'POST', v); await call(b, route + '/submit', 'POST', { ...v, confirm: true, nonAtomic: true }, 409); await call(b, meta + '/preview', 'POST', { ...await metadata(a) }, 409);
      await f.send('', 'PATCH', { archived: false }); await f.send('', 'PATCH', { has_issues: false }); await call(b, route, 'GET', undefined, 422); await f.send('', 'PATCH', { has_issues: true }); await service.setMember(owner, f.repo, member.user.login, null); await call(b, route, 'GET', undefined, 404); await call(a, route); await service.setMember(owner, f.repo, member.user.login, 'write'); assert.equal(writes.length, n); evidence.realPermissionChanges = true;
    });
    await step('both real native201 chains followed by fixture membership revocation return uncertain503 and preserve exactly one Issue without compensation', async () => {
      evidence.uncertainIssues = []; for (const kind of ['ordinary', 'metadata']) {
        const n = writes.length, before = (await f.send('/issues?type=issues&state=all')).data.map((i: any) => i.id), body = kind === 'ordinary' ? { ...await input(b), confirm: true, nonAtomic: true } : await confirmed(b, await metadata(b));
        revoke = true; const result = await call(b, kind === 'ordinary' ? route + '/submit' : meta + '/submit', 'POST', body, 503); assert.match(result.error.code, /UNCERTAIN$/); assert.equal(revoke, false); assert.equal(writes.length, n + 1); await call(b, route, 'GET', undefined, 404);
        const created = (await f.send('/issues?type=issues&state=all')).data.filter((i: any) => !before.includes(i.id)); assert.equal(created.length, 1); assert.ok(created[0].body.includes('`````text\n')); evidence.uncertainIssues.push({ kind, id: created[0].id, number: created[0].number }); await service.setMember(owner, f.repo, member.user.login, 'write'); }
      evidence.noRetryOrCompensation = true;
    });
    await step('strict HTTP HEAD CSRF logout and old375px workbench retain minimal compatibility with no new form UI', async () => {
      const v = await input(b), n = writes.length; await call(b, route + '?defaults=true', 'GET', undefined, 400); assert.equal((await b.page.request.post(api + route + '/preview', { data: v })).status(), 403);
      const h = await b.page.request.head(api + route); assert.equal(h.status(), 200); assert.equal((await h.body()).length, 0); for (const method of ['GET', 'HEAD']) assert.equal((await b.page.request.fetch(api + route, { method, headers: { 'Content-Type': 'application/json' }, data: '{}' })).status(), 400);
      await a.page.setViewportSize({ width: 375, height: 812 }); await a.page.goto(origin + '/projects'); await a.page.getByRole('heading', { name: '我的项目', exact: true }).waitFor(); screenshots.push('form-presentation-existing-workbench-mobile.png'); await a.page.screenshot({ path: path.join(work, screenshots[0]), fullPage: true });
      await b.page.request.post(origin + '/auth/logout', { headers: b.headers }); await call(b, route, 'GET', undefined, 401); await call(a, route); assert.equal(writes.length, n); assert.deepEqual(errors, []);
    });
    assert.equal(writes.length, 4); assert.deepEqual(await refs(), expectedRefs); evidence.refsPreservedExceptFixtureEdit = true; completed = true;
  } finally {
    await browser.close(); await app.close(); if (completed) { const db = new DatabaseSync(dbPath, { readOnly: true }); try { const rows = db.prepare('SELECT event,detail FROM security_audit ORDER BY id').all(); assert.equal(rows.length, 2); assert.deepEqual(rows.map(r => r.event), ['issue_forms.submitted', 'issue_template_metadata.submitted']); evidence.successOnlyAudit = rows; } finally { db.close(); } }
    writeFileSync(path.join(work, 'issue-form-presentation-portal.json'), JSON.stringify({ completed, phase, checks, evidence, screenshots, errors, productWrites: writes, realOAuth: true, exactScopes: [...OAUTH_SCOPES], mockedResponses: false, seededBusinessRows: false, newUi: false, productionEnabled: false }, null, 2));
  }
  return `Issue form presentation real OAuth: ${checks.length} groups`;
}
