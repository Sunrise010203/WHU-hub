import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { chromium } from '@playwright/test';
import type { GiteaAdapter } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';
import type { Identity } from '../server/domain';
import { prepareIssueTemplatesFixture } from './verify-issue-templates-gate';

export async function prepareIssueTemplateConfigFixture(adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, member: Identity) {
  const f = await prepareIssueTemplatesFixture(adapter, service, owner, member), fileName = '.gitea/ISSUE_TEMPLATE/config.yaml';
  const source = JSON.stringify({ blank_issues_enabled: false, contact_links: [{ name: 'Synthetic support', url: 'https://example.invalid/help?source=fixture#contact', about: 'Synthetic external link, never fetched' }] });
  const edit = async (content: string, name = fileName) => {
    const raw = await fetch(adapter.config.giteaUrl + f.root + '/contents/' + name + '?ref=main', { headers: { Authorization: 'Bearer ' + owner.accessToken } });
    assert.ok([200, 404].includes(raw.status)); const file = raw.status === 200 ? await raw.json() : null;
    return f.send('/contents/' + name, file ? 'PUT' : 'POST', { branch: 'main', ...(file ? { sha: file.sha } : {}), message: 'Synthetic Issue configuration', content: Buffer.from(content).toString('base64') });
  };
  const get = async (suffix: string, actor = member) => { const r = await fetch(adapter.config.giteaUrl + f.root + suffix, { headers: { Authorization: 'Bearer ' + actor.accessToken }, signal: AbortSignal.timeout(10000), redirect: 'manual' }); const raw = await r.text(); return { status: r.status, data: raw ? JSON.parse(raw) : null }; };
  return { ...f, fileName, source, edit, get };
}
export async function verifyIssueTemplateConfigGate(adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, member: Identity, passwords: Map<string, string>, work: string) {
  const observations: Record<string, any> = {}, checks: string[] = []; let completed = false;
  try {
    const spec = await fetch(adapter.config.giteaUrl + '/swagger.v1.json').then(r => r.json()); observations.schema = { paths: Object.fromEntries(Object.entries(spec.paths).filter(([p]) => p.includes('/issue_config'))), definitions: Object.fromEntries(Object.entries(spec.definitions).filter(([name]) => /IssueConfig|ContactLink/.test(name))), responses: Object.fromEntries(Object.entries(spec.responses).filter(([name]) => /IssueConfig/.test(name))) }; assert.equal(Object.keys(observations.schema.paths).length, 2);
    const f = await prepareIssueTemplateConfigFixture(adapter, service, owner, member);
    const pair = async () => ({ config: await f.get('/issue_config'), validation: await f.get('/issue_config/validate') });
    observations.missing = await pair(); assert.deepEqual(observations.missing, { config: { status: 200, data: { blank_issues_enabled: true, contact_links: [] } }, validation: { status: 200, data: { valid: true, message: '' } } }); await f.edit(f.source); observations.configured = await pair(); assert.deepEqual(observations.configured.config.data, JSON.parse(f.source)); assert.equal(observations.configured.validation.data.valid, true);
    const browser = await chromium.launch({ channel: process.platform === 'win32' ? 'msedge' : undefined, headless: true });
    try {
      const page = await browser.newPage(); await page.goto(adapter.config.giteaUrl + '/user/login'); await page.getByRole('textbox', { name: /用户名或邮箱|Username or Email/ }).fill(member.user.login); await page.getByLabel(/^(密码|Password)$/).fill(passwords.get(member.user.login)!); await page.getByRole('button', { name: /^(登录|Sign In)$/ }).click(); await page.waitForURL(u => !u.pathname.includes('/login'));
      const response = await page.goto(`${adapter.config.giteaUrl}/${f.repo.owner}/${f.repo.name}/issues/new/choose`); observations.nativeChooser = { status: response!.status(), links: await page.locator('a').evaluateAll(els => els.filter(el => el.textContent?.includes('Synthetic support') || el.getAttribute('href')?.includes('/issues/new') || el.getAttribute('href') === 'https://example.invalid/help?source=fixture#contact').map(el => ({ text: el.textContent, href: el.getAttribute('href') }))) };
      assert.equal(observations.nativeChooser.status, 200);
      assert.ok(observations.nativeChooser.links.some((l: any) => l.href === 'https://example.invalid/help?source=fixture#contact'));
      assert.ok(observations.nativeChooser.links.filter((l: any) => l.href?.includes('/issues/new')).every((l: any) => l.href.includes('template=')));
    } finally { await browser.close(); }
    observations.apiDespiteBlankFalse = await f.send('/issues', 'POST', { title: 'Synthetic ordinary Issue despite chooser setting', body: 'Workflow setting is not authorization' }); assert.ok(observations.apiDespiteBlankFalse.id);
    checks.push('native schema default missing-file state actual config and chooser links plus ordinary API creation despite blank=false recorded');
    observations.variants = {};
    for (const [name, content] of Object.entries({ broken: 'blank_issues_enabled: [\n', type: JSON.stringify({ blank_issues_enabled: 'false', contact_links: [] }), badLink: JSON.stringify({ blank_issues_enabled: false, contact_links: [{ name: 'Unsafe fixture', url: 'javascript:synthetic()', about: 'Never navigate' }] }), unknown: JSON.stringify({ blank_issues_enabled: false, contact_links: [], extra: 'unhandled' }) })) { await f.edit(content); observations.variants[name] = await pair(); }
    for (const name of ['broken', 'type']) { assert.equal(observations.variants[name].validation.data.valid, false); assert.deepEqual(observations.variants[name].config.data, observations.missing.config.data); }
    assert.equal(observations.variants.badLink.validation.data.valid, true); assert.equal(observations.variants.badLink.config.data.contact_links[0].url, 'javascript:synthetic()'); assert.equal(observations.variants.unknown.validation.data.valid, true); assert.deepEqual(Object.keys(observations.variants.unknown.config.data).sort(), ['blank_issues_enabled', 'contact_links']);
    await f.edit(f.source); await f.edit(JSON.stringify({ blank_issues_enabled: true, contact_links: [] }), '.gitea/ISSUE_TEMPLATE/config.yml'); observations.bothExtensions = await pair(); assert.deepEqual(observations.bothExtensions, observations.configured);
    const refs = await f.send('/git/refs'), issues = await f.send('/issues?type=issues&state=all'); await pair(); assert.deepEqual(await f.send('/git/refs'), refs); assert.deepEqual(await f.send('/issues?type=issues&state=all'), issues); observations.refsPreserved = true;
    checks.push('invalid YAML types URLs unknown fields extension precedence and read-only effects recorded without assuming native200 is valid');
    await f.send('', 'PATCH', { archived: true }); observations.archived = await pair(); assert.deepEqual(observations.archived, observations.configured); await f.send('', 'PATCH', { archived: false }); await f.send('', 'PATCH', { has_issues: false }); observations.disabled = await pair(); assert.deepEqual(observations.disabled, observations.configured); await f.send('', 'PATCH', { has_issues: true }); await service.setMember(owner, f.repo, member.user.login, null); observations.revoked = await pair(); assert.equal(observations.revoked.config.status, 404); assert.equal(observations.revoked.validation.status, 404);
    checks.push('actual archive Issue-unit disablement and private membership revocation recorded independently of workflow hints'); completed = true; return `Issue template configuration native: ${checks.length} groups`;
  } finally { writeFileSync(path.join(work, 'issue-template-config-native.json'), JSON.stringify({ completed, checks, observations, scope: 'NATIVE_GATE_ONLY', realOAuth: false, productionEnabled: false }, null, 2)); }
}
