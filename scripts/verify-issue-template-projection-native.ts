import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { chromium } from '@playwright/test';
import { createApp } from '../server/app';
import { OAUTH_SCOPES, type GiteaAdapter } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';
import type { Identity } from '../server/domain';
import { prepareIssueTemplateSourcesFixture, sourceLegacyPaths } from './verify-issue-template-sources-gate';

// This verifies native read-only APIs with a real OAuth token. It is NOT portal
// catalog/selection/management acceptance; those consumers must be integrated next.
export async function verifyIssueTemplateProjectionNative(adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, _writer: Identity, reader: Identity, passwords: Map<string, string>, work: string) {
  const f = await prepareIssueTemplateSourcesFixture(adapter, service, owner, reader), origin = adapter.config.portalOrigin;
  const oauth = (await adapter.request<any>('/api/v1/user/applications/oauth2', owner, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Native template projection acceptance', confidential_client: true, redirect_uris: [origin + '/auth/callback'] }) })).data;
  let authorization = '', completed = false, phase = 'startup'; const checks: string[] = [], evidence: Record<string, any> = {}, errors: string[] = [];
  const app = await createApp({ env: { MODE: 'gitea', NODE_ENV: 'test', PORTAL_ORIGIN: origin, GITEA_URL: adapter.config.giteaUrl, GITEA_CLIENT_ID: oauth.client_id, GITEA_CLIENT_SECRET: oauth.client_secret, AGENT_ENABLED: 'false', SECURITY_DB_PATH: path.join(work, 'projection-security.sqlite'), CAMPUS_DB_PATH: path.join(work, 'campus.sqlite') }, fetch: async (url, init) => {
    const target = new URL(String(url)); assert.equal(target.origin, new URL(adapter.config.giteaUrl).origin);
    const response = await fetch(url, init);
    if (target.pathname === '/api/v1/user' && response.status === 200 && (await response.clone().json()).id === reader.user.id) {
      const header = new Headers(init?.headers).get('Authorization'); if (header) authorization = header;
    }
    return response;
  } }), browser = await chromium.launch({ channel: process.platform === 'win32' ? 'msedge' : undefined, headless: true });
  const step = async (name: string, run: () => Promise<void>) => { phase = name; await run(); checks.push(name); console.log('PASS native template projection OAuth: ' + name); };
  const call = async (suffix: string, body: unknown, status = 200, auth = authorization) => {
    assert.ok(auth); const r = await fetch(adapter.config.giteaUrl + f.root + suffix, { method: 'POST', headers: { Authorization: auth, 'Content-Type': 'application/json' }, body: typeof body === 'string' ? body : JSON.stringify(body) });
    const text = await r.text(); assert.equal(r.status, status, text.slice(0, 500)); return JSON.parse(text);
  };
  const head = async () => (await f.send('/branches/main')).commit.id;
  try {
    await app.listen({ host: '127.0.0.1', port: Number(new URL(origin).port) });
    const page = await browser.newPage(); page.on('pageerror', e => errors.push(e.message)); page.setDefaultTimeout(20000);
    const login = await page.request.get(origin + '/auth/login', { maxRedirects: 0 }), target = new URL(login.headers().location); assert.equal(login.status(), 302); assert.deepEqual(target.searchParams.get('scope')!.split(' '), [...OAUTH_SCOPES]);
    const callback = page.waitForResponse(r => r.url().startsWith(origin + '/auth/callback?')); await page.goto(target.href); await page.getByRole('textbox', { name: /用户名或邮箱|Username or Email/ }).fill(reader.user.login); await page.getByLabel(/^(密码|Password)$/).fill(passwords.get(reader.user.login)!); await page.getByRole('button', { name: /^(登录|Sign In)$/ }).click();
    const consent = page.getByRole('button', { name: /授权|Authorize/ }); if (await Promise.race([callback.then(() => 'callback'), consent.waitFor({ state: 'visible' }).then(() => 'consent')]) === 'consent') await consent.click(); assert.equal((await callback).status(), 302); await page.waitForURL(origin + '/');
    assert.equal((await (await page.request.get(origin + '/api/portal/v1/me')).json()).user.id, reader.user.id); assert.ok(authorization); assert.equal((await adapter.repo(reader, f.repo.id)).permissions.write, false);
    const initialHead = await head(), refs = await f.send('/git/refs'), initialIssues = await f.send('/issues?state=all'), readme = (await f.send('/contents/README.md?ref=main')).sha;
    await step('original-four-scope read member projects every requested legacy and directory blob with native exact metadata and SHA; invalid and ignored sources remain diagnostics', async () => {
      const paths = [...f.sources.keys()], result = await call('/issue_templates/projection', { default_branch: 'main', commit_sha: initialHead, paths });
      assert.equal(result.contract, 'template-projection-v1'); assert.equal(result.default_branch, 'main'); assert.equal(result.commit_sha, initialHead); assert.deepEqual(result.rows.map((r: any) => r.file_name), paths);
      for (const row of result.rows) {
        assert.equal(row.blob_sha, (await f.send('/contents/' + row.file_name + '?ref=main')).sha);
        if (row.file_name.endsWith('/broken.yaml')) { assert.equal(row.status, 'invalid'); assert.equal(row.template, null); }
        else if (row.file_name.endsWith('/notes.txt') || row.file_name.includes('/nested/')) { assert.equal(row.status, 'ignored'); assert.equal(row.template, null); }
        else { assert.equal(row.status, 'valid'); assert.equal(row.template.file_name, row.file_name); }
      }
      const legacy = result.rows.filter((r: any) => sourceLegacyPaths.includes(r.file_name)); assert.equal(legacy.length, 18); assert.equal(legacy.filter((r: any) => r.template.body?.[0]?.id === '0').length, 12); evidence.projection = { rows: result.rows.length, legacy: 18, invalid: 1, ignored: 2, orderedAndShaBound: true };
      assert.deepEqual(await f.send('/git/refs'), refs); assert.equal(await head(), initialHead);
    });
    await step('native parse dry-run preserves plain and malformed-frontmatter Markdown fallback, YAML defaults and exact source without Git or Issue writes', async () => {
      for (const source of ['Plain markdown', '---\n[broken YAML\n---\nBody']) { const row = await call('/issue_templates/parse', { file_name: 'ISSUE_TEMPLATE.md', source }); assert.equal(row.status, 'valid'); assert.equal(row.template.name, 'ISSUE_TEMPLATE.md'); assert.equal(row.template.content, source); }
      const form = await call('/issue_templates/parse', { file_name: '.github/issue_template.yml', source: 'name: Form\ndescription: Alias\nbody:\n - type: input\n   attributes: {label: Details}\n' }); assert.equal(form.template.body[0].id, '0'); assert.equal(form.template.about, 'Alias');
      const invalid = await call('/issue_templates/parse', { file_name: 'ISSUE_TEMPLATE.yaml', source: 'broken: [' }); assert.equal(invalid.status, 'invalid'); assert.equal(invalid.template, null);
      await call('/issue_templates/parse', { file_name: 'README.md', source: 'Plain' }, 422); await call('/issue_templates/parse', { file_name: 'ISSUE_TEMPLATE.md', source: 'x'.repeat(32769) }, 413);
      await call('/issue_templates/parse', '{"file_name":"ISSUE_TEMPLATE.md","file_name":"README.md","source":"Plain"}', 400);
      await call('/issue_templates/parse', { file_name: 'ISSUE_TEMPLATE.md', source: 'Plain', unknown: true }, 400);
      assert.deepEqual(await f.send('/git/refs'), refs); assert.deepEqual(await f.send('/issues?state=all'), initialIssues); evidence.parseNoWrites = true;
    });
    await step('stale actual head and changed default branch refuse instead of projecting another version; duplicate and excess requested paths refuse', async () => {
      await call('/issue_templates/projection', { default_branch: 'main', commit_sha: initialHead, paths: ['ISSUE_TEMPLATE.md', 'ISSUE_TEMPLATE.md'] }, 422);
      await call('/issue_templates/projection', { default_branch: 'main', commit_sha: initialHead, paths: Array(51).fill('ISSUE_TEMPLATE.md') }, 413);
      await f.edit('ISSUE_TEMPLATE.md', 'Changed source'); const moved = await head(); assert.notEqual(moved, initialHead);
      await call('/issue_templates/projection', { default_branch: 'main', commit_sha: initialHead, paths: ['ISSUE_TEMPLATE.md'] }, 409);
      await f.send('/branches', 'POST', { new_branch_name: 'projection-other', old_ref_name: moved }); await f.send('', 'PATCH', { default_branch: 'projection-other' });
      await call('/issue_templates/projection', { default_branch: 'main', commit_sha: moved, paths: ['ISSUE_TEMPLATE.md'] }, 409); await f.send('', 'PATCH', { default_branch: 'main' });
      evidence.actualHeadAndBranchChangesDenied = true;
    });
    await step('actual private membership revocation denies both native read-only APIs; retained Issues README and refs are not modified by parse attempts', async () => {
      const before = await f.send('/git/refs'); await service.setMember(owner, f.repo, reader.user.login, null);
      await call('/issue_templates/projection', { default_branch: 'main', commit_sha: await head(), paths: ['ISSUE_TEMPLATE.md'] }, 404);
      await call('/issue_templates/parse', { file_name: 'ISSUE_TEMPLATE.md', source: 'Plain' }, 404);
      assert.deepEqual(await f.send('/git/refs'), before); assert.deepEqual(await f.send('/issues?state=all'), initialIssues); assert.equal((await f.send('/contents/README.md?ref=main')).sha, readme); evidence.actualRevocationDenied = true;
    });
    assert.deepEqual(errors, []); completed = true; return `Native template projection real OAuth: ${checks.length} groups`;
  } finally {
    authorization = ''; await browser.close(); await app.close();
    writeFileSync(path.join(work, 'issue-template-projection-native.json'), JSON.stringify({ completed, phase, checks, evidence, errors, realOAuth: true, exactScopes: [...OAUTH_SCOPES], mockedResponses: false, scope: 'NATIVE_PROJECTION_API_ONLY_NOT_PORTAL_CONSUMER', nativeProductMutations: 0, fixtureMutationsSeparate: true, fullR02_1: false, productionEnabled: false, newUi: false }, null, 2));
  }
}
