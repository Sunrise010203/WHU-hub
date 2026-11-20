// Disposable fixtures, real OAuth; the source-proof product path issues GET only.
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { chromium } from '@playwright/test';
import { createApp } from '../server/app';
import { OAUTH_SCOPES, type GiteaAdapter } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';
import type { Identity } from '../server/domain';
import { prepareIssueTemplateSourcesFixture, sourceLegacyPaths } from './verify-issue-template-sources-gate';

export async function verifyIssueTemplateSourcesPortal(adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, member: Identity, passwords: Map<string, string>, work: string) {
  const f = await prepareIssueTemplateSourcesFixture(adapter, service, owner, member), origin = adapter.config.portalOrigin, api = origin + '/api/portal/v1', base = '/repos/' + f.repo.id, route = base + '/issue-template-sources';
  await f.edit(f.configPaths[0], 'blank_issues_enabled: [\n'); await f.edit(f.configPaths[1], '{"blank_issues_enabled":false,"contact_links":[]}');
  const issue = await f.send('/issues', 'POST', { title: 'Synthetic invariant Issue', body: 'Not a template management write' });
  const main = (await f.send('/branches/main')).commit.id;
  await f.send('/branches', 'POST', { new_branch_name: 'source-topic', old_ref_name: main });
  await f.edit('unrelated-topic.txt', 'Synthetic PR head\n', 'source-topic');
  const pull = await f.send('/pulls', 'POST', { title: 'Synthetic invariant PR', body: 'Preserve review and branch', base: 'main', head: 'source-topic' });
  const checks: string[] = [], errors: string[] = [], evidence: Record<string, any> = {}, requests: any[] = []; let completed = false, phase = 'startup', catalogs = 0, mutate: undefined | (() => Promise<void>);
  const oauth = (await adapter.request<any>('/api/v1/user/applications/oauth2', owner, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Template source proof acceptance', confidential_client: true, redirect_uris: [origin + '/auth/callback'] }) })).data;
  const app = await createApp({ env: { MODE: 'gitea', NODE_ENV: 'test', PORTAL_ORIGIN: origin, GITEA_URL: adapter.config.giteaUrl, GITEA_CLIENT_ID: oauth.client_id, GITEA_CLIENT_SECRET: oauth.client_secret, WEB_ISSUE_TEMPLATES_ENABLED: 'true', WEB_ISSUE_TEMPLATE_SOURCES_ENABLED: 'true', WEB_ISSUE_TEMPLATE_CONFIG_ENABLED: 'true', AGENT_ENABLED: 'false', SECURITY_DB_PATH: path.join(work, 'sources-security.sqlite'), CAMPUS_DB_PATH: path.join(work, 'campus.sqlite') }, fetch: async (url, init) => {
    const target = new URL(String(url)), p = target.pathname, method = init?.method || 'GET'; assert.equal(target.origin, new URL(adapter.config.giteaUrl).origin);
    if (p.startsWith('/api/')) { assert.equal(method, 'GET'); requests.push({ path: p, query: target.search, method }); }
    const response = await fetch(url, init);
    if (p === f.root + '/issue_templates' && ++catalogs === 2 && mutate) { const run = mutate; mutate = undefined; assert.equal(response.status, 200); await run(); }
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
  const call = async (s: Session, p = route, status = 200) => { const r = await s.page.request.get(api + p); assert.equal(r.status(), status, (await r.text()).slice(0, 300)); assert.equal(r.headers()['cache-control'], 'no-store, private'); return r.json(); };
  const step = async (name: string, run: () => Promise<void>) => { phase = name; await run(); checks.push(name); console.log('PASS template sources OAuth: ' + name); };
  const invariants = async () => {
    const i = await f.send('/issues/' + issue.number), p = await f.send('/pulls/' + pull.number);
    return { refs: (await f.send('/git/refs')).map((r: any) => [r.ref, r.object.sha]), issue: [i.id, i.number, i.title, i.body, i.state], pull: [p.id, p.number, p.title, p.body, p.state, p.base.repo.id, p.base.ref, p.base.sha, p.head.repo.id, p.head.ref, p.head.sha] };
  };
  const verifySource = (v: any) => { assert.equal(v.scope, 'candidate-directories-and-legacy'); assert.equal(v.complete, true); assert.equal(v.nonAtomic, true); assert.equal(v.files.length, f.sources.size); assert.deepEqual(v.legacyCandidates, sourceLegacyPaths.filter(path => f.sources.has(path))); for (const file of v.files) assert.equal(file.source, f.sources.get(file.path)); };
  try {
    await app.listen({ host: '127.0.0.1', port: Number(new URL(origin).port) }); const a = await login(owner), b = await login(member);
    await step('read member gets all eight source directories including ignored broken nested and both config sources; actor-bound revision', async () => {
      assert.equal((await adapter.repo(member, f.repo.id)).permissions.write, false); const before = await invariants(), x = await call(a), y = await call(b); verifySource(x); verifySource(y); assert.notEqual(x.revision, y.revision); assert.equal((await call(b)).revision, y.revision);
      assert.equal(y.files.filter((v: any) => v.nativeListed).length, 8); assert.deepEqual(y.configCandidates, f.configPaths.slice(0, 2)); assert.deepEqual(await invariants(), before); evidence.sourceProof = y;
      assert.equal((await call(b, base + '/issue-templates')).templates.length, 8); await call(b, base + '/issue-template-config', 422); evidence.oldCatalogAndInvalidConfigUnchanged = true;
    });
    await step('all eighteen legacy files are proved outside REST catalog and native web selects first valid fallback or explicit template', async () => {
      const before = await invariants(), proof = await call(b); assert.deepEqual(proof.legacyCandidates, sourceLegacyPaths);
      for (const file of proof.files.filter((file: any) => sourceLegacyPaths.includes(file.path))) assert.equal(file.nativeListed, false);
      const nativePage = async (suffix = '') => { const response = await a.page.goto(`${adapter.config.giteaUrl}/${f.repo.owner}/${f.repo.name}/issues/new${suffix}`); assert.equal(response?.status(), 200); return a.page.locator('#issue_title').inputValue(); };
      const selected: any[] = [];
      for (const [n, file] of sourceLegacyPaths.entries()) { assert.equal(await nativePage(), 'Legacy selected ' + n); selected.push({ path: file, title: 'Legacy selected ' + n }); await f.edit(file, null); }
      assert.deepEqual((await call(b)).legacyCandidates, []);
      const invalid = '---\nname: ""\nabout: Invalid first legacy candidate\n---\nNot selected\n';
      const valid = JSON.stringify({ name: 'Fallback', description: 'Valid second legacy', title: 'Valid fallback', body: [{ type: 'input', attributes: { label: 'Fallback input' } }] });
      await f.edit(sourceLegacyPaths[0], invalid); await f.edit(sourceLegacyPaths[1], valid); assert.equal(await nativePage(), 'Valid fallback');
      const explicit = '.gitea/ISSUE_TEMPLATE/report.md'; await f.edit(explicit, '---\nname: Explicit source\nabout: Explicit native selection\ntitle: Explicit selected\n---\nExplicit body\n');
      assert.equal(await nativePage('?template=' + encodeURIComponent(explicit)), 'Explicit selected');
      assert.equal(await nativePage('?template=' + encodeURIComponent(sourceLegacyPaths[0])), 'Valid fallback');
      const last = await call(b); assert.equal(last.files.find((file: any) => file.path === sourceLegacyPaths[0]).source, invalid); assert.notEqual(last.revision, proof.revision);
      // Fixture-only deletes moved main. No product mutation or unrelated-ref/content changes.
      const after = await invariants(), newHead = after.refs.find((row: any) => row[0] === 'refs/heads/main')[1]; assert.deepEqual(after.issue, before.issue); assert.equal(before.pull[7], before.refs.find((row: any) => row[0] === 'refs/heads/main')[1]); assert.deepEqual(after.pull, before.pull.map((value: any, i: number) => i === 7 ? newHead : value)); assert.deepEqual(after.refs.filter((row: any) => row[0] !== 'refs/heads/main'), before.refs.filter((row: any) => row[0] !== 'refs/heads/main'));
      evidence.nativeLegacySelection = { selected, invalidFirstSkipped: true, explicitRequestedWins: true, invalidRequestedFallsBack: true, productWrites: 0 };
    });
    await step('actual source edit after final native catalog200 produces409 without raw source; new request sees exact changed bytes', async () => {
      catalogs = 0; mutate = async () => { await f.edit('.gitea/ISSUE_TEMPLATE/notes.txt', 'Synthetic changed raw source\r\nhttps://example.invalid/not-fetched\n'); };
      const r = await call(b, route, 409); assert.doesNotMatch(JSON.stringify(r), /Synthetic changed raw source|sourceProof|files/); assert.equal(mutate, undefined); verifySource(await call(b)); evidence.actualEditRejected = true;
    });
    await step('archive read allowed but actual late Issue disablement and default-branch change discard result', async () => {
      await f.send('', 'PATCH', { archived: true }); verifySource(await call(b)); await f.send('', 'PATCH', { archived: false });
      catalogs = 0; mutate = async () => { await f.send('', 'PATCH', { has_issues: false }); }; await call(b, route, 422); assert.equal(mutate, undefined); await f.send('', 'PATCH', { has_issues: true });
      await f.send('/branches', 'POST', { new_branch_name: 'source-other-default', old_ref_name: (await f.send('/branches/main')).commit.id });
      catalogs = 0; mutate = async () => { await f.send('', 'PATCH', { default_branch: 'source-other-default' }); }; await call(b, route, 409); assert.equal(mutate, undefined); await f.send('', 'PATCH', { default_branch: 'main' }); evidence.actualContextChangesRejected = true;
    });
    await step('real final native200 followed by actual membership revocation yields private404 and owner still reads full proof', async () => {
      const before = await invariants(); catalogs = 0; mutate = async () => { await service.setMember(owner, f.repo, member.user.login, null); }; const r = await call(b, route, 404); assert.equal(mutate, undefined); assert.doesNotMatch(JSON.stringify(r), /Synthetic|candidate-directories|files/); verifySource(await call(a)); await service.setMember(owner, f.repo, member.user.login, 'read'); assert.deepEqual(await invariants(), before); evidence.actualRevocationDenied = true;
    });
    await step('strict HEAD query body logout no-store and no management writes or unrelated byte reads', async () => {
      const before = await invariants(); await call(b, route + '?ref=main', 400); const h = await b.page.request.head(api + route); assert.equal(h.status(), 200); assert.equal((await h.body()).length, 0); assert.equal(h.headers()['cache-control'], 'no-store, private');
      for (const method of ['GET', 'HEAD']) assert.equal((await b.page.request.fetch(api + route, { method, headers: { 'Content-Type': 'application/json' }, data: '{}' })).status(), 400);
      assert.equal((await b.page.request.post(api + route, { headers: b.headers, data: {} })).status(), 404);
      await b.page.request.post(origin + '/auth/logout', { headers: b.headers }); await call(b, route, 401); verifySource(await call(a));
      const unrelated = await f.send('/contents/README.md?ref=main'); assert.ok(!requests.some(r => r.path.endsWith('/git/blobs/' + unrelated.sha))); assert.deepEqual(errors, []); assert.deepEqual(await invariants(), before); evidence.invariants = before; evidence.productWrites = 0; evidence.unrelatedBlobReads = 0;
    }); completed = true;
  } finally {
    await browser.close(); await app.close(); writeFileSync(path.join(work, 'issue-template-sources-portal.json'), JSON.stringify({ completed, phase, checks, evidence, errors, nativeApiRequests: requests, productWrites: [], realOAuth: true, exactScopes: [...OAUTH_SCOPES], mockedResponses: false, seededBusinessRows: false, newUi: false, productionEnabled: false, templateManagementDelivered: false }, null, 2));
  }
  return `Issue template sources real OAuth: ${checks.length} groups`;
}
