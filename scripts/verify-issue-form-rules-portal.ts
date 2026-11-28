import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { chromium } from '@playwright/test';
import { createApp } from '../server/app';
import { OAUTH_SCOPES, type GiteaAdapter } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';
import type { Identity } from '../server/domain';

// Fresh synthetic repository only; native fixture mutations are not product requests.
export async function verifyIssueFormRulesPortal(adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, writer: Identity, reader: Identity, passwords: Map<string, string>, work: string) {
  const repo = await service.create(owner, { name: 'form-rules', description: '', visibility: 'private' }), root = `/api/v1/repos/${repo.owner}/${repo.name}`, origin = adapter.config.portalOrigin, api = origin + '/api/portal/v1/repos/' + repo.id;
  await service.setMember(owner, repo, writer.user.login, 'write'); await service.setMember(owner, repo, reader.user.login, 'read');
  const native = async (suffix: string, method = 'GET', body?: unknown) => (await adapter.request<any>(root + suffix, owner, { method, ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) })).data;
  const label = await native('/labels', 'POST', { name: 'rule-label', color: '#336699' }), readme = (await native('/contents/README.md?ref=main')).sha, head = async () => (await native('/branches/main')).commit.id;
  const checks: string[] = [], evidence: Record<string, any> = {}, writes: any[] = [], errors: string[] = [], gitWrites: any[] = []; let completed = false, phase = 'startup', revokeBeforeWrite = false, revokeAfterWrite = false;
  const oauth = (await adapter.request<any>('/api/v1/user/applications/oauth2', owner, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Full form rules acceptance', confidential_client: true, redirect_uris: [origin + '/auth/callback'] }) })).data;
  const app = await createApp({ env: { MODE: 'gitea', NODE_ENV: 'test', PORTAL_ORIGIN: origin, GITEA_URL: adapter.config.giteaUrl, GITEA_CLIENT_ID: oauth.client_id, GITEA_CLIENT_SECRET: oauth.client_secret, WEB_ISSUE_TEMPLATES_ENABLED: 'true', WEB_ISSUE_TEMPLATE_SOURCES_ENABLED: 'true', WEB_ISSUE_TEMPLATE_MANAGEMENT_ENABLED: 'true', WEB_ISSUE_FORMS_ENABLED: 'true', WEB_ISSUE_FORM_PRESENTATION_ENABLED: 'true', WEB_ISSUE_FORM_SUBMIT_ENABLED: 'true', WEB_ISSUE_TEMPLATE_METADATA_ENABLED: 'true', AGENT_ENABLED: 'false', SECURITY_DB_PATH: path.join(work, 'rules-security.sqlite'), CAMPUS_DB_PATH: path.join(work, 'campus.sqlite') }, fetch: async (url, init) => {
    const target = new URL(String(url)), method = init?.method || 'GET'; assert.equal(target.origin, new URL(adapter.config.giteaUrl).origin);
    if (target.pathname.startsWith('/api/') && !['GET', 'HEAD'].includes(method)) { assert.equal(method, 'POST'); assert.equal(target.pathname, root + '/issues'); writes.push({ method, path: target.pathname, keys: Object.keys(JSON.parse(String(init!.body))).sort() }); }
    const response = await fetch(url, init);
    if (revokeBeforeWrite && target.pathname === root + '/issue_templates' && response.status === 200) { revokeBeforeWrite = false; await service.setMember(owner, repo, reader.user.login, null); }
    if (revokeAfterWrite && method === 'POST' && target.pathname === root + '/issues' && response.status === 201) { revokeAfterWrite = false; evidence.appliedBeforeRevocation = { id: (await response.clone().json()).id }; await service.setMember(owner, repo, reader.user.login, null); }
    return response;
  } }), browser = await chromium.launch({ channel: process.platform === 'win32' ? 'msedge' : undefined, headless: true });
  const login = async (actor: Identity) => {
    const page = await (await browser.newContext()).newPage(); page.setDefaultTimeout(20000); page.on('pageerror', error => errors.push(error.message));
    const response = await page.request.get(origin + '/auth/login', { maxRedirects: 0 }), target = new URL(response.headers().location); assert.equal(response.status(), 302); assert.deepEqual(target.searchParams.get('scope')!.split(' '), [...OAUTH_SCOPES]);
    const callback = page.waitForResponse(response => response.url().startsWith(origin + '/auth/callback?')); await page.goto(target.href); await page.getByRole('textbox', { name: /用户名或邮箱|Username or Email/ }).fill(actor.user.login); await page.getByLabel(/^(密码|Password)$/).fill(passwords.get(actor.user.login)!); await page.getByRole('button', { name: /^(登录|Sign In)$/ }).click();
    const consent = page.getByRole('button', { name: /授权|Authorize/ }); if (await Promise.race([callback.then(() => 'callback'), consent.waitFor({ state: 'visible' }).then(() => 'consent')]) === 'consent') await consent.click(); assert.equal((await callback).status(), 302); await page.waitForURL(origin + '/');
    const me = await (await page.request.get(origin + '/api/portal/v1/me')).json(); assert.equal(me.user.id, actor.user.id); return { page, headers: { Origin: origin, 'X-CSRF-Token': me.csrfToken } };
  };
  type Session = Awaited<ReturnType<typeof login>>;
  const call = async (session: Session, suffix: string, body?: unknown, status = 200) => { const response = body === undefined ? await session.page.request.get(api + suffix, { timeout: 90000 }) : await session.page.request.post(api + suffix, { headers: session.headers, data: body, timeout: 90000 }); assert.equal(response.status(), status, (await response.text()).slice(0, 500)); assert.equal(response.headers()['cache-control'], 'no-store, private'); return response.json(); };
  const step = async (name: string, run: () => Promise<void>) => { phase = name; await run(); checks.push(name); console.log('PASS full form rules OAuth: ' + name); };
  const fileName = '.gitea/ISSUE_TEMPLATE/rules.yaml', source = (regex = '[A-Z]{2}') => JSON.stringify({ name: 'Rules', description: 'Full declared rules', labels: ['rule-label'], assignees: [writer.user.login], ref: 'main', body: [
    { type: 'input', id: 'number', attributes: { label: 'Number' }, validations: { required: true, is_number: true } },
    { type: 'input', id: 'pattern', attributes: { label: 'Pattern' }, validations: { required: true, regex } },
    { type: 'dropdown', id: 'choices', attributes: { label: 'No heading', hide_label: true, options: ['One', 'Two'], multiple: true, list: true, default: 1 } },
    { type: 'checkboxes', id: 'checks', attributes: { label: 'Checks', options: [{ label: 'Visible', required: true }, { label: 'Form-only secret', visible: ['form'] }, { label: 'Content only', visible: ['content'] }] } },
    { type: 'textarea', id: 'code', attributes: { label: 'Hidden code heading', hide_label: true, render: 'shell', value: 'Source default only' } },
    { type: 'input', id: 'hidden', visible: ['content'], attributes: { label: 'Hidden', value: 'Not silently submitted' } },
    { type: 'markdown', visible: ['content'], attributes: { value: 'Instructions' } }
  ] });
  const answers = { number: '3.5', pattern: 'AB', choices: [1, 0], checks: [2, 1, 0], code: 'echo rules', hidden: 'Explicit hidden' };
  const expectedBody = '### Number\n\n3\\.5\n\n### Pattern\n\nAB\n\n- One\n- Two\n\n### Checks\n\n- [x] Visible\n- [x] Content only\n\n```shell\necho rules\n```\n\n### Hidden\n\nExplicit hidden\n\nInstructions';
  const input = async (session: Session, title: string) => ({ fileName, expectedRevision: (await call(session, '/issue-forms')).revision, title, answers });
  const change = async (session: Session, operation: 'create' | 'update' | 'delete', text?: string) => {
    const before = await head(), baseRevision = (await call(session, '/issue-template-sources')).revision, change = { operation, path: fileName, ...(text === undefined ? {} : { source: text }) }, p = await call(session, '/issue-template-management/preview', { baseRevision, change });
    const result = await call(session, '/issue-template-management/submit', { baseRevision, change, expectedRevision: p.revision, confirm: true, nonAtomic: true }); assert.equal(result.baseSha, before); assert.equal(await head(), result.commitSha); assert.deepEqual((await native('/git/commits/' + result.commitSha + '?stat=false&verification=false&files=false')).parents.map((p: any) => p.sha), [before]); gitWrites.push({ operation, before, commitSha: result.commitSha }); return result;
  };
  try {
    await app.listen({ host: '127.0.0.1', port: Number(new URL(origin).port) }); const w = await login(writer), r = await login(reader);
    await step('nonadmin original-four-scope writer publishes all rule attributes through exact-source normal Git child; invalid regexp refuses before publication', async () => {
      assert.equal((await adapter.repo(writer, repo.id)).permissions.admin, false); const before = await head();
      await call(w, '/issue-template-management/preview', { baseRevision: (await call(w, '/issue-template-sources')).revision, change: { operation: 'create', path: fileName, source: source('PRIVATE[') } }, 422); assert.equal(await head(), before);
      await change(w, 'create', source()); assert.equal((await call(w, '/issue-template-sources')).files.find((file: any) => file.path === fileName).source, source());
      const catalog = await call(r, '/issue-forms'), fields = catalog.forms[0].fields; assert.equal(fields[0].isNumber, true); assert.equal(fields[1].regex, '[A-Z]{2}'); assert.equal(fields[2].list, true); assert.equal(fields[2].defaultIndex, 1); assert.equal(fields[2].hideLabel, true); assert.equal(fields[3].options.length, 3); assert.equal(fields[3].options[1].includeInBody, false); assert.equal(fields[3].options[2].formVisible, false); assert.equal(fields[5].formVisible, false); evidence.fullPublishedProjection = true;
    });
    await step('read-member direct HTTP previews enforce numeric and full-pattern answers before dispatch while preserving exact list visibility and fence semantics', async () => {
      const v = await input(r, 'Rules preview'), p = await call(r, '/issue-forms/preview', v); assert.equal(p.body, expectedBody);
      for (const bad of [{ ...answers, number: 'not-number' }, { ...answers, pattern: 'prefixAB' }]) { await call(r, '/issue-forms/preview', { ...v, answers: bad }, 400); await call(r, '/issue-forms/submit', { ...v, answers: bad, confirm: true, nonAtomic: true }, 400); }
      assert.equal(writes.length, 0); evidence.realServerAnswerValidation = true;
    });
    await step('ordinary read-member submission stays title/body-only; explicit writer metadata applies exact labels assignee and ref with same validated body', async () => {
      const ordinary = await call(r, '/issue-forms/submit', { ...await input(r, 'Ordinary rules'), confirm: true, nonAtomic: true }, 201), raw = await native('/issues/' + ordinary.issue.number); assert.equal(raw.body, expectedBody); assert.deepEqual(raw.labels, []); assert.equal(raw.assignees, null); assert.equal(raw.ref, ''); assert.deepEqual(writes[0].keys, ['body', 'title']);
      const v = await input(w, 'Explicit rules'), { expectedRevision, ...rest } = v, m = { ...rest, format: 'form', templateRevision: expectedRevision }, p = await call(w, '/issue-template-metadata/preview', m); assert.equal(p.body, expectedBody); assert.deepEqual(p.metadata.labels.map((value: any) => value.id), [label.id]); assert.deepEqual(p.metadata.assignees.map((value: any) => value.login), [writer.user.login]);
      const result = await call(w, '/issue-template-metadata/submit', { ...m, expectedRevision: p.revision, confirm: true, nonAtomic: true }, 201), actual = await native('/issues/' + result.issue.number); assert.equal(actual.body, expectedBody); assert.deepEqual(actual.labels.map((value: any) => value.id), [label.id]); assert.deepEqual(actual.assignees.map((value: any) => value.login), [writer.user.login]); assert.equal(actual.ref, 'refs/heads/main'); assert.deepEqual(writes[1].keys, ['assignees', 'body', 'labels', 'ref', 'title']); evidence.exactMetadataApplied = true;
    });
    await step('actual pre-dispatch membership revocation refuses private result; actual post201 revocation reports unknown and owner independently finds one applied issue', async () => {
      const v = await input(r, 'Before revocation'), before = writes.length; revokeBeforeWrite = true; const denied = await call(r, '/issue-forms/submit', { ...v, confirm: true, nonAtomic: true }, 404); assert.equal(revokeBeforeWrite, false); assert.doesNotMatch(JSON.stringify(denied), /Explicit hidden|echo rules/); assert.equal(writes.length, before); await service.setMember(owner, repo, reader.user.login, 'read');
      const unknownInput = await input(r, 'Unknown rules'); revokeAfterWrite = true; const unknown = await call(r, '/issue-forms/submit', { ...unknownInput, confirm: true, nonAtomic: true }, 503); assert.equal(unknown.error.code, 'ISSUE_FORM_SUBMIT_UNCERTAIN'); assert.equal(revokeAfterWrite, false); assert.equal(writes.length, before + 1);
      const actual = (await native('/issues?state=all&type=issues&limit=50')).filter((issue: any) => issue.title === unknownInput.title); assert.equal(actual.length, 1); assert.equal(actual[0].body, expectedBody); assert.equal(actual[0].id, evidence.appliedBeforeRevocation.id); await service.setMember(owner, repo, reader.user.login, 'read'); evidence.actualRevocationAndUnknown = true;
    });
    await step('catastrophic regexp times out without native creation; writer deletes template with normal history and preserves Issues', async () => {
      await change(w, 'update', source('(a+)+$')); const v = await input(r, 'Timeout rules'), before = writes.length;
      const timeout = await call(r, '/issue-forms/preview', { ...v, answers: { ...answers, pattern: 'a'.repeat(8191) + '!' } }, 503); assert.equal(timeout.error.code, 'ISSUE_FORM_RULE_UNAVAILABLE'); assert.equal(writes.length, before);
      await change(w, 'delete'); assert.equal((await call(w, '/issue-template-sources')).files.length, 0); assert.equal((await native('/contents/README.md?ref=main')).sha, readme); assert.equal((await native('/issues?state=all&type=issues&limit=50')).length, 3); assert.deepEqual(errors, []); evidence.realTimeoutNoWrite = true;
    });
    completed = true;
  } finally { await browser.close(); await app.close(); writeFileSync(path.join(work, 'issue-form-rules-portal.json'), JSON.stringify({ completed, phase, checks, evidence, writes, gitWrites, errors, realOAuth: true, exactScopes: [...OAUTH_SCOPES], mockedResponses: false, fullR02_1: false, productionEnabled: false, newUi: false }, null, 2)); }
  return `Full form rules real OAuth: ${checks.length} groups`;
}
