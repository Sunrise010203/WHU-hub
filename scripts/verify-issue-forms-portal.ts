// Real four-scope OAuth against a fresh isolated instance. Fixture writes are outside the product.
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { chromium } from '@playwright/test';
import { createApp } from '../server/app';
import { OAUTH_SCOPES, type GiteaAdapter } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';
import type { Identity } from '../server/domain';
import { prepareIssueFormsFixture } from './verify-issue-forms-gate';

export async function verifyIssueFormsPortal(adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, member: Identity, passwords: Map<string, string>, work: string) {
  const origin = adapter.config.portalOrigin, api = origin + '/api/portal/v1', checks: string[] = [], errors: string[] = [], evidence: Record<string, any> = {}, writes: string[] = [];
  const { data: oauth } = await adapter.request<any>('/api/v1/user/applications/oauth2', owner, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Issue forms acceptance', confidential_client: true, redirect_uris: [origin + '/auth/callback'] }) });
  const productFetch: typeof fetch = async (url, init) => {
    const p = new URL(String(url)), method = init?.method || 'GET';
    if (p.pathname.startsWith('/api/') && !['GET', 'HEAD'].includes(method)) writes.push(method + ' ' + p.pathname);
    return fetch(url, init);
  };
  const app = await createApp({ env: { MODE: 'gitea', NODE_ENV: 'test', PORTAL_ORIGIN: origin, GITEA_URL: adapter.config.giteaUrl, GITEA_CLIENT_ID: oauth.client_id, GITEA_CLIENT_SECRET: oauth.client_secret, WEB_ISSUE_TEMPLATES_ENABLED: 'true', WEB_ISSUE_FORMS_ENABLED: 'true', AGENT_ENABLED: 'false', SECURITY_DB_PATH: path.join(work, 'issue-forms-security.sqlite'), CAMPUS_DB_PATH: path.join(work, 'campus.sqlite') }, fetch: productFetch });
  const browser = await chromium.launch({ channel: process.platform === 'win32' ? 'msedge' : undefined, headless: true }); let completed = false, phase = 'startup';
  const step = async (name: string, run: () => Promise<void>) => { phase = name; await run(); checks.push(name); console.log('PASS Issue forms OAuth: ' + name); };
  const login = async (actor: Identity) => {
    const context = await browser.newContext(), page = await context.newPage(); page.setDefaultTimeout(20000); page.on('pageerror', e => errors.push(e.message));
    const r = await page.request.get(origin + '/auth/login', { maxRedirects: 0 }), target = new URL(r.headers().location); assert.equal(r.status(), 302); assert.deepEqual(target.searchParams.get('scope')!.split(' '), [...OAUTH_SCOPES]);
    const callback = page.waitForResponse(r => r.url().startsWith(origin + '/auth/callback?')); await page.goto(target.href);
    await page.getByRole('textbox', { name: /用户名或邮箱|Username or Email/ }).fill(actor.user.login); await page.getByLabel(/^(密码|Password)$/).fill(passwords.get(actor.user.login)!); await page.getByRole('button', { name: /^(登录|Sign In)$/ }).click();
    const consent = page.getByRole('button', { name: /授权|Authorize/ }); if (await Promise.race([callback.then(() => 'callback'), consent.waitFor({ state: 'visible' }).then(() => 'consent')]) === 'consent') await consent.click();
    assert.equal((await callback).status(), 302); await page.waitForURL(origin + '/'); const me = await (await page.request.get(api + '/me')).json(); assert.equal(me.user.id, actor.user.id);
    return { page, headers: { Origin: origin, 'X-CSRF-Token': me.csrfToken } };
  };
  const call = async (s: Awaited<ReturnType<typeof login>>, route: string, status = 200, body?: unknown) => {
    const r = body === undefined ? await s.page.request.get(api + route, { headers: s.headers }) : await s.page.request.post(api + route, { headers: s.headers, data: body });
    assert.equal(r.status(), status, (await r.text()).slice(0, 180)); assert.equal(r.headers()['cache-control'], 'no-store, private'); return r.json();
  };
  try {
    await app.listen({ host: '127.0.0.1', port: Number(new URL(origin).port) }); const a = await login(owner), b = await login(member), f = await prepareIssueFormsFixture(adapter, service, owner, member), route = '/repos/' + f.repo.id + '/issue-forms';
    const refs = async () => (await f.send('/git/refs')).data.map((r: any) => [r.ref, r.object.sha]); let expectedRefs = await refs();
    const answers = { summary: 'New summary', details: 'Line one\nLine two', severity: [1], checks: [0] };
    const input = (revision: string) => ({ fileName: f.fileName, expectedRevision: revision, title: 'My report', answers });
    await step('owner and read-member exact four-scope OAuth expose five native fields and explicit-answer preview without creating Issues', async () => {
      const ownerCatalog = await call(a, route), memberCatalog = await call(b, route); assert.notEqual(ownerCatalog.revision, memberCatalog.revision);
      for (const [session, catalog] of [[a, ownerCatalog], [b, memberCatalog]] as const) {
        assert.deepEqual(catalog.forms[0].fields.map((v: any) => v.type), ['markdown', 'input', 'textarea', 'dropdown', 'checkboxes']); assert.equal(catalog.forms[0].fields[1].value, 'Suggested text');
        const r = await call(session, route + '/preview', 200, input(catalog.revision)); assert.deepEqual(r, { fileName: f.fileName, title: 'My report', body: '### Summary\n\nNew summary\n\n### Details\n\nLine one\nLine two\n\n### Severity\n\nHigh\n\n### Checks\n\n- [x] Reproduced\n- [ ] Additional context', revision: catalog.revision, nonAtomic: true });
      }
      assert.deepEqual((await f.send('/issues?type=issues')).data, []); assert.deepEqual(await refs(), expectedRefs); evidence.fiveFieldTypes = true; evidence.readMemberCanPreview = true;
    });
    await step('required answers invalid indices stale revision and cross-actor reuse fail closed; legacy form summary unchanged', async () => {
      const c = await call(b, route), ownerCatalog = await call(a, route);
      for (const bad of [{ ...answers, summary: ' ' }, { ...answers, severity: [] }, { ...answers, checks: [1] }, { ...answers, severity: [8] }]) await call(b, route + '/preview', 400, { ...input(c.revision), answers: bad });
      await call(b, route + '/preview', 409, input('0'.repeat(64))); await call(b, route + '/preview', 409, input(ownerCatalog.revision));
      const legacy = await call(b, '/repos/' + f.repo.id + '/issue-templates'); assert.equal(legacy.templates[0].format, 'form'); assert.equal(legacy.templates[0].content, null); assert.doesNotMatch(JSON.stringify(legacy), /attributes|validations/); evidence.invalidAnswersDenied = true; evidence.crossActorDenied = true;
    });
    await step('actual native form file edit invalidates old revision and exposes new field content without default submission', async () => {
      const c = await call(b, route), file = (await f.send('/contents/' + f.fileName)).data, source = JSON.parse(f.source); source.body[1].attributes.label = 'Changed summary';
      await f.send('/contents/' + f.fileName, 'PUT', { branch: 'main', sha: file.sha, message: 'Fictional form edit', content: Buffer.from(JSON.stringify(source)).toString('base64') }); expectedRefs = await refs();
      await call(b, route + '/preview', 409, input(c.revision)); const next = await call(b, route); assert.notEqual(next.revision, c.revision); assert.equal(next.forms[0].fields[1].label, 'Changed summary'); assert.ok((await call(b, route + '/preview', 200, input(next.revision))).body.startsWith('### Changed summary')); evidence.actualTemplateEditObserved = true;
    });
    await step('archive read-preview allowed but disabled Issue unit and actual membership revocation deny content', async () => {
      await f.send('', 'PATCH', { archived: true }); let c = await call(b, route); await call(b, route + '/preview', 200, input(c.revision)); await f.send('', 'PATCH', { archived: false });
      c = await call(b, route); await f.send('', 'PATCH', { has_issues: false }); assert.equal((await adapter.request<any[]>(f.root + '/issue_templates', member)).data.length, 1); await call(b, route, 422); await call(b, route + '/preview', 422, input(c.revision)); await f.send('', 'PATCH', { has_issues: true });
      c = await call(b, route); await service.setMember(owner, f.repo, member.user.login, null); await call(b, route, 404); await call(b, route + '/preview', 404, input(c.revision)); assert.equal((await call(a, route)).forms.length, 1); await service.setMember(owner, f.repo, member.user.login, 'read'); assert.equal((await call(b, route)).forms.length, 1); evidence.disabledUnitDenied = true; evidence.revocationDenied = true;
    });
    await step('strict HTTP HEAD query CSRF and logout protect schema and preview; all product API calls are read-only', async () => {
      const c = await call(b, route), url = api + route, head = await b.page.request.head(url, { headers: b.headers }); assert.equal(head.status(), 200); assert.equal(await head.text(), '');
      for (const method of ['GET', 'HEAD']) assert.equal((await b.page.request.fetch(url, { method, headers: { ...b.headers, 'Content-Type': 'application/json' }, data: {} })).status(), 400);
      await call(b, route + '?ref=main', 400); await call(b, route + '/preview?ref=main', 400, input(c.revision));
      assert.equal((await b.page.request.post(url + '/preview', { headers: { Origin: origin }, data: input(c.revision) })).status(), 403);
      await b.page.request.post(origin + '/auth/logout', { headers: b.headers }); await call(b, route, 401); await call(b, route + '/preview', 403, input(c.revision)); assert.equal((await call(a, route)).forms.length, 1);
      const anonymous = await (await b.page.request.get(api + '/me')).json(); assert.equal(anonymous.user, null);
      await call({ ...b, headers: { ...b.headers, 'X-CSRF-Token': anonymous.csrfToken } }, route + '/preview', 401, input(c.revision));
      assert.deepEqual(writes, []); assert.deepEqual(errors, []); assert.deepEqual((await f.send('/issues?type=issues')).data, []); assert.deepEqual(await refs(), expectedRefs); evidence.productApiWrites = writes; evidence.noIssuesCreated = true; evidence.productOperationsPreserveRefs = true;
    });
    completed = true;
  } finally {
    await browser.close(); await app.close(); writeFileSync(path.join(work, 'issue-forms-portal.json'), JSON.stringify({ completed, phase, checks, evidence, errors, productApiWrites: writes, realOAuth: true, exactScopes: OAUTH_SCOPES, mocked: false, seededBusinessRows: false, newFormsUi: false, productionEnabled: false }, null, 2));
  }
  return `Issue forms real OAuth: ${checks.length} groups`;
}
