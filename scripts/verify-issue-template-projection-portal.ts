import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { chromium } from '@playwright/test';
import { createApp } from '../server/app';
import { OAUTH_SCOPES, type GiteaAdapter } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';
import type { Identity } from '../server/domain';

export async function verifyIssueTemplateProjectionPortal(adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, writer: Identity, reader: Identity, passwords: Map<string, string>, work: string, options: { fallbackOnly?: boolean } = {}) {
  const repo = await service.create(owner, { name: 'template-projection-consumers', description: '', visibility: 'private' });
  await service.setMember(owner, repo, writer.user.login, 'write'); await service.setMember(owner, repo, reader.user.login, 'read');
  const root = `/api/v1/repos/${repo.owner}/${repo.name}`, origin = adapter.config.portalOrigin, api = origin + '/api/portal/v1/repos/' + repo.id;
  const native = async (suffix: string, method = 'GET', body?: unknown) => (await adapter.request<any>(root + suffix, owner, { method, ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) })).data;
  const head = async () => (await native('/branches/main')).commit.id;
  const edit = async (file: string, source: string | null) => {
    let old: any; try { old = await native('/contents/' + file + '?ref=main'); } catch (e: any) { if (e.status !== 404) throw e; }
    return native('/contents/' + file, source === null ? 'DELETE' : old ? 'PUT' : 'POST', { branch: 'main', message: 'Synthetic projection fixture', ...(old ? { sha: old.sha } : {}), ...(source === null ? {} : { content: Buffer.from(source).toString('base64') }) });
  };
  const readme = (await native('/contents/README.md?ref=main')).sha;
  await edit('ISSUE_TEMPLATE.md', 'Plain legacy body'); await edit('issue_template.md', 'Lowercase fallback');
  await edit('.gitea/ISSUE_TEMPLATE.md', '---\nname: Other legacy\nabout: Synthetic\n---\nOther body');
  await edit('.gitea/ISSUE_TEMPLATE/broken.yaml', 'name: ['); await edit('.gitea/ISSUE_TEMPLATE/notes.txt', 'Ignored source');
  await edit('.gitea/ISSUE_TEMPLATE/bug.md', '---\nname: Directory\nabout: Synthetic\n---\nDirectory body');
  const label = await native('/labels', 'POST', { name: 'projection-label', color: '123abc' });
  const oauth = (await adapter.request<any>('/api/v1/user/applications/oauth2', owner, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Projection consumer OAuth acceptance', confidential_client: true, redirect_uris: [origin + '/auth/callback'] }) })).data;
  const requests: any[] = [], gitWrites: any[] = [], checks: string[] = [], evidence: Record<string, any> = {}, errors: string[] = [];
  let completed = false, phase = 'setup', afterProjection: undefined | (() => Promise<void>), afterIssue = false, revokeAfterHead: string | undefined;
  const app = await createApp({ env: { MODE: 'gitea', NODE_ENV: 'test', PORTAL_ORIGIN: origin, GITEA_URL: adapter.config.giteaUrl, GITEA_CLIENT_ID: oauth.client_id, GITEA_CLIENT_SECRET: oauth.client_secret, WEB_ISSUE_TEMPLATES_ENABLED: 'true', WEB_ISSUE_TEMPLATE_SOURCES_ENABLED: 'true', WEB_ISSUE_TEMPLATE_PROJECTION_ENABLED: 'true', WEB_ISSUE_TEMPLATE_MANAGEMENT_ENABLED: 'true', WEB_ISSUE_TEMPLATE_CONFIG_ENABLED: 'true', WEB_ISSUE_FORMS_ENABLED: 'true', WEB_ISSUE_FORM_PRESENTATION_ENABLED: 'true', WEB_ISSUE_FORM_SUBMIT_ENABLED: 'true', WEB_ISSUE_MARKDOWN_APPLY_ENABLED: 'true', WEB_ISSUE_TEMPLATE_METADATA_ENABLED: 'true', AGENT_ENABLED: 'false', SECURITY_DB_PATH: path.join(work, 'projection-security.sqlite'), CAMPUS_DB_PATH: path.join(work, 'campus.sqlite') }, fetch: async (url, init) => {
    const target = new URL(String(url)), method = init?.method || 'GET'; assert.equal(target.origin, new URL(adapter.config.giteaUrl).origin);
    if (target.pathname.startsWith('/api/')) {
      if (!['GET', 'HEAD'].includes(method)) { assert.equal(method, 'POST'); assert.ok(['/issue_templates/projection', '/issue_templates/parse', '/issues'].some(s => target.pathname === root + s)); }
      requests.push({ path: target.pathname, method, ...(method === 'POST' ? { keys: Object.keys(JSON.parse(String(init!.body))).sort() } : {}) });
    }
    const response = await fetch(url, init);
    if (target.pathname === root + '/issue_templates/projection' && response.status === 200 && afterProjection) { const fn = afterProjection; afterProjection = undefined; await fn(); }
    if (target.pathname === root + '/issues' && method === 'POST' && response.status === 201 && afterIssue) { afterIssue = false; evidence.unknownIssueId = (await response.clone().json()).id; await service.setMember(owner, repo, reader.user.login, null); }
    if (target.pathname === root + '/branches/main' && revokeAfterHead && response.status === 200 && (await response.clone().json()).commit.id !== revokeAfterHead) { revokeAfterHead = undefined; await service.setMember(owner, repo, writer.user.login, null); }
    return response;
  } }), browser = await chromium.launch({ channel: process.platform === 'win32' ? 'msedge' : undefined, headless: true });
  const login = async (actor: Identity) => {
    const page = await (await browser.newContext()).newPage(); page.setDefaultTimeout(20000); page.on('pageerror', e => errors.push(e.message));
    const response = await page.request.get(origin + '/auth/login', { maxRedirects: 0 }), target = new URL(response.headers().location); assert.equal(response.status(), 302); assert.deepEqual(target.searchParams.get('scope')!.split(' '), [...OAUTH_SCOPES]);
    const callback = page.waitForResponse(r => r.url().startsWith(origin + '/auth/callback?')); await page.goto(target.href); await page.getByRole('textbox', { name: /用户名或邮箱|Username or Email/ }).fill(actor.user.login); await page.getByLabel(/^(密码|Password)$/).fill(passwords.get(actor.user.login)!); await page.getByRole('button', { name: /^(登录|Sign In)$/ }).click();
    const consent = page.getByRole('button', { name: /授权|Authorize/ }); if (await Promise.race([callback.then(() => 'callback'), consent.waitFor({ state: 'visible' }).then(() => 'consent')]) === 'consent') await consent.click(); assert.equal((await callback).status(), 302); await page.waitForURL(origin + '/');
    const me = await (await page.request.get(origin + '/api/portal/v1/me')).json(); assert.equal(me.user.id, actor.user.id); return { page, headers: { Origin: origin, 'X-CSRF-Token': me.csrfToken } };
  };
  type Session = Awaited<ReturnType<typeof login>>;
  const call = async (s: Session, suffix: string, body?: unknown, status = 200) => { const r = body === undefined ? await s.page.request.get(api + suffix, { timeout: 90000 }) : await s.page.request.post(api + suffix, { headers: s.headers, data: body, timeout: 90000 }); assert.equal(r.status(), status, (await r.text()).slice(0, 500)); assert.equal(r.headers()['cache-control'], 'no-store, private'); return r.json(); };
  const step = async (name: string, run: () => Promise<void>) => { phase = name; await run(); checks.push(name); console.log('PASS projection consumers OAuth: ' + name); };
  const preview = async (s: Session, change: any) => call(s, '/issue-template-management/preview', { baseRevision: (await call(s, '/issue-template-sources')).revision, change });
  const payload = (p: any) => ({ baseRevision: p.baseRevision, change: p.change, expectedRevision: p.revision, confirm: true, nonAtomic: true });
  const apply = async (s: Session, change: any) => { const p = await preview(s, change), before = await head(), result = await call(s, '/issue-template-management/submit', payload(p)); assert.equal(result.baseSha, before); assert.equal(await head(), result.commitSha); assert.deepEqual((await native('/git/commits/' + result.commitSha + '?stat=false&verification=false&files=false')).parents.map((p: any) => p.sha), [before]); assert.equal((await call(s, '/issue-template-sources')).files.find((f: any) => f.path === change.path)?.source, change.operation === 'delete' ? undefined : change.source); gitWrites.push({ change: { operation: change.operation, path: change.path }, before, commitSha: result.commitSha }); return { p, result }; };
  try {
    await app.listen({ host: '127.0.0.1', port: Number(new URL(origin).port) }); const w = await login(writer), r = await login(reader);
    await step('read member consumes full catalog diagnostics and explicit versus legacy selection matching native webpage', async () => {
      const c = await call(r, '/issue-templates'); assert.equal(c.templates.length, 4); assert.equal(c.selection.defaultFileName, 'ISSUE_TEMPLATE.md'); assert.equal(c.selection.diagnostics.length, 6); assert.equal(c.selection.diagnostics.find((d: any) => d.fileName.endsWith('broken.yaml')).status, 'invalid');
      assert.equal((await call(r, '/issue-template-selection?fileName=.gitea%2FISSUE_TEMPLATE%2Fbug.md')).selectedFileName, '.gitea/ISSUE_TEMPLATE/bug.md'); assert.equal((await call(r, '/issue-template-selection?fileName=missing.md')).selectedFileName, 'ISSUE_TEMPLATE.md');
      // The OAuth browser login already established the native UI cookie.
      await r.page.goto(adapter.config.giteaUrl + '/' + repo.owner + '/' + repo.name + '/issues/new?template=missing.md'); assert.equal(await r.page.locator('textarea[name="content"]').inputValue(), 'Plain legacy body'); evidence.nativeFallbackCompared = true;
    });
    if (options.fallbackOnly) {
      await step('legacy CRLF valid and malformed headers retain exact native fallback; structured management refuses semantic disagreement before Git', async () => {
        for (const source of ['---\r\nname: Native fallback\r\ndescription: Alias\r\n---\r\nBody', '---\r\n[broken header\r\n---\r\nBody']) {
          await edit('ISSUE_TEMPLATE.md', source); const before = await head(), c = await call(r, '/issue-markdown-templates'), row = c.templates.find((v: any) => v.fileName === 'ISSUE_TEMPLATE.md'); assert.equal(row.name, 'ISSUE_TEMPLATE.md'); assert.equal(row.content, source);
          await r.page.goto(adapter.config.giteaUrl + '/' + repo.owner + '/' + repo.name + '/issues/new'); assert.equal(await r.page.locator('textarea[name="content"]').inputValue(), source.replaceAll('\r\n', '\n'));
          const p = await call(r, '/issue-markdown-templates/preview', { fileName: row.fileName, expectedRevision: c.revision, title: 'Fallback', body: source }); assert.equal(p.body, source);
          await call(w, '/issue-template-management/preview', { baseRevision: (await call(w, '/issue-template-sources')).revision, change: { operation: 'create', path: '.github/ISSUE_TEMPLATE.md', source } }, 422); assert.equal(await head(), before);
        }
        assert.equal((await native('/issues?state=all&type=issues&limit=50')).length, 0); evidence.legacyCrlfExactNativeFallback = true;
      });
      completed = true; return `Native legacy CRLF real portal OAuth: ${checks.length} groups`;
    }
    await step('nonadmin writer manages legacy plain and structured Markdown and form with exact-source single-parent Git history', async () => {
      assert.equal((await adapter.repo(writer, repo.id)).permissions.admin, false);
      await apply(w, { operation: 'create', path: '.github/ISSUE_TEMPLATE.md', source: 'New plain body' });
      await apply(w, { operation: 'update', path: '.github/ISSUE_TEMPLATE.md', source: '---\nname: Authored legacy\ndescription: Native alias\n---\nAuthored body' });
      const form = JSON.stringify({ name: 'Legacy form', description: 'All metadata', labels: [label.name], assignees: [writer.user.login], ref: 'main', body: [{ type: 'input', attributes: { label: 'Pattern' }, validations: { required: true, regex: '[A-Z]{2}' } }, { type: 'dropdown', attributes: { label: 'Options', hide_label: true, options: ['One', 'Two'], multiple: true, list: true } }] });
      await apply(w, { operation: 'create', path: '.github/issue_template.yml', source: form }); assert.deepEqual((await call(r, '/issue-forms')).forms[0].fields.map((f: any) => f.id), ['0', '1']); evidence.formSource = form;
    });
    await step('legacy Markdown and rule form preview submission and explicit metadata share full source revision and exact body', async () => {
      for (const format of ['markdown', 'form']) {
        const fileName = format === 'markdown' ? 'ISSUE_TEMPLATE.md' : '.github/issue_template.yml', catalog = await call(r, format === 'markdown' ? '/issue-markdown-templates' : '/issue-forms'), route = format === 'markdown' ? '/issue-markdown-templates' : '/issue-forms';
        const answers = { '0': 'AB', '1': [1, 0] }, v = { fileName, expectedRevision: catalog.revision, title: 'Ordinary ' + format, ...(format === 'markdown' ? { body: 'Plain legacy body' } : { answers }) };
        const p = await call(r, route + '/preview', v); if (format === 'form') await call(r, route + '/submit', { ...v, answers: { ...answers, '0': 'invalid' }, confirm: true, nonAtomic: true }, 400);
        const ordinary = await call(r, route + '/submit', { ...v, confirm: true, nonAtomic: true }, 201), actual = await native('/issues/' + ordinary.issue.number); assert.equal(actual.body, p.body); assert.deepEqual(actual.labels, []); assert.equal(actual.assignees, null);
        const own = await call(w, format === 'markdown' ? '/issue-markdown-templates' : '/issue-forms'), m = { format, fileName, templateRevision: own.revision, title: 'Explicit ' + format, ...(format === 'markdown' ? { body: p.body } : { answers }) }, mp = await call(w, '/issue-template-metadata/preview', m); assert.equal(mp.body, p.body);
        const result = await call(w, '/issue-template-metadata/submit', { ...m, expectedRevision: mp.revision, confirm: true, nonAtomic: true }, 201), explicit = await native('/issues/' + result.issue.number); assert.equal(explicit.body, p.body);
        if (format === 'form') { assert.deepEqual(explicit.labels.map((l: any) => l.id), [label.id]); assert.deepEqual(explicit.assignees.map((a: any) => a.login), [writer.user.login]); assert.equal(explicit.ref, 'refs/heads/main'); }
      }
      const issuePosts = requests.filter(r => r.method === 'POST' && r.path === root + '/issues'); assert.equal(issuePosts.length, 4); assert.deepEqual(issuePosts[0].keys, ['body', 'title']); assert.deepEqual(issuePosts[2].keys, ['body', 'title']);
    });
    await step('shadowed invalid source changes invalidate preview and management lease; late source or default-ref change refuses read', async () => {
      const catalog = await call(r, '/issue-markdown-templates'), p = await preview(w, { operation: 'update', path: 'ISSUE_TEMPLATE.md', source: 'Must not publish' }); await edit('.gitea/ISSUE_TEMPLATE/broken.yaml', 'still: [');
      await call(r, '/issue-markdown-templates/submit', { fileName: 'ISSUE_TEMPLATE.md', expectedRevision: catalog.revision, title: 'Stale', body: 'Plain legacy body', confirm: true, nonAtomic: true }, 409); const before = await head(); await call(w, '/issue-template-management/submit', payload(p), 409); assert.equal(await head(), before);
      afterProjection = () => edit('issue_template.md', 'Concurrent lower fallback').then(() => {}); await call(r, '/issue-templates', undefined, 409);
      await native('/branches', 'POST', { new_branch_name: 'other', old_ref_name: await head() }); afterProjection = () => native('', 'PATCH', { default_branch: 'other' }).then(() => {}); await call(r, '/issue-templates', undefined, 409); await native('', 'PATCH', { default_branch: 'main' });
    });
    await step('actual read revocation denies before write; applied Issue followed by revocation is unknown and independently found once', async () => {
      const count = requests.filter(v => v.method === 'POST' && v.path === root + '/issues').length;
      afterProjection = () => service.setMember(owner, repo, reader.user.login, null).then(() => {}); const denied = await call(r, '/issue-templates', undefined, 404); assert.doesNotMatch(JSON.stringify(denied), /Plain legacy body/); await service.setMember(owner, repo, reader.user.login, 'read');
      const c = await call(r, '/issue-markdown-templates'); afterIssue = true; const unknown = await call(r, '/issue-markdown-templates/submit', { fileName: 'ISSUE_TEMPLATE.md', expectedRevision: c.revision, title: 'Unknown projection Issue', body: 'Unknown body', confirm: true, nonAtomic: true }, 503); assert.equal(unknown.error.code, 'ISSUE_MARKDOWN_SUBMIT_UNCERTAIN');
      const actual = (await native('/issues?state=all&type=issues&limit=50')).filter((i: any) => i.title === 'Unknown projection Issue'); assert.equal(actual.length, 1); assert.equal(actual[0].id, evidence.unknownIssueId); assert.equal(requests.filter(v => v.method === 'POST' && v.path === root + '/issues').length, count + 1); await service.setMember(owner, repo, reader.user.login, 'read');
    });
    await step('published legacy Git update followed by actual write revocation is unknown with one retained child and no compensation', async () => {
      const p = await preview(w, { operation: 'update', path: 'ISSUE_TEMPLATE.md', source: 'Applied unknown legacy body' }), before = await head(); revokeAfterHead = before;
      const unknown = await call(w, '/issue-template-management/submit', payload(p), 503); assert.equal(unknown.error.code, 'TEMPLATE_MANAGEMENT_UNCERTAIN'); const after = await head(); assert.notEqual(after, before); assert.deepEqual((await native('/git/commits/' + after + '?stat=false&verification=false&files=false')).parents.map((p: any) => p.sha), [before]); assert.equal(Buffer.from((await native('/contents/ISSUE_TEMPLATE.md?ref=main')).content, 'base64').toString(), 'Applied unknown legacy body'); await service.setMember(owner, repo, writer.user.login, 'write'); evidence.unknownGitCommit = after;
    });
    await step('deletion selects the actual next legacy source and leaves native Issues and unrelated README unchanged', async () => {
      const p = await apply(w, { operation: 'delete', path: 'ISSUE_TEMPLATE.md' }); assert.equal(p.p.selection.legacyDefaultFileName, 'issue_template.md'); assert.equal((await call(r, '/issue-template-selection')).selectedFileName, 'issue_template.md');
      await apply(w, { operation: 'delete', path: '.github/ISSUE_TEMPLATE.md' }); await apply(w, { operation: 'delete', path: '.github/issue_template.yml' });
      assert.equal((await call(r, '/issue-forms')).forms.length, 0); assert.equal((await native('/issues?state=all&type=issues&limit=50')).length, 5); assert.equal((await native('/contents/README.md?ref=main')).sha, readme); assert.deepEqual(errors, []);
    });
    completed = true;
  } finally { await browser.close(); await app.close(); writeFileSync(path.join(work, 'issue-template-projection-portal.json'), JSON.stringify({ completed, phase, checks, evidence, requests, gitWrites, errors, fallbackOnly: options.fallbackOnly === true, realOAuth: true, exactScopes: [...OAUTH_SCOPES], mockedResponses: false, fullR02_1: false, productionEnabled: false, newUi: false }, null, 2)); }
  return `Full template projection real portal OAuth: ${checks.length} groups`;
}
