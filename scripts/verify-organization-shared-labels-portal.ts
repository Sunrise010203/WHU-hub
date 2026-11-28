// Fresh fictional organization fixture only; no existing instances or credentials.
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { chromium } from '@playwright/test';
import { createApp } from '../server/app';
import { OAUTH_SCOPES, type GiteaAdapter } from '../server/gitea';
import type { Identity } from '../server/domain';

export async function verifyOrganizationSharedLabelsPortal(adapter: GiteaAdapter, owner: Identity, member: Identity, outside: Identity, fixture: Identity, passwords: Map<string, string>, work: string, f: any, send: (url: string, actor: Identity, method?: string, body?: unknown) => Promise<any>) {
  const checks: string[] = [], writes: any[] = [], evidence: any = {}, origin = adapter.config.portalOrigin, errors: string[] = [];
  let completed = false, phase = 'setup', projectionReads = 0, trigger: undefined | (() => Promise<void>);
  const native = async (suffix: string, method = 'GET', body?: unknown, status = 200) => { const r = await send(f.root + suffix, fixture, method, body); assert.equal(r.status, status, JSON.stringify(r.data)); return r.data; };
  const shared = f.shared, ordinary = await native('/labels', 'POST', { name: 'plain', color: '123abc' }, 201);
  const issue = await native('/issues', 'POST', { title: 'Synthetic org binding', body: 'PRIVATE-UNCHANGED', labels: [f.local.id, ordinary.id] }, 201);
  // A complete multi-page directory, not a short-page/first-page assumption.
  for (let n = 0; n < 21; n++) assert.equal((await send(`/api/v1/orgs/${f.org}/labels`, fixture, 'POST', { name: 'filler-' + n, color: 'aabbcc' })).status, 201);
  const sources = {
    '.gitea/ISSUE_TEMPLATE/shared.md': '---\nname: Shared\nabout: Synthetic shared template\nlabels: [stage/shared, plain]\n---\nSynthetic body\n',
    '.gitea/ISSUE_TEMPLATE/shared.yaml': 'name: Shared form\ndescription: Synthetic shared form\nlabels: [stage/shared, plain]\nbody:\n  - type: input\n    id: summary\n    attributes:\n      label: Summary\n',
  };
  for (const [file, source] of Object.entries(sources)) await native('/contents/' + file, 'POST', { content: Buffer.from(source).toString('base64'), message: 'Synthetic shared template' }, 201);
  const refs = await native('/git/refs');
  const oauth = await send('/api/v1/user/applications/oauth2', owner, 'POST', { name: 'Shared labels portal acceptance', confidential_client: true, redirect_uris: [origin + '/auth/callback'] }); assert.equal(oauth.status, 201);
  const dbPath = path.join(work, 'shared-labels-security.sqlite');
  const app = await createApp({ env: { MODE: 'gitea', NODE_ENV: 'test', PORTAL_ORIGIN: origin, GITEA_URL: adapter.config.giteaUrl, GITEA_CLIENT_ID: oauth.data.client_id, GITEA_CLIENT_SECRET: oauth.data.client_secret, WEB_ISSUE_LABELS_ENABLED: 'true', WEB_ISSUE_ADVANCED_LABELS_ENABLED: 'true', WEB_LABEL_LIFECYCLE_ENABLED: 'true', WEB_ISSUE_TEMPLATES_ENABLED: 'true', WEB_ISSUE_FORMS_ENABLED: 'true', WEB_ISSUE_FORM_SUBMIT_ENABLED: 'true', WEB_ISSUE_MARKDOWN_APPLY_ENABLED: 'true', WEB_ISSUE_TEMPLATE_METADATA_ENABLED: 'true', WEB_ISSUE_TEMPLATE_SOURCES_ENABLED: 'true', WEB_ISSUE_TEMPLATE_PROJECTION_ENABLED: 'true', AGENT_ENABLED: 'false', SECURITY_DB_PATH: dbPath, CAMPUS_DB_PATH: path.join(work, 'campus.sqlite') }, fetch: async (url, init) => {
    const target = new URL(String(url)), method = init?.method || 'GET'; assert.equal(target.origin, new URL(adapter.config.giteaUrl).origin);
    const response = await fetch(url, init);
    if (target.pathname.startsWith('/api/') && !['GET', 'HEAD'].includes(method)) {
      if (target.pathname.endsWith('/issue_templates/projection') || target.pathname.endsWith('/issue_templates/parse')) projectionReads++;
      else {
        assert.ok(target.pathname.startsWith(f.root + '/issues/labels') || target.pathname.startsWith(f.root + '/issues/') || target.pathname === f.root + '/issues');
        writes.push({ path: target.pathname, method, keys: init?.body ? Object.keys(JSON.parse(String(init.body))).sort() : [], status: response.status });
        if (trigger) { const run = trigger; trigger = undefined; await run(); }
      }
    }
    return response;
  } });
  const browser = await chromium.launch({ channel: process.platform === 'win32' ? 'msedge' : undefined, headless: true });
  const login = async (actor: Identity) => {
    const page = await (await browser.newContext()).newPage(); page.setDefaultTimeout(30000); page.on('pageerror', e => errors.push(e.message));
    const start = await page.request.get(origin + '/auth/login', { maxRedirects: 0 }), target = new URL(start.headers().location); assert.equal(start.status(), 302); assert.deepEqual(target.searchParams.get('scope')!.split(' '), [...OAUTH_SCOPES]);
    const callback = page.waitForResponse(r => r.url().startsWith(origin + '/auth/callback?')); await page.goto(target.href); await page.getByRole('textbox', { name: /用户名或邮箱|Username or Email/ }).fill(actor.user.login); await page.getByLabel(/^(密码|Password)$/).fill(passwords.get(actor.user.login)!); await page.getByRole('button', { name: /^(登录|Sign In)$/ }).click();
    const consent = page.getByRole('button', { name: /授权|Authorize/ }); if (await Promise.race([callback.then(() => 'callback'), consent.waitFor({ state: 'visible' }).then(() => 'consent')]) === 'consent') await consent.click(); assert.equal((await callback).status(), 302); await page.waitForURL(origin + '/');
    const me = await (await page.request.get(origin + '/api/portal/v1/me')).json(); assert.equal(me.user.id, actor.user.id); return { page, headers: { Origin: origin, 'X-CSRF-Token': me.csrfToken } };
  };
  type Session = Awaited<ReturnType<typeof login>>;
  const api = origin + '/api/portal/v1/repos/' + f.repo.id;
  const call = async (s: Session, method: string, suffix: string, body?: unknown, status = 200) => {
    const r = await s.page.request.fetch(api + suffix, { method, headers: s.headers, ...(body === undefined ? {} : { data: body }), timeout: 120000 }), text = await r.text(); assert.equal(r.status(), status, text.slice(0, 500)); assert.equal(r.headers()['cache-control'], 'no-store, private'); return text ? JSON.parse(text) : undefined;
  };
  const step = async (name: string, run: () => Promise<void>) => { phase = name; await run(); checks.push(name); console.log('PASS org shared OAuth: ' + name); };
  const ids = async () => (await native(`/issues/${issue.number}/labels`)).map((l: any) => l.id).sort((a: number, b: number) => a - b);
  const collab = (method: string) => send(f.root + '/collaborators/' + outside.user.login, fixture, method, method === 'PUT' ? { permission: 'write' } : undefined);
  try {
    await app.listen({ host: '127.0.0.1', port: Number(new URL(origin).port) }); const w = await login(outside), m = await login(member);
    const preview = (labelId = shared.id, operation = 'add', status = 200, s = w) => call(s, 'POST', `/issues/${issue.number}/labels/preview`, { labelId, operation }, status);
    const apply = (p: any, status = 200) => call(w, 'POST', `/issues/${issue.number}/labels/apply`, { labelId: p.label.id, operation: p.operation, expectedRevision: p.revision, confirm: true, nonAtomic: true }, status);
    const template = async (format: 'markdown' | 'form') => { const c = await call(w, 'GET', format === 'form' ? '/issue-forms' : '/issue-markdown-templates'); return { format, fileName: '.gitea/ISSUE_TEMPLATE/shared.' + (format === 'form' ? 'yaml' : 'md'), templateRevision: c.revision, title: 'Synthetic explicit metadata', ...(format === 'form' ? { answers: { summary: 'Synthetic answer' } } : { body: 'Synthetic body' }) }; };
    const confirmed = async (v: any) => { const p = await call(w, 'POST', '/issue-template-metadata/preview', v); assert.deepEqual(p.metadata.labels.map((l: any) => l.id), [shared.id, ordinary.id]); return { ...v, expectedRevision: p.revision, confirm: true, nonAtomic: true }; };
    await step('external nonmember writer resolves multi-page source catalog and exclusive detachment with one native add', async () => {
      const r = await send(`/api/v1/orgs/${f.org}/labels`, { ...outside, oauthScopes: [...OAUTH_SCOPES] }); assert.equal(r.status, 404);
      const catalog: any[] = []; for (const page of [1, 2, 3]) { const x = await send(f.root + `/labels/catalog?page=${page}&limit=20`, outside); assert.equal(x.status, 200); assert.equal(x.total, '24'); assert.equal(x.data.repository_id, f.repo.id); assert.equal(x.data.owner_id, f.repo.owner.id); catalog.push(...x.data.labels); }
      assert.equal(catalog.length, 24); assert.ok(catalog.some(e => e.label.id === shared.id && e.repository_id === 0 && e.organization_id === f.repo.owner.id)); assert.ok(!catalog.some(e => [f.alien.id, f.other.id].includes(e.label.id)));
      const n = writes.length, p = await preview(); assert.deepEqual(p.removedLabelIds, [f.local.id]); assert.equal(writes.length, n); await apply(p); assert.equal(writes.length, n + 1); assert.deepEqual(await ids(), [shared.id, ordinary.id]); evidence.multiPageExternalBinding = true;
    });
    await step('repository definition management never acquires organization mutation permissions', async () => {
      const n = writes.length; await call(w, 'GET', `/labels/${shared.id}/management`, undefined, 404);
      await call(w, 'POST', `/labels/${shared.id}/management/delete`, { expectedRevision: 'a'.repeat(64), confirm: true, nonAtomic: true, confirmDetach: true }, 404);
      for (const id of [f.alien.id, f.other.id]) await preview(id, 'add', 404); assert.equal(writes.length, n);
    });
    await step('archived shared labels cannot be added but remain explicitly removable', async () => {
      assert.equal((await send(`/api/v1/orgs/${f.org}/labels/${shared.id}`, fixture, 'PATCH', { is_archived: true })).status, 200);
      const n = writes.length; await preview(shared.id, 'add', 422); assert.equal(writes.length, n); await apply(await preview(shared.id, 'remove')); assert.deepEqual(await ids(), [ordinary.id]);
      const description = ' Multiline\r\ndescription\t ';
      assert.equal((await send(`/api/v1/orgs/${f.org}/labels/${shared.id}`, fixture, 'PATCH', { is_archived: false, description })).status, 200);
      assert.equal((await send(`/api/v1/orgs/${f.org}/labels/${shared.id}`, fixture)).data.description, description);
      const before = writes.length, p = await preview(); assert.equal(p.label.description, description); await apply(p); assert.equal(writes.length, before + 1);
      assert.equal((await native(`/issues/${issue.number}/labels`)).find((l: any) => l.id === shared.id).description, description);
      await apply(await preview(shared.id, 'remove')); assert.deepEqual(await ids(), [ordinary.id]); evidence.multilineBindingApplied = true;
    });
    await step('real shared definition changes invalidate confirmed binding before dispatch', async () => {
      const p = await preview(), n = writes.length; assert.equal((await send(`/api/v1/orgs/${f.org}/labels/${shared.id}`, fixture, 'PATCH', { description: ' Multiline\ndescription\t ' })).status, 200); await apply(p, 409); assert.equal(writes.length, n); evidence.exactNewlineChangeBound = true;
    });
    await step('both projected template formats apply the complete shared and repository label set in one Issue POST each', async () => {
      for (const format of ['markdown', 'form'] as const) { const n = writes.length, r = await call(w, 'POST', '/issue-template-metadata/submit', await confirmed(await template(format)), 201); assert.deepEqual(r.issue.labels.map((l: any) => l.id), [shared.id, ordinary.id]); assert.equal(writes.length, n + 1); assert.deepEqual(writes.at(-1).keys, ['assignees', 'body', 'labels', 'ref', 'title']); assert.equal((await native(`/issues/${r.issue.number}/labels`)).find((l: any) => l.id === shared.id).description, ' Multiline\ndescription\t '); }
      evidence.bothTemplateFormats = true; evidence.multilineMetadataApplied = true;
    });
    await step('same-name repository and org candidates reject the whole template instead of selecting a source silently', async () => {
      const duplicate = await send(`/api/v1/orgs/${f.org}/labels`, fixture, 'POST', { name: 'plain', color: 'bbccdd' }); assert.equal(duplicate.status, 201);
      const n = writes.length; await call(w, 'POST', '/issue-template-metadata/preview', await template('markdown'), 422); assert.equal(writes.length, n); assert.equal((await send(`/api/v1/orgs/${f.org}/labels/${duplicate.data.id}`, fixture, 'DELETE')).status, 204);
    });
    await step('actual team reader and disabled Issue or archived repository reject before any dispatch', async () => {
      const teams = await send(`/api/v1/orgs/${f.org}/teams`, fixture), team = teams.data.find((t: any) => t.name === 'writers'); assert.ok(team);
      assert.equal((await send(`/api/v1/teams/${team.id}`, fixture, 'PATCH', { permission: 'read', units: ['repo.code', 'repo.issues'] })).status, 200);
      const n = writes.length; await preview(shared.id, 'add', 403, m); assert.equal((await send(f.root + '/labels/catalog?page=1&limit=20', member)).status, 200);
      assert.equal((await send(`/api/v1/teams/${team.id}`, fixture, 'PATCH', { permission: 'write', units: ['repo.code', 'repo.issues'] })).status, 200);
      await native('', 'PATCH', { has_issues: false }); await preview(shared.id, 'add', 422); await native('', 'PATCH', { has_issues: true });
      await native('', 'PATCH', { archived: true }); await preview(shared.id, 'add', 409); await native('', 'PATCH', { archived: false }); assert.equal(writes.length, n);
    });
    await step('actual post-binding collaborator revocation reports unknown and never retries or compensates', async () => {
      const p = await preview(), n = writes.length; trigger = async () => { assert.equal((await collab('DELETE')).status, 204); }; const result = await apply(p, 503); assert.equal(result.error.code, 'ADVANCED_LABEL_WRITE_UNCERTAIN'); assert.equal(writes.length, n + 1); assert.ok((await ids()).includes(shared.id)); assert.equal((await collab('PUT')).status, 204); evidence.appliedBindingUnknown = true;
    });
    await step('actual post-Issue revocation retains one created template Issue as unknown without repair', async () => {
      const v = await confirmed(await template('markdown')), n = writes.length; trigger = async () => { assert.equal((await collab('DELETE')).status, 204); }; const result = await call(w, 'POST', '/issue-template-metadata/submit', v, 503); assert.equal(result.error.code, 'ISSUE_TEMPLATE_METADATA_UNCERTAIN'); assert.equal(writes.length, n + 1); assert.equal(writes.at(-1).status, 201); assert.equal((await collab('PUT')).status, 204); evidence.appliedMetadataUnknown = true;
    });
    await step('logout CSRF strict requests and native content history remain intact', async () => {
      const n = writes.length; assert.equal((await w.page.request.post(api + `/issues/${issue.number}/labels/preview`, { data: { labelId: shared.id, operation: 'add' } })).status(), 403);
      await call(w, 'POST', `/issues/${issue.number}/labels/preview?extra=1`, { labelId: shared.id, operation: 'add' }, 400);
      assert.equal((await w.page.request.post(origin + '/auth/logout', { headers: w.headers })).status(), 200); await preview(shared.id, 'add', 403); await call(w, 'GET', `/labels/${f.local.id}/management`, undefined, 401); assert.equal(writes.length, n); assert.equal((await native('/issues/' + issue.number)).body, 'PRIVATE-UNCHANGED');
      // Template fixture commits precede the app; business operations never change Git refs.
      assert.deepEqual(await native('/git/refs'), refs); assert.deepEqual(errors, []);
    });
    completed = true;
  } finally {
    await browser.close(); await app.close();
    try {
    if (completed) { const db = new DatabaseSync(dbPath, { readOnly: true }); try { const audit = db.prepare("SELECT event,detail FROM security_audit WHERE event LIKE 'issue_label.advanced_%' OR event='issue_template_metadata.submitted' ORDER BY rowid").all(); assert.equal(audit.length, writes.length - 2); assert.ok(audit.every((r: any) => !/PRIVATE|Synthetic|Changed externally|stage|plain/.test(r.detail))); evidence.audit = audit; } finally { db.close(); } }
    } catch (error) { completed = false; throw error; }
    finally {
    writeFileSync(path.join(work, 'organization-shared-labels-portal.json'), JSON.stringify({ completed, phase, checks, evidence, productWrites: writes, projectionReads, errors, realOAuth: true, exactScopes: OAUTH_SCOPES, mockedResponses: false, productionEnabled: false }, null, 2));
    }
  }
  return { completed, groups: checks.length };
}
