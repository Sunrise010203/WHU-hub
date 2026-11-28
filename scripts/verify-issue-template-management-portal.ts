import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { chromium } from '@playwright/test';
import { createApp } from '../server/app';
import { OAUTH_SCOPES, type GiteaAdapter } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';
import type { Identity } from '../server/domain';
import { templateDirectories } from '../server/issue-template-candidate';
import { withBareGit } from '../server/git-process';

export async function verifyIssueTemplateManagementPortal(adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, writer: Identity, reader: Identity, passwords: Map<string, string>, work: string, options: { projection?: boolean } = {}) {
  const repo = await service.create(owner, { name: 'template-management', description: '', visibility: 'private' }), root = `/api/v1/repos/${repo.owner}/${repo.name}`, origin = adapter.config.portalOrigin, api = origin + '/api/portal/v1', base = '/repos/' + repo.id, route = base + '/issue-template-management';
  await service.setMember(owner, repo, writer.user.login, 'write'); await service.setMember(owner, repo, reader.user.login, 'read');
  const native = async (suffix: string, method = 'GET', body?: unknown) => (await adapter.request<any>(root + suffix, owner, { method, ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) })).data;
  const head = async () => (await native('/branches/main')).commit.id;
  const readme = await native('/contents/README.md?ref=main'), issue = await native('/issues', 'POST', { title: 'Invariant Issue', body: 'Synthetic unchanged issue' });
  await native('/branches', 'POST', { new_branch_name: 'unrelated-topic', old_ref_name: await head() }); await native('/contents/topic.txt', 'POST', { branch: 'unrelated-topic', message: 'Synthetic unrelated head', content: Buffer.from('Synthetic topic\n').toString('base64') });
  const pull = await native('/pulls', 'POST', { base: 'main', head: 'unrelated-topic', title: 'Invariant PR', body: 'Synthetic unchanged PR' });
  const invariant = async () => { const i = await native('/issues/' + issue.number), p = await native('/pulls/' + pull.number); return { readme: (await native('/contents/README.md?ref=main')).sha, otherRefs: (await native('/git/refs')).filter((r: any) => r.ref !== 'refs/heads/main').map((r: any) => [r.ref, r.object.sha]), issue: [i.id, i.title, i.body, i.state], pull: [p.id, p.title, p.body, p.state, p.base.repo.id, p.base.ref, p.head.repo.id, p.head.ref, p.head.sha] }; };
  const original = await invariant(), checks: string[] = [], evidence: Record<string, any> = {}, requests: any[] = [], errors: string[] = []; let completed = false, phase = 'setup', catalogs = 0, mutateAt = 0, mutate: undefined | (() => Promise<void>), revokeAfterHead: string | undefined;
  const oauth = (await adapter.request<any>('/api/v1/user/applications/oauth2', owner, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Real template lifecycle', confidential_client: true, redirect_uris: [origin + '/auth/callback'] }) })).data;
  const app = await createApp({ env: { MODE: 'gitea', NODE_ENV: 'test', PORTAL_ORIGIN: origin, GITEA_URL: adapter.config.giteaUrl, GITEA_CLIENT_ID: oauth.client_id, GITEA_CLIENT_SECRET: oauth.client_secret, WEB_ISSUE_TEMPLATE_PROJECTION_ENABLED: String(options.projection === true), WEB_ISSUE_TEMPLATES_ENABLED: 'true', WEB_ISSUE_TEMPLATE_SOURCES_ENABLED: 'true', WEB_ISSUE_TEMPLATE_MANAGEMENT_ENABLED: 'true', WEB_ISSUE_TEMPLATE_CONFIG_ENABLED: 'true', WEB_ISSUE_FORMS_ENABLED: 'true', WEB_ISSUE_FORM_PRESENTATION_ENABLED: 'true', AGENT_ENABLED: 'false', SECURITY_DB_PATH: path.join(work, 'management-security.sqlite'), CAMPUS_DB_PATH: path.join(work, 'campus.sqlite') }, fetch: async (url, init) => {
    const target = new URL(String(url)), p = target.pathname, method = init?.method || 'GET'; assert.equal(target.origin, new URL(adapter.config.giteaUrl).origin);
    if (p.startsWith('/api/')) { if (method !== 'GET') { assert.equal(options.projection, true); assert.equal(method, 'POST'); assert.ok(['/issue_templates/projection', '/issue_templates/parse'].some(s => p === root + s), 'Only read-only native projection POSTs are allowed'); } requests.push({ path: p, method, query: target.search }); }
    const r = await fetch(url, init);
    if (p === root + '/issue_templates' && ++catalogs === mutateAt && mutate) { const fn = mutate; mutate = undefined; await fn(); }
    if (p === root + '/branches/main' && revokeAfterHead && r.status === 200 && (await r.clone().json()).commit.id !== revokeAfterHead) { revokeAfterHead = undefined; await service.setMember(owner, repo, writer.user.login, null); }
    return r;
  } }), browser = await chromium.launch({ channel: process.platform === 'win32' ? 'msedge' : undefined, headless: true });
  const login = async (actor: Identity) => {
    const context = await browser.newContext(), page = await context.newPage(); page.setDefaultTimeout(20000); page.on('pageerror', e => errors.push(e.message));
    const r = await page.request.get(origin + '/auth/login', { maxRedirects: 0 }), target = new URL(r.headers().location); assert.deepEqual(target.searchParams.get('scope')!.split(' '), [...OAUTH_SCOPES]); const callback = page.waitForResponse(r => r.url().startsWith(origin + '/auth/callback?'));
    await page.goto(target.href); await page.getByRole('textbox', { name: /用户名或邮箱|Username or Email/ }).fill(actor.user.login); await page.getByLabel(/^(密码|Password)$/).fill(passwords.get(actor.user.login)!); await page.getByRole('button', { name: /^(登录|Sign In)$/ }).click(); const consent = page.getByRole('button', { name: /授权|Authorize/ }); if (await Promise.race([callback.then(() => 'callback'), consent.waitFor({ state: 'visible' }).then(() => 'consent')]) === 'consent') await consent.click(); assert.equal((await callback).status(), 302); await page.waitForURL(origin + '/');
    const me = await (await page.request.get(api + '/me')).json(); assert.equal(me.user.id, actor.user.id); return { page, headers: { Origin: origin, 'X-CSRF-Token': me.csrfToken } };
  };
  type Session = Awaited<ReturnType<typeof login>>;
  const get = async (s: Session, suffix = '/issue-template-sources', status = 200) => { const r = await s.page.request.get(api + base + suffix); assert.equal(r.status(), status, await r.text()); return r.json(); };
  const post = async (s: Session, action: string, body: unknown, status = 200) => { const r = await s.page.request.post(api + route + '/' + action, { headers: s.headers, data: body, timeout: 90000 }); assert.equal(r.status(), status, (await r.text()).slice(0, 500)); assert.equal(r.headers()['cache-control'], 'no-store, private'); return r.json(); };
  const preview = async (s: Session, change: any, proof?: any) => post(s, 'preview', { baseRevision: (proof ?? await get(s)).revision, change });
  const payload = (p: any) => ({ baseRevision: p.baseRevision, change: p.change, expectedRevision: p.revision, confirm: true, nonAtomic: true });
  const accepted: any[] = [];
  const apply = async (s: Session, change: any) => { const p = await preview(s, change), before = await head(), r = await post(s, 'submit', payload(p)); assert.equal(r.baseSha, before); const commit = await native('/git/commits/' + r.commitSha + '?stat=false&verification=false&files=false'); assert.deepEqual(commit.parents.map((p: any) => p.sha), [before]); assert.equal(commit.commit.author.name, writer.user.login); assert.equal(await head(), r.commitSha); assert.deepEqual(await invariant(), original); accepted.push({ operation: change.operation, path: change.path, baseSha: before, commitSha: r.commitSha }); return { p, r }; };
  const step = async (name: string, run: () => Promise<void>) => { phase = name; await run(); checks.push(name); console.log('PASS template management OAuth: ' + name); };
  const mdPath = '.gitea/ISSUE_TEMPLATE/bug.md', formPath = '.github/ISSUE_TEMPLATE/form.yaml', configA = '.gitea/ISSUE_TEMPLATE/config.yaml', configB = '.github/ISSUE_TEMPLATE/config.yml';
  const md = '---\nname: Synthetic bug\nabout: Report a reproducible bug\ntitle: "[Bug] "\nref: main\n---\n## Description\nSynthetic authored body.\n';
  const form = JSON.stringify({ name: 'Synthetic form', description: 'All supported field types', body: [{ type: 'markdown', id: 'intro', attributes: { value: 'Synthetic instructions' } }, { type: 'input', id: 'title', attributes: { label: 'Summary' }, validations: { required: true } }, { type: 'textarea', id: 'code', attributes: { label: 'Code', render: 'typescript', value: 'let x = 1;' } }, { type: 'dropdown', id: 'version', attributes: { label: 'Version', options: ['one', 'two'], default: 1 } }, { type: 'checkboxes', id: 'agree', attributes: { label: 'Checks', options: [{ label: 'Confirmed', required: true }] } }] });
  const config = (blank: boolean, suffix: string) => JSON.stringify({ blank_issues_enabled: blank, contact_links: [{ name: 'Support ' + suffix, url: 'https://example.invalid/' + suffix, about: 'Synthetic support contact' }] });
  try {
    await app.listen({ host: '127.0.0.1', port: Number(new URL(origin).port) }); const a = await login(owner), w = await login(writer), r = await login(reader);
    await step('current write member previews without mutation; read member cannot preview or submit and cross-actor source revision is rejected', async () => {
      const before = await head(), proof = await get(w), change = { operation: 'create', path: mdPath, source: md }, p = await preview(w, change, proof); assert.equal(await head(), before);
      await post(r, 'preview', { baseRevision: (await get(r)).revision, change }, 403); await post(r, 'submit', payload(p), 403); await post(a, 'preview', { baseRevision: proof.revision, change }, 409); evidence.previewNoMutation = true;
    });
    await step('nonadmin writer creates edits CRLF and deletes Markdown and all-five-type form via native default-ref child commits', async () => {
      await apply(w, { operation: 'create', path: mdPath, source: md }); await apply(w, { operation: 'update', path: mdPath, source: md.replace('Synthetic bug', 'Edited bug').replaceAll('\n', '\r\n') });
      assert.equal((await get(w, '/issue-templates')).templates[0].name, 'Edited bug');
      await apply(w, { operation: 'create', path: formPath, source: form }); const forms = await get(w, '/issue-forms'); assert.equal(forms.forms[0].fields.length, 5);
      await apply(w, { operation: 'update', path: formPath, source: form.replace('Synthetic form', 'Edited form') }); await apply(w, { operation: 'delete', path: formPath }); await apply(w, { operation: 'delete', path: mdPath }); assert.equal((await get(w)).files.length, 0);
    });
    await step('config create edit shadowed edit delete fallback and default restoration match native effective config', async () => {
      await apply(w, { operation: 'create', path: configB, source: config(false, 'fallback') }); await apply(w, { operation: 'create', path: configA, source: config(true, 'first') });
      const shadowed = await apply(w, { operation: 'update', path: configB, source: config(false, 'edited-fallback') }); assert.equal(shadowed.p.result.editedSourceSelected, false); assert.equal((await get(w, '/issue-template-config')).blankIssuesEnabled, true);
      await apply(w, { operation: 'update', path: configA, source: config(false, 'edited-first') }); const fallback = await apply(w, { operation: 'delete', path: configA }); assert.equal(fallback.p.result.selectedPath, configB); assert.equal((await get(w, '/issue-template-config')).contactLinks[0].name, 'Support edited-fallback'); await apply(w, { operation: 'delete', path: configB }); assert.equal((await get(w, '/issue-template-config')).blankIssuesEnabled, true);
    });
    await step('native description aliases generated field IDs and omitted config defaults survive exact-source Git publication', async () => {
      const markdown = '---\nname: Alias markdown\nabout: ""\ndescription: Markdown fallback\n---\nAuthored alias body\n';
      const defaults = JSON.stringify({ name: 'Native defaults', about: 'Preferred form about', description: 'Unused fallback', body: [{ type: 'markdown', attributes: { value: 'Instructions' } }, { type: 'input', id: '', attributes: { label: 'Summary' } }] });
      await apply(w, { operation: 'create', path: mdPath, source: markdown }); await apply(w, { operation: 'create', path: formPath, source: defaults });
      const proof = await get(w), catalog = await native('/issue_templates');
      assert.equal(proof.files.find((f: any) => f.path === mdPath).source, markdown); assert.equal(proof.files.find((f: any) => f.path === formPath).source, defaults);
      assert.equal(catalog.find((f: any) => f.file_name === mdPath).about, 'Markdown fallback');
      const form = catalog.find((f: any) => f.file_name === formPath); assert.equal(form.about, 'Preferred form about'); assert.deepEqual(form.body.map((f: any) => f.id), ['0', '1']);
      assert.deepEqual((await get(w, '/issue-forms')).forms[0].fields.map((f: any) => f.id), ['0', '1']);
      await apply(w, { operation: 'delete', path: mdPath }); await apply(w, { operation: 'delete', path: formPath });
      for (const [source, blankIssuesEnabled] of [['{}', true], ['blank_issues_enabled: false\n', false], ['contact_links: []\n', true]] as const) {
        await apply(w, { operation: source === '{}' ? 'create' : 'update', path: configA, source });
        const config = await get(w, '/issue-template-config'); assert.equal(config.blankIssuesEnabled, blankIssuesEnabled); assert.deepEqual(config.contactLinks, []);
      }
      await apply(w, { operation: 'delete', path: configA }); assert.equal((await get(w)).files.length, 0); evidence.nativeDefaultsAndAliases = true;
    });
    await step('all eight case-sensitive source directories coexist under Git publication without overwriting sibling paths', async () => {
      for (const dir of templateDirectories) await apply(w, { operation: 'create', path: dir + '/portable.md', source: md });
      assert.equal((await get(w)).files.length, 8); assert.equal((await get(w, '/issue-templates')).templates.length, 8);
      for (const dir of [...templateDirectories].reverse()) await apply(w, { operation: 'delete', path: dir + '/portable.md' });
      assert.equal((await get(w)).files.length, 0); evidence.eightCaseSensitiveDirectories = true;
    });
    await step('existing executable-mode template update preserves mode and exact unrelated tree state', async () => {
      await apply(w, { operation: 'create', path: mdPath, source: md }); const before = await head(), remote = `${adapter.config.giteaUrl}/${repo.owner}/${repo.name}.git`;
      // Fixture-only mode seed, separate from product writes. No owner credential enters the portal worker.
      await withBareGit({ origin: adapter.config.giteaUrl, token: owner.accessToken! }, async git => {
        const run = async (args: string[], bytes?: Buffer) => { const r = await git.run(args, bytes); assert.equal(r.code, 0); return r.out.toString().trim(); };
        await run(['fetch', '--quiet', '--depth=1', '--filter=blob:none', remote, 'refs/heads/main']); await run(['read-tree', before]);
        const file = await native('/contents/' + mdPath + '?ref=main'); await run(['update-index', '-z', '--index-info'], Buffer.from(`100755 ${file.sha}\t${mdPath}\0`)); const tree = await run(['write-tree']), commit = await run(['-c', 'user.name=fixture', '-c', 'user.email=fixture@example.invalid', 'commit-tree', tree, '-p', before], Buffer.from('Synthetic executable-mode fixture\n')); await run(['push', '--quiet', '--no-thin', `--force-with-lease=refs/heads/main:${before}`, remote, `${commit}:refs/heads/main`]); evidence.fixtureModeSeed = { before, commit };
      });
      const updated = await apply(w, { operation: 'update', path: mdPath, source: md.replace('Synthetic bug', 'Executable-mode edit') }); const tree = await native('/git/trees/' + updated.r.commitSha + '?recursive=true'); assert.equal(tree.tree.find((e: any) => e.path === mdPath).mode, '100755'); await apply(w, { operation: 'delete', path: mdPath });
    });
    await step('native default-branch protection rejects confirmed write without moving ref; unsupported source fails before mutation', async () => {
      const p = await preview(w, { operation: 'create', path: mdPath, source: md }), before = await head(); await native('/branch_protections', 'POST', { rule_name: 'main', enable_push: false, enable_force_push: false, block_admin_merge_override: true }); await post(w, 'submit', payload(p), 409); assert.equal(await head(), before); await native('/branch_protections/main', 'DELETE');
      await post(w, 'preview', { baseRevision: (await get(w)).revision, change: { operation: 'create', path: mdPath, source: '---\nname: Bad\nabout: Bad\nunknown: ignored\n---\nBody\n' } }, 422);
    });
    await step('two different-target submissions on one old head have exactly one native child and one409; stale replay does not duplicate', async () => {
      const proof = await get(w), plans = await Promise.all(['race-a.md', 'race-b.md'].map(name => preview(w, { operation: 'create', path: '.gitea/ISSUE_TEMPLATE/' + name, source: md }, proof))), before = await head();
      const responses = await Promise.all(plans.map(p => w.page.request.post(api + route + '/submit', { headers: w.headers, data: payload(p), timeout: 90000 }))); const statuses = responses.map(r => r.status()); assert.deepEqual(statuses.sort(), [200, 409], JSON.stringify(await Promise.all(responses.map(r => r.text()))));
      const success = await responses.find(r => r.status() === 200)!.json(), commit = await native('/git/commits/' + success.commitSha + '?stat=false&verification=false&files=false'); assert.deepEqual(commit.parents.map((p: any) => p.sha), [before]); assert.equal(await head(), success.commitSha); await post(w, 'submit', payload(plans[0]), 409); evidence.concurrent = { statuses, before, winner: success.commitSha };
    });
    await step('actual final pre-push downgrade after native catalog200 prevents dispatch; archive and Issue disablement refuse preview', async () => {
      const p = await preview(w, { operation: 'create', path: mdPath, source: md }), before = await head(); catalogs = 0; mutateAt = 4; mutate = async () => { await service.setMember(owner, repo, writer.user.login, 'read'); }; await post(w, 'submit', payload(p), 403); assert.equal(mutate, undefined); assert.equal(await head(), before); await service.setMember(owner, repo, writer.user.login, 'write');
      await native('', 'PATCH', { archived: true }); await post(w, 'preview', { baseRevision: p.baseRevision, change: p.change }, 409); await native('', 'PATCH', { archived: false }); await native('', 'PATCH', { has_issues: false }); await post(w, 'preview', { baseRevision: p.baseRevision, change: p.change }, 422); await native('', 'PATCH', { has_issues: true }); evidence.actualPrePushDowngrade = true;
    });
    await step('actual successful Git push followed by actual revocation reports503 unknown; owner independently confirms one applied commit', async () => {
      const p = await preview(w, { operation: 'create', path: mdPath, source: md }), before = await head(); revokeAfterHead = before; const unknown = await post(w, 'submit', payload(p), 503); assert.equal(unknown.error.code, 'TEMPLATE_MANAGEMENT_UNCERTAIN'); assert.equal(revokeAfterHead, undefined); const after = await head(); assert.notEqual(after, before); const proof = await get(a); assert.equal(proof.files.find((f: any) => f.path === mdPath).source, md); const commit = await native('/git/commits/' + after + '?stat=false&verification=false&files=false'); assert.deepEqual(commit.parents.map((p: any) => p.sha), [before]); await get(w, '/issue-template-sources', 404); await service.setMember(owner, repo, writer.user.login, 'write'); evidence.actualPostPushRevocation = { before, appliedCommit: after };
    });
    await step('strict query CSRF logout and invariants; source writes retain Git history and do not become auto-PR or generic file writes', async () => {
      const proof = await get(w), p = await preview(w, { operation: 'delete', path: mdPath }, proof), before = await head(); assert.equal((await w.page.request.post(api + route + '/submit', { headers: { ...w.headers, 'X-CSRF-Token': 'wrong' }, data: payload(p) })).status(), 403); assert.equal((await w.page.request.post(api + route + '/preview?ref=main', { headers: w.headers, data: { baseRevision: proof.revision, change: p.change } })).status(), 400); await w.page.request.post(origin + '/auth/logout', { headers: w.headers }); await post(w, 'preview', { baseRevision: proof.revision, change: p.change }, 403); const anon = await (await w.page.request.get(api + '/me')).json(); await post({ ...w, headers: { ...w.headers, 'X-CSRF-Token': anon.csrfToken } }, 'preview', { baseRevision: proof.revision, change: p.change }, 401); assert.equal(await head(), before); assert.deepEqual(await invariant(), original); assert.equal(readme.sha, original.readme); assert.deepEqual(errors, []); evidence.historyStillReadable = (await native('/git/commits/' + accepted[0].commitSha)).sha === accepted[0].commitSha;
    });
    const db = new DatabaseSync(path.join(work, 'management-security.sqlite'), { readOnly: true });
    try {
      const rows = db.prepare("SELECT event,detail FROM security_audit WHERE event LIKE 'issue.template.manage.%' ORDER BY id").all();
      assert.equal(rows.filter(r => r.event === 'issue.template.manage.completed').length, accepted.length + 1);
      assert.equal(rows.filter(r => r.event === 'issue.template.manage.uncertain').length, 1);
      for (const row of rows) { const d = JSON.parse(String(row.detail)); assert.deepEqual(Object.keys(d).sort(), ['baseSha', 'changeDigest', 'commitSha']); assert.match(d.baseSha, /^[a-f0-9]{40}$/); assert.match(d.commitSha, /^[a-f0-9]{40}$/); assert.match(d.changeDigest, /^[a-f0-9]{64}$/); }
      evidence.idHashOnlyAudit = rows;
    } finally { db.close(); }
    completed = true;
  } finally { await browser.close(); await app.close(); writeFileSync(path.join(work, 'issue-template-management-portal.json'), JSON.stringify({ completed, phase, checks, evidence, accepted, nativeRestRequests: requests, productNativeRestWrites: [], realGitHttpWrites: true, nativeProjectionEnabled: options.projection === true, exactScopes: [...OAUTH_SCOPES], realOAuth: true, mockedResponses: false, seededBusinessRows: false, errors, newUi: false, productionEnabled: false }, null, 2)); }
  return `Issue template management real OAuth: ${checks.length} groups`;
}
