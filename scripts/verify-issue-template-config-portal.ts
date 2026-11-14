// Real four-scope OAuth and native fixture changes; product requests are read-only.
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { chromium } from '@playwright/test';
import { createApp } from '../server/app';
import { OAUTH_SCOPES, type GiteaAdapter } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';
import type { Identity } from '../server/domain';
import { prepareIssueTemplateConfigFixture } from './verify-issue-template-config-gate';

export async function verifyIssueTemplateConfigPortal(adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, member: Identity, passwords: Map<string, string>, work: string) {
  const f = await prepareIssueTemplateConfigFixture(adapter, service, owner, member), origin = adapter.config.portalOrigin, api = origin + '/api/portal/v1', base = '/repos/' + f.repo.id, route = base + '/issue-template-config';
  const checks: string[] = [], errors: string[] = [], evidence: Record<string, any> = {}, requests: any[] = []; let completed = false, phase = 'startup', configReads = 0, mutateAt = 6, mutate: undefined | (() => Promise<void>);
  const { data: oauth } = await adapter.request<any>('/api/v1/user/applications/oauth2', owner, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Issue configuration acceptance', confidential_client: true, redirect_uris: [origin + '/auth/callback'] }) });
  const app = await createApp({ env: { MODE: 'gitea', NODE_ENV: 'test', PORTAL_ORIGIN: origin, GITEA_URL: adapter.config.giteaUrl, GITEA_CLIENT_ID: oauth.client_id, GITEA_CLIENT_SECRET: oauth.client_secret, WEB_ISSUE_TEMPLATES_ENABLED: 'true', WEB_ISSUE_TEMPLATE_CONFIG_ENABLED: 'true', WEB_ISSUE_FORMS_ENABLED: 'true', AGENT_ENABLED: 'false', SECURITY_DB_PATH: path.join(work, 'config-security.sqlite'), CAMPUS_DB_PATH: path.join(work, 'campus.sqlite') }, fetch: async (url, init) => {
    const target = new URL(String(url)), p = target.pathname, method = init?.method || 'GET'; assert.equal(target.origin, new URL(adapter.config.giteaUrl).origin);
    if (p.startsWith('/api/')) { assert.ok(['GET', 'HEAD'].includes(method)); requests.push({ path: p, method }); }
    const response = await fetch(url, init);
    if (p.startsWith(f.root + '/issue_config') && ++configReads === mutateAt && mutate) { const run = mutate; mutate = undefined; assert.equal(response.status, 200); await run(); }
    return response;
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
  const step = async (name: string, run: () => Promise<void>) => { phase = name; await run(); checks.push(name); console.log('PASS issue config OAuth: ' + name); };
  const refs = async () => (await f.send('/git/refs')).map((r: any) => [r.ref, r.object.sha]);
  const issues = async () => (await f.send('/issues?type=issues&state=all')).map((r: any) => r.id);
  let expectedRefs = await refs(); const expectedIssues = await issues();
  try {
    await app.listen({ host: '127.0.0.1', port: Number(new URL(origin).port) }); const a = await login(owner), b = await login(member);
    await step('missing config has validated native default; real read member and actor-bound stable revision', async () => {
      assert.equal((await adapter.repo(member, f.repo.id)).permissions.write, false); const x = await call(a, route), y = await call(b, route); assert.equal(y.blankIssuesEnabled, true); assert.deepEqual(y.contactLinks, []); assert.equal(y.complete, true); assert.equal(y.nonAtomic, true); assert.notEqual(x.revision, y.revision); assert.equal((await call(b, route)).revision, y.revision); evidence.defaultConfig = y;
    });
    await step('actual Git config preserves authored contacts without fetching and leaves old template summaries and forms compatible', async () => {
      await f.edit(f.source); expectedRefs = await refs(); configReads = 0; const v = await call(b, route); assert.equal(configReads, 6); assert.equal(v.blankIssuesEnabled, false); assert.deepEqual(v.contactLinks, JSON.parse(f.source).contact_links); evidence.configured = v;
      assert.equal((await call(b, base + '/issue-templates')).templates.length, 3); assert.equal((await call(b, base + '/issue-forms')).forms.length, 1); evidence.oldReadsCompatible = true;
    });
    await step('native fallback on broken source and native-valid unsafe URL are rejected whole without disclosing YAML diagnostics', async () => {
      await f.edit('blank_issues_enabled: [\n'); const invalid = await call(b, route, 'GET', undefined, 422); assert.equal(invalid.error.code, 'ISSUE_TEMPLATE_CONFIG_INVALID'); assert.doesNotMatch(JSON.stringify(invalid), /yaml:|unmarshal/);
      await f.edit(JSON.stringify({ blank_issues_enabled: true, contact_links: [{ name: 'Unsafe', about: '', url: 'javascript:synthetic()' }] })); await call(b, route, 'GET', undefined, 422); await f.edit(f.source); expectedRefs = await refs(); evidence.badSourceAndLinkRejected = true;
    });
    await step('real native config200 followed by source edit gives409; fresh request sees changed effective config', async () => {
      configReads = 0; mutateAt = 2; mutate = async () => { await f.edit(JSON.stringify({ blank_issues_enabled: true, contact_links: [] })); };
      await call(b, route, 'GET', undefined, 409); assert.equal(mutate, undefined); mutateAt = 6; const v = await call(b, route); assert.equal(v.blankIssuesEnabled, true); assert.deepEqual(v.contactLinks, []); await f.edit(f.source); expectedRefs = await refs(); evidence.realSourceChangeRejected = true;
    });
    await step('archive read allowed; real final native200 then disabled Issue unit or membership revocation discards private config', async () => {
      await f.send('', 'PATCH', { archived: true }); await call(b, route); await f.send('', 'PATCH', { archived: false });
      configReads = 0; mutate = async () => { await f.send('', 'PATCH', { has_issues: false }); }; await call(b, route, 'GET', undefined, 422); assert.equal(mutate, undefined); await f.send('', 'PATCH', { has_issues: true });
      configReads = 0; mutate = async () => { await service.setMember(owner, f.repo, member.user.login, null); }; const r = await call(b, route, 'GET', undefined, 404); assert.doesNotMatch(JSON.stringify(r), /contactLinks|Synthetic support/); assert.equal(mutate, undefined); await call(a, route); await service.setMember(owner, f.repo, member.user.login, 'read'); evidence.actualLateAuthorityChanges = true;
    });
    await step('strict HEAD queries bodies logout session no-store; no product writes or extra resources', async () => {
      await call(b, route + '?ref=main', 'GET', undefined, 400); const h = await b.page.request.head(api + route); assert.equal(h.status(), 200); assert.equal((await h.body()).length, 0); assert.equal(h.headers()['cache-control'], 'no-store, private');
      for (const method of ['GET', 'HEAD']) assert.equal((await b.page.request.fetch(api + route, { method, headers: { 'Content-Type': 'application/json' }, data: '{}' })).status(), 400);
      await b.page.request.post(origin + '/auth/logout', { headers: b.headers }); await call(b, route, 'GET', undefined, 401); await call(a, route); assert.deepEqual(errors, []); assert.deepEqual(await refs(), expectedRefs); assert.deepEqual(await issues(), expectedIssues); evidence.productReadOnly = true; evidence.refsAndIssueSetPreservedExceptFixtureEdits = true;
    });
    completed = true;
  } finally {
    await browser.close(); await app.close(); writeFileSync(path.join(work, 'issue-template-config-portal.json'), JSON.stringify({ completed, phase, checks, evidence, errors, nativeApiRequests: requests, productWrites: [], realOAuth: true, exactScopes: [...OAUTH_SCOPES], mockedResponses: false, seededBusinessRows: false, newUi: false, productionEnabled: false }, null, 2));
  }
  return `Issue template config real OAuth: ${checks.length} groups`;
}
