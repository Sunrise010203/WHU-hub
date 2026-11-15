import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { chromium } from '@playwright/test';
import { createApp } from '../server/app';
import { OAUTH_SCOPES, type GiteaAdapter } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';
import type { Identity } from '../server/domain';
import { prepareTemplateMetadataFixture } from './verify-template-metadata-gate';

export async function verifyTemplateMetadataPortal(adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, member: Identity, passwords: Map<string, string>, work: string) {
  const f = await prepareTemplateMetadataFixture(adapter, service, owner, member), origin = adapter.config.portalOrigin, api = origin + '/api/portal/v1', repo = '/repos/' + f.repo.id, route = repo + '/issue-template-metadata', dbPath = path.join(work, 'template-metadata-security.sqlite');
  const checks: string[] = [], errors: string[] = [], writes: any[] = [], evidence: Record<string, any> = {}; let completed = false, phase = 'startup', revokeAfterCreate = false, uncertainIssue = 0;
  const { data: oauth } = await adapter.request<any>('/api/v1/user/applications/oauth2', owner, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Template metadata acceptance', confidential_client: true, redirect_uris: [origin + '/auth/callback'] }) });
  const app = await createApp({ env: { MODE: 'gitea', NODE_ENV: 'test', PORTAL_ORIGIN: origin, GITEA_URL: adapter.config.giteaUrl, GITEA_CLIENT_ID: oauth.client_id, GITEA_CLIENT_SECRET: oauth.client_secret, WEB_ISSUE_TEMPLATES_ENABLED: 'true', WEB_ISSUE_FORMS_ENABLED: 'true', WEB_ISSUE_FORM_SUBMIT_ENABLED: 'true', WEB_ISSUE_MARKDOWN_APPLY_ENABLED: 'true', WEB_ISSUE_TEMPLATE_METADATA_ENABLED: 'true', SECURITY_DB_PATH: dbPath, CAMPUS_DB_PATH: path.join(work, 'campus.sqlite'), AGENT_ENABLED: 'false' }, fetch: async (url, init) => {
    const p = new URL(String(url)).pathname, m = init?.method || 'GET', r = await fetch(url, init);
    if (p.startsWith('/api/') && !['GET', 'HEAD'].includes(m)) {
      assert.equal(m, 'POST'); assert.equal(p, f.root + '/issues'); const body = JSON.parse(String(init!.body)); writes.push({ method: m, path: p, keys: Object.keys(body).sort(), status: r.status });
      if (revokeAfterCreate && r.status === 201) { revokeAfterCreate = false; uncertainIssue = (await r.clone().json()).number; await service.setMember(owner, f.repo, member.user.login, null); }
    }
    return r;
  } }), browser = await chromium.launch({ channel: process.platform === 'win32' ? 'msedge' : undefined, headless: true });
  const login = async (actor: Identity) => {
    const context = await browser.newContext(), page = await context.newPage(); page.setDefaultTimeout(20000); page.on('pageerror', e => errors.push(e.message));
    const r = await page.request.get(origin + '/auth/login', { maxRedirects: 0 }), target = new URL(r.headers().location); assert.equal(r.status(), 302); assert.deepEqual(target.searchParams.get('scope')!.split(' '), [...OAUTH_SCOPES]);
    const callback = page.waitForResponse(r => r.url().startsWith(origin + '/auth/callback?')); await page.goto(target.href); await page.getByRole('textbox', { name: /用户名或邮箱|Username or Email/ }).fill(actor.user.login); await page.getByLabel(/^(密码|Password)$/).fill(passwords.get(actor.user.login)!); await page.getByRole('button', { name: /^(登录|Sign In)$/ }).click();
    const consent = page.getByRole('button', { name: /授权|Authorize/ }); if (await Promise.race([callback.then(() => 'callback'), consent.waitFor({ state: 'visible' }).then(() => 'consent')]) === 'consent') await consent.click(); assert.equal((await callback).status(), 302); await page.waitForURL(origin + '/'); const me = await (await page.request.get(api + '/me')).json(); assert.equal(me.user.id, actor.user.id); return { page, headers: { Origin: origin, 'X-CSRF-Token': me.csrfToken } };
  };
  type Session = Awaited<ReturnType<typeof login>>;
  const call = async (s: Session, p: string, method = 'GET', body?: any, status = 200) => { const r = await s.page.request.fetch(api + p, { method, headers: s.headers, ...(body === undefined ? {} : { data: body }) }); assert.equal(r.status(), status, (await r.text()).slice(0, 200)); assert.equal(r.headers()['cache-control'], 'no-store, private'); return r.json(); };
  const input = async (s: Session, format: 'form' | 'markdown' = 'markdown') => { const c = await call(s, repo + (format === 'form' ? '/issue-forms' : '/issue-markdown-templates')); return { format, fileName: format === 'form' ? f.formFileName : f.fileName, templateRevision: c.revision, title: ' Metadata 测试 ', ...(format === 'form' ? { answers: { summary: 'Explicit form answer' } } : { body: 'Explicit **Markdown**\r\n' }) }; };
  const confirmed = async (s: Session, v: any) => { const p = await call(s, route + '/preview', 'POST', v); return { ...v, expectedRevision: p.revision, confirm: true, nonAtomic: true }; };
  const refs = async () => (await f.send('/git/refs')).map((r: any) => [r.ref, r.object.sha]), minimal = (r: any) => ({ id: r.id, number: r.number, title: r.title, body: r.body, labels: r.labels, assignees: r.assignees, ref: r.ref }), preserved = minimal(f.preserved);
  let expectedRefs = await refs();
  const step = async (name: string, run: () => Promise<void>) => { phase = name; await run(); checks.push(name); console.log('PASS Template metadata OAuth: ' + name); };
  try {
    await app.listen({ host: '127.0.0.1', port: Number(new URL(origin).port) }); const a = await login(owner), b = await login(member);
    await step('real four-scope read member is denied metadata while legacy title-body-only creation still ignores native hints', async () => {
      const v = await input(b); assert.equal((await adapter.repo(member, f.repo.id)).permissions.write, false); await call(b, route + '/preview', 'POST', v, 403);
      const old = await call(b, repo + '/issue-markdown-templates/submit', 'POST', { fileName: v.fileName, expectedRevision: v.templateRevision, title: v.title, body: 'Legacy explicit body', confirm: true, nonAtomic: true }, 201), raw = await f.send('/issues/' + old.issue.number); assert.deepEqual(raw.labels, []); assert.equal(raw.assignees, null); assert.equal(raw.ref, ''); evidence.legacyTitleBodyOnly = true;
    });
    await service.setMember(owner, f.repo, member.user.login, 'write');
    await step('ordinary writer explicitly previews and creates both Markdown and form metadata in a single native POST each', async () => {
      const expectedLabels = (await f.send('/labels')).map((l: any) => l.id).sort(); assert.equal((await adapter.repo(member, f.repo.id)).permissions.admin, false);
      for (const format of ['markdown', 'form'] as const) {
        const v = await input(b, format), p = await call(b, route + '/preview', 'POST', v); assert.deepEqual(p.metadata.labels.map((l: any) => l.id).sort(), expectedLabels); assert.deepEqual(p.metadata.assignees, [{ id: owner.user.id, login: owner.user.login }]); assert.equal(p.metadata.ref.name, 'refs/heads/main'); assert.doesNotMatch(JSON.stringify(p), /email|avatar|html_url|author/);
        await call(a, route + '/submit', 'POST', { ...v, expectedRevision: p.revision, confirm: true, nonAtomic: true }, 409);
        const r = await call(b, route + '/submit', 'POST', { ...v, expectedRevision: p.revision, confirm: true, nonAtomic: true }, 201), raw = await f.send('/issues/' + r.issue.number);
        assert.deepEqual(raw.labels.map((l: any) => l.id).sort(), expectedLabels); assert.deepEqual(raw.assignees.map((u: any) => u.login), [owner.user.login]); assert.equal(raw.ref, 'refs/heads/main'); assert.equal(raw.body, p.body); assert.equal(raw.user.id, member.user.id); assert.deepEqual(await refs(), expectedRefs);
      }
      evidence.bothFormatsApplied = true;
    });
    await step('forged metadata changed edited body query invalid format and missing confirmation never dispatch creation', async () => {
      const v = await input(b), s = await confirmed(b, v), before = writes.length;
      for (const patch of [{ labels: [1] }, { assignees: [owner.user.login] }, { ref: 'main' }, { format: { toString: null } }]) await call(b, route + '/preview', 'POST', { ...v, ...patch }, 400);
      await call(b, route + '/preview?page=1', 'POST', v, 400); await call(b, route + '/submit', 'POST', { ...s, body: 'Different body' }, 409); await call(b, route + '/submit', 'POST', { ...s, confirm: false }, 400); assert.equal(writes.length, before); evidence.strictInput = true;
    });
    await step('actual label candidate and form file changes invalidate confirmations until fresh explicit preview', async () => {
      const v = await input(b), s = await confirmed(b, v), labels = await f.send('/labels'); await f.send('/labels/' + labels[0].id, 'PATCH', { description: 'Explicit fixture label change' }); await call(b, route + '/submit', 'POST', s, 409); await call(b, route + '/submit', 'POST', await confirmed(b, v), 201);
      const oldForm = await input(b, 'form'), file = await f.send('/contents/' + f.formFileName + '?ref=main'); await f.send('/contents/' + f.formFileName, 'PUT', { branch: 'main', sha: file.sha, message: 'Explicit fixture form edit', content: Buffer.from(f.formSource.replace('Synthetic form', 'Changed synthetic form')).toString('base64') }); expectedRefs = await refs(); await call(b, route + '/preview', 'POST', oldForm, 409); await call(b, route + '/preview', 'POST', await input(b, 'form')); evidence.actualCandidateAndTemplateChanges = true;
    });
    await step('actual archive unit disable and write downgrade block metadata without bypassing legacy readable templates', async () => {
      let v = await input(b); await f.send('', 'PATCH', { archived: true }); await call(b, route + '/preview', 'POST', v, 409); await call(b, repo + '/issue-markdown-templates'); await f.send('', 'PATCH', { archived: false }); v = await input(b); await f.send('', 'PATCH', { has_issues: false }); await call(b, route + '/preview', 'POST', v, 422); await f.send('', 'PATCH', { has_issues: true }); await service.setMember(owner, f.repo, member.user.login, 'read'); await call(b, route + '/preview', 'POST', v, 403); await service.setMember(owner, f.repo, member.user.login, 'write'); evidence.actualLifecycle = true;
    });
    await step('real native201 then fixture revocation returns uncertain503 and preserves one applied metadata Issue without retry or compensation', async () => {
      const s = await confirmed(b, await input(b)), before = writes.length; revokeAfterCreate = true; const r = await call(b, route + '/submit', 'POST', s, 503); assert.equal(r.error.code, 'ISSUE_TEMPLATE_METADATA_UNCERTAIN'); assert.equal(writes.length, before + 1); assert.ok(uncertainIssue); const raw = await f.send('/issues/' + uncertainIssue); assert.equal(raw.labels.length, 2); assert.deepEqual(raw.assignees.map((u: any) => u.login), [owner.user.login]); assert.equal(raw.ref, 'refs/heads/main'); await service.setMember(owner, f.repo, member.user.login, 'write'); evidence.realRevocationAfter201 = true; evidence.persistedUncertainIssue = { id: raw.id, number: raw.number };
    });
    await step('actual private revocation logout and independent actor remain enforced with no hidden metadata patch writes', async () => {
      const v = await input(b); await service.setMember(owner, f.repo, member.user.login, null); await call(b, route + '/preview', 'POST', v, 404); await call(a, route + '/preview', 'POST', await input(a)); await service.setMember(owner, f.repo, member.user.login, 'write'); await b.page.request.post(origin + '/auth/logout', { headers: b.headers }); await call(b, repo + '/issue-markdown-templates', 'GET', undefined, 401); const anonymous = await (await b.page.request.get(api + '/me')).json(); await call({ ...b, headers: { ...b.headers, 'X-CSRF-Token': anonymous.csrfToken } }, route + '/preview', 'POST', v, 401); assert.deepEqual(errors, []); evidence.actualRevocationAndLogout = true;
    });
    assert.deepEqual(minimal(await f.send('/issues/' + f.preserved.number)), preserved); assert.deepEqual(await refs(), expectedRefs); assert.equal(writes.length, 5); assert.equal(writes.filter(w => w.keys.length === 5).length, 4); evidence.preservedIssueAndRefs = true; completed = true;
  } finally {
    await browser.close(); await app.close();
    if (completed) { const db = new DatabaseSync(dbPath, { readOnly: true }); try { const rows = db.prepare("SELECT event,detail FROM security_audit WHERE event='issue_template_metadata.submitted' ORDER BY id").all(); assert.equal(rows.length, 3); for (const r of rows) assert.match(String(r.detail), /^\d+:\d+:non-atomic$/); evidence.metadataIdOnlyAudit = rows; } finally { db.close(); } }
    writeFileSync(path.join(work, 'template-metadata-portal.json'), JSON.stringify({ completed, phase, checks, evidence, errors, productNativeWrites: writes, realOAuth: true, exactScopes: OAUTH_SCOPES, mockedResponses: false, seededBusinessRows: false, newUi: false, productionEnabled: false }, null, 2));
  }
  return `Template metadata real OAuth: ${checks.length} groups`;
}
