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

export async function verifyTemplateMetadataPortal(adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, member: Identity, passwords: Map<string, string>, work: string, crlf = false, advanced = false) {
  const f = await prepareTemplateMetadataFixture(adapter, service, owner, member), origin = adapter.config.portalOrigin, api = origin + '/api/portal/v1', repo = '/repos/' + f.repo.id, route = repo + '/issue-template-metadata', dbPath = path.join(work, 'template-metadata-security.sqlite');
  const crlfSource = f.source.replace('about: Fictional Markdown report', 'about: |-\n  First line\n  Second line').replaceAll('\r\n', '\n').replaceAll('\n', '\r\n');
  const replaceMarkdown = async (source: string) => { const file = await f.send('/contents/' + f.fileName + '?ref=main'); await f.send('/contents/' + f.fileName, 'PUT', { branch: 'main', sha: file.sha, message: 'Synthetic CRLF semantic acceptance', content: Buffer.from(source).toString('base64') }); };
  if (crlf) await replaceMarkdown(crlfSource);
  const checks: string[] = [], errors: string[] = [], writes: any[] = [], sourceReads: string[] = [], projectionReads: string[] = [], evidence: Record<string, any> = {}; let completed = false, phase = 'startup', revokeAfterCreate = false, uncertainIssue = 0, sourceHook: undefined | (() => Promise<void>);
  const { data: oauth } = await adapter.request<any>('/api/v1/user/applications/oauth2', owner, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Template metadata acceptance', confidential_client: true, redirect_uris: [origin + '/auth/callback'] }) });
  const open = () => createApp({ env: { MODE: 'gitea', NODE_ENV: 'test', PORTAL_ORIGIN: origin, GITEA_URL: adapter.config.giteaUrl, GITEA_CLIENT_ID: oauth.client_id, GITEA_CLIENT_SECRET: oauth.client_secret, WEB_ISSUE_TEMPLATES_ENABLED: 'true', WEB_ISSUE_FORMS_ENABLED: 'true', WEB_ISSUE_FORM_SUBMIT_ENABLED: 'true', WEB_ISSUE_MARKDOWN_APPLY_ENABLED: 'true', WEB_ISSUE_TEMPLATE_METADATA_ENABLED: 'true', WEB_ISSUE_TEMPLATE_SOURCES_ENABLED: String(advanced), WEB_ISSUE_TEMPLATE_PROJECTION_ENABLED: String(advanced), SECURITY_DB_PATH: dbPath, CAMPUS_DB_PATH: path.join(work, 'campus.sqlite'), AGENT_ENABLED: 'false' }, fetch: async (url, init) => {
    const p = new URL(String(url)).pathname, m = init?.method || 'GET', r = await fetch(url, init);
    if (m === 'GET' && p === f.root + '/contents/' + f.fileName) { sourceReads.push(p); if (sourceHook) { const run = sourceHook; sourceHook = undefined; await run(); } }
    if (advanced && m === 'POST' && p === f.root + '/issue_templates/projection') { assert.equal(r.status, 200); projectionReads.push(p); return r; }
    if (p.startsWith('/api/') && !['GET', 'HEAD'].includes(m)) {
      assert.equal(m, 'POST'); assert.equal(p, f.root + '/issues'); const body = JSON.parse(String(init!.body)); writes.push({ method: m, path: p, keys: Object.keys(body).sort(), status: r.status });
      if (revokeAfterCreate && r.status === 201) { revokeAfterCreate = false; uncertainIssue = (await r.clone().json()).number; await service.setMember(owner, f.repo, member.user.login, null); }
    }
    return r;
  } });
  let app = await open(); const browser = await chromium.launch({ channel: process.platform === 'win32' ? 'msedge' : undefined, headless: true });
  const login = async (actor: Identity) => {
    const context = await browser.newContext(), page = await context.newPage(); page.setDefaultTimeout(20000); page.on('pageerror', e => errors.push(e.message));
    const r = await page.request.get(origin + '/auth/login', { maxRedirects: 0 }), target = new URL(r.headers().location); assert.equal(r.status(), 302); assert.deepEqual(target.searchParams.get('scope')!.split(' '), [...OAUTH_SCOPES]);
    const callback = page.waitForResponse(r => r.url().startsWith(origin + '/auth/callback?')); await page.goto(target.href); await page.getByRole('textbox', { name: /用户名或邮箱|Username or Email/ }).fill(actor.user.login); await page.getByLabel(/^(密码|Password)$/).fill(passwords.get(actor.user.login)!); await page.getByRole('button', { name: /^(登录|Sign In)$/ }).click();
    const consent = page.getByRole('button', { name: /授权|Authorize/ }); if (await Promise.race([callback.then(() => 'callback'), consent.waitFor({ state: 'visible' }).then(() => 'consent')]) === 'consent') await consent.click(); assert.equal((await callback).status(), 302); await page.waitForURL(origin + '/'); const me = await (await page.request.get(api + '/me')).json(); assert.equal(me.user.id, actor.user.id); return { page, headers: { Origin: origin, 'X-CSRF-Token': me.csrfToken } };
  };
  type Session = Awaited<ReturnType<typeof login>>;
  const call = async (s: Session, p: string, method = 'GET', body?: any, status = 200) => { const r = await s.page.request.fetch(api + p, { method, timeout: 120000, headers: s.headers, ...(body === undefined ? {} : { data: body }) }); assert.equal(r.status(), status, (await r.text()).slice(0, 200)); assert.equal(r.headers()['cache-control'], 'no-store, private'); return r.json(); };
  const input = async (s: Session, format: 'form' | 'markdown' = 'markdown') => { const c = await call(s, repo + (format === 'form' ? '/issue-forms' : '/issue-markdown-templates')); return { format, fileName: format === 'form' ? f.formFileName : f.fileName, templateRevision: c.revision, title: ' Metadata 测试 ', ...(format === 'form' ? { answers: { summary: 'Explicit form answer' } } : { body: 'Explicit **Markdown**\r\n' }) }; };
  const confirmed = async (s: Session, v: any) => { const p = await call(s, route + '/preview', 'POST', v); return { ...v, expectedRevision: p.revision, confirm: true, nonAtomic: true }; };
  const refs = async () => (await f.send('/git/refs')).map((r: any) => [r.ref, r.object.sha]), minimal = (r: any) => ({ id: r.id, number: r.number, title: r.title, body: r.body, labels: r.labels, assignees: r.assignees, ref: r.ref }), preserved = minimal(f.preserved);
  let expectedRefs = await refs();
  const step = async (name: string, run: () => Promise<void>) => { phase = name; await run(); checks.push(name); console.log('PASS Template metadata OAuth: ' + name); };
  try {
    await app.listen({ host: '127.0.0.1', port: Number(new URL(origin).port) }); const a = await login(owner), b = await login(member);
    if (crlf) await step('complete CRLF scalar and sequence frontmatter projects actual source semantics while body bytes and native fallback remain unchanged', async () => {
      for (const source of [crlfSource, crlfSource.replace('labels: bug, triage', 'labels: [bug, triage]').replace('assignees: ' + owner.user.login, 'assignees: [' + owner.user.login + ']')]) {
        await replaceMarkdown(source); const native = (await f.send('/issue_templates')).find((r: any) => r.file_name === f.fileName); assert.equal(native.content, source); assert.equal(native.labels, null); assert.equal(native.assignees, null);
        const before = sourceReads.length, catalog = await call(b, repo + '/issue-markdown-templates'), template = catalog.templates.find((r: any) => r.fileName === f.fileName); assert.equal(sourceReads.length, before + 2); assert.equal(template.name, 'Bug report'); assert.equal(template.about, 'First line\nSecond line'); assert.equal(template.title, '[Bug] '); assert.deepEqual(template.labels, ['bug', 'triage']); assert.equal(template.ref, 'refs/heads/main'); assert.equal(template.content, f.template.content);
        const stored = await f.send('/contents/' + f.fileName + '?ref=main'); assert.equal(Buffer.from(stored.content, 'base64').toString(), source); assert.equal(writes.length, 0);
      }
      await replaceMarkdown('---\nname: Outer report\nabout: Outer description\nlabels: bug\n---\n' + crlfSource);
      const outer = (await call(b, repo + '/issue-markdown-templates')).templates.find((r: any) => r.fileName === f.fileName); assert.equal(outer.name, 'Outer report'); assert.equal(outer.content, crlfSource); assert.deepEqual(outer.labels, ['bug']);
      await replaceMarkdown(crlfSource); expectedRefs = await refs(); evidence.realCrlfFrontmatter = true; evidence.bothCrlfHintForms = true; evidence.sourceUnchangedByProduct = true; evidence.realLfBodyExampleNotReparsed = true;
    });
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
    if (advanced) {
      const selected: any[] = [];
      for (const [name, exclusive] of [['type/bug', true], ['type/triage', false], ['kind/sub/ready', true], ['kind/triage', true], ['type::p1', true], ['literal/both', false]] as const) selected.push(await f.send('/labels', 'POST', { name, exclusive, color: 'abcdef', description: '', is_archived: false }));
      const conflicting = await f.send('/labels', 'POST', { name: 'type/other', exclusive: true, color: 'abcdef', is_archived: false });
      const archived = await f.send('/labels', 'POST', { name: 'archived/template', exclusive: false, color: 'abcdef', is_archived: true });
      const setLabels = async (format: 'markdown' | 'form', names: string[]) => {
        const name = format === 'markdown' ? f.fileName : f.formFileName, current = await f.send('/contents/' + name + '?ref=main');
        const source = format === 'markdown' ? (crlf ? crlfSource : f.source).replace(/labels: bug, triage/, 'labels: ' + JSON.stringify(names)) : JSON.stringify({ ...JSON.parse(f.formSource), labels: names });
        await f.send('/contents/' + name, 'PUT', { branch: 'main', sha: current.sha, message: 'Synthetic explicit advanced template labels', content: Buffer.from(source).toString('base64') }); expectedRefs = await refs();
      };
      await step('both projected template formats explicitly create full scoped exclusive and literal-colon sets without silent label loss', async () => {
        for (const format of ['markdown', 'form'] as const) {
          await setLabels(format, selected.map(l => l.name)); const v = await input(b, format), p = await call(b, route + '/preview', 'POST', v), n = writes.length;
          assert.deepEqual(p.metadata.labels.map((l: any) => l.id).sort(), selected.map(l => l.id).sort()); assert.equal(writes.length, n);
          const r = await call(b, route + '/submit', 'POST', { ...v, expectedRevision: p.revision, confirm: true, nonAtomic: true }, 201), stored = await f.send('/issues/' + r.issue.number);
          assert.equal(writes.length, n + 1); assert.deepEqual(stored.labels.map((l: any) => l.id).sort(), selected.map(l => l.id).sort()); assert.deepEqual(stored.assignees.map((u: any) => u.login), [owner.user.login]); assert.equal(stored.ref, 'refs/heads/main'); assert.deepEqual(await refs(), expectedRefs);
        }
        evidence.advancedBothFormatsApplied = true;
      });
      await step('actual selected scope conflict or archived definition is rejected before Issue creation for both formats', async () => {
        const n = writes.length;
        for (const format of ['markdown', 'form'] as const) for (const names of [[selected[0].name, conflicting.name], [conflicting.name, selected[0].name], [archived.name]]) {
          await setLabels(format, names); const v = await input(b, format), r = await call(b, route + '/preview', 'POST', v, 422); assert.equal(r.error.code, 'UNSUPPORTED_TEMPLATE_METADATA');
        }
        assert.equal(writes.length, n); evidence.conflictingOrArchivedNotDropped = true;
      });
      await step('actual exclusive flag change invalidates a confirmed projected template without metadata repair writes', async () => {
        await setLabels('markdown', selected.map(l => l.name)); const v = await input(b), s = await confirmed(b, v), n = writes.length;
        await f.send('/labels/' + selected[2].id, 'PATCH', { exclusive: false, is_archived: false }); await call(b, route + '/submit', 'POST', s, 409); assert.equal(writes.length, n);
        await f.send('/labels/' + selected[2].id, 'PATCH', { exclusive: true, is_archived: false }); evidence.actualExclusiveChangeBound = true;
      });
      await setLabels('markdown', ['bug', 'triage']); await setLabels('form', ['bug', 'triage']); assert.ok(projectionReads.length); evidence.projectionReadPostsAreNotMutations = true;
    }
    if (crlf) await step('source proof rejects actual in-flight revocation and native header changes without returning partial hints', async () => {
      const before = writes.length; sourceHook = async () => { await service.setMember(owner, f.repo, member.user.login, null); }; const revoked = await call(b, repo + '/issue-markdown-templates', 'GET', undefined, 404); assert.deepEqual(Object.keys(revoked), ['error']); assert.equal(sourceHook, undefined);
      await service.setMember(owner, f.repo, member.user.login, 'write'); sourceHook = async () => { await replaceMarkdown(crlfSource.replace('First line', 'Changed during source proof')); }; const changed = await call(b, repo + '/issue-markdown-templates', 'GET', undefined, 409); assert.deepEqual(Object.keys(changed), ['error']); assert.equal(sourceHook, undefined);
      await replaceMarkdown(crlfSource); expectedRefs = await refs(); assert.equal(writes.length, before); evidence.actualSourceReadRevocation = true; evidence.actualSourceReadChange = true;
    });
    if (crlf) await step('real CRLF header-only edit invalidates old confirmation and current writer CSRF Origin HEAD guards remain active', async () => {
      const v = await input(b), confirmedInput = await confirmed(b, v), before = writes.length;
      await replaceMarkdown(crlfSource.replace('First line', 'Changed line')); expectedRefs = await refs(); await call(b, route + '/submit', 'POST', confirmedInput, 409); await call(b, route + '/preview', 'POST', v, 409);
      const fresh = await input(b); await call(b, route + '/preview', 'POST', fresh);
      for (const headers of [{ ...b.headers, 'X-CSRF-Token': 'bad' }, { ...b.headers, Origin: 'http://evil.invalid' }]) assert.equal((await b.page.request.post(api + route + '/preview', { headers, data: fresh })).status(), 403);
      const head = await b.page.request.head(api + repo + '/issue-markdown-templates', { headers: b.headers }); assert.equal(head.status(), 200); assert.equal(await head.text(), ''); assert.equal(writes.length, before);
      await replaceMarkdown(crlfSource); expectedRefs = await refs(); evidence.actualCrlfHeaderRevision = true; evidence.realCrlfHttpGuards = true;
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
    if (crlf) await step('restart rederives current CRLF body and resolved hints from unchanged native source without persisted parse cache', async () => {
      await app.close(); app = await open(); await app.listen({ host: '127.0.0.1', port: Number(new URL(origin).port) }); const fresh = await login(owner), v = await input(fresh), p = await call(fresh, route + '/preview', 'POST', v);
      assert.deepEqual(p.metadata.assignees, [{ id: owner.user.id, login: owner.user.login }]); assert.equal(p.metadata.labels.length, 2); assert.equal(p.metadata.ref.name, 'refs/heads/main'); assert.equal((await call(fresh, repo + '/issue-markdown-templates')).templates.find((r: any) => r.fileName === f.fileName).content, f.template.content);
      assert.equal(Buffer.from((await f.send('/contents/' + f.fileName + '?ref=main')).content, 'base64').toString(), crlfSource); evidence.realCrlfRestart = true;
    });
    assert.deepEqual(minimal(await f.send('/issues/' + f.preserved.number)), preserved); assert.deepEqual(await refs(), expectedRefs); assert.equal(writes.length, advanced ? 7 : 5); assert.equal(writes.filter(w => w.keys.length === 5).length, advanced ? 6 : 4); evidence.preservedIssueAndRefs = true; completed = true;
  } finally {
    await browser.close(); await app.close();
    if (completed) { const db = new DatabaseSync(dbPath, { readOnly: true }); try { const rows = db.prepare("SELECT event,detail FROM security_audit WHERE event='issue_template_metadata.submitted' ORDER BY id").all(); assert.equal(rows.length, advanced ? 5 : 3); for (const r of rows) assert.match(String(r.detail), /^\d+:\d+:non-atomic$/); evidence.metadataIdOnlyAudit = rows; } finally { db.close(); } }
    writeFileSync(path.join(work, 'template-metadata-portal.json'), JSON.stringify({ completed, phase, checks, evidence, errors, productNativeWrites: writes, candidateSourceReads: sourceReads.length, projectionReadPosts: projectionReads.length, advanced, realOAuth: true, exactScopes: OAUTH_SCOPES, crlf, mockedResponses: false, seededBusinessRows: false, newUi: false, productionEnabled: false }, null, 2));
  }
  return `Template metadata real OAuth: ${checks.length} groups`;
}
