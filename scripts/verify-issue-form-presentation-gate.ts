import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { chromium } from '@playwright/test';
import type { GiteaAdapter } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';
import type { Identity } from '../server/domain';
import { prepareIssueFormsFixture } from './verify-issue-forms-gate';

export async function prepareIssueFormPresentationFixture(adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, member: Identity) {
  const f = await prepareIssueFormsFixture(adapter, service, owner, member), source = JSON.parse(f.source);
  assert.equal((await f.send('/labels', 'POST', { name: 'bug', color: 'ff0000' })).status, 201); source.assignees = [owner.user.login]; source.ref = 'main';
  source.body[2].attributes.render = 'shell'; source.body[3].attributes.default = 1;
  source.body.push({ type: 'dropdown', id: 'platforms', attributes: { label: 'Platforms', options: ['Linux', 'Windows', 'Other'], multiple: true, default: 0 }, validations: { required: true } });
  const edit = async (value: any) => { const file = (await f.send('/contents/' + f.fileName + '?ref=main')).data; const r = await f.send('/contents/' + f.fileName, 'PUT', { branch: 'main', sha: file.sha, message: 'Synthetic presentation fixture', content: Buffer.from(JSON.stringify(value)).toString('base64') }); assert.equal(r.status, 200); };
  await edit(source); return { ...f, source: JSON.stringify(source), edit };
}
export async function verifyIssueFormPresentationGate(adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, member: Identity, passwords: Map<string, string>, work: string) {
  const checks: string[] = [], observations: Record<string, any> = {}; let completed = false;
  try {
    const f = await prepareIssueFormPresentationFixture(adapter, service, owner, member);
    const get = async () => { const r = await fetch(adapter.config.giteaUrl + f.root + '/issue_templates', { headers: { Authorization: 'Bearer ' + member.accessToken }, redirect: 'manual', signal: AbortSignal.timeout(10000) }); return { status: r.status, data: await r.json() }; };
    observations.catalog = await get(); assert.equal(observations.catalog.status, 200);
    assert.equal(observations.catalog.data[0].body[2].attributes.render, 'shell'); assert.equal(observations.catalog.data[0].body[3].attributes.default, 1); assert.equal(observations.catalog.data[0].body[5].attributes.default, 0);
    const browser = await chromium.launch({ channel: process.platform === 'win32' ? 'msedge' : undefined, headless: true });
    try {
      const page = await browser.newPage(); await page.goto(adapter.config.giteaUrl + '/user/login'); await page.getByRole('textbox', { name: /用户名或邮箱|Username or Email/ }).fill(member.user.login); await page.getByLabel(/^(密码|Password)$/).fill(passwords.get(member.user.login)!); await page.getByRole('button', { name: /^(登录|Sign In)$/ }).click(); await page.waitForURL(u => !u.pathname.includes('/login'));
      await page.goto(`${adapter.config.giteaUrl}/${f.repo.owner}/${f.repo.name}/issues/new/choose`);
      observations.templateLinks = await page.locator('a[href*="/issues/new"]').evaluateAll(els => els.map(el => ({ text: el.textContent, href: el.getAttribute('href') })));
      const template = observations.templateLinks.find((l: any) => l.href?.includes('report.yaml')); assert.ok(template, JSON.stringify(observations.templateLinks));
      const response = await page.goto(new URL(template.href, adapter.config.giteaUrl).href);
      observations.nativeUi = { status: response!.status(), title: await page.title(), selects: await page.locator('select').evaluateAll(els => els.map(e => { const el = e as HTMLSelectElement; return { name: el.name, multiple: el.multiple, value: el.value, options: Array.from(el.options).map(o => ({ text: o.text, value: o.value, selected: o.selected })) }; })), textareas: await page.locator('textarea').evaluateAll(els => els.map(e => { const el = e as HTMLTextAreaElement; return { name: el.name, value: el.value, render: el.getAttribute('data-render') }; })), dropdowns: await page.locator('.ui.dropdown').evaluateAll(els => els.map(el => ({ text: el.textContent, inputs: Array.from(el.querySelectorAll('input')).map(i => ({ name: i.name, value: i.value })), items: Array.from(el.querySelectorAll('.item')).map(i => ({ text: i.textContent, value: i.getAttribute('data-value'), selected: i.classList.contains('selected'), active: i.classList.contains('active') })) }))) };
      observations.nativeUi.dropdowns = observations.nativeUi.dropdowns.filter((d: any) => d.inputs.some((i: any) => i.name.startsWith('form-field-')));
      assert.equal(observations.nativeUi.status, 200); assert.ok(observations.nativeUi.textareas.some((v: any) => v.name === 'form-field-details'));
      for (const [name, value] of [['severity', '1'], ['platforms', '0']]) assert.ok(observations.nativeUi.dropdowns.some((d: any) => d.inputs.some((i: any) => i.name === 'form-field-' + name && i.value === value)));
    } finally { await browser.close(); }
    checks.push('native read member JSON and actual Issue form UI presentation attributes recorded without submitting native UI');
    const source = JSON.parse(f.source); observations.variantCatalogs = {};
    for (const [name, value] of [['array', [0, 2]], ['negative', -1], ['null', null], ['string', '1']] as const) {
      const v = structuredClone(source); v.body[5].attributes.default = value; await f.edit(v); observations.variantCatalogs[name] = await get();
      assert.deepEqual(observations.variantCatalogs[name], { status: 200, data: null });
    }
    await f.edit(source); const refs = (await f.send('/git/refs')).data; await get(); assert.deepEqual((await f.send('/git/refs')).data, refs); assert.deepEqual((await f.send('/issues?type=issues')).data, []);
    checks.push('default shape variants recorded rather than assuming native validation; fixture restored and read-only catalog preserves Issue set and refs');
    await f.send('', 'PATCH', { archived: true }); observations.archive = await get(); await f.send('', 'PATCH', { archived: false }); await f.send('', 'PATCH', { has_issues: false }); observations.disabled = await get(); await f.send('', 'PATCH', { has_issues: true });
    await service.setMember(owner, f.repo, member.user.login, null); observations.revoked = await get(); assert.equal(observations.revoked.status, 404); observations.refsPreserved = true;
    checks.push('actual archive disabled-unit and private membership revocation behavior recorded'); completed = true; return `Issue form presentation native: ${checks.length} groups`;
  } finally { writeFileSync(path.join(work, 'issue-form-presentation-native.json'), JSON.stringify({ completed, checks, observations, scope: 'NATIVE_GATE_ONLY', productionEnabled: false }, null, 2)); }
}
